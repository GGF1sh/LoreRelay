// What people are to each other (1.96), as far as the protagonist has learned: the GM reports it, the host checks the
// words against the reply, and the player's own wording always wins. No feelings are worked out here. No vscode/fs, no AI call.
import { correctedSourceIds, mentionsName, narrativeEntries } from './narrativeMemoryCore';
import { evidenceText } from './narrativeKnowledgeCore';
import { looseText, type InitiativeContext } from './narrativeInitiativeCore';
import { openExchanges } from './narrativeWorldCore';
import { knownPeople, personResolver, type PeopleContext, type PersonRef } from './narrativePeopleCore';

export const TIE_TONES = ['family', 'warm', 'rival', 'work'] as const;
export type TieTone = typeof TIE_TONES[number];
/** One thing the story told about two people. */
export interface ToldTie {
    a: PersonRef;
    b: PersonRef;
    tie: string;
    quote: string;
    turnId: string;
    /** Came up in a whisper, a thought or a covert act. Never sent to the GM. */
    private?: true;
}
/** What the player made of a pair. Without words, the last told ones show. */
export interface OwnTie { a: PersonRef; b: PersonRef; tie?: string; tone?: TieTone; removed?: true }
export interface NarrativeTies { version: 1; told: ToldTie[]; own: OwnTie[]; hidden: PersonRef[] }

type State = Record<string, any>;
type Resolve = ReturnType<typeof personResolver>;
export interface TieContext { on: boolean; history?: InitiativeContext['history']; people?: PeopleContext }
const MAX_TOLD = 400;
const MAX_OWN = 400;
const MAX_HIDDEN = 200;
const MAX_REPORTS = 2;
const MAX_SENT = 3;

const line = (v: unknown, max: number): string => typeof v === 'string' ? v.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';
const list = (v: unknown): any[] => Array.isArray(v) ? v.filter(i => i && typeof i === 'object') : [];
const person = (v: any): PersonRef | undefined => line(v?.id, 120) ? { id: line(v.id, 120), name: line(v.name, 60) } : undefined;
/** The same for "Mina and Ren" and "Ren and Mina", also after one of them got a place in the registry. */
export const pairOf = (a: PersonRef, b: PersonRef, resolve: Resolve): string => [a, b].map(p => (resolve(p) ?? p).id).sort().join('\n');

export function readNarrativeTies(raw: unknown): NarrativeTies {
    const doc = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const told: ToldTie[] = [], own: OwnTie[] = [];
    for (const t of list(doc.told).slice(-MAX_TOLD)) {
        const a = person(t.a), b = person(t.b), tie = line(t.tie, 40), quote = line(t.quote, 200), turnId = line(t.turnId, 128);
        if (a && b && a.id !== b.id && tie && quote && turnId) told.push({ a, b, tie, quote, turnId, ...(t.private === true ? { private: true as const } : {}) });
    }
    for (const t of list(doc.own).slice(-MAX_OWN)) {
        const a = person(t.a), b = person(t.b), tie = line(t.tie, 40);
        if (a && b && a.id !== b.id) own.push({ a, b, ...(tie ? { tie } : {}), ...(TIE_TONES.includes(t.tone) ? { tone: t.tone as TieTone } : {}),
            ...(t.removed === true ? { removed: true as const } : {}) });
    }
    return { version: 1, told, own, hidden: list(doc.hidden).map(person).filter((p): p is PersonRef => Boolean(p)).slice(-MAX_HIDDEN) };
}

/** A told tie goes with its message. What the player wrote does not hang on one message. */
export function reconcileNarrativeTies(raw: unknown, entries: ReturnType<typeof narrativeEntries>): NarrativeTies {
    const doc = readNarrativeTies(raw), byId = new Map(entries.map(e => [e.id, e]));
    return { ...doc, told: doc.told.filter(t => { const e = byId.get(t.turnId); return e !== undefined && shows(evidenceText(e), t.quote); }) };
}
const shows = (said: string, quote: string): boolean => looseText(quote).length >= 2 && looseText(said).includes(looseText(quote));

/** Takes the reports of an accepted reply. Undefined when there is nothing to store. */
export function recordTieReport(before: State, after: State, report: unknown, turnId: string, ctx: TieContext): NarrativeTies | undefined {
    if (before.narrativeTies === undefined && (!ctx.on || !report)) return undefined;
    const entries = narrativeEntries(after), at = entries.findIndex(e => e.id === turnId && e.role === 'gm');
    const doc = reconcileNarrativeTies(before.narrativeTies, entries);
    if (ctx.on && at >= 0 && list(report).length > 0) {
        const people = ctx.people ?? {}, resolve = personResolver(people), reply = evidenceText(entries[at]);
        let from = at;
        while (from > 0 && entries[from - 1].role !== 'gm') from -= 1;
        const said = entries.slice(from, at + 1).map(evidenceText).join('\n');
        const known = new Set([...knownPeople(after, people), ...doc.told.flatMap(t => [t.a, t.b])].map(p => (resolve(p) ?? p).id));
        // A name the player has never read would give someone away, so it is not taken.
        const end = (raw: unknown): PersonRef | undefined => {
            const name = line(raw, 60), who = name ? resolve({ id: name, name }) : undefined;
            return who && (who.id === 'player' || known.has(who.id) || (who.id.startsWith('name:') && mentionsName(said, name))) ? who : undefined;
        };
        const isOpen = openExchanges(after, ctx.history), open = isOpen(turnId);
        // Someone outside the registry whose name only came up in private is kept from the GM, whatever it reports of them later.
        const openly = (p: PersonRef): boolean => {
            if (!p.id.startsWith('name:') || mentionsName(said, p.name)) return true;
            let asked: string[] = [];
            for (const e of entries.slice(0, from)) {
                asked.push(evidenceText(e));
                if (e.role !== 'gm') continue;
                if (asked.some(t => mentionsName(t, p.name)) && isOpen(e.id)) return true;
                asked = [];
            }
            return false;
        };
        for (const raw of list(report).slice(0, MAX_REPORTS)) {
            const a = end(raw.a), b = end(raw.b), tie = line(raw.tie, 40), quote = line(raw.quote, 200);
            if (!a || !b || a.id === b.id || !tie || !shows(reply, quote)) continue;
            const last = doc.told.filter(t => pairOf(t.a, t.b, resolve) === pairOf(a, b, resolve)).pop();
            if (last && looseText(last.tie) === looseText(tie)) continue;
            doc.told.push({ a, b, tie, quote, turnId, ...(open && openly(a) && openly(b) ? {} : { private: true as const }) });
        }
        while (doc.told.length > MAX_TOLD) {
            // Something the story has since replaced goes first.
            const old = doc.told.findIndex((t, i) => doc.told.some((u, j) => j > i && pairOf(t.a, t.b, resolve) === pairOf(u.a, u.b, resolve)));
            doc.told.splice(Math.max(0, old), 1);
        }
    }
    return before.narrativeTies === undefined && doc.told.length === 0 ? undefined : doc;
}

export type TieAction =
    | { action: 'tie'; a: string; b: string; tie?: unknown; tone?: unknown }
    | { action: 'untie'; a: string; b: string }
    | { action: 'retie'; a: string; b: string }
    | { action: 'hide'; id: string }
    | { action: 'show'; id: string };

/** What the player decided. `people` are those on the chart. An error names the text to show; the record is then unchanged. */
export function applyTieAction(state: State, request: TieAction, people: readonly PersonRef[], ctx: PeopleContext): { doc: NarrativeTies } | { error: 'missing' | 'tieRequired' | 'limit' } {
    const doc = reconcileNarrativeTies(state.narrativeTies, narrativeEntries(state)), resolve = personResolver(ctx);
    const find = (id: unknown): PersonRef | undefined => id === 'player' ? { id: 'player', name: '' } : people.find(p => p.id === id);
    const sameAs = (who: PersonRef) => (p: PersonRef): boolean => (resolve(p) ?? p).id === who.id;
    if (request.action === 'hide' || request.action === 'show') {
        const who = find(request.id);
        if (!who || who.id === 'player') return { error: 'missing' };
        const rest = doc.hidden.filter(p => !sameAs(who)(p));
        if (request.action === 'hide' && rest.length >= MAX_HIDDEN) return { error: 'limit' };
        return { doc: { ...doc, hidden: request.action === 'hide' ? [...rest, { id: who.id, name: who.name }] : rest } };
    }
    const a = find(request.a), b = find(request.b);
    if (!a || !b || a.id === b.id) return { error: 'missing' };
    const pair = pairOf(a, b, resolve), own = doc.own.filter(t => pairOf(t.a, t.b, resolve) !== pair);
    const last = doc.told.filter(t => pairOf(t.a, t.b, resolve) === pair).pop();
    if (request.action === 'retie') return { doc: { ...doc, own } };
    if (own.length >= MAX_OWN) return { error: 'limit' };
    const ends = { a: { id: a.id, name: a.name }, b: { id: b.id, name: b.name } };
    if (request.action === 'untie') return { doc: { ...doc, own: [...own, { ...ends, removed: true }] } };
    const tie = line(request.tie, 40), tone = TIE_TONES.find(t => t === request.tone);
    if (!tie && !last && !(tone && (a.id === 'player' || b.id === 'player'))) return { error: 'tieRequired' };
    const words = tie && tie !== last?.tie ? { tie } : {};
    if (!tone && !('tie' in words)) return { doc: { ...doc, own } };
    return { doc: { ...doc, own: [...own, { ...ends, ...words, ...(tone ? { tone } : {}) }] } };
}

export const TIE_REPORT_INSTRUCTION = `[Ties between people]
When this reply openly shows or tells the protagonist what two people are to each other, or that has changed, add turn_result.ties: up to 2 of {"a": name, "b": name, "tie": the relation in one to four words of the story's language (sisters, old friends, no longer on speaking terms), "quote": exact words of this reply that show it}. Use "player" for the protagonist. It names how they stand to each other from now on, never what just happened or was said: after a quarrel "estranged", not "told to leave". Only what the protagonist now knows from this reply: no hidden feelings, no guesses, nobody who merely meets or talks. Usually none.`;

/** Reminds the GM of ties between people who matter now. Nothing private, and nothing the player has reworded, removed or hidden. */
export function formatTiePrompt(state: State, playerAction: string, ctx: TieContext): string {
    if (!ctx.on) return '';
    const entries = narrativeEntries(state), doc = reconcileNarrativeTies(state.narrativeTies, entries), resolve = personResolver(ctx.people ?? {});
    const latest = new Map(doc.told.map(t => [pairOf(t.a, t.b, resolve), t]));
    for (const t of doc.own) if (t.tie || t.removed) latest.delete(pairOf(t.a, t.b, resolve));
    const hidden = new Set(doc.hidden.map(p => (resolve(p) ?? p).id)), corrected = correctedSourceIds(state), byId = new Map(entries.map(e => [e.id, e]));
    const isOpen = latest.size > 0 ? openExchanges(state, ctx.history) : () => false;
    const reply = [...entries].reverse().find(e => e.role === 'gm' && !e.excludedFromPrompt)?.content ?? '';
    const near = (p: PersonRef): number => p.id === 'player' ? 0 : mentionsName(playerAction, p.name) ? 2 : mentionsName(reply, p.name) ? 1 : 0;
    const lines = [...latest.values()].map((t, i) => ({ t, i, score: near(t.a) + near(t.b) }))
        .filter(({ t, score }) => score > 0 && !t.private && !corrected.has(t.turnId) && !byId.get(t.turnId)?.excludedFromPrompt
            && ![t.a, t.b].some(p => hidden.has((resolve(p) ?? p).id)) && isOpen(t.turnId))
        .sort((x, y) => y.score - x.score || y.i - x.i).slice(0, MAX_SENT)
        .map(({ t }) => `- ${[t.a, t.b].map(p => p.id === 'player' ? 'the protagonist' : p.name).join(' and ')}: ${t.tie}`);
    return [TIE_REPORT_INSTRUCTION, lines.length > 0 ? `[Known ties, as the protagonist learned them]\n${lines.join('\n')}` : ''].filter(Boolean).join('\n\n');
}
