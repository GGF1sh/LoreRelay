import { createHash } from 'crypto';
import {
    reconcileNarrativeKnowledge,
    activeBeliefs,
    knownPersonId,
    visibleBeliefs,
    evidenceText,
    exchangeUtterance,
    type NarrativeBelief,
    type KnowledgeUtterance,
} from './narrativeKnowledgeCore';

export interface NarrativePerson { id: string; name: string; npcId?: string }
export interface NarrativeRecord {
    id: string; person: NarrativePerson; kind: 'memory' | 'promise' | 'correction'; content: string;
    anchorId: string; anchorHash: string; sourceId: string; sourceHash: string; quote: string; role: 'gm' | 'user';
    origin: 'gm' | 'player'; approval: 'accepted' | 'pending' | 'rejected';
    status: 'open' | 'fulfilled' | 'broken' | 'cancelled';
    targetId?: string; due?: { clock: 'world'; value: number }; locationId?: string;
    needsIdentity?: boolean;
    /** Who gave the promise. Absent in records made before 1.93. */
    promisedBy?: 'player' | 'npc';
    /** Was accepted, then its evidence changed. It still hides the version it replaced. */
    demoted?: true;
}
export interface NarrativeMemory { format: 1; records: NarrativeRecord[] }
type Entry = Parameters<typeof evidenceText>[0];
const text = (v: unknown, max = 500): string => typeof v === 'string' ? v.trim().slice(0, max) : '';
const object = (v: unknown): Record<string, any> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : {};
export function narrativeDigest(v: unknown): string { return createHash('sha256').update(JSON.stringify(v) ?? '').digest('hex'); }
/** Hash of what was really said. A non-public line keeps its words on the envelope, not in content. */
export function narrativeEvidenceDigest(entry: Entry): string { return narrativeDigest(evidenceText(entry)); }
/** A scene of a fight shows moves again that were already made. It is no turn of the story, so nothing counts it as one. */
export const isFightScene = (id: string): boolean => id.startsWith('scene-');
export function narrativeEntries(state: Record<string, any>): Entry[] {
    return Array.isArray(state.entries) ? state.entries.filter((e: any) => e && typeof e.id === 'string' && typeof e.content === 'string') : [];
}
export function readNarrativeMemory(raw: unknown): NarrativeMemory {
    const doc = object(raw);
    const records: NarrativeRecord[] = [];
    for (const value of (Array.isArray(doc.records) ? doc.records : []).slice(0, 2000)) {
        const r = object(value), p = object(r.person);
        if (!text(r.id) || !text(p.id) || !text(p.name) || !text(r.content) || !text(r.sourceId)
            || !/^[a-f0-9]{64}$/.test(r.sourceHash) || !['memory', 'promise', 'correction'].includes(r.kind)
            || !['accepted', 'pending', 'rejected'].includes(r.approval) || !['gm', 'user'].includes(r.role)) continue;
        records.push({ id: text(r.id, 100), person: { id: text(p.id, 100), name: text(p.name, 100),
            ...(text(p.npcId, 64) ? { npcId: text(p.npcId, 64) } : {}) }, kind: r.kind,
            content: text(r.content), anchorId: text(r.anchorId || r.sourceId, 128), anchorHash: text(r.anchorHash || r.sourceHash, 64), sourceId: text(r.sourceId, 128), sourceHash: r.sourceHash,
            quote: text(r.quote), role: r.role, origin: r.origin === 'player' ? 'player' : 'gm',
            approval: r.approval, status: ['open', 'fulfilled', 'broken', 'cancelled'].includes(r.status) ? r.status : 'open',
            ...(text(r.targetId) ? { targetId: text(r.targetId, 100) } : {}),
            ...(r.due?.clock === 'world' && Number.isSafeInteger(r.due.value) && r.due.value >= 0
                ? { due: { clock: 'world', value: r.due.value } } : {}),
            ...(text(r.locationId) ? { locationId: text(r.locationId, 100) } : {}),
            ...(r.needsIdentity === true ? { needsIdentity: true } : {}),
            ...(r.promisedBy === 'player' || r.promisedBy === 'npc' ? { promisedBy: r.promisedBy } : {}),
            ...(r.approval === 'pending' && r.demoted === true ? { demoted: true as const } : {}) });
    }
    return { format: 1, records };
}
/** Missing source = undone. Changed source = review again; never hydrate stale prose. */
export function reconcileNarrativeMemory(raw: unknown, entries: Entry[]): NarrativeMemory {
    const byId = new Map(entries.map(e => [e.id, e]));
    return { format: 1, records: readNarrativeMemory(raw).records.filter(r => byId.has(r.sourceId) && (byId.has(r.anchorId) || r.origin === 'player')).map(row => {
        const source = byId.get(row.sourceId)!;
        // What the player wrote by hand about a surviving message outlives the turn during which they wrote it.
        const r = byId.has(row.anchorId) ? row : { ...row, anchorId: source.id, anchorHash: narrativeEvidenceDigest(source) };
        const changed = narrativeEvidenceDigest(source) !== r.sourceHash
            || narrativeEvidenceDigest(byId.get(r.anchorId)!) !== r.anchorHash || source.excludedFromPrompt;
        if (!changed || r.approval === 'rejected') return r;
        return { ...r, approval: 'pending' as const, ...(r.approval === 'accepted' || r.demoted ? { demoted: true as const } : {}) };
    }) };
}
export function activeNarrativeRecords(memory: NarrativeMemory): NarrativeRecord[] {
    const accepted = memory.records.filter(r => r.approval === 'accepted' && !r.needsIdentity);
    // An update waiting for review must not bring back the version it replaced.
    const superseded = new Set([...accepted, ...memory.records.filter(r => r.demoted)].flatMap(r => r.targetId ? [r.targetId] : []));
    return accepted.filter(r => !superseded.has(r.id));
}
/** Proposals carry evidence, not authority. Host assigns identity and source hashes. */
export function appendNarrativeProposals(state: Record<string, any>, proposals: unknown, mode: 'auto' | 'review',
    npcNames: Record<string, string>, turnId: string, playerAction: string, party: Record<string, string> = {}): NarrativeMemory {
    const entries = narrativeEntries(state);
    const memory = reconcileNarrativeMemory(state.narrativeMemory, entries);
    if (!Array.isArray(proposals)) return memory;
    const gm = entries.find(e => e.id === turnId && e.role === 'gm');
    const user = entries.slice(0, gm ? entries.indexOf(gm) : entries.length).reverse()
        .find(e => e.role === 'user');
    // The action sent to the GM may drop an option label or add a note and companion lines, but it still holds the player's words.
    // Bridges that report no action can only be trusted for the line directly before the reply.
    const said = user ? evidenceText(user).trim() : '', action = playerAction.trim();
    const answered = Boolean(gm && user && (action
        ? action.includes(said) || action.includes(said.replace(/^\d+\.\s*/, ''))
        : entries.indexOf(user) === entries.indexOf(gm) - 1));
    for (const [i, raw] of proposals.slice(0, 8).entries()) {
        const p = object(raw);
        if (!['memory', 'promise'].includes(p.kind) || !text(p.content) || !text(p.quote)) continue;
        const source = p.sourceRole === 'user' ? (answered ? user : undefined) : p.sourceRole === 'gm' ? gm : undefined;
        if (!gm || !source || source.excludedFromPrompt) continue;
        const evidence = evidenceText(source), scope = source.role === 'user' ? source.utterance?.scope ?? 'public' : 'public';
        // Nobody heard a thought, a covert act, or a stage direction, so no person can hold it as a shared memory.
        if (!evidence.includes(text(p.quote)) || (scope !== 'public' && scope !== 'whisper')) continue;
        if (p.kind === 'promise' && p.promisedBy !== 'npc' && source.role !== 'user') continue;
        const id = 'nm_' + narrativeDigest([turnId, evidence, i, p]).slice(0, 32);
        if (memory.records.some(r => r.id === id) || memory.records.length >= 2000) continue;
        const prior = typeof p.targetId === 'string' ? activeNarrativeRecords(memory).find(r => r.id === p.targetId && r.kind === 'promise') : undefined;
        if (p.targetId && !prior) continue;
        let person = prior?.person;
        if (!person && text(p.npcId) && Object.prototype.hasOwnProperty.call(npcNames, p.npcId))
            person = { id: 'npc:' + p.npcId, npcId: p.npcId, name: npcNames[p.npcId] };
        if (!person && text(p.personId)) person = memory.records.find(r => r.person.id === p.personId && !r.needsIdentity)?.person;
        if (!person) {
            const id = [p.npcId, p.personId, p.personName].map(v => knownPersonId(text(v, 100), npcNames, party)).find(v => Object.prototype.hasOwnProperty.call(party, v));
            if (id) person = { id, name: party[id] };
        }
        if (!person && !text(p.personName, 100)) continue;
        const sameName = !person && (memory.records.some(r => r.person.name === text(p.personName, 100))
            || Object.values(npcNames).includes(text(p.personName, 100)));
        person ??= { id: 'story:' + id, name: text(p.personName, 100) };
        // Only the person who heard a whisper can remember it.
        if (scope === 'whisper' && person.id !== source.utterance?.targetId) continue;
        // An update does not change whose promise it is.
        const promisedBy = prior ? prior.promisedBy : p.kind === 'promise' && (p.promisedBy === 'player' || p.promisedBy === 'npc') ? p.promisedBy : undefined;
        const due = object(p.due);
        // A numeric deadline requires an exact quoted deadline, rather than an inferred date.
        const hasDue = due.clock === 'world' && Number.isSafeInteger(due.value) && due.value >= 0
            && text(p.deadlineQuote) && evidence.includes(text(p.deadlineQuote));
        // The reply to a whisper names someone who was not addressed: the player decides whether that person really heard it.
        const whisper = user?.utterance?.scope === 'whisper' ? user.utterance : undefined;
        const uncertain = source === gm && whisper !== undefined && person.id !== whisper.targetId;
        memory.records.push({ id, person, kind: p.kind, content: text(p.content), anchorId: gm.id, anchorHash: narrativeEvidenceDigest(gm), sourceId: source.id,
            sourceHash: narrativeEvidenceDigest(source), quote: text(p.quote), role: source.role as 'gm' | 'user',
            origin: 'gm', approval: mode === 'review' || sameName || uncertain ? 'pending' : 'accepted',
            status: prior && ['fulfilled', 'broken', 'cancelled'].includes(p.status) ? p.status : 'open',
            ...(prior ? { targetId: prior.id } : {}), ...(hasDue ? { due: { clock: 'world', value: due.value } as const } : {}),
            ...(text(state.world?.currentLocationId) ? { locationId: state.world.currentLocationId } : {}),
            ...(sameName ? { needsIdentity: true } : {}),
            ...(promisedBy ? { promisedBy } : {}) });
    }
    return memory;
}
export type NarrativeViewerSurface = 'gm' | 'companion' | 'public';

export interface NarrativeSelectionOptions {
    hint?: string;
    playerAction?: string;
    maxChars: number;
    surface?: NarrativeViewerSurface;
    viewerId?: string;
    targetId?: string;
    lastSpeakerId?: string;
    sceneParticipantIds?: readonly string[];
    moved?: boolean;
    branchChanged?: boolean;
    maxItems?: number;
    npcNames?: Record<string, string>;
    npcLocations?: Record<string, string | undefined>;
    /** Travelling companions are always at the scene. */
    partyIds?: readonly string[];
    /** Names of people who are not in the NPC registry, by character ID. */
    characterNames?: Record<string, string>;
}

export interface NarrativeSelectedItem {
    id: string;
    category: 'correction' | 'belief' | 'promise' | 'memory';
    personId: string;
    personName: string;
    text: string;
    line: string;
    reserved?: boolean;
    score: number;
    recency: number;
    sourceId?: string;
}

export interface NarrativeExcludedItem {
    id: string;
    category: 'correction' | 'belief' | 'promise' | 'memory';
    reason: 'budget' | 'contradicted';
}

export interface NarrativeSelectionResult {
    surface: NarrativeViewerSurface;
    viewerId?: string;
    resolvedTargetIds: string[];
    targetResolution: 'explicit_target' | 'unique_name' | 'location_disambiguated' | 'last_speaker' | 'ambiguous' | 'none';
    selected: NarrativeSelectedItem[];
    excluded: NarrativeExcludedItem[];
    excludedSourceIds: Set<string>;
    /** Whether a person can take part in the coming scene. True when there is nothing to tell it by. */
    isPresent: (personId: string) => boolean;
    promptText: string;
}

export interface ProjectedProtagonistBelief {
    id: string;
    personId: string;
    personName: string;
    belief: string;
    channel: NarrativeBelief['channel'];
}

export interface ProjectedAuthorBelief extends ProjectedProtagonistBelief {
    factId: string;
    confidence: NarrativeBelief['confidence'];
    visibility: 'limited' | 'gm';
}

const CATEGORY_ORDER: Readonly<Record<NarrativeSelectedItem['category'], number>> = {
    correction: 0,
    belief: 1,
    promise: 2,
    memory: 3,
};

function isSameLocation(a: unknown, b: unknown): boolean {
    const la = text(a, 100);
    const lb = text(b, 100);
    return Boolean(la && lb && la === lb);
}

function extractQueryTokens(query: string): string[] {
    const raw = query.match(/[A-Za-z0-9_]{2,}|[\u3040-\u30ff\u3400-\u9fff]{2,}/g) ?? [];
    return [...new Set(raw.map(token => token.toLowerCase()))];
}

function countTokenHits(haystack: string, tokens: readonly string[]): number {
    if (!tokens.length || !haystack) return 0;
    const lower = haystack.toLowerCase();
    let hits = 0;
    for (const token of tokens) {
        if (lower.includes(token)) hits += 1;
    }
    return hits;
}

function isUtteranceAuthorized(
    utterance: KnowledgeUtterance | undefined,
    surface: NarrativeViewerSurface,
    viewerId: string | undefined,
): boolean {
    if (!utterance || utterance.scope === 'public') return true;
    if (surface === 'gm') return true;
    if (!viewerId) return false;
    return utterance.speakerId === viewerId || utterance.targetId === viewerId;
}

/** Says who shares a private exchange. It stands before the content, so cutting the text short can never keep the secret without it. */
export function privacyNote(utterance: KnowledgeUtterance | undefined, nameOf: (id: string) => string): string {
    if (utterance?.scope === 'whisper') {
        const people = [utterance.speakerId, utterance.targetId ?? ''].filter(Boolean)
            .map(id => id === 'player' ? 'the protagonist' : nameOf(id));
        return `; whispered: only ${people.join(' and ')} know this unless it was revealed later`;
    }
    if (utterance?.scope === 'thought') return "; recorded during the protagonist's private thought: nobody else knows the thought";
    if (utterance?.scope === 'covert') return '; recorded during a covert act: others know of the act only if it was discovered';
    return '';
}

/** A whisper nobody at the scene took part in. The protagonist's own thoughts and covert acts are never among them. */
function isAbsentWhisper(utterance: KnowledgeUtterance | undefined, isPresent: (personId: string) => boolean): boolean {
    if (utterance?.scope !== 'whisper') return false;
    const others = [utterance.speakerId, utterance.targetId ?? ''].filter(id => id && id !== 'player');
    return others.length > 0 && !others.some(isPresent);
}

/** Entries (the whisper and its reply) that the GM does not need for this scene and is not given. */
const KATAKANA = /[ァ-ヺー]/;
const LATIN = /[A-Za-z0-9\u00C0-\u024F]/;

/** Where text names this person, not a word or a longer known name around it: ミナ is not in スタミナ or ミナト. */
function namePositions(where: string, name: string, knownNames: readonly string[]): number[] {
    const found: number[] = [];
    if (!name) return found;
    const longer = knownNames.filter(other => other.length > name.length && other.includes(name));
    const joined = (a: string | undefined, b: string | undefined): boolean => Boolean(a && b)
        && [KATAKANA, LATIN].some(script => script.test(a!) && script.test(b!));
    for (let at = where.indexOf(name); at >= 0; at = where.indexOf(name, at + 1)) {
        const end = at + name.length;
        // A drawn-out call ("ミナー！") is still the name.
        const after = where[end] === 'ー' && !KATAKANA.test(where[end + 1] ?? '') ? undefined : where[end];
        if (joined(where[at - 1], name[0]) || joined(name[name.length - 1], after)) continue;
        const inLonger = longer.some(other => {
            for (let i = other.indexOf(name); i >= 0; i = other.indexOf(name, i + 1)) {
                if (at >= i && where.startsWith(other, at - i)) return true;
            }
            return false;
        });
        if (!inLonger) found.push(at);
    }
    return found;
}

export function mentionsName(where: string, name: string, knownNames: readonly string[] = []): boolean {
    return namePositions(where, name, knownNames).length > 0;
}

export function absentWhisperEntryIds(
    entries: readonly { id: string; role: string }[], utterances: readonly KnowledgeUtterance[], isPresent: (personId: string) => boolean,
): Set<string> {
    const byEntryId = new Map(utterances.map(u => [u.entryId, u]));
    const withheld = new Set<string>();
    let answers = false;
    for (const entry of entries) {
        if (entry.role !== 'user' && entry.role !== 'gm') continue;
        const own = byEntryId.get(entry.id);
        if (own ? isAbsentWhisper(own, isPresent) : entry.role === 'gm' && answers) withheld.add(entry.id);
        // More than one line can wait for the same reply. If any of them is withheld, the reply is.
        answers = entry.role === 'user' && (answers || withheld.has(entry.id));
    }
    return withheld;
}

/**
 * Shared speaker-aware selection for both gmPromptBuilder and narrativeMemoryCore.
 * Enforces authorization before ranking, reserves 1 slot for a relevant correction
 * and 1 slot for the target party's open promise within budget, never matches two
 * undefined locations, and never leaks unauthorized secret counts or text.
 */
export function selectNarrativeContext(
    state: Record<string, any>,
    options: NarrativeSelectionOptions,
): NarrativeSelectionResult {
    const surface: NarrativeViewerSurface = options.surface ?? 'gm';
    const viewerId = text(options.viewerId, 120) || undefined;
    const maxChars = Math.max(0, Number.isFinite(options.maxChars) ? Math.floor(options.maxChars) : 0);
    const maxItems = Math.max(1, Number.isFinite(options.maxItems) ? Math.floor(options.maxItems!) : 10);
    const entries = narrativeEntries(state);
    const entryIndex = new Map<string, number>(entries.map((entry, idx) => [entry.id, idx]));
    const memory = reconcileNarrativeMemory(state.narrativeMemory, entries);
    const allActiveRecords = activeNarrativeRecords(memory);
    const knowledge = reconcileNarrativeKnowledge(state.narrativeKnowledge, entries);
    const utteranceByEntryId = new Map<string, KnowledgeUtterance>(
        knowledge.utterances.map(u => [u.entryId, u]),
    );

    const knownNames = [...Object.values(options.npcNames ?? {}), ...Object.values(options.characterNames ?? {}),
        ...allActiveRecords.map(record => record.person.name)].filter(Boolean);
    const mentions = (where: string, name: string): boolean => mentionsName(where, name, knownNames);

    // 1. Authorization BEFORE ranking (zero leakage of unauthorized items or counts).
    const authorizedRecords = allActiveRecords.filter(record =>
        isUtteranceAuthorized(exchangeUtterance(entries, utteranceByEntryId, record.sourceId), surface, viewerId),
    );
    const authorizedBeliefs: NarrativeBelief[] = visibleBeliefs(knowledge, viewerId, surface);

    const currentLocationId = text(state.world?.currentLocationId, 100) || undefined;
    const personNames = new Map<string, string>();
    const personLocations = new Map<string, Set<string>>();
    const registerPerson = (id: string, name: string, loc?: string) => {
        if (!id) return;
        if (name && !personNames.has(id)) personNames.set(id, name);
        if (loc) {
            if (!personLocations.has(id)) personLocations.set(id, new Set());
            personLocations.get(id)!.add(loc);
        }
    };
    if (options.npcNames) {
        for (const [npcId, name] of Object.entries(options.npcNames)) {
            registerPerson('npc:' + npcId, text(name, 100), text(options.npcLocations?.[npcId], 100) || undefined);
        }
    }
    for (const record of authorizedRecords) {
        registerPerson(record.person.id, record.person.name, record.locationId);
    }

    // 2. Target resolution (explicit target -> unique name -> location/participant disambiguation -> same-scene last speaker).
    const query = (text(options.playerAction, 2000) || text(options.hint, 2000)).trim();
    const queryTokens = extractQueryTokens(query);
    // Who is meant is up to the player's words, not to the writing advice before them or the companions' remarks after them.
    const said = query.replace(/^\[Author's Note: [\s\S]*?\]\n/, '').replace(/\n\n\(AI Companions React\):\n[\s\S]*$/, '').trim();
    const sceneParticipants = (options.sceneParticipantIds ?? []).map(id => text(id, 120)).filter(Boolean);
    const explicitTargetId = text(options.targetId, 120) || /(?:^|\n)\[whisper:([^\]\n]{1,120})\]/.exec(query)?.[1] || undefined;
    let resolvedTargetIds: string[] = [];
    let targetResolution: NarrativeSelectionResult['targetResolution'] = 'none';

    const locationCompatible = (personId: string): boolean => {
        if (!currentLocationId) return true;
        const locs = personLocations.get(personId);
        return !locs || locs.size === 0 || locs.has(currentLocationId);
    };

    if (explicitTargetId) {
        resolvedTargetIds = [explicitTargetId];
        targetResolution = 'explicit_target';
    } else {
        const mentionedIds = [...personNames.entries()]
            .filter(([, name]) => mentions(said, name))
            .map(([id]) => id);
        if (mentionedIds.length === 0) {
            // Someone who was only whispered to has no record yet.
            mentionedIds.push(...Object.entries(options.characterNames ?? {})
                .filter(([id, name]) => !personNames.has('npc:' + id) && mentions(said, name)).map(([id]) => id));
        }
        if (mentionedIds.length === 1) {
            resolvedTargetIds = mentionedIds;
            targetResolution = 'unique_name';
        } else if (mentionedIds.length > 1) {
            let narrowed = sceneParticipants.length
                ? mentionedIds.filter(id => sceneParticipants.includes(id))
                : mentionedIds;
            if (narrowed.length > 1 && currentLocationId) {
                const atLoc = narrowed.filter(id => personLocations.get(id)?.has(currentLocationId));
                if (atLoc.length > 0) narrowed = atLoc;
            }
            if (narrowed.length === 1) {
                resolvedTargetIds = narrowed;
                targetResolution = 'location_disambiguated';
            } else {
                resolvedTargetIds = [];
                targetResolution = 'ambiguous';
            }
        } else if (!options.moved && !options.branchChanged) {
            // Name omitted / pronoun: use confirmed last speaker in the same scene; never guess across move/branch/multiple candidates.
            const explicitLast = text(options.lastSpeakerId, 120) || undefined;
            if (explicitLast && locationCompatible(explicitLast)) {
                resolvedTargetIds = [explicitLast];
                targetResolution = 'last_speaker';
            } else {
                // Only the exchange just finished counts. An older whisper says nothing about who is addressed now,
                // and a private thought or covert act has no addressee.
                const lastGm = [...entries].reverse().find(e => e.role === 'gm' && !e.excludedFromPrompt);
                const recent = lastGm ? exchangeUtterance(entries, utteranceByEntryId, lastGm.id) : undefined;
                const partner = recent?.scope === 'whisper' && isUtteranceAuthorized(recent, surface, viewerId)
                    ? [recent.targetId, recent.speakerId].find(id => id && id !== 'player') : undefined;
                if (partner && locationCompatible(partner)) {
                    resolvedTargetIds = [partner];
                    targetResolution = 'last_speaker';
                } else if (lastGm) {
                    const lastGmMatches = [...personNames.entries()]
                        .filter(([id, name]) => mentions(lastGm.content, name) && locationCompatible(id))
                        .map(([id]) => id);
                    if (lastGmMatches.length === 1) {
                        resolvedTargetIds = lastGmMatches;
                        targetResolution = 'last_speaker';
                    } else if (lastGmMatches.length > 1) {
                        targetResolution = 'ambiguous';
                    }
                }
            }
        }
    }

    // The registry says where people are. Someone it does not place is at the scene while the talk is about them.
    const bareId = (id: string): string => id.replace(/^npc:/, '');
    const party = new Set(options.partyIds ?? []);
    // Only the narration shows who is there. "I heard nothing from Mina" is talk about someone.
    const latestReply = ([...entries].reverse().find(e => e.role === 'gm' && !e.excludedFromPrompt)?.content ?? '')
        .replace(/「[^」]*」|『[^』]*』|“[^”]*”|"[^"\n]*"/g, ' ');
    const callsOut = (name: string): boolean => {
        const words = said.replace(/^[\s「『“"]+/, '');
        return Boolean(name) && words.startsWith(name) && /^\s*[、，,!！?？:：…]/.test(words.slice(name.length));
    };
    // "To Mina" or "to Mina's shop", unlike "about Mina".
    const goesTo = (name: string): boolean => {
        for (const at of namePositions(said, name, knownNames)) {
            if (/^(?:さん|ちゃん|くん|君|様|さま)?(?:(?:の(?:店|家|所|ところ|もと|元))?(?:に(?!つい|関|よる|よれ|よっ|とって)|へ)|と(?:話|相談|喋))/.test(said.slice(at + name.length))
                || /(?:\b(?:to|ask|tell|visit)\s+|[对對向问問找])$/i.test(said.slice(0, at))) return true;
        }
        return false;
    };
    const isPresent = (personId: string): boolean => {
        const id = bareId(personId);
        if (id === 'player' || party.has(id)) return true;
        // true/false = the registry knows; undefined = it does not.
        const placed = (who: string): boolean | undefined => {
            const place = text(options.npcLocations?.[who], 100);
            return place && currentLocationId ? place === currentLocationId : undefined;
        };
        const here = placed(id);
        const name = personNames.get(personId) ?? personNames.get('npc:' + id) ?? personNames.get(id)
            ?? (text(options.npcNames?.[id], 100) || text(options.characterNames?.[id], 100));
        const inLatestReply = mentions(latestReply, name);
        // "Ren, did Mina tell you?" names Mina, but speaks to Ren, who is here.
        const asksSomeoneHere = targetResolution !== 'explicit_target' && here !== true && !callsOut(name)
            && Object.entries({ ...options.characterNames, ...options.npcNames }).some(([other, otherName]) =>
                other !== id && otherName !== name && mentions(said, otherName)
                && (callsOut(otherName) || ((here === false || !inLatestReply) && (goesTo(otherName) || !goesTo(name))
                    && (party.has(other) || (placed(other) ?? mentions(latestReply, otherName))))));
        if (asksSomeoneHere) return false;
        // Of two people with one name, the one who is here is meant.
        if (targetResolution !== 'explicit_target' && here !== true && name
            && Object.entries({ ...options.characterNames, ...options.npcNames }).some(([other, otherName]) =>
                other !== id && otherName === name && (party.has(other) || placed(other) === true))) return false;
        if (resolvedTargetIds.some(target => bareId(target) === id)) return true;
        if (targetResolution !== 'explicit_target' && goesTo(name)) return true;
        return here ?? (!name || mentions(said, name) || inLatestReply);
    };
    const absentWhisper = (entryId: string): boolean => surface === 'gm'
        && isAbsentWhisper(exchangeUtterance(entries, utteranceByEntryId, entryId), isPresent);

    const isTargetPerson = (personId: string, personName: string): boolean => {
        if (resolvedTargetIds.length > 0) return resolvedTargetIds.includes(personId);
        if (targetResolution === 'ambiguous') return false;
        return mentions(said, personName);
    };

    // 3. Build scored candidate list from authorized records & beliefs.
    type Candidate = NarrativeSelectedItem & { isTarget: boolean; isOpenPromise: boolean };
    const candidates: Candidate[] = [];

    for (const r of authorizedRecords) {
        if (absentWhisper(r.sourceId)) continue;
        const isTarget = isTargetPerson(r.person.id, r.person.name);
        const locMatch = isSameLocation(r.locationId, currentLocationId);
        const contentHits = countTokenHits(r.content, queryTokens);
        const recency = entryIndex.get(r.anchorId) ?? entryIndex.get(r.sourceId) ?? 0;
        const isOpenPromise = r.kind === 'promise' && r.status === 'open';
        const score = (isTarget ? 40 : 0)
            + (locMatch ? 12 : 0)
            + Math.min(20, contentHits * 5)
            + (isOpenPromise ? 15 : 0);
        const line = surface === 'companion'
            ? `[${r.kind}; ${r.status}] ${r.person.name}: ${r.content}` + (r.due ? ` (world day ${r.due.value})` : '')
            : `[${r.kind}; ${r.id}; ${r.person.id}; ${r.status}${privacyNote(exchangeUtterance(entries, utteranceByEntryId, r.sourceId), id => personNames.get(id) ?? id)}] ${r.person.name}: ${r.content}`
                + (r.due ? ` (world day ${r.due.value})` : '');
        candidates.push({
            id: r.id,
            category: r.kind,
            personId: r.person.id,
            personName: r.person.name,
            text: r.content,
            line,
            score,
            recency,
            sourceId: r.sourceId,
            isTarget,
            isOpenPromise,
        });
    }

    for (const b of authorizedBeliefs) {
        if (absentWhisper(b.anchorId)) continue;
        const personName = personNames.get(b.personId) ?? b.personId;
        const isTarget = isTargetPerson(b.personId, personName) || (viewerId !== undefined && b.personId === viewerId);
        const contentHits = countTokenHits(b.belief, queryTokens);
        const recency = entryIndex.get(b.anchorId) ?? 0;
        const score = (isTarget ? 45 : 0) + Math.min(20, contentHits * 5) + (b.confidence === 'confirmed' ? 10 : 5);
        // Never expose "mistaken" label to the character themselves; GM/author surface sees confidence.
        const line = surface === 'companion'
            ? `[belief] ${b.belief}`
            : `[belief; ${b.personId}; ${b.confidence}] ${personName}: ${b.belief}`;
        candidates.push({
            id: b.id,
            category: 'belief',
            personId: b.personId,
            personName,
            text: b.belief,
            line,
            score,
            recency,
            sourceId: b.anchorId,
            isTarget,
            isOpenPromise: false,
        });
    }

    // 4. Budget packing: reserve 1 slot for best relevant correction & 1 slot for target open promise first.
    const header = surface === 'companion'
        ? '[Character memory & knowledge — only what this character knows]\n'
        : '[Player-approved corrections and narrative memories — canonical state takes precedence]\n';
    const beliefRuleLine = surface === 'gm'
        ? '[Speaker knowledge — only the named person holds each belief; unlisted characters treat it as unknown]'
        : '';

    const selectedIds = new Set<string>();
    const selected: NarrativeSelectedItem[] = [];
    let hasBelief = false;

    const currentLength = (extraLine: string, addingBelief: boolean): number => {
        const extraRule = (!hasBelief && addingBelief && beliefRuleLine) ? beliefRuleLine.length + 1 : 0;
        const existingLen = selected.reduce((sum, item) => sum + item.line.length + 1, 0);
        const ruleLen = (hasBelief && beliefRuleLine) ? beliefRuleLine.length + 1 : 0;
        return header.length + ruleLen + extraRule + existingLen + extraLine.length;
    };

    const tryAdd = (cand: Candidate, reserved = false): boolean => {
        if (selectedIds.has(cand.id) || selected.length >= maxItems) return false;
        const addingBelief = cand.category === 'belief';
        if (currentLength(cand.line, addingBelief) > maxChars) return false;
        selectedIds.add(cand.id);
        if (addingBelief) hasBelief = true;
        selected.push({
            id: cand.id,
            category: cand.category,
            personId: cand.personId,
            personName: cand.personName,
            text: cand.text,
            line: cand.line,
            ...(reserved ? { reserved: true } : {}),
            score: cand.score,
            recency: cand.recency,
            ...(cand.sourceId ? { sourceId: cand.sourceId } : {}),
        });
        return true;
    };

    const byScoreAndRecency = (a: Candidate, b: Candidate) => (b.score - a.score) || (b.recency - a.recency);

    // Reserve slot 1: best relevant correction.
    const bestCorrection = candidates.filter(c => c.category === 'correction').sort(byScoreAndRecency)[0];
    if (bestCorrection) tryAdd(bestCorrection, true);

    // Reserve slot 2: target party's open promise (or best open promise if target wasn't ambiguous).
    const openPromises = candidates.filter(c => c.isOpenPromise).sort((a, b) =>
        (Number(b.isTarget) - Number(a.isTarget)) || byScoreAndRecency(a, b),
    );
    const reservedPromise = openPromises.find(c => c.isTarget)
        ?? (targetResolution !== 'ambiguous' ? openPromises[0] : undefined);
    if (reservedPromise) tryAdd(reservedPromise, true);

    // Fill remaining budget by priority tier + relevance + recency.
    const tierWeight = (c: Candidate): number => {
        if (c.category === 'belief') return 35;
        if (c.category === 'correction') return 30;
        if (c.category === 'promise') return c.isOpenPromise ? 25 : 12;
        return 10;
    };
    const remaining = candidates
        .filter(c => !selectedIds.has(c.id))
        .sort((a, b) => {
            const rankA = (a.isTarget ? 100 : 0) + tierWeight(a) + a.score;
            const rankB = (b.isTarget ? 100 : 0) + tierWeight(b) + b.score;
            return (rankB - rankA) || (b.recency - a.recency);
        });

    const excluded: NarrativeExcludedItem[] = [];
    for (const cand of remaining) {
        if (!tryAdd(cand, false)) {
            excluded.push({ id: cand.id, category: cand.category, reason: 'budget' });
        }
    }

    // Order selected lines by canonical hierarchy: correction -> belief -> promise -> memory.
    selected.sort((a, b) =>
        (CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category])
        || (b.score - a.score)
        || (b.recency - a.recency),
    );

    // Contradicted old descriptions remain excluded even when a correction could not fit in budget.
    const excludedSourceIds = new Set<string>(
        authorizedRecords.filter(r => r.kind === 'correction').map(r => r.sourceId),
    );

    let promptText = '';
    if (selected.length > 0) {
        const bodyLines: string[] = [];
        if (hasBelief && beliefRuleLine) bodyLines.push(beliefRuleLine);
        for (const item of selected) bodyLines.push(item.line);
        promptText = header + bodyLines.join('\n');
    }

    return {
        surface,
        ...(viewerId ? { viewerId } : {}),
        resolvedTargetIds,
        targetResolution,
        selected,
        excluded,
        excludedSourceIds,
        isPresent,
        promptText,
    };
}

/**
 * Host-side projection for the character screen.
 * Protagonist view returns only records and beliefs the protagonist knows (0 other people's secrets,
 * 0 hidden counts, no "mistaken" flags). Author view requires prior host authorization.
 */
export function projectProtagonistView(
    state: Record<string, any>,
    options: { authorView?: boolean; npcNames?: Record<string, string> } = {},
): {
    records: NarrativeRecord[];
    knowledge: ProjectedProtagonistBelief[];
    authorKnowledge?: ProjectedAuthorBelief[];
} {
    const entries = narrativeEntries(state);
    const entryIndex = new Map<string, number>(entries.map((e, i) => [e.id, i]));
    const memory = reconcileNarrativeMemory(state.narrativeMemory, entries);
    const knowledge = reconcileNarrativeKnowledge(state.narrativeKnowledge, entries);
    const utteranceByEntryId = new Map<string, KnowledgeUtterance>(
        knowledge.utterances.map(u => [u.entryId, u]),
    );
    const factById = new Map(knowledge.facts.map(f => [f.id, f]));

    const personNames = new Map<string, string>();
    if (options.npcNames) {
        for (const [npcId, name] of Object.entries(options.npcNames)) {
            if (name) personNames.set('npc:' + npcId, name);
        }
    }
    for (const r of memory.records) {
        if (!personNames.has(r.person.id)) personNames.set(r.person.id, r.person.name);
    }

    const visibleRecords = options.authorView
        ? memory.records
        : memory.records.filter(r => isUtteranceAuthorized(exchangeUtterance(entries, utteranceByEntryId, r.sourceId), 'public', 'player'));

    const playerOwn = new Set(visibleBeliefs(knowledge, 'player', 'companion').map(b => b.id));
    const liveBeliefs = activeBeliefs(knowledge);

    const isPlayerToldUtterance = (belief: NarrativeBelief): boolean => {
        if (belief.channel !== 'told') return false;
        const fact = factById.get(belief.factId);
        if (fact?.visibility === 'gm') return false;
        const anchorIdx = entryIndex.get(belief.anchorId);
        return knowledge.utterances.some(u => {
            if (u.speakerId !== 'player' || u.targetId !== belief.personId) return false;
            if (u.entryId === belief.anchorId) return true;
            const uIdx = entryIndex.get(u.entryId);
            return anchorIdx !== undefined && uIdx !== undefined && uIdx <= anchorIdx && anchorIdx - uIdx <= 1;
        });
    };

    const protagonistKnowledge: ProjectedProtagonistBelief[] = [];
    for (const b of liveBeliefs) {
        const isOwn = b.personId === 'player' && playerOwn.has(b.id);
        const isSharedByPlayer = b.personId !== 'player' && isPlayerToldUtterance(b);
        if (!isOwn && !isSharedByPlayer) continue;
        protagonistKnowledge.push({
            id: b.id,
            personId: b.personId,
            personName: personNames.get(b.personId) ?? b.personId,
            belief: b.belief,
            channel: b.channel,
        });
    }

    if (!options.authorView) {
        return { records: visibleRecords, knowledge: protagonistKnowledge };
    }

    const authorKnowledge: ProjectedAuthorBelief[] = liveBeliefs.map(b => ({
        id: b.id,
        factId: b.factId,
        personId: b.personId,
        personName: personNames.get(b.personId) ?? b.personId,
        belief: b.belief,
        confidence: b.confidence,
        channel: b.channel,
        visibility: factById.get(b.factId)?.visibility ?? 'limited',
    }));

    return { records: visibleRecords, knowledge: protagonistKnowledge, authorKnowledge };
}

export function narrativePrompt(state: Record<string, any>, hint: string, maxChars: number): string {
    return selectNarrativeContext(state, { hint, playerAction: hint, maxChars, surface: 'gm' }).promptText;
}
export function correctedSourceIds(state: Record<string, any>): Set<string> {
    return new Set(activeNarrativeRecords(reconcileNarrativeMemory(state.narrativeMemory, narrativeEntries(state)))
        .filter(r => r.kind === 'correction').map(r => r.sourceId));
}
export const NARRATIVE_MEMORY_INSTRUCTION = `Optional turn_result.narrativeMemoryProposals: up to 8 objects {kind:"memory"|"promise", content, sourceRole:"user"|"gm", quote, npcId? (known registry ID), personId? (known story ID), personName?, promisedBy:"player"|"npc", targetId? (existing promise ID), status?:"fulfilled"|"broken"|"cancelled", due?:{clock:"world",value:number}, deadlineQuote?}. Quotes must be exact excerpts of this accepted exchange, not hidden notes. Never infer player agreement from an NPC request or a question. Record only explicit shared events or promises. Reuse known person IDs; do not merge namesakes. Rumor/belief remains attributed, never established fact. A deadline is not evidence of betrayal. Optional turn_result.narrativeKnowledgeProposals: up to 8 objects {personId:"npc:<registry ID>"|the ID inside a [whisper:ID] tag|"player", content (the fact), belief? (how that person understands it), confidence:"confirmed"|"suspected"|"mistaken", channel:"experience"|"witness"|"told"|"rumor"|"guess", sourceRole:"user"|"gm", quote, visibility?:"gm" (only you may know the fact)}. Add one when a person learns, suspects or misunderstands something others present may not know, above all when the player whispers a secret: quote the shortest part that states the fact. Never add one for a person who was not told and could not notice. These records never grant money, trust, items, movement, or time. Prefer saved canonical state, then authored corrections/Lorebook, then accepted memories, then old narration.`;
