import * as vscode from 'vscode';
import {
    narrativeEntries,
    correctedSourceIds,
    absentWhisperEntryIds,
    selectNarrativeContext,
    type NarrativeSelectionOptions,
    type NarrativeSelectionResult,
} from './narrativeMemoryCore';
import { reconcileNarrativeKnowledge } from './narrativeKnowledgeCore';
import { buildRecentTalk, type RecentTalk } from './recentTalkCore';
import * as fs from 'fs';
import { recordProfileMemoChanges } from './profileMemoJournal';
import { CHARACTER_NOTE_PRIVACY } from './memoryBank';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { appendActiveModLorebookEntries } from './mods/modActivationGateHost';
import type { ProfileUpdate } from './types/GameState';
import type { CharacterProfile } from './types/Character';
import {
    t,
    getConfiguredLocale,
    type SupportedLocale
} from './i18n';
import { buildSagaPromptContext, loadMemoryChunks, matchMemories, mergeMemoryMatches, type MemoryChunk } from './memoryBank';
import {
    computeArchiveMilestone,
    getArchiveRemindStep,
    getArchiveThreshold,
    getContextTier,
    isArchiveAutoPromptEnabled,
    supportsArchivePrompt
} from './archivePrompt';
import { filterValidCharacterIds, isValidCharacterId, resolveCharacterJsonPath } from './characterId';
import { getWorkspacePath, getGameStatePath, getGmProvider, writeJsonAtomic } from './workspacePaths';
import { getGameEntryHistory } from './gameStateSync';
import { getGmBridgeOutputChannel } from './gmBridgeRunner';
import {
    getMemoryBackendSetting,
    resolveGmBridgeScript,
    resolvePythonCommand,
    runSkillScript
} from './skillScriptRunner';
import { loadGameRules, loadRulesInPlay } from './gameRules';
import { formatTechniques, reconcileNarrativeTechniques } from './techniquesCore';
import { narrativeGuidance } from './protagonistControlCore';
import { formatInitiativePrompt, initiativeParty, initiativeTalk, offerInitiative, type InitiativeContext } from './narrativeInitiativeCore';
import { formatKeepsakePrompt } from './narrativeKeepsakesCore';
import { formatTiePrompt } from './narrativeTiesCore';
import { formatFightPrompt } from './talkFightCore';
import { fightContext, noteFightAsked } from './talkFightHost';
import { peopleContext } from './narrativePeopleHost';
import { formatWorldOffer, formatWorldTime, offerWorld, worldSources, type WorldTimeContext } from './narrativeWorldCore';
import { privateInputRule } from './utteranceScopeCore';
import { flushScheduledCommercePersist } from './livingWorldCommercePersist';
import { previewMarketTravel } from './deterministicMarketTravel';
import type { GameStateWorld } from './types/GameState';
import {
    getCharactersDir,
    tryGetCharactersDirReadOnly,
    getPartyIds,
    loadCharacterById,
    loadDynamicProfiles
} from './characterManager';
import { type LorebookEntry, selectLorebookEntries } from './lorebookMatcher';
import { cardBookEntries, cardCharName, expandCardText, otherPersonWord, playerWord, type CardNames } from './characterCardCore';
import { loadScenarioDirector } from './scenarioDirector';
import { loadPartyDirector } from './partyDirector';
import {
    mergePartyDirector,
    parseGameStatePartyDirector,
    parsePartyDirectorTemplate,
    type PartyDirectorView,
    type RelationshipType,
} from './partyDirectorCore';
import { loadNpcRegistry } from './npcRegistry';
import { loadWorldForge, loadWorldForgeDocument, resolveCurrentLocation, isWorldForgeEnabled } from './worldForge';
import { currentTownPromptLine } from './derivedTownHost';
import { extractActiveMobileBaseSettlementId } from './worldViewFixedSettlement';
import { loadVehicleState } from './vehicleState';
import {
    buildLivingWorldBondPromptBlocks,
    buildLivingWorldGmLines,
    livingWorldEnabled,
    resolveCommerceForge,
} from './livingWorldBridge';
import { TRUST_WHEREABOUTS_EXACT_MIN, TRUST_WHEREABOUTS_UNKNOWN_MAX } from './npcWhereaboutsTrustCore';
import {
    loadWorldState,
    readWorldStateSnapshotReadOnly,
    isWorldStateEnabled,
    markWorldChangeSummaryInjected,
    markChronicleInjected,
    ackWorldChangeSummaryToken,
    ackChronicleTokenMarker,
    type WorldState,
} from './worldState';
import { formatWorldStateParseWarning } from './worldStateCore';
import {
    buildHintTextFromContents,
    buildWorldChangeSummaryFromChanges,
    resolveWorldChangeSummaryTurn,
    buildActiveQuestObjective,
    buildCompletedQuestContext,
    buildStartPlaceContext,
    recordPlaceInstruction,
    buildWorldGroundingContext,
    buildPersistedTradeContext,
    buildChronicleRecapLine,
    buildReputationPromptLine,
    buildTravelEncounterPromptLines,
    MAX_REPUTATION_PROMPT_FACTIONS,
    MAX_TRAVEL_ENCOUNTER_LINES,
    type TravelEncounter,
    clampTextForPrompt,
    resolvePromptBudgetPolicy,
    type PromptBudgetPolicy,
    buildFogUnexploredPromptLine,
    CARTOGRAPHY_REVEAL_PROMPT_LINE,
    buildNarrativeTimePromptBlock,
    TRADE_OPS_PROMPT_LINE,
    NPC_AGENCY_OPS_PROMPT_LINE,
    RELATIONSHIP_OPS_PROMPT_LINE,
    applyPromptChunkBudgetRecords,
    evictPromptChunksByBudget,
    clampSimulationPromptModule,
    resolvePromptChunkPriority,
    recentTalkRoom,
    shouldIncludePromptChunk,
    type PromptChunkActivationContext,
    type PromptContextChunkSpec,
} from './gmPromptBuilderCore';
import {
    buildChronicle,
    buildChronicleRecap,
    shouldInjectChronicle,
    resolveChronicleSourceTurn,
    DEFAULT_CHRONICLE_RECAP_LINES,
} from './chronicleCore';
import { readJournalTurnsFromPath } from './chronicleLoader';
import {
    analyzeRecentPacing,
    buildPacingHintLine,
    DEFAULT_PACING_DOMINANCE_THRESHOLD,
    DEFAULT_PACING_WINDOW_SIZE,
    type Beat,
} from './pacingCore';
import { parseNarrativeTimePassage } from './narrativeTimePassageCore';
import {
    findRegionPath,
    rollTravelEncounters,
    type EncounterDensity,
} from './travelEncounterCore';
import { cargoWeight } from './commerceCore';
import { planTravel, resolveTransportForTheme } from './transportCore';
import { buildDomainPromptContext } from './domainBridge';
import { buildGuildPromptContext } from './guildBridge';
import { buildCampaignKitPromptContext, getCampaignKitPath } from './campaignKit';
import { buildCampaignJobBoardPromptContext } from './campaignKitBridge';
import { buildDiscoveryLedgerPromptContext } from './discoveryLedger';
import { buildCampaignResourcesPromptContext } from './campaignResources';
import { buildSettlementPromptContext } from './settlementState';
import { buildVehiclePromptContext } from './vehicleState';
import { buildMobileBasePromptContext } from './mobileBaseBridge';
import type { CargoEntry } from './livingWorldTypes';
import { listUnexploredRegionNames } from './fogOfWarCore';
import { buildRegionHazardPromptLine } from './regionHazardPromptCore';
import { pruneExpiredEvents } from './worldEventLogCore';
import { getVisualMemoryEntry } from './visualMemory';
import { buildVisualContextSnippet } from './visualMemoryCore';
import { isVlmEnabled } from './vlmQueue';
import { sanitizeVlmDescription } from './vlmQueueCore';
import { buildContextInspectorReport } from './contextInspectorCore';
import {
    buildSection,
    estimateTokens,
    finalizeBreakdown,
    previewText,
    type CategoryBudgetShadowReport,
    type PromptContextBreakdown,
    type PromptContextSection,
    type PromptLoreMatch,
    type PromptMemoryMatch,
    type PromptBudgetLimitSpec
} from './promptContext';
import {
    allocateContextBudgets,
    type AllocationResult,
    type ContextCategory,
    type ContextCategoryInput,
} from './contextEngineBudgeterCore';
import {
    createPromptDeliveryReceipt,
    createPromptReceiptAckWorkItem,
    createPromptReceiptId,
    hashPromptReceiptText,
    turnResultMatchesPromptReceipt,
    type PromptConsumableAckToken,
    type PromptDeliveryReceipt,
    type PromptReceiptProvider,
    type PromptReceiptAckOutcome,
    type ChronicleAckToken,
    type WorldChangeSummaryAckToken,
    type CombatConsequenceAckToken,
} from './promptReceiptCore';
import {
    combatConsequenceTokenId,
    formatCombatConsequencePromptBlock,
    selectOldestUninjectedCombatConsequenceFact,
} from './campaignCombatConsequenceCore';
import {
    ackCombatConsequenceInjectedMarker,
    readAppliedCombatOutcomeMarker,
    readCombatConsequenceInjectedMarker,
} from './campaignCombatPendingStore';
import type { TurnResult } from './types/TurnResult';
import { buildStoryCombatPromptInstruction } from './combatEncounterTurnOpsCore';

interface PromptContextCandidateSpec extends PromptContextChunkSpec {
    ackToken?: PromptConsumableAckToken;
}

export interface GmPromptChunkBuildMeta {
    specs: PromptContextCandidateSpec[];
    inactiveIds: string[];
    emptyIds: string[];
    orderedIds: string[];
    /** The messages in the recent conversation, and the input being answered. */
    recentTalkIds: string[];
    currentInputIds: string[];
}

interface InspectorPromptAssembly {
    sections: PromptContextSection[];
    specs: PromptContextChunkSpec[];
    inactiveIds: string[];
    emptyIds: string[];
    orderedIds: string[];
    matchedLore: PromptLoreMatch[];
    memoryMatches: PromptMemoryMatch[];
    memoryBackend: string;
    hintPreview: string;
    worldStateParseWarnings?: string[];
}

export interface ProductionPromptAssembly {
    promptText: string;
    receipt: PromptDeliveryReceipt;
    selectedSpecs: PromptContextCandidateSpec[];
    policy: PromptBudgetPolicy;
    shadowReport: CategoryBudgetShadowReport;
    /** Messages this prompt tells the GM. A session that accepts it holds them from then on. */
    toldEntryIds: string[];
}

interface PromptReceiptAckFailure {
    receiptId: string;
    tokenId: string;
    chunkId: PromptConsumableAckToken['chunkId'];
    message: string;
}

export interface PromptReceiptAckResult {
    correlated: boolean;
    attemptedTokenIds: string[];
    succeededTokenIds: string[];
    /** Exact-duplicate idempotent no-ops: truthful, not failures, never queued for compensation. */
    alreadySatisfiedTokenIds: string[];
    failedTokenIds: string[];
}

export interface GmPromptOptions {
    /** Messages the GM's continued session already holds. They are not sent again. */
    seenEntryIds?: ReadonlySet<string>;
}

export interface GmPromptBuilderDeps {
    getPanel: () => vscode.WebviewPanel | undefined;
    onArchiveNow: () => void | Promise<void>;
}

let deps: GmPromptBuilderDeps | undefined;
let lastArchivePromptMilestone = 0;

const CATEGORY_BUDGET_SHADOW_ORDER: ReadonlyArray<ContextCategory> = Object.freeze([
    'system_rules',
    'current_scene',
    'speaker_identity',
    'relationships',
    'relevant_memories',
    'world_information',
    'recent_events',
    'flexible_pool',
]);

const CATEGORY_BUDGET_SHADOW_BUDGETS: Readonly<Record<ContextCategory, {
    min: number;
    target: number;
    max: number;
    borrowUnused: boolean;
}>> = Object.freeze({
    system_rules: { min: 2000, target: 2000, max: 2000, borrowUnused: false },
    current_scene: { min: 800, target: 2000, max: 2500, borrowUnused: true },
    speaker_identity: { min: 500, target: 1000, max: 1500, borrowUnused: true },
    relationships: { min: 300, target: 1000, max: 1500, borrowUnused: true },
    relevant_memories: { min: 800, target: 2000, max: 3000, borrowUnused: true },
    world_information: { min: 500, target: 1500, max: 2000, borrowUnused: true },
    recent_events: { min: 300, target: 1000, max: 1500, borrowUnused: true },
    flexible_pool: { min: 0, target: 1500, max: 1500, borrowUnused: true },
});

const CATEGORY_BUDGET_SHADOW_CATEGORY_BY_CHUNK_ID: Readonly<Record<string, ContextCategory>> = Object.freeze({
    gameRules: 'system_rules',
    narrativeGuidance: 'system_rules',
    narrativeTime: 'system_rules',
    director: 'current_scene',
    partyDirector: 'current_scene',
    initiative: 'current_scene',
    travelEncounters: 'current_scene',
    livingWorldTravel: 'current_scene',
    summary: 'relevant_memories',
    chronicle: 'recent_events',
    combatConsequence: 'recent_events',
    saga: 'relevant_memories',
    memory: 'relevant_memories',
    recentTalk: 'recent_events',
    lorebook: 'relevant_memories',
    worldForge: 'world_information',
    worldState: 'world_information',
    worldChangeSummary: 'recent_events',
    npcRegistry: 'relationships',
    livingWorldNpcBonds: 'relationships',
    livingWorldPlayerBonds: 'relationships',
    livingWorldFactionRelations: 'relationships',
    campaignKit: 'world_information',
    discoveryLedger: 'world_information',
    campaignJobBoard: 'world_information',
    campaignResources: 'world_information',
    settlement: 'world_information',
    vehicles: 'world_information',
    mobileBase: 'world_information',
    vision: 'current_scene',
    party: 'speaker_identity',
    domain: 'world_information',
    guild: 'world_information',
});

export function initGmPromptBuilder(builderDeps: GmPromptBuilderDeps): void {
    deps = builderDeps;
}

function requireDeps(): GmPromptBuilderDeps {
    if (!deps) {
        throw new Error('initGmPromptBuilder must be called before using GM prompt builder');
    }
    return deps;
}

export function resetArchivePromptMilestone(value = 0): void {
    lastArchivePromptMilestone = value;
}

export function computeAndSetArchiveMilestone(count: number, threshold: number, remindStep: number): void {
    lastArchivePromptMilestone =
        computeArchiveMilestone(count, threshold, remindStep) ?? 0;
}

function gmLanguageName(locale?: SupportedLocale): string {
    const loc = locale ?? getConfiguredLocale();
    return t(`gm.languageName.${loc}`, undefined, loc);
}

function readGameStateForPrompt(): Record<string, unknown> | undefined {
    return readGameStateRecordForPrompt();
}

function loadStorySummary(): string {
    const state = readGameStateForPrompt();
    if (!state) {
        return '';
    }
    // The synopsis has no per-fact source map; it may still contain a corrected
    // description. Keep it on disk but do not rehydrate it as current context.
    if (correctedSourceIds(state).size) return '';
    return typeof state.summary === 'string' ? state.summary.trim() : '';
}

function readJsonDocument<T>(filePath: string): T | undefined {
    if (!fs.existsSync(filePath)) {
        return undefined;
    }
    try {
        return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
    } catch {
        return undefined;
    }
}

function getPartyIdsReadOnly(): string[] {
    const charDir = tryGetCharactersDirReadOnly();
    if (!charDir) { return []; }
    const raw = readJsonDocument<unknown>(path.join(charDir, 'party.json'));
    return Array.isArray(raw) ? filterValidCharacterIds(raw) : [];
}

function loadCharacterByIdReadOnly(id: string): CharacterProfile | undefined {
    if (!isValidCharacterId(id)) { return undefined; }
    const charDir = tryGetCharactersDirReadOnly();
    if (!charDir) { return undefined; }
    const filePath = resolveCharacterJsonPath(charDir, id);
    if (!filePath) { return undefined; }
    return readJsonDocument<CharacterProfile>(filePath);
}

function loadDynamicProfilesReadOnly(): Record<string, string> {
    const charDir = tryGetCharactersDirReadOnly();
    if (!charDir) { return {}; }
    const raw = readJsonDocument<unknown>(path.join(charDir, 'dynamic_profiles.json'));
    return raw && typeof raw === 'object' && !Array.isArray(raw)
        ? raw as Record<string, string>
        : {};
}

function loadPartyDirectorReadOnly(): PartyDirectorView | undefined {
    const charDir = tryGetCharactersDirReadOnly();
    const templateRaw = charDir
        ? readJsonDocument<unknown>(path.join(charDir, 'party_director.json'))
        : undefined;
    const template = parsePartyDirectorTemplate(templateRaw);
    const runtime = parseGameStatePartyDirector(readGameStateForPrompt()?.partyDirector);
    return mergePartyDirector(template, runtime, getPartyIdsReadOnly());
}

function getPromptBudgetPolicy(): PromptBudgetPolicy {
    const config = vscode.workspace.getConfiguration('textAdventure');
    const provider = getGmProvider();
    const orModel = config.get<string>('gmBridge.openRouter.model', '');
    const tier = getContextTier(provider, orModel);
    return resolvePromptBudgetPolicy(
        config.get<string>('promptBudget.mode', 'auto'),
        tier,
        config.get<number>('promptBudget.maxTokens', 0)
    );
}

function buildPromptBudgetLimitSpecs(policy: PromptBudgetPolicy): PromptBudgetLimitSpec[] {
    const npcCount = Math.max(policy.npcCountWithLocation, policy.npcCountWithoutLocation);
    return [
        { id: 'campaignKit', label: 'Campaign Kit', limitChars: 1800 },
        { id: 'discoveryLedger', label: 'Discoveries', limitChars: 1200 },
        { id: 'campaignJobBoard', label: 'Campaign Job Board', limitChars: 1400 },
        { id: 'campaignResources', label: 'Campaign Resources', limitChars: 900 },
        {
            id: 'settlement',
            label: 'Settlement',
            limitChars: policy.mode === 'compact' ? 520 : 1200,
        },
        {
            id: 'vehicles',
            label: 'Vehicles',
            limitChars: policy.mode === 'compact' ? 800 : 1200,
        },
        {
            id: 'mobileBase',
            label: 'Mobile Base',
            limitChars: policy.mode === 'compact' ? 800 : 1200,
        },
        { id: 'summary', label: 'Story Synopsis', limitChars: policy.summaryChars },
        { id: 'saga', label: 'Saga Archive', limitChars: policy.sagaChars },
        { id: 'memory', label: 'Memory Bank', limitChars: policy.memoryMatches * policy.memoryChars },
        { id: 'recentTalk', label: 'Recent Conversation', limitChars: policy.recentTalkChars },
        { id: 'lorebook', label: 'Lorebook', limitChars: policy.loreMatches * policy.loreChars },
        {
            id: 'party',
            label: 'Party',
            limitChars: (policy.partyFieldChars * 5) + policy.partyExampleChars + policy.dynamicProfileChars
        },
        {
            id: 'worldForge',
            label: 'World',
            limitChars: 1000 + (policy.worldFactionCount * 280) + (policy.worldLoreCount * 220)
        },
        {
            id: 'worldState',
            label: 'World State',
            limitChars: 800 + (policy.worldStateFactionCount * 160) + (policy.worldEventCount * 220) + (policy.worldChangeCount * 220)
        },
        {
            id: 'npcRegistry',
            label: 'NPC Awareness',
            limitChars: npcCount * ((policy.npcMemoryChars * 3) + policy.npcHintChars + 360)
        },
        { id: 'vision', label: 'Vision', limitChars: policy.visionChars }
    ];
}

let lorebookCachePath = '';
let lorebookCacheMtime = 0;
let lorebookCacheEntries: LorebookEntry[] = [];

function loadBaseLorebookEntriesRaw(): LorebookEntry[] {
    const ws = getWorkspacePath();
    if (!ws) {
        return [];
    }
    const candidates = [path.join(ws, 'lorebook.json'), path.join(ws, 'world_info.json')];
    for (const p of candidates) {
        if (!fs.existsSync(p)) {
            continue;
        }
        try {
            const mtime = fs.statSync(p).mtimeMs;
            if (p === lorebookCachePath && mtime === lorebookCacheMtime) {
                return lorebookCacheEntries;
            }
            const raw = JSON.parse(fs.readFileSync(p, 'utf-8'));
            if (Array.isArray(raw.entries)) {
                lorebookCachePath = p;
                lorebookCacheMtime = mtime;
                lorebookCacheEntries = raw.entries as LorebookEntry[];
                return lorebookCacheEntries;
            }
        } catch {
            /* try next */
        }
    }
    return [];
}

/** Whom the card of a party member means by `{{char}}` and `{{user}}`. */
function partyCardNames(char: CharacterProfile, members: readonly CharacterProfile[]): CardNames {
    const locale = getConfiguredLocale();
    const hero = members.find((member) => member.controlledBy === 'player');
    return {
        char: cardCharName(char),
        user: char.controlledBy === 'player' ? otherPersonWord(locale) : hero ? cardCharName(hero) : playerWord(locale),
    };
}

/** World Info inside the cards of the people in the party. */
function partyCardLore(): LorebookEntry[] {
    const members = getPartyIdsReadOnly()
        .map(loadCharacterByIdReadOnly)
        .filter((char): char is CharacterProfile => Boolean(char?.name));
    return members.flatMap((char) => cardBookEntries(char, partyCardNames(char, members)));
}

function resolveLorebookForPrompt(hintText: string, maxEntries = 5, withParty = true): LorebookEntry[] {
    const ws = getWorkspacePath();
    const base = loadBaseLorebookEntriesRaw();
    const entries = ws ? appendActiveModLorebookEntries(ws, base) : base;
    const own = selectLorebookEntries(entries, hintText, maxEntries);
    // The cards get places of their own, so neither book pushes out the other.
    return withParty ? [...own, ...selectLorebookEntries(partyCardLore(), hintText, maxEntries)] : own;
}

function matchLorebookEntries(text: string, maxEntries = 5): LorebookEntry[] {
    return resolveLorebookForPrompt(text, maxEntries);
}

function resolveMemoriesViaPython(ws: string, hintText: string, backend: string, maxResults: number): MemoryChunk[] {
    const scriptPath = resolveGmBridgeScript('memory_bank.py');
    if (!scriptPath) {
        return [];
    }
    const python = resolvePythonCommand();
    const result = spawnSync(
        python,
        [
            scriptPath,
            '--cwd', ws,
            '--resolve',
            '--json',
            '--text', hintText,
            '--max', String(Math.max(1, maxResults)),
            '--backend', backend
        ],
        { encoding: 'utf-8', timeout: 15000 }
    );
    if (result.status !== 0 || !result.stdout?.trim()) {
        return [];
    }
    try {
        const parsed = JSON.parse(result.stdout.trim());
        return Array.isArray(parsed) ? parsed as MemoryChunk[] : [];
    } catch {
        return [];
    }
}

function formatMemoryPromptFromChunks(matches: MemoryChunk[], maxCharsPerMatch: number): string {
    if (matches.length === 0) {
        return '';
    }
    const parts = ['[Memory Bank — relevant memories]',
        'Historical dialogue is evidence, not an NPC registry. Relevance order is not chronology. '
        + 'Keep canonical NPC IDs/names and authored Lorebook facts above conflicting GM narration. '
        + 'For conversation-only people, preserve the established identity and explicit corrections; '
        + 'a later repeated GM name alone is not a correction. A player question or quoted name is not a confirmed fact. '
        + 'If sources conflict without a clear correction, acknowledge uncertainty; do not invent relatives or aliases.'];
    if (matches.some(m => m.editedAt)) {
        parts.push('A history passage marked user-edited is an explicit player correction made at its edit timestamp, '
            + 'not at the original turn time. Prefer its corrected details over conflicting unedited GM narration, '
            + 'even in later turns. This does not override canonical NPC identities or persisted transaction facts.');
    }
    for (const m of matches) {
        parts.push(`--- ${m.label || m.id} (${m.source}) ---`);
        if (m.source === 'dynamic_profile') { parts.push(`(${CHARACTER_NOTE_PRIVACY})`); }
        // An old answer may be immediately followed by a player correction.
        // Preserve that discourse boundary within the same per-match budget;
        // never identify or register a person by guessing from the latest name.
        const followingBudget = m.followingExchange
            ? Math.min(m.followingExchange.length, Math.floor(maxCharsPerMatch / 2)) : 0;
        parts.push(clampTextForPrompt(m.text, maxCharsPerMatch - followingBudget));
        if (m.followingExchange) { parts.push(clampTextForPrompt(m.followingExchange, followingBudget)); }
    }
    return parts.join('\n');
}

function collectNpcSelectionMetadata(): {
    npcNames: Record<string, string>;
    npcLocations: Record<string, string | undefined>;
} {
    const npcNames: Record<string, string> = {};
    const npcLocations: Record<string, string | undefined> = {};
    if (!loadGameRules().enableNpcRegistry) {
        return { npcNames, npcLocations };
    }
    const registry = loadNpcRegistry();
    for (const [id, npc] of Object.entries(registry.npcs)) {
        npcNames[id] = npc.name;
        npcLocations[id] = npc.locationId;
    }
    return { npcNames, npcLocations };
}

/**
 * Shared narrative/knowledge selection entry point used by both Context Inspector
 * and production prompt assembly so confirmation and actual send always agree.
 */
export function selectPromptNarrativeContext(
    state: Record<string, unknown>,
    options: Omit<NarrativeSelectionOptions, 'npcNames' | 'npcLocations'> & {
        npcNames?: Record<string, string>;
        npcLocations?: Record<string, string | undefined>;
    }
): NarrativeSelectionResult {
    const meta = options.npcNames ? undefined : collectNpcSelectionMetadata();
    return selectNarrativeContext(state, {
        ...options,
        npcNames: options.npcNames ?? meta?.npcNames,
        npcLocations: options.npcLocations ?? meta?.npcLocations,
        partyIds: options.partyIds ?? getPartyIdsReadOnly(),
        characterNames: options.characterNames ?? collectNotedCharacterNames(state),
    });
}

/** Characters who have notes or were whispered to. Party members and guests are not in the NPC registry. */
function collectNotedCharacterNames(state: Record<string, unknown>): Record<string, string> {
    // The history also holds whispers for which the GM proposed no knowledge.
    const whispered = reconcileNarrativeKnowledge(state.narrativeKnowledge, historyForSecrets()).utterances
        .flatMap((utterance) => utterance.scope === 'whisper' ? [utterance.targetId, utterance.speakerId] : [])
        .filter((id): id is string => typeof id === 'string' && id !== '' && id !== 'player' && !id.startsWith('npc:'));
    return Object.fromEntries([...new Set([...Object.keys(loadDynamicProfilesReadOnly()), ...whispered])]
        .map((id) => [id, loadCharacterByIdReadOnly(id)?.name ?? ''])
        .filter(([, name]) => name));
}

/** The searched history comes from disk. In memory it can be empty or older, and a whisper missing here would be sent. */
function historyForSecrets(): ReturnType<typeof getGameEntryHistory> {
    const inMemory = getGameEntryHistory();
    const ws = getWorkspacePath();
    try {
        const onDisk: unknown = ws ? JSON.parse(fs.readFileSync(path.join(ws, 'game_history.json'), 'utf8')) : [];
        if (!Array.isArray(onDisk)) { return inMemory; }
        // In the order they were said: an older copy in memory must not put its messages after newer ones.
        const current = new Map(inMemory.map((entry) => [entry.id, entry]));
        const saved = (onDisk as typeof inMemory).filter((entry) => entry?.id);
        const savedIds = new Set(saved.map((entry) => entry.id));
        return [...saved.map((entry) => current.get(entry.id) ?? entry), ...inMemory.filter((entry) => !savedIds.has(entry.id))];
    } catch {
        return inMemory;
    }
}

/** Memories without the secrets shared with someone who is not at the scene, and without that person's own notes. */
function withoutAbsentSecrets(chunks: MemoryChunk[], playerAction: string, hint: string): MemoryChunk[] {
    if (chunks.length === 0) { return chunks; }
    const state = readGameStateForPrompt() ?? {};
    const { isPresent } = selectPromptNarrativeContext(state, { playerAction, hint, maxChars: 0, surface: 'gm' });
    const history = historyForSecrets();
    const withheld = absentWhisperEntryIds(history, reconcileNarrativeKnowledge(state.narrativeKnowledge, history).utterances, isPresent);
    return chunks.filter((chunk) => chunk.source === 'dynamic_profile' ? isPresent(chunk.id.replace(/^dynamic:/, ''))
        : ![chunk.id, chunk.pairedReplyId].some((id) => id && withheld.has(id.replace(/^history:/, ''))))
        .map((chunk) => chunk.followingEntryId && withheld.has(chunk.followingEntryId)
            ? { ...chunk, followingExchange: undefined, followingEntryId: undefined } : chunk);
}

/** The exchanges just before this input. A connected GM starts every turn without any memory of them. */
function buildRecentTalkForPrompt(
    playerAction: string, hint: string, policy: PromptBudgetPolicy, specs: readonly PromptContextChunkSpec[], options: GmPromptOptions = {}
): RecentTalk & { currentIds: string[] } {
    const state = readGameStateForPrompt() ?? {};
    const history = historyForSecrets();
    const { isPresent } = selectPromptNarrativeContext(state, { playerAction, hint, maxChars: 0, surface: 'gm' });
    const { utterances } = reconcileNarrativeKnowledge(state.narrativeKnowledge, history);
    const names = { ...collectNotedCharacterNames(state), ...collectNpcSelectionMetadata().npcNames };
    // The input is saved before the GM is asked, but the history may not have caught up with the save.
    // Then the history ends with something older, perhaps an input that never got a reply: that one is not the current input.
    const [shown, saved] = [history, Array.isArray(state.entries) ? state.entries as typeof history : []]
        .map((entries) => entries.filter((entry) => entry?.role === 'user' || entry?.role === 'gm').at(-1));
    const newest = saved && !history.some((entry) => entry?.id === saved.id) ? saved : shown;
    const currentIds = newest?.role === 'user' ? [newest.id] : [];
    const talk = buildRecentTalk(history, {
        utterances,
        withheldIds: absentWhisperEntryIds(history, utterances, isPresent),
        correctedIds: correctedSourceIds(state),
        currentIds: new Set(currentIds),
        seenIds: options.seenEntryIds,
        nameOf: (id) => names[id.replace(/^npc:/, '')] ?? id,
        maxTurns: policy.recentTalkTurns,
        maxChars: recentTalkRoom(policy, specs),
    });
    return { ...talk, currentIds };
}

function buildMemoryContextForPrompt(
    ws: string, playerAction: string, hintText: string, policy: PromptBudgetPolicy, recent: ReadonlySet<string>
): string {
    const state = readGameStateForPrompt() ?? {};
    const selection = selectPromptNarrativeContext(state, {
        playerAction,
        hint: hintText,
        maxChars: policy.memoryChars,
        surface: 'gm',
    });
    const curated = selection.promptText;
    const rawMatches = resolveMemoryMatches(ws, playerAction, hintText, policy, recent);
    const matches = selection.excludedSourceIds.size > 0
        ? rawMatches.filter((m) => !selection.excludedSourceIds.has(m.id))
        : rawMatches;
    // The notes come out of the same total, but every conversation found keeps its share.
    const share = Math.floor((policy.memoryMatches * policy.memoryChars - curated.length) / Math.max(1, matches.length));
    return [curated, formatMemoryPromptFromChunks(matches, Math.min(policy.memoryChars, share))].filter(Boolean).join('\n');
}

function relationshipLabel(rel: RelationshipType): string {
    return rel;
}

function playerCharacterIntro(count: number): string {
    if (count > 1) {
        return 'Each of these is a human-played character. "Player" input is that character\'s own speech, thought and action. Each is one and the same person, never a companion or bystander standing next to the player. Follow the Protagonist control rules for what may be completed on their behalf.';
    }
    return 'This is the protagonist played by the human. "Player" input is this character\'s own speech, thought and action. It is one and the same person, never a companion or bystander standing next to the player. Follow the Protagonist control rules for what may be completed on their behalf.';
}

export function buildPartyPromptContextFromData(
    policy: PromptBudgetPolicy,
    ids: readonly string[],
    dynProfiles: Record<string, string>,
    loadCharacter: (id: string) => CharacterProfile | undefined
): string {
    if (ids.length === 0) {
        return '';
    }
    const players: { id: string; char: CharacterProfile }[] = [];
    const others: { id: string; char: CharacterProfile }[] = [];
    for (const id of ids) {
        const char = loadCharacter(id);
        if (!char) {
            continue;
        }
        if (char.controlledBy === 'player') {
            players.push({ id, char });
        } else {
            others.push({ id, char });
        }
    }
    const lines: string[] = [];
    const members = [...players, ...others].map((member) => member.char);
    const pushCharacter = (id: string, char: CharacterProfile): void => {
        lines.push(`--- ${char.name} (ID: ${id}) ---`);
        const names = partyCardNames(char, members);
        const pushField = (label: string, value: unknown, maxChars: number): void => {
            const clipped = clampTextForPrompt(expandCardText(value, names), maxChars);
            if (clipped) {
                lines.push(`${label}: ${clipped}`);
            }
        };
        pushField('Description', char.description, policy.partyFieldChars);
        pushField('Personality', char.personality, policy.partyFieldChars);
        const src = char.stSource;
        if (src?.scenario) {
            pushField('Scenario', src.scenario, policy.partyFieldChars);
        }
        // In a card from elsewhere these tell an AI how to speak as this person. As the hero, the human plays them.
        const playedCard = char.controlledBy === 'player' && Boolean(src?.spec_version);
        if (src?.system_prompt && !playedCard) {
            pushField('Character rules', src.system_prompt, policy.partyFieldChars);
        }
        if (src?.first_mes && !playedCard) {
            pushField('Opening line hint', src.first_mes, policy.partyFieldChars);
        }
        if (src?.mes_example) {
            const clipped = clampTextForPrompt(expandCardText(src.mes_example, names), policy.partyExampleChars);
            if (clipped) {
                lines.push(`Example dialogue:\n${clipped}`);
            }
        }
        if (dynProfiles[id]) {
            pushField('Dynamic memory', dynProfiles[id], policy.dynamicProfileChars);
            lines.push(`(${CHARACTER_NOTE_PRIVACY})`);
        }
    };
    if (players.length > 0) {
        lines.push('[Player Character]');
        lines.push(playerCharacterIntro(players.length));
        for (const member of players) {
            pushCharacter(member.id, member.char);
        }
    }
    if (others.length > 0) {
        lines.push('[Party Members]');
        for (const member of others) {
            pushCharacter(member.id, member.char);
        }
        lines.push('Have party members react in character, converse with each other, and adapt gear to the current world theme.');
    }
    return lines.join('\n');
}

function buildPartyPromptContext(policy: PromptBudgetPolicy): string {
    return buildPartyPromptContextFromData(policy, getPartyIds(), loadDynamicProfiles(), loadCharacterById);
}

function buildPartyPromptContextReadOnly(policy: PromptBudgetPolicy): string {
    return buildPartyPromptContextFromData(
        policy,
        getPartyIdsReadOnly(),
        loadDynamicProfilesReadOnly(),
        loadCharacterByIdReadOnly
    );
}

export function buildPartyDirectorPromptContextFromData(
    director: PartyDirectorView | undefined,
    loadCharacter: (id: string) => CharacterProfile | undefined
): string {
    if (!director) {
        return '';
    }
    const playerIds = new Set<string>();
    const idToName = new Map<string, string>();
    for (const id of Object.keys(director.members)) {
        const char = loadCharacter(id);
        idToName.set(id, char?.name || id);
        if (char?.controlledBy === 'player') playerIds.add(id);
    }
    const npcIds = Object.keys(director.members).filter((id) => !playerIds.has(id));
    const playersAreTheOnlyMembers = playerIds.size > 0 && npcIds.length === 0;
    const lines = ['[Party Director — NPC speech & relationships]'];
    if (!playersAreTheOnlyMembers) {
        const g = director.global;
        if (!g.npcBanterEnabled) {
            lines.push('NPC banter: OFF — party NPCs speak only when addressed or plot-critical.');
        } else {
            lines.push('NPC banter: ON — allow natural party dialogue when pacing fits.');
        }
        if (g.combatQuietMode) {
            lines.push('Combat quiet mode: ON — minimize cross-talk during tense combat turns.');
        }
    }
    if (director.notes) {
        lines.push(`Director notes: ${director.notes}`);
    }
    if (playersAreTheOnlyMembers) {
        return director.notes ? lines.join('\n') : '';
    }

    for (const id of npcIds) {
        const cfg = director.members[id];
        const name = idToName.get(id) || id;
        const tags: string[] = [];
        if (cfg.muted) {
            tags.push('MUTED — do not give this character dialogue unless the player addresses them');
        }
        if (cfg.forceSpeak) {
            tags.push('FORCE SPEAK — include a brief in-character line this turn if possible');
        }
        if (!cfg.muted && !cfg.forceSpeak) {
            if (cfg.verbosity <= 20) {
                tags.push('verbosity: low — rare optional lines only');
            } else if (cfg.verbosity >= 80) {
                tags.push('verbosity: high — frequent reactions and banter');
            } else {
                tags.push(`verbosity: ${cfg.verbosity}/100`);
            }
        }
        lines.push(`--- ${name} (${id}) ---`);
        if (tags.length > 0) {
            lines.push(tags.join('; '));
        }
        const relParts = Object.entries(cfg.relationships)
            .filter(([otherId]) => otherId !== id)
            .map(([otherId, rel]) => `${idToName.get(otherId) || otherId}: ${relationshipLabel(rel)}`);
        if (relParts.length > 0) {
            lines.push(`Relationships: ${relParts.join('; ')}`);
        }
    }
    lines.push('Respect muted/verbosity flags. Use relationship tone when NPCs address each other.');
    return lines.join('\n');
}

function buildPartyDirectorPromptContext(): string {
    return buildPartyDirectorPromptContextFromData(loadPartyDirector(), loadCharacterById);
}

function buildPartyDirectorPromptContextReadOnly(): string {
    return buildPartyDirectorPromptContextFromData(loadPartyDirectorReadOnly(), loadCharacterByIdReadOnly);
}

function getActiveCharacterIdReadOnly(): string | undefined {
    const charDir = tryGetCharactersDirReadOnly();
    const file = charDir ? path.join(charDir, 'active_character.txt') : '';
    return file && fs.existsSync(file) ? fs.readFileSync(file, 'utf-8').trim() : undefined;
}

/** People, days and places as the host knows them now. Reads only, so the Inspector shows what will be sent. */
function worldTimeContextReadOnly(): WorldTimeContext {
    const members = getPartyIdsReadOnly().map((id) => ({ id, char: loadCharacterByIdReadOnly(id) }));
    const worldState = isWorldStateEnabled() ? loadWorldState() : undefined;
    return {
        on: loadGameRules().worldMovesOn === true,
        people: {
            level: loadGameRules().npcInitiative ?? 'off',
            ...collectNpcSelectionMetadata(),
            ...initiativeParty(members, getActiveCharacterIdReadOnly()),
            ...initiativeTalk(loadPartyDirectorReadOnly()),
            worldDay: worldState?.worldTurn,
            history: historyForSecrets() as InitiativeContext['history'],
        },
        ...worldSources(worldState ?? undefined, isWorldForgeEnabled() ? loadWorldForge() ?? undefined : undefined),
    };
}

/** What could happen on its own in the coming reply: one kind of thing, or nothing. */
function buildInitiativePromptContext(playerAction: string): string {
    if ((loadGameRules().npcInitiative ?? 'off') === 'off' && !loadGameRules().worldMovesOn) { return ''; }
    const state = readGameStateForPrompt();
    if (!state) { return ''; }
    const ctx = worldTimeContextReadOnly();
    const world = offerWorld(state, playerAction, ctx);
    const people = world.first ? '' : formatInitiativePrompt(offerInitiative(state, playerAction, ctx.people));
    return people || formatWorldOffer(world);
}

/** Day, town and what to report about them. */
function buildWorldTimePromptText(): string {
    const state = loadGameRules().worldMovesOn ? readGameStateForPrompt() : undefined;
    return state ? formatWorldTime(state, worldTimeContextReadOnly()) : '';
}

function formatTravelEncounterLine(enc: TravelEncounter): string {
    const locale = getConfiguredLocale();
    const key = `gm.travel.encounter.${enc.templateId}`;
    const localized = t(key, { region: enc.regionName ?? enc.regionId }, locale);
    if (localized && localized !== key) {
        return localized;
    }
    return enc.text;
}

function buildTravelEncounterPromptContext(playerAction: string): string {
    const rules = loadGameRules();
    if (!rules.enableTravelEncounters || !isWorldForgeEnabled()) {
        return '';
    }
    const forge = loadWorldForge();
    if (!forge) { return ''; }

    const locations = forge.geography.locations.map((loc) => ({
        id: loc.id,
        name: loc.name
    }));
    const passage = parseNarrativeTimePassage(playerAction, locations);
    if (!passage || passage.kind !== 'travel' || !passage.locationId) {
        return '';
    }

    const gameState = readGameStateForPrompt();
    const world = gameState?.world as Record<string, unknown> | undefined;
    const currentLocationId = typeof world?.currentLocationId === 'string'
        ? world.currentLocationId
        : undefined;
    const fromLoc = forge.geography.locations.find((l) => l.id === currentLocationId);
    const toLoc = forge.geography.locations.find((l) => l.id === passage.locationId);
    const fromRegionId = fromLoc?.regionId;
    const toRegionId = toLoc?.regionId;
    if (!fromRegionId || !toRegionId) { return ''; }

    const path = findRegionPath(forge.geography.regions, fromRegionId, toRegionId);
    if (!path?.length) { return ''; }

    const worldSeed = forge.meta.worldSeed ?? forge.meta.worldName ?? 'world';
    const density = (rules.travelEncounterDensity ?? 'medium') as EncounterDensity;
    const regionNames: Record<string, string> = {};
    for (const region of forge.geography.regions) {
        regionNames[region.id] = region.name;
    }
    const encounters = rollTravelEncounters({
        worldSeed,
        regions: forge.geography.regions,
        fromRegionId,
        toRegionId,
        travelDays: passage.steps,
        density,
        regionNames
    });
    return buildTravelEncounterPromptLines(
        encounters,
        MAX_TRAVEL_ENCOUNTER_LINES,
        formatTravelEncounterLine
    );
}

function buildLivingWorldTravelPromptContext(playerAction: string): string {
    const rules = loadGameRules();
    if (!rules.enableCommerce || !isWorldForgeEnabled()) {
        return '';
    }
    const forge = loadWorldForge();
    const rawForge = loadWorldForgeDocument();
    const commerce = forge && rawForge ? resolveCommerceForge(forge, rawForge) : undefined;
    if (!forge || !commerce) { return ''; }

    const locations = forge.geography.locations.map((loc) => ({
        id: loc.id,
        name: loc.name
    }));
    const passage = parseNarrativeTimePassage(playerAction, locations);
    if (!passage || passage.kind !== 'travel' || !passage.locationId) {
        return '';
    }

    const gameState = readGameStateForPrompt() as ({
        commerce?: { cargo?: unknown[]; transportId?: string };
        world?: { currentLocationId?: string };
    } | undefined);
    const fromLocationId = typeof gameState?.world?.currentLocationId === 'string'
        ? gameState.world.currentLocationId
        : undefined;
    if (!fromLocationId || fromLocationId === passage.locationId) { return ''; }

    const transport = resolveTransportForTheme(commerce, forge.meta.theme, gameState?.commerce?.transportId);
    if (!transport) { return ''; }
    const cargo = Array.isArray(gameState?.commerce?.cargo) ? gameState.commerce.cargo : [];
    const weight = cargoWeight(commerce, cargo as CargoEntry[]);
    const plan = planTravel({
        fromLocationId,
        toLocationId: passage.locationId,
        locations: forge.geography.locations,
        regions: forge.geography.regions,
        transportId: transport.id,
        forge: commerce,
    }, weight);
    if (!plan) { return ''; }

    const fromName = forge.geography.locations.find((loc) => loc.id === fromLocationId)?.name ?? fromLocationId;
    const toName = forge.geography.locations.find((loc) => loc.id === passage.locationId)?.name ?? passage.locationId;
    const regionPath = plan.regionPath.length > 0 ? ` Region path: ${plan.regionPath.join(' -> ')}.` : '';

    return `[Living World — Travel Plan]
Detected travel intent: ${fromName} -> ${toName}.
Transport: ${plan.transportName}. Estimated duration: ${plan.days} world turn(s). Estimated food cost: ${plan.foodCost}.${regionPath}
If the travel proceeds, set turn_result.elapsedWorldTurns=${plan.days} and record the arrival: ${recordPlaceInstruction(passage.locationId)}. If the travel is interrupted or cancelled, use the actual elapsedWorldTurns and do not move the final location.`;
}

function buildPacingHintPromptContext(): string {
    const hintInPrompt = vscode.workspace.getConfiguration('textAdventure.pacing')
        .get<boolean>('hintInPrompt', false);
    if (!hintInPrompt) { return ''; }

    const ws = getWorkspacePath();
    if (!ws) { return ''; }

    const windowSize = vscode.workspace.getConfiguration('textAdventure.pacing')
        .get<number>('windowSize', DEFAULT_PACING_WINDOW_SIZE);
    const threshold = vscode.workspace.getConfiguration('textAdventure.pacing')
        .get<number>('dominanceThreshold', DEFAULT_PACING_DOMINANCE_THRESHOLD);
    const journalTurns = readJournalTurnsFromPath(path.join(ws, 'state_journal.ndjson'));
    const pacingWindow = analyzeRecentPacing(journalTurns, windowSize);
    const locale = getConfiguredLocale();
    return buildPacingHintLine(pacingWindow, threshold, (beat: Beat) =>
        t(`gm.pacing.hint.${beat}`, undefined, locale)
    );
}

function buildScenarioDirectorPromptContext(): string {
    const director = loadScenarioDirector();
    const pacingHint = buildPacingHintPromptContext();
    if (!director) {
        return pacingHint;
    }
    const lines = ['[Scenario Director]'];
    if (director.scenarioTitle) {
        lines.push(`Scenario: ${director.scenarioTitle}`);
    }
    if (director.act || director.chapter) {
        lines.push(`Act/Chapter: ${[director.act, director.chapter].filter(Boolean).join(' / ')}`);
    }
    if (director.scene) {
        lines.push(`Scene: ${director.scene}`);
    }
    if (director.objective) {
        lines.push(`Objective: ${director.objective}`);
    }
    if (director.successConditions.length > 0) {
        lines.push(`Success: ${director.successConditions.join('; ')}`);
    }
    if (director.failConditions.length > 0) {
        lines.push(`Fail if: ${director.failConditions.join('; ')}`);
    }
    if (director.guidanceMode === 'sandbox') {
        lines.push('Guidance: sandbox — prioritize player agency; use director beats as optional color only.');
    } else if (director.guidanceMode === 'guided') {
        lines.push('Guidance: guided — follow the objective and scene structure while allowing minor detours.');
    } else if (director.guidanceMode === 'railroad') {
        lines.push('Guidance: railroad — keep the plot on the listed objective and success path.');
    }
    if (director.optionalEncounters.length > 0) {
        lines.push(`Optional encounters: ${director.optionalEncounters.join('; ')}`);
    }
    if (director.achievedEndings && director.achievedEndings.length > 0) {
        lines.push(`Achieved ending flags: ${director.achievedEndings.join(', ')}`);
    }
    if (pacingHint) {
        lines.push(pacingHint);
    }
    return lines.join('\n');
}

/** What to report about objects, and the kept ones the player speaks of now. */
function buildKeepsakePromptText(playerAction: string): string {
    const state = readGameStateForPrompt(), on = loadGameRules().keepsakeOffers === true;
    if (!on && !state?.narrativeKeepsakes) { return ''; }
    return formatKeepsakePrompt(state ?? {}, playerAction, { on, history: historyForSecrets() as InitiativeContext['history'] });
}

/** What to report about people, and the known ties of those who matter now. */
function buildTiePromptText(playerAction: string): string {
    if (loadGameRules().tieReports !== true) { return ''; }
    return formatTiePrompt(readGameStateForPrompt() ?? {}, playerAction, { on: true, history: historyForSecrets() as InitiativeContext['history'], people: peopleContext() });
}

/** When a fight begins, or how the turn in hand has been decided. */
function buildFightPromptText(playerAction: string): string {
    const rules = loadRulesInPlay(), state = readGameStateForPrompt() ?? {};
    if (rules.playStyle === 'story') return formatTechniques(reconcileNarrativeTechniques(state.narrativeTechniques, narrativeEntries(state)));
    return rules.talkFights === true ? formatFightPrompt(state, playerAction, fightContext()) : '';
}

function buildNarrativeTimePromptContext(playerAction: string): string {
    const rules = loadGameRules();
    const block = buildNarrativeTimePromptBlock({ emergentSimulation: rules.enableEmergentSimulation });
    return [block, buildWorldTimePromptText(), buildKeepsakePromptText(playerAction), buildTiePromptText(playerAction), buildFightPromptText(playerAction)].filter(Boolean).join('\n\n');
}

function buildDomainPromptContextForGm(playerAction: string): string {
    const state = readGameStateForPrompt();
    return buildDomainPromptContext(state, playerAction);
}

function buildGuildPromptContextForGm(playerAction: string): string {
    const state = readGameStateForPrompt();
    return buildGuildPromptContext(state, playerAction);
}

function buildCampaignJobBoardPromptContextFromWorldState(worldState: WorldState | undefined): string {
    const state = readGameStateForPrompt();
    const world = state?.world as { currentLocationId?: string } | undefined;
    const currentLocationId = typeof world?.currentLocationId === 'string'
        ? world.currentLocationId
        : undefined;
    const worldTurn = typeof worldState?.worldTurn === 'number' ? worldState.worldTurn : 0;
    return buildCampaignJobBoardPromptContext(currentLocationId, worldTurn);
}

function buildCampaignJobBoardPromptContextForGm(): string {
    const simWorld = isWorldStateEnabled() ? loadWorldState() : undefined;
    return buildCampaignJobBoardPromptContextFromWorldState(simWorld);
}

function buildGameRulesPromptContext(): string {
    const rules = loadRulesInPlay();
    const lines = ['[Game Rules]'];
    if (!rules.enableRpgMechanics) {
        lines.push('RPG mechanics (HP/MP numeric tracking) are DISABLED. Focus on narrative flow; omit combat stats unless the player explicitly requests them.');
    } else {
        lines.push(`RPG mechanics ENABLED. Default max HP: ${rules.defaultMaxHp}, max MP: ${rules.defaultMaxMp}. Dice difficulty tone: ${rules.diceDifficulty}. Track HP/MP changes via status patches only when mechanics are relevant.`);
    }

    if (rules.playStyle === 'story') {
        lines.push('STORY ONLY: this adventure has no fight system. Tell fights and dangers like any other scene, in prose and with choices, one stretch at a time. You decide who wins, loses, gives way or gets away, from what the player does and what the story has shown. The protagonist can lose, but lives, and the story goes on from there. Use no HP, MP, damage numbers or turn counts, and report no turn_result.fight or encounterOps. Techniques may be used as part of the telling.');
    }

    if (rules.skillCommentary) {
        lines.push('SKILL COMMENTARY ENABLED: Give personalities to the player\'s skills/stats. When a skill check occurs or a skill is relevant, have the skill itself "speak" as a voice in the player\'s head (e.g. "LOGIC [Easy: Success] - That doesn\'t make sense.").');
    }
    if (rules.backgroundSimulation) {
        lines.push('BACKGROUND SIMULATION ENABLED: The world is alive. Even if the player does nothing, time passes, NPCs act on their own agendas, and events occur in the background. Report these changes naturally in the narrative.');
    }
    if (rules.autoLorebookGrowth) {
        lines.push('AUTO LOREBOOK GROWTH ENABLED: The world lore is expanding. If new important nouns (locations, factions, items) are introduced, naturally define them in the narrative so they can be extracted later.');
    }
    if (rules.enableCampaignKit) {
        const kitId = typeof rules.campaignKitId === 'string' && rules.campaignKitId.trim()
            ? rules.campaignKitId.trim()
            : '(theme auto-detect or campaign_kit.json)';
        lines.push(`CAMPAIGN KIT ENABLED (${kitId}): Frame play as hub → jobs/rumors → expedition site → findings → appraisal/services → world reaction. Use discoveryOps for ledger updates.`);
    }
    if (rules.enableStoryCombat) {
        lines.push(buildStoryCombatPromptInstruction());
    }

    return lines.join('\n');
}

function buildWorldForgePromptContext(policy: PromptBudgetPolicy): string {
    if (!isWorldForgeEnabled()) { return ''; }
    const forge = loadWorldForge();
    if (!forge) { return ''; }

    const state = readGameStateForPrompt();
    const statusLocation = typeof state?.status === 'object' && state.status !== null
        ? (state.status as Record<string, unknown>).location as string | undefined
        : undefined;
    const worldState = state?.world as Record<string, unknown> | undefined;
    const currentLocationId = typeof worldState?.currentLocationId === 'string'
        ? worldState.currentLocationId
        : undefined;

    const resolvedLoc = currentLocationId
        ? forge.geography.locations.find((l) => l.id === currentLocationId)
        : resolveCurrentLocation(statusLocation);

    const lines = [`[World — ${forge.meta.worldName}]`];
    if (forge.meta.theme) { lines.push(`Theme: ${forge.meta.theme}`); }

    if (resolvedLoc) {
        const region = resolvedLoc.regionId
            ? forge.geography.regions.find((r) => r.id === resolvedLoc.regionId)
            : undefined;
        lines.push(`Player location: ${resolvedLoc.name}${region ? ` (${region.name})` : ''}`);
        if (resolvedLoc.description) { lines.push(`  ${resolvedLoc.description}`); }
        const locParts: string[] = [resolvedLoc.type];
        if (resolvedLoc.population) { locParts.push(`pop.${resolvedLoc.population}`); }
        if (resolvedLoc.factionControl) {
            const fc = forge.factions.find((f) => f.id === resolvedLoc.factionControl);
            locParts.push(`controlled by ${fc?.name ?? resolvedLoc.factionControl}`);
        }
        if (resolvedLoc.services && resolvedLoc.services.length > 0) {
            locParts.push(`services: ${resolvedLoc.services.join(', ')}`);
        }
        lines.push(`  → ${locParts.join(', ')}`);
        const townRules = loadGameRules();
        const town = townRules.enableTownView !== true ? '' : currentTownPromptLine({
            forge, place: resolvedLoc, workspaceRoot: getWorkspacePath(),
            activeMobileBaseSettlementId: townRules.enableVehicleSystem === true
                ? extractActiveMobileBaseSettlementId(loadVehicleState()) : undefined,
        });
        if (town) { lines.push(`  ${town}`); }
        if (region?.dangerLevel !== undefined) {
            lines.push(`  Danger: ${region.dangerLevel}/10${region.description ? ` — ${region.description}` : ''}`);
        }
        const hazardLine = buildRegionHazardPromptLine(region);
        if (hazardLine) { lines.push(`  ${hazardLine}`); }
    } else if (statusLocation) {
        lines.push(`Player location: ${statusLocation} (not mapped in world_forge.json)`);
    }
    if (!currentLocationId || !resolvedLoc) {
        const startPlace = buildStartPlaceContext(forge, Boolean(statusLocation));
        if (startPlace) { lines.push(startPlace); }
    }
    lines.push(buildWorldGroundingContext(forge, worldState as GameStateWorld | undefined, previewMarketTravel()));

    const fogInPrompt = vscode.workspace.getConfiguration('textAdventure.cartography')
        .get<boolean>('fogInPrompt', false);
    if (fogInPrompt) {
        const discovered = Array.isArray(worldState?.discoveredRegionIds)
            ? (worldState.discoveredRegionIds as string[])
            : [];
        const unexplored = listUnexploredRegionNames(forge, discovered);
        const fogLine = buildFogUnexploredPromptLine(unexplored);
        if (fogLine) { lines.push(fogLine); }
    }

    const revealInPrompt = vscode.workspace.getConfiguration('textAdventure.cartography')
        .get<boolean>('revealInPrompt', false);
    if (revealInPrompt) {
        // Not advertised: common connected-GM adapter does not accept this operation.
    }

    const rules = loadGameRules();
    if (rules.enableCommerce) {
        lines.push(TRADE_OPS_PROMPT_LINE);
        const gameState = readGameStateForPrompt() as { commerce?: { food?: number } } | undefined;
        const food = gameState?.commerce?.food;
        if (typeof food === 'number' && food <= 0) {
            lines.push(
                '[Living World — Supplies] Travel rations depleted (food: 0). '
                + 'Narrate hunger risk; further travel cannot consume more food until resupplied.'
            );
        }
    }
    if (rules.enableNpcAgency && rules.enableNpcRegistry) {
        // Not advertised: common connected-GM adapter does not accept this operation.
        if (rules.enableNpcRelationships) {
            // Not advertised: common connected-GM adapter does not accept this operation.
        }
    }

    if (forge.factions.length > 0) {
        lines.push('Factions:');
        for (const faction of forge.factions.slice(0, policy.worldFactionCount)) {
            const parts: string[] = [faction.type];
            if (faction.power !== undefined) { parts.push(`power:${faction.power}`); }
            let line = `  ${faction.name} (${parts.join(', ')})`;
            if (faction.goals && faction.goals.length > 0) {
                line += ` — ${faction.goals.slice(0, 2).join(', ')}`;
            }
            if (faction.enemies && faction.enemies.length > 0) {
                const enemyNames = faction.enemies
                    .map((eid) => forge.factions.find((f) => f.id === eid)?.name ?? eid)
                    .slice(0, 2).join(', ');
                line += ` [enemy of: ${enemyNames}]`;
            }
            lines.push(line);
        }
    }

    if (forge.loreHistory.length > 0) {
        lines.push('World lore:');
        const recent = forge.loreHistory.slice(-policy.worldLoreCount);
        for (const entry of recent) {
            const prefix = entry.era
                ? `${entry.era}${entry.yearsBefore !== undefined ? ` (-${entry.yearsBefore}yr)` : ''}`
                : entry.yearsBefore !== undefined ? `-${entry.yearsBefore}yr` : '';
            lines.push(`  ${prefix ? `${prefix}: ` : ''}${entry.event}`);
        }
    }

    lines.push('Shape narration, NPC reactions, and world events to reflect this world context.');
    return lines.join('\n');
}

function buildLivingWorldBondPromptContextsFromWorldState(
    worldState: WorldState | undefined
): { npcBonds: string; playerBonds: string; factionRelations: string } {
    if (!isWorldStateEnabled() || !livingWorldEnabled(loadGameRules())) {
        return { npcBonds: '', playerBonds: '', factionRelations: '' };
    }
    if (!worldState) {
        return { npcBonds: '', playerBonds: '', factionRelations: '' };
    }
    const forge = isWorldForgeEnabled() ? loadWorldForge() : undefined;
    return buildLivingWorldBondPromptBlocks(worldState, loadNpcRegistry(), loadGameRules(), forge ?? undefined);
}

function buildLivingWorldBondPromptContexts(): { npcBonds: string; playerBonds: string; factionRelations: string } {
    if (!isWorldStateEnabled() || !livingWorldEnabled(loadGameRules())) {
        return { npcBonds: '', playerBonds: '', factionRelations: '' };
    }
    return buildLivingWorldBondPromptContextsFromWorldState(loadWorldState());
}

function buildWorldStatePromptContextFromWorldState(
    policy: PromptBudgetPolicy,
    worldState: WorldState | undefined
): string {
    if (!isWorldStateEnabled()) { return ''; }
    if (!worldState) { return ''; }

    const forge = isWorldForgeEnabled() ? loadWorldForge() : undefined;
    const lines = [`[World State — Turn ${worldState.worldTurn}]`];
    if (loadGameRules().enableCommerce) {
        lines.push(buildPersistedTradeContext(worldState.recentChanges ?? [], worldState.worldTurn));
    }

    // 派閥パワー・モラル
    const factionEntries = Object.entries(worldState.factions);
    if (factionEntries.length > 0) {
        const parts: string[] = [];
        for (const [id, fs] of factionEntries.slice(0, policy.worldStateFactionCount)) {
            const name = forge?.factions.find((f) => f.id === id)?.name ?? id;
            const power = Math.round(fs.power);
            const moraleTag = (fs.morale ?? 50) >= 70 ? '↑morale'
                : (fs.morale ?? 50) <= 30 ? '↓morale' : '';
            const recentTag = fs.recentEvents?.[0] ? ` [${fs.recentEvents[0]}]` : '';
            parts.push(`${name} power:${power}${moraleTag ? ` ${moraleTag}` : ''}${recentTag}`);
        }
        lines.push(`Factions: ${parts.join(' | ')}`);
    }

    // アクティブなグローバルイベント
    const activeEvents = worldState.globalEvents ?? [];
    for (const ev of activeEvents.slice(0, policy.worldEventCount)) {
        const remaining = ev.turnsRemaining !== undefined ? `, ${ev.turnsRemaining} turns left` : '';
        lines.push(`⚠ [${ev.severity}] ${ev.description}${remaining}`);
    }

    // 最近のシミュレーション変化（gmHint が設定された warning/critical のみ、最大3件）
    const recentChanges = pruneExpiredEvents(worldState.recentChanges ?? [], worldState.worldTurn);
    const notableChanges = recentChanges
        .filter((c) => c.severity !== 'info' && c.gmHint)
        .slice(-policy.worldChangeCount);
    for (const c of notableChanges) {
        lines.push(`⚡ [${c.category}] ${c.gmHint}`);
    }

    // Active Quest Objective
    const questObjective = buildActiveQuestObjective(worldState.questHooks);
    if (questObjective) {
        lines.push('');
        lines.push(questObjective);
    }
    const completedQuests = buildCompletedQuestContext(worldState.questHooks);
    if (completedQuests) { lines.push('', completedQuests); }

    const rules = loadGameRules();
    const reputationInPrompt = vscode.workspace.getConfiguration('textAdventure.reputation')
        .get<boolean>('inPrompt', false);
    if (rules.enableFactionReputation && reputationInPrompt) {
        const repFactions = factionEntries
            .map(([id, fs]) => ({
                id,
                name: forge?.factions.find((f) => f.id === id)?.name ?? id,
                rep: fs.playerReputation ?? 0
            }))
            .filter((f) => f.rep !== 0);
        const repLine = buildReputationPromptLine(repFactions, MAX_REPUTATION_PROMPT_FACTIONS);
        if (repLine) {
            lines.push('');
            lines.push(repLine);
        }
    }

    if (livingWorldEnabled(rules) && forge) {
        const gameState = readGameStateForPrompt();
        const world = gameState?.world as { currentLocationId?: string } | undefined;
        const playerLoc = typeof world?.currentLocationId === 'string'
            ? world.currentLocationId
            : undefined;
        const commerceState = gameState?.commerce as {
            credits?: number;
            food?: number;
            transportId?: string;
            playerRole?: string;
            cargo?: Array<{ commodityId: string; qty: number }>;
        } | undefined;
        const playerCommerce = (
            rules.enableCommerce
            && commerceState
            && typeof commerceState.credits === 'number'
        )
            ? {
                credits: Math.floor(commerceState.credits),
                food: typeof commerceState.food === 'number' ? Math.floor(commerceState.food) : 30,
                transportId: typeof commerceState.transportId === 'string'
                    ? commerceState.transportId
                    : 'wagon',
                playerRole: (
                    typeof commerceState.playerRole === 'string'
                        ? commerceState.playerRole
                        : rules.playerRole
                ) as import('./livingWorldTypes').PlayerRole,
                cargo: Array.isArray(commerceState.cargo) ? commerceState.cargo : [],
            }
            : undefined;
        const livingLines = buildLivingWorldGmLines(
            forge,
            worldState,
            loadNpcRegistry(),
            rules,
            loadWorldForgeDocument(),
            playerLoc,
            playerCommerce
        );
        if (livingLines) {
            lines.push('');
            lines.push(livingLines);
        }
    }

    lines.push('Weave faction dynamics and world threats into narration where naturally appropriate.');
    return lines.join('\n');
}

function buildWorldStatePromptContext(policy: PromptBudgetPolicy): string {
    if (!isWorldStateEnabled()) { return ''; }
    return buildWorldStatePromptContextFromWorldState(policy, loadWorldState());
}

function buildNpcRegistryPromptContext(policy: PromptBudgetPolicy): string {
    if (!loadGameRules().enableNpcRegistry) { return ''; }
    const registry = loadNpcRegistry();
    if (Object.keys(registry.npcs).length === 0) { return ''; }

    // currentLocationId フィルタ: 同じ場所にいる NPC を優先、最大3人
    const gameState = readGameStateForPrompt();
    const worldState = gameState?.world as Record<string, unknown> | undefined;
    const currentLocationId = typeof worldState?.currentLocationId === 'string'
        ? worldState.currentLocationId : undefined;

    let entries = Object.entries(registry.npcs);
    if (currentLocationId) {
        // at location first, then no-locationId NPCs, skip others
        const atLocation = entries.filter(([, npc]) => npc.locationId === currentLocationId);
        const noLocation = entries.filter(([, npc]) => !npc.locationId);
        entries = [...atLocation, ...noLocation].slice(0, policy.npcCountWithLocation);
    } else {
        entries = entries.slice(0, policy.npcCountWithoutLocation);
    }
    if (entries.length === 0) { return ''; }

    const lines = ['[NPC Awareness]',
        'These are canonical NPC identities. Do not rename, merge, or replace them from retrieved dialogue. '
        + 'Conversation-only people stay separate unless explicitly registered.'];
    let npcCount = 0;
    for (const [id, npc] of entries) {
        if (npcCount >= (currentLocationId ? policy.npcCountWithLocation : policy.npcCountWithoutLocation)) { break; }
        const d = npc.disposition;
        const urgentNeeds = npc.needs.filter((n) => n.urgency >= 31).sort((a, b) => b.urgency - a.urgency);
        const recentMemories = npc.memories.slice(-3);

        const trustLabel = d.playerTrust >= TRUST_WHEREABOUTS_EXACT_MIN ? 'high — willing to share intel'
            : d.playerTrust <= TRUST_WHEREABOUTS_UNKNOWN_MAX ? 'low — guarded and cautious'
            : `${d.playerTrust}/100`;
        const romanceNote = d.playerRomance >= 60 ? ` romance:${d.playerRomance}` : '';
        const fearNote = d.playerFear >= 50 ? ` FEAR:${d.playerFear}` : '';

        lines.push(`--- ${npc.name} (${id}) ---`);
        lines.push(`Disposition: trust=${trustLabel}${romanceNote}${fearNote} mood=${d.mood}`);

        if (urgentNeeds.length > 0) {
            for (const need of urgentNeeds.slice(0, 2)) {
                const urgencyLabel = need.urgency >= 81 ? 'URGENT' : need.urgency >= 61 ? 'HIGH' : 'MED';
                lines.push(`Need [${urgencyLabel}]: ${need.description} (urgency:${need.urgency})`);
            }
        }

        if (recentMemories.length > 0) {
            const memLine = recentMemories
                .map((m) => `"${clampTextForPrompt(m.content, policy.npcMemoryChars)}" [${m.emotionalWeight}]`)
                .join(' / ');
            lines.push(`Memory: ${memLine}`);
        }

        if (npc.dialogueHints) {
            const hint = d.playerTrust >= TRUST_WHEREABOUTS_EXACT_MIN && npc.dialogueHints.highTrust ? npc.dialogueHints.highTrust
                : d.playerTrust <= TRUST_WHEREABOUTS_UNKNOWN_MAX && npc.dialogueHints.lowTrust ? npc.dialogueHints.lowTrust
                : urgentNeeds.length > 0 && urgentNeeds[0].urgency >= 61 && npc.dialogueHints.highUrgency ? npc.dialogueHints.highUrgency
                : d.playerFear >= 50 && npc.dialogueHints.highFear ? npc.dialogueHints.highFear
                : d.playerRomance >= 60 && npc.dialogueHints.romance ? npc.dialogueHints.romance
                : '';
            if (hint) { lines.push(`Hint: ${clampTextForPrompt(hint, policy.npcHintChars)}`); }
        }

        if (npc.personalityTraits && npc.personalityTraits.length > 0) {
            lines.push(`Traits: ${npc.personalityTraits.join(', ')}`);
        }
        npcCount++;
    }
    lines.push('Use disposition/memory/needs to shape NPC tone and what they volunteer to the player.');
    return lines.join('\n');
}

function buildLorebookPromptContext(hintText: string, policy: PromptBudgetPolicy): string {
    const matches = resolveLorebookForPrompt(hintText, policy.loreMatches);
    if (matches.length === 0) {
        return '';
    }
    const parts = ['[Lorebook — matched + pinned entries]'];
    for (const e of matches) {
        const tag = e.pinned ? '📌 ' : '';
        parts.push(`--- ${tag}${e.comment || e.id || 'entry'} ---`);
        parts.push(clampTextForPrompt(e.content, policy.loreChars));
    }
    return parts.join('\n');
}

/** Turn Inspector / turn_result 用に発火したロアブックのラベルを返す。 */
export function getTriggeredLoreLabels(hintText: string, maxEntries = 5, withParty = true): string[] {
    return resolveLorebookForPrompt(hintText, maxEntries, withParty).map((e) => {
        const label = String(e.comment || e.id || 'entry').trim();
        return e.pinned ? `📌 ${label}` : label;
    }).filter((label) => label.length > 0);
}

function buildNarrativeGuidanceForPrompt(playerAction: string): string {
    return [narrativeGuidance(loadGameRules()), privateInputRule(playerAction, historyForSecrets())].filter(Boolean).join('\n');
}

function buildHintText(playerAction: string, policy: PromptBudgetPolicy): string {
    const state = readGameStateForPrompt() ?? {};
    const excluded = correctedSourceIds(state);
    const knowledge = reconcileNarrativeKnowledge(state.narrativeKnowledge, getGameEntryHistory());
    const directionIds = new Set(
        knowledge.utterances.filter((u) => u.scope === 'direction').map((u) => u.entryId)
    );
    const recent = getGameEntryHistory()
        .filter((e) => !e.excludedFromPrompt && !excluded.has(e.id) && !directionIds.has(e.id))
        .slice(-3)
        .map((e) => e.content);
    return buildHintTextFromContents(recent, playerAction, policy.hintChars);
}

/**
 * Preview for Turn Inspector — does not mark a summary as consumed.
 */
function buildWorldChangeSummaryContextFromWorldState(worldState: WorldState | undefined): string {
    if (!worldState?.recentChanges?.length) { return ''; }
    return buildWorldChangeSummaryFromChanges(
        worldState.recentChanges,
        worldState.worldTurn,
        undefined
    );
}

function shouldOfferWorldChangeSummaryCandidate(
    summaryTurn: number | undefined,
    sourceDigest: string,
    worldState: WorldState | undefined
): boolean {
    if (summaryTurn === undefined) {
        return false;
    }
    const lastInjectedTurn = worldState?.lastInjectedWorldChangeSummaryTurn ?? -1;
    const lastInjectedDigest = worldState?.lastInjectedWorldChangeSummaryDigest;
    if (lastInjectedTurn > summaryTurn) {
        return false;
    }
    if (lastInjectedTurn === summaryTurn && lastInjectedDigest === sourceDigest) {
        return false;
    }
    return true;
}

function buildWorldChangeSummaryCandidateFromWorldState(
    worldState: WorldState | undefined
): { text: string; ackToken: WorldChangeSummaryAckToken } | undefined {
    if (!worldState?.recentChanges?.length) {
        return undefined;
    }
    const summary = buildWorldChangeSummaryContextFromWorldState(worldState);
    if (!summary) {
        return undefined;
    }
    const summaryTurn = resolveWorldChangeSummaryTurn(
        worldState.recentChanges,
        worldState.worldTurn,
        undefined
    );
    const sourceDigest = hashPromptReceiptText(summary);
    if (!shouldOfferWorldChangeSummaryCandidate(summaryTurn, sourceDigest, worldState) || summaryTurn === undefined) {
        return undefined;
    }
    return {
        text: summary,
        ackToken: {
            tokenId: `worldChangeSummary:${summaryTurn}:${sourceDigest}`,
            chunkId: 'worldChangeSummary',
            summaryTurn,
            sourceDigest,
        },
    };
}

function peekWorldChangeSummaryContext(): string {
    if (!isWorldStateEnabled()) { return ''; }
    const worldState = loadWorldState();
    return buildWorldChangeSummaryCandidateFromWorldState(worldState)?.text ?? '';
}

function readGameStateRecordForPrompt(): Record<string, unknown> | undefined {
    // UI synchronization is debounced. A committed travel/trade can therefore be
    // newer than its display cache when the next GM request is assembled.
    // Read canonical state here; never substitute stale UI data on read failure.
    const statePath = getGameStatePath();
    if (!statePath || !fs.existsSync(statePath)) {
        return undefined;
    }
    try {
        const raw = JSON.parse(fs.readFileSync(statePath, 'utf8'));
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            return raw as Record<string, unknown>;
        }
    } catch {
        return undefined;
    }
    return undefined;
}

/**
 * Pure peek: never writes injected markers. Inspector/Preview and production candidates share this.
 */
function buildCombatConsequenceCandidate():
    | { text: string; ackToken: CombatConsequenceAckToken }
    | undefined {
    const ws = getWorkspacePath();
    if (!ws) {
        return undefined;
    }
    const state = readGameStateRecordForPrompt();
    if (!state) {
        return undefined;
    }
    const fact = selectOldestUninjectedCombatConsequenceFact(
        state,
        (combatSessionId) => {
            const applied = readAppliedCombatOutcomeMarker(ws, combatSessionId);
            if (!applied) return undefined;
            return {
                combatSessionId: applied.combatSessionId,
                receiptHash: applied.receiptHash,
            };
        },
        (receiptHash) => Boolean(readCombatConsequenceInjectedMarker(ws, receiptHash)),
    );
    if (!fact) {
        return undefined;
    }
    const text = formatCombatConsequencePromptBlock(fact);
    if (!text.trim()) {
        return undefined;
    }
    const sourceDigest = hashPromptReceiptText(text);
    return {
        text,
        ackToken: {
            tokenId: combatConsequenceTokenId(fact.receiptHash),
            chunkId: 'combatConsequence',
            combatSessionId: fact.combatSessionId,
            receiptHash: fact.receiptHash,
            sourceDigest,
        },
    };
}

function applyCombatConsequenceAckToken(token: CombatConsequenceAckToken): PromptReceiptAckOutcome {
    const ws = getWorkspacePath();
    if (!ws) {
        return 'failed';
    }
    return ackCombatConsequenceInjectedMarker(ws, {
        combatSessionId: token.combatSessionId,
        receiptHash: token.receiptHash,
        sourceDigest: token.sourceDigest,
    });
}

/**
 * Inject once per simulation worldTurn — marks consumed after building so later GM turns
 * do not repeat the same "[Since Last Visit]" block until the next sim tick.
 */
function consumeWorldChangeSummaryContext(): string {
    if (!isWorldStateEnabled()) { return ''; }
    const worldState = loadWorldState();
    const candidate = buildWorldChangeSummaryCandidateFromWorldState(worldState);
    if (!candidate) { return ''; }
    markWorldChangeSummaryInjected(candidate.ackToken.summaryTurn, candidate.ackToken.sourceDigest);
    return candidate.text;
}

let chronicleSessionPending = true;
let chronicleSessionPendingGeneration = 1;
const promptAckCompensationQueue = new Map<string, PromptReceiptAckFailure>();

/** Reset on extension activate so the first GM turn after resume can inject recap. */
export function resetChronicleSessionPending(): void {
    chronicleSessionPending = true;
    chronicleSessionPendingGeneration += 1;
}

function peekChronicleSessionPending(): boolean {
    return chronicleSessionPending;
}

function peekChronicleSessionPendingGeneration(): number {
    return chronicleSessionPendingGeneration;
}

function clearChronicleSessionPending(): void {
    chronicleSessionPending = false;
}

/**
 * Generation identity is checked first: a mismatch means a newer reset has already occurred, so
 * this token is stale and must be `failed` regardless of the current pending flag — otherwise an
 * old-generation token could be misread as an `alreadySatisfied` no-op merely because a *newer*
 * generation happened to already be cleared. Only once the generation matches exactly can
 * `pending === false` be read as this token's own truthful no-op (`alreadySatisfied`).
 */
function clearChronicleSessionPendingForGeneration(pendingGeneration: number): PromptReceiptAckOutcome {
    if (chronicleSessionPendingGeneration !== pendingGeneration) {
        return 'failed';
    }
    if (!chronicleSessionPending) {
        return 'alreadySatisfied';
    }
    chronicleSessionPending = false;
    return 'applied';
}

function buildChronicleRecapContextWithWorldState(
    consume: boolean,
    policy: PromptBudgetPolicy,
    worldState: WorldState | undefined
): string {
    const recapInPrompt = vscode.workspace.getConfiguration('textAdventure.chronicle')
        .get<boolean>('recapInPrompt', false);
    if (!recapInPrompt) { return ''; }

    const ws = getWorkspacePath();
    if (!ws) { return ''; }

    const journalTurns = readJournalTurnsFromPath(path.join(ws, 'state_journal.ndjson'));
    const sourceTurn = resolveChronicleSourceTurn(journalTurns.length);
    if (sourceTurn <= 0) { return ''; }

    const sessionPending = peekChronicleSessionPending();
    const maxRecapLines = vscode.workspace.getConfiguration('textAdventure.chronicle')
        .get<number>('maxRecapLines', DEFAULT_CHRONICLE_RECAP_LINES);
    const chapters = buildChronicle({
        journalTurns,
        recentChanges: worldState?.recentChanges,
        questHooks: worldState?.questHooks
    });
    const recap = buildChronicleRecap(chapters, maxRecapLines, policy.chronicleChars);
    const line = buildChronicleRecapLine(recap);
    if (!line) { return ''; }
    const lineDigest = hashPromptReceiptText(line);
    const lastInjected = worldState?.lastInjectedChronicleTurn;
    const lastInjectedDigest = worldState?.lastInjectedChronicleDigest;
    const visible = sessionPending
        || shouldInjectChronicle(sourceTurn, lastInjected, false)
        || (lastInjected === sourceTurn && lastInjectedDigest !== lineDigest);
    if (!visible) {
        return '';
    }

    if (consume) {
        markChronicleInjected(sourceTurn, lineDigest);
        clearChronicleSessionPendingForGeneration(peekChronicleSessionPendingGeneration());
    }
    return line;
}

function buildChronicleRecapContext(consume: boolean, policy: PromptBudgetPolicy): string {
    return buildChronicleRecapContextWithWorldState(consume, policy, loadWorldState());
}

function buildChronicleRecapCandidate(
    policy: PromptBudgetPolicy
): { text: string; ackToken: ChronicleAckToken } | undefined {
    const worldState = loadWorldState();
    const text = buildChronicleRecapContextWithWorldState(false, policy, worldState);
    if (!text) {
        return undefined;
    }
    const ws = getWorkspacePath();
    if (!ws) {
        return undefined;
    }
    const journalTurns = readJournalTurnsFromPath(path.join(ws, 'state_journal.ndjson'));
    const sourceTurn = resolveChronicleSourceTurn(journalTurns.length);
    if (sourceTurn <= 0) {
        return undefined;
    }
    const sourceDigest = hashPromptReceiptText(text);
    return {
        text,
        ackToken: {
            tokenId: `chronicle:${sourceTurn}:${sourceDigest}:${peekChronicleSessionPendingGeneration()}`,
            chunkId: 'chronicle',
            sourceTurn,
            sourceDigest,
            pendingGeneration: peekChronicleSessionPendingGeneration(),
        },
    };
}

function peekChronicleRecapContext(policy: PromptBudgetPolicy): string {
    return buildChronicleRecapContext(false, policy);
}

function consumeChronicleRecapContext(policy: PromptBudgetPolicy): string {
    return buildChronicleRecapContext(true, policy);
}

/**
 * Inspector builds sections and accounting from one local pass so preview text and
 * Context Inspector decisions cannot diverge or re-trigger mutating read paths.
 */
function buildInspectorPromptAssembly(
    playerAction: string,
    policy: PromptBudgetPolicy,
    options?: GmPromptOptions
): InspectorPromptAssembly {
    const ws = getWorkspacePath();
    const hint = buildHintText(playerAction, policy);
    const memoryBackend = getMemoryBackendSetting();

    const loreMatches = matchLorebookEntries(hint, policy.loreMatches);
    const matchedLore: PromptLoreMatch[] = loreMatches.map((e) => ({
        id: String(e.id || e.comment || 'entry'),
        label: String(e.comment || e.id || 'entry'),
        preview: previewText(String(e.content || '')),
        keys: Array.isArray(e.keys) ? e.keys.map(String) : []
    }));

    const activation = resolvePromptChunkActivationContext();
    const worldStateSnapshot = isWorldStateEnabled()
        ? readWorldStateSnapshotReadOnly()
        : { state: undefined, warnings: [] as const };
    const inspectorWorldState = worldStateSnapshot.state;
    const assembly: InspectorPromptAssembly = {
        sections: [],
        specs: [],
        inactiveIds: [],
        emptyIds: [],
        orderedIds: [],
        matchedLore,
        memoryMatches: [],
        memoryBackend,
        hintPreview: previewText(hint, 240),
        worldStateParseWarnings: worldStateSnapshot.warnings.length > 0
            ? worldStateSnapshot.warnings.map(formatWorldStateParseWarning)
            : undefined,
    };

    const considerInspectorChunk = (
        id: string,
        label: string,
        build: () => string | undefined
    ): void => {
        assembly.orderedIds.push(id);
        if (!shouldIncludePromptChunk(id, activation)) {
            assembly.inactiveIds.push(id);
            return;
        }
        const section = buildSection(id, label, String(build() ?? ''));
        if (!section) {
            assembly.emptyIds.push(id);
            return;
        }
        assembly.sections.push(section);
        assembly.specs.push({
            id,
            text: section.text,
            priority: resolvePromptChunkPriority(id),
        });
    };

    const lwBonds = shouldIncludePromptChunk('livingWorldNpcBonds', activation)
        || shouldIncludePromptChunk('livingWorldPlayerBonds', activation)
        || shouldIncludePromptChunk('livingWorldFactionRelations', activation)
        ? buildLivingWorldBondPromptContextsFromWorldState(inspectorWorldState)
        : { npcBonds: '', playerBonds: '', factionRelations: '' };

    considerInspectorChunk('gameRules', 'Game Rules', buildGameRulesPromptContext);
    considerInspectorChunk('narrativeGuidance', 'Narrative Guidance', () => buildNarrativeGuidanceForPrompt(playerAction));
    considerInspectorChunk('narrativeTime', 'Narrative Time', () => buildNarrativeTimePromptContext(playerAction));
    considerInspectorChunk('campaignKit', 'Campaign Kit', buildCampaignKitPromptContext);
    considerInspectorChunk('discoveryLedger', 'Discoveries', buildDiscoveryLedgerPromptContext);
    considerInspectorChunk('campaignJobBoard', 'Campaign Job Board', () =>
        buildCampaignJobBoardPromptContextFromWorldState(inspectorWorldState)
    );
    considerInspectorChunk('campaignResources', 'Campaign Resources', buildCampaignResourcesPromptContext);
    considerInspectorChunk('settlement', 'Settlement', () => buildSettlementPromptContext(policy));
    considerInspectorChunk('vehicles', 'Vehicles', () => buildVehiclePromptContext(policy));
    considerInspectorChunk('mobileBase', 'Mobile Base', buildMobileBasePromptContext);
    considerInspectorChunk('domain', 'Domain', () => buildDomainPromptContextForGm(hint));
    considerInspectorChunk('guild', 'Guild', () => buildGuildPromptContextForGm(hint));
    considerInspectorChunk('director', 'Scenario Director', buildScenarioDirectorPromptContext);
    considerInspectorChunk('chronicle', 'Chronicle Recap', () =>
        buildChronicleRecapContextWithWorldState(false, policy, inspectorWorldState)
    );
    // Peek-only: Inspector must never ACK combat consequence inject markers.
    considerInspectorChunk('combatConsequence', 'Combat Consequence', () =>
        buildCombatConsequenceCandidate()?.text ?? ''
    );
    considerInspectorChunk('summary', 'Story Synopsis', () => {
        const summary = loadStorySummary();
        return summary ? `[Story Synopsis]\n${clampTextForPrompt(summary, policy.summaryChars)}` : '';
    });

    if (ws) {
        considerInspectorChunk('saga', 'Saga Archive', () =>
            clampTextForPrompt(buildSagaPromptContext(ws, policy.sagaChapters), policy.sagaChars)
        );
    }

    considerInspectorChunk('party', 'Party', () => buildPartyPromptContextReadOnly(policy));
    considerInspectorChunk('partyDirector', 'Party Director', buildPartyDirectorPromptContextReadOnly);
    considerInspectorChunk('initiative', 'People Acting First', () => buildInitiativePromptContext(playerAction));

    const recentTalk = buildRecentTalkForPrompt(playerAction, hint, policy, assembly.specs, options);
    if (ws) {
        assembly.memoryMatches = resolveMemoryMatches(ws, playerAction, hint, policy, recentTalk.entryIds).map((m) => ({
            id: m.id,
            label: m.label,
            source: m.source,
            preview: previewText(m.text)
        }));
        considerInspectorChunk('memory', 'Memory Bank', () => buildMemoryContextForPrompt(ws, playerAction, hint, policy, recentTalk.entryIds));
    }

    considerInspectorChunk('travelEncounters', 'Travel Encounters', () =>
        buildTravelEncounterPromptContext(playerAction)
    );
    considerInspectorChunk('livingWorldTravel', 'Living World Travel', () =>
        buildLivingWorldTravelPromptContext(playerAction)
    );
    considerInspectorChunk('worldForge', 'World', () => buildWorldForgePromptContext(policy));
    considerInspectorChunk('worldState', 'World State', () =>
        buildWorldStatePromptContextFromWorldState(policy, inspectorWorldState)
    );
    considerInspectorChunk('livingWorldNpcBonds', 'LW NPC Bonds', () => lwBonds.npcBonds);
    considerInspectorChunk('livingWorldPlayerBonds', 'LW Your Bonds', () => lwBonds.playerBonds);
    considerInspectorChunk('livingWorldFactionRelations', 'LW Faction Relations', () => lwBonds.factionRelations);
    considerInspectorChunk('worldChangeSummary', 'World Changes', () =>
        buildWorldChangeSummaryCandidateFromWorldState(inspectorWorldState)?.text ?? ''
    );
    considerInspectorChunk('lorebook', 'Lorebook', () => buildLorebookPromptContext(hint, policy));
    considerInspectorChunk('npcRegistry', 'NPC Awareness', () => buildNpcRegistryPromptContext(policy));
    considerInspectorChunk('vision', 'Vision', () => buildVisionContext(policy));
    considerInspectorChunk('recentTalk', 'Recent Conversation', () => recentTalk.text);

    return assembly;
}

/** What the recent conversation already says in full is not sent a second time. */
function withoutRecentTalk(chunks: MemoryChunk[], recent: ReadonlySet<string>): MemoryChunk[] {
    const shown = (id: string): boolean => recent.has(id.replace(/^history:/, ''));
    return chunks.filter((chunk) => chunk.source !== 'history' || !shown(chunk.id) || Boolean(chunk.pairedReplyId && !shown(chunk.pairedReplyId)))
        .map((chunk) => chunk.followingEntryId && shown(chunk.followingEntryId)
            ? { ...chunk, followingExchange: undefined, followingEntryId: undefined } : chunk);
}

function resolveMemoryMatches(
    ws: string, playerAction: string, hint: string, policy: PromptBudgetPolicy, recent: ReadonlySet<string>
): MemoryChunk[] {
    const backend = getMemoryBackendSetting();
    // Ask for more than is sent, so a withheld secret does not cost another memory its place.
    const limit = policy.memoryMatches * 3 + recent.size;
    const resolve = (query: string): MemoryChunk[] => {
        const local = matchMemories(ws, query, limit);
        const found = backend === 'tfidf' ? local
            : mergeMemoryMatches(loadMemoryChunks(ws), local, resolveMemoriesViaPython(ws, query, backend, limit), limit);
        return withoutAbsentSecrets(withoutRecentTalk(found, recent), playerAction, hint).slice(0, policy.memoryMatches);
    };
    // Using entire recent replies as the query makes them retrieve themselves,
    // crowding out the older promise the player is asking about now.
    const actionMatches = playerAction.trim() ? resolve(playerAction) : [];
    return actionMatches.length > 0 ? actionMatches : resolve(hint);
}

export function buildGmPromptBreakdown(playerAction: string, options?: GmPromptOptions): PromptContextBreakdown {
    const policy = getPromptBudgetPolicy();
    const assembly = buildInspectorPromptAssembly(playerAction, policy, options);
    const targetChars = policy.targetTokens * 4;
    const contextInspector = buildContextInspectorReport(assembly.specs, targetChars, {
        inactiveIds: assembly.inactiveIds,
        emptyIds: assembly.emptyIds,
        orderedIds: assembly.orderedIds,
    });
    const shadowReport = buildCategoryBudgetShadowReport(
        assembly.specs,
        buildSelectedPromptSpecs(assembly.specs, targetChars),
        policy.targetTokens
    );

    return finalizeBreakdown(
        assembly.sections,
        assembly.memoryBackend,
        assembly.matchedLore,
        assembly.memoryMatches,
        assembly.hintPreview,
        {
            mode: policy.mode,
            requestedMode: policy.requestedMode,
            targetTokens: policy.targetTokens
        },
        buildPromptBudgetLimitSpecs(policy),
        contextInspector,
        assembly.worldStateParseWarnings,
        shadowReport
    );
}

function pushPromptChunk(
    specs: PromptContextChunkSpec[],
    id: string,
    text: string | undefined
): void {
    const trimmed = (text || '').trim();
    if (!trimmed) {
        return;
    }
    specs.push({
        id,
        text: trimmed,
        priority: resolvePromptChunkPriority(id),
    });
}

function resolvePromptChunkActivationContext(): PromptChunkActivationContext {
    const rules = loadGameRules();
    const chronicleRecapInPrompt = vscode.workspace.getConfiguration('textAdventure.chronicle')
        .get<boolean>('recapInPrompt', false);
    const kitPath = getCampaignKitPath();
    return {
        enableCampaignKit: rules.enableCampaignKit === true,
        hasCampaignKitFile: Boolean(kitPath && fs.existsSync(kitPath)),
        enableDomainMode: rules.enableDomainMode === true,
        enableGuildMode: rules.enableGuildMode === true,
        enableEmergentSimulation: rules.enableEmergentSimulation === true,
        enableWorldObservatory: rules.enableWorldObservatory === true,
        chronicleRecapInPrompt,
        enableCommerce: rules.enableCommerce === true,
        enableNpcRegistry: rules.enableNpcRegistry === true,
        enableNpcRelationships: rules.enableNpcRelationships === true,
        livingWorldEnabled: livingWorldEnabled(rules),
        worldStateEnabled: isWorldStateEnabled(),
        worldForgeEnabled: isWorldForgeEnabled(),
        enableTravelEncounters: rules.enableTravelEncounters === true,
        enableSettlementMode: rules.enableSettlementMode === true,
        enableVehicleSystem: rules.enableVehicleSystem === true,
        enableMobileBaseSystem: rules.enableMobileBaseSystem === true,
    };
}

function maybeBuildSection(
    id: string,
    label: string,
    activation: PromptChunkActivationContext,
    build: () => string
): ReturnType<typeof buildSection> | undefined {
    if (!shouldIncludePromptChunk(id, activation)) {
        return undefined;
    }
    return buildSection(id, label, build());
}

function considerPromptChunk(
    meta: GmPromptChunkBuildMeta,
    id: string,
    activation: PromptChunkActivationContext,
    build: () => string | { text: string; ackToken?: PromptConsumableAckToken } | undefined
): void {
    meta.orderedIds.push(id);
    if (!shouldIncludePromptChunk(id, activation)) {
        meta.inactiveIds.push(id);
        return;
    }
    const built = build();
    const trimmed = typeof built === 'string'
        ? built.trim()
        : String(built?.text ?? '').trim();
    if (!trimmed) {
        meta.emptyIds.push(id);
        return;
    }
    meta.specs.push({
        id,
        text: trimmed,
        priority: resolvePromptChunkPriority(id),
        ...(typeof built === 'object' && built?.ackToken ? { ackToken: built.ackToken } : {}),
    });
}

/**
 * Explicit, required strategy for the two consumables whose builders can either
 * peek (side-effect free) or consume (advance durable ACK markers / clear session
 * pending). This is a named authority contract, not a boolean/default switch —
 * every caller of `buildGmPromptChunkSpecsWithMeta` must supply one explicitly.
 */
interface GmPromptConsumableBuilders {
    chronicle: (policy: PromptBudgetPolicy) => string | { text: string; ackToken?: PromptConsumableAckToken } | undefined;
    worldChangeSummary: () => string | { text: string; ackToken?: PromptConsumableAckToken } | undefined;
    /** Always peek-only + optional token; never pre-consumes inject markers (ACK after Accepted only). */
    combatConsequence: () => string | { text: string; ackToken?: PromptConsumableAckToken } | undefined;
}

/**
 * PURE authority: chronicle/worldChangeSummary use peek-only builders and are
 * structurally unable to reach markWorldChangeSummaryInjected, markChronicleInjected,
 * clearChronicleSessionPending, or the consume* functions. Used by Inspector/Preview only.
 */
const PURE_CANDIDATE_CONSUMABLE_BUILDERS: GmPromptConsumableBuilders = {
    chronicle: (policy) => buildChronicleRecapCandidate(policy),
    worldChangeSummary: () => buildWorldChangeSummaryCandidateFromWorldState(loadWorldState()),
    combatConsequence: () => buildCombatConsequenceCandidate(),
};

/**
 * LEGACY authority: preserves current production behavior during PROMPT-001A staging.
 * Only this builder set may advance durable ACK markers / clear session pending.
 * Used by production prompt assembly only. PROMPT-001C owns switching production
 * off this legacy authority.
 * combatConsequence is never legacy-consumed: inject ACK stays Accepted-only.
 */
const LEGACY_PRODUCTION_CONSUMABLE_BUILDERS: GmPromptConsumableBuilders = {
    chronicle: (policy) => consumeChronicleRecapContext(policy),
    worldChangeSummary: () => consumeWorldChangeSummaryContext(),
    combatConsequence: () => buildCombatConsequenceCandidate(),
};

function buildGmPromptChunkSpecsWithMeta(
    playerAction: string,
    policy: PromptBudgetPolicy,
    consumableBuilders: GmPromptConsumableBuilders,
    options?: GmPromptOptions
): GmPromptChunkBuildMeta {
    const hint = buildHintText(playerAction, policy);
    const ws = getWorkspacePath();
    const activation = resolvePromptChunkActivationContext();
    const meta: GmPromptChunkBuildMeta = {
        specs: [],
        inactiveIds: [],
        emptyIds: [],
        orderedIds: [],
        recentTalkIds: [],
        currentInputIds: [],
    };

    considerPromptChunk(meta, 'gameRules', activation, buildGameRulesPromptContext);
    considerPromptChunk(meta, 'narrativeGuidance', activation, () => buildNarrativeGuidanceForPrompt(playerAction));
    considerPromptChunk(meta, 'narrativeTime', activation, () => buildNarrativeTimePromptContext(playerAction));
    considerPromptChunk(meta, 'campaignKit', activation, buildCampaignKitPromptContext);
    considerPromptChunk(meta, 'discoveryLedger', activation, buildDiscoveryLedgerPromptContext);
    considerPromptChunk(meta, 'campaignJobBoard', activation, buildCampaignJobBoardPromptContextForGm);
    considerPromptChunk(meta, 'campaignResources', activation, buildCampaignResourcesPromptContext);
    considerPromptChunk(meta, 'settlement', activation, () => buildSettlementPromptContext(policy));
    considerPromptChunk(meta, 'vehicles', activation, () => buildVehiclePromptContext(policy));
    considerPromptChunk(meta, 'mobileBase', activation, buildMobileBasePromptContext);
    considerPromptChunk(meta, 'domain', activation, () =>
        clampSimulationPromptModule(buildDomainPromptContextForGm(playerAction))
    );
    considerPromptChunk(meta, 'guild', activation, () =>
        clampSimulationPromptModule(buildGuildPromptContextForGm(playerAction))
    );
    considerPromptChunk(meta, 'director', activation, buildScenarioDirectorPromptContext);
    considerPromptChunk(meta, 'chronicle', activation, () => consumableBuilders.chronicle(policy));
    considerPromptChunk(meta, 'combatConsequence', activation, () => consumableBuilders.combatConsequence());

    if (loadStorySummary()) {
        considerPromptChunk(meta, 'summary', activation, () => {
            const summary = loadStorySummary();
            return summary ? `[Story Synopsis]\n${clampTextForPrompt(summary, policy.summaryChars)}` : '';
        });
    }

    if (ws) {
        considerPromptChunk(meta, 'saga', activation, () =>
            clampTextForPrompt(buildSagaPromptContext(ws, policy.sagaChapters), policy.sagaChars)
        );
    }

    considerPromptChunk(meta, 'party', activation, () => buildPartyPromptContext(policy));
    considerPromptChunk(meta, 'partyDirector', activation, buildPartyDirectorPromptContext);
    considerPromptChunk(meta, 'initiative', activation, () => buildInitiativePromptContext(playerAction));

    const recentTalk = buildRecentTalkForPrompt(playerAction, hint, policy, meta.specs, options);
    if (ws) {
        considerPromptChunk(meta, 'memory', activation, () => buildMemoryContextForPrompt(ws, playerAction, hint, policy, recentTalk.entryIds));
    }

    considerPromptChunk(meta, 'travelEncounters', activation, () =>
        buildTravelEncounterPromptContext(playerAction)
    );
    considerPromptChunk(meta, 'livingWorldTravel', activation, () =>
        buildLivingWorldTravelPromptContext(playerAction)
    );
    considerPromptChunk(meta, 'worldForge', activation, () => buildWorldForgePromptContext(policy));
    considerPromptChunk(meta, 'worldState', activation, () => buildWorldStatePromptContext(policy));

    const lwBonds = shouldIncludePromptChunk('livingWorldNpcBonds', activation)
        || shouldIncludePromptChunk('livingWorldPlayerBonds', activation)
        || shouldIncludePromptChunk('livingWorldFactionRelations', activation)
        ? buildLivingWorldBondPromptContexts()
        : { npcBonds: '', playerBonds: '', factionRelations: '' };
    considerPromptChunk(meta, 'livingWorldNpcBonds', activation, () => lwBonds.npcBonds);
    considerPromptChunk(meta, 'livingWorldPlayerBonds', activation, () => lwBonds.playerBonds);
    considerPromptChunk(meta, 'livingWorldFactionRelations', activation, () => lwBonds.factionRelations);
    considerPromptChunk(meta, 'worldChangeSummary', activation, () => consumableBuilders.worldChangeSummary());
    considerPromptChunk(meta, 'lorebook', activation, () => buildLorebookPromptContext(hint, policy));
    considerPromptChunk(meta, 'npcRegistry', activation, () => buildNpcRegistryPromptContext(policy));
    considerPromptChunk(meta, 'vision', activation, () => buildVisionContext(policy));
    // Last, next to the player action it leads up to.
    considerPromptChunk(meta, 'recentTalk', activation, () => recentTalk.text);
    meta.recentTalkIds = [...recentTalk.sentIds];
    meta.currentInputIds = recentTalk.currentIds;

    return meta;
}

/**
 * Explicit PURE authority entry point. Structurally cannot reach consumeChronicleRecapContext,
 * consumeWorldChangeSummaryContext, markWorldChangeSummaryInjected, markChronicleInjected, or
 * clearChronicleSessionPending — it only closes over PURE_CANDIDATE_CONSUMABLE_BUILDERS, whose
 * chronicle/worldChangeSummary fields are peek-only. Inspector uses its own local assembly;
 * production receipt prep uses this pure path for candidate selection.
 */
function buildPureCandidateSpecsWithMeta(
    playerAction: string,
    policy: PromptBudgetPolicy,
    options?: GmPromptOptions
): GmPromptChunkBuildMeta {
    return buildGmPromptChunkSpecsWithMeta(playerAction, policy, PURE_CANDIDATE_CONSUMABLE_BUILDERS, options);
}

/**
 * Explicit LEGACY authority entry point retained only for regression proof / staging compatibility.
 * Production prompt assembly must no longer route through this path after PROMPT-001C.
 */
function buildLegacyProductionSpecsWithMeta(
    playerAction: string,
    policy: PromptBudgetPolicy
): GmPromptChunkBuildMeta {
    return buildGmPromptChunkSpecsWithMeta(playerAction, policy, LEGACY_PRODUCTION_CONSUMABLE_BUILDERS);
}

function buildLegacyProductionSpecs(playerAction: string, policy: PromptBudgetPolicy): PromptContextChunkSpec[] {
    return buildLegacyProductionSpecsWithMeta(playerAction, policy).specs;
}

/**
 * Bridge V1-C only: all-or-nothing under budget.
 * Truncation would otherwise durable-ACK an incomplete fact block.
 * Chronicle / worldChangeSummary keep established semantics (token may still ACK on truncated text).
 */
const ATOMIC_ACK_CHUNK_IDS = new Set<string>(['combatConsequence']);

function buildSelectedPromptSpecs(
    specs: PromptContextCandidateSpec[],
    targetChars: number
): PromptContextCandidateSpec[] {
    const records = applyPromptChunkBudgetRecords(specs, targetChars);
    const finalById = new Map(records.map((record) => [record.id, record.finalText]));
    return specs
        .map((spec) => {
            const finalText = finalById.get(spec.id) ?? '';
            if (!finalText) {
                return undefined;
            }
            const originalText = String(spec.text ?? '').trim();
            const truncated = finalText !== originalText;
            // combatConsequence only: drop entire chunk if budget changed its text.
            if (ATOMIC_ACK_CHUNK_IDS.has(spec.id) && truncated) {
                return undefined;
            }
            // Preserve ACK tokens for non-atomic consumables (chronicle / worldChangeSummary).
            return {
                ...spec,
                text: finalText,
            };
        })
        .filter((spec): spec is PromptContextCandidateSpec => Boolean(spec));
}

/** Test seam for budget atomicity of consumable ACK chunks. */
export function buildSelectedPromptSpecsForTests(
    specs: PromptContextCandidateSpec[],
    targetChars: number
): PromptContextCandidateSpec[] {
    return buildSelectedPromptSpecs(specs, targetChars);
}

function mapChunkIdToShadowCategory(chunkId: string): ContextCategory {
    return CATEGORY_BUDGET_SHADOW_CATEGORY_BY_CHUNK_ID[chunkId] ?? 'flexible_pool';
}

function buildShadowCategoryInputs(
    candidateSpecs: readonly PromptContextChunkSpec[]
): ContextCategoryInput[] {
    const inputs = new Map<ContextCategory, ContextCategoryInput>();
    for (const categoryId of CATEGORY_BUDGET_SHADOW_ORDER) {
        const budget = CATEGORY_BUDGET_SHADOW_BUDGETS[categoryId];
        inputs.set(categoryId, {
            categoryId,
            budget: {
                min: budget.min,
                target: budget.target,
                max: budget.max,
                borrowUnused: budget.borrowUnused,
            },
            candidates: [],
        });
    }

    for (const spec of candidateSpecs) {
        const categoryId = mapChunkIdToShadowCategory(spec.id);
        const input = inputs.get(categoryId);
        if (!input) {
            continue;
        }
        input.candidates.push({
            id: spec.id,
            relevanceScore: spec.priority,
            lodVariants: [{
                lod: 1,
                text: spec.text,
                tokenCost: estimateTokens(spec.text),
            }],
        });
    }

    return [...inputs.values()];
}

function createFrozenShadowReportFailure(
    targetTokens: number,
    candidateSpecs: readonly PromptContextChunkSpec[],
    productionSelectedSpecs: readonly PromptContextChunkSpec[],
    error: unknown
): CategoryBudgetShadowReport {
    const failureMessage = error instanceof Error ? error.message : String(error);
    return Object.freeze({
        version: 1 as const,
        status: 'failed' as const,
        targetTokens,
        totalCandidateCount: candidateSpecs.length,
        productionSelectedCount: productionSelectedSpecs.length,
        productionTokenEstimate: productionSelectedSpecs.reduce((sum, spec) => sum + estimateTokens(spec.text), 0),
        failureMessage,
    });
}

function createFrozenShadowReportSuccess(input: {
    targetTokens: number;
    candidateSpecs: readonly PromptContextChunkSpec[];
    productionSelectedSpecs: readonly PromptContextChunkSpec[];
    shadowSelectedIds: string[];
    shadowTokenEstimate: number;
}): CategoryBudgetShadowReport {
    const perCategoryCandidateCounts: Record<string, number> = {};
    const perCategoryProductionSelectedCounts: Record<string, number> = {};
    const perCategoryShadowSelectedCounts: Record<string, number> = {};

    for (const categoryId of CATEGORY_BUDGET_SHADOW_ORDER) {
        perCategoryCandidateCounts[categoryId] = 0;
        perCategoryProductionSelectedCounts[categoryId] = 0;
        perCategoryShadowSelectedCounts[categoryId] = 0;
    }

    for (const spec of input.candidateSpecs) {
        const categoryId = mapChunkIdToShadowCategory(spec.id);
        perCategoryCandidateCounts[categoryId] += 1;
    }

    const productionSelectedIds = input.productionSelectedSpecs.map((spec) => spec.id);
    for (const spec of input.productionSelectedSpecs) {
        const categoryId = mapChunkIdToShadowCategory(spec.id);
        perCategoryProductionSelectedCounts[categoryId] += 1;
    }

    for (const id of input.shadowSelectedIds) {
        const categoryId = mapChunkIdToShadowCategory(id);
        perCategoryShadowSelectedCounts[categoryId] += 1;
    }

    const perCategoryShadowEvictedCounts: Record<string, number> = {};
    for (const categoryId of CATEGORY_BUDGET_SHADOW_ORDER) {
        perCategoryShadowEvictedCounts[categoryId] = Math.max(
            0,
            perCategoryCandidateCounts[categoryId] - perCategoryShadowSelectedCounts[categoryId]
        );
    }

    const shadowSelectedSet = new Set(input.shadowSelectedIds);
    const productionSelectedSet = new Set(productionSelectedIds);
    const overlapIds = productionSelectedIds.filter((id) => shadowSelectedSet.has(id));
    const productionOnlyIds = productionSelectedIds.filter((id) => !shadowSelectedSet.has(id));
    const shadowOnlyIds = input.shadowSelectedIds.filter((id) => !productionSelectedSet.has(id));

    return Object.freeze({
        version: 1 as const,
        status: 'ok' as const,
        targetTokens: input.targetTokens,
        totalCandidateCount: input.candidateSpecs.length,
        productionSelectedCount: input.productionSelectedSpecs.length,
        shadowSelectedCount: input.shadowSelectedIds.length,
        productionTokenEstimate: input.productionSelectedSpecs.reduce((sum, spec) => sum + estimateTokens(spec.text), 0),
        shadowTokenEstimate: input.shadowTokenEstimate,
        overlapIds: Object.freeze([...overlapIds]),
        productionOnlyIds: Object.freeze([...productionOnlyIds]),
        shadowOnlyIds: Object.freeze([...shadowOnlyIds]),
        perCategoryCandidateCounts: Object.freeze({ ...perCategoryCandidateCounts }),
        perCategoryProductionSelectedCounts: Object.freeze({ ...perCategoryProductionSelectedCounts }),
        perCategoryShadowSelectedCounts: Object.freeze({ ...perCategoryShadowSelectedCounts }),
        perCategoryShadowEvictedCounts: Object.freeze({ ...perCategoryShadowEvictedCounts }),
    });
}

function buildCategoryBudgetShadowReport(
    candidateSpecs: readonly PromptContextChunkSpec[],
    productionSelectedSpecs: readonly PromptContextChunkSpec[],
    targetTokens: number,
    allocator: (categories: ContextCategoryInput[], totalTokens: number) => AllocationResult[] = allocateContextBudgets
): CategoryBudgetShadowReport {
    try {
        const results = allocator(buildShadowCategoryInputs(candidateSpecs), targetTokens);
        if (!Array.isArray(results)) {
            throw new Error('shadow allocator returned invalid top-level result');
        }
        if (candidateSpecs.length > 0 && results.length === 0) {
            throw new Error('shadow allocator returned empty top-level result for non-empty input');
        }
        const shadowSelectedIdSet = new Set<string>();
        let shadowTokenEstimate = 0;

        for (const result of results) {
            if (!result
                || typeof result !== 'object'
                || typeof result.categoryId !== 'string'
                || !Number.isFinite(result.allocatedTokens)
                || result.allocatedTokens < 0
                || !Array.isArray(result.items)) {
                throw new Error('shadow allocator returned invalid category result');
            }
            for (const item of result.items) {
                if (!item
                    || typeof item !== 'object'
                    || typeof item.id !== 'string'
                    || !Number.isFinite(item.lod)
                    || typeof item.text !== 'string'
                    || !Number.isFinite(item.tokenCost)
                    || item.tokenCost < 0) {
                    throw new Error(`shadow allocator returned invalid allocated item for category ${result.categoryId}`);
                }
                shadowSelectedIdSet.add(item.id);
                shadowTokenEstimate += item.tokenCost;
            }
        }

        const shadowSelectedIds = candidateSpecs
            .filter((spec) => shadowSelectedIdSet.has(spec.id))
            .map((spec) => spec.id);

        return createFrozenShadowReportSuccess({
            targetTokens,
            candidateSpecs,
            productionSelectedSpecs,
            shadowSelectedIds,
            shadowTokenEstimate,
        });
    } catch (error) {
        return createFrozenShadowReportFailure(targetTokens, candidateSpecs, productionSelectedSpecs, error);
    }
}

export function buildCategoryBudgetShadowReportForTests(
    candidateSpecs: readonly PromptContextChunkSpec[],
    productionSelectedSpecs: readonly PromptContextChunkSpec[],
    targetTokens: number,
    allocator?: (categories: ContextCategoryInput[], totalTokens: number) => AllocationResult[]
): CategoryBudgetShadowReport {
    return buildCategoryBudgetShadowReport(candidateSpecs, productionSelectedSpecs, targetTokens, allocator);
}

/**
 * Receipt authority is created here, after budget selection and before provider transport
 * wrapping. The receipt binds the exact selected assembly, not a mutable later rebuild.
 */
function buildProductionPromptAssemblyInternal(
    playerAction: string,
    provider: PromptReceiptProvider,
    options: {
        includeShadowReport: boolean;
        shadowAllocator?: (categories: ContextCategoryInput[], totalTokens: number) => AllocationResult[];
        prompt?: GmPromptOptions;
    }
): ProductionPromptAssembly {
    flushScheduledCommercePersist();
    const policy = getPromptBudgetPolicy();
    const candidateMeta = buildPureCandidateSpecsWithMeta(playerAction, policy, options.prompt);
    noteFightAsked();
    const targetChars = policy.targetTokens * 4;
    const selectedSpecs = buildSelectedPromptSpecs(candidateMeta.specs, targetChars);
    const shadowReport = options.includeShadowReport
        ? buildCategoryBudgetShadowReport(
            candidateMeta.specs,
            selectedSpecs,
            policy.targetTokens,
            options.shadowAllocator
        )
        : createFrozenShadowReportFailure(policy.targetTokens, candidateMeta.specs, selectedSpecs, 'shadow disabled');
    const promptText = selectedSpecs.length
        ? `\n\n${selectedSpecs.map((spec) => spec.text).join('\n\n')}`
        : '';
    const receipt = createPromptDeliveryReceipt({
        receiptId: createPromptReceiptId(),
        provider,
        selectedChunks: selectedSpecs.map((spec) => ({
            id: spec.id,
            text: spec.text,
            priority: spec.priority,
        })),
        selectedTokens: selectedSpecs
            .map((spec) => spec.ackToken)
            .filter((token): token is PromptConsumableAckToken => Boolean(token)),
        budgetMode: policy.mode,
        targetTokens: policy.targetTokens,
    });
    return {
        promptText,
        receipt,
        selectedSpecs,
        policy,
        shadowReport,
        toldEntryIds: [...candidateMeta.currentInputIds,
            ...(selectedSpecs.some((spec) => spec.id === 'recentTalk') ? candidateMeta.recentTalkIds : [])],
    };
}

/**
 * Shadow comparison is advisory only. It runs after production selection is fixed and before
 * provider transport, and its report is attached to this specific assembly result rather than
 * cached globally, so it cannot rewrite selected IDs, payload, receipt identity, or dispatch.
 */
export function buildProductionPromptAssembly(
    playerAction: string,
    provider: PromptReceiptProvider,
    prompt?: GmPromptOptions
): ProductionPromptAssembly {
    return buildProductionPromptAssemblyInternal(playerAction, provider, { includeShadowReport: true, prompt });
}

export function buildProductionPromptAssemblyWithoutShadowForTests(
    playerAction: string,
    provider: PromptReceiptProvider
): ProductionPromptAssembly {
    return buildProductionPromptAssemblyInternal(playerAction, provider, { includeShadowReport: false });
}

export function buildProductionPromptAssemblyWithShadowAllocatorForTests(
    playerAction: string,
    provider: PromptReceiptProvider,
    shadowAllocator: (categories: ContextCategoryInput[], totalTokens: number) => AllocationResult[]
): ProductionPromptAssembly {
    return buildProductionPromptAssemblyInternal(playerAction, provider, {
        includeShadowReport: true,
        shadowAllocator,
    });
}

function resolvePromptReceiptProvider(provider: string): PromptReceiptProvider {
    switch (provider) {
        case 'codex-app-server':
        case 'claude-code-subscription':
        case 'grok-acp':
        case 'deepseek-api':
        case 'antigravity-cli':
        case 'grok':
        case 'ollama':
        case 'koboldcpp':
        case 'openrouter':
        case 'command':
        case 'vscode-lm':
            return provider;
        default:
            return 'grok';
    }
}

export function buildGmPromptContext(playerAction: string): string {
    return buildProductionPromptAssembly(
        playerAction,
        resolvePromptReceiptProvider(getGmProvider())
    ).promptText;
}

function recordPromptAckFailure(failure: PromptReceiptAckFailure): void {
    promptAckCompensationQueue.set(`${failure.receiptId}:${failure.tokenId}`, failure);
}

function clearPromptAckFailure(receiptId: string, tokenId: string): void {
    promptAckCompensationQueue.delete(`${receiptId}:${tokenId}`);
}

/**
 * Combines two independent sub-outcomes into one token-level outcome. Precedence is
 * `failed` > `applied` > `alreadySatisfied`: a genuine sub-operation failure must dominate and
 * retain compensation truth even when the *other* sub-operation reports real progress
 * (`applied`) — `applied` must never mask a genuine `failed`. Only once no sub-outcome failed
 * does an `applied` win over `alreadySatisfied`; if neither happened, the combined outcome is
 * the truthful no-op `alreadySatisfied`.
 */
function combinePromptReceiptAckOutcomes(
    a: PromptReceiptAckOutcome,
    b: PromptReceiptAckOutcome
): PromptReceiptAckOutcome {
    if (a === 'failed' || b === 'failed') {
        return 'failed';
    }
    if (a === 'applied' || b === 'applied') {
        return 'applied';
    }
    return 'alreadySatisfied';
}

export function combinePromptReceiptAckOutcomesForTests(
    a: PromptReceiptAckOutcome,
    b: PromptReceiptAckOutcome
): PromptReceiptAckOutcome {
    return combinePromptReceiptAckOutcomes(a, b);
}

function applyChronicleAckToken(token: ChronicleAckToken): PromptReceiptAckOutcome {
    const markerOutcome = ackChronicleTokenMarker(token);
    const pendingOutcome = clearChronicleSessionPendingForGeneration(token.pendingGeneration);
    return combinePromptReceiptAckOutcomes(markerOutcome, pendingOutcome);
}

function applyWorldChangeSummaryAckToken(token: WorldChangeSummaryAckToken): PromptReceiptAckOutcome {
    return ackWorldChangeSummaryToken(token);
}

/**
 * ACK happens only after Accepted and trusted receipt correlation. We intentionally keep this
 * process-local only: after restart there is no durable receipt recovery and skipped ACKs may repeat,
 * but we do not guess with latest-pending or heuristic consume.
 *
 * The receipt itself is frozen at construction, but ACK additionally copies it into an immutable
 * work item here so authority never depends on iterating a live receipt reference that some other
 * holder of the original object could still be pointing at.
 */
export function acknowledgePromptReceiptAfterAccepted(
    receipt: PromptDeliveryReceipt,
    acceptedTurn: TurnResult | undefined,
    options: {
        applyChronicleToken?: (token: ChronicleAckToken) => PromptReceiptAckOutcome;
        applyWorldChangeSummaryToken?: (token: WorldChangeSummaryAckToken) => PromptReceiptAckOutcome;
        applyCombatConsequenceToken?: (token: CombatConsequenceAckToken) => PromptReceiptAckOutcome;
    } = {}
): PromptReceiptAckResult {
    if (!turnResultMatchesPromptReceipt(acceptedTurn, receipt)) {
        return {
            correlated: false,
            attemptedTokenIds: [],
            succeededTokenIds: [],
            alreadySatisfiedTokenIds: [],
            failedTokenIds: [],
        };
    }

    const ackWorkItem = createPromptReceiptAckWorkItem(receipt);
    const applyChronicle = options.applyChronicleToken ?? applyChronicleAckToken;
    const applyWorldChangeSummary = options.applyWorldChangeSummaryToken ?? applyWorldChangeSummaryAckToken;
    const applyCombatConsequence = options.applyCombatConsequenceToken ?? applyCombatConsequenceAckToken;
    const attemptedTokenIds: string[] = [];
    const succeededTokenIds: string[] = [];
    const alreadySatisfiedTokenIds: string[] = [];
    const failedTokenIds: string[] = [];

    for (const token of ackWorkItem.selectedTokens) {
        attemptedTokenIds.push(token.tokenId);
        try {
            // Three-way outcome, not a bare boolean: 'applied' and 'alreadySatisfied' are both
            // truthful non-failures (an exact-duplicate no-op must never enter the compensation
            // queue), while only 'failed' is a genuine compensation-queue failure. Each token is
            // still independent — one token's outcome never blocks the other's attempt.
            let outcome: PromptReceiptAckOutcome;
            if (token.chunkId === 'chronicle') {
                outcome = applyChronicle(token);
            } else if (token.chunkId === 'combatConsequence') {
                outcome = applyCombatConsequence(token);
            } else {
                outcome = applyWorldChangeSummary(token);
            }
            if (outcome === 'failed') {
                recordPromptAckFailure({
                    receiptId: ackWorkItem.receiptId,
                    tokenId: token.tokenId,
                    chunkId: token.chunkId,
                    message: 'ACK reported failed outcome',
                });
                failedTokenIds.push(token.tokenId);
            } else {
                clearPromptAckFailure(ackWorkItem.receiptId, token.tokenId);
                if (outcome === 'alreadySatisfied') {
                    alreadySatisfiedTokenIds.push(token.tokenId);
                } else {
                    succeededTokenIds.push(token.tokenId);
                }
            }
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            recordPromptAckFailure({
                receiptId: ackWorkItem.receiptId,
                tokenId: token.tokenId,
                chunkId: token.chunkId,
                message,
            });
            failedTokenIds.push(token.tokenId);
        }
    }

    return {
        correlated: true,
        attemptedTokenIds,
        succeededTokenIds,
        alreadySatisfiedTokenIds,
        failedTokenIds,
    };
}

export function peekPromptAckCompensationQueueForTests(): PromptReceiptAckFailure[] {
    return [...promptAckCompensationQueue.values()].map((entry) => ({ ...entry }));
}

export function resetPromptReceiptStateForTests(): void {
    promptAckCompensationQueue.clear();
    chronicleSessionPending = true;
    chronicleSessionPendingGeneration = 1;
}

export function peekChronicleSessionPendingGenerationForTests(): number {
    return peekChronicleSessionPendingGeneration();
}

/**
 * Test-only: re-arms pending for the CURRENT generation (unlike `resetChronicleSessionPending`,
 * which also bumps the generation). Used to isolate a `pending=true` transition happening within
 * the SAME generation from a genuine newer-generation reset.
 */
export function rearmChronicleSessionPendingSameGenerationForTests(): void {
    chronicleSessionPending = true;
}

export function postPromptContextToWebview(playerAction: string, options?: GmPromptOptions): void {
    const panel = requireDeps().getPanel();
    if (!panel) {
        return;
    }
    panel.webview.postMessage({
        type: 'promptContext',
        breakdown: buildGmPromptBreakdown(playerAction, options)
    });
}

function buildVisionContext(policy: PromptBudgetPolicy): string {
    const state = readGameStateForPrompt();
    if (!state || !state.latestImage) {
        return '';
    }

    // Prefer visual_memory.json entry (has locationId + richer metadata).
    const memEntry = getVisualMemoryEntry(state.latestImage as string);
    if (memEntry) {
        const snippet = clampTextForPrompt(buildVisualContextSnippet(memEntry), policy.visionChars);
        return `[Visual Context (Current Scene Image)]\n${snippet}\nPlease ensure your next narration aligns with these visual elements (e.g., characters present, background details, mood, colors, and lighting).`;
    }

    // Fallback: plain latestImageDescription from game_state.json.
    const safeDesc = clampTextForPrompt(sanitizeVlmDescription(state.latestImageDescription), policy.visionChars);
    if (safeDesc) {
        return `[Visual Context (Current Scene Image)]
The game has generated a visual representation of the current situation. Here is the description of what is depicted in the image:
"${safeDesc}"
Please ensure your next narration aligns with these visual elements (e.g., characters present, background details, mood, colors, and lighting).`;
    }

    if (!isVlmEnabled()) {
        return '';
    }

    return `[Vision Context]\n*A scene image is present; VLM analysis is in progress and will be available on a later turn.*`;
}

export function processProfileUpdates(updates: ProfileUpdate[], entryId?: string): void {
    const charDir = getCharactersDir();
    if (!charDir || updates.length === 0) {
        return;
    }
    const dynPath = path.join(charDir, 'dynamic_profiles.json');
    let dynProfiles = loadDynamicProfiles();
    const notes: Record<string, string> = {};
    let changed = false;
    for (const up of updates as unknown[]) {
        if (typeof up !== 'object' || up === null) {
            continue;
        }
        const record = up as Partial<ProfileUpdate>;
        if (isValidCharacterId(record.characterId) && typeof record.dynamicProfile === 'string') {
            const dynamicProfile = record.dynamicProfile.trim().slice(0, 20000);
            if (!dynamicProfile) {
                continue;
            }
            dynProfiles[record.characterId] = dynamicProfile;
            notes[record.characterId] = dynamicProfile;
            changed = true;
        }
    }
    if (changed) {
        if (entryId) { recordProfileMemoChanges(path.dirname(charDir), entryId, notes); }
        writeJsonAtomic(dynPath, dynProfiles);
        getGmBridgeOutputChannel().appendLine(
            `[Dynamic Profiles] Updated memory for ${updates.length} character(s).`
        );
        const ws = getWorkspacePath();
        if (ws) {
            void runSkillScript('memory_bank.py', ['--rebuild', '--backend', getMemoryBackendSetting()]);
        }
    }
}

export function buildGrokPrompt(playerAction: string, isContinuation: boolean): string {
    return buildGrokPromptFromContext(playerAction, isContinuation, buildGmPromptContext(playerAction));
}

export function buildGrokPromptFromContext(
    playerAction: string,
    isContinuation: boolean,
    context: string
): string {
    const locale = getConfiguredLocale();
    const base = t('gm.prompt.playerAction', { action: playerAction }, locale);
    if (isContinuation) {
        return t('gm.prompt.continue', { base }, locale) + context;
    }
    return t('gm.prompt.start', { base, languageName: gmLanguageName(locale) }, locale) + context;
}

export function maybeSuggestArchive(): void {
    const panel = requireDeps().getPanel();
    if (!isArchiveAutoPromptEnabled() || !panel) {
        return;
    }
    const provider = getGmProvider();
    if (!supportsArchivePrompt(provider)) {
        return;
    }
    const config = vscode.workspace.getConfiguration('textAdventure');
    const orModel = config.get<string>('gmBridge.openRouter.model', '');
    const threshold = getArchiveThreshold(provider, orModel);
    const remindStep = getArchiveRemindStep();
    const count = getGameEntryHistory().length;
    const milestone = computeArchiveMilestone(count, threshold, remindStep);
    if (milestone === undefined || milestone <= lastArchivePromptMilestone) {
        return;
    }
    lastArchivePromptMilestone = milestone;

    const tier = getContextTier(provider, orModel);
    panel.webview.postMessage({
        type: 'archiveSuggest',
        count,
        threshold,
        tier
    });

    const msg = t('extension.info.archiveSuggest', { count: String(count), threshold: String(threshold) });
    const action = t('extension.archive.now');
    void vscode.window.showInformationMessage(msg, action).then((choice) => {
        if (choice === action) {
            void requireDeps().onArchiveNow();
        }
    });
}
