// The relationship chart (1.96): the people the protagonist knows and what ties them, put together from what is already
// recorded. It is the player's own screen, and nothing on it tells of people or feelings they have not learned of. No vscode/fs.
import { narrativeEntries, type NarrativeRecord } from './narrativeMemoryCore';
import { evidenceText, reconcileNarrativeKnowledge } from './narrativeKnowledgeCore';
import type { InitiativeContext } from './narrativeInitiativeCore';
import { buildRecap, type RecapKind, type RecapRow } from './narrativeRecapCore';
import { knownPeople, personResolver, type KnownPerson, type PeopleContext, type PersonRef } from './narrativePeopleCore';
import { pairOf, reconcileNarrativeTies, type TieTone } from './narrativeTiesCore';

export const CHART_SIZE = 24;
const MAX_PEOPLE = 200;
const MAX_ROWS = 40;
const MAX_TOLD = 10;

export interface ChartRow {
    kind: RecapKind | 'secret';
    entryId: string;
    text: string;
    day?: number;
    status?: RecapRow['status'];
    private?: true;
    gone?: true;
}
export interface ChartPerson extends KnownPerson {
    /** Drawn. The others are in the list only. */
    drawn: boolean;
    hidden?: true;
    /** Newest first. */
    rows: ChartRow[];
    counts: { promise: number; secret: number; gift: number; contact: number };
    /** What the records say of them and the protagonist when nobody put it into words. */
    bond?: 'party' | 'promise' | 'secret' | 'gift';
}
export interface ChartTie {
    a: string;
    b: string;
    /** The words to show. Empty when the player took them away. */
    tie: string;
    tone?: TieTone;
    /** The words are the player's. */
    own?: true;
    changed?: true;
    /** The player took the words away. */
    removed?: true;
    private?: true;
    /** What the story told, newest first. */
    told: { tie: string; entryId: string; private?: true }[];
}
export interface Chart { people: ChartPerson[]; ties: ChartTie[] }

export function buildChart(state: Record<string, any>, ctx: PeopleContext, options: { history?: InitiativeContext['history']; locationOf?: ReadonlyMap<string, string> } = {}): Chart {
    const entries = narrativeEntries(state), at = new Map(entries.map((e, i) => [e.id, i])), resolve = personResolver(ctx);
    const doc = reconcileNarrativeTies(state.narrativeTies, entries);
    const people = new Map<string, KnownPerson>(knownPeople(state, ctx).map(p => [p.id, p]));
    const same = (p: PersonRef): PersonRef => resolve(p) ?? p;
    // Someone outside the registry may be known only from what was said about them.
    for (const t of doc.told) for (const end of [t.a, t.b].map(same)) {
        if (end.id.startsWith('name:') && !people.has(end.id)) people.set(end.id, { id: end.id, name: end.name, met: false, entryId: t.turnId });
    }

    const rows = new Map<string, ChartRow[]>([...people.keys()].map(id => [id, []]));
    for (const section of buildRecap(state, { npcNames: ctx.npcNames, history: options.history, locationOf: options.locationOf })) for (const row of section.rows) {
        row.people.forEach((name, i) => {
            const who = resolve({ id: row.ids?.[i], name });
            if (who) rows.get(who.id)?.push({ kind: row.kind, entryId: row.entryId, text: row.texts.join(' / '), ...(section.day === undefined ? {} : { day: section.day }),
                ...(row.status ? { status: row.status } : {}), ...(row.private ? { private: true as const } : {}), ...(row.gone ? { gone: true as const } : {}) });
        });
    }
    for (const u of reconcileNarrativeKnowledge(state.narrativeKnowledge, entries).utterances) {
        const who = u.scope === 'whisper' && u.speakerId === 'player' && u.targetId ? resolve({ id: u.targetId }) : undefined, index = at.get(u.entryId);
        if (who && index !== undefined) rows.get(who.id)?.push({ kind: 'secret', entryId: u.entryId, text: evidenceText(entries[index]).replace(/\s+/g, ' ').trim().slice(0, 160), private: true });
    }

    const hidden = new Set(doc.hidden.map(p => same(p).id));
    const all: ChartPerson[] = [...people.values()].sort((a, b) => (at.get(a.entryId ?? '') ?? 0) - (at.get(b.entryId ?? '') ?? 0)).map((p) => {
        const own = rows.get(p.id)!.map((r, i) => ({ r, i })).sort((a, b) => at.get(b.r.entryId)! - at.get(a.r.entryId)! || b.i - a.i).map(x => x.r);
        const count = (kind: ChartRow['kind']): number => own.filter(r => r.kind === kind).length;
        const open = own.filter(r => r.kind === 'promise' && r.status === 'open').length
            - own.filter(r => r.kind === 'promise' && r.status !== 'open').length;
        const counts = { promise: Math.max(0, open), secret: count('secret'), gift: count('keepsake'), contact: count('contact') };
        const bond = p.party ? 'party' : counts.promise ? 'promise' : counts.secret ? 'secret' : counts.gift ? 'gift' : undefined;
        return { ...p, drawn: false, ...(hidden.has(p.id) ? { hidden: true as const } : {}), rows: own.slice(0, MAX_ROWS), counts, ...(bond ? { bond } : {}) };
    });

    const ties = new Map<string, ChartTie>();
    const tieOf = (x: PersonRef, y: PersonRef): ChartTie | undefined => {
        const [a, b] = [same(x), same(y)].sort((p, q) => Number(q.id === 'player') - Number(p.id === 'player'));
        if (a.id === b.id || ![a, b].every(p => p.id === 'player' || people.has(p.id))) return undefined;
        const pair = pairOf(a, b, resolve);
        if (!ties.has(pair)) ties.set(pair, { a: a.id, b: b.id, tie: '', told: [] });
        return ties.get(pair);
    };
    for (const t of doc.told) {
        const tie = tieOf(t.a, t.b);
        if (!tie) continue;
        tie.told.unshift({ tie: t.tie, entryId: t.turnId, ...(t.private ? { private: true as const } : {}) });
        tie.tie = t.tie;
        if (t.private) tie.private = true; else delete tie.private;
    }
    for (const o of doc.own) {
        const tie = tieOf(o.a, o.b);
        if (!tie) continue;
        tie.changed = true;
        if (o.tone) tie.tone = o.tone;
        if (o.removed) { tie.tie = ''; tie.removed = true; delete tie.private; }
        else if (o.tie) { tie.tie = o.tie; tie.own = true; delete tie.private; }
    }
    for (const tie of ties.values()) tie.told = tie.told.slice(0, MAX_TOLD);

    // Those with the most behind them are drawn, the latest first among equals. Their places follow the order of meeting.
    const weight = (p: ChartPerson): number => (p.party ? 1000 : 0) + (p.met ? 100 : 0) + Math.min(99, p.rows.length + [...ties.values()].filter(t => t.a === p.id || t.b === p.id).length);
    const last = (p: ChartPerson): number => at.get(p.rows[0]?.entryId ?? p.entryId ?? '') ?? -1;
    for (const p of all.filter(p => !p.hidden).sort((a, b) => weight(b) - weight(a) || last(b) - last(a)).slice(0, CHART_SIZE)) p.drawn = true;
    const listed = new Set([...all.filter(p => p.drawn), ...all.filter(p => !p.drawn)].slice(0, MAX_PEOPLE));
    return { people: all.filter(p => listed.has(p)), ties: [...ties.values()] };
}
