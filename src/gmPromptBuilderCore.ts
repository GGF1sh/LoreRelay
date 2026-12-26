import type { WorldChangeEvent } from './worldEventLogCore';
import { pruneExpiredEvents } from './worldEventLogCore';
import type { QuestHook } from './worldStateCore';
import type { WorldForge } from './worldForgeCore';
import type { GameStateWorld } from './types/GameState';
import { publishedMarketLocationIds } from './publishedMarketLocationsCore';

/** Describe only published geography and the existing travel UI's actual preview. */
export function buildWorldGroundingContext(
    forge: WorldForge,
    world: GameStateWorld | undefined,
    travel: { ok: true; destinations: readonly { id: string; name: string }[] }
        | { ok: false; code: string }
): string {
    const published = publishedMarketLocationIds(forge, world);
    const locations = forge.geography.locations.filter(l => published.has(l.id));
    const label = (l: { id: string; name: string }) => `${l.id.slice(0, 64)}=${JSON.stringify(l.name.slice(0, 80))}`;
    const lines = [
        '[Canonical geography — published locations]',
        'Narrative scenery, an NPC guess, or a region name does not create a travel destination or facility. Do not offer an unverified place as an existing UI destination. If an NPC location is unknown, say so.',
        `Mapped locations (${Math.min(locations.length, 8)}/${locations.length} shown): ${locations.slice(0, 8).map(label).join('; ') || 'none published'}.`,
    ];
    if (travel.ok) {
        lines.push(`Market travel UI offers (${Math.min(travel.destinations.length, 8)}/${travel.destinations.length} shown): ${travel.destinations.slice(0, 8).map(label).join('; ') || 'none'}.`,
            'These are known market destinations, not a verified physical route or time/cost estimate. This market UI performs a location-only update: elapsedWorldTurns=0, fixedCosts=[]. It does not calculate journey time or consume travel rations, even after execution. Do not promise those calculations after selecting a destination. Prose alone does not move the player.');
    } else {
        lines.push(`Market travel UI unavailable: ${travel.code}. Do not claim a mapped location is currently selectable. For waterways use the navigation UI to check a route.`);
    }
    lines.push('These bounded lists may omit places. Absence is not proof a place does not exist; consult the map or ask in-world instead of inventing a selectable destination.');
    return lines.join('\n');
}

/** Connected GMs answer in the reply JSON, where a statePatch is not read; a GM that writes turn_result.json needs one. */
export function recordPlaceInstruction(locationId: string): string {
    return `in the reply JSON put "world": {"currentLocationId": "${locationId}"} beside "status" (only if you write turn_result.json yourself: a statePatch on /world/currentLocationId instead)`;
}

/** Until the story stands on a mapped place, the map has nothing to show. Offers the GM places to begin at. */
export function buildStartPlaceContext(forge: WorldForge, started: boolean): string {
    const towns = forge.geography.locations.filter(l => l.type === 'settlement');
    const places = [...towns, ...forge.geography.locations.filter(l => l.type !== 'settlement')].slice(0, 8);
    if (!places.length) { return ''; }
    const list = places.map(l => {
        const region = forge.geography.regions.find(r => r.id === l.regionId)?.name;
        return `${l.id.slice(0, 64)}=${JSON.stringify(l.name.slice(0, 80))}${region ? ` in ${region.slice(0, 80)}` : ''}`;
    }).join('; ');
    return [
        '[The player is not on the map yet]',
        started
            ? 'If the present scene is at one of these mapped places, or the story arrives at one, record it as below. Do not move the player only for this.'
            : 'Open the story at one of these mapped places, using its name. Do not invent another town or region for the opening.',
        `Places: ${list}.`,
        `To record it, ${recordPlaceInstruction('<id of that place>')}, and use its name in status.location. The other places are for you to know, not for the player.`,
    ].join('\n');
}

/** Existing persisted UI-trade events are facts; missing events are not proof of no trade. */
export function buildPersistedTradeContext(events: WorldChangeEvent[], currentWorldTurn: number): string {
    const seen = new Set<string>();
    const retained = pruneExpiredEvents(events, currentWorldTurn).filter(event => {
        if (event.worldTurn > currentWorldTurn || event.source !== 'player' || event.category !== 'resource'
            || !event.id.startsWith('wce_commerce_trade_') || seen.has(event.id)) { return false; }
        seen.add(event.id);
        return true;
    }).slice(-5);
    return [
        '[Persisted trade facts — partial retained event log]',
        'These recorded amounts override conflicting recollections. They are past transactions: do not execute or deduct them again. The current commerce snapshot owns the current balance and cargo.',
        ...retained.map(event => `World turn ${event.worldTurn}: ${event.message.slice(0, 200)}`),
        `${retained.length} retained trade events shown. This is NOT a complete ledger: other GM trades may have no event here. Missing is unknown, not "never happened". Do not infer a historical price or total from current market prices, narration, or the current balance.`,
    ].join('\n');
}

/** Cap lorebook / memory hint text injected into GM prompts. */
export const MAX_HINT_TEXT_CHARS = 6000;

/** Max world-change lines injected after a simulation step. */
export const MAX_WORLD_CHANGE_SUMMARY_LINES = 4;

export type PromptBudgetMode = 'auto' | 'compact' | 'balanced' | 'expanded';
export type ResolvedPromptBudgetMode = 'compact' | 'balanced' | 'expanded';
export type PromptBudgetContextTier = 'small' | 'large';

export interface PromptBudgetPolicy {
    mode: ResolvedPromptBudgetMode;
    requestedMode: PromptBudgetMode;
    targetTokens: number;
    hintChars: number;
    summaryChars: number;
    sagaChapters: number;
    sagaChars: number;
    memoryMatches: number;
    memoryChars: number;
    recentTalkTurns: number;
    recentTalkChars: number;
    loreMatches: number;
    loreChars: number;
    partyFieldChars: number;
    partyExampleChars: number;
    dynamicProfileChars: number;
    worldFactionCount: number;
    worldLoreCount: number;
    worldStateFactionCount: number;
    worldEventCount: number;
    worldChangeCount: number;
    npcCountWithLocation: number;
    npcCountWithoutLocation: number;
    npcMemoryChars: number;
    npcHintChars: number;
    visionChars: number;
    chronicleChars: number;
}

const PROMPT_BUDGET_PRESETS: Record<ResolvedPromptBudgetMode, Omit<PromptBudgetPolicy, 'mode' | 'requestedMode'>> = {
    compact: {
        targetTokens: 3500,
        hintChars: 3000,
        summaryChars: 1200,
        sagaChapters: 1,
        sagaChars: 1600,
        memoryMatches: 2,
        memoryChars: 900,
        recentTalkTurns: 3,
        recentTalkChars: 2400,
        loreMatches: 3,
        loreChars: 900,
        partyFieldChars: 800,
        partyExampleChars: 900,
        dynamicProfileChars: 900,
        worldFactionCount: 3,
        worldLoreCount: 1,
        worldStateFactionCount: 4,
        worldEventCount: 2,
        worldChangeCount: 2,
        npcCountWithLocation: 3,
        npcCountWithoutLocation: 3,
        npcMemoryChars: 80,
        npcHintChars: 220,
        visionChars: 800,
        chronicleChars: 400
    },
    balanced: {
        targetTokens: 7000,
        hintChars: 6000,
        summaryChars: 2500,
        sagaChapters: 2,
        sagaChars: 3200,
        memoryMatches: 3,
        memoryChars: 1600,
        recentTalkTurns: 4,
        recentTalkChars: 4000,
        loreMatches: 5,
        loreChars: 1600,
        partyFieldChars: 1400,
        partyExampleChars: 1600,
        dynamicProfileChars: 1600,
        worldFactionCount: 4,
        worldLoreCount: 2,
        worldStateFactionCount: 6,
        worldEventCount: 3,
        worldChangeCount: 3,
        npcCountWithLocation: 3,
        npcCountWithoutLocation: 4,
        npcMemoryChars: 100,
        npcHintChars: 320,
        visionChars: 1200,
        chronicleChars: 800
    },
    expanded: {
        targetTokens: 12000,
        hintChars: 9000,
        summaryChars: 5000,
        sagaChapters: 3,
        sagaChars: 6000,
        memoryMatches: 5,
        memoryChars: 2500,
        recentTalkTurns: 6,
        recentTalkChars: 8000,
        loreMatches: 8,
        loreChars: 2500,
        partyFieldChars: 2400,
        partyExampleChars: 3000,
        dynamicProfileChars: 3000,
        worldFactionCount: 8,
        worldLoreCount: 4,
        worldStateFactionCount: 10,
        worldEventCount: 5,
        worldChangeCount: 4,
        npcCountWithLocation: 4,
        npcCountWithoutLocation: 6,
        npcMemoryChars: 140,
        npcHintChars: 480,
        visionChars: 2200,
        chronicleChars: 1200
    }
};

export function normalizePromptBudgetMode(value: unknown): PromptBudgetMode {
    return value === 'compact' || value === 'balanced' || value === 'expanded' || value === 'auto'
        ? value
        : 'auto';
}

export function resolvePromptBudgetPolicy(
    requestedMode: unknown,
    contextTier: PromptBudgetContextTier,
    targetTokensOverride = 0
): PromptBudgetPolicy {
    const normalized = normalizePromptBudgetMode(requestedMode);
    const resolvedMode: ResolvedPromptBudgetMode =
        normalized === 'auto'
            ? contextTier === 'large' ? 'balanced' : 'compact'
            : normalized;
    const preset = PROMPT_BUDGET_PRESETS[resolvedMode];
    const targetTokens = Number.isFinite(targetTokensOverride) && targetTokensOverride > 0
        ? Math.max(1000, Math.min(100000, Math.floor(targetTokensOverride)))
        : preset.targetTokens;
    return {
        ...preset,
        mode: resolvedMode,
        requestedMode: normalized,
        targetTokens
    };
}

export function clampTextForPrompt(value: unknown, maxChars: number): string {
    const text = String(value ?? '').trim();
    if (!text) {
        return '';
    }
    const limit = Math.max(0, Math.floor(maxChars));
    if (limit === 0) {
        return '';
    }
    if (text.length <= limit) {
        return text;
    }
    if (limit <= 3) {
        return text.slice(0, limit);
    }
    return `${text.slice(0, limit - 3)}...`;
}

/**
 * Build hint text from recent entry contents + current player action.
 * Truncates from the start of history when over budget; player action is preserved.
 */
export function buildHintTextFromContents(
    recentContents: string[],
    playerAction: string,
    maxChars: number = MAX_HINT_TEXT_CHARS
): string {
    const actionPart = (playerAction || '').trim();
    const recentJoined = recentContents.map((c) => (c || '').trim()).filter(Boolean).join('\n');
    if (!recentJoined) {
        return actionPart.slice(0, maxChars);
    }
    const raw = `${recentJoined}\n${actionPart}`;
    if (raw.length <= maxChars) {
        return raw;
    }
    const budget = Math.max(0, maxChars - actionPart.length - 1);
    if (budget <= 0) {
        return actionPart.slice(0, maxChars);
    }
    let recent = recentJoined;
    if (recent.length > budget) {
        recent = budget <= 3 ? '.'.repeat(budget) : `...${recent.slice(-(budget - 3))}`;
    }
    return `${recent}\n${actionPart}`;
}

/**
 * Summarize the latest simulation step's non-info world events for GM injection.
 * Skips when that worldTurn summary was already injected (lastInjectedTurn).
 * Returns empty string when nothing noteworthy should be injected.
 */
export function buildWorldChangeSummaryFromChanges(
    recentChanges: WorldChangeEvent[],
    currentWorldTurn: number,
    lastInjectedTurn?: number
): string {
    const pruned = pruneExpiredEvents(recentChanges, currentWorldTurn);
    if (pruned.length === 0) {
        return '';
    }

    const latestTurn = Math.max(...pruned.map((e) => e.worldTurn));
    if (lastInjectedTurn !== undefined && latestTurn <= lastInjectedTurn) {
        return '';
    }

    const stepEvents = pruned.filter(
        (e) => e.worldTurn === latestTurn && e.severity !== 'info'
    );
    if (stepEvents.length === 0) {
        return '';
    }

    const lines = [`[Since Last Visit — World Turn ${latestTurn}]`];
    for (const ev of stepEvents.slice(0, MAX_WORLD_CHANGE_SUMMARY_LINES)) {
        const prefix = ev.severity === 'critical' ? '🔴' : '🟡';
        lines.push(`${prefix} ${ev.message}`);
    }
    lines.push('Reflect these developments naturally in the next narrative beat.');
    return lines.join('\n');
}

/** Latest world turn referenced by buildWorldChangeSummaryFromChanges (for ack after GM send). */
export function resolveWorldChangeSummaryTurn(
    recentChanges: WorldChangeEvent[],
    currentWorldTurn: number,
    lastInjectedTurn?: number
): number | undefined {
    const pruned = pruneExpiredEvents(recentChanges, currentWorldTurn);
    if (pruned.length === 0) {
        return undefined;
    }
    const latestTurn = Math.max(...pruned.map((e) => e.worldTurn));
    if (lastInjectedTurn !== undefined && latestTurn <= lastInjectedTurn) {
        return undefined;
    }
    const hasNotable = pruned.some((e) => e.worldTurn === latestTurn && e.severity !== 'info');
    return hasNotable ? latestTurn : undefined;
}

/**
 * Builds the quest objective string for the GM prompt if there is an active quest.
 */
/** F1 Chronicle: inject-once "[Previously]" block for session resume / new journal content. */
export { buildReputationPromptLine, MAX_REPUTATION_PROMPT_FACTIONS } from './factionReputationCore';
export {
    buildTravelEncounterPromptLines,
    MAX_TRAVEL_ENCOUNTER_LINES,
    type TravelEncounter,
} from './travelEncounterCore';

export function buildChronicleRecapLine(recap: string): string {
    const trimmed = String(recap ?? '').trim();
    if (!trimmed) { return ''; }
    return `[Previously]\n${trimmed}\n(Weave these facts into the opening beat; do not contradict them.)`;
}

export function buildActiveQuestObjective(questHooks?: QuestHook[]): string {
    if (!questHooks) return '';
    const active = questHooks.find(q => q.status === 'active');
    if (!active) return '';
    const title = active.title.slice(0, 120);
    const objective = active.description.slice(0, 600);
    let prompt = `[Active Quest]\nID: ${active.id}\nTitle: ${title}\nObjective: ${objective}\n(GM MUST advance or react to this quest if the player pursues it. When its objective is actually satisfied, include this exact ID in turn_result.resolvedQuests. Dialogue alone is not evidence that an uncommitted delivery or trade happened.)`;
    if (active.source === 'campaign' && active.factionId) {
        prompt += `\n(When player completes this quest, output reputationOps: [{ factionId: "${active.factionId}", delta: <value> }] to reward them based on performance.)`;
    }
    return prompt;
}

/** Recent retained completions remain authoritative when retrieval finds an old request. */
export function buildCompletedQuestContext(questHooks?: QuestHook[]): string {
    const completed = (questHooks || []).filter(q => q.status === 'completed').slice(-5);
    if (completed.length === 0) { return ''; }
    return ['[Completed Quests — current saved state]',
        ...completed.map(q => `ID: ${q.id} | completed | ${q.title.slice(0, 120)}`),
        'These quests are already complete. This saved status overrides older dialogue. Do not ask the player to complete them again or reissue their rewards.'
    ].join('\n');
}

export const MAX_FOG_PROMPT_REGION_NAMES = 5;
export const MAX_FOG_PROMPT_CHARS = 120;

/** Cartography C9: one-line GM instruction for cartographyReveal channel. */
/** Layer B: GM commits World Day advancement on rest/travel/skip only. */
export const ELAPSED_WORLD_TURNS_PROMPT_LINE =
    'World Day commits: when the player explicitly rests overnight, travels for multiple days, '
    + 'or you narrate a confirmed time skip, set turn_result.elapsedWorldTurns (1–100). '
    + 'Otherwise keep elapsedWorldTurns at 0 (default). Narrate the passage in the same turn. '
    + 'FoW does not clear from time alone; use cartographyReveal or location visits for map discovery.';

export interface NarrativeTimePromptOptions {
    emergentSimulation?: boolean;
}

/**
 * Three-clock narrative time model for Campaign GM prompts.
 * Exchange ≠ elapsed time; World Day advances only on explicit commits.
 */
export function buildNarrativeTimePromptBlock(options: NarrativeTimePromptOptions = {}): string {
    const lines = [
        '[Narrative Time — Three Clocks]',
        '1) Exchange: each player↔GM reply is scene detail, NOT a unit of elapsed time.',
        '2) Narrative Time: in-fiction minutes/hours/seasons — update via statePatch /status/time '
        + '(and /director/scene when the beat changes). Many exchanges in one place may pass <1 hour.',
        '3) World Day: markets, NPC agency, factions — advance ONLY via turn_result.elapsedWorldTurns '
        + 'on explicit commits (overnight rest, multi-day travel, montage skip). Default elapsedWorldTurns=0.',
        '',
        'Beat density (variable time compression):',
        '- social/conversation: many exchanges → little narrative time (minutes–1 hour); '
        + 'elapsedWorldTurns=0 while the same scene/location continues.',
        '- exploration/investigation: moderate exchanges → hours; elapsedWorldTurns=0 unless the player rests.',
        '- combat: few exchanges → rounds (seconds–minutes); elapsedWorldTurns=0 unless the fight spans days.',
        '- travel/downtime: few exchanges may cover many days — montage narration; set elapsedWorldTurns '
        + 'for the committed duration when travel/rest is confirmed.',
        'While director.scene and location stay unchanged, do NOT advance elapsedWorldTurns for ordinary dialogue.',
    ];

    if (options.emergentSimulation) {
        lines.push('', ELAPSED_WORLD_TURNS_PROMPT_LINE);
    }

    return lines.join('\n');
}

export const CARTOGRAPHY_REVEAL_PROMPT_LINE =
    'When the player obtains a map, hears a named distant region, or receives location intel, '
    + 'you MAY reveal it via turn_result.cartographyReveal.regions '
    + '(strength "discovered" for a real map, "rumored" for hearsay). Narrate in the same turn. '
    + 'Max 3 regions per turn. Do NOT use statePatch /world for FoW.';

/** LW1: dedicated tradeOps channel (C9 cartographyReveal pattern). */
export const TRADE_OPS_PROMPT_LINE =
    'When the player buys or sells goods at a market, set turn_result.tradeOps '
    + '(max 16): [{ "op": "buy"|"sell", "marketLocationId": "<locationId>", '
    + '"commodityId": "<id>", "qty": <1-999> }]. Core applies prices, stock, credits, and cargo; '
    + 'narrate negotiation only — do not invent final numbers.';

/** LW2: GM-confirmed NPC relocations (world sim may also move NPCs). */
export const NPC_AGENCY_OPS_PROMPT_LINE =
    'When an NPC must relocate for story or mechanical reasons, set turn_result.npcAgencyOps '
    + '(max 10): [{ "npcId": "<id>", "locationId": "<locationId>", "arrivesTurn": <worldTurn> }]. '
    + 'Core reconciles with registry and world sim.';

/** LW3: NPC-to-NPC bonds evolve deterministically; GM may nudge via relationshipOps. */
export const RELATIONSHIP_OPS_PROMPT_LINE =
    'NPC-to-NPC bonds ([Living World — Bonds]) evolve from world events (co-location, shared '
    + 'crises, faction conflict) — treat them as hearsay to narrate, never invent numeric values. '
    + 'Only when the story itself decisively changes a bond (betrayal, sworn oath), set '
    + 'turn_result.relationshipOps: [{ "a": "<npcId>", "b": "<npcId>", "delta": <-100..100>, '
    + '"reason": "manual" }]. Do not exceed 2 ops per turn.';

const FOG_PROMPT_SUFFIX = '. Do not narrate their interiors as known facts.';

/**
 * One-line GM FoW summary (Phase 8 PR6). Empty when all regions are discovered.
 */
export function buildFogUnexploredPromptLine(
    regionNames: readonly string[],
    maxNames = MAX_FOG_PROMPT_REGION_NAMES,
    maxChars = MAX_FOG_PROMPT_CHARS
): string {
    if (regionNames.length === 0) { return ''; }

    const prefix = 'Unexplored (player has not been): ';
    const overflow = Math.max(0, regionNames.length - maxNames);
    let names = [...regionNames.slice(0, maxNames)];

    const buildLine = (): string => {
        const list = names.join(', ');
        const overflowSuffix = overflow > 0 ? `, …and ${overflow} more` : '';
        return `${prefix}${list}${overflowSuffix}${FOG_PROMPT_SUFFIX}`;
    };

    let line = buildLine();
    while (line.length > maxChars && names.length > 1) {
        names = names.slice(0, -1);
        line = buildLine();
    }

    if (line.length > maxChars) {
        line = line.slice(0, maxChars).trimEnd();
        if (!line.endsWith('.')) { line += '.'; }
    }

    return line;
}

export function buildAntigravityRelayPayload(
    trimmed: string,
    breakdown: any,
    availableOptions: string[],
    relay?: { requestId?: string; createdAt?: string; targetOutput?: string; workspacePath?: string; workspaceIdentity?: string }
): any {
    return {
        kind: 'antigravity_relay_request',
        version: 1,
        trafficClass: 'gameplay_narrative',
        authority: {
            scope: 'gameplay_narrative',
            repositoryEditsAllowed: false,
            allowedWorkspaceWrites: ['turn_result.json'],
        },
        requestId: relay?.requestId,
        createdAt: relay?.createdAt,
        workspacePath: relay?.workspacePath,
        workspaceIdentity: relay?.workspaceIdentity,
        playerAction: trimmed,
        promptContext: breakdown,
        availableOptions: availableOptions || [],
        targetOutput: relay?.targetOutput || 'turn_result.json'
    };
}

/** Prompt block with eviction priority (higher = keep longer when over global budget). */
export interface PromptContextChunkSpec {
    id: string;
    text: string;
    priority: number;
}

/** Per-module cap before global eviction (Domain + Guild + LW competing). */
export const MAX_SIMULATION_MODULE_PROMPT_CHARS = 2800;
const PROMPT_TRUNCATION_SUFFIX = '...[truncated]';

function truncatePromptTextWithSuffix(text: string, maxChars: number): string {
    const limit = Math.max(0, Math.floor(maxChars));
    if (text.length <= limit) {
        return text;
    }
    if (limit <= PROMPT_TRUNCATION_SUFFIX.length) {
        return '';
    }
    return `${text.slice(0, limit - PROMPT_TRUNCATION_SUFFIX.length)}${PROMPT_TRUNCATION_SUFFIX}`;
}

export function clampSimulationPromptModule(
    text: string,
    maxChars = MAX_SIMULATION_MODULE_PROMPT_CHARS
): string {
    const trimmed = String(text ?? '').trim();
    if (!trimmed || trimmed.length <= maxChars) {
        return trimmed;
    }
    return truncatePromptTextWithSuffix(trimmed, maxChars);
}

/** Lower numbers are evicted first when total context exceeds targetChars. */
export const PROMPT_CHUNK_PRIORITIES: Record<string, number> = {
    gameRules: 100,
    narrativeGuidance: 99,
    narrativeTime: 98,
    recentTalk: 96,
    campaignKit: 94,
    discoveryLedger: 93,
    campaignJobBoard: 92,
    campaignResources: 91,
    settlement: 58,
    vehicles: 64,
    mobileBase: 63,
    domain: 67,
    guild: 66,
    director: 95,
    chronicle: 90,
    combatConsequence: 88,
    summary: 85,
    party: 80,
    partyDirector: 75,
    initiative: 74,
    travelEncounters: 70,
    livingWorldTravel: 72,
    worldState: 68,
    livingWorldNpcBonds: 62,
    livingWorldPlayerBonds: 61,
    livingWorldFactionRelations: 60,
    worldChangeSummary: 66,
    worldForge: 65,
    npcRegistry: 55,
    saga: 50,
    memory: 45,
    lorebook: 40,
    vision: 35,
};

export function resolvePromptChunkPriority(id: string): number {
    return PROMPT_CHUNK_PRIORITIES[id] ?? 50;
}

/** Tier 0 — system constraints; never evicted or truncated by budget logic. */
export const PROMPT_NEVER_EVICT_CHUNK_IDS = [
    'gameRules',
    'narrativeGuidance',
    'narrativeTime',
    'director',
] as const;

export function isPromptChunkNeverEvict(id: string): boolean {
    return (PROMPT_NEVER_EVICT_CHUNK_IDS as readonly string[]).includes(id);
}

/** Room for the recent conversation: its own limit, and at most half of what the never-evicted blocks leave. */
export function recentTalkRoom(policy: PromptBudgetPolicy, specs: readonly PromptContextChunkSpec[]): number {
    const pinnedChars = specs.filter((c) => isPromptChunkNeverEvict(c.id)).reduce((sum, c) => sum + c.text.length, 0);
    return Math.max(0, Math.min(policy.recentTalkChars, Math.floor((policy.targetTokens * 4 - pinnedChars) / 2)));
}

/** Host-supplied module flags — used to skip inactive prompt chunks before expensive builders run. */
export interface PromptChunkActivationContext {
    enableCampaignKit: boolean;
    hasCampaignKitFile: boolean;
    enableDomainMode: boolean;
    enableGuildMode: boolean;
    enableEmergentSimulation: boolean;
    enableWorldObservatory: boolean;
    chronicleRecapInPrompt: boolean;
    enableCommerce: boolean;
    enableNpcRegistry: boolean;
    enableNpcRelationships: boolean;
    livingWorldEnabled: boolean;
    worldStateEnabled: boolean;
    worldForgeEnabled: boolean;
    enableTravelEncounters: boolean;
    enableSettlementMode: boolean;
    enableVehicleSystem: boolean;
    enableMobileBaseSystem: boolean;
}

export function isCampaignKitPromptActive(ctx: PromptChunkActivationContext): boolean {
    return ctx.hasCampaignKitFile || ctx.enableCampaignKit;
}

/**
 * Skip GM prompt chunks for modules that are OFF (or redundant with Observatory UI).
 * Reduces eviction pressure on lorebook/vision when Domain/Guild/Campaign are disabled.
 */
export function shouldIncludePromptChunk(
    id: string,
    ctx: PromptChunkActivationContext
): boolean {
    switch (id) {
        case 'campaignKit':
        case 'discoveryLedger':
        case 'campaignJobBoard':
        case 'campaignResources':
            return isCampaignKitPromptActive(ctx);
        case 'settlement':
            return ctx.enableSettlementMode;
        case 'vehicles':
            return ctx.enableVehicleSystem;
        case 'mobileBase':
            return ctx.enableMobileBaseSystem
                && ctx.enableVehicleSystem
                && ctx.enableSettlementMode;
        case 'domain':
            return ctx.enableDomainMode;
        case 'guild':
            return ctx.enableGuildMode;
        case 'chronicle':
            // Observatory dashboard shows chronicle; avoid duplicate journal reads in GM prompt.
            return ctx.chronicleRecapInPrompt
                && ctx.enableEmergentSimulation
                && !ctx.enableWorldObservatory;
        case 'worldState':
        case 'worldChangeSummary':
            return ctx.worldStateEnabled && ctx.enableEmergentSimulation;
        case 'livingWorldNpcBonds':
        case 'livingWorldPlayerBonds':
        case 'livingWorldFactionRelations':
            return ctx.livingWorldEnabled
                && ctx.worldStateEnabled
                && ctx.enableNpcRelationships;
        case 'travelEncounters':
            return ctx.enableTravelEncounters && ctx.worldForgeEnabled;
        case 'livingWorldTravel':
            return ctx.enableCommerce && ctx.worldForgeEnabled;
        case 'worldForge':
            return ctx.worldForgeEnabled;
        case 'npcRegistry':
            return ctx.enableNpcRegistry;
        default:
            return true;
    }
}

/**
 * Enforce a global char budget by dropping or truncating lowest-priority blocks first.
 * Returns chunk texts in original assembly order (empty chunks omitted).
 */
function evictMutablePromptChunks(
    chunks: PromptContextChunkSpec[],
    targetChars: number
): PromptContextChunkSpec[] {
    const limit = Math.max(0, Math.floor(targetChars));
    const working = chunks
        .map((c) => ({
            ...c,
            text: String(c.text ?? '').trim(),
            priority: Number.isFinite(c.priority) ? c.priority : resolvePromptChunkPriority(c.id),
        }))
        .filter((c) => c.text.length > 0);

    if (working.length === 0) {
        return [];
    }

    let total = working.reduce((sum, c) => sum + c.text.length, 0);
    if (total <= limit) {
        return working;
    }

    const order = [...working].sort((a, b) => a.priority - b.priority);
    for (const victim of order) {
        if (total <= limit) {
            break;
        }
        const idx = working.findIndex((c) => c.id === victim.id);
        if (idx < 0) {
            continue;
        }
        const current = working[idx];
        const excess = total - limit;
        if (current.text.length <= excess) {
            total -= current.text.length;
            working.splice(idx, 1);
            continue;
        }
        const keep = Math.max(0, current.text.length - excess);
        const trimmed = truncatePromptTextWithSuffix(current.text, keep);
        total -= current.text.length - trimmed.length;
        if (!trimmed) {
            working.splice(idx, 1);
        } else {
            working[idx] = { ...current, text: trimmed };
        }
    }

    return working;
}

export interface PromptChunkBudgetRecord {
    id: string;
    originalText: string;
    finalText: string;
    priority: number;
    pinned: boolean;
}

/** Shared primitive for eviction strings and Context Inspector parity. */
export function applyPromptChunkBudgetRecords(
    chunks: PromptContextChunkSpec[],
    targetChars: number
): PromptChunkBudgetRecord[] {
    const normalized = chunks
        .map((c) => ({
            ...c,
            text: String(c.text ?? '').trim(),
            priority: Number.isFinite(c.priority) ? c.priority : resolvePromptChunkPriority(c.id),
        }))
        .filter((c) => c.text.length > 0);

    if (normalized.length === 0) {
        return [];
    }

    const pinned = normalized.filter((c) => isPromptChunkNeverEvict(c.id));
    const mutable = normalized.filter((c) => !isPromptChunkNeverEvict(c.id));
    const pinnedChars = pinned.reduce((sum, c) => sum + c.text.length, 0);
    const mutableBudget = Math.max(0, Math.floor(targetChars) - pinnedChars);

    const evictedMutable = evictMutablePromptChunks(mutable, mutableBudget);
    const finalById = new Map<string, string>();
    for (const c of pinned) {
        finalById.set(c.id, c.text);
    }
    for (const c of evictedMutable) {
        finalById.set(c.id, c.text);
    }

    return normalized.map((c) => ({
        id: c.id,
        originalText: c.text,
        finalText: finalById.get(c.id) ?? '',
        priority: c.priority,
        pinned: isPromptChunkNeverEvict(c.id),
    }));
}

export function evictPromptChunksByBudget(
    chunks: PromptContextChunkSpec[],
    targetChars: number
): string[] {
    return applyPromptChunkBudgetRecords(chunks, targetChars)
        .filter((record) => record.finalText.length > 0)
        .map((record) => record.finalText);
}
