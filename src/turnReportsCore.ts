// What a reply reports besides its own text, and how each report is taken from a GM's JSON (pure).

import type { TurnResult } from './types/TurnResult';

/** The reply itself, and what only the program may write. */
type NotAReport = 'turnId' | 'playerAction' | 'narration' | 'diceLedger' | 'statePatch' | 'media' | 'gmEntry' | 'triggeredLore'
    | 'promptReceipt' | 'metadata' | 'agentic' | 'beforeHash' | 'afterHash' | 'appliedAt';
export type ReportKey = Exclude<keyof TurnResult, NotAReport>;

/**
 * Which stage of the split-role GM a report is taken from, and from that one only, so that nothing counts twice.
 * The Referee decides what the mechanics do; the Narrator tells what its own words show.
 * A report added to TurnResult does not compile until it has a stage here.
 */
export const REPORTED_BY = {
    resolvedQuests: 'referee',
    cartographyReveal: 'referee',
    elapsedWorldTurns: 'referee',
    tradeOps: 'referee',
    npcAgencyOps: 'referee',
    domainOps: 'referee',
    discoveryOps: 'referee',
    encounterOps: 'referee',
    reputationOps: 'referee',
    relationshipOps: 'referee',
    campaignResourceOps: 'referee',
    settlementOps: 'referee',
    vehicleOps: 'referee',
    mobileBaseOps: 'referee',
    guildOps: 'referee',
    playerCharacter: 'referee',
    narrativeMemoryProposals: 'narrator',
    narrativeKnowledgeProposals: 'narrator',
    initiative: 'narrator',
    area: 'narrator',
    news: 'narrator',
    keepsake: 'narrator',
    ties: 'narrator',
    fight: 'narrator',
    technique: 'narrator',
} as const satisfies Record<ReportKey, 'referee' | 'narrator'>;

type By<S> = { [K in ReportKey]: typeof REPORTED_BY[K] extends S ? K : never }[ReportKey];
export type RefereeReport = By<'referee'>;
export type StoryReport = By<'narrator'>;
const keysOf = <S extends 'referee' | 'narrator'>(stage: S): By<S>[] => (Object.keys(REPORTED_BY) as ReportKey[]).filter(k => REPORTED_BY[k] === stage) as By<S>[];
export const REFEREE_REPORTS = keysOf('referee');
export const STORY_REPORTS = keysOf('narrator');

const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
/** A report may stand at the top level or inside turn_result, as the instructions spell it. */
export const reportOf = (doc: unknown, key: ReportKey): unknown => record(record(doc).turn_result)[key] ?? record(doc)[key];

const some = (v: unknown): unknown => v && typeof v === 'object' ? v : undefined;
const list = (v: unknown): unknown => Array.isArray(v) ? v : undefined;
const eight = (v: unknown): unknown => Array.isArray(v) ? v.slice(0, 8) : undefined;
const STORY_SHAPE: { readonly [K in StoryReport]: (v: unknown) => unknown } = {
    narrativeMemoryProposals: eight,
    narrativeKnowledgeProposals: eight,
    initiative: some,
    // Empty is an answer: on the road.
    area: v => typeof v === 'string' ? v : undefined,
    news: some,
    keepsake: some,
    ties: list,
    fight: some,
    technique: some,
};

/** The same way in for every GM. Whether a report is true and wanted is decided when the turn is stored. */
export function takeStoryReports(doc: unknown): Pick<TurnResult, StoryReport> {
    const out: Record<string, unknown> = {};
    for (const key of STORY_REPORTS) {
        const value = STORY_SHAPE[key](reportOf(doc, key));
        if (value !== undefined) out[key] = value;
    }
    return out as Pick<TurnResult, StoryReport>;
}
