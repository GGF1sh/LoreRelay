import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { StatePatchOp, TurnResult } from './types/TurnResult';
import type { GameEntry, GameStateWorld } from './types/GameState';
import { parseModContext, type ModContext } from './mods/modSafeModeCore';
import {
    isModCanonicalAuthorizationCurrent,
    type ModCanonicalAuthorization,
} from './mods/modActivationGateHost';
import { isWorldForgeEnabled, loadWorldForge } from './worldForge';
import { applyFogOnLocationVisit, normalizeFogWorldState } from './fogOfWarCore';
import { applyCartographyReveal, parseCartographyReveal } from './cartographyRevealCore';
import {
    countGmTurns,
    isComfyUiConfigured,
    normalizeAutoImageCooldownTurns,
    shouldTriggerAutoLocationImage,
    type AutoLocationImageRequest,
} from './autoLocationImageCore';
import { loadImageGenConfig } from './imageGenConfig';
import { isValidEntryId } from './entryId';
import { isValidEventId } from './worldEventLogCore';
import { getGameStatePath, getWorkspacePath, writeJsonAtomic } from './workspacePaths';
import { validateGameState } from './validateGameState';
import { t } from './i18n';
import { commitGameState } from './stateManager';
import { appendNarrativeProposals, isFightScene } from './narrativeMemoryCore';
import { applyNarrativeKnowledgeProposals } from './narrativeKnowledgeCore';
import { applyInitiativeReport, initiativeParty, initiativeTalk, type InitiativeContext } from './narrativeInitiativeCore';
import { recordKeepsakeReport } from './narrativeKeepsakesCore';
import { recordTieReport, type TieContext } from './narrativeTiesCore';
import { recordTechniqueReport } from './techniquesCore';
import { recordFightReport, type FightContext } from './talkFightCore';
import { fightAsAsked } from './talkFightHost';
import { peopleContext } from './narrativePeopleHost';
import { recordWorldTurn, resolveWorldReport, worldSources, type WorldTimeContext } from './narrativeWorldCore';
import { readStateRevision } from './workspaceStateQueueCore';
import { flushScheduledCommercePersist } from './livingWorldCommercePersist';
import { loadGameRules, loadRulesInPlay } from './gameRules';
import {
    beginWorldStateWriteDeferral,
    commitWorldStateWriteDeferral,
    isWorldStateEnabled,
    loadWorldState,
    rollbackWorldStateWriteDeferral,
    saveWorldState,
} from './worldState';
import {
    applyNpcMemoryUpdates,
    beginNpcRegistryWriteDeferral,
    commitNpcRegistryWriteDeferral,
    loadNpcRegistry,
    rollbackNpcRegistryWriteDeferral,
} from './npcRegistry';
import type { NpcMemoryUpdate } from './npcRegistryCore';
import {
    applyPlayerReputationToFactions,
    deriveQuestCompletionDeltas,
    parseReputationOps,
} from './factionReputationCore';
import { CURRENT_SCHEMA_VERSION } from './migrateGameState';
import { clampElapsedWorldTurns } from './narrativeTimePassageCore';
import { persistWorldSimulationSteps } from './worldSimPersist';
import { applyLivingWorldTurnOps } from './livingWorldTurnOps';
import { applyDomainTurnOps, domainModeEnabled, readDomainFromGameState } from './domainTurnOps';
import { applyGuildTurnOps } from './guildTurnOps';
import {
    applyDomainRegionReturnDrift,
    clearDomainSinceLastVisitReport,
    isLocationInDomainRegion,
    recordDomainRegionDepart,
} from './domainRegionDriftCore';
import { toExclusionSet } from './gameRulesCore';
import {
    applyGuildHallReturnDrift,
    clearGuildSinceLastVisitReport,
    isLocationAtGuildHall,
    mergeGuildVisitChangesIntoRecentChanges,
    readGuildHallDriftState,
    recordGuildHallDepart,
} from './guildHallDriftCore';
import { buildGuildDriftConfig, guildModeEnabled, readGuildFromGameState } from './guildTurnOps';
import { tryApplyDiscoveryTurnOps } from './discoveryTurnOps';
import { tryApplyEncounterTurnOps } from './combatEncounterTurnOps';
import { getActiveCharacterId, getPartyMemberIds, loadCharacterById } from './characterManager';
import { loadPartyDirector } from './partyDirector';

/** A missing or unreadable party file must not block a declared encounter. */
function safePartyMemberIds(): string[] {
    try {
        return getPartyMemberIds();
    } catch {
        return [];
    }
}

/**
 * The conditions under which the prompt offered its events, so read before the turn changes anything.
 * An unreadable file costs the record of the event, never the turn.
 */
function initiativeContextForTurn(): InitiativeContext {
    const off: InitiativeContext = { level: 'off', npcNames: {}, companions: {}, playerIds: [] };
    try {
        const level = loadGameRules().npcInitiative ?? 'off';
        if (level === 'off') return off;
        return {
            level,
            npcNames: loadGameRules().enableNpcRegistry
                ? Object.fromEntries(Object.entries(loadNpcRegistry().npcs).map(([id, npc]) => [id, npc.name])) : {},
            ...initiativeParty(getPartyMemberIds().map((id) => ({ id, char: loadCharacterById(id) })), getActiveCharacterId()),
            ...initiativeTalk(loadPartyDirector()),
            worldDay: isWorldStateEnabled() ? loadWorldState()?.worldTurn : undefined,
        };
    } catch (e) {
        console.error('[statePatch] People-acting record skipped', e);
        return off;
    }
}

/** The message log may still mark a whisper that the save has lost. */
function messageLogForTurn(): NonNullable<InitiativeContext['history']> {
    const log = path.join(getWorkspacePath() ?? '', 'game_history.json');
    const history: unknown = fs.existsSync(log) ? JSON.parse(fs.readFileSync(log, 'utf8')) : [];
    return Array.isArray(history) ? history : [];
}

/** Without the log nobody can tell whether an object came from a whisper, so none is offered. */
function keepsakeContextForTurn(report: unknown): Parameters<typeof recordKeepsakeReport>[4] {
    try {
        return report && loadGameRules().keepsakeOffers ? { on: true, history: messageLogForTurn() } : { on: false };
    } catch (e) {
        console.error('[statePatch] Keepsake skipped', e);
        return { on: false };
    }
}

/** The same for ties: without the log or the people's names, none is recorded. */
function tieContextForTurn(report: unknown): TieContext {
    try {
        return report && loadGameRules().tieReports ? { on: true, history: messageLogForTurn(), people: peopleContext() } : { on: false };
    } catch (e) {
        console.error('[statePatch] Ties skipped', e);
        return { on: false };
    }
}

/** Read before the turn changes anything, as the GM was told the outcome under these conditions. */
function fightForTurn(before: Record<string, any>): { state: Record<string, any>; ctx: FightContext } {
    try { return fightAsAsked(before); }
    catch (e) {
        console.error('[statePatch] Fight skipped', e);
        return { state: before, ctx: { on: false } };
    }
}

/** Without the log nobody can tell whether a technique was learned in secret, so none is offered. */
function techniqueContextForTurn(report: unknown, on: boolean): Parameters<typeof recordTechniqueReport>[4] {
    try { return report && on ? { on: true, history: messageLogForTurn() } : { on: false }; }
    catch (e) {
        console.error('[statePatch] Technique skipped', e);
        return { on: false };
    }
}

/** Same rule as above: read before the turn, and an unreadable file never costs the turn. */
function worldTimeContextForTurn(people: InitiativeContext): WorldTimeContext {
    try {
        if (!loadGameRules().worldMovesOn) return { on: false, people };
        return { on: true, people: { ...people, history: messageLogForTurn() }, ...worldSources(isWorldStateEnabled() ? structuredClone(loadWorldState()) : undefined,
            isWorldForgeEnabled() ? loadWorldForge() ?? undefined : undefined) };
    } catch (e) {
        console.error('[statePatch] Days and places record skipped', e);
        return { on: false, people };
    }
}

/** Canonical protagonist identity is the active character, never party order. */
function safeProtagonistEntityId(): string | undefined {
    try {
        return getActiveCharacterId();
    } catch {
        return undefined;
    }
}
import { tryApplyCampaignResourceTurnOps } from './campaignResourceTurnOps';
import {
    shouldAttemptSettlementLayoutPersist,
    tryApplySettlementLayoutTurnOps,
} from './settlementLayoutTurnOps';
import {
    shouldAttemptMobileBasePersist,
    tryApplyMobileBaseTurnOps,
} from './mobileBaseTurnOps';
import {
    shouldAttemptVehiclePersist,
    tryApplyVehicleTurnOps,
} from './vehicleTurnOps';
import { persistTurnLedgersAfterCommit } from './turnLedgerPersistCore';
import { recordLocationVisit } from './livingWorldBridge';
import { ABSOLUTE_MAX_BULK_WORLD_STEPS } from './worldSimBulkCore';
import {
    buildAcceptedTurnWitness,
    type AcceptedTurnCommitContext,
} from './acceptedTurnReplayGuardCore';
import { recordAcceptedTurnAfterCommit } from './acceptedTurnReplayGuard';

/** game_state_schema.json と整合するパッチ許可ルート（entries は別処理）。 */
const ALLOWED_ROOTS = new Set([
    'status', 'options', 'theme', 'bgm', 'mood', 'sfx',
    'latestImage', 'background', 'sprite', 'hiddenDice',
    'gameOver', 'summary', 'diceRequest', 'hiddenState', 'director', 'partyDirector', 'world'
]);

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

let pendingAutoLocationImage: AutoLocationImageRequest | undefined;

/** Consumed by gameStateSync after a successful turn apply. */
export function takeAutoLocationImageRequest(): AutoLocationImageRequest | undefined {
    const pending = pendingAutoLocationImage;
    pendingAutoLocationImage = undefined;
    return pending;
}

const MAX_PATCH_OPS = 50;
const MAX_PATCH_VALUE_BYTES = 100_000; // 100 KB per op value

const PATCHABLE_ROOT_KEYS = [
    'status', 'options', 'theme', 'bgm', 'mood', 'sfx',
    'latestImage', 'background', 'sprite', 'hiddenDice',
    'gameOver', 'summary', 'diceRequest', 'hiddenState', 'director', 'partyDirector', 'world'
] as const;

function pushPatchIfChanged(
    patches: StatePatchOp[],
    prev: Record<string, unknown>,
    next: Record<string, unknown>,
    path: string
): void {
    const keys = path.split('/').filter(Boolean);
    const getAt = (obj: Record<string, unknown>): unknown => {
        let cur: unknown = obj;
        for (const key of keys) {
            if (!cur || typeof cur !== 'object' || Array.isArray(cur) || !(key in cur)) {
                return undefined;
            }
            cur = (cur as Record<string, unknown>)[key];
        }
        return cur;
    };
    const newVal = getAt(next);
    if (newVal === undefined) { return; }
    const oldVal = getAt(prev);
    if (JSON.stringify(newVal) === JSON.stringify(oldVal)) { return; }
    patches.push({
        op: oldVal === undefined ? 'add' : 'replace',
        path,
        value: newVal
    });
}

function buildWorldPatchesFromDiff(
    prev: Record<string, unknown>,
    next: Record<string, unknown>
): StatePatchOp[] {
    const patches: StatePatchOp[] = [];
    pushPatchIfChanged(patches, prev, next, '/world/currentLocationId');

    const nextWorld = next.world;
    if (!nextWorld || typeof nextWorld !== 'object' || Array.isArray(nextWorld)) {
        return patches;
    }
    const regions = (nextWorld as Record<string, unknown>).regions;
    if (!regions || typeof regions !== 'object' || Array.isArray(regions)) {
        return patches;
    }
    for (const regionId of Object.keys(regions as Record<string, unknown>).slice(0, 50)) {
        if (!isValidEventId(regionId)) { continue; }
        pushPatchIfChanged(patches, prev, next, `/world/regions/${regionId}/controllingFaction`);
        pushPatchIfChanged(patches, prev, next, `/world/regions/${regionId}/dangerLevel`);
    }
    return patches.filter((patch) => isSafePatchPath(patch.path) && isSafeWorldPatchValue(
        patch.path.split('/').filter(Boolean),
        patch.value
    ));
}

/** game_state 差分から JSON Patch を生成（Grok 直書きフォールバック用）。 */
export function buildStatePatchFromDiff(
    prev: Record<string, unknown>,
    next: Record<string, unknown>
): StatePatchOp[] {
    const patches: StatePatchOp[] = [];
    for (const key of PATCHABLE_ROOT_KEYS) {
        if (!(key in next)) {
            continue;
        }
        if (key === 'world') {
            patches.push(...buildWorldPatchesFromDiff(prev, next));
            continue;
        }
        const newVal = next[key];
        const oldVal = prev[key];
        if (JSON.stringify(newVal) === JSON.stringify(oldVal)) {
            continue;
        }
        patches.push({
            op: key in prev ? 'replace' : 'add',
            path: `/${key}`,
            value: newVal
        });
    }
    return patches;
}

export function hashGameState(state: unknown): string {
    return crypto.createHash('sha256').update(JSON.stringify(state)).digest('hex');
}

// Allowlist for specific sub-paths inside /world that the GM may write.
// Pattern: [root, sub, ...] — '*' matches any single key segment.
const WORLD_SUBPATH_ALLOWLIST: string[][] = [
    ['world', 'currentLocationId'],
    ['world', 'regions', '*', 'controllingFaction'],
    ['world', 'regions', '*', 'dangerLevel'],
];

function matchesWorldAllowlist(keys: string[]): boolean {
    for (const pattern of WORLD_SUBPATH_ALLOWLIST) {
        if (pattern.length !== keys.length) { continue; }
        if (pattern.every((seg, i) => seg === '*' || seg === keys[i])) { return true; }
    }
    return false;
}

function isSafeWorldPatchValue(keys: string[], value: unknown): boolean {
    if (keys.length === 2 && keys[1] === 'currentLocationId') {
        return typeof value === 'string' && (value === '' || isValidEventId(value));
    }
    if (keys.length === 4 && keys[1] === 'regions') {
        if (!isValidEventId(keys[2])) { return false; }
        if (keys[3] === 'controllingFaction') {
            return value === null || (typeof value === 'string' && isValidEventId(value));
        }
        if (keys[3] === 'dangerLevel') {
            return typeof value === 'number' && !Number.isNaN(value) && value >= 0 && value <= 10;
        }
    }
    return false;
}

function isSafePatchPath(patchPath: string): boolean {
    const keys = patchPath.split('/').filter((k) => k.length > 0);
    if (keys.length === 0) {
        return false;
    }
    if (keys.some((k) => BLOCKED_KEYS.has(k))) {
        return false;
    }
    if (!ALLOWED_ROOTS.has(keys[0])) {
        return false;
    }
    // /world paths are gated by a fine-grained allowlist to prevent arbitrary
    // overwrites of simulation state that the GM should not touch directly.
    if (keys[0] === 'world') {
        if (keys.length === 1) { return false; }
        return matchesWorldAllowlist(keys);
    }
    return true;
}

/**
 * Apply JSON Patch operations to a state object.
 */
export function applyStatePatch(state: Record<string, unknown>, patches: StatePatchOp[]): Record<string, unknown> {
    const newState = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;

    if (patches.length > MAX_PATCH_OPS) {
        console.warn(`[statePatch] Too many patch ops (${patches.length}), truncating to ${MAX_PATCH_OPS}`);
        patches = patches.slice(0, MAX_PATCH_OPS);
    }

    for (const patch of patches) {
        try {
            if (!patch || typeof patch.path !== 'string' || !isSafePatchPath(patch.path)) {
                if (patch?.path) {
                    console.warn(`[statePatch] Blocked patch path: ${patch.path}`);
                }
                continue;
            }

            const keys = patch.path.split('/').filter((k) => k.length > 0);

            const lastKey = keys[keys.length - 1];
            switch (patch.op) {
                case 'replace':
                case 'add': {
                    if (keys[0] === 'world' && !isSafeWorldPatchValue(keys, patch.value)) {
                        console.warn(`[statePatch] Blocked world patch value: ${patch.path}`);
                        break;
                    }

                    let target: Record<string, unknown> = newState;
                    for (let i = 0; i < keys.length - 1; i++) {
                        const key = keys[i];
                        if (target[key] === undefined || typeof target[key] !== 'object' || target[key] === null) {
                            target[key] = {};
                        }
                        target = target[key] as Record<string, unknown>;
                    }
                    const serialized = JSON.stringify(patch.value);
                    if (serialized.length > MAX_PATCH_VALUE_BYTES) {
                        console.warn(`[statePatch] Value too large for ${patch.path} (${serialized.length} bytes), skipping`);
                        break;
                    }
                    target[lastKey] = patch.value;
                    break;
                }
                case 'remove': {
                    if (keys[0] === 'world') {
                        console.warn(`[statePatch] Blocked world remove patch: ${patch.path}`);
                        break;
                    }
                    let target: Record<string, unknown> = newState;
                    for (let i = 0; i < keys.length - 1; i++) {
                        const key = keys[i];
                        if (target[key] === undefined || typeof target[key] !== 'object' || target[key] === null) {
                            break;
                        }
                        target = target[key] as Record<string, unknown>;
                    }
                    delete target[lastKey];
                    break;
                }
            }
        } catch (e) {
            console.error(`Failed to apply patch: ${JSON.stringify(patch)}`, e);
        }
    }

    return newState;
}

/** turn_result の narration / gmEntry を game_state.entries にマージする。 */
export function mergeGmEntryFromTurn(
    state: Record<string, unknown>,
    turnResult: TurnResult,
    modContext?: ModContext,
): Record<string, unknown> {
    const narration = typeof turnResult.narration === 'string' ? turnResult.narration.trim() : '';
    if (!narration || !isValidEntryId(turnResult.turnId)) {
        return state;
    }

    const gmMeta = turnResult.gmEntry;
    const sender = (gmMeta?.sender && typeof gmMeta.sender === 'string' && gmMeta.sender.trim())
        ? gmMeta.sender.trim().slice(0, 120)
        : 'Game Master';

    const entry: GameEntry = {
        id: turnResult.turnId,
        role: 'gm',
        sender,
        content: narration
    };
    const verifiedModContext = parseModContext(modContext);
    if (verifiedModContext) entry.modContext = { ...verifiedModContext };

    if (gmMeta?.speakerNpcId && isValidEntryId(gmMeta.speakerNpcId)) {
        entry.speakerNpcId = gmMeta.speakerNpcId;
    }
    if (gmMeta?.imagePrompt && typeof gmMeta.imagePrompt === 'string') {
        entry.imagePrompt = gmMeta.imagePrompt.slice(0, 2000);
    }
    if (gmMeta?.image && typeof gmMeta.image === 'string') {
        entry.image = gmMeta.image.slice(0, 500);
    }

    const entries = Array.isArray(state.entries) ? [...state.entries] : [];
    const idx = entries.findIndex((e) => typeof e === 'object' && e !== null && (e as GameEntry).id === turnResult.turnId);
    if (idx >= 0) {
        entries[idx] = { ...(entries[idx] as GameEntry), ...entry };
    } else {
        entries.push(entry);
    }

    return { ...state, entries };
}

/** Reward magnitude for completing an NPC-sourced quest hook (0-100 disposition scale). */
const QUEST_COMPLETION_TRUST_REWARD = 10;

function applyFactionReputationUpdates(
    resolvedQuests: unknown,
    reputationOps: unknown,
    forgeFactionIds: Set<string> | undefined,
    worldState: import('./worldStateCore').WorldState
): boolean {
    if (!loadGameRules().enableFactionReputation) { return false; }

    const deltas = parseReputationOps(reputationOps);
    if (Array.isArray(resolvedQuests)) {
        const resolvedIds = new Set(resolvedQuests.filter(isValidEventId));
        if (resolvedIds.size > 0 && worldState.questHooks?.length) {
            const registry = loadGameRules().enableNpcRegistry ? loadNpcRegistry() : undefined;
            deltas.push(...deriveQuestCompletionDeltas(
                worldState.questHooks,
                resolvedIds,
                worldState.recentChanges,
                registry
            ));
        }
    }
    if (deltas.length === 0) { return false; }

    const validIds = forgeFactionIds ?? new Set(Object.keys(worldState.factions));
    worldState.factions = applyPlayerReputationToFactions(worldState.factions, deltas, validIds);
    return true;
}

function completeResolvedQuestHooks(
    resolvedQuests: unknown,
    currentTurn: number,
    worldState: import('./worldStateCore').WorldState
): boolean {
    if (!Array.isArray(resolvedQuests)) { return false; }
    const resolvedIds = new Set(resolvedQuests.filter(isValidEventId));
    if (resolvedIds.size === 0 || !worldState.questHooks?.length) { return false; }

    let changed = false;
    const npcUpdates: NpcMemoryUpdate[] = [];
    for (const hook of worldState.questHooks) {
        if (resolvedIds.has(hook.id) && hook.status === 'active') {
            hook.status = 'completed';
            changed = true;

            if (hook.source === 'npc' && hook.npcId && hook.needId) {
                npcUpdates.push({
                    npcId: hook.npcId,
                    dispositionDelta: { playerTrust: QUEST_COMPLETION_TRUST_REWARD },
                    needUpdates: [{ id: hook.needId, resolved: true }],
                    newMemory: {
                        turn: currentTurn,
                        content: `Player helped resolve: ${hook.title}`,
                        emotionalWeight: 'positive',
                        tags: ['quest-completed']
                    }
                });
            }
        }
    }
    if (npcUpdates.length > 0) {
        applyNpcMemoryUpdates(npcUpdates, currentTurn);
    }
    return changed;
}

/**
 * Process turn_result.json: apply patches, merge GM entry, validate, persist.
 */
/**
 * GM が status.condition/inventory/skills を(スキーマ通りの配列でなく)
 * 単一文字列で返すことがあるため、検証前に寛容に配列へ正規化する。
 * 1フィールドの形違いだけでターン全体を握りつぶさないための緩和策。
 */
function readGameStateRecord(statePath: string): Record<string, unknown> {
    if (!fs.existsSync(statePath)) {
        return { schemaVersion: CURRENT_SCHEMA_VERSION, entries: [] as unknown[] };
    }
    return JSON.parse(fs.readFileSync(statePath, 'utf-8')) as Record<string, unknown>;
}

function applyTurnPatchesAndFog(
    turnResult: TurnResult,
    state: Record<string, unknown>
): Record<string, unknown> {
    let next = state;
    const prevWorld = next.world as GameStateWorld | undefined;
    const prevLocationId = typeof prevWorld?.currentLocationId === 'string'
        ? prevWorld.currentLocationId
        : undefined;

    if (turnResult.statePatch && turnResult.statePatch.length > 0) {
        next = applyStatePatch(next, turnResult.statePatch);
    }

    if (isWorldForgeEnabled()) {
        const forge = loadWorldForge();
        if (forge) {
            let world = (next.world as GameStateWorld | undefined) ?? {};
            world = normalizeFogWorldState(world, forge) ?? world;
            const nextLocationId = typeof world.currentLocationId === 'string'
                ? world.currentLocationId
                : undefined;
            if (nextLocationId && nextLocationId !== prevLocationId) {
                world = applyFogOnLocationVisit(world, forge, nextLocationId);
            }
            const reveal = parseCartographyReveal(turnResult.cartographyReveal);
            if (reveal) {
                world = applyCartographyReveal(world, forge, reveal).world;
            }
            next = { ...next, world };
        }
    }

    return next;
}

function applyGuildTravelDrift(
    state: Record<string, unknown>,
    prevLocationId: string | undefined,
    worldTurn: number
): Record<string, unknown> {
    const rules = loadGameRules();
    if (!guildModeEnabled(rules)) {
        return state;
    }

    const guild = readGuildFromGameState(state);
    if (!guild?.enabled) {
        return state;
    }

    const world = state.world as GameStateWorld | undefined;
    const nextLocationId = typeof world?.currentLocationId === 'string'
        ? world.currentLocationId
        : undefined;

    const prevAt = isLocationAtGuildHall(prevLocationId, guild.hallLocationId);
    const nextAt = isLocationAtGuildHall(nextLocationId, guild.hallLocationId);

    if (prevAt && !nextAt) {
        return recordGuildHallDepart(state, worldTurn);
    }
    if (!prevAt && nextAt) {
        let next = applyGuildHallReturnDrift(state, worldTurn, buildGuildDriftConfig(rules));
        const driftState = readGuildHallDriftState(next);
        const delta = driftState.guildSinceLastVisit;
        if (delta?.changes?.length) {
            const worldState = loadWorldState();
            if (worldState) {
                worldState.recentChanges = mergeGuildVisitChangesIntoRecentChanges(
                    worldState.recentChanges,
                    delta.changes,
                    worldTurn,
                    guild.hallLocationId
                );
                saveWorldState(worldState);
            }
        }
        return next;
    }
    if (prevAt && nextAt) {
        return clearGuildSinceLastVisitReport(state);
    }
    return state;
}

function applyDomainTravelDrift(
    state: Record<string, unknown>,
    prevLocationId: string | undefined,
    worldTurn: number
): Record<string, unknown> {
    const rules = loadGameRules();
    if (!domainModeEnabled(rules) || !isWorldForgeEnabled()) {
        return state;
    }

    const domain = readDomainFromGameState(state);
    if (!domain?.enabled) {
        return state;
    }

    const forge = loadWorldForge();
    if (!forge) {
        return state;
    }

    const world = state.world as GameStateWorld | undefined;
    const nextLocationId = typeof world?.currentLocationId === 'string'
        ? world.currentLocationId
        : undefined;

    const locationToRegion: Record<string, string> = {};
    for (const loc of forge.geography.locations) {
        if (loc.regionId) {
            locationToRegion[loc.id] = loc.regionId;
        }
    }

    const prevIn = isLocationInDomainRegion(prevLocationId, domain.controlledRegionId, locationToRegion);
    const nextIn = isLocationInDomainRegion(nextLocationId, domain.controlledRegionId, locationToRegion);

    if (prevIn && !nextIn) {
        return recordDomainRegionDepart(state, worldTurn);
    }
    if (!prevIn && nextIn) {
        return applyDomainRegionReturnDrift(state, worldTurn, {
            monthDays: rules.domainMonthDays,
            monthlyActions: rules.domainMonthlyActions,
            excludedEventIds: toExclusionSet(rules),
        });
    }
    if (prevIn && nextIn) {
        return clearDomainSinceLastVisitReport(state);
    }
    return state;
}

function applyTurnGameStateFinalize(
    turnResult: TurnResult,
    state: Record<string, unknown>,
    persistWorld: boolean,
    modContext?: ModContext,
): Record<string, unknown> {
    let next = mergeGmEntryFromTurn(state, turnResult, modContext);
    const asGame = next as unknown as import('./types/GameState').GameState;
    next = applyLivingWorldTurnOps(
        turnResult,
        asGame,
        { persistWorld }
    ) as unknown as Record<string, unknown>;
    next = applyDomainTurnOps(
        turnResult,
        next as unknown as import('./types/GameState').GameState
    ) as unknown as Record<string, unknown>;
    next = applyGuildTurnOps(
        turnResult,
        next as unknown as import('./types/GameState').GameState
    ) as unknown as Record<string, unknown>;
    return normalizeStatusArrayFields(next);
}

/** Re-apply turn_result onto base state (patches, GM entry, LW game_state fields). */
export function applyTurnResultToGameState(
    turnResult: TurnResult,
    baseState: Record<string, unknown>,
    persistWorld = true,
    modContext?: ModContext,
): Record<string, unknown> {
    const prevWorld = baseState.world as GameStateWorld | undefined;
    const prevLocationId = typeof prevWorld?.currentLocationId === 'string'
        ? prevWorld.currentLocationId
        : undefined;
    let patched = applyTurnPatchesAndFog(turnResult, baseState);

    const elapsedWorldTurns = clampElapsedWorldTurns(
        turnResult.elapsedWorldTurns,
        ABSOLUTE_MAX_BULK_WORLD_STEPS
    );
    if (persistWorld && elapsedWorldTurns > 0) {
        const simResult = persistWorldSimulationSteps(elapsedWorldTurns, ABSOLUTE_MAX_BULK_WORLD_STEPS);
        if (!simResult.ok) {
            console.warn(`[statePatch] elapsedWorldTurns skipped (reapply): ${simResult.reason}`);
        }
    }

    const ws = loadWorldState();
    if (ws) {
        patched = applyDomainTravelDrift(patched, prevLocationId, ws.worldTurn);
        patched = applyGuildTravelDrift(patched, prevLocationId, ws.worldTurn);
    }
    return applyTurnGameStateFinalize(turnResult, patched, persistWorld, modContext);
}

function normalizeStatusArrayFields(state: Record<string, unknown>): Record<string, unknown> {
    const status = state.status;
    if (!status || typeof status !== 'object' || Array.isArray(status)) {
        return state;
    }
    const s = status as Record<string, unknown>;
    const next: Record<string, unknown> = { ...s };
    let changed = false;
    for (const field of ['condition', 'inventory', 'skills']) {
        const value = next[field];
        if (typeof value === 'string') {
            next[field] = value.trim() ? [value] : [];
            changed = true;
        }
    }
    return changed ? { ...state, status: next } : state;
}

export function processTurnResult(
    turnResult: TurnResult,
    acceptedTurnContext?: AcceptedTurnCommitContext,
    modContext?: ModContext,
    modAuthorization?: ModCanonicalAuthorization,
    persistence?: { partial: boolean; failedTargets: string[]; committed?: boolean },
): TurnResult | false {
    const statePath = getGameStatePath();
    if (!statePath) {
        return false;
    }
    if (modAuthorization && !isModCanonicalAuthorizationCurrent(modAuthorization)) {
        console.error('[statePatch] MOD activation authorization is no longer current.');
        return false;
    }

    let worldDeferralOpen = false;
    let npcDeferralOpen = false;
    try {
        flushScheduledCommercePersist();
        worldDeferralOpen = beginWorldStateWriteDeferral();
        npcDeferralOpen = beginNpcRegistryWriteDeferral();
        if (!worldDeferralOpen || !npcDeferralOpen) {
            throw new Error('Accepted Turn side-effect deferral is already active');
        }
        let state = readGameStateRecord(statePath);
        const hostKnowledge = Object.prototype.hasOwnProperty.call(state, 'narrativeKnowledge')
            ? state.narrativeKnowledge
            : undefined;
        // The offer was made from these. Later steps replace or extend them.
        const beforeInitiative = { narrativeInitiative: state.narrativeInitiative, narrativeWorld: state.narrativeWorld, narrativeKeepsakes: state.narrativeKeepsakes, narrativeTies: state.narrativeTies, narrativeTechniques: state.narrativeTechniques, narrativeFight: state.narrativeFight, mood: state.mood, gameOver: state.gameOver, narrativeMemory: state.narrativeMemory,
            narrativeKnowledge: state.narrativeKnowledge, world: state.world,
            entries: Array.isArray(state.entries) ? [...state.entries] : [] };
        const initiativeContext = initiativeContextForTurn(), fights = fightForTurn(beforeInitiative);
        const worldTime = worldTimeContextForTurn(initiativeContext);
        const baseRevision = readStateRevision(state);
        const beforeHash = hashGameState(state);

        const prevWorld = state.world as GameStateWorld | undefined;
        const prevLocationId = typeof prevWorld?.currentLocationId === 'string'
            ? prevWorld.currentLocationId
            : undefined;

        state = applyTurnPatchesAndFog(turnResult, state);

        const elapsedWorldTurns = clampElapsedWorldTurns(
            turnResult.elapsedWorldTurns,
            ABSOLUTE_MAX_BULK_WORLD_STEPS
        );
        if (elapsedWorldTurns > 0) {
            if (modAuthorization && !isModCanonicalAuthorizationCurrent(modAuthorization)) return false;
            const simResult = persistWorldSimulationSteps(elapsedWorldTurns, ABSOLUTE_MAX_BULK_WORLD_STEPS);
            if (!simResult.ok) {
                console.warn(`[statePatch] elapsedWorldTurns skipped: ${simResult.reason}`);
            }
        }

        const worldStateForDrift = loadWorldState();
        if (worldStateForDrift) {
            state = applyDomainTravelDrift(state, prevLocationId, worldStateForDrift.worldTurn);
            state = applyGuildTravelDrift(state, prevLocationId, worldStateForDrift.worldTurn);
        }

        const priorGmTurns = Array.isArray(state.entries)
            ? (state.entries as unknown[]).filter((e) => typeof e === 'object' && e !== null && (e as GameEntry).role === 'gm' && !isFightScene((e as GameEntry).id)).length
            : 0;
        const forgeFactionIds = isWorldForgeEnabled()
            ? new Set(loadWorldForge()?.factions.map((f) => f.id) ?? [])
            : undefined;

        let worldStateDirty = false;
        const worldState = loadWorldState();
        const worldAfterFog = state.world as GameStateWorld | undefined;
        const visitedLocationId = typeof worldAfterFog?.currentLocationId === 'string'
            ? worldAfterFog.currentLocationId
            : undefined;
        if (worldState) {
            if (applyFactionReputationUpdates(
                turnResult.resolvedQuests,
                turnResult.reputationOps,
                forgeFactionIds,
                worldState
            )) {
                worldStateDirty = true;
            }
            if (completeResolvedQuestHooks(turnResult.resolvedQuests, priorGmTurns + 1, worldState)) {
                worldStateDirty = true;
            }
            if (
                prevLocationId
                && visitedLocationId
                && visitedLocationId !== prevLocationId
                && (loadGameRules().enableCommerce || loadGameRules().enableNpcAgency)
            ) {
                recordLocationVisit(worldState, prevLocationId, worldState.markets);
                worldStateDirty = true;
            }
            if (worldStateDirty) {
                if (modAuthorization && !isModCanonicalAuthorizationCurrent(modAuthorization)) return false;
                saveWorldState(worldState);
            }
        }

        let commitState = applyTurnGameStateFinalize(turnResult, state, true, modContext);

        const freshDisk = readGameStateRecord(statePath);
        if (readStateRevision(freshDisk) > baseRevision) {
            commitState = applyTurnResultToGameState(turnResult, freshDisk, false, modContext);
        }

        pendingAutoLocationImage = undefined;
        const worldAfterTurn = commitState.world as GameStateWorld | undefined;
        const nextLocationId = typeof worldAfterTurn?.currentLocationId === 'string'
            ? worldAfterTurn.currentLocationId
            : undefined;
        const gmTurnCount = countGmTurns(commitState.entries);
        if (nextLocationId && nextLocationId !== prevLocationId && isWorldForgeEnabled()) {
            const cartographyConfig = vscode.workspace.getConfiguration('textAdventure.cartography');
            const enabled = cartographyConfig.get<boolean>('autoLocationImage', false);
            const cooldownTurns = normalizeAutoImageCooldownTurns(
                cartographyConfig.get('autoLocationImageCooldownTurns')
            );
            if (shouldTriggerAutoLocationImage({
                enabled,
                comfyConfigured: isComfyUiConfigured(
                    vscode.workspace.getConfiguration('textAdventure').get<string>('imageGen.comfyuiUrl', ''),
                    (() => {
                        const ws = getWorkspacePath();
                        return ws ? loadImageGenConfig(ws) : undefined;
                    })()
                ),
                cooldownTurns,
                prevLocationId,
                newLocationId: nextLocationId,
                lastGeneratedLocationId: worldAfterTurn?.lastGeneratedLocationId,
                lastAutoImageGmTurn: worldAfterTurn?.lastAutoImageGmTurn,
                currentGmTurn: gmTurnCount,
            })) {
                pendingAutoLocationImage = { locationId: nextLocationId, gmTurn: gmTurnCount };
            }
        }

        const proposesNarrative = Boolean(turnResult.narrativeMemoryProposals?.length || turnResult.narrativeKnowledgeProposals?.length);
        const names = proposesNarrative
            ? Object.fromEntries(Object.entries(loadNpcRegistry().npcs).map(([id, npc]) => [id, npc.name])) : {};
        const companions: Record<string, string> = {};
        for (const id of proposesNarrative ? getPartyMemberIds() : []) {
            const member = loadCharacterById(id);
            if (member?.name && member.controlledBy !== 'player' && id !== getActiveCharacterId()) companions[id] = member.name;
        }
        if (turnResult.narrativeMemoryProposals?.length) {
            commitState.narrativeMemory = appendNarrativeProposals(commitState, turnResult.narrativeMemoryProposals,
                loadGameRules().narrativeMemoryMode ?? 'auto', names, turnResult.turnId, turnResult.playerAction ?? '', companions);
        }
        if (hostKnowledge === undefined) delete commitState.narrativeKnowledge;
        else commitState.narrativeKnowledge = hostKnowledge;
        const knowledge = applyNarrativeKnowledgeProposals(
            commitState,
            turnResult.narrativeKnowledgeProposals,
            loadGameRules().narrativeMemoryMode ?? 'auto',
            turnResult.turnId,
            turnResult.playerAction ?? '',
            names,
            companions,
        );
        if (knowledge) commitState.narrativeKnowledge = knowledge;
        else delete commitState.narrativeKnowledge;
        const playerAction = turnResult.playerAction ?? '';
        const worldTimeline = recordWorldTurn(beforeInitiative, commitState, {
            area: turnResult.area, news: turnResult.news, elapsedDays: elapsedWorldTurns, playerAction,
            worldDayAfter: worldTime.worldDay === undefined ? undefined : loadWorldState()?.worldTurn,
            confided: turnResult.narrativeKnowledgeProposals?.some((p) => (p as { visibility?: unknown } | null)?.visibility !== 'public'),
        }, turnResult.turnId, worldTime);
        if (worldTimeline) commitState.narrativeWorld = worldTimeline;
        else delete commitState.narrativeWorld;
        const initiative = applyInitiativeReport(beforeInitiative, commitState, turnResult.initiative, turnResult.turnId, initiativeContext,
            (id) => resolveWorldReport(beforeInitiative, commitState, id, turnResult.turnId, playerAction, worldTime));
        if (initiative) commitState.narrativeInitiative = initiative;
        else delete commitState.narrativeInitiative;
        const keepsakes = recordKeepsakeReport(beforeInitiative, commitState, turnResult.keepsake, turnResult.turnId, keepsakeContextForTurn(turnResult.keepsake));
        if (keepsakes) commitState.narrativeKeepsakes = keepsakes;
        else delete commitState.narrativeKeepsakes;
        const ties = recordTieReport(beforeInitiative, commitState, turnResult.ties, turnResult.turnId, tieContextForTurn(turnResult.ties));
        if (ties) commitState.narrativeTies = ties;
        else delete commitState.narrativeTies;
        const techniques = recordTechniqueReport(beforeInitiative, commitState, turnResult.technique, turnResult.turnId, techniqueContextForTurn(turnResult.technique, fights.ctx.on));
        if (techniques) commitState.narrativeTechniques = techniques;
        else delete commitState.narrativeTechniques;
        const fight = recordFightReport(fights.state, commitState, turnResult.fight, turnResult.turnId, playerAction, fights.ctx);
        if (fight) commitState.narrativeFight = fight;
        else delete commitState.narrativeFight;
        const schemaErrors = validateGameState(commitState);
        if (schemaErrors.length > 0) {
            console.error(`[statePatch] Validation failed after turn: ${schemaErrors.join('; ')}`);
            vscode.window.showErrorMessage(t('extension.error.gameStateLoad') + ' (Schema Violation)');
            return false;
        }

        const afterHash = hashGameState(commitState);
        if (modAuthorization && !isModCanonicalAuthorizationCurrent(modAuthorization)) {
            console.error('[statePatch] MOD activation authorization changed before game_state commit.');
            return false;
        }
        const commit = commitGameState(commitState, {
            mode: 'salvage',
            baseRevision,
            mergeProfile: 'turn',
            ...(acceptedTurnContext
                ? {
                    runtimeAcceptedTurnWitnessMode: 'install' as const,
                    runtimeAcceptedTurnWitness: buildAcceptedTurnWitness(acceptedTurnContext),
                }
                : {}),
        });
        if (!commit.ok) {
            console.error(
                `[statePatch] commitGameState ${commit.action}; skipping discovery/resource ledger writes.`,
                commit.reason
            );
            return false;
        }

        if (persistence) { persistence.committed = true; }
        const worldPublished = commitWorldStateWriteDeferral();
        worldDeferralOpen = false;
        const npcPublished = commitNpcRegistryWriteDeferral();
        npcDeferralOpen = false;
        if (!worldPublished || !npcPublished) {
            if (persistence) {
                persistence.partial = true;
                if (!worldPublished) persistence.failedTargets.push('world');
                if (!npcPublished) persistence.failedTargets.push('npc');
            }
            console.error(
                '[statePatch] Accepted game_state committed but deferred world side-ledger publication failed;',
                'the Accepted witness prevents retry from advancing the world twice.',
                { worldPublished, npcPublished }
            );
        }

        if (acceptedTurnContext) {
            try {
                const wsPath = getWorkspacePath();
                if (wsPath) {
                    recordAcceptedTurnAfterCommit(wsPath, acceptedTurnContext);
                }
            } catch (e) {
                if (persistence) { persistence.partial = true; persistence.failedTargets.push('accepted-turn-ledger'); }
                console.error(
                    '[statePatch] accepted-turn ledger persistence failed after canonical Accepted commit;',
                    'canonical witness retained for restart repair.',
                    e
                );
            }
        }

        try {
            const ledgerOutcome = persistTurnLedgersAfterCommit({
                discoveryOpsPresent: Array.isArray(turnResult.discoveryOps) && turnResult.discoveryOps.length > 0,
                campaignResourceOpsPresent: Array.isArray(turnResult.campaignResourceOps)
                    && turnResult.campaignResourceOps.length > 0,
                settlementLayoutOpsPresent: shouldAttemptSettlementLayoutPersist(turnResult),
                vehicleOpsPresent: shouldAttemptVehiclePersist(turnResult)
                    || shouldAttemptMobileBasePersist(turnResult),
                applyDiscovery: () => tryApplyDiscoveryTurnOps(turnResult),
                applyCampaignResources: () => tryApplyCampaignResourceTurnOps(turnResult),
                applySettlementLayout: () => tryApplySettlementLayoutTurnOps(turnResult),
                applyVehicleState: () => {
                    const vehicle = tryApplyVehicleTurnOps(turnResult);
                    const mobile = tryApplyMobileBaseTurnOps(turnResult);
                    return {
                        ok: vehicle.ok && mobile.ok,
                        applied: vehicle.applied || mobile.applied,
                    };
                },
            });
            if (!ledgerOutcome.ok) {
                if (persistence) { persistence.partial = true; persistence.failedTargets.push(...ledgerOutcome.failedTargets); }
                console.error(
                    '[statePatch] partial cross-ledger persist after game_state commit;',
                    'game_state retained per compensation policy.',
                    {
                        partial: ledgerOutcome.partial,
                        failedTargets: ledgerOutcome.failedTargets,
                        discoveryApplied: ledgerOutcome.discoveryApplied,
                        campaignResourcesApplied: ledgerOutcome.campaignResourcesApplied,
                        settlementLayoutApplied: ledgerOutcome.settlementLayoutApplied,
                        vehicleStateApplied: ledgerOutcome.vehicleStateApplied,
                    }
                );
            }
        } catch (e) {
            if (persistence) { persistence.partial = true; persistence.failedTargets.push('secondary-ledgers'); }
            console.error(
                '[statePatch] post-commit secondary ledger persistence threw;',
                'game_state retained per compensation policy.',
                e
            );
        }

        // Story-declared combat dispatches here, at the Accepted correlation
        // boundary after the commit. Starting earlier would let the AI's
        // returned `status` -- owned by the 'turn' merge profile -- revert
        // combat-driven state. Never throws: the turn is already durable.
        if (Array.isArray(turnResult.encounterOps) && turnResult.encounterOps.length > 0) {
            const identity = acceptedTurnContext
                ? {
                    campaignInstanceId: acceptedTurnContext.identity.campaignInstanceId,
                    timelineEpochId: acceptedTurnContext.identity.timelineEpochId,
                    acceptedTurnId: acceptedTurnContext.identity.turnId,
                    sourceCampaignRevision: Math.max(0, baseRevision),
                }
                : undefined;
            tryApplyEncounterTurnOps(
                turnResult,
                loadRulesInPlay().enableStoryCombat === true,
                identity,
                safePartyMemberIds(),
                safeProtagonistEntityId(),
            );
        }

        const appliedAt = new Date().toISOString();
        const enriched: TurnResult = {
            ...turnResult,
            beforeHash,
            afterHash,
            appliedAt
        };

        try {
            const wsPath = getWorkspacePath();
            if (wsPath) {
                const journalPath = path.join(wsPath, 'state_journal.ndjson');
                try {
                    if (fs.existsSync(journalPath)) {
                        const stats = fs.statSync(journalPath);
                        if (stats.size > 10 * 1024 * 1024) {
                            const backupPath = `${journalPath}.bak`;
                            if (fs.existsSync(backupPath)) {
                                fs.unlinkSync(backupPath);
                            }
                            fs.renameSync(journalPath, backupPath);
                        }
                    }
                } catch (e) {
                    console.error('Failed to rotate state_journal.ndjson', e);
                }

                try {
                    fs.appendFileSync(journalPath, JSON.stringify(enriched) + '\n', 'utf-8');
                } catch (e) {
                    if (persistence) { persistence.partial = true; persistence.failedTargets.push('journal'); }
                    console.error('Failed to append state_journal.ndjson after Accepted commit', e);
                }
            }
        } catch (e) {
            if (persistence) { persistence.partial = true; persistence.failedTargets.push('journal'); }
            console.error('[statePatch] post-commit journal setup threw; game_state retained per compensation policy.', e);
        }

        return enriched;
    } catch (e) {
        console.error('Error processing turn result', e);
        vscode.window.showErrorMessage(t('extension.error.gameStateLoad'));
        return false;
    } finally {
        if (worldDeferralOpen) {
            rollbackWorldStateWriteDeferral();
        }
        if (npcDeferralOpen) {
            rollbackNpcRegistryWriteDeferral();
        }
    }
}
