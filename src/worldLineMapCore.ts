// The map of world lines and the comparison of two (1.97), made from what each line has recorded. No AI, nothing goes to
// the GM, and only what the protagonist knows in that line is told. No vscode/fs.
import { activeNarrativeRecords, projectProtagonistView, type NarrativeRecord } from './narrativeMemoryCore';
import { evidenceText } from './narrativeKnowledgeCore';
import { looseText } from './narrativeInitiativeCore';
import { reconcileNarrativeWorld } from './narrativeWorldCore';
import { reconcileNarrativeKeepsakes } from './narrativeKeepsakesCore';
import { buildRecap, type RecapRow, type RecapSection } from './narrativeRecapCore';
import { buildChart } from './narrativeChartCore';
import { knownPeople, personResolver, type PeopleContext } from './narrativePeopleCore';

export interface StoryMessage { id: string; role: string; content: string; editedAt?: string; [key: string]: unknown }
/** One line at its end, with the names and the party it has itself. */
export interface LineStory {
    id: string;
    /** The line it was started from. Decides only when two lines fit equally well. */
    parent?: string;
    state: Record<string, any>;
    messages: StoryMessage[];
    history: StoryMessage[];
    ctx: PeopleContext;
    chapters: { title: string; entryId: string }[];
}
export type PointKind = 'arrival' | 'meeting' | 'promise' | 'keepsake' | 'chapter';
export interface MapPoint { turn: number; entryId: string; marks: { kind: PointKind; text: string; status?: string; private?: true; gone?: true }[] }
export interface MapLine {
    id: string;
    /** The line it branches off, after this many replies. Absent for a story of its own. */
    from?: string;
    start: number;
    end: number;
    lastEntryId?: string;
    points: MapPoint[];
    now: { day?: number; area: string; turns: number };
}
export interface MapFork { turn: number; entryId: string; text: string }
export interface WorldMap { lines: MapLine[]; forks: MapFork[] }

const oneLine = (text: string, max: number): string => {
    const all = Array.from(text.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim());
    return all.length > max ? all.slice(0, max - 1).join('') + '…' : all.join('');
};
const HIDDEN = ['whisper', 'thought', 'covert'];
const isPrivate = (e: StoryMessage): boolean => HIDDEN.includes(String((e.utterance as { scope?: string } | undefined)?.scope ?? ''));

/**
 * How many messages two lines have in common. The words decide as well as the ID, which comes up again after an undo.
 * A message that was edited in one line since still counts as the same when the story goes on in common behind it.
 */
export function commonMessages(a: readonly StoryMessage[], b: readonly StoryMessage[]): number {
    const max = Math.min(a.length, b.length);
    let same = 0;
    for (let i = 0; i < max; i += 1) {
        if (a[i].id !== b[i].id) break;
        if (a[i].content === b[i].content) same = i + 1;
        else if (!a[i].editedAt && !b[i].editedAt) break;
    }
    return same;
}
/** Which reply a message belongs to, counted from 1. The player's line belongs to the reply that answers it. */
const replyNumbers = (messages: readonly StoryMessage[]): number[] => {
    let replies = 0;
    return messages.map((m) => { if (m.role !== 'gm') return replies + 1; replies += 1; return replies; });
};
const countReplies = (messages: readonly StoryMessage[], upTo: number): number => messages.slice(0, upTo).filter(m => m.role === 'gm').length;

const locations = (story: LineStory): Map<string, string> => new Map(story.history
    .filter(e => typeof (e.status as any)?.location === 'string').map(e => [e.id, (e.status as any).location.trim()]));
function whereNow(story: LineStory): MapLine['now'] {
    const mark = reconcileNarrativeWorld(story.state.narrativeWorld, story.messages).marks.pop();
    const area = mark?.area || (typeof story.state.status?.location === 'string' && story.state.status.location) || [...locations(story).values()].filter(Boolean).pop() || '';
    return { ...(mark ? { day: mark.day } : {}), area: oneLine(area, 40), turns: countReplies(story.messages, story.messages.length) };
}
/** Names as the player has read them in this line. */
function naming(story: LineStory): (id: string | undefined, name: string) => string {
    const resolve = personResolver(story.ctx), known = new Map(knownPeople(story.state, story.ctx).map(p => [p.id, p.name]));
    return (id, name) => { const who = resolve({ id, name }); return who ? known.get(who.id) ?? (who.id.startsWith('name:') ? who.name : '') : ''; };
}
const recapOf = (story: LineStory): RecapSection[] => buildRecap(story.state, { npcNames: story.ctx.npcNames, history: story.history as any, locationOf: locations(story) });

function pointsOf(story: LineStory, from: number): MapPoint[] {
    const at = new Map(story.messages.map((m, i) => [m.id, i])), turns = replyNumbers(story.messages), nameOf = naming(story);
    const points = new Map<number, MapPoint>();
    const add = (entryId: string | undefined, mark: MapPoint['marks'][number]): void => {
        const i = at.get(entryId ?? '');
        if (i === undefined || i < from) return;
        const turn = turns[i], point = points.get(turn) ?? { turn, entryId: entryId!, marks: [] };
        if (point.marks.length < 8) point.marks.push(mark);
        points.set(turn, point);
    };
    let area = '';
    for (const section of recapOf(story)) {
        if (section.area && looseText(section.area) !== looseText(area)) { area = section.area; add(section.entryId, { kind: 'arrival', text: oneLine(area, 24) }); }
        for (const row of section.rows) {
            if (row.kind !== 'meeting' && row.kind !== 'promise' && row.kind !== 'keepsake') continue;
            const text = row.kind === 'meeting' ? nameOf(row.ids?.[0], row.people[0] ?? '') : row.texts.join(' / ');
            if (text) add(row.entryId, { kind: row.kind, text: oneLine(text, 40), ...(row.status ? { status: row.status } : {}), ...(row.private ? { private: true as const } : {}), ...(row.gone ? { gone: true as const } : {}) });
        }
    }
    for (const c of story.chapters) add(c.entryId, { kind: 'chapter', text: oneLine(c.title, 40) });
    return [...points.values()].sort((a, b) => a.turn - b.turn);
}

/** Each line branches off the earlier one it has the most in common with. */
export function buildWorldMap(stories: readonly LineStory[]): WorldMap {
    const forks = new Map<string, MapFork>();
    const lines = stories.map((story, i): MapLine => {
        let best: LineStory | undefined, common = 0;
        for (const other of stories.slice(0, i)) {
            const n = commonMessages(other.messages, story.messages);
            if (n > common || (n === common && n > 0 && other.id === story.parent)) { best = other; common = n; }
        }
        const start = countReplies(story.messages, common), reply = [...story.messages.slice(0, common)].reverse().find(m => m.role === 'gm');
        if (best && reply) forks.set(reply.id + '\n' + start, { turn: start, entryId: reply.id, text: oneLine(evidenceText(reply as any), 28) });
        const now = whereNow(story), last = story.messages[story.messages.length - 1];
        return { id: story.id, ...(best && start > 0 ? { from: best.id } : {}), start: best ? start : 0, end: now.turns, ...(last ? { lastEntryId: last.id } : {}),
            points: pointsOf(story, best ? common : 0), now };
    });
    return { lines, forks: [...forks.values()].sort((a, b) => a.turn - b.turn) };
}

export interface CompareItem { text: string; kind?: string; status?: string; entryId?: string; private?: true; gone?: true }
export interface CompareRow { key: 'first' | 'promises' | 'people' | 'ties' | 'keepsakes' | 'events'; a: CompareItem[]; b: CompareItem[]; more?: [number, number] }
export interface Comparison { fork?: MapFork; rows: CompareRow[]; now: [MapLine['now'], MapLine['now']] }
const MAX_ITEMS = 12;

/** What became different after two lines parted. What is the same in both is left out, and nothing is judged. */
export function compareLines(a: LineStory, b: LineStory): Comparison {
    const common = commonMessages(a.messages, b.messages), pair = [a, b] as const;
    const reply = [...a.messages.slice(0, common)].reverse().find(m => m.role === 'gm');
    const rows: CompareRow[] = [];
    const put = (key: CompareRow['key'], sides: CompareItem[][]): void => {
        if (!sides[0].length && !sides[1].length) return;
        const more: [number, number] = [Math.max(0, sides[0].length - MAX_ITEMS), Math.max(0, sides[1].length - MAX_ITEMS)];
        rows.push({ key, a: sides[0].slice(-MAX_ITEMS), b: sides[1].slice(-MAX_ITEMS), ...(more[0] || more[1] ? { more } : {}) });
    };
    /** Only what the other line does not have in the same form. */
    const differing = <T>(lists: T[][], id: (x: T) => string, form: (x: T) => string): T[][] => lists.map((list, i) => {
        const other = new Map(lists[1 - i].map(x => [id(x), form(x)]));
        return list.filter(x => other.get(id(x)) !== form(x));
    });

    put('first', pair.map((s) => {
        const said = s.messages.slice(common).find(m => m.role === 'user');
        return said ? [{ text: oneLine(evidenceText(said as any), 80), entryId: said.id, ...(isPrivate(said) ? { private: true as const } : {}) }] : [];
    }));

    const names = pair.map(naming), recaps = pair.map(recapOf);
    const secret = pair.map((_, i) => new Set(recaps[i].flatMap(s => s.rows).filter(r => r.private).map(r => r.entryId)));
    const lock = (i: number, entryId: string): { private?: true } => secret[i].has(entryId) ? { private: true } : {};
    const promises = pair.map((s, i) => {
        const all = projectProtagonistView(s.state, { npcNames: s.ctx.npcNames }).records, byId = new Map(all.map(r => [r.id, r]));
        return activeNarrativeRecords({ format: 1, records: all }).filter(r => r.kind === 'promise').map((r) => {
            let first: NarrativeRecord = r;
            for (let n = 0; n < 100 && first.targetId && byId.has(first.targetId); n += 1) first = byId.get(first.targetId)!;
            const who = names[i](r.person.id, r.person.name);
            return { id: first.id, item: { text: oneLine((who ? who + ': ' : '') + r.content, 90), status: r.status, entryId: r.anchorId, ...lock(i, first.sourceId) } };
        });
    });
    put('promises', differing(promises, p => p.id, p => p.item.status + '\n' + p.item.text).map(l => l.map(p => p.item)));

    const charts = pair.map(s => buildChart(s.state, s.ctx, { history: s.history as any, locationOf: locations(s) }));
    const met = charts.map(c => c.people.filter(p => p.met && p.name && !p.hidden));
    put('people', differing(met, p => p.id, () => '').map(l => l.map(p => ({ text: p.name, ...(p.entryId ? { entryId: p.entryId } : {}) }))));
    const ties = charts.map((c) => {
        const name = (id: string): string => id === 'player' ? '' : c.people.find(p => p.id === id)?.name ?? '';
        return c.ties.filter(t => t.tie && name(t.b) && (t.a === 'player' || name(t.a)))
            .map(t => ({ id: t.a + '\n' + t.b, tie: t.tie, item: { text: `${[name(t.a), name(t.b)].filter(Boolean).join(' – ')}: ${t.tie}`, ...(t.told[0] && !t.own ? { entryId: t.told[0].entryId } : {}), ...(t.private ? { private: true as const } : {}) } }));
    });
    put('ties', differing(ties, t => t.id, t => t.tie).map(l => l.map(t => t.item)));

    const kept = pair.map((s, i) => reconcileNarrativeKeepsakes(s.state.narrativeKeepsakes, s.messages as any).items.filter(k => k.state === 'kept')
        .map(k => ({ id: k.id, item: { text: k.name, entryId: k.turnId, ...lock(i, k.turnId), ...(k.gone ? { gone: true as const } : {}) } })));
    put('keepsakes', differing(kept, k => k.id, k => String(k.item.gone)).map(l => l.map(k => k.item)));

    put('events', pair.map((s, i) => {
        const at = new Map(s.messages.map((m, n) => [m.id, n]));
        return recaps[i].flatMap(section => section.rows).filter((r: RecapRow) => ['memory', 'contact', 'rumor', 'change'].includes(r.kind) && (at.get(r.entryId) ?? -1) >= common)
            .map(r => ({ text: oneLine([r.people.map((n, k) => names[i](r.ids?.[k], n)).filter(Boolean).join('・'), r.texts.join(' / ')].filter(Boolean).join(': '), 100),
                kind: r.kind, entryId: r.entryId, ...(r.private ? { private: true as const } : {}) }));
    }));
    return { ...(reply ? { fork: { turn: countReplies(a.messages, common), entryId: reply.id, text: oneLine(evidenceText(reply as any), 80) } } : {}), rows, now: [whereNow(a), whereNow(b)] };
}
