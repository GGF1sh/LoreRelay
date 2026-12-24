import { createHash } from 'crypto';

type UtteranceScope = 'public' | 'thought' | 'whisper' | 'covert' | 'direction';

export interface NarrativeFact {
    id: string;
    subjectRef: string;
    content: string;
    visibility: 'limited' | 'gm';
    evidence: string;
    replacesId?: string;
}
export interface NarrativeBelief {
    id: string;
    factId: string;
    personId: string;
    belief: string;
    confidence: 'confirmed' | 'suspected' | 'mistaken';
    channel: 'experience' | 'witness' | 'told' | 'rumor' | 'guess';
    quote: string;
    quoteHash: string;
    anchorId: string;
    approval: 'accepted' | 'pending' | 'rejected';
    /** Was accepted, then its evidence changed. It still hides the version it replaced. */
    demoted?: true;
    replacesId?: string;
}
export interface KnowledgeUtterance {
    entryId: string;
    scope: UtteranceScope;
    speakerId: string;
    targetId?: string;
    participantIds: string[];
}
export interface NarrativeKnowledge {
    format: 1;
    facts: NarrativeFact[];
    beliefs: NarrativeBelief[];
    utterances: KnowledgeUtterance[];
}
type Entry = {
    id: string;
    content: string;
    role: string;
    excludedFromPrompt?: boolean;
    utterance?: {
        text?: unknown;
        scope?: unknown;
        speakerId?: unknown;
        targetId?: unknown;
        participantIds?: unknown;
    };
};
const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value) ?? '').digest('hex');
const text = (value: unknown, max = 500): string => typeof value === 'string' ? value.trim().slice(0, max) : '';
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const WEAK = /(ない|ません|できない|しない|だろうか|かしら|もし|仮に|と思う|とは限ら|don't|do not|cannot|can't|won't|if\b|what if|\?|？)/i;
/** A question or a supposition states nothing, whoever hears it. */
const UNSTATED = /(だろうか|かしら|もし|仮に|if\b|what if|\?|？)/i;
const CONFIDENCE = ['confirmed', 'suspected', 'mistaken'] as const;
const CHANNEL = ['experience', 'witness', 'told', 'rumor', 'guess'] as const;
const empty = (): NarrativeKnowledge => ({ format: 1, facts: [], beliefs: [], utterances: [] });

export function readNarrativeKnowledge(raw: unknown): { knowledge: NarrativeKnowledge; shouldPersist: boolean } {
    if (raw == null) return { knowledge: empty(), shouldPersist: false };
    const doc = object(raw);
    if (!Object.keys(doc).length) return { knowledge: empty(), shouldPersist: false };
    const facts: NarrativeFact[] = [];
    for (const value of (Array.isArray(doc.facts) ? doc.facts : []).slice(0, 2000)) {
        const fact = object(value);
        const content = text(fact.content);
        const id = text(fact.id, 100);
        if (!id || !content || (fact.visibility !== 'limited' && fact.visibility !== 'gm')) continue;
        facts.push({
            id, subjectRef: text(fact.subjectRef, 120), content, visibility: fact.visibility, evidence: text(fact.evidence),
            ...(text(fact.replacesId, 100) ? { replacesId: text(fact.replacesId, 100) } : {}),
        });
    }
    const beliefs: NarrativeBelief[] = [];
    for (const value of (Array.isArray(doc.beliefs) ? doc.beliefs : []).slice(0, 2000)) {
        const belief = object(value);
        if (!text(belief.id, 100) || !text(belief.factId, 100) || !text(belief.personId, 120) || !text(belief.belief)
            || !CONFIDENCE.includes(belief.confidence as typeof CONFIDENCE[number])
            || !CHANNEL.includes(belief.channel as typeof CHANNEL[number])
            || !/^[a-f0-9]{64}$/.test(String(belief.quoteHash || ''))
            || !['accepted', 'pending', 'rejected'].includes(String(belief.approval))) continue;
        beliefs.push({
            id: text(belief.id, 100), factId: text(belief.factId, 100), personId: text(belief.personId, 120),
            belief: text(belief.belief), confidence: belief.confidence as NarrativeBelief['confidence'],
            channel: belief.channel as NarrativeBelief['channel'], quote: text(belief.quote), quoteHash: String(belief.quoteHash),
            anchorId: text(belief.anchorId, 128), approval: belief.approval as NarrativeBelief['approval'],
            ...(belief.approval === 'pending' && belief.demoted === true ? { demoted: true as const } : {}),
            ...(text(belief.replacesId, 100) ? { replacesId: text(belief.replacesId, 100) } : {}),
        });
    }
    const utterances: KnowledgeUtterance[] = [];
    for (const value of (Array.isArray(doc.utterances) ? doc.utterances : []).slice(0, 2000)) {
        const row = object(value);
        if (!text(row.entryId, 128) || !['public', 'thought', 'whisper', 'covert', 'direction'].includes(String(row.scope))) continue;
        utterances.push({
            entryId: text(row.entryId, 128), scope: row.scope as UtteranceScope, speakerId: text(row.speakerId, 120) || 'player',
            ...(text(row.targetId, 120) ? { targetId: text(row.targetId, 120) } : {}),
            participantIds: Array.isArray(row.participantIds) ? row.participantIds.map(id => text(id, 120)).filter(Boolean).slice(0, 64) : [],
        });
    }
    return { knowledge: { format: 1, facts, beliefs, utterances }, shouldPersist: true };
}

const SECRET_SCOPES = new Set<UtteranceScope>(['thought', 'whisper', 'covert', 'direction']);

function hostUtterance(entry: Entry): KnowledgeUtterance | undefined {
    const raw = entry.utterance;
    if (!raw || typeof raw.scope !== 'string' || !SECRET_SCOPES.has(raw.scope as UtteranceScope)) return undefined;
    const targetId = text(raw.targetId, 120);
    return {
        entryId: entry.id,
        scope: raw.scope as UtteranceScope,
        speakerId: text(raw.speakerId, 120) || 'player',
        ...(targetId ? { targetId } : {}),
        participantIds: Array.isArray(raw.participantIds) ? raw.participantIds.map(id => text(id, 120)).filter(Boolean).slice(0, 64) : [],
    };
}

/**
 * The private exchange an entry belongs to. A GM reply has no envelope of its own, so it takes the one of the
 * player line it answers. A stage direction is not a secret between characters, so its reply stays public.
 */
export function exchangeUtterance(
    entries: readonly { id: string; role: string }[], byEntryId: ReadonlyMap<string, KnowledgeUtterance>, entryId: string,
): KnowledgeUtterance | undefined {
    const own = byEntryId.get(entryId);
    if (own) return own;
    let index = entries.findIndex(entry => entry.id === entryId);
    if (index < 0 || entries[index].role !== 'gm') return undefined;
    // More than one line can wait for the same reply. If any of them was private, the reply is.
    let answered: KnowledgeUtterance | undefined, nearest = true;
    for (index -= 1; index >= 0 && entries[index].role !== 'gm'; index -= 1) {
        if (entries[index].role !== 'user') continue;
        const line = byEntryId.get(entries[index].id);
        if (nearest || (line && line.scope !== 'public' && line.scope !== 'direction')) answered = line;
        nearest = false;
        if (answered && answered.scope !== 'public' && answered.scope !== 'direction') break;
    }
    return answered?.scope === 'direction' ? undefined : answered;
}

/** The player's own line. A non-public log stores the secret on the envelope, not in public content. */
export function evidenceText(entry: Entry): string {
    const uttered = hostUtterance(entry);
    const secret = uttered && typeof entry.utterance?.text === 'string' ? entry.utterance.text.trim() : '';
    return secret || entry.content;
}

function precedingUser(entries: Entry[], anchorId: string): Entry | undefined {
    const index = entries.findIndex(entry => entry.id === anchorId);
    const previous = index > 0 ? entries[index - 1] : undefined;
    return previous?.role === 'user' ? previous : undefined;
}

/** Host envelopes win for the same entry. Public speech stays out of this list. */
function mergeUtterances(entries: Entry[], stored: KnowledgeUtterance[]): KnowledgeUtterance[] {
    const storedById = new Map<string, KnowledgeUtterance>();
    for (const row of stored) {
        if (row.scope !== 'public' && row.entryId && !storedById.has(row.entryId)) storedById.set(row.entryId, row);
    }
    const merged: KnowledgeUtterance[] = [];
    for (const entry of entries) {
        const row = hostUtterance(entry) ?? storedById.get(entry.id);
        if (row) merged.push(row);
    }
    return merged.slice(0, 2000);
}

function quoteSupported(belief: NarrativeBelief, entries: Entry[], byId: Map<string, Entry>): boolean {
    if (!belief.quote || digest(belief.quote) !== belief.quoteHash) return false;
    const anchor = byId.get(belief.anchorId);
    if (!anchor || anchor.excludedFromPrompt) return false;
    const user = precedingUser(entries, belief.anchorId);
    if (user?.excludedFromPrompt) return false;
    return anchor.content.includes(belief.quote) || Boolean(user && evidenceText(user).includes(belief.quote));
}

/** Missing anchors drop that version only. Edited or hidden evidence returns to pending and is not republished. */
export function reconcileNarrativeKnowledge(raw: unknown, entries: Entry[]): NarrativeKnowledge {
    const { knowledge, shouldPersist } = readNarrativeKnowledge(raw);
    const source = shouldPersist ? knowledge : empty();
    const utterances = mergeUtterances(entries, source.utterances);
    if (!shouldPersist && utterances.length === 0) return empty();
    const byId = new Map(entries.map(entry => [entry.id, entry]));
    // A fact goes with its last belief. Facts that never had one are left alone.
    const kept = new Set(source.beliefs.filter(belief => byId.has(belief.anchorId)).map(belief => belief.factId));
    const undone = new Set(source.beliefs.map(belief => belief.factId).filter(id => !kept.has(id)));
    return {
        format: 1,
        facts: source.facts.filter(fact => !undone.has(fact.id)),
        beliefs: source.beliefs.flatMap(belief => {
            if (!byId.has(belief.anchorId)) return [];
            if (quoteSupported(belief, entries, byId)) return [belief];
            if (belief.approval === 'rejected') return [belief];
            return [{
                ...belief, approval: 'pending' as const,
                ...(belief.approval === 'accepted' || belief.demoted ? { demoted: true as const } : {}),
            }];
        }),
        utterances,
    };
}

export function activeBeliefs(knowledge: NarrativeKnowledge): NarrativeBelief[] {
    const latest = new Map<string, NarrativeBelief>();
    for (const belief of knowledge.beliefs) {
        if (belief.approval === 'accepted' || belief.demoted) latest.set(`${belief.personId}\n${belief.factId}`, belief);
    }
    return [...latest.values()].filter(belief => belief.approval === 'accepted');
}

const has = (names: Record<string, string>, id: string): boolean => Object.prototype.hasOwnProperty.call(names, id);

/** Whispers address "npc:<registry ID>" or a bare party ID. Another spelling or a unique name means the same person. */
export function knownPersonId(raw: string, npcNames: Record<string, string>, party: Record<string, string>): string {
    if (has(party, raw)) return raw;
    if (has(npcNames, raw)) return 'npc:' + raw;
    const bare = raw.replace(/^npc:/, '');
    if (has(party, bare) && !has(npcNames, bare)) return bare;
    const named = [...Object.keys(npcNames).filter(id => npcNames[id] === raw).map(id => 'npc:' + id),
        ...Object.keys(party).filter(id => party[id] === raw)];
    return named.length === 1 ? named[0] : raw;
}

export function applyNarrativeKnowledgeProposals(state: Record<string, unknown>, proposals: unknown, mode: 'auto' | 'review', turnId: string, playerAction: string,
    npcNames: Record<string, string> = {}, party: Record<string, string> = {}): NarrativeKnowledge | undefined {
    const prior = readNarrativeKnowledge(state.narrativeKnowledge);
    const entries = Array.isArray(state.entries) ? state.entries.filter((entry: any) => entry && typeof entry.id === 'string' && typeof entry.content === 'string') as Entry[] : [];
    const knowledge = reconcileNarrativeKnowledge(state.narrativeKnowledge, entries);
    const list = Array.isArray(proposals) ? proposals.slice(0, 8) : [];
    if (!prior.shouldPersist && list.length === 0 && knowledge.facts.length === 0 && knowledge.beliefs.length === 0 && knowledge.utterances.length === 0) return undefined;
    const gmIndex = entries.findIndex(entry => entry.id === turnId && entry.role === 'gm');
    const gm = gmIndex >= 0 ? entries[gmIndex] : undefined;
    const user = gmIndex > 0 && entries[gmIndex - 1].role === 'user' ? entries[gmIndex - 1] : undefined;
    const heard = user ? hostUtterance(user) : undefined;
    for (const raw of list) {
        const proposal = object(raw);
        const content = text(proposal.content);
        const quote = text(proposal.quote);
        const personId = knownPersonId(text(proposal.personId, 120), npcNames, party);
        if (!content || !quote || !personId || !gm) continue;
        if (!CONFIDENCE.includes(proposal.confidence as typeof CONFIDENCE[number])) continue;
        if (!CHANNEL.includes(proposal.channel as typeof CHANNEL[number])) continue;
        const source = proposal.sourceRole === 'user' ? user : proposal.sourceRole === 'gm' ? gm : undefined;
        const evidence = source && proposal.sourceRole === 'user' ? evidenceText(source) : source?.content;
        if (!source || source.excludedFromPrompt || !evidence?.includes(quote)) continue;
        if (proposal.confidence === 'confirmed' && proposal.channel === 'told' && source.role !== 'user') continue;
        // The player's private words are evidence only for the person who heard them.
        const isAudience = personId === 'player' || (heard?.scope === 'whisper' && personId === heard.targetId);
        if (heard && source === user && !isAudience) continue;
        const id = 'nk_' + digest([turnId, personId, content, quote]).slice(0, 32);
        if (knowledge.beliefs.some(belief => belief.id === id) || knowledge.beliefs.length >= 2000) continue;
        const factId = 'fact_' + digest([text(proposal.subjectRef, 120), content, ...(proposal.visibility === 'gm' ? ['gm'] : [])]).slice(0, 32);
        if (!knowledge.facts.some(fact => fact.id === factId)) {
            knowledge.facts.push({
                id: factId,
                subjectRef: text(proposal.subjectRef, 120),
                content,
                visibility: proposal.visibility === 'gm' ? 'gm' : 'limited',
                evidence: quote,
            });
        }
        // The host knows who heard private words. "Tell no one" is still something that person was told.
        // A suspicion or a mistake is labelled as one, so doubtful words do not weaken it.
        const weak = proposal.confidence === 'confirmed' && (heard?.scope === 'whisper' && source === user ? UNSTATED : WEAK).test(quote);
        // The narrator says that someone else noticed private words. Keep it, but do not use it as knowledge by itself.
        const overheard = heard !== undefined && heard.scope !== 'direction' && source === gm && !isAudience;
        knowledge.beliefs.push({
            id, factId, personId, belief: text(proposal.belief) || content,
            confidence: proposal.confidence as NarrativeBelief['confidence'],
            channel: proposal.channel as NarrativeBelief['channel'],
            quote, quoteHash: digest(quote), anchorId: gm.id,
            approval: mode === 'review' || weak || overheard || proposal.visibility === 'public' ? 'pending' : 'accepted',
        });
    }
    if (!prior.shouldPersist && knowledge.facts.length === 0 && knowledge.beliefs.length === 0 && knowledge.utterances.length === 0) return undefined;
    return knowledge;
}

/** Public surfaces and other companions receive no one else's limited belief. */
export function visibleBeliefs(knowledge: NarrativeKnowledge, viewerId: string | undefined, surface: 'public' | 'companion' | 'gm'): NarrativeBelief[] {
    if (surface === 'public') return [];
    const gmOnly = new Set(knowledge.facts.filter(fact => fact.visibility === 'gm').map(fact => fact.id));
    return activeBeliefs(knowledge)
        .filter(belief => surface === 'gm' || (belief.personId === viewerId && !gmOnly.has(belief.factId)));
}
export function projectKnowledge(knowledge: NarrativeKnowledge, viewerId: string | undefined, surface: 'public' | 'companion' | 'gm'): string[] {
    return visibleBeliefs(knowledge, viewerId, surface).map(belief => belief.belief);
}
