// People who act first (1.93): the host offers what could happen, the GM picks one or none,
// and the host records what the reply really contains. No vscode/fs, no dice, no extra AI call.
import {
    activeNarrativeRecords,
    isFightScene,
    mentionsName,
    narrativeDigest,
    narrativeEntries,
    reconcileNarrativeMemory,
    type NarrativeRecord,
} from './narrativeMemoryCore';
import type { InitiativeLevel } from './protagonistControlCore';
import { evidenceText, exchangeUtterance, reconcileNarrativeKnowledge } from './narrativeKnowledgeCore';

/** Counted in GM replies: between any two events, and until the same person comes again. */
export const INITIATIVE_SPACING: Readonly<Record<Exclude<InitiativeLevel, 'off'>, { any: number; person: number }>> = {
    subtle: { any: 12, person: 30 },
    normal: { any: 7, person: 18 },
    frequent: { any: 4, person: 10 },
};
/** A promise made a moment ago needs no reminder yet. */
const MIN_RECORD_AGE = 4;
/** Whoever was in the last exchanges is still part of the scene. */
const RECENT_ENTRIES = 6;
const MAX_CONTACTS = 3;
const MAX_EVENTS = 200;
const DUE_SOON_DAYS = 2;

export type InitiativeTopic = 'memory' | 'recent' | 'each_other' | 'daily';
export interface InitiativeEvent {
    turnId: string;
    /** The last two are offered by narrativeWorldCore and share this list. */
    kind: 'contact' | 'talk' | 'rumor' | 'change';
    /** The words of the reply that showed it. When they are gone from the reply, so is the event. */
    quote: string;
    personId?: string;
    recordId?: string;
    topic?: InitiativeTopic;
    /** This reminder came because the deadline was near. */
    due?: true;
    /** Where a rumor was heard or a change was seen. */
    area?: string;
}
export interface NarrativeInitiative { version: 1; events: InitiativeEvent[] }

export interface InitiativeContext {
    level: InitiativeLevel;
    npcNames: Record<string, string>;
    npcLocations?: Record<string, string | undefined>;
    /** Companions, without the characters the human plays. */
    companions: Record<string, string>;
    /** Characters the human plays. */
    playerIds: readonly string[];
    /** Companions who may not speak on their own. */
    mutedIds?: readonly string[];
    companionTalk?: boolean;
    worldDay?: number;
    /** The message log: replies carry their status there, and it may know of a whisper that the save has lost. */
    history?: readonly { id: string; role: string; content: string; status?: { location?: unknown } }[];
}

/** Who among the companions may talk on their own. */
export function initiativeTalk(
    director: { global: { npcBanterEnabled: boolean }; members: Record<string, { muted?: boolean }> } | undefined,
): Pick<InitiativeContext, 'mutedIds' | 'companionTalk'> {
    return { companionTalk: director?.global.npcBanterEnabled !== false,
        mutedIds: Object.entries(director?.members ?? {}).filter(([, member]) => member.muted).map(([id]) => id) };
}

/** Splits the party into the companions, who may act on their own, and the characters the human plays. */
export function initiativeParty(
    members: readonly { id: string; char?: { name?: string; controlledBy?: string } }[], activeId: string | undefined,
): Pick<InitiativeContext, 'companions' | 'playerIds'> {
    const playerIds = members.filter(m => m.char?.controlledBy === 'player' || m.id === activeId).map(m => m.id);
    return { playerIds, companions: Object.fromEntries(members
        .filter(m => m.char?.name && !playerIds.includes(m.id)).map(m => [m.id, m.char!.name!])) };
}

export interface InitiativeCandidate {
    id: string;
    kind: 'contact' | 'talk';
    text: string;
    personId?: string;
    recordId?: string;
    topic?: InitiativeTopic;
    due?: true;
}

type State = Record<string, any>;
const KINDS: readonly InitiativeEvent['kind'][] = ['contact', 'talk', 'rumor', 'change'];
const TOPICS: readonly InitiativeTopic[] = ['memory', 'recent', 'each_other', 'daily'];
const oneLine = (v: unknown, max: number): string => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
/** Models often change spacing or quotation marks when they repeat their own words. */
export const looseText = (v: string): string => v.replace(/[\s「」『』"“”'‘’]/g, '');

export function reconcileNarrativeInitiative(raw: unknown, entries: readonly { id: string; role: string; content: string }[]): NarrativeInitiative {
    const doc = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as { events?: unknown } : {};
    const replies = new Map(entries.filter(e => e.role === 'gm').map(e => [e.id, e.content]));
    const events: InitiativeEvent[] = [];
    for (const value of Array.isArray(doc.events) ? doc.events.slice(-MAX_EVENTS) : []) {
        if (!value || typeof value !== 'object') continue;
        const e = value as Record<string, unknown>, reply = replies.get(e.turnId as string);
        const quote = oneLine(e.quote, 200);
        if (reply === undefined || !KINDS.includes(e.kind as InitiativeEvent['kind']) || !quote || !looseText(reply).includes(looseText(quote))) continue;
        events.push({ turnId: e.turnId as string, kind: e.kind as InitiativeEvent['kind'], quote,
            ...(oneLine(e.personId, 120) ? { personId: oneLine(e.personId, 120) } : {}),
            ...(oneLine(e.recordId, 120) ? { recordId: oneLine(e.recordId, 120) } : {}),
            ...(TOPICS.includes(e.topic as InitiativeTopic) ? { topic: e.topic as InitiativeTopic } : {}),
            ...(e.due === true ? { due: true as const } : {}),
            ...(oneLine(e.area, 60) ? { area: oneLine(e.area, 60) } : {}) });
    }
    return { version: 1, events };
}

/** What the player typed, without the writing advice before it and the companions' remarks after it. */
function playerWords(action: string): string {
    return action.replace(/^\[Author's Note: [\s\S]*?\]\n/, '').replace(/\n\n\(AI Companions React\):\n[\s\S]*$/, '')
        .replace(/^\s*\d+[.．]\s*/, '').trim();
}

const PAUSE = new RegExp([
    '休[むみもん息憩]|寝[るたて]|眠[るりっ]|一晩|夜を(?:明|過)|泊ま|宿を(?:取|と)|待つ|待機|時間を(?:潰|つぶ)|食事|朝食|昼食|夕食|朝ご?飯|昼ご?飯|晩ご?飯|食べ|焚き?火|野営|野宿|キャンプ',
    '向か[うっい]|移動|出発|旅[をに立]|歩[くいき]|戻[るっり]|帰[るっり]|出る|出て|後にする|へ行[くっ]|に行[くっ]',
    '休息|睡觉|睡覺|过夜|過夜|扎营|紮營|露营|露營|等待|等一|吃饭|吃飯|用餐|早餐|午餐|晚餐|前往|出发|出發|离开|離開|返回|回到|赶路|趕路|走向|走回',
    '\\b(?:rest|sleep|camp|wait|eat|breakfast|lunch|dinner|supper|meal|travel|journey|walk|leave|return|depart|set out|head (?:to|back|for|home)|go (?:to|back|home))\\b',
].join('|'), 'i');
const SPEAKING = /[?？]\s*$|[「『“"]|話[すしそ]|尋ね|聞[くいきこ]|訊|質問|頼[むみん]|呼び(?:かけ|止め)|询问|詢問|问(?!题)|说话|說話|告诉|告訴|\b(?:talk|ask|tell|speak|say|call out)\b/i;
const DANGER = /攻撃|斬|撃[つちっ]|戦[うっい闘]|襲|殴|逃げ|攻击|攻擊|战斗|戰鬥|逃跑|\b(?:attack|fight|shoot|strike|stab|flee|combat|battle)\b/i;

function placeChanged(history: InitiativeContext['history']): boolean {
    const places = (history ?? []).filter(e => e.role === 'gm' && !isFightScene((e as { id?: string }).id ?? '')).slice(-2).map(e => oneLine(e.status?.location, 200));
    return places.length === 2 && Boolean(places[0] && places[1]) && places[0] !== places[1];
}

export const isTravelOrPause = (said: string): boolean => PAUSE.test(said);

/** What the player typed, unless the moment is private, dangerous or over. */
export function openScene(state: State, playerAction: string): string | undefined {
    const said = playerWords(playerAction);
    return !said || state.gameOver?.active
        || /^\[(?:thought|covert|whisper:[^\]\n]+|Author's Note)/.test(said) || /^\[Author's Note: [^\n]*\]\s*$/.test(playerAction.trim())
        || DANGER.test(said) || /battle|combat/i.test(String(state.mood ?? '')) ? undefined : said;
}

/** Replies up to the one about to be written since something was last offered and used. A changed place is scenery and does not count. */
export function repliesSinceEvent(state: State): number {
    const entries = narrativeEntries(state), replies = entries.filter(e => e.role === 'gm' && !isFightScene(e.id)).map(e => e.id);
    const last = reconcileNarrativeInitiative(state.narrativeInitiative, entries).events.filter(e => e.kind !== 'change').pop();
    return replies.length + 1 - (last ? replies.indexOf(last.turnId) + 1 : 0);
}

/** Accepted memories and open promises that nobody whispered, thought or did in secret, and that are not brand new. */
export function publicNarrativeRecords(state: State, ctx: Pick<InitiativeContext, 'history'>): NarrativeRecord[] {
    const entries = narrativeEntries(state);
    const replyNumber = new Map<string, number>();
    let replies = 0;
    for (const e of entries) replyNumber.set(e.id, e.role === 'gm' && !isFightScene(e.id) ? ++replies : replies + 1);
    const memory = reconcileNarrativeMemory(state.narrativeMemory, entries);
    const byId = new Map(memory.records.map(r => [r.id, r]));
    const uttered = new Map(reconcileNarrativeKnowledge(state.narrativeKnowledge, entries).utterances.map(u => [u.entryId, u]));
    const logged = narrativeEntries({ entries: ctx.history });
    const loggedUtterances = new Map(reconcileNarrativeKnowledge(state.narrativeKnowledge, logged).utterances.map(u => [u.entryId, u]));
    // An update carries on what was said before it, so one private step makes the whole promise private.
    const isPublic = (record: NarrativeRecord): boolean => {
        const seen = new Set<string>();
        for (let r: NarrativeRecord | undefined = record; r && !seen.has(r.id); r = r.targetId ? byId.get(r.targetId) : undefined) {
            seen.add(r.id);
            if ([r.sourceId, r.anchorId].some(id => [exchangeUtterance(entries, uttered, id), exchangeUtterance(logged, loggedUtterances, id)]
                .some(u => u && u.scope !== 'public'))) return false;
        }
        return true;
    };
    return activeNarrativeRecords(memory).filter(r => (r.kind === 'memory' || (r.kind === 'promise' && r.status === 'open'))
        && replies - (replyNumber.get(r.anchorId) ?? replies) >= MIN_RECORD_AGE && isPublic(r));
}

interface Pool { candidates: InitiativeCandidate[]; sinceLast: number; events: InitiativeEvent[]; level: Exclude<InitiativeLevel, 'off'> }

/** Everything the records and the spacing allow, whatever the scene is. */
function eligible(state: State, ctx: InitiativeContext): Pool | undefined {
    if (ctx.level === 'off') return undefined;
    const spacing = INITIATIVE_SPACING[ctx.level];
    const entries = narrativeEntries(state);
    const replyNumber = new Map<string, number>();
    let replies = 0;
    // A player's line belongs to the reply that follows it.
    for (const e of entries) replyNumber.set(e.id, e.role === 'gm' && !isFightScene(e.id) ? ++replies : replies + 1);
    const events = reconcileNarrativeInitiative(state.narrativeInitiative, entries).events;
    const sinceLast = repliesSinceEvent(state);
    if (sinceLast < spacing.any) return undefined;

    const usable = publicNarrativeRecords(state, ctx);

    const bare = (id: string): string => id.replace(/^npc:/, '');
    const companionIds = Object.keys(ctx.companions);
    const near = new Set([...companionIds, ...ctx.playerIds]);
    const nearNames = new Set([...Object.values(ctx.companions), ...ctx.playerIds.map(id => ctx.npcNames[id]).filter(Boolean)]);
    const here = oneLine(state.world?.currentLocationId, 100);
    const contacts = usable.flatMap((r) => {
        if (near.has(bare(r.person.id)) || nearNames.has(r.person.name)) return [];
        const visits = events.filter(e => e.personId === r.person.id);
        const lastVisit = visits[visits.length - 1];
        if (lastVisit && replies + 1 - replyNumber.get(lastVisit.turnId)! < spacing.person) return [];
        const due = r.due !== undefined && ctx.worldDay !== undefined && ctx.worldDay >= r.due.value - DUE_SOON_DAYS;
        const told = events.filter(e => e.recordId === r.id);
        if (told.length > 0 && !(due && !told.some(e => e.due))) return [];
        const place = r.person.npcId ? oneLine(ctx.npcLocations?.[r.person.npcId], 100) : '';
        const away = Boolean(place && here && place !== here);
        const grounds = r.kind === 'memory' ? 'shared memory' : r.promisedBy === 'player' ? `the protagonist promised this and ${oneLine(r.person.name, 60)} is waiting for it`
            : r.promisedBy === 'npc' ? `${oneLine(r.person.name, 60)} promised this to the protagonist, who is waiting for it` : 'open promise between them';
        const rank = due ? 0 : r.kind === 'promise' ? 1 : 2;
        return [{ rank, age: replyNumber.get(r.anchorId) ?? 0, away, grounds, record: r, due }];
    }).sort((a, b) => a.rank - b.rank || a.age - b.age || (a.record.id < b.record.id ? -1 : 1));

    const candidates: InitiativeCandidate[] = contacts.map(({ record, away, grounds, due }) => ({
        id: 'n-' + narrativeDigest(record.id).slice(0, 8), kind: 'contact' as const, personId: record.person.id, recordId: record.id,
        ...(due ? { due: true as const } : {}),
        text: `${oneLine(record.person.name, 60)} ${away ? 'is elsewhere and may send a letter, a message or a parcel'
            : 'may send a letter, a message or a parcel, drop by, or be met by chance'}. Grounds (${grounds}): ${oneLine(record.content, 160)}`
            + (record.due ? ` (by world day ${record.due.value}${ctx.worldDay === undefined ? '' : `; today is ${ctx.worldDay}`})` : ''),
    }));

    const speakers = companionIds.filter(id => !ctx.mutedIds?.includes(id));
    if (ctx.companionTalk !== false && speakers.length > 0) {
        const used = events.filter(e => e.kind === 'talk');
        const names = speakers.map(id => oneLine(ctx.companions[id], 60)).join(', ');
        const shared = usable.filter(r => speakers.includes(bare(r.person.id)) && !used.some(e => e.recordId === r.id));
        const subjects: { topic: InitiativeTopic; about: string; record?: NarrativeRecord }[] = [
            ...(shared[0] ? [{ topic: 'memory' as const, about: `what ${oneLine(shared[0].person.name, 60)} shares with the protagonist: ${oneLine(shared[0].content, 160)}`, record: shared[0] }] : []),
            { topic: 'recent', about: 'something from the last scenes, seen from their own angle' },
            ...(speakers.length > 1 ? [{ topic: 'each_other' as const, about: 'something between the companions themselves' }] : []),
            { topic: 'daily', about: 'something small, such as the food, the weather or the road' },
        ];
        const lastUse = (topic: InitiativeTopic): number => used.map(e => e.topic).lastIndexOf(topic);
        subjects.sort((a, b) => lastUse(a.topic) - lastUse(b.topic));
        for (const { topic, about, record } of subjects) {
            // The ID names the record, so a report can never be taken for another one.
            candidates.push({ id: 't-' + topic + (record ? '-' + narrativeDigest(record.id).slice(0, 8) : ''), kind: 'talk', topic, ...(record ? { recordId: record.id, personId: record.person.id } : {}),
                text: `Short talk among those present (${names}), 2 to 4 lines. Topic: ${about}` });
        }
    }
    return { candidates, sinceLast, events, level: ctx.level };
}

/** At most three things that could happen in the coming reply. Empty on most turns. */
export function offerInitiative(state: State, playerAction: string, ctx: InitiativeContext): InitiativeCandidate[] {
    const said = ctx.level === 'off' ? undefined : openScene(state, playerAction);
    if (!said || SPEAKING.test(said)) return [];
    const names = [...Object.values(ctx.npcNames), ...Object.values(ctx.companions)];
    if (names.some(name => name && said.startsWith(name) && /^\s*[、，,!！:：…]/.test(said.slice(name.length)))) return [];
    const pool = eligible(state, ctx);
    if (!pool) return [];
    const pause = PAUSE.test(said);
    // A scene without a break still leaves room for a letter, but only after a long quiet stretch.
    const stale = pool.sinceLast >= INITIATIVE_SPACING[pool.level].any * 2;
    if (!pause && !placeChanged(ctx.history) && !stale) return [];

    const recent = [...narrativeEntries(state).slice(-RECENT_ENTRIES).map(evidenceText), said].join('\n');
    const persons = new Set<string>();
    const contacts = pool.candidates.filter((c) => {
        if (c.kind !== 'contact' || persons.has(c.personId!) || persons.size >= MAX_CONTACTS) return false;
        const name = reconcileNarrativeMemory(state.narrativeMemory, narrativeEntries(state)).records.find(r => r.id === c.recordId)?.person.name ?? '';
        if (mentionsName(recent, name, names)) return false;
        persons.add(c.personId!);
        return true;
    });
    const talk = pause ? pool.candidates.find(c => c.kind === 'talk') : undefined;
    // One kind at a time, taking turns, so that a rest is not crowded.
    if (talk && (contacts.length === 0 || pool.events[pool.events.length - 1]?.kind === 'contact')) return [talk];
    return pause || placeChanged(ctx.history) ? contacts
        : contacts.map(c => ({ ...c, text: c.text.replace(/ may send a letter, a message or a parcel, drop by, or be met by chance\./, ' may send a letter, a message or a parcel.') }));
}

export function formatInitiativePrompt(candidates: readonly InitiativeCandidate[]): string {
    if (candidates.length === 0) return '';
    return [
        '[People acting on their own]',
        "These are rare: the host has already spaced them out, so now is a good moment. First carry out the player's action, then work exactly one of these into the same reply, briefly and in the way that suits the scene. Use none only when the scene speaks against it, such as danger, a place no one could reach, or a person who could not do it; then do not mention it.",
        ...candidates.map(c => `- ${c.id}: ${c.text}`),
        'The grounds are notes, not lines: people speak from their own side, in their own words, and whoever is waiting asks about it.',
        'Leave the protagonist free to react: write none of their words, feelings or decisions, and do not make them accept or open anything. Nobody dies, betrays, marries or disappears because of this. It changes no money, items, trust or world day. A late promise is not a broken one. Never hint at whispered or private matters.',
        'If you used one, add turn_result.initiative {"id":"<id above>","quote":"<exact short excerpt of your reply that shows it>"}. Otherwise leave it out.',
    ].join('\n');
}

/**
 * Records a reported event. A wrong ID or a quote that is not in the reply is ignored; the reply itself always stands.
 * `world` answers for the IDs of rumors and changed places.
 * `before` is the state the prompt was made from, `after` holds the accepted reply. `ctx` must be the one the offer was made with.
 */
export function applyInitiativeReport(before: State, after: State, report: unknown, turnId: string, ctx: InitiativeContext,
    world?: (id: string) => Omit<InitiativeEvent, 'turnId' | 'quote'> | undefined): NarrativeInitiative | undefined {
    const entries = narrativeEntries(after);
    const kept = reconcileNarrativeInitiative(before.narrativeInitiative, entries);
    const result = before.narrativeInitiative === undefined && kept.events.length === 0 ? undefined : kept;
    if (!report || typeof report !== 'object' || Array.isArray(report)) return result;
    const { id, quote: rawQuote } = report as Record<string, unknown>;
    const quote = oneLine(rawQuote, 200);
    const reply = entries.find(e => e.id === turnId && e.role === 'gm');
    if (typeof id !== 'string' || !reply || looseText(quote).length < 2 || !looseText(reply.content).includes(looseText(quote))
        || kept.events.some(e => e.turnId === turnId)) return result;
    const seen = world?.(id);
    if (seen) return { version: 1, events: [...kept.events, { turnId, quote, ...seen }].slice(-MAX_EVENTS) };
    const candidate = eligible({ ...before, entries: narrativeEntries(before).filter(e => e.id !== turnId) }, ctx)?.candidates.find(c => c.id === id);
    if (!candidate) return result;
    const event: InitiativeEvent = { turnId, kind: candidate.kind, quote,
        ...(candidate.personId ? { personId: candidate.personId } : {}), ...(candidate.recordId ? { recordId: candidate.recordId } : {}),
        ...(candidate.topic ? { topic: candidate.topic } : {}), ...(candidate.due ? { due: true as const } : {}) };
    return { version: 1, events: [...kept.events, event].slice(-MAX_EVENTS) };
}
