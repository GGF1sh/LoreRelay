// Pure helpers for vscode-lm GM JSON → turn_result.json (mirrors gm_bridge_common.process_llm_response).

import { buildStatePatchFromDiff } from './statePatch';
import { attachTurnResultPromptReceipt } from './promptReceiptCore';
import { parseEncounterTurnOps } from './combatEncounterTurnOpsCore';
import { parseTradeOps } from './commerceCore';
import { parseReputationOps } from './factionReputationCore';
import { clampElapsedWorldTurns } from './narrativeTimePassageCore';
import { isValidEventId } from './worldEventLogCore';
import type { DiceLedgerEntry, TurnResult, TurnResultPromptReceiptMeta } from './types/TurnResult';

export interface VscodeLmGmJson {
    narrativeMemory?: unknown;
    narrativeMemoryProposals?: unknown[];
    narrativeKnowledge?: unknown;
    narrativeKnowledgeProposals?: unknown[];
    narrativeInitiative?: unknown;
    narrativeWorld?: unknown;
    initiative?: unknown;
    narrativeKeepsakes?: unknown;
    narrativeTies?: unknown;
    narrativeTechniques?: unknown;
    narrativeFight?: unknown;
    fight?: unknown;
    technique?: unknown;
    area?: unknown;
    news?: unknown;
    keepsake?: unknown;
    ties?: unknown;
    entries?: Array<{ id?: string; role?: string; sender?: string; content?: string; imagePrompt?: string; image?: string }>;
    status?: Record<string, unknown>;
    options?: string[];
    theme?: string;
    bgm?: string;
    mood?: string;
    sfx?: string;
    latestImage?: string;
    background?: string;
    sprite?: string;
    profileUpdates?: Array<{ characterId: string; dynamicProfile: string }>;
    gameOver?: { active: boolean; message?: string; victory?: boolean };
    encounterOps?: unknown;
    elapsedWorldTurns?: unknown;
    tradeOps?: unknown;
    resolvedQuests?: unknown;
    reputationOps?: unknown;
    turn_result?: {
        narrativeMemoryProposals?: unknown[];
        narrativeKnowledgeProposals?: unknown[];
        initiative?: unknown;
        area?: unknown;
        news?: unknown;
        keepsake?: unknown;
        ties?: unknown;
        fight?: unknown;
        technique?: unknown;
        elapsedWorldTurns?: unknown;
        tradeOps?: unknown;
        resolvedQuests?: unknown;
        reputationOps?: unknown;
    };
}

const DEFAULT_OPTIONS: Record<string, string[]> = {
    ja: ['周囲を調べる', '慎重に進む', '別の行動を試す'],
    en: ['Search the area', 'Proceed carefully', 'Try something else'],
};

export function nextVscodeLmTurnIdFromEntries(entries: unknown): string {
    if (!Array.isArray(entries)) {
        return 'turn-1';
    }
    let maxTurn = 0;
    for (const entry of entries) {
        if (!entry || typeof entry !== 'object') { continue; }
        const id = (entry as { id?: unknown }).id;
        if (typeof id !== 'string') { continue; }
        const m = /^turn-(\d+)$/.exec(id);
        if (m) {
            maxTurn = Math.max(maxTurn, parseInt(m[1], 10));
        }
    }
    return `turn-${maxTurn + 1}`;
}

export interface DiceMarkerSubstitutionResult {
    text: string;
    diceLedger: DiceLedgerEntry[];
}

export function substituteDiceMarkersWithLedger(text: string): DiceMarkerSubstitutionResult {
    const diceLedger: DiceLedgerEntry[] = [];
    const substituted = text.replace(/\{\{DICE:(\d+)d(\d+)\}\}/gi, (_m, countStr, sidesStr) => {
        const count = Math.max(1, Math.min(100, parseInt(countStr, 10)));
        const sides = Math.max(2, Math.min(10000, parseInt(sidesStr, 10)));
        let total = 0;
        const rolls: number[] = [];
        for (let i = 0; i < count; i++) {
            const r = Math.floor(Math.random() * sides) + 1;
            rolls.push(r);
            total += r;
        }
        diceLedger.push({
            formula: `${count}d${sides}`,
            rolls,
            modifier: 0,
            total,
            reason: 'gm_dice_marker',
        });
        return count === 1 ? String(total) : `${total}[${rolls.join('+')}]`;
    });
    return { text: substituted, diceLedger };
}

export function substituteDiceMarkersSimple(text: string): string {
    return substituteDiceMarkersWithLedger(text).text;
}

export function extractVscodeLmJsonBlock(text: string): VscodeLmGmJson | null {
    const m = /```(?:json)?\s*(\{[\s\S]*?\})\s*```/i.exec(text);
    if (!m) {
        return null;
    }
    try {
        return JSON.parse(m[1]) as VscodeLmGmJson;
    } catch {
        return null;
    }
}

export function stripVscodeLmJsonBlock(text: string): string {
    return text.replace(/```(?:json)?\s*\{[\s\S]*?\}\s*```/gi, '').trim();
}

/** Merge LLM JSON into a projected game_state shape (entries included for diff only). */
export function mergeVscodeLmGameState(
    prev: Record<string, unknown>,
    llmJson: VscodeLmGmJson | null,
    narrative: string,
    turnId: string,
    locale: string
): Record<string, unknown> {
    const merged: Record<string, unknown> = {};

    if (llmJson) {
        const { entries: _e, profileUpdates: _p, narrativeMemoryProposals: _nm, narrativeMemory: _ignoredMemory, narrativeKnowledge: _ignoredKnowledge, narrativeKnowledgeProposals: _ignoredKnowledgeProposals,
            narrativeInitiative: _ignoredInitiative, initiative: _reportedInitiative,
            narrativeWorld: _ignoredWorld, area: _reportedArea, news: _reportedNews,
            narrativeKeepsakes: _ignoredKeepsakes, keepsake: _reportedKeepsake,
            narrativeTies: _ignoredTies, ties: _reportedTies,
            narrativeTechniques: _ignoredTechniques, technique: _reportedTechnique, narrativeFight: _ignoredFight, fight: _reportedFight, encounterOps: _encounterOps,
            elapsedWorldTurns: _elapsed, tradeOps: _trade, resolvedQuests: _quests,
            reputationOps: _reputation, turn_result: _turnResult, ...rest } = llmJson;
        Object.assign(merged, rest);
    }

    if (!('status' in merged) && prev.status) {
        merged.status = prev.status;
    } else if (merged.status && typeof merged.status === 'object' && prev.status && typeof prev.status === 'object') {
        merged.status = { ...(prev.status as object), ...(merged.status as object) };
    }

    for (const key of ['theme', 'bgm', 'mood', 'sfx', 'latestImage', 'background', 'sprite'] as const) {
        if (!(key in merged) && key in prev) {
            merged[key] = prev[key];
        }
    }

    let content = narrative;
    const entry0 = llmJson?.entries?.[0];
    if (entry0?.content) {
        content = entry0.content;
    }

    const entry: Record<string, unknown> = {
        id: turnId,
        role: 'gm',
        sender: entry0?.sender?.trim() || 'Game Master',
        content,
    };
    if (entry0?.imagePrompt) {
        entry.imagePrompt = entry0.imagePrompt;
    }
    if (entry0?.image) {
        entry.image = entry0.image;
    }
    merged.entries = [entry];

    if (!merged.options || !Array.isArray(merged.options) || merged.options.length === 0) {
        merged.options = prev.options ?? DEFAULT_OPTIONS[locale] ?? DEFAULT_OPTIONS['en'];
    }

    return merged;
}

export function buildVscodeLmTurnResult(params: {
    prev: Record<string, unknown>;
    llmJson: VscodeLmGmJson | null;
    narrative: string;
    turnId: string;
    locale: string;
    playerAction?: string;
    diceLedger?: DiceLedgerEntry[];
    triggeredLore?: string[];
    promptReceipt?: TurnResultPromptReceiptMeta;
}): TurnResult {
    const merged = mergeVscodeLmGameState(params.prev, params.llmJson, params.narrative, params.turnId, params.locale);
    const statePatch = buildStatePatchFromDiff(params.prev, merged);

    const entry0 = params.llmJson?.entries?.[0];
    let narration = params.narrative;
    if (entry0?.content) {
        narration = entry0.content;
    }

    const gmEntry: TurnResult['gmEntry'] = {};
    if (entry0?.imagePrompt) {
        gmEntry.imagePrompt = String(entry0.imagePrompt).slice(0, 2000);
    }
    if (entry0?.image) {
        gmEntry.image = String(entry0.image).slice(0, 500);
    }
    if (entry0?.sender?.trim()) {
        gmEntry.sender = entry0.sender.trim().slice(0, 120);
    }

    const media: NonNullable<TurnResult['media']> = {};
    for (const key of ['bgm', 'mood', 'sfx'] as const) {
        const val = merged[key];
        if (typeof val === 'string' && val.trim()) {
            media[key] = val;
        }
    }
    if (gmEntry.imagePrompt) {
        media.imagePrompt = gmEntry.imagePrompt;
    }

    const turnResult: TurnResult = {
        turnId: params.turnId,
        narration,
        statePatch,
        ...(params.playerAction ? { playerAction: params.playerAction } : {}),
        ...(params.diceLedger && params.diceLedger.length > 0 ? { diceLedger: params.diceLedger } : {}),
        ...(Object.keys(gmEntry).length > 0 ? { gmEntry } : {}),
        ...(Object.keys(media).length > 0 ? { media } : {}),
        ...(params.triggeredLore && params.triggeredLore.length > 0 ? { triggeredLore: params.triggeredLore } : {}),
    };

    // encounterOps is a turn command, never projected into game_state. Only
    // parser-approved start declarations may cross the provider boundary.
    const encounterOps = parseEncounterTurnOps(params.llmJson?.encounterOps);
    if (encounterOps.ok && encounterOps.ops.length > 0) {
        turnResult.encounterOps = encounterOps.ops;
    }

    // These are commands for the existing Accepted Turn pipeline, not fields
    // in game_state. Context instructions also use the turn_result wrapper;
    // accept that spelling without accepting model-supplied receipts/authority.
    const nested = params.llmJson?.turn_result;
    const command = (key: 'elapsedWorldTurns' | 'tradeOps' | 'resolvedQuests' | 'reputationOps'): unknown =>
        nested && typeof nested === 'object' && !Array.isArray(nested)
            && Object.prototype.hasOwnProperty.call(nested, key) ? nested[key] : params.llmJson?.[key];
    turnResult.elapsedWorldTurns = clampElapsedWorldTurns(command('elapsedWorldTurns'), 100);
    const tradeOps = parseTradeOps(command('tradeOps'));
    if (tradeOps.length) { turnResult.tradeOps = tradeOps; }
    const reputationOps = parseReputationOps(command('reputationOps'));
    if (reputationOps.length) { turnResult.reputationOps = reputationOps; }
    const resolvedQuests = command('resolvedQuests');
    if (Array.isArray(resolvedQuests)) {
        const resolved = resolvedQuests.filter((id): id is string =>
            typeof id === 'string' && isValidEventId(id)).slice(0, 20);
        if (resolved.length) { turnResult.resolvedQuests = [...new Set(resolved)]; }
    }

    const proposals = params.llmJson?.turn_result?.narrativeMemoryProposals ?? params.llmJson?.narrativeMemoryProposals;
    if (Array.isArray(proposals)) turnResult.narrativeMemoryProposals = proposals.slice(0, 8);
    const knowledgeProposals = params.llmJson?.turn_result?.narrativeKnowledgeProposals ?? params.llmJson?.narrativeKnowledgeProposals;
    if (Array.isArray(knowledgeProposals)) turnResult.narrativeKnowledgeProposals = knowledgeProposals.slice(0, 8);
    const initiative = params.llmJson?.turn_result?.initiative ?? params.llmJson?.initiative;
    if (initiative && typeof initiative === 'object') turnResult.initiative = initiative;
    const area = params.llmJson?.turn_result?.area ?? params.llmJson?.area;
    if (typeof area === 'string') turnResult.area = area;
    const news = params.llmJson?.turn_result?.news ?? params.llmJson?.news;
    if (news && typeof news === 'object') turnResult.news = news;
    const keepsake = params.llmJson?.turn_result?.keepsake ?? params.llmJson?.keepsake;
    if (keepsake && typeof keepsake === 'object') turnResult.keepsake = keepsake;
    const ties = params.llmJson?.turn_result?.ties ?? params.llmJson?.ties;
    if (Array.isArray(ties)) turnResult.ties = ties;
    const fight = params.llmJson?.turn_result?.fight ?? params.llmJson?.fight;
    if (fight && typeof fight === 'object') turnResult.fight = fight;
    const technique = params.llmJson?.turn_result?.technique ?? params.llmJson?.technique;
    if (technique && typeof technique === 'object') turnResult.technique = technique;
    return attachTurnResultPromptReceipt(turnResult, params.promptReceipt);
}
