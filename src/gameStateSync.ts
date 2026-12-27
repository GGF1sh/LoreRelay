import { recoverWaterNavigation } from './waterNavigationStore';
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import type { GameEntry, GameState, HiddenDiceEntry, ProfileUpdate, SceneSprite } from './types/GameState';
import { applyNpcMemoryUpdates, parseNpcMemoryUpdatesFromGameState } from './npcRegistry';
import { loadGameRules } from './gameRules';
import { findConsistencyWarnings } from './protagonistControlCore';
import { isValidEntryId } from './entryId';
import { entriesBeforeHistory } from './checkpoint';
import { archivedEntryTest } from './memoryBank';
import { filterValidCharacterIds, resolveCharacterJsonPath } from './characterId';
import { validateGameState } from './validateGameState';
import { salvageGameStateFromUnknown } from './gameStateSanitize';
import { migrateGameState, CURRENT_SCHEMA_VERSION } from './migrateGameState';
import { getActiveWorkspaceFolder, writeJsonAtomic } from './workspacePaths';

export interface GameStateSyncDeps {
    getPanel(): vscode.WebviewPanel | undefined;
    getGameStatePath(): string | undefined;
    getWorkspacePath(): string | undefined;
    getSkillDir(): string | undefined;
    getHistoryPath(): string | undefined;
    processProfileUpdates(updates: ProfileUpdate[], entryId?: string): void;
    maybeSuggestArchive(): void;
    appendGmBridgeLog(line: string): void;
    /** New messages are in the log and on disk. */
    onHistoryGrown?(): void;
    onRelayRequestSettled?(requestId: string, outcome: 'accepted' | 'failed'): void;
}

let deps: GameStateSyncDeps | undefined;

/** Names of party characters with controlledBy === 'player'. Does not create directories. */
function playerControlledPartyNames(): string[] {
    const folder = getActiveWorkspaceFolder();
    if (!folder) return [];
    const charDir = path.join(folder.uri.fsPath, 'characters');
    const partyPath = path.join(charDir, 'party.json');
    if (!fs.existsSync(partyPath)) return [];
    let raw: unknown;
    try {
        raw = JSON.parse(fs.readFileSync(partyPath, 'utf8'));
    } catch {
        return [];
    }
    if (!Array.isArray(raw)) return [];
    const names: string[] = [];
    const seen = new Set<string>();
    const ids = filterValidCharacterIds(raw.filter((item): item is string => typeof item === 'string'));
    for (const id of ids) {
        const filePath = resolveCharacterJsonPath(charDir, id);
        if (!filePath || !fs.existsSync(filePath)) continue;
        try {
            const profile = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { controlledBy?: unknown; name?: unknown };
            if (profile?.controlledBy !== 'player' || typeof profile.name !== 'string') continue;
            const name = profile.name.trim();
            if (!name || seen.has(name)) continue;
            seen.add(name);
            names.push(name);
        } catch {
            continue;
        }
    }
    return names;
}

function buildNpcTrustLookup(): NpcTrustLookup {
    if (!loadGameRules().enableNpcRegistry) {
        return { readTrust: () => readNpcPlayerTrust(undefined) };
    }
    const registry = loadNpcRegistry();
    return {
        readTrust(npcId: string) {
            return readNpcPlayerTrust(registry.npcs[npcId]?.disposition?.playerTrust);
        },
    };
}

let gameEntryHistory: GameEntry[] = [];
const seenEntryIds = new Set<string>();
let schemaWarningShown = false;
let lastGoodGameState: Record<string, unknown> | undefined;
let gameStateSyncSeq = 0;
import { processTurnResult, takeAutoLocationImageRequest } from './statePatch';
import {
    ensureAcceptedTurnWriterLease,
    ensureAcceptedTurnScopeForVerifiedRelayResult,
    preflightAcceptedTurn,
    quarantineRetainedTurnResult,
    runAcceptedTurnSingleFlight,
} from './acceptedTurnReplayGuard';
import type { TurnResultFileOutcome } from './acceptedTurnReplayGuardCore';
import { queueAutoLocationImageSilent } from './autoLocationImageRunner';
import { markTurnResultHandled } from './turnResultFallback';
import { getActiveModContributions } from './mods/modActivationGateHost';
import { localizeModLoreLabels } from './mods/contributions/modLocalizationCore';
import { getConfiguredLocale, t } from './i18n';
import { isParlorMode } from './experience';
import { currentLineId, forgetPrompt, isBeingChanged, isStrayReply } from './worldLineStoreCore';
import { handleGameStateMedia, handleTurnResultMedia } from './mediaAgent';
import { pushGameStateToRemoteClients } from './remotePlayServer';
import { pushScenarioDirectorToWebview } from './scenarioDirector';
import { pushPartyDirectorToWebview } from './partyDirector';
import { pushWorldViewToWebview } from './worldView';
import { isAllowedImagePath, toWebviewSafeMediaRef } from './mediaPaths';
import type { TurnResult } from './types/TurnResult';
import { loadWorldForge } from './worldForge';
import { loadWorldState, isWorldStateEnabled } from './worldState';
import { buildLocationImagePrompt } from './locationImageBuilder';
import { shouldAutoGenerateForLocation, markLocationAutoGenerated } from './locationImageTracker';
import { enqueueImageGeneration, getResolvedImageMode } from './imageGenRunner';
import { commitGameState } from './stateManager';
import { scheduleProtagonistBootstrap } from './protagonistBootstrap';
import { loadNpcRegistry } from './npcRegistry';
import { readNpcPlayerTrust, type NpcTrustLookup } from './npcWhereaboutsTrustCore';
import {
    sanitizeGameStateForWebview,
    sanitizeTurnResultForWebview,
} from './gameStateWebviewSanitize';
import {
    validateTurnResultForPendingRelayRequest,
} from './antigravityRelayBridgeCore';
import {
    clearPendingAntigravityRelayRequest,
    readPendingAntigravityRelayRequest,
} from './antigravityRelayBridgeHost';
import {
    acquireModCanonicalAuthorization,
    areModCanonicalWritesAllowed,
    isModCanonicalAuthorizationCurrent,
} from './mods/modActivationGateHost';

export { isAllowedImagePath };

let fileWatcher: vscode.FileSystemWatcher | undefined;
let turnResultWatcher: vscode.FileSystemWatcher | undefined;
let debounceTimer: NodeJS.Timeout | undefined;
let lastProcessedTurnHash: {
    rawHash: string;
    campaignInstanceId: string;
    timelineEpochId: string;
} | undefined;
/** Entry IDs already seen when applying game_state (for MediaAgent new-entry detection). */
const knownStateEntryIds = new Set<string>();
/** Host-issued provenance awaiting the matching Accepted GM entry watcher event. */
const trustedAcceptedModContextByEntryId = new Map<string, GameEntry['modContext']>();

export function resetTurnResultProcessingStateForTests(): void {
    lastProcessedTurnHash = undefined;
    knownStateEntryIds.clear();
    trustedAcceptedModContextByEntryId.clear();
}

export function getLastProcessedTurnHashForTests(): string {
    return lastProcessedTurnHash?.rawHash ?? '';
}

export function clearTurnResultRawHashAuthorityForEpochChange(): void {
    lastProcessedTurnHash = undefined;
}

export function initGameStateSync(syncDeps: GameStateSyncDeps): void {
    deps = syncDeps;
}

function requireDeps(): GameStateSyncDeps {
    if (!deps) {
        throw new Error('GameStateSync not initialized — call initGameStateSync() in activate()');
    }
    return deps;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isValidGameEntry(value: unknown): value is GameEntry {
    if (!isRecord(value)) {
        return false;
    }
    return (
        isValidEntryId(value.id) &&
        (value.role === 'gm' || value.role === 'user') &&
        typeof value.sender === 'string' &&
        typeof value.content === 'string'
    );
}

export function getGameEntryHistory(): GameEntry[] {
    return gameEntryHistory;
}

/** 最後に検証済みの game_state（ディスク再読み込み回避用）。 */
export function getCachedGameState(): Record<string, unknown> | undefined {
    return lastGoodGameState;
}

export function isGameOverActiveCached(): boolean {
    const state = lastGoodGameState;
    if (!state || typeof state.gameOver !== 'object' || state.gameOver === null) {
        return false;
    }
    return Boolean((state.gameOver as Record<string, unknown>).active);
}

export function setGameEntryHistory(entries: GameEntry[]): void {
    gameEntryHistory = entries;
}

export function getSeenEntryIds(): Set<string> {
    return seenEntryIds;
}

export function syncSeenEntryIdsFromHistory(): void {
    seenEntryIds.clear();
    for (const e of gameEntryHistory) {
        if (e.id) {
            seenEntryIds.add(e.id);
        }
    }
}

/** 履歴配列と seen ID をまとめて更新する（Undo / Rewind / Checkpoint 用）。 */
export function setGameEntryHistoryWithSeenIds(entries: GameEntry[], seenIds?: Iterable<string>): void {
    gameEntryHistory = entries;
    seenEntryIds.clear();
    if (seenIds) {
        for (const id of seenIds) {
            seenEntryIds.add(id);
        }
    } else {
        syncSeenEntryIdsFromHistory();
    }
}

export function loadHistoryFromDisk(): void {
    const d = requireDeps();
    const histPath = d.getHistoryPath();
    if (!histPath || !fs.existsSync(histPath)) {
        return;
    }
    try {
        const entries: GameEntry[] = JSON.parse(fs.readFileSync(histPath, 'utf-8'));
        if (Array.isArray(entries)) {
            for (const e of entries) {
                if (isValidGameEntry(e) && !seenEntryIds.has(e.id)) {
                    seenEntryIds.add(e.id);
                    gameEntryHistory.push(e);
                }
            }
        }
    } catch (e) {
        console.error('Error loading game_history.json:', e);
    }
}

export function saveHistoryToDisk(): boolean {
    const d = requireDeps();
    const histPath = d.getHistoryPath();
    if (!histPath) {
        return false;
    }
    const workspaceRoot = d.getWorkspacePath() ?? path.dirname(histPath);
    if (!areModCanonicalWritesAllowed(workspaceRoot)) return false;
    try {
        writeJsonAtomic(histPath, gameEntryHistory, true);
        return true;
    } catch (e) {
        console.error('Error saving game_history.json:', e);
        return false;
    }
}

/** The folder now holds another story. Nothing of the one before may be shown or written again. */
export function forgetStoryInMemory(): void {
    lastGoodGameState = undefined;
    trustedAcceptedModContextByEntryId.clear();
    knownStateEntryIds.clear();
    replaceHistoryFromDisk();
}

/** Saga アーカイブ後に game_history.json の変更をメモリ上の履歴へ反映する */
export function replaceHistoryFromDisk(): void {
    gameEntryHistory = [];
    seenEntryIds.clear();
    loadHistoryFromDisk();
}

export function safeImageUri(imagePath: string): string | undefined {
    const panel = requireDeps().getPanel();
    if (!imagePath || !isAllowedImagePath(imagePath) || !panel) {
        return undefined;
    }
    return panel.webview.asWebviewUri(vscode.Uri.file(path.normalize(imagePath))).toString();
}

function resolveSpriteForWebview(sprite: SceneSprite | string | undefined): SceneSprite | undefined {
    if (!sprite) {
        return undefined;
    }
    if (typeof sprite === 'string') {
        const uri = safeImageUri(sprite);
        return uri ? { image: uri, position: 'center' } : undefined;
    }
    const out: SceneSprite = { ...sprite };
    if (out.image) {
        const uri = safeImageUri(out.image);
        if (!uri) {
            return undefined;
        }
        out.image = uri;
    }
    return out;
}

export async function sendCurrentState(retryCount = 0, fullHistory = false): Promise<void> {
    const d = requireDeps();
    const statePath = d.getGameStatePath();
    const panel = d.getPanel();
    if (!statePath || !panel) {
        return;
    }
    const workspaceRoot = d.getWorkspacePath();
    if (workspaceRoot && !areModCanonicalWritesAllowed(workspaceRoot)) {
        return;
    }

    try {
        if (workspaceRoot) recoverWaterNavigation(workspaceRoot);
        if (fs.existsSync(statePath)) {
            const raw = fs.readFileSync(statePath, 'utf-8');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            let state = JSON.parse(raw);

            // Auto-migrate legacy game_state.json (v1: no schemaVersion field)
            const { state: migratedState, migrated, fromVersion } = migrateGameState(state);
            if (migrated) {
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                state = migratedState;
                try {
                    commitGameState(state);
                    console.log(
                        `[LoreRelay] game_state.json auto-migrated v${fromVersion} → v${CURRENT_SCHEMA_VERSION}`
                    );
                } catch (e) {
                    console.error('[LoreRelay] Failed to save migrated game_state.json:', e);
                }
            }

            const schemaErrors = validateGameState(state);
            let activeState = state as Record<string, unknown>;
            let hadSchemaErrors = false;

            if (schemaErrors.length > 0) {
                const salvaged = salvageGameStateFromUnknown(state);
                const salvageErrors = salvaged ? validateGameState(salvaged) : ['salvage failed'];
                if (salvaged && salvageErrors.length === 0) {
                    activeState = salvaged;
                    state = salvaged;
                    hadSchemaErrors = false;
                    schemaWarningShown = false;
                    const recoveredLine = '[LoreRelay] game_state.json recovered via salvage';
                    console.log(recoveredLine);
                    d.appendGmBridgeLog(recoveredLine);
                    try {
                        commitGameState(salvaged);
                    } catch (e) {
                        console.error('[LoreRelay] Failed to persist salvaged game_state.json:', e);
                    }
                } else {
                    hadSchemaErrors = true;
                    const summary = schemaErrors.join('; ');
                    const logLine = `[LoreRelay] game_state.json schema violation: ${summary}`;
                    console.warn(logLine);
                    d.appendGmBridgeLog(logLine);
                    try {
                        const invalidPath = path.join(path.dirname(statePath), 'game_state.invalid.latest.json');
                        writeJsonAtomic(invalidPath, state);
                    } catch (e) {
                        console.error('Failed to save game_state.invalid.latest.json:', e);
                    }
                    if (!schemaWarningShown) {
                        schemaWarningShown = true;
                        vscode.window.showWarningMessage(
                            'LoreRelay: game_state.json has schema errors — showing last good state. Check "LoreRelay: GM Bridge" output for details.'
                        );
                    }
                    if (lastGoodGameState) {
                        activeState = lastGoodGameState;
                    } else {
                        panel.webview.postMessage({
                            type: 'gameStateUpdate',
                            syncSeq: ++gameStateSyncSeq,
                            schemaErrors
                        });
                        return;
                    }
                }
            } else {
                schemaWarningShown = false;
                
                // --- Location Change Image Generation Hook (legacy imageGen.autoOnLocationChange) ---
                const cartographyAuto = vscode.workspace.getConfiguration('textAdventure.cartography')
                    .get<boolean>('autoLocationImage', false);
                if (!cartographyAuto && lastGoodGameState) {
                    const oldLocationId = isRecord(lastGoodGameState.world)
                        && typeof lastGoodGameState.world.currentLocationId === 'string'
                        ? lastGoodGameState.world.currentLocationId
                        : undefined;
                    const newLocationId = isRecord(activeState.world)
                        && typeof activeState.world.currentLocationId === 'string'
                        ? activeState.world.currentLocationId
                        : undefined;

                    if (oldLocationId && newLocationId && newLocationId !== oldLocationId) {
                        const config = vscode.workspace.getConfiguration('textAdventure.imageGen');
                        if (config.get<boolean>('autoOnLocationChange', false) && shouldAutoGenerateForLocation(newLocationId)) {
                            const forge = loadWorldForge();
                            if (forge) {
                                const worldState = isWorldStateEnabled() ? loadWorldState() : undefined;
                                const prompt = buildLocationImagePrompt(forge, newLocationId, worldState);
                                if (prompt) {
                                    const mode = getResolvedImageMode();
                                    if (enqueueImageGeneration(prompt, mode, `loc:${newLocationId}`)) {
                                        markLocationAutoGenerated(newLocationId);
                                    }
                                }
                            }
                        }
                    }
                }
                // ---------------------------------------------

                lastGoodGameState = JSON.parse(JSON.stringify(activeState)) as Record<string, unknown>;
                try {
                    const goodPath = path.join(path.dirname(statePath), 'last_good_game_state.json');
                    writeJsonAtomic(goodPath, state);
                } catch (e) {
                    console.error('Failed to save last_good_game_state.json:', e);
                }
            }

            if (!hadSchemaErrors && Array.isArray(state.profileUpdates) && state.profileUpdates.length > 0) {
                const source = Array.isArray(state.entries)
                    ? (state.entries as Array<{ id?: unknown; role?: unknown }>).filter(entry => entry?.role === 'gm').pop()?.id : undefined;
                d.processProfileUpdates(state.profileUpdates as ProfileUpdate[], typeof source === 'string' ? source : undefined);
                delete state.profileUpdates;
                commitGameState(state, { consumedKeys: ['profileUpdates'] });
            }

            if (!hadSchemaErrors && Array.isArray(state.npcMemoryUpdates) && state.npcMemoryUpdates.length > 0) {
                if (loadGameRules().enableNpcRegistry) {
                    const currentTurn = gameEntryHistory.length;
                    const updates = parseNpcMemoryUpdatesFromGameState(state.npcMemoryUpdates);
                    applyNpcMemoryUpdates(updates, currentTurn);
                }
                delete state.npcMemoryUpdates;
                commitGameState(state, { consumedKeys: ['npcMemoryUpdates'] });
            }

            let historyUpdated = false;
            // Messages that became a chapter are still in the save. They must not come back as new ones.
            const older = new Set((Array.isArray(activeState.entries)
                ? entriesBeforeHistory(activeState.entries as GameEntry[], gameEntryHistory, () => archivedEntryTest(path.dirname(statePath)))
                : []).map(e => e?.id));
            if (!hadSchemaErrors && state.entries && Array.isArray(state.entries)) {
                state.entries.forEach((rawEntry: unknown) => {
                    if (!isValidGameEntry(rawEntry) || older.has(rawEntry.id)) {
                        return;
                    }
                    const entry = rawEntry;
                    const histIdx = gameEntryHistory.findIndex((e) => e.id === entry.id);
                    if (histIdx >= 0) {
                        const prev = gameEntryHistory[histIdx];
                        const next: GameEntry = { ...prev };
                        let changed = false;
                        const setIfString = (key: keyof Pick<GameEntry, 'role' | 'sender' | 'content' | 'image' | 'imagePrompt' | 'editedAt'>) => {
                            const value = entry[key];
                            if (typeof value === 'string' && value !== next[key]) {
                                (next as any)[key] = value;
                                changed = true;
                            }
                        };
                        setIfString('role');
                        setIfString('sender');
                        setIfString('content');
                        setIfString('image');
                        setIfString('imagePrompt');
                        setIfString('editedAt');
                        if (typeof entry.imageBlocked === 'boolean' && entry.imageBlocked !== next.imageBlocked) {
                            next.imageBlocked = entry.imageBlocked;
                            changed = true;
                        }
                        if (typeof entry.excludedFromPrompt === 'boolean' && entry.excludedFromPrompt !== next.excludedFromPrompt) {
                            next.excludedFromPrompt = entry.excludedFromPrompt;
                            changed = true;
                        }
                        if (typeof entry.speakerNpcId === 'string' && isValidEntryId(entry.speakerNpcId)) {
                            if (entry.speakerNpcId !== next.speakerNpcId) {
                                next.speakerNpcId = entry.speakerNpcId;
                                changed = true;
                            }
                        }
                        // Provenance is host authority. A watched game_state edit may update
                        // presentation fields, but can never add or replace modContext.
                        const trustedModContext = trustedAcceptedModContextByEntryId.get(entry.id);
                        if (entry.role === 'gm' && trustedModContext) {
                            next.modContext = { ...trustedModContext };
                            trustedAcceptedModContextByEntryId.delete(entry.id);
                            changed = true;
                        }
                        if (changed) {
                            gameEntryHistory[histIdx] = next;
                            historyUpdated = true;
                        }
                        return;
                    }
                    if (!seenEntryIds.has(entry.id)) {
                        seenEntryIds.add(entry.id);
                        const { modContext: _untrustedModContext, ...entryWithoutModContext } = entry;
                        const entryWithState: Record<string, unknown> = { ...entryWithoutModContext };
                        const trustedModContext = trustedAcceptedModContextByEntryId.get(entry.id);
                        if (entry.role === 'gm' && trustedModContext) {
                            entryWithState.modContext = { ...trustedModContext };
                            trustedAcceptedModContextByEntryId.delete(entry.id);
                        }
                        if (entry.role === 'gm') {
                            if (state.status) { entryWithState.status = JSON.parse(JSON.stringify(state.status)); }
                            if (state.options) { entryWithState.options = [...state.options]; }
                            if (state.theme) { entryWithState.theme = state.theme; }
                            if (state.bgm) { entryWithState.bgm = state.bgm; }
                            if (state.mood) { entryWithState.mood = state.mood; }
                            if (state.sfx) { entryWithState.sfx = Array.isArray(state.sfx) ? [...state.sfx] : state.sfx; }
                            if (state.latestImage) { entryWithState.latestImage = state.latestImage; }
                            if (state.background) { entryWithState.background = state.background; }
                            if (state.sprite) {
                                entryWithState.sprite = typeof state.sprite === 'string'
                                    ? state.sprite
                                    : JSON.parse(JSON.stringify(state.sprite));
                            }
                            if (state.summary) { entryWithState.summary = state.summary; }
                            if (state.gameOver) { entryWithState.gameOver = JSON.parse(JSON.stringify(state.gameOver)); }
                        }
                        gameEntryHistory.push(entryWithState as unknown as GameEntry);
                        historyUpdated = true;
                    }
                });
            }
            if (historyUpdated) {
                if (saveHistoryToDisk()) d.onHistoryGrown?.();
                d.maybeSuggestArchive();
                // Rendering/persisting history is not elapsed world time. World
                // days are committed by Accepted Turn elapsedWorldTurns or the
                // explicit end-day action, never by a failed input or UI refresh.
            }

            const currentEntries: GameEntry[] = Array.isArray(activeState.entries)
                ? (activeState.entries as unknown[]).filter(isValidGameEntry).filter((entry) => !older.has(entry.id)).map((entry) => {
                    const { modContext: _untrustedModContext, ...withoutModContext } = entry;
                    const trustedHistoryContext = gameEntryHistory.find(item => item.id === entry.id)?.modContext;
                    return {
                        ...withoutModContext,
                        ...(trustedHistoryContext ? { modContext: { ...trustedHistoryContext } } : {}),
                    } as GameEntry;
                })
                : [];
            const sourceEntries: GameEntry[] = fullHistory ? gameEntryHistory : currentEntries;
            const entriesToSend = sourceEntries.map((entry: GameEntry) => {
                const e = { ...entry };
                if (e.image) {
                    const diskPath = e.image;
                    const safeRef = toWebviewSafeMediaRef(diskPath);
                    if (safeRef) {
                        e.rawImagePath = safeRef;
                    } else {
                        delete e.rawImagePath;
                    }
                    const uri = safeImageUri(diskPath);
                    if (uri) {
                        e.image = uri;
                    } else {
                        delete e.image;
                        e.imageBlocked = true;
                    }
                }
                return e;
            });

            const latestImage = activeState.latestImage ? safeImageUri(String(activeState.latestImage)) : undefined;
            const background = activeState.background ? safeImageUri(String(activeState.background)) : undefined;
            const sprite = resolveSpriteForWebview(activeState.sprite as SceneSprite | string | undefined);

            const hiddenDice: HiddenDiceEntry[] | undefined =
                Array.isArray(activeState.hiddenDice)
                    ? (activeState.hiddenDice as unknown[])
                        .filter((dice): dice is Record<string, unknown> =>
                            typeof dice === 'object' && dice !== null && typeof (dice as Record<string, unknown>).notation === 'string'
                        )
                        .map((dice, idx) => ({
                            id: String(dice.id || `hd-${idx}-${dice.notation ?? ''}-${dice.purpose || ''}`),
                            notation: String(dice.notation ?? ''),
                            ...(dice.purpose !== undefined ? { purpose: String(dice.purpose) } : {}),
                        }))
                    : undefined;

            const latestImageRawPath = activeState.latestImage
                ? toWebviewSafeMediaRef(String(activeState.latestImage))
                : undefined;
            const stateForWebview = sanitizeGameStateForWebview({
                ...activeState,
                entries: entriesToSend,
                latestImage,
                latestImageRawPath,
                background,
                sprite,
                hiddenDice,
            });
            panel.webview.postMessage({
                type: 'gameStateUpdate',
                syncSeq: ++gameStateSyncSeq,
                fullHistory,
                state: stateForWebview,
                ...(hadSchemaErrors ? { schemaErrors } : {})
            });

            if (fullHistory) {
                knownStateEntryIds.clear();
                if (Array.isArray(activeState.entries)) {
                    for (const raw of activeState.entries) {
                        if (isValidGameEntry(raw)) {
                            knownStateEntryIds.add(raw.id);
                        }
                    }
                }
            } else if (!hadSchemaErrors) {
                handleGameStateMedia(state as GameState, (entry) => {
                    if (!entry.id || knownStateEntryIds.has(entry.id)) {
                        return false;
                    }
                    knownStateEntryIds.add(entry.id);
                    return true;
                });
            }

            pushGameStateToRemoteClients(activeState as unknown as GameState, gameEntryHistory);
            pushScenarioDirectorToWebview();
            pushPartyDirectorToWebview();
            const worldBlock = (activeState as Record<string, unknown>).world as Record<string, unknown> | undefined;
            pushWorldViewToWebview(typeof worldBlock?.currentLocationId === 'string' ? worldBlock.currentLocationId : undefined);
        }
    } catch (e) {
        console.error(`Error reading game state (attempt ${retryCount + 1}):`, e);
        if (retryCount < 3) {
            setTimeout(() => sendCurrentState(retryCount + 1, fullHistory), 200);
        }
    }
}

/** game_state.json の FileSystemWatcher を開始する（BGM/SE 監視は extension 側）。 */
export function startGameStateWatcher(): void {
    const folder = getActiveWorkspaceFolder();
    if (!folder || !areModCanonicalWritesAllowed(folder.uri.fsPath)) {
        return;
    }
    loadHistoryFromDisk();
    void sendCurrentState(0, true);

    if (fileWatcher) {
        fileWatcher.dispose();
    }

    fileWatcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(folder, 'game_state.json')
    );

    const handleChange = () => {
        if (debounceTimer) {
            clearTimeout(debounceTimer);
        }
        debounceTimer = setTimeout(() => {
            // A Parlor talk is on screen: the adventure behind it, put back after a failed save, must not show its choices there.
            if (isParlorMode()) return;
            void sendCurrentState();
        }, 300);
    };

    fileWatcher.onDidChange(handleChange);
    fileWatcher.onDidCreate(handleChange);

    if (turnResultWatcher) {
        turnResultWatcher.dispose();
    }
    turnResultWatcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(folder, 'turn_result.json')
    );
    const handleTurnResult = (uri: vscode.Uri) => {
        setTimeout(() => { void processTurnResultFileAt(uri.fsPath); }, 50);
    };
    turnResultWatcher.onDidChange(handleTurnResult);
    turnResultWatcher.onDidCreate(handleTurnResult);

    // Sweep for a turn_result.json left over from before this watcher existed
    // (e.g. the extension host restarted mid-turn, or a prior run's watcher
    // missed the write) so a reload alone can recover a stuck turn.
    void processTurnResultFileAt(path.join(folder.uri.fsPath, 'turn_result.json'));
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Reads turn_result.json at fsPath if present and not already processed
 * (sha256-deduped via lastProcessedTurnHash), applies it, and notifies the
 * webview. Returns a structured outcome so stale duplicates and repair states
 * cannot collapse into the same fallback behavior as a missing file.
 */
async function processTurnResultFileAt(fsPath: string, retryCount = 0): Promise<TurnResultFileOutcome> {
    return runAcceptedTurnSingleFlight(async () => {
        const outcome = await processTurnResultFileAtSerialized(fsPath, retryCount);
        if (outcome.accepted) forgetPrompt(path.dirname(fsPath));
        return outcome;
    });
}

/** Host-only entrypoint; callers own the shared workspace gate until this resolves. */
export async function submitGmTurnCandidate(
    workspacePath: string, candidate: TurnResult, isCurrent: () => boolean
): Promise<TurnResultFileOutcome> {
    const content = JSON.stringify(candidate);
    return runAcceptedTurnSingleFlight(() => processTurnResultFileAtSerialized(
        path.join(workspacePath, 'turn_result.json'), 0, { content, isCurrent }
    ));
}

/** Only the player knows whether the reply was meant for this story after all, such as one from a GM who was told so directly. */
export async function offerStrayReply(workspacePath: string, kept: string): Promise<void> {
    const line = currentLineId(workspacePath), use = t('webview.worldLines.strayReplyUse');
    if (await vscode.window.showWarningMessage(t('webview.worldLines.strayReply'), use) !== use) return;
    const root = path.join(workspacePath, 'turn_result.json');
    if (getActiveWorkspaceFolder()?.uri.fsPath !== workspacePath || currentLineId(workspacePath) !== line || fs.existsSync(root) || !fs.existsSync(kept)) return;
    forgetPrompt(workspacePath);
    fs.renameSync(kept, root);
    await processTurnResultFileAt(root);
}

async function processTurnResultFileAtSerialized(fsPath: string, retryCount = 0,
    submission?: { content: string; isCurrent: () => boolean }): Promise<TurnResultFileOutcome> {
    const workspacePath = path.dirname(fsPath);
    // It stays where it is. Whoever is changing the story sees to it afterwards.
    // Asking for an authorization here would take away the one that change is working with.
    if (!submission && isBeingChanged(workspacePath)) return { kind: 'retryableFailure', accepted: false, reason: 'the world line is being changed' };
    const modAuthorization = await acquireModCanonicalAuthorization(workspacePath);
    if (!modAuthorization) {
        return {
            kind: 'repairRequired',
            accepted: false,
            reason: 'MOD activation gate blocks canonical writes while Safe Mode is required',
        };
    }
    if (submission && !submission.isCurrent()) {
        return { kind: 'rejected', accepted: false, reason: 'GM request is stale or cancelled' };
    }
    let hash = '';
    let turnResult: TurnResult;
    try {
        if (!submission && !fs.existsSync(fsPath)) {
            return { kind: 'missing', accepted: false, reason: 'turn_result.json missing' };
        }
        const content = submission ? submission.content : fs.readFileSync(fsPath, 'utf-8');
        if (!content.trim()) {
            throw new Error('Empty file content');
        }

        hash = crypto.createHash('sha256').update(content, 'utf-8').digest('hex');

        turnResult = JSON.parse(content) as TurnResult;
    } catch (e) {
        if (!submission && retryCount < 3) {
            console.warn(`Retry reading turn_result.json (attempt ${retryCount + 1}): ${e instanceof Error ? e.message : String(e)}`);
            await sleep(100);
            return processTurnResultFileAtSerialized(fsPath, retryCount + 1);
        }
        console.error('Failed to parse turn_result.json after retries', e);
        if (readPendingAntigravityRelayRequest(path.dirname(fsPath))) {
            notifyRelayImportFailure('failed to parse turn_result.json after retries');
        }
        return { kind: 'retryableFailure', accepted: false, reason: 'failed to parse turn_result.json after retries' };
    }

    const pendingRelayRequest = readPendingAntigravityRelayRequest(workspacePath);
    const relayMatch = validateTurnResultForPendingRelayRequest(pendingRelayRequest, turnResult);
    if (!relayMatch.ok) {
        notifyRelayImportFailure(relayMatch.reason || 'turn_result.json did not match pending Antigravity Relay request');
        return {
            kind: 'rejected',
            accepted: false,
            reason: relayMatch.reason || 'turn_result.json did not match pending Antigravity Relay request',
        };
    }

    if (pendingRelayRequest) {
        try {
            ensureAcceptedTurnScopeForVerifiedRelayResult(workspacePath);
        } catch (e) {
            const reason = `failed to initialize accepted-turn scope for verified Relay result: ${e instanceof Error ? e.message : String(e)}`;
            notifyRelayImportFailure(reason);
            return { kind: 'repairRequired', accepted: false, reason };
        }
    }

    const leaseConflict = ensureAcceptedTurnWriterLease(workspacePath, 'turn-result-observation');
    if (leaseConflict) {
        if (pendingRelayRequest) {
            notifyRelayImportFailure(leaseConflict.reason ?? 'writer lease blocked Antigravity Relay result import');
        }
        return leaseConflict;
    }

    if (!submission && !pendingRelayRequest && isStrayReply(workspacePath)) {
        const kept = quarantineRetainedTurnResult(workspacePath, 'other-world-line');
        if (kept) void offerStrayReply(workspacePath, kept).catch(e => console.error('[LoreRelay] World lines:', e));
        return { kind: 'rejected', accepted: false, reason: 'the reply was asked for in another world line' };
    }

    const preflight = preflightAcceptedTurn(workspacePath, turnResult, hash, submission ? 'gm_candidate' : 'turn_result_file');
    if (preflight.kind !== 'unseen') {
        if (preflight.kind === 'alreadyAccepted') {
            console.info('[gameStateSync] stale accepted turn_result.json observed; skipping apply', {
                turnId: preflight.turnId,
                identityHash: preflight.identityHash,
            });
        } else {
            console.warn('[gameStateSync] turn_result.json preflight stopped before apply', preflight);
            if (pendingRelayRequest) {
                notifyRelayImportFailure(preflight.reason ?? 'accepted-turn preflight stopped Antigravity Relay result import');
            }
        }
        return preflight;
    }
    if (
        lastProcessedTurnHash?.rawHash === hash
        && lastProcessedTurnHash.campaignInstanceId === preflight.context.identity.campaignInstanceId
        && lastProcessedTurnHash.timelineEpochId === preflight.context.identity.timelineEpochId
    ) {
        return {
            kind: 'alreadyAccepted',
            accepted: false,
            identityHash: preflight.context.identity.identityHash,
            turnId: preflight.context.identity.turnId,
            reason: 'same-process duplicate raw hash in current replay epoch',
        };
    }

    if (!isModCanonicalAuthorizationCurrent(modAuthorization)) {
        return {
            kind: 'repairRequired',
            accepted: false,
            reason: 'MOD activation authorization changed before the Accepted boundary',
        };
    }
    const trustedModContext = modAuthorization.mode === 'modded'
        ? { ...modAuthorization.modContext }
        : undefined;
    if (trustedModContext) {
        trustedAcceptedModContextByEntryId.set(preflight.context.identity.turnId, trustedModContext);
    }
    const persistence = { partial: false, failedTargets: [] as string[], committed: false };
    const enriched = processTurnResult(turnResult, preflight.context, trustedModContext, modAuthorization, persistence);
    if (!enriched) {
        trustedAcceptedModContextByEntryId.delete(preflight.context.identity.turnId);
        if (submission && persistence.committed) {
            return { kind: 'repairRequired', accepted: true, persistence: 'partial',
                reason: 'GM canonical turn committed but completion failed. Inspect before continuing; do not replay.' };
        }
        if (pendingRelayRequest) {
            notifyRelayImportFailure('processTurnResult returned false before Accepted boundary');
        }
        return {
            kind: 'retryableFailure',
            accepted: false,
            identityHash: preflight.context.identity.identityHash,
            turnId: preflight.context.identity.turnId,
            reason: 'processTurnResult returned false before Accepted boundary',
        };
    }

    lastProcessedTurnHash = {
        rawHash: hash,
        campaignInstanceId: preflight.context.identity.campaignInstanceId,
        timelineEpochId: preflight.context.identity.timelineEpochId,
    };
    markTurnResultHandled(enriched);
    if (pendingRelayRequest && relayMatch.requestId) {
        clearPendingAntigravityRelayRequest(workspacePath, 'accepted-result', relayMatch.requestId);
        deps?.onRelayRequestSettled?.(relayMatch.requestId, 'accepted');
        try {
            deps?.getPanel()?.webview.postMessage({
                type: 'relayWaitingStateDone',
                requestId: relayMatch.requestId,
            });
        } catch (e) {
            console.error('[gameStateSync] Failed to notify Antigravity Relay waiting completion', e);
        }
    }

    try {
        handleTurnResultMedia(enriched);
    } catch (e) {
        console.error('[gameStateSync] Accepted turn media handling failed', e);
    }

    try {
        const panel = deps?.getPanel();
        if (panel) {
            const trustLookup = buildNpcTrustLookup();
            panel.webview.postMessage({
                type: 'gameStateUpdate',
                syncSeq: ++gameStateSyncSeq,
                turnResult: (() => {
                    const display = sanitizeTurnResultForWebview(enriched, trustLookup);
                    const registry = getActiveModContributions(workspacePath);
                    if (registry && display.triggeredLore) display.triggeredLore = localizeModLoreLabels(registry, display.triggeredLore, getConfiguredLocale());
                    return display;
                })(),
            });
        }
    } catch (e) {
        console.error('[gameStateSync] Accepted turn webview update failed', e);
    }

    try {
        const panel = deps?.getPanel();
        if (panel) {
            const cached = getCachedGameState();
            const entries = Array.isArray(cached?.entries)
                ? (cached.entries as { content?: string }[]).map(entry => ({ content: entry?.content }))
                : [];
            const memory = cached?.narrativeMemory;
            const records = memory && typeof memory === 'object' && Array.isArray((memory as { records?: unknown[] }).records)
                ? (memory as { records: { kind?: string; id?: string; quote?: string; content?: string; approval?: string }[] }).records
                : [];
            const warnings = findConsistencyWarnings({
                narration: typeof enriched.narration === 'string' ? enriched.narration : '',
                playerAction: typeof enriched.playerAction === 'string' ? enriched.playerAction : '',
                rules: loadGameRules(),
                corrections: records.filter(record => record?.kind === 'correction').map(record => ({
                    id: record.id, quote: record.quote, content: record.content, approval: record.approval,
                })),
                entries,
                protagonistNames: playerControlledPartyNames(),
            });
            if (warnings.length > 0) {
                panel.webview.postMessage({ type: 'consistencyWarning', warnings });
            }
        }
    } catch (e) {
        console.error('[gameStateSync] Consistency warning failed', e);
    }

    try {
        const autoImageRequest = takeAutoLocationImageRequest();
        if (autoImageRequest) {
            queueAutoLocationImageSilent(autoImageRequest.locationId, autoImageRequest.gmTurn);
        }
    } catch (e) {
        console.error('[gameStateSync] Accepted auto-location image queue failed', e);
    }

    try {
        scheduleProtagonistBootstrap(enriched);
    } catch (e) {
        console.error('[gameStateSync] Accepted protagonist bootstrap scheduling failed', e);
    }

    return {
        kind: 'newlyAccepted',
        ...(submission ? { persistence: persistence.partial ? 'partial' as const : 'complete' as const } : {}),
        accepted: true,
        identityHash: preflight.context.identity.identityHash,
        turnId: preflight.context.identity.turnId,
    };
}

function notifyRelayImportFailure(reason: string): void {
    const message = `Antigravity Relay result was not imported: ${reason}`;
    try {
        const workspacePath = deps?.getWorkspacePath();
        const pendingRequest = workspacePath
            ? readPendingAntigravityRelayRequest(workspacePath)
            : undefined;
        if (pendingRequest) {
            deps?.onRelayRequestSettled?.(pendingRequest.requestId, 'failed');
        }
    } catch (e) {
        console.error('[gameStateSync] failed to release Relay gameplay lease', e);
    }
    try {
        requireDeps().appendGmBridgeLog(`[Antigravity Relay] ${message}`);
    } catch {
        console.warn(`[Antigravity Relay] ${message}`);
    }
    try {
        const panel = deps?.getPanel();
        panel?.webview.postMessage({
            type: 'relayWaitingStateError',
            reason,
        });
    } catch (e) {
        console.error('[gameStateSync] failed to notify Relay import failure', e);
    }
    void vscode.window.showErrorMessage(`LoreRelay: ${message}`);
}

export async function processTurnResultFileAtForTests(fsPath: string, retryCount = 0): Promise<TurnResultFileOutcome> {
    return processTurnResultFileAt(fsPath, retryCount);
}

/**
 * Fallback safety net for when the turn_result.json FileSystemWatcher doesn't
 * fire in time (observed: first-ever turn_result.json write in a brand-new
 * workspace can outrun the watcher's onDidCreate event). Wired into
 * turnResultFallback.ts via initTurnResultFallback() and called a short delay
 * after the GM bridge process exits. A no-op if the watcher already handled
 * it (sha256 hash dedupe in processTurnResultFileAt above).
 */
export async function checkPendingTurnResultFile(): Promise<TurnResultFileOutcome> {
    const folder = getActiveWorkspaceFolder();
    if (!folder) {
        return { kind: 'missing', accepted: false, reason: 'no workspace folder' };
    }
    return processTurnResultFileAt(path.join(folder.uri.fsPath, 'turn_result.json'));
}

export function disposeGameStateWatcher(): void {
    if (fileWatcher) {
        fileWatcher.dispose();
        fileWatcher = undefined;
    }
    if (turnResultWatcher) {
        turnResultWatcher.dispose();
        turnResultWatcher = undefined;
    }
    if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = undefined;
    }
    knownStateEntryIds.clear();
}
