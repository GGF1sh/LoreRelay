// Fights inside the conversation (2.2). The GM says that one begins and against whom; the program decides every move. A move by
// button is made at once and told only if the player asks for a scene of it; a move in the player's own words is told by the reply.
// Every move is stored with the reply it followed or was told in, so taking that reply back takes the move back.
// The outcome depends on the fight, the move and the words, so nothing is rolled again by a rewrite. No vscode/fs, no AI call.
import { isFightScene, narrativeDigest, narrativeEntries } from './narrativeMemoryCore';
import { evidenceText } from './narrativeKnowledgeCore';
import { looseText } from './narrativeInitiativeCore';
import { speaksOf, type PersonRef } from './narrativePeopleCore';
import { HERO_STATS, ORDINARY, readStatValues, type HeroStat, type HeroStatValues } from './heroStatsCore';
import { formatTechniques, HERO, reconcileNarrativeTechniques, saysTechnique, TECHNIQUE_REPORT_INSTRUCTION, techniqueForce, techniquesOf, type Technique } from './techniquesCore';

export const FOE_SIZES = ['weak', 'tough', 'strong', 'boss', 'horde'] as const;
export type FoeSize = typeof FOE_SIZES[number];
export interface Foe { name: string; size: FoeSize; /** Heads in a horde, for show. */ count?: number; /** No words reach it. */ mute?: true }
export type FightGrade = 'great' | 'good' | 'partly' | 'miss';
/** What an action without a technique came to, as the reply told it. */
export const FIGHT_ACTS = ['harm', 'hinder', 'flee', 'talk', 'none'] as const;
export type FightAct = typeof FIGHT_ACTS[number];
export type FightEnd = 'won' | 'lost' | 'fled' | 'settled' | 'left';
/** `power`/`mind`: the wound went deeper or less deep, by strength or by heart; `speed`: the move went better or worse; `guard`: a blow missed or landed; `heart`: words worked better or worse. */
export const FELT = ['power+', 'power-', 'mind+', 'mind-', 'speed+', 'speed-', 'guard+', 'guard-', 'heart+', 'heart-'] as const;
export type Felt = typeof FELT[number];
export interface FightState {
    round: number;
    /** What each foe can still take. */
    foes: number[];
    hero: number;
    /** What companions who were hit can still take. */
    allies: Record<string, number>;
    /** Foes held in the last turn: the same hold does not catch them twice in a row. */
    held: number[];
    /** Foes still slowed for one more turn. */
    slowed: number[];
    /** The next action goes better. */
    edge?: true;
    /** Technique and person to the first turn they can use it again; -1 is never in this fight. */
    rest: Record<string, number>;
}
export interface FightTurn {
    /** The reply that told it; for a quick move, the last reply before it. */
    turnId: string;
    after: FightState;
    by?: string;
    technique?: string;
    end?: FightEnd;
    /** Made by button, without the GM. */
    quick?: true;
    act?: FightAct;
    grade?: FightGrade;
    /** What the player said with it. */
    words?: string;
    help?: { names: string[]; landed: boolean };
    /** Who the foes hit: '' is the protagonist. */
    hit?: string;
    /** Where the protagonist's stats made it come out otherwise than ordinary ones would have. */
    felt?: Felt[];
}
/** Moves are named by their round, which stays the same when old ones are dropped. */
export interface FightScene { turnId: string; from: number; to: number; wish?: string }
export interface TalkFight {
    id: string; turnId: string; foes: Foe[]; limitsOff?: true; turns: FightTurn[];
    /** The protagonist's stats as they were when it began. Absent: played without them. */
    stats?: HeroStatValues;
    /** Ended by hand after this message. */
    leftAt?: string;
    /** Others at the scene who stand with the protagonist, as the GM named them when it began. */
    with?: string[];
    scenes?: FightScene[];
    /** Replies that were told of the quick moves up to a round. */
    told?: { turnId: string; upTo: number }[];
    /** The story went back into its middle, of which only the last move had been kept: how it stood is not known. */
    faded?: true;
}
export interface NarrativeFight { version: 1; fights: TalkFight[] }

type State = Record<string, any>;
export const HERO_STAMINA = 6;
export const ALLY_STAMINA = 3;
const TOUGHNESS: Record<FoeSize, number> = { weak: 2, tough: 4, strong: 7, boss: 11, horde: 10 };
/** Chance that a foe's blow lands, by how well the protagonist's side did. */
const BLOW: Record<FoeSize, Record<FightGrade, number>> = {
    weak: { great: 0, good: .15, partly: .5, miss: .8 }, tough: { great: 0, good: .3, partly: .7, miss: 1 },
    strong: { great: .1, good: .45, partly: .9, miss: 1 }, boss: { great: .1, good: .3, partly: .6, miss: .9 },
    horde: { great: .1, good: .45, partly: .9, miss: 1 },
};
const MAX_FOES = 3, MAX_FIGHTS = 60, AUTO_LIMIT = 60, SUMMARY_LIMIT = 12;
/** Moves kept in full, newest fights first. The last three fights are always whole; beyond this many moves, older ones keep their last alone. */
const FULL_MOVES = 480, FULL_FIGHTS = 3;
export const SCENE_MOVES = 6, MOVE_WORDS = 80;
/** Chance to settle by words with foes who are still fresh. It grows as they weaken. */
const TALK: Record<FoeSize, number> = { weak: .3, tough: .2, strong: .1, boss: .05, horde: .05 };
const GRADES: FightGrade[] = ['great', 'good', 'partly', 'miss'];
const line = (v: unknown, max: number): string => typeof v === 'string' ? v.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';
const whole = (v: unknown, min: number, max: number): number => Number.isFinite(v) ? Math.max(min, Math.min(max, Math.trunc(v as number))) : min;

export const startOf = (f: Pick<TalkFight, 'foes'>): FightState => ({ round: 0, foes: f.foes.map(x => TOUGHNESS[x.size]), hero: HERO_STAMINA, allies: {}, held: [], slowed: [], rest: {} });

function readState(raw: any, foes: number): FightState {
    const picks = (v: unknown): number[] => (Array.isArray(v) ? v : []).filter(i => Number.isInteger(i) && i >= 0 && i < foes);
    const table = (v: unknown, min: number, max: number): Record<string, number> => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {})
        .filter(([k, n]) => k !== '__proto__' && k.length <= 200 && Number.isFinite(n)).slice(0, 100).map(([k, n]) => [k, whole(n, min, max)]));
    return { round: whole(raw?.round, 1, 9999), foes: Array.from({ length: foes }, (_, i) => whole(raw?.foes?.[i], 0, 99)), hero: whole(raw?.hero, 0, HERO_STAMINA),
        allies: table(raw?.allies, 0, ALLY_STAMINA), held: picks(raw?.held), slowed: picks(raw?.slowed), ...(raw?.edge === true ? { edge: true as const } : {}), rest: table(raw?.rest, -1, 9999) };
}
const names = (v: unknown): string[] => (Array.isArray(v) ? v : []).map(n => line(n, 40)).filter(Boolean).slice(0, 6);
export function readNarrativeFight(raw: unknown): NarrativeFight {
    const doc = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, any> : {}, fights: TalkFight[] = [];
    for (const f of Array.isArray(doc.fights) ? doc.fights : []) {
        const id = line(f?.id, 60), turnId = line(f?.turnId, 128), foes = readFoes(f?.foes, true);
        if (!id || !turnId || foes.length === 0) continue;
        const turns = (Array.isArray(f.turns) ? f.turns : []).filter((t: any) => line(t?.turnId, 128)).map((t: any): FightTurn => ({
            turnId: line(t.turnId, 128), after: readState(t.after, foes.length), ...(line(t.by, 120) ? { by: line(t.by, 120) } : {}), ...(line(t.technique, 60) ? { technique: line(t.technique, 60) } : {}),
            ...(['won', 'lost', 'fled', 'settled', 'left'].includes(t.end) ? { end: t.end } : {}), ...(t.quick === true ? { quick: true as const } : {}),
            ...(FIGHT_ACTS.includes(t.act) ? { act: t.act } : {}), ...(GRADES.includes(t.grade) ? { grade: t.grade } : {}), ...(line(t.words, MOVE_WORDS) ? { words: line(t.words, MOVE_WORDS) } : {}),
            ...(names(t.help?.names).length ? { help: { names: names(t.help.names), landed: t.help.landed === true } } : {}), ...(typeof t.hit === 'string' ? { hit: line(t.hit, 120) } : {}),
            ...(Array.isArray(t.felt) && t.felt.some((x: any) => FELT.includes(x)) ? { felt: FELT.filter(x => t.felt.includes(x)) } : {}) }));
        const scenes = (Array.isArray(f.scenes) ? f.scenes : []).filter((x: any) => line(x?.turnId, 128)).map((x: any): FightScene => ({ turnId: line(x.turnId, 128), from: whole(x.from, 1, 9999), to: whole(x.to, 1, 9999), ...(line(x.wish, 300) ? { wish: line(x.wish, 300) } : {}) }));
        const told = (Array.isArray(f.told) ? f.told : []).filter((x: any) => line(x?.turnId, 128)).map((x: any) => ({ turnId: line(x.turnId, 128), upTo: whole(x.upTo, 0, 9999) }));
        fights.push({ id, turnId, foes, ...(f.limitsOff === true ? { limitsOff: true as const } : {}), ...(f.stats && typeof f.stats === 'object' ? { stats: readStatValues(f.stats) } : {}), turns, ...(line(f.leftAt, 128) ? { leftAt: line(f.leftAt, 128) } : {}),
            ...(Array.isArray(f.with) ? { with: names(f.with) } : {}), ...(scenes.length ? { scenes } : {}), ...(told.length ? { told } : {}), ...(f.faded === true ? { faded: true as const } : {}) });
    }
    return { version: 1, fights: fights.slice(-MAX_FIGHTS) };
}

/** Its first moves were dropped to keep the save small. */
const cutShort = (f: TalkFight): boolean => f.turns.length > 0 && f.turns[0].after.round > 1;
/** It stays as one that broke off, rather than begin anew as if nobody had been hurt. */
function fade(f: TalkFight, at: string | undefined): TalkFight {
    const { told: _told, leftAt: _leftAt, scenes, ...rest } = f;
    return { ...rest, turns: [], leftAt: at ?? f.turnId, ...(scenes?.length ? { scenes } : {}), faded: true };
}
/** A fight goes with the reply that began it, and each move with the reply it is tied to. */
export function reconcileNarrativeFight(raw: unknown, entries: ReturnType<typeof narrativeEntries>): NarrativeFight {
    const doc = readNarrativeFight(raw), ids = new Set(entries.map(e => e.id));
    return { version: 1, fights: doc.fights.filter(f => ids.has(f.turnId)).flatMap((f) => {
        const lost = f.turns.findIndex(t => !ids.has(t.turnId)), turns = lost < 0 ? f.turns : f.turns.slice(0, lost);
        const { leftAt, scenes, told, ...rest } = f, last = turns[turns.length - 1]?.after.round ?? 0;
        // Of a long past fight only the last move is kept. Once that is taken back, nobody knows how it stood.
        if (f.faded || turns.length === 0 && cutShort(f)) return [fade({ ...f, scenes: scenes?.filter(x => ids.has(x.turnId)) }, leftAt && ids.has(leftAt) ? leftAt : anchor(entries))];
        const seen = scenes?.filter(x => ids.has(x.turnId) && x.to <= last), known = told?.filter(x => ids.has(x.turnId) && x.upTo <= last);
        return [{ ...rest, turns, ...(leftAt && ids.has(leftAt) ? { leftAt } : {}), ...(seen?.length ? { scenes: seen } : {}), ...(known?.length ? { told: known } : {}) }];
    }) };
}
export const fightEnd = (f: TalkFight): FightEnd | undefined => f.turns[f.turns.length - 1]?.end ?? (f.leftAt ? 'left' : undefined);
export const fightNow = (f: TalkFight): FightState => f.turns[f.turns.length - 1]?.after ?? startOf(f);
export function openFight(doc: NarrativeFight): TalkFight | undefined {
    const last = doc.fights[doc.fights.length - 1];
    return last && !fightEnd(last) ? last : undefined;
}
const roundOf = (t: FightTurn): number => t.after.round;
/** Quick moves no reply was told of yet. */
export function untoldTurns(f: TalkFight): FightTurn[] {
    const known = Math.max(0, ...(f.told ?? []).map(x => x.upTo), ...f.turns.filter(t => !t.quick).map(roundOf));
    return f.turns.filter(t => roundOf(t) > known);
}
/** The fight to show at the text field: the one going on, or one just over whose end the story has not taken up. */
export function fightAtHand(doc: NarrativeFight): TalkFight | undefined {
    const last = doc.fights[doc.fights.length - 1];
    return last && (!fightEnd(last) || untoldTurns(last).length > 0) ? last : undefined;
}
/** The reply a quick move follows. A scene only shows moves again, so nothing hangs on it. */
const anchor = (entries: ReturnType<typeof narrativeEntries>): string | undefined => entries.filter(e => e.role === 'gm' && !isFightScene(e.id)).pop()?.id;

export interface FightContext {
    /** The rule is on. */
    on: boolean;
    limitsOff?: boolean;
    /** The protagonist's stats, when the adventure is played with them. */
    stats?: HeroStatValues;
    /** The adventure is played in Japanese, where kanji side by side are one word even without kana. */
    japanese?: boolean;
    /** Travelling along, so always at the scene. */
    companions?: Record<string, string>;
    npcNames?: Record<string, string>;
    /** Registry ID to place, for people who are known to be elsewhere. */
    npcLocations?: Record<string, string | undefined>;
}

/** The player's own words, without the advice before them and the companions' remarks after them. Undefined for a whisper or a thought: those take no turn. */
export function fightWords(state: State, playerAction: string): string | undefined {
    // The saved message counts, not the request made of it: a rewrite asks with other words around the same message.
    const last = narrativeEntries(state).filter(e => e.role === 'user' || e.role === 'gm').pop();
    if (last?.role === 'user') {
        const scope = last.utterance?.scope ?? 'public';
        return scope === 'public' || scope === 'covert' ? evidenceText(last).trim() || undefined : undefined;
    }
    const said = playerAction.replace(/^\[Author's Note: [\s\S]*?\]\n/, '').replace(/\n\n\(AI Companions React\):\n[\s\S]*$/, '').trim();
    return said === '' || /(?:^|\n)\[(?:thought|direction|whisper:[^\]\n]+)\]/.test(said) ? undefined : said;
}

/** Who can lend a technique: the party, and those the GM named as standing by when the fight began. Where the GM named nobody either way,
 *  those the last reply or the player speaks of who are at the protagonist's place by the records. A name alone is not enough. */
export function fightHelpers(state: State, words: string, people: readonly PersonRef[], ctx: FightContext, fight?: Pick<TalkFight, 'with'> & { foes?: readonly Foe[] }): PersonRef[] {
    const party = ctx.companions ?? {}, all = [...Object.values(party), ...Object.values(ctx.npcNames ?? {})];
    const last = [...narrativeEntries(state)].reverse().find(e => e.role === 'gm' && !isFightScene(e.id) && e.excludedFromPrompt !== true), here = state.world?.currentLocationId;
    return people.filter((p) => {
        if (p.id === HERO.id) return false;
        if (p.id in party) return true;
        if (fight?.with) return p.name !== '' && fight.with.some(n => looseText(n) === looseText(p.name));
        const at = p.id.startsWith('npc:') ? ctx.npcLocations?.[p.id.slice(4)] : undefined;
        if (typeof here !== 'string' || !at || at !== here || fight?.foes?.some(x => looseText(x.name) === looseText(p.name))) return false;
        return p.name !== '' && [last ? evidenceText(last) : '', words].some(text => speaksOf(text, p.name, all));
    });
}

/** Those who have a technique ready and are not at the scene, for the page to say so. */
export function fightAbsent(state: State, items: readonly Technique[], ctx: FightContext, fight: Parameters<typeof fightHelpers>[4]): PersonRef[] {
    const owners = items.flatMap(t => t.by.filter(p => p.id !== HERO.id && p.name !== '' && !t.away?.includes(p.id))), here = new Set(fightHelpers(state, '', owners, ctx, fight).map(p => p.id));
    return owners.filter((p, i) => !here.has(p.id) && owners.findIndex(x => x.id === p.id) === i);
}

export interface FightOrder { technique?: Technique; by?: PersonRef; /** A name in the brackets that nobody here can use now. */ unusable?: string; words: string; /** Chosen by button. */ act?: QuickAct; aim?: number }
export const QUICK_ACTS = ['harm', 'hinder', 'talk', 'flee'] as const;
export type QuickAct = typeof QUICK_ACTS[number];
const restKey = (t: Technique, by: string): string => `${t.id}|${by}`;
export function restLeft(now: FightState, t: Technique, by: string): number {
    const until = now.rest[restKey(t, by)];
    return until === undefined ? 0 : until < 0 ? -1 : Math.max(0, until - now.round - 1);
}
/** Reads 〔technique〕 or 〔companion: technique〕 at the start of the message. Without them, a technique named in the words
 *  counts too: the choices the GM offers name them. A companion's counts only together with the companion's name. */
export function readFightOrder(state: State, playerAction: string, fight: TalkFight, ctx: FightContext): FightOrder | undefined {
    const words = fightWords(state, playerAction);
    if (words === undefined) return undefined;
    const mark = /^(?:\d+\. )?(?:\[covert\]\s*)?〔([^〕\n]{1,100})〕/.exec(words)?.[1]?.trim();
    const doc = reconcileNarrativeTechniques(state.narrativeTechniques, narrativeEntries(state));
    if (!mark) {
        const said = doc.items.filter(t => saysTechnique(words, t.name, ctx.japanese)).sort((a, b) => b.name.length - a.name.length)[0];
        const text = looseText(words), names = [...Object.values(ctx.companions ?? {}), ...Object.values(ctx.npcNames ?? {}), ...(said?.by ?? []).map(p => p.name)].map(looseText);
        const user = said && (fightHelpers(state, '', said.by, ctx, fight).find(p => speaksOf(text, looseText(p.name), names)) ?? said.by.find(p => p.id === HERO.id));
        return user ? readMark(user.id === HERO.id ? said.name : `${user.name}: ${said.name}`, words, state, doc, fight, ctx) : { words };
    }
    return readMark(mark, words, state, doc, fight, ctx);
}
function readMark(mark: string, words: string, state: State, doc: ReturnType<typeof reconcileNarrativeTechniques>, fight: TalkFight, ctx: FightContext): FightOrder {
    const split = /^(.*?)[:：](.*)$/.exec(mark);
    const [who, name] = split ? [split[1].trim(), split[2].trim()] : ['', mark];
    const known = doc.items.find(t => looseText(t.name) === looseText(name)), now = fightNow(fight);
    const people = known ? who ? fightHelpers(state, '', known.by, ctx, fight).filter(p => looseText(p.name) === looseText(who)) : known.by.filter(p => p.id === HERO.id) : [];
    const by = people.length === 1 ? people[0] : undefined;
    const ready = known && by && techniquesOf(doc, by.id).includes(known) && restLeft(now, known, by.id) === 0 && now.allies[by.id] !== 0;
    return ready ? { words, technique: known, by } : { words, unusable: mark };
}

/** Numbers from 0 to 1 that follow from the fight, the turn and the words alone. */
function chances(...seed: unknown[]): () => number {
    let pool = '', n = 0;
    return () => {
        if (pool.length < 8) pool = narrativeDigest([seed, n++]);
        const v = parseInt(pool.slice(0, 8), 16) / 0x100000000;
        pool = pool.slice(8);
        return v;
    };
}

export interface FightOutcome {
    grade: FightGrade;
    after: FightState;
    /** For an action without a technique: how things stand if it turns out to be an attack. */
    ifHarm?: FightState;
    aim: number;
    /** A companion joined the attack: names, and whether the blow landed. */
    help?: { names: string[]; landed: boolean };
    /** Who the foes hit: '' is the protagonist. */
    hit?: string;
    felt: Felt[];
    end?: FightEnd;
}
const standing = (s: FightState): number[] => s.foes.flatMap((hp, i) => hp > 0 ? [i] : []);
const endOf = (s: FightState): FightEnd | undefined => standing(s).length === 0 ? 'won' : s.hero <= 0 ? 'lost' : undefined;

/** What a point above or below the ordinary 3 does. Measured with scripts/fight_balance.js; see docs/OWN_TECHNIQUES_DESIGN.md. */
const PER_POINT = { deeper: .25, speed: .035, guard: .12, heart: .05 };
/** Points above or below ordinary: 0 without stats. */
const above = (fight: Pick<TalkFight, 'stats'>, stat: HeroStat): number => (fight.stats?.[stat] ?? ORDINARY) - ORDINARY;

/** Undefined when words reach none of them, or not all: a fight is settled with everyone or not at all. */
export function talkChance(fight: TalkFight, now: FightState): number | undefined {
    const up = standing(now), full = fight.foes.reduce((n, f) => n + TOUGHNESS[f.size], 0);
    if (up.length === 0 || up.some(i => fight.foes[i].mute)) return undefined;
    const p = Math.min(...up.map(i => TALK[fight.foes[i].size])) + (1 - now.foes.reduce((a, b) => a + b, 0) / full) * .5 + (now.edge ? .15 : 0);
    return Math.max(.03, Math.min(1, p + above(fight, 'heart') * PER_POINT.heart));
}

function oneTurn(fight: TalkFight, order: FightOrder, before: FightState, party: Record<string, string> = {}): FightOutcome {
    const now: FightState = structuredClone(before), t = order.technique, by = order.by?.id ?? HERO.id, limitsOff = fight.limitsOff === true;
    now.round++;
    const seed = [fight.id, now.round, t?.id ?? '', by, looseText(order.words).slice(0, 400), order.act ?? '', order.aim ?? ''], next = chances(...seed);
    const force = t ? techniqueForce(t, limitsOff) : undefined, roll = next(), felt: Felt[] = [];
    // The stats are the protagonist's: a companion acts as an ordinary person does. `f` without stats tells what ordinary ones would have done.
    const gradeAt = (f: TalkFight): number => {
        if (order.act === 'talk') { const p = talkChance(f, before) ?? 0; return roll < p ? 1 : roll < p + .25 ? 2 : 3; }
        const r = roll - (by === HERO.id ? above(f, 'speed') * PER_POINT.speed : 0);
        let at = r < .15 ? 0 : r < .65 ? 1 : r < .9 ? 2 : 3;
        if (now.edge && at > 0) at--;
        if (force?.sure && at > 1) at = 1;
        return at;
    };
    const at = gradeAt(fight), plain = gradeAt({ ...fight, stats: undefined });
    if (at !== plain) felt.push(`${order.act === 'talk' ? 'heart' : 'speed'}${at < plain ? '+' : '-'}`);
    // Drawn apart from the rest, so that ordinary stats leave every other number as it was.
    const depth = by !== HERO.id ? undefined : !t || t.kind === 'body' ? 'power' as const : t.kind === 'mind' ? 'heart' as const : undefined;
    const reach = depth ? above(fight, depth) * PER_POINT.deeper : 0, steps = Math.floor(Math.abs(reach)) + (reach % 1 !== 0 && chances('stats', ...seed)() < Math.abs(reach) % 1 ? 1 : 0);
    const deeper = Math.sign(reach) * steps;
    const grade = GRADES[at], well = grade === 'great' || grade === 'good', up = standing(now);
    delete now.edge;
    // 城門の兵 is meant, not the 兵 in it.
    const named = up.filter(i => order.words.includes(fight.foes[i].name)).sort((a, b) => fight.foes[b].name.length - fight.foes[a].name.length)[0], aim = order.aim !== undefined && up.includes(order.aim) ? order.aim : named ?? up[0];
    const reached = [aim, ...up.filter(i => i !== aim)].slice(0, force?.targets ?? 1);
    const lasting = new Set(now.slowed), stopped = new Set<number>(), slowed = new Set<number>();
    let guard = 1, blow = 0, hit = false, hurt: string | undefined;
    const strike = (s: FightState, power: number, foes: readonly number[], fell = false, crowd = false): void => {
        if (grade === 'miss') return;
        const usual = grade === 'partly' ? Math.ceil(power / 2) : grade === 'great' && power > 0 ? power + 1 : power, base = usual > 0 ? Math.max(0, usual + deeper) : usual;
        const after = (i: number, by: number): number => Math.max(0, s.foes[i] - by - (crowd && fight.foes[i].size === 'horde' && usual > 0 ? 2 : 0));
        // Said only when it told: a foe who would have gone down anyway did not go down for the stats.
        if (!fell && base !== usual && foes.some(i => after(i, base) !== after(i, usual))) felt.push(`${depth === 'heart' ? 'mind' : 'power'}${base > usual ? '+' : '-'}`);
        for (const i of foes) s.foes[i] = fell ? 0 : after(i, base);
    };
    if (t && force) {
        if (force.rest > 0) now.rest[restKey(t, by)] = Number.isFinite(force.rest) ? now.round + force.rest + 1 : -1;
        const has = (a: Technique['acts'][number]): boolean => t.acts.includes(a) && grade !== 'miss';
        if (has('harm')) strike(now, force.power, reached, force.fell, force.targets > 1);
        if (has('stop')) for (const i of reached) (grade !== 'partly' && (limitsOff && t.free || (!before.held.includes(i) && fight.foes[i].size !== 'boss')) ? stopped : slowed).add(i);
        if (has('weaken')) for (const i of reached) slowed.add(i);
        if (has('move')) { for (const i of reached) slowed.add(i); if (well) now.edge = true; }
        if (has('guard')) guard = well ? 0 : .4;
        if (has('heal')) {
            const gain = Math.max(1, grade === 'partly' ? Math.ceil(force.power / 2) : force.power);
            now.hero = Math.min(HERO_STAMINA, now.hero + gain);
            for (const id of Object.keys(now.allies)) if (t.reach !== 'self' && now.allies[id] > 0) now.allies[id] = Math.min(ALLY_STAMINA, now.allies[id] + gain);
        }
    }
    if (order.act === 'hinder' && grade !== 'miss') slowed.add(aim);
    const ifHarm: FightState | undefined = t ? undefined : structuredClone(now);
    if (ifHarm) strike(ifHarm, 1, [aim]);
    // Whoever travels along joins an attack with one small blow between them.
    const friends = by === HERO.id ? Object.entries(party).filter(([id]) => now.allies[id] !== 0).map(([, name]) => name) : [];
    const attack = ifHarm ?? (t?.acts.includes('harm') ? now : undefined), help = attack && friends.length > 0 ? { names: friends.slice(0, 4), landed: next() < .5 } : undefined;
    if (help?.landed) { const i = attack!.foes[aim] > 0 ? aim : standing(attack!)[0]; if (i !== undefined) attack!.foes[i]--; }
    // The foes answer. Whoever is still up after the action strikes at once, so more of them land more often.
    const left = standing(now).filter(i => !stopped.has(i));
    if (left.length > 0) {
        const chance = Math.max(...left.map(i => BLOW[fight.foes[i].size][grade] * (slowed.has(i) || lasting.has(i) ? .5 : 1))) + (left.length - 1) * .15;
        const luck = next(), side = next(), usual = Math.min(1, chance) * guard, mate = by !== HERO.id && side < .5;
        hit = luck < (mate ? usual : usual * Math.max(0, 1 - above(fight, 'guard') * PER_POINT.guard));
        if (hit !== luck < usual) felt.push(hit ? 'guard-' : 'guard+');
        if (hit) hurt = mate ? order.by!.name : '';
        blow = hit ? Math.max(...left.map(i => fight.foes[i].size === 'boss' ? 2 : 1)) : 0;
        for (const s of ifHarm ? [now, ifHarm] : [now]) {
            if (mate) s.allies[by] = Math.max(0, (s.allies[by] ?? ALLY_STAMINA) - blow);
            else s.hero = Math.max(0, s.hero - blow);
        }
    }
    for (const s of ifHarm ? [now, ifHarm] : [now]) { s.held = [...stopped]; s.slowed = [...slowed]; }
    return { grade, after: now, ...(ifHarm ? { ifHarm } : {}), aim, ...(help ? { help } : {}), ...(hurt !== undefined ? { hit: hurt } : {}), felt, ...(endOf(now) ? { end: endOf(now) } : {}) };
}

/** Decides the turn. Called when the GM is asked and again when the reply is stored; both give the same answer. */
export const resolveFightTurn = (fight: TalkFight, order: FightOrder, ctx: FightContext): FightOutcome => oneTurn(fight, order, fightNow(fight), ctx.companions);

/** What a decided turn comes to, once the kind of action is known. */
function closeTurn(out: FightOutcome, act: FightAct, quick: boolean): { after: FightState; end?: FightEnd } {
    const well = out.grade === 'great' || out.grade === 'good', after = out.ifHarm && act === 'harm' ? out.ifHarm : out.after;
    if (out.ifHarm && act === 'hinder' && out.grade !== 'miss') {
        after.slowed = [...new Set([...after.slowed, out.aim])];
        if (quick && well) after.edge = true;
    }
    const away = out.ifHarm && after.hero > 0 ? act === 'talk' && well ? 'settled' as const : act === 'flee' && out.grade !== 'miss' ? 'fled' as const : undefined : undefined;
    const end = away ?? endOf(after);
    return { after, ...(end ? { end } : {}) };
}
/** Only an attack has a depth. */
const isDepth = (x: Felt): boolean => x.startsWith('power') || x.startsWith('mind');
function turnOf(turnId: string, order: FightOrder, out: FightOutcome, act: FightAct, quick: boolean): FightTurn {
    const words = quick ? line(order.words, MOVE_WORDS) : '', attack = act === 'harm' || !out.ifHarm, felt = attack ? out.felt : out.felt.filter(x => !isDepth(x));
    return { turnId, ...closeTurn(out, act, quick), ...(order.by && order.by.id !== HERO.id ? { by: order.by.name } : {}), ...(order.technique ? { technique: order.technique.name } : { act }),
        ...(quick ? { quick: true as const } : {}), grade: out.grade, ...(words ? { words } : {}), ...(out.help && attack ? { help: out.help } : {}), ...(out.hit !== undefined ? { hit: out.hit } : {}), ...(felt.length ? { felt } : {}) };
}

/** A move by button. With a technique, its ID and who uses it; without one, the kind of action. */
export interface QuickMove { act?: unknown; technique?: unknown; by?: unknown; aim?: unknown; words?: unknown }
export type FightError = 'noFight' | 'cannotUse' | 'moveInScene' | 'nothingBack' | 'pickMoves';
type Changed = { doc: NarrativeFight } | { error: FightError };
function openWith(state: State): { doc: NarrativeFight; fight?: TalkFight; at?: string } {
    const entries = narrativeEntries(state), doc = reconcileNarrativeFight(state.narrativeFight, entries);
    return { doc, fight: openFight(doc), at: anchor(entries) };
}
export function quickMove(state: State, move: QuickMove, ctx: FightContext): Changed {
    const { doc, fight, at } = openWith(state);
    if (!fight || !at || !ctx.on) return { error: 'noFight' };
    const now = fightNow(fight), up = standing(now), order: FightOrder = { words: line(move.words, MOVE_WORDS), ...(up.includes(move.aim as number) && move.aim !== up[0] ? { aim: move.aim as number } : {}) };
    if (move.technique !== undefined) {
        const known = reconcileNarrativeTechniques(state.narrativeTechniques, narrativeEntries(state)), technique = known.items.find(t => t.id === move.technique);
        const by = technique?.by.find(p => p.id === move.by);
        const here = by && technique && (by.id === HERO.id || fightHelpers(state, '', [by], ctx, fight).length > 0) && techniquesOf(known, by.id).includes(technique);
        if (!here || restLeft(now, technique, by.id) !== 0 || now.allies[by.id] === 0) return { error: 'cannotUse' };
        Object.assign(order, { technique, by });
    } else {
        if (!QUICK_ACTS.includes(move.act as QuickAct) || move.act === 'talk' && talkChance(fight, now) === undefined) return { error: 'cannotUse' };
        order.act = move.act as QuickAct;
    }
    fight.turns.push(turnOf(at, order, resolveFightTurn(fight, order, ctx), order.act ?? 'none', true));
    return { doc };
}
/** Plays on with the strongest attacks there are, move by move, as pressing the buttons would. */
export function playOut(state: State, ctx: FightContext): Changed {
    let next = state;
    for (let n = 0; n < AUTO_LIMIT; n++) {
        const { doc, fight } = openWith(next);
        if (!fight) return n > 0 ? { doc } : { error: 'noFight' };
        const items = reconcileNarrativeTechniques(state.narrativeTechniques, narrativeEntries(state)), now = fightNow(fight);
        const people = [HERO, ...fightHelpers(state, '', items.items.flatMap(t => t.by), ctx, fight).filter((p, i, all) => now.allies[p.id] !== 0 && all.findIndex(x => x.id === p.id) === i)];
        const best = people.flatMap(by => techniquesOf(items, by.id).filter(t => t.acts.includes('harm') && restLeft(now, t, by.id) === 0)
            .map(t => ({ technique: t.id, by: by.id, force: techniqueForce(t, fight.limitsOff === true) })))
            .sort((a, b) => Number(b.force.fell) - Number(a.force.fell) || b.force.power - a.force.power)[0];
        const made = quickMove(next, best ? { technique: best.technique, by: best.by } : { act: 'harm' }, ctx);
        if ('error' in made) return made;
        next = { ...next, narrativeFight: made.doc };
    }
    const { doc, fight } = openWith(next);
    if (fight) fight.turns[fight.turns.length - 1].end = 'left';
    return { doc };
}
/** The last move is one by button that no reply tells yet, and how it stood before is known. */
export const canTakeBack = (f: TalkFight): boolean => untoldTurns(f).length > 0 && (Boolean(f.leftAt) || f.turns.length > 1 || !cutShort(f));
/** Takes the last quick move back, unless a reply or a scene already tells it. */
export function takeBackMove(state: State): Changed {
    const { doc } = openWith(state), fight = doc.fights[doc.fights.length - 1], last = fight?.turns[fight.turns.length - 1];
    if (!fight || !last || !canTakeBack(fight) || !untoldTurns(fight).includes(last)) return { error: 'nothingBack' };
    if (fight.leftAt) { delete fight.leftAt; return { doc }; }
    if (fight.scenes?.some(x => x.to >= roundOf(last))) return { error: 'moveInScene' };
    fight.turns.pop();
    return { doc };
}
/** The story goes back to this message: what followed it by button goes too. At a scene, the moves up to the last one told stay. */
export function rewindFight(raw: unknown, entries: ReturnType<typeof narrativeEntries>): NarrativeFight {
    const doc = reconcileNarrativeFight(raw, entries), at = anchor(entries), scene = isFightScene(entries[entries.length - 1]?.id ?? '');
    return { ...doc, fights: doc.fights.map((f) => {
        const told = Math.max(0, ...(f.scenes ?? []).map(x => x.to)), cut = cutShort(f), turns = f.turns.filter(t => !t.quick || t.turnId !== at || roundOf(t) <= told);
        if (turns.length === 0 && (f.faded || cut)) {
            // Right where it began, nobody was hurt yet.
            if (at !== f.turnId || told > 0) return fade(f, at);
            const { faded: _faded, leftAt: _leftAt, ...fresh } = f;
            return { ...fresh, turns };
        }
        const { leftAt, ...rest } = f;
        return { ...rest, turns, ...(leftAt && (scene || leftAt !== at) ? { leftAt } : {}) };
    }) };
}
/** Quick moves that would go if this reply were written anew. */
export const movesAfter = (state: State, replyId: string): boolean => openWith(state).doc.fights.some(f => f.turns.some(t => t.quick && t.turnId === replyId));

export type FoeLook = 'fresh' | 'hurt' | 'reeling' | 'down';
export const lookOf = (left: number, full: number): FoeLook => left <= 0 ? 'down' : left >= full ? 'fresh' : left / full > .4 ? 'hurt' : 'reeling';
/** About how many of a horde still stand, to two leading digits. */
export function headsLeft(foe: Foe, left: number): number | undefined {
    if (foe.size !== 'horde') return undefined;
    const n = (foe.count ?? 100) * left / TOUGHNESS.horde, unit = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, n))) - 1);
    return Math.round(n / unit) * unit;
}
export const foeLook = (f: TalkFight, s: FightState, i: number): FoeLook => lookOf(s.foes[i], TOUGHNESS[f.foes[i].size]);
export const heroLook = (s: FightState): FoeLook => lookOf(s.hero, HERO_STAMINA);

function readFoes(raw: unknown, horde: boolean): Foe[] {
    return (Array.isArray(raw) ? raw : []).slice(0, MAX_FOES).flatMap((f): Foe[] => {
        const name = line(f?.name, 40), size = FOE_SIZES.includes(f?.size) ? f.size as FoeSize : 'tough';
        if (!name) return [];
        const mute = f.mute === true || f.talks === false ? { mute: true as const } : {};
        if (size !== 'horde') return [{ name, size, ...mute }];
        return [horde ? { name, size, count: whole(f.count, 10, 1_000_000), ...mute } : { name, size: 'strong', ...mute }];
    });
}
const shows = (entry: Parameters<typeof evidenceText>[0], quote: string): boolean =>
    looseText(quote).length >= 2 && looseText(evidenceText(entry)).includes(looseText(quote));

/** This reply was told of every quick move so far. */
function tell(fight: TalkFight, turnId: string): void {
    const fresh = untoldTurns(fight);
    if (fresh.length > 0) fight.told = [...(fight.told ?? []), { turnId, upTo: roundOf(fresh[fresh.length - 1]) }];
}
/** Stores the turn a reply told, or the fight it began. Undefined when there is nothing to store. */
export function recordFightReport(before: State, after: State, report: unknown, turnId: string, playerAction: string, ctx: FightContext): NarrativeFight | undefined {
    if (before.narrativeFight === undefined && (!ctx.on || !report)) return undefined;
    const entries = narrativeEntries(after), reply = entries.find(e => e.id === turnId && e.role === 'gm');
    const doc = reconcileNarrativeFight(before.narrativeFight, entries), fight = openFight(doc);
    const raw = report && typeof report === 'object' && !Array.isArray(report) ? report as Record<string, unknown> : {};
    if (!ctx.on || !reply) return before.narrativeFight === undefined ? undefined : doc;
    if (fight) {
        const order = readFightOrder(before, playerAction, fight, ctx);
        if (order) {
            const act = FIGHT_ACTS.includes(raw.act as FightAct) ? raw.act as FightAct : 'none';
            fight.turns.push(turnOf(turnId, order, resolveFightTurn(fight, order, ctx), act, false));
        } else tell(fight, turnId);
    } else {
        if (doc.fights.length > 0) tell(doc.fights[doc.fights.length - 1], turnId);
        const foes = readFoes(raw.foes, ctx.limitsOff === true), quote = line(raw.quote, 200);
        if (foes.length > 0 && shows(reply, quote)) doc.fights.push({ id: 'fight_' + narrativeDigest([turnId, foes]).slice(0, 16), turnId, foes, ...(ctx.limitsOff ? { limitsOff: true as const } : {}), ...(ctx.stats ? { stats: readStatValues(ctx.stats) } : {}), turns: [], ...(Array.isArray(raw.with) || line(raw.with, 40) ? { with: names([raw.with].flat()) } : {}) });
        else if (before.narrativeFight === undefined) return undefined;
    }
    doc.fights = doc.fights.slice(-MAX_FIGHTS);
    let moves = 0;
    [...doc.fights].reverse().forEach((f, i) => { moves += f.turns.length; if (i >= FULL_FIGHTS && moves > FULL_MOVES) f.turns = f.turns.slice(-1); });
    return doc;
}

/** The player leaves the fight by hand. It is tied to the last message, so taking that back reopens it. */
export function leaveFight(state: State): NarrativeFight | undefined {
    const entries = narrativeEntries(state), doc = reconcileNarrativeFight(state.narrativeFight, entries), fight = openFight(doc);
    const last = entries.filter(e => !isFightScene(e.id)).pop();
    if (!fight || !last) return undefined;
    fight.leftAt = last.id;
    return doc;
}

const START = `[Fights]
When the story truly comes to blows with someone who stands against the protagonist, add turn_result.fight {"foes": [{"name", "size": "weak"|"tough"|"strong"|"boss"HORDE, "talks": false if no words can reach it, like a beast}] (at most 3), "with": names of those at the scene, besides companions, who fight on the protagonist's side, "quote": exact words of this reply that show it begins} and stop at that moment, with nobody hurt yet. Not for quarrels, threats or sparring. From then on the program decides each move.`;
const GRADE_WORDS: Record<FightGrade, string> = { great: 'works better than hoped', good: 'works', partly: 'works only in part', miss: 'fails' };
const LOOK_WORDS: Record<FoeLook, string> = { fresh: 'unhurt', hurt: 'hurt', reeling: 'badly hurt', down: 'beaten' };
const END_WORDS: Record<FightEnd, string> = {
    won: 'The fight is over: the protagonist\'s side has won.', settled: 'The fight is over: it was settled by words.', fled: 'The fight is over: the protagonist got away.', left: 'The fight breaks off here with nobody winning.',
    lost: 'The fight is over: the protagonist can no longer stand. The protagonist does not die: tell what follows (rescue, capture, a loss), unless this adventure\'s own rules on game over are stricter.',
};

function describe(f: TalkFight, s: FightState, out?: FightOutcome): string {
    const foes = f.foes.map((foe, i) => {
        const heads = headsLeft(foe, s.foes[i]), look = heads === undefined ? LOOK_WORDS[foeLook(f, s, i)] : heads > 0 ? `about ${heads} still stand` : 'routed';
        return `${foe.name}: ${look}${out && s.held.includes(i) && s.foes[i] > 0 ? ', could not act this turn' : s.slowed.includes(i) && s.foes[i] > 0 ? ', slowed' : ''}`;
    });
    // A companion is only hit on a move of their own, so that move names them.
    const down = Object.keys(s.allies).filter(id => s.allies[id] <= 0).map(id => f.turns.find(t => t.after.allies[id] === 0)?.by ?? out?.hit).filter(Boolean);
    return [...foes, `protagonist: ${LOOK_WORDS[heroLook(s)]}`, ...down.map(name => `${name}: can fight no more`)].join('; ');
}

/** What one move did, for the page and for the GM alike. Undefined for a turn from before moves were recorded. */
export interface MoveFacts { n: number; who: string; quick: boolean; technique?: string; act?: FightAct; grade: FightGrade; words?: string; help?: { names: string[]; landed: boolean }; hit?: string; felt?: Felt[]; end?: FightEnd;
    foes: { name: string; look: FoeLook; heads?: number; harmed: boolean; held: boolean; slowed: boolean }[] }
const stateBefore = (f: TalkFight, round: number): FightState | undefined => round === 1 ? startOf(f) : f.turns.find(t => roundOf(t) === round - 1)?.after;
export function moveFacts(f: TalkFight, t: FightTurn): MoveFacts | undefined {
    const before = stateBefore(f, roundOf(t));
    if (!before || !t.grade) return undefined;
    const foes = f.foes.map((foe, i) => ({ name: foe.name, look: foeLook(f, t.after, i), heads: headsLeft(foe, t.after.foes[i]), harmed: t.after.foes[i] < before.foes[i], held: t.after.held.includes(i) && t.after.foes[i] > 0, slowed: t.after.slowed.includes(i) && t.after.foes[i] > 0 }))
        .filter(x => x.harmed || x.held || x.slowed);
    return { n: roundOf(t), who: t.by ?? '', quick: t.quick === true, technique: t.technique, act: t.act, grade: t.grade, words: t.words, help: t.help, hit: t.hit, felt: t.felt, end: t.end, foes };
}
const FELT_WORDS: Record<Felt, string> = {
    'power+': 'strength drives the blow deeper', 'power-': 'the blow lacks strength', 'mind+': 'strength of heart makes it go deeper', 'mind-': 'it lacks strength of heart', 'speed+': 'quickness helps', 'speed-': 'slowness hinders',
    'guard+': 'toughness and guard turn a blow aside', 'guard-': 'a weak guard lets a blow through', 'heart+': 'presence helps the words', 'heart-': 'the words lack presence' };
const feltText = (felt: readonly Felt[]): string => felt.map(x => FELT_WORDS[x]).join(', ');
const BUILD_WORDS: Record<HeroStat, [string, string]> = { power: ['strong', 'weak'], speed: ['quick', 'slow'], guard: ['hard to hurt', 'easy to hurt'], heart: ['strong of heart', 'faint of heart'] };
/** In a few words, and only what is out of the ordinary. */
function buildLine(stats: HeroStatValues | undefined): string {
    const parts = HERO_STATS.flatMap(k => !stats || stats[k] === ORDINARY ? [] : [(Math.abs(stats[k] - ORDINARY) > 1 ? 'very ' : '') + BUILD_WORDS[k][stats[k] > ORDINARY ? 0 : 1]]);
    return parts.length ? `The protagonist is ${parts.join(', ')}. The player set this; let it show in the telling, but never change it.` : '';
}
const ACT_WORDS: Record<FightAct, string> = { harm: 'attacks', hinder: 'tries to make an opening', talk: 'tries to settle it by words', flee: 'tries to get away', none: 'acts' };
function moveLine(m: MoveFacts): string {
    const who = m.who || 'the protagonist', said = m.words ? ` (the player's words: ${JSON.stringify(m.words)})` : '';
    const foes = m.foes.map(x => `${x.name} ${[x.harmed ? `is hit and now ${x.heads === undefined ? LOOK_WORDS[x.look] : x.heads > 0 ? `about ${x.heads} strong` : 'routed'}` : '', x.held ? 'cannot act' : x.slowed ? 'is slowed' : ''].filter(Boolean).join(', ')}`);
    return `${m.n}. ${who} ${m.technique ? `uses ${JSON.stringify(m.technique)}` : ACT_WORDS[m.act ?? 'none']}${said}: it ${GRADE_WORDS[m.grade]}. ${[m.help ? `${m.help.names.join(', ')} joined in${m.help.landed ? ' and landed a small blow' : ' without effect'}` : '', ...foes, m.hit === undefined ? 'nobody on the protagonist\'s side is hit' : `${m.hit || 'the protagonist'} is hit`, m.felt ? feltText(m.felt) : ''].filter(Boolean).join('; ')}.`;
}
/** All of a short run of moves; of a long one, those where something turned. */
function moveLines(f: TalkFight, turns: readonly FightTurn[]): string[] {
    const all = turns.flatMap((t) => { const m = moveFacts(f, t); return m ? [m] : []; });
    const weight = (m: MoveFacts): number => (m.end ? 9 : 0) + m.foes.filter(x => x.look === 'down' && x.harmed).length * 4 + (m.words ? 3 : 0) + (m.grade === 'great' ? 2 : 0) + (m.technique ? 1 : 0) + (m.hit !== undefined ? 1 : 0);
    const kept = new Set(all.length <= SUMMARY_LIMIT ? all : [...all].sort((a, b) => weight(b) - weight(a) || a.n - b.n).slice(0, SUMMARY_LIMIT));
    const lines: string[] = [];
    let gap = false;
    for (const m of all) {
        if (kept.has(m)) { lines.push(moveLine(m)); gap = false; }
        else if (!gap) { lines.push('(some moves of give and take)'); gap = true; }
    }
    return lines;
}
/** The quick moves since the last reply, for the GM to go on from. */
function summary(f: TalkFight): string {
    const turns = untoldTurns(f), end = fightEnd(f);
    if (turns.length === 0) return '';
    const from = roundOf(turns[0]), scenes = (f.scenes ?? []).filter(x => x.to >= from).map(x => x.from === x.to ? `move ${x.from}` : `moves ${x.from}-${x.to}`);
    return [end ? '[Fight just ended]' : '[Fight so far]', 'Since your last reply, the program decided these moves. None of it may change.', ...moveLines(f, turns), `Now: ${describe(f, fightNow(f))}.`, end ? END_WORDS[end] : '',
        scenes.length ? `Already told as scenes: ${scenes.join(', ')}. Do not tell them again.` : '', end ? 'Do not tell the fight move by move. Go on from here.' : ''].filter(Boolean).join('\n');
}

/** What the GM is told: the rule while there is peace, the decided turn while there is a fight. */
export function formatFightPrompt(state: State, playerAction: string, ctx: FightContext): string {
    if (!ctx.on) return '';
    const entries = narrativeEntries(state), fight = openFight(reconcileNarrativeFight(state.narrativeFight, entries));
    const known = [buildLine(fight ? fight.stats : ctx.stats), formatTechniques(reconcileNarrativeTechniques(state.narrativeTechniques, entries))].filter(Boolean).join('\n');
    const all = reconcileNarrativeFight(state.narrativeFight, entries).fights, newest = all[all.length - 1];
    const past = !newest ? '' : !newest.faded ? summary(newest) : newest.leftAt !== anchor(entries) ? '' : `[Fight broken off]\nThe story went back into the middle of a fight with ${newest.foes.map(f => f.name).join(', ')}, and it is not known how it stood. Go on from the story as it is told above. If they still fight, report the fight as one that begins now.`;
    if (!fight) return [past && past + '\n', START.replace('HORDE', ctx.limitsOff ? '|"horde", "count": heads of a horde' : ''), TECHNIQUE_REPORT_INSTRUCTION, known].filter(Boolean).join('\n');
    const order = readFightOrder(state, playerAction, fight, ctx), now = fightNow(fight);
    if (!order) return `${past && past + '\n\n'}[Fight, turn ${now.round + 1}]\nThe fight stands still for this message. ${describe(fight, now)}. Nobody is hurt in this reply.\n\n${known}`.trim();
    const out = resolveFightTurn(fight, order, ctx), t = order.technique, who = order.by && order.by.id !== HERO.id ? order.by.name : 'the protagonist';
    const hurt = (s: FightState): string => s.hero < now.hero ? 'The protagonist is hit.' : Object.keys(s.allies).some(id => s.allies[id] < (now.allies[id] ?? ALLY_STAMINA)) ? `${who} is hit instead.` : 'The protagonist is not hit.';
    const help = out.help ? `${out.help.names.join(', ')} ${out.help.names.length > 1 ? 'help' : 'helps'}, and the help ${out.help.landed ? 'lands a small blow' : 'does not land'}.` : '';
    const [depth, other] = [out.felt.filter(isDepth), out.felt.filter(x => !isDepth(x))].map(x => x.length ? ` (${feltText(x)})` : '');
    const told = t ? [`${who} uses ${JSON.stringify(t.name)}: it ${GRADE_WORDS[out.grade]}${depth}${other}. ${help ? help + ' ' : ''}${hurt(out.after)} Now: ${describe(fight, out.after, out)}.`, out.end ? END_WORDS[out.end] : '']
            : [`${order.unusable ? `${JSON.stringify(order.unusable)} cannot be used now, so the technique does not happen. ` : ''}The protagonist acts without a technique, and it ${GRADE_WORDS[out.grade]}${other}. ${hurt(out.after)}`,
                `If the action is an attack${depth}, then: ${help ? help + ' ' : ''}${describe(fight, out.ifHarm!, out)}.${endOf(out.ifHarm!) ? ' ' + END_WORDS[endOf(out.ifHarm!)!] : ''} If it is not: ${describe(fight, out.after, out)}.${out.end ? ' ' + END_WORDS[out.end] : ''}${out.grade === 'miss' ? '' : ` If it is "hinder", ${fight.foes[out.aim].name} is slowed too.`}`,
                `Add turn_result.fight {"act": "harm" (an attack), "hinder" (gets in a foe's way), "talk" (ends the fight by words), "flee" (gets away) or "none"}: what the action came to.${out.grade === 'miss' ? ' It failed, so nobody flees or settles this turn.' : out.grade === 'partly' ? ' It worked only in part, so words do not settle the fight this turn.' : ''}`];
    return [past && past + '\n', `[Fight, turn ${now.round + 1}]`, 'The program has decided this turn. Tell it as a scene in your own words, without numbers or these terms. Do not change who is hurt, who is beaten or who won, and do not start the next turn.',
        ...told, known ? '\n' + known : ''].filter(Boolean).join('\n');
}

/** One to six moves in a row that the player wants told. `seal` changes when any of them does. */
export function sceneMoves(state: State, fightId: unknown, from: unknown, to: unknown): { fight: TalkFight; from: number; to: number; seal: string } | { error: FightError } {
    const fight = openWith(state).doc.fights.find(f => f.id === fightId), [a, b] = [from, to].map(Number);
    const turns = fight?.turns.filter(t => roundOf(t) >= a && roundOf(t) <= b) ?? [];
    if (!fight || !(b >= a) || b - a >= SCENE_MOVES || turns.length !== b - a + 1 || turns.some(t => !moveFacts(fight, t))) return { error: 'pickMoves' };
    return { fight, from: a, to: b, seal: narrativeDigest([fight.id, anchor(narrativeEntries(state)), turns]) };
}
/** Asks for the scene alone. Only public words of the story go along. */
export function scenePrompt(state: State, fight: TalkFight, from: number, to: number, wish: string, language: string): string {
    const turns = fight.turns.filter(t => roundOf(t) >= from && roundOf(t) <= to), last = turns[turns.length - 1], used = new Set(turns.map(t => t.technique));
    const doc = reconcileNarrativeTechniques(state.narrativeTechniques, narrativeEntries(state));
    const story = narrativeEntries(state).filter(e => (e.role === 'gm' || e.role === 'user') && e.excludedFromPrompt !== true && !(e.utterance && e.utterance.scope !== 'public')).slice(-6)
        .map(e => `${e.role === 'gm' ? 'GM' : 'Player'}: ${e.content.slice(-1200)}`);
    return [`You are the narrator of an ongoing story. Tell one scene of a fight in it, in ${language}, in the voice and person of the story so far.`,
        'The program has decided what happens. Tell exactly these moves: add no other wound, blow, fall, escape or result, change none, and do not go on past the last one. Use no numbers and none of the terms below. Reply with the prose of the scene alone: no title, no JSON, no choices, no question to the player.',
        ['[The story so far]', ...story].join('\n'), formatTechniques({ ...doc, items: doc.items.filter(t => used.has(t.name)) }),
        ['[Before]', describe(fight, stateBefore(fight, from)!) + '.', '[The moves to tell]', ...turns.map(t => moveLine(moveFacts(fight, t)!)), '[After]', describe(fight, last.after) + '.', last.end === 'lost' ? 'The protagonist can no longer stand, but lives. End the scene at that moment: what the foes or anyone else do next is not decided yet.' : last.end ? END_WORDS[last.end] + ' End the scene there.' : 'The fight is not over: end the scene in the middle of it.'].join('\n'),
        wish ? `[How the player wants it told; it cannot change what happens]\n${wish}` : ''].filter(Boolean).join('\n\n');
}
/** The prose of a scene. Anything else that came with it is left out. */
export function readScene(reply: string): string | undefined {
    const text = reply.replace(/```(?:json)?\s*\{[\s\S]*?```/g, '').replace(/^```\w*\s*|\s*```$/g, '').trim();
    if (!text.startsWith('{')) return text.slice(0, 8000) || undefined;
    try { const raw = JSON.parse(text), told = raw.narration ?? raw.scene ?? raw.text ?? raw.turn_result?.narration; return typeof told === 'string' && told.trim() ? told.trim().slice(0, 8000) : undefined; }
    catch { return undefined; }
}
/** Puts a scene at the end of the conversation, or in place of one written before. Nothing but its text comes in. */
export function placeScene(state: State, scene: { fight: string; from: number; to: number; wish: string; seal: string; turnId: string; text: string }): State | undefined {
    const now = sceneMoves(state, scene.fight, scene.from, scene.to);
    if ('error' in now || now.seal !== scene.seal) return undefined;
    const { doc } = openWith(state), fight = doc.fights.find(f => f.id === scene.fight)!, old = state.entries.findIndex((e: any) => e?.id === scene.turnId);
    const entries = old >= 0 ? state.entries.map((e: any, i: number) => i === old ? { ...e, content: scene.text } : e) : [...state.entries, { id: scene.turnId, role: 'gm', sender: 'GM', content: scene.text }];
    fight.scenes = [...(fight.scenes ?? []).filter(x => x.turnId !== scene.turnId), { turnId: scene.turnId, from: scene.from, to: scene.to, ...(scene.wish ? { wish: scene.wish } : {}) }];
    return { ...state, entries, narrativeFight: doc };
}
