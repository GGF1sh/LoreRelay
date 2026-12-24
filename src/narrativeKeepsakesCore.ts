// Objects worth remembering (1.95): the GM reports what the protagonist came to own, the host checks the words,
// and only the player decides what is kept. Kept objects have no effect on the rules. No vscode/fs, no AI call.
import { narrativeDigest, narrativeEntries } from './narrativeMemoryCore';
import { evidenceText } from './narrativeKnowledgeCore';
import { looseText, type InitiativeContext } from './narrativeInitiativeCore';
import { openExchanges, reconcileNarrativeWorld } from './narrativeWorldCore';

export interface Keepsake {
    id: string;
    name: string;
    from?: string;
    note?: string;
    /** A picture character. Shown when the message has no image. */
    icon?: string;
    state: 'offered' | 'kept' | 'declined';
    /** Place on the shelf, from 0. */
    shelf?: number;
    /** The protagonist no longer has it. The memory stays. */
    gone?: true;
    turnId: string;
    /** The words that showed it. */
    quote: string;
    origin: 'gm' | 'player';
    /** Came from a whisper, a thought or a covert act. Never sent to the GM. */
    private?: true;
}
export interface NarrativeKeepsakes { version: 1; items: Keepsake[]; shelfName?: string }

type State = Record<string, any>;
type History = InitiativeContext['history'];
export const MAX_KEPT = 200;
export const SHELF_SIZE = 12;
const MAX_OFFERS = 10;
const MAX_DECLINED = 50;
const MAX_MENTIONS = 3;

const line = (v: unknown, max: number): string => typeof v === 'string' ? v.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';
const sameName = (a: string, b: string): boolean => looseText(a) !== '' && looseText(a) === looseText(b);

export function readNarrativeKeepsakes(raw: unknown): NarrativeKeepsakes {
    const doc = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, any> : {};
    const items: Keepsake[] = [], ids = new Set<string>();
    for (const i of Array.isArray(doc.items) ? doc.items : []) {
        if (!i || typeof i !== 'object') continue;
        const id = line(i.id, 60), name = line(i.name, 60), turnId = line(i.turnId, 128);
        if (!id || !name || !turnId || ids.has(id) || !['offered', 'kept', 'declined'].includes(i.state)) continue;
        ids.add(id);
        items.push({ id, name, ...(line(i.from, 60) ? { from: line(i.from, 60) } : {}), ...(line(i.note, 300) ? { note: line(i.note, 300) } : {}),
            ...(line(i.icon, 16) ? { icon: line(i.icon, 16) } : {}), state: i.state,
            ...(i.state === 'kept' && !i.gone && Number.isSafeInteger(i.shelf) && i.shelf >= 0 ? { shelf: i.shelf } : {}),
            ...(i.gone === true ? { gone: true as const } : {}), turnId, quote: line(i.quote, 200),
            origin: i.origin === 'player' ? 'player' : 'gm', ...(i.private === true ? { private: true as const } : {}) });
    }
    onShelf(items).forEach((item, at) => { if (at < SHELF_SIZE) item.shelf = at; else delete item.shelf; });
    return { version: 1, items, ...(line(doc.shelfName, 40) ? { shelfName: line(doc.shelfName, 40) } : {}) };
}
const onShelf = (items: Keepsake[]): Keepsake[] => items.filter(i => i.shelf !== undefined).sort((a, b) => a.shelf! - b.shelf!);

/** An object goes with the message that told of it. What the player kept outlives an edit of that message. */
export function reconcileNarrativeKeepsakes(raw: unknown, entries: ReturnType<typeof narrativeEntries>): NarrativeKeepsakes {
    const doc = readNarrativeKeepsakes(raw), byId = new Map(entries.map(e => [e.id, e]));
    const items = doc.items.filter((i) => {
        const source = byId.get(i.turnId);
        return source && (i.state === 'kept' || shows(source, i.quote));
    });
    return readNarrativeKeepsakes({ ...doc, items });
}
const shows = (entry: Parameters<typeof evidenceText>[0], quote: string): boolean =>
    looseText(quote).length >= 2 && looseText(evidenceText(entry)).includes(looseText(quote));

/** Takes the report of an accepted reply as a question to the player. Undefined when there is nothing to store. */
export function recordKeepsakeReport(before: State, after: State, report: unknown, turnId: string, ctx: { on: boolean; history?: History }): NarrativeKeepsakes | undefined {
    if (before.narrativeKeepsakes === undefined && (!ctx.on || !report)) return undefined;
    const entries = narrativeEntries(after), reply = entries.find(e => e.id === turnId && e.role === 'gm');
    const doc = reconcileNarrativeKeepsakes(before.narrativeKeepsakes, entries);
    const raw = report && typeof report === 'object' && !Array.isArray(report) ? report as Record<string, unknown> : {};
    const name = line(raw.name, 60), quote = line(raw.quote, 200);
    const asked = (i: Keepsake): boolean => i.state !== 'kept' && sameName(i.name, name);
    if (!ctx.on || !reply || !name || !shows(reply, quote) || doc.items.some(asked))
        return before.narrativeKeepsakes === undefined ? undefined : doc;
    doc.items.push({ id: 'ks_' + narrativeDigest([turnId, name]).slice(0, 16), name, ...(line(raw.from, 60) ? { from: line(raw.from, 60) } : {}),
        state: 'offered', turnId, quote, origin: 'gm', ...(openExchanges(after, ctx.history)(turnId) ? {} : { private: true as const }) });
    return trimmed(doc);
}

/** Unanswered and refused offers do not pile up. What was kept is never dropped here. */
function trimmed(doc: NarrativeKeepsakes): NarrativeKeepsakes {
    const drop = new Set((['offered', 'declined'] as const).flatMap(state =>
        doc.items.filter(i => i.state === state).slice(0, state === 'offered' ? -MAX_OFFERS : -MAX_DECLINED).map(i => i.id)));
    return { ...doc, items: doc.items.filter(i => !drop.has(i.id)) };
}

export type KeepsakeAction =
    | { action: 'keep' | 'decline' | 'shelve' | 'unshelve' | 'earlier' | 'later' | 'gone' | 'back'; id: string }
    | { action: 'edit'; id: string; name?: unknown; from?: unknown; note?: unknown; icon?: unknown }
    | { action: 'add'; id: string; entryId: string; name: unknown }
    | { action: 'shelfName'; name: unknown };

/** What the player decided. An error names the text to show; the record is then unchanged. */
export function applyKeepsakeAction(state: State, request: KeepsakeAction, history?: History): { doc: NarrativeKeepsakes } | { error: 'limit' | 'shelfFull' | 'missing' | 'nameRequired' } {
    const entries = narrativeEntries(state), doc = reconcileNarrativeKeepsakes(state.narrativeKeepsakes, entries);
    const full = doc.items.filter(i => i.state === 'kept').length >= MAX_KEPT;
    if (request.action === 'shelfName') return { doc: readNarrativeKeepsakes({ ...doc, shelfName: line(request.name, 40) }) };
    if (request.action === 'add') {
        const source = entries.find(e => e.id === request.entryId), name = line(request.name, 60);
        if (!source) return { error: 'missing' };
        if (!name) return { error: 'nameRequired' };
        if (full) return { error: 'limit' };
        doc.items.push({ id: line(request.id, 60), name, state: 'kept', turnId: source.id, quote: line(evidenceText(source), 200), origin: 'player',
            ...(openExchanges(state, history)(source.id) ? {} : { private: true as const }) });
        return { doc: shelveNew(doc, doc.items[doc.items.length - 1]) };
    }
    const item = doc.items.find(i => i.id === request.id);
    if (!item) return { error: 'missing' };
    const shelf = onShelf(doc.items);
    switch (request.action) {
        case 'keep':
            if (item.state === 'kept') return { doc };
            if (full) return { error: 'limit' };
            item.state = 'kept';
            return { doc: shelveNew(doc, item) };
        case 'decline': item.state = 'declined'; delete item.shelf; return { doc: readNarrativeKeepsakes(trimmed(doc)) };
        case 'shelve':
            if (item.state !== 'kept' || item.gone || item.shelf !== undefined) return { doc };
            if (shelf.length >= SHELF_SIZE) return { error: 'shelfFull' };
            return { doc: shelveNew(doc, item) };
        case 'unshelve': delete item.shelf; break;
        case 'gone': item.gone = true; delete item.shelf; break;
        case 'back': delete item.gone; break;
        case 'earlier': case 'later': {
            const at = shelf.indexOf(item), other = shelf[at + (request.action === 'earlier' ? -1 : 1)];
            if (at >= 0 && other) [item.shelf, other.shelf] = [other.shelf, item.shelf];
            break;
        }
        case 'edit': {
            if (request.name !== undefined && !line(request.name, 60)) return { error: 'nameRequired' };
            Object.assign(item, Object.fromEntries((['name', 'from', 'note', 'icon'] as const).filter(k => request[k] !== undefined).map(k => [k, request[k]])));
            break;
        }
    }
    return { doc: readNarrativeKeepsakes(doc) };
}
function shelveNew(doc: NarrativeKeepsakes, item: Keepsake): NarrativeKeepsakes {
    const used = onShelf(doc.items).length;
    if (used < SHELF_SIZE) item.shelf = used;
    return readNarrativeKeepsakes(doc);
}

const ICONS: [RegExp, string][] = [
    [/風鈴|风铃|風鈴|wind ?chime/i, '🎐'], [/手紙|便り|信|letter|note/i, '✉️'], [/指輪|戒指|ring\b/i, '💍'], [/貝|贝|shell/i, '🐚'],
    [/剣|刀|短剣|剑|劍|sword|dagger|blade/i, '🗡️'], [/盾|shield/i, '🛡️'], [/鍵|钥匙|鑰匙|\bkey\b/i, '🔑'], [/写真|照片|相片|photo/i, '📷'],
    [/地図|海図|地图|地圖|\bmap\b|chart/i, '🗺️'], [/絵|画|畫|drawing|painting|picture|sketch/i, '🖼️'], [/人形|ぬいぐるみ|娃娃|玩偶|doll|toy/i, '🧸'],
    [/花|押し花|flower|rose/i, '🌸'], [/本|日記|手帳|书|書|book|diary|journal/i, '📖'], [/宝石|水晶|石|gem|crystal|stone/i, '💎'], [/羽|feather/i, '🪶'],
    [/角|牙|骨|爪|horn|fang|bone|claw/i, '🦴'], [/メダル|勲章|徽章|勋章|勳章|medal|badge/i, '🏅'], [/コイン|硬貨|硬币|硬幣|coin/i, '🪙'],
    [/笛|琴|オルゴール|音楽|flute|harp|music/i, '🎵'], [/首飾り|ペンダント|お守り|项链|項鍊|护身符|護身符|necklace|pendant|amulet|charm/i, '📿'], [/時計|钟|表|clock|watch/i, '🕰️'],
];
export const keepsakeIcon = (item: Pick<Keepsake, 'name' | 'icon'>): string => item.icon || ICONS.find(([words]) => words.test(item.name))?.[1] || '🎁';

/** Another kept object with the same name. Only a hint: two shells can be two shells. */
export const hasTwin = (doc: NarrativeKeepsakes, item: Keepsake): boolean =>
    doc.items.some(i => i !== item && i.state === 'kept' && sameName(i.name, item.name));

export const KEEPSAKE_REPORT_INSTRUCTION = `[Keepsakes]
When in this reply the protagonist comes to own an object worth remembering for its story (a gift, a token of a promise, a trophy, something found that means something), add turn_result.keepsake {"name": short noun, "from": who gave it or "", "quote": exact words of this reply that show the protagonist now has it}. Not for money, food, ordinary shopping, tools for a job, or things only seen, offered or lent. At most one, and usually none.`;

/** Ways a player may write the name: without the remark in brackets, and without what describes the thing. */
function shortNames(name: string): string[] {
    const bare = name.replace(/[（(［\[【].*$/, '').trim() || name;
    const noun = /^.*[いなの的](?=[\p{Script=Han}\p{Script=Katakana}ー]{2,}$)/u.exec(bare);
    return [bare, ...(noun ? [bare.slice(noun[0].length)] : [])];
}
function named(said: string, name: string): boolean {
    return shortNames(name).some(n => /^[\x20-\x7e]+$/.test(n)
        ? n.length >= 3 && new RegExp(`(?<![a-z0-9])${n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`).test(said.toLowerCase())
        : looseText(n).length >= 2 && looseText(said).includes(looseText(n)));
}

/** Reminds the GM of a kept object only when the player speaks of it. Nothing private, not even that it exists. */
export function formatKeepsakePrompt(state: State, playerAction: string, ctx: { on: boolean; history?: History }): string {
    const entries = narrativeEntries(state), doc = reconcileNarrativeKeepsakes(state.narrativeKeepsakes, entries);
    const spoken = doc.items.filter(i => i.state === 'kept' && !i.private && named(playerAction, i.name));
    const isOpen = spoken.length > 0 ? openExchanges(state, ctx.history) : () => false;
    const marks = spoken.length > 0 ? reconcileNarrativeWorld(state.narrativeWorld, entries).marks : [];
    const at = new Map(entries.map((e, i) => [e.id, i]));
    const lines = spoken.filter(i => isOpen(i.turnId)).slice(-MAX_MENTIONS).map((i) => {
        const day = marks.filter(m => at.get(m.turnId)! <= at.get(i.turnId)!).pop()?.day;
        const origin = [i.from ? `from ${i.from}` : '', day === undefined ? '' : `since day ${day}`].filter(Boolean).join(', ');
        return `- ${i.name}: the protagonist ${i.gone ? 'no longer has it' : 'has it'}${origin ? ` (${origin})` : ''}.`;
    });
    return [ctx.on ? KEEPSAKE_REPORT_INSTRUCTION : '', lines.length > 0 ? `[Kept objects]\n${lines.join('\n')}` : ''].filter(Boolean).join('\n\n');
}
