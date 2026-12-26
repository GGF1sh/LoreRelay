// Days, towns and what they carry (1.94): word of public events travels with the days, and a place left for a while
// has changed a little. The host counts and offers, the GM writes one or none, the host records. No vscode/fs, no dice.
import { correctedSourceIds, isFightScene, narrativeDigest, narrativeEntries, type NarrativeRecord } from './narrativeMemoryCore';
import { evidenceText, exchangeUtterance, reconcileNarrativeKnowledge } from './narrativeKnowledgeCore';
import {
    INITIATIVE_SPACING,
    isTravelOrPause,
    looseText,
    openScene,
    publicNarrativeRecords,
    reconcileNarrativeInitiative,
    repliesSinceEvent,
    type InitiativeContext,
    type InitiativeEvent,
} from './narrativeInitiativeCore';

/** The state of the clock and the map after a reply. Written only when the day or the area changed. */
export interface WorldMark {
    turnId: string;
    day: number;
    /** Town or area; empty on the road or when unknown. */
    area: string;
    /** World day of the simulation at that moment, when it runs. */
    worldDay?: number;
}
/** Something that happened in public and that people may talk about. */
export interface WorldNews {
    id: string;
    turnId: string;
    quote: string;
    content: string;
    size: 'small' | 'big';
    day: number;
    area: string;
}
export interface NarrativeWorld {
    version: 1;
    marks: WorldMark[];
    news: WorldNews[];
    /** What the marks dropped at the cap had shown. Gone when the last reply it covers is gone. */
    archive?: { until: string; seen: Record<string, number>; roads: [string, string, number][] };
}

export interface WorldPlace { id: string; name: string; regionId?: string }
export interface WorldEventLike { id: string; message: string; worldTurn: number; severity?: string; regionId?: string; locationId?: string }
export interface WorldTimeContext {
    on: boolean;
    /** Names, party, history and spacing, the same as for people who act first. Its level may be off. */
    people: InitiativeContext;
    worldDay?: number;
    places?: readonly WorldPlace[];
    regions?: readonly { id: string; connectedTo?: readonly string[] }[];
    events?: readonly WorldEventLike[];
}
export interface WorldCandidate {
    id: string;
    kind: 'rumor' | 'change';
    area: string;
    text: string;
    recordId?: string;
}

type State = Record<string, any>;
const MAX_MARKS = 400;
const MAX_NEWS = 100;
const MAX_AREA = 60;
const DAYS_PER_REGION = 3;
const UNKNOWN_ARRIVAL = 5;
const SMALL_NEWS = { reach: 3, days: 30 };
const BIG_NEWS_DAYS = 120;
export const MIN_DAYS_AWAY = 3;
/** The reply after the arrival and the one after that. */
const RETURN_REPLIES = 2;

const line = (v: unknown, max: number): string => typeof v === 'string' ? v.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';
const key = (area: string): string => area.normalize('NFKC').toLowerCase().replace(/[\s・･·「」『』"'’-]/g, '');
const same = (a: string, b: string): boolean => a !== '' && b !== '' && key(a) === key(b);
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const short = (v: string): string => narrativeDigest(v).slice(0, 8);

/** Said in the open or not, this was not meant for everyone. */
const HUSHED = /(?:誰|だれ|他人|人)に(?:も|は)(?:言|話|教え|内緒|秘密)|内緒|内密|秘密|口外|ここだけの話|黙ってい|伏せて|别告诉|別告訴|不要告诉|不要告訴|保密|秘而不宣|(?:別|别)說出去|别说出去|\b(?:secret(?:ly)?|between (?:us|you and me)|don'?t tell|do not tell|tell no ?(?:one|body)|keep (?:it|this) (?:quiet|to yourself)|confidential)\b/i;
const ASKS_NEWS = /噂|うわさ|ウワサ|風の便り|評判|世間話|(?:変わった|珍しい|面白い)(?:こと|話)|変わりは(?:ない|なかった)|何か(?:あった|起き|起こ)|传闻|傳聞|传言|傳言|流言|新鲜事|新鮮事|有什么消息|有什麼消息|\b(?:rumou?rs?|gossip|any news|what'?s new|heard anything|word around)\b/i;
const HEADS_FOR = /向か|戻|帰|行[くこきっ]|着[くいき]|到着|入る|訪|寄る|回到|返回|前往|去|回|抵达|抵達|\b(?:go|goes|return|head|back|arrive|visit|reach|travel|walk|ride|sail)\b/i;

/** Drops what the surviving messages no longer show. */
export function reconcileNarrativeWorld(raw: unknown, entries: readonly { id: string; role: string; content: string; excludedFromPrompt?: boolean }[]): NarrativeWorld {
    const doc = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, any> : {};
    const index = new Map(entries.map((e, i) => [e.id, i]));
    const isReply = (id: unknown): id is string => typeof id === 'string' && entries[index.get(id) ?? -1]?.role === 'gm';
    const marks: WorldMark[] = [];
    for (const m of Array.isArray(doc.marks) ? doc.marks.slice(-MAX_MARKS) : []) {
        if (!m || typeof m !== 'object' || !isReply(m.turnId) || !count(m.day)) continue;
        marks.push({ turnId: m.turnId, day: m.day, area: line(m.area, MAX_AREA), ...(count(m.worldDay) ? { worldDay: m.worldDay } : {}) });
    }
    const news: WorldNews[] = [];
    for (const n of Array.isArray(doc.news) ? doc.news.slice(-MAX_NEWS) : []) {
        if (!n || typeof n !== 'object' || !isReply(n.turnId) || !count(n.day)) continue;
        const item: WorldNews = { id: line(n.id, 40), turnId: n.turnId, quote: line(n.quote, 200), content: line(n.content, 200),
            size: n.size === 'big' ? 'big' : 'small', day: n.day, area: line(n.area, MAX_AREA) };
        if (item.id && item.content && sourceOf(entries, n.turnId, item.quote)) news.push(item);
    }
    const seen = doc.archive?.seen, roads = doc.archive?.roads;
    const archive = isReply(doc.archive?.until) && seen && typeof seen === 'object' && !Array.isArray(seen) ? {
        until: doc.archive.until as string,
        seen: Object.fromEntries(Object.entries(seen).filter(([a, d]) => line(a, MAX_AREA) && count(d))) as Record<string, number>,
        roads: (Array.isArray(roads) ? roads : []).filter((r: unknown): r is [string, string, number] =>
            Array.isArray(r) && Boolean(line(r[0], MAX_AREA) && line(r[1], MAX_AREA)) && count(r[2])).slice(0, 1000),
    } : undefined;
    return { version: 1, marks, news, ...(archive ? { archive } : {}) };
}

/** The reply, or the player's line it answers, that holds these words. */
function sourceOf<T extends { id: string; role: string; content: string; excludedFromPrompt?: boolean }>(
    entries: readonly T[], turnId: string, quote: string,
): T | undefined {
    if (looseText(quote).length < 2) return undefined;
    const at = entries.findIndex(e => e.id === turnId);
    let asked = at - 1;
    while (asked >= 0 && entries[asked].role !== 'user' && entries[asked].role !== 'gm') asked -= 1;
    return [entries[at], entries[asked]?.role === 'user' ? entries[asked] : undefined]
        .find((e): e is T => Boolean(e && !e.excludedFromPrompt && looseText(e.content).includes(looseText(quote))));
}

interface Stay { area: string; from: number; to: number; turnId: string }
/** Time spent in each place, in order. Nights on the road only pass the time. */
function stays(world: NarrativeWorld): Stay[] {
    const result: Stay[] = [];
    let road = false;
    for (const m of world.marks) {
        const last = result[result.length - 1];
        if (!m.area) { road = true; continue; }
        if (last && !road && same(last.area, m.area)) last.to = Math.max(last.to, m.day);
        else result.push({ area: m.area, from: m.day, to: m.day, turnId: m.turnId });
        road = false;
    }
    return result;
}

function roadsOf(world: NarrativeWorld): [string, string, number][] {
    const all = stays(world);
    return [...(world.archive?.roads ?? []), ...all.slice(1).flatMap((stay, i): [string, string, number][] =>
        same(all[i].area, stay.area) ? [] : [[all[i].area, stay.area, Math.max(0, stay.from - all[i].to)]])];
}

/** Days between two places: as travelled, else by the regions of the map, else unknown. */
export function daysBetween(world: NarrativeWorld, from: string, to: string, ctx: Pick<WorldTimeContext, 'places' | 'regions'>): number | undefined {
    if (!from || !to) return undefined;
    if (same(from, to)) return 0;
    const roads = roadsOf(world).map(([a, b, d]) => [key(a), key(b), d] as const);
    const best = new Map([[key(from), 0]]);
    const open = new Set(best.keys());
    while (open.size > 0) {
        const at = [...open].reduce((a, b) => best.get(b)! < best.get(a)! ? b : a);
        open.delete(at);
        if (at === key(to)) return best.get(at);
        for (const [a, b, d] of roads) {
            const next = a === at ? b : b === at ? a : undefined;
            if (next === undefined || best.get(at)! + d >= (best.get(next) ?? Infinity)) continue;
            best.set(next, best.get(at)! + d);
            open.add(next);
        }
    }
    const region = (area: string): string | undefined => ctx.places?.find(p => same(p.name, area))?.regionId;
    return regionDays(region(from), region(to), ctx.regions);
}

function regionDays(from: string | undefined, to: string | undefined, regions: WorldTimeContext['regions']): number | undefined {
    if (!from || !to || !regions) return undefined;
    if (from === to) return 1;
    let front = [from];
    const seen = new Set(front);
    for (let hops = 1; front.length > 0; hops++) {
        front = front.flatMap(id => regions.filter(r => !seen.has(r.id)
            && (r.connectedTo?.includes(id) || regions.find(x => x.id === id)?.connectedTo?.includes(r.id))).map(r => r.id));
        front.forEach(id => seen.add(id));
        if (seen.has(to)) return hops * DAYS_PER_REGION;
    }
    return undefined;
}

/** The own day count goes on with the simulation, and never runs backwards when the simulation is switched. */
function today(world: NarrativeWorld, worldDay: number | undefined): number {
    const last = world.marks[world.marks.length - 1];
    if (!last) return 1;
    return last.day + (worldDay !== undefined && last.worldDay !== undefined ? Math.max(0, worldDay - last.worldDay) : 0);
}
const placeOf = (state: State, ctx: WorldTimeContext): string => {
    const id = line(state.world?.currentLocationId, 100);
    return id ? line(ctx.places?.find(p => p.id === id)?.name, MAX_AREA) : '';
};
const areaNow = (world: NarrativeWorld, state: State, ctx: WorldTimeContext): string =>
    placeOf(state, ctx) || (world.marks[world.marks.length - 1]?.area ?? '');

export interface WorldTurnReport {
    area?: unknown;
    news?: unknown;
    elapsedDays: number;
    worldDayAfter?: number;
    playerAction?: string;
    /** The GM noted that someone learned something others do not know. */
    confided?: boolean;
}

/** Counts the days of an accepted reply, notes the town, and keeps a public event that people may talk about. */
export function recordWorldTurn(before: State, after: State, report: WorldTurnReport, turnId: string, ctx: WorldTimeContext): NarrativeWorld | undefined {
    const entries = narrativeEntries(after);
    if (!ctx.on) return before.narrativeWorld === undefined ? undefined : reconcileNarrativeWorld(before.narrativeWorld, entries);
    const kept = reconcileNarrativeWorld(before.narrativeWorld, entries.filter(e => e.id !== turnId));
    if (!entries.some(e => e.id === turnId && e.role === 'gm')) return kept;
    const last = kept.marks[kept.marks.length - 1];
    const known = [...stays(kept).map(s => s.area), ...Object.keys(kept.archive?.seen ?? {})];
    const reported = typeof report.area === 'string' ? line(report.area, MAX_AREA) : undefined;
    // The map knows better than the GM's words. Without either, nobody moved.
    const area = placeOf(after, ctx) || (reported === undefined ? last?.area ?? '' : known.find(a => same(a, reported)) ?? reported);
    const passed = ctx.worldDay !== undefined && report.worldDayAfter !== undefined
        ? Math.max(0, report.worldDayAfter - ctx.worldDay) : Math.max(0, Math.floor(report.elapsedDays));
    const day = today(kept, ctx.worldDay) + passed;
    if (!last || last.day !== day || last.area !== area)
        kept.marks.push({ turnId, day, area, ...(report.worldDayAfter !== undefined ? { worldDay: report.worldDayAfter } : {}) });
    const item = acceptNews(after, report, turnId, day, area || (last?.area ?? ''), ctx.people.history);
    if (item && !kept.news.some(n => looseText(n.content) === looseText(item.content))) kept.news.push(item);
    kept.news = kept.news.slice(-MAX_NEWS);
    return kept.marks.length > MAX_MARKS ? shorten(kept) : kept;
}

/** Old journeys become one line per place and road, so that a long adventure keeps its distances. */
function shorten(world: NarrativeWorld): NarrativeWorld {
    const old: NarrativeWorld = { ...world, marks: world.marks.slice(0, MAX_MARKS / 4) };
    const seen: Record<string, number> = { ...(world.archive?.seen ?? {}) };
    for (const stay of stays(old)) seen[Object.keys(seen).find(a => same(a, stay.area)) ?? stay.area] = stay.to;
    const roads = new Map<string, [string, string, number]>();
    for (const road of roadsOf(old)) {
        const id = [key(road[0]), key(road[1])].sort().join('|');
        if (road[2] < (roads.get(id)?.[2] ?? Infinity)) roads.set(id, road);
    }
    return { ...world, marks: world.marks.slice(MAX_MARKS / 4), archive: { until: old.marks[old.marks.length - 1].turnId, seen, roads: [...roads.values()].slice(-1000) } };
}

function acceptNews(after: State, report: WorldTurnReport, turnId: string, day: number, area: string, history: InitiativeContext['history']): WorldNews | undefined {
    if (!report.news || typeof report.news !== 'object' || Array.isArray(report.news) || report.confided) return undefined;
    const { content: rawContent, quote: rawQuote, size } = report.news as Record<string, unknown>;
    const content = line(rawContent, 200), quote = line(rawQuote, 200);
    const entries = narrativeEntries(after);
    const source = sourceOf(entries, turnId, quote);
    if (!content || !source || /^\s*\[(?:thought|covert|whisper:)/m.test(report.playerAction ?? '')) return undefined;
    if (!openExchanges(after, history)(turnId) || HUSHED.test([content, quote, report.playerAction ?? '', source.content].join('\n'))) return undefined;
    return { id: 'nw_' + narrativeDigest([turnId, content]).slice(0, 16), turnId, quote, content, size: size === 'big' ? 'big' : 'small', day, area };
}

/** Nothing about the exchange was whispered, thought or done in secret, neither in the save nor in the message log. */
export function openExchanges(state: State, history: InitiativeContext['history']): (turnId: string) => boolean {
    const logs = [narrativeEntries(state), narrativeEntries({ entries: history })].map(entries => ({ entries,
        uttered: new Map(reconcileNarrativeKnowledge(state.narrativeKnowledge, entries).utterances.map(u => [u.entryId, u])) }));
    const own = logs[0].entries;
    return (turnId) => {
        // The log may not have the reply yet, so the line it answers is looked up too.
        const asked: string[] = [];
        for (let at = own.findIndex(e => e.id === turnId) - 1; at >= 0 && own[at].role !== 'gm'; at -= 1) asked.push(own[at].id);
        return logs.every(({ entries, uttered }) => [exchangeUtterance(entries, uttered, turnId), ...asked.map(id => uttered.get(id))]
            .every(u => !u || u.scope === 'public' || u.scope === 'direction'));
    };
}

interface Heard { id: string; content: string; big: boolean; age: number; days: number | undefined; from: string }
const arrival = (days: number | undefined): number => days === undefined ? UNKNOWN_ARRIVAL : days === 0 ? 1 : Math.max(2, days * 2);

/** Everything people talk about somewhere, with its distance from here. */
function talkedAbout(state: State, world: NarrativeWorld, here: string, ctx: WorldTimeContext): Heard[] {
    const now = today(world, ctx.worldDay);
    const corrected = correctedSourceIds(state);
    const entries = narrativeEntries(state);
    const isOpen = world.news.length > 0 ? openExchanges(state, ctx.people.history) : () => true;
    const own = world.news.filter(n => !corrected.has(n.turnId) && !corrected.has(sourceOf(entries, n.turnId, n.quote)?.id ?? '')
        && isOpen(n.turnId))
        .map(n => ({ id: n.id, content: n.content, big: n.size === 'big', age: now - n.day, days: daysBetween(world, n.area, here, ctx), from: n.area }));
    const place = ctx.places?.find(p => same(p.name, here));
    const events = ctx.worldDay === undefined ? [] : (ctx.events ?? []).filter(e => e.regionId && (e.severity === 'warning' || e.severity === 'critical'))
        .map(e => ({ id: 'we_' + e.id, content: line(e.message, 200), big: e.severity === 'critical', age: ctx.worldDay! - e.worldTurn,
            days: e.locationId && e.locationId === place?.id ? 0 : regionDays(e.regionId, place?.regionId, ctx.regions),
            from: ctx.places?.find(p => p.id === e.locationId)?.name ?? '' }));
    return [...own, ...events].filter(n => n.content);
}
const hasArrived = (n: Heard): boolean => n.age >= arrival(n.days) && (n.big ? n.age <= BIG_NEWS_DAYS
    : n.age <= SMALL_NEWS.days && (n.days === undefined || n.days <= SMALL_NEWS.reach));

function rumors(state: State, world: NarrativeWorld, events: InitiativeEvent[], ctx: WorldTimeContext): WorldCandidate[] {
    const here = areaNow(world, state, ctx);
    if (!here) return [];
    const told = new Set(events.filter(e => e.kind === 'rumor' && same(e.area ?? '', here)).map(e => e.recordId));
    return talkedAbout(state, world, here, ctx).filter(n => hasArrived(n) && !told.has(n.id))
        .sort((a, b) => Number(b.big) - Number(a.big) || a.age - b.age || (a.id < b.id ? -1 : 1))
        .map((n) => {
            const twist = ['the numbers have grown', 'the day is wrong', 'the reason is wrong'][parseInt(short(n.id), 16) % 3];
            const version = n.days === 0 ? 'close to the facts, as neighbours saw it'
                : n.days === undefined || n.days <= 3 ? `mostly right, but ${twist}` : 'much exaggerated, and who did it has become vague';
            return { id: 'r-' + short(n.id + '|' + key(here)), kind: 'rumor' as const, area: here, recordId: n.id,
                text: `What really happened${n.from ? ` in ${n.from}` : ''} ${n.age} day(s) ago: ${n.content} — What people in ${here} say: ${version}` };
        });
}

interface Return { area: string; away: number; left: number }
/** The current stay, when it began with a return after some days and only just now. */
function returned(world: NarrativeWorld, state: State, events: InitiativeEvent[], maxReplies: number, ctx: WorldTimeContext): Return | undefined {
    const all = stays(world), stay = all[all.length - 1];
    if (!stay || !same(stay.area, areaNow(world, state, ctx)) || !world.marks[world.marks.length - 1]?.area) return undefined;
    const before = [...all.slice(0, -1).filter(s => same(s.area, stay.area)).map(s => s.to),
        ...Object.entries(world.archive?.seen ?? {}).filter(([a]) => same(a, stay.area)).map(([, d]) => d)];
    if (before.length === 0) return undefined;
    const left = Math.max(...before), replies = narrativeEntries(state).filter(e => e.role === 'gm' && !isFightScene(e.id)).map(e => e.id);
    const since = replies.slice(replies.indexOf(stay.turnId));
    if (stay.from - left < MIN_DAYS_AWAY || since.length > maxReplies || events.some(e => e.kind === 'change' && since.includes(e.turnId))) return undefined;
    return { area: stay.area, away: stay.from - left, left };
}

function changes(state: State, world: NarrativeWorld, back: Return, events: InitiativeEvent[], ctx: WorldTimeContext, limit: number): WorldCandidate[] {
    const entries = narrativeEntries(state), order = new Map(entries.map((e, i) => [e.id, i]));
    const areaAt = (turnId: string): string => {
        const at = order.get(turnId) ?? -1;
        return [...world.marks].reverse().find(m => (order.get(m.turnId) ?? Infinity) <= at)?.area ?? '';
    };
    const used = new Set(events.filter(e => e.kind === 'change').map(e => e.recordId));
    const now = today(world, ctx.worldDay);
    const grounds = [
        ...talkedAbout(state, world, back.area, ctx).filter(n => n.days === 0 && n.id.startsWith('nw_')).reverse()
            .map(n => ({ id: n.id, text: `what became of this: ${n.content}` })),
        ...publicNarrativeRecords(state, ctx.people).filter((r: NarrativeRecord) => !HUSHED.test(r.content + '\n' + r.quote) && same(areaAt(r.anchorId), back.area)).reverse()
            .map((r: NarrativeRecord) => ({ id: r.id, text: `something around this, not the people in it: ${line(r.content, 160)}` })),
        ...talkedAbout(state, world, back.area, ctx).filter(n => n.id.startsWith('we_') && (n.days ?? 9) <= 1 && now - n.age >= back.left)
            .map(n => ({ id: n.id, text: `what this left behind: ${n.content}` })),
    ].filter(g => !used.has(g.id)).slice(0, limit);
    const size = back.away >= 30 ? 'a clear change, such as finished building work, an apprentice now working alone, or a shop under a new owner'
        : back.away >= 10 ? 'a noticeable change, such as repairs that are done, seasonal work that has begun, or a new hand in a shop' : '';
    const small = 'a small change, such as different goods, traces of the weather, a new notice, or other regulars';
    const options = [...grounds.map(g => ({ recordId: g.id as string | undefined, text: `${size || small}. Grounds: ${g.text}` })), { recordId: undefined, text: `${small}. No grounds needed: time has passed` }];
    return options.map(o => ({ id: 'c-' + short(key(back.area) + '|' + back.left + '|' + (o.recordId ?? '')), kind: 'change' as const, area: back.area,
        ...(o.recordId ? { recordId: o.recordId } : {}), text: `${back.area}, about ${back.away} days after the protagonist left: ${o.text}` }));
}

/** A town the player heads for now, left long enough ago. The reply that arrives there can already show the change. */
function headedBack(world: NarrativeWorld, said: string, state: State, ctx: WorldTimeContext): Return | undefined {
    if (!HEADS_FOR.test(said)) return undefined;
    const here = areaNow(world, state, ctx), words = key(said);
    const seen = new Map<string, Return>();
    const note = (area: string, left: number): void => {
        if (same(area, here) || !words.includes(key(area))) return;
        const away = today(world, ctx.worldDay) - left + (daysBetween(world, here, area, ctx) ?? 0);
        if (left >= (seen.get(key(area))?.left ?? -1)) seen.set(key(area), { area, away, left });
    };
    for (const [area, left] of Object.entries(world.archive?.seen ?? {})) note(area, left);
    for (const stay of stays(world)) note(stay.area, stay.to);
    return [...seen.values()].filter(r => r.away >= MIN_DAYS_AWAY).sort((a, b) => key(b.area).length - key(a.area).length)[0];
}

export interface WorldOffer {
    candidates: WorldCandidate[];
    /** Goes before people who act first: a return, or the player asked for news. */
    first: boolean;
    asked: boolean;
}

/** At most one kind of thing. A return comes first, news on request next, other talk waits for a pause. */
export function offerWorld(state: State, playerAction: string, ctx: WorldTimeContext, everything = false): WorldOffer {
    const none: WorldOffer = { candidates: [], first: false, asked: false };
    const said = ctx.on ? openScene(state, playerAction) : undefined;
    if (!said) return none;
    const entries = narrativeEntries(state);
    const world = reconcileNarrativeWorld(state.narrativeWorld, entries);
    const events = reconcileNarrativeInitiative(state.narrativeInitiative, entries).events;
    const asked = ASKS_NEWS.test(said);
    if (!asked) {
        const back = headedBack(world, said, state, ctx) ?? returned(world, state, events, RETURN_REPLIES, ctx);
        if (back) return { candidates: changes(state, world, back, events, ctx, everything ? Infinity : 2), first: true, asked };
    }
    const talk = rumors(state, world, events, ctx), some = (n: number): WorldCandidate[] => everything ? talk : talk.slice(0, n);
    if (asked) return { candidates: some(3), first: talk.length > 0, asked };
    return isTravelOrPause(said) && rested(state, ctx) ? { candidates: some(1), first: false, asked } : none;
}
const rested = (state: State, ctx: WorldTimeContext): boolean =>
    repliesSinceEvent(state) >= INITIATIVE_SPACING[ctx.people.level === 'off' ? 'subtle' : ctx.people.level].any;

/** The event a report stands for, judged by the state before the reply and by where the reply really ended. */
export function resolveWorldReport(before: State, after: State, id: string, turnId: string, playerAction: string, ctx: WorldTimeContext): Omit<InitiativeEvent, 'turnId' | 'quote'> | undefined {
    if (!ctx.on || !/^[rc]-/.test(id)) return undefined;
    const old: State = { ...before, entries: narrativeEntries(before).filter(e => e.id !== turnId) };
    // The prompt also reads the message log, so its short list may differ. Any candidate it could have named counts.
    const found = offerWorld(old, playerAction, ctx, true).candidates.find(c => c.id === id);
    if (!found) return undefined;
    if (found.kind === 'change') {
        const entries = narrativeEntries(after);
        const back = returned(reconcileNarrativeWorld(after.narrativeWorld, entries), after,
            reconcileNarrativeInitiative(before.narrativeInitiative, entries).events, RETURN_REPLIES + 1, ctx);
        if (!back || !same(back.area, found.area)) return undefined;
    }
    return { kind: found.kind, area: found.area, ...(found.recordId ? { recordId: found.recordId } : {}) };
}

/** What the simulation and the map files know, in the shape used here. */
export function worldSources(
    worldState: { worldTurn: number; recentChanges?: readonly WorldEventLike[] } | undefined,
    forge: { geography: { regions: readonly { id: string; connectedTo?: readonly string[] }[]; locations: readonly { id: string; name: string; regionId?: string }[] } } | undefined,
): Pick<WorldTimeContext, 'worldDay' | 'events' | 'places' | 'regions'> {
    return { worldDay: worldState?.worldTurn, events: worldState?.recentChanges, places: forge?.geography.locations, regions: forge?.geography.regions };
}

/** The clock and the map for the GM, and what it is asked to report. Present in every prompt while the setting is on. */
export function formatWorldTime(state: State, ctx: WorldTimeContext): string {
    if (!ctx.on) return '';
    const entries = narrativeEntries(state), world = reconcileNarrativeWorld(state.narrativeWorld, entries);
    const here = areaNow(world, state, ctx), mapped = placeOf(state, ctx) !== '';
    const names = [...new Map([...Object.keys(world.archive?.seen ?? {}), ...stays(world).map(s => s.area)].map(a => [key(a), a])).values()].slice(-12);
    const seenChanges = reconcileNarrativeInitiative(state.narrativeInitiative, entries).events
        .filter(e => e.kind === 'change' && same(e.area ?? '', here)).slice(-3);
    const unheard = here ? talkedAbout(state, world, here, ctx).filter(n => n.id.startsWith('we_') && n.age < arrival(n.days)).slice(0, 3) : [];
    return [
        '[Where and when]',
        `Now: day ${ctx.worldDay ?? today(world, undefined)}, ${here ? `in ${here}` : world.marks.length > 0 ? 'on the road' : 'area not recorded yet'}.`,
        'Set turn_result.elapsedWorldTurns to the whole days that pass in this reply, 0 within the same day.',
        ...(mapped ? [] : [`Set turn_result.area to the town or area where the protagonist is when the reply ends.${names.length > 0 ? ` Visited so far: ${names.join(', ')}.` : ''} `
            + 'Reuse the exact name only for the very same place; another town gets its own name, even when the names are alike. A shop or a street is part of its town. On the road between areas use "".']),
        'When something happens in public that people would still talk about days later, add turn_result.news {"content":"<one plain sentence of what really happened>","quote":"<exact short excerpt that shows it>","size":"small"|"big"}. '
            + 'Most replies have none. Only what any stranger there could see or hear; never a private talk, a hidden act, a feeling, or a matter someone wants kept quiet.',
        ...(seenChanges.length > 0 ? [`Changed in ${here} since the first visit, and still so: ${seenChanges.map(e => `"${e.quote}"`).join(' / ')}. Do not contradict it, and do not describe it again unless the player looks there.`] : []),
        ...(unheard.length > 0 ? [`Known to you, but nobody in ${here} has heard of it yet: ${unheard.map(n => n.content).join(' / ')}`] : []),
    ].join('\n');
}

export function formatWorldOffer(offer: WorldOffer): string {
    if (offer.candidates.length === 0) return '';
    const report = 'If you used one, add turn_result.initiative {"id":"<id above>","quote":"<exact short excerpt of your reply that shows it>"}. Otherwise leave it out.';
    const options = offer.candidates.map(c => `- ${c.id}: ${c.text}`);
    if (offer.candidates[0].kind === 'change') return [
        `[A place after some time]`,
        `If the protagonist is in ${offer.candidates[0].area} in this reply, let them notice exactly one of these in passing, in a sentence or two. If they do not get there, leave it out.`,
        ...options,
        'It is background, not an incident, and not their fault. No named person dies, marries, moves away, vanishes or changes character; no town falls and no ruler changes. It changes no money, items, trust or world day. Never hint at whispered or private matters.',
        report,
    ].join('\n');
    return [
        '[Talk of the town]',
        offer.asked ? 'The player asks for news. Let the person asked pass on one of these, if such a person would have heard it; otherwise they know nothing new.'
            : 'Carry out the player\'s action first. Then let the protagonist overhear exactly one of these, in a sentence or two. Leave it out when nobody is around or the scene speaks against it.',
        ...options,
        'People tell it as they heard it, in their own words. It is only talk: what really happened stays as recorded, and nobody present is recognised, praised, blamed or hunted because of it. It changes no money, items, trust or reputation. Never hint at whispered or private matters.',
        report,
    ].join('\n');
}
