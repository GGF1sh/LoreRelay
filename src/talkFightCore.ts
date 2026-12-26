// Fights inside the conversation (2.2). The GM says that one begins and against whom; the program decides each turn before the
// GM writes it; the reply only tells it. Every turn is stored with the reply that told it, so taking a reply back takes the turn back.
// The outcome depends on the fight, the turn and the words, so a rewrite of the reply does not roll again. No vscode/fs, no AI call.
import { narrativeDigest, narrativeEntries } from './narrativeMemoryCore';
import { evidenceText } from './narrativeKnowledgeCore';
import { looseText } from './narrativeInitiativeCore';
import { speaksOf, type PersonRef } from './narrativePeopleCore';
import { formatTechniques, HERO, reconcileNarrativeTechniques, saysTechnique, TECHNIQUE_REPORT_INSTRUCTION, techniqueForce, techniquesOf, type Technique } from './techniquesCore';

export const FOE_SIZES = ['weak', 'tough', 'strong', 'boss', 'horde'] as const;
export type FoeSize = typeof FOE_SIZES[number];
export interface Foe { name: string; size: FoeSize; /** Heads in a horde, for show. */ count?: number }
export type FightGrade = 'great' | 'good' | 'partly' | 'miss';
/** What an action without a technique came to, as the reply told it. */
export const FIGHT_ACTS = ['harm', 'hinder', 'flee', 'talk', 'none'] as const;
export type FightAct = typeof FIGHT_ACTS[number];
export type FightEnd = 'won' | 'lost' | 'fled' | 'settled' | 'left';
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
export interface FightTurn { turnId: string; after: FightState; by?: string; technique?: string; end?: FightEnd }
export interface TalkFight { id: string; turnId: string; foes: Foe[]; limitsOff?: true; turns: FightTurn[]; /** Ended by hand after this message. */ leftAt?: string }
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
const MAX_FOES = 3, MAX_FIGHTS = 60, FULL_FIGHTS = 3, SKIP_LIMIT = 60;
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
export function readNarrativeFight(raw: unknown): NarrativeFight {
    const doc = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, any> : {}, fights: TalkFight[] = [];
    for (const f of Array.isArray(doc.fights) ? doc.fights : []) {
        const id = line(f?.id, 60), turnId = line(f?.turnId, 128), foes = readFoes(f?.foes, true);
        if (!id || !turnId || foes.length === 0) continue;
        const turns = (Array.isArray(f.turns) ? f.turns : []).filter((t: any) => line(t?.turnId, 128)).map((t: any): FightTurn => ({
            turnId: line(t.turnId, 128), after: readState(t.after, foes.length), ...(line(t.by, 120) ? { by: line(t.by, 120) } : {}), ...(line(t.technique, 60) ? { technique: line(t.technique, 60) } : {}),
            ...(['won', 'lost', 'fled', 'settled', 'left'].includes(t.end) ? { end: t.end } : {}) }));
        fights.push({ id, turnId, foes, ...(f.limitsOff === true ? { limitsOff: true as const } : {}), turns, ...(line(f.leftAt, 128) ? { leftAt: line(f.leftAt, 128) } : {}) });
    }
    return { version: 1, fights: fights.slice(-MAX_FIGHTS) };
}

/** A fight goes with the reply that began it, and each turn with the reply that told it. */
export function reconcileNarrativeFight(raw: unknown, entries: ReturnType<typeof narrativeEntries>): NarrativeFight {
    const doc = readNarrativeFight(raw), ids = new Set(entries.map(e => e.id));
    return { version: 1, fights: doc.fights.filter(f => ids.has(f.turnId)).flatMap((f) => {
        const lost = f.turns.findIndex(t => !ids.has(t.turnId)), turns = lost < 0 ? f.turns : f.turns.slice(0, lost);
        const { leftAt, ...rest } = f;
        // Of an old fight only the last turn is kept. Once that is taken back, nobody knows how it stood.
        if (turns.length === 0 && f.turns.length > 0 && f.turns[0].after.round > 1) return [];
        return [{ ...rest, turns, ...(leftAt && ids.has(leftAt) ? { leftAt } : {}) }];
    }) };
}
export const fightEnd = (f: TalkFight): FightEnd | undefined => f.turns[f.turns.length - 1]?.end ?? (f.leftAt ? 'left' : undefined);
export const fightNow = (f: TalkFight): FightState => f.turns[f.turns.length - 1]?.after ?? startOf(f);
export function openFight(doc: NarrativeFight): TalkFight | undefined {
    const last = doc.fights[doc.fights.length - 1];
    return last && !fightEnd(last) ? last : undefined;
}

export interface FightContext {
    /** The rule is on. */
    on: boolean;
    limitsOff?: boolean;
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

/** Who can lend a technique: the party, and other people the last reply or the player just spoke of, unless they are known to be elsewhere. */
export function fightHelpers(state: State, words: string, people: readonly PersonRef[], ctx: FightContext): PersonRef[] {
    const party = ctx.companions ?? {}, names = [...Object.values(party), ...Object.values(ctx.npcNames ?? {})];
    const last = [...narrativeEntries(state)].reverse().find(e => e.role === 'gm' && e.excludedFromPrompt !== true), here = state.world?.currentLocationId;
    return people.filter((p) => {
        if (p.id === HERO.id) return false;
        if (p.id in party) return true;
        const at = p.id.startsWith('npc:') ? ctx.npcLocations?.[p.id.slice(4)] : undefined;
        if (typeof here === 'string' && at && at !== here) return false;
        return p.name !== '' && [last ? evidenceText(last) : '', words].some(text => speaksOf(text, p.name, names));
    });
}

export interface FightOrder { skip?: true; technique?: Technique; by?: PersonRef; /** A name in the brackets that nobody here can use now. */ unusable?: string; words: string }
const restKey = (t: Technique, by: string): string => `${t.id}|${by}`;
export function restLeft(now: FightState, t: Technique, by: string): number {
    const until = now.rest[restKey(t, by)];
    return until === undefined ? 0 : until < 0 ? -1 : Math.max(0, until - now.round - 1);
}
/** Reads 〔technique〕, 〔companion: technique〕 or 〔⏩ …〕 at the start of the message. Without them, a technique named in the words
 *  counts too: the choices the GM offers name them. A companion's counts only together with the companion's name. */
export function readFightOrder(state: State, playerAction: string, fight: TalkFight, ctx: FightContext): FightOrder | undefined {
    const words = fightWords(state, playerAction);
    if (words === undefined) return undefined;
    const mark = /^(?:\d+\. )?(?:\[covert\]\s*)?〔([^〕\n]{1,100})〕/.exec(words)?.[1]?.trim();
    if (mark?.startsWith('⏩')) return { words, skip: true };
    const doc = reconcileNarrativeTechniques(state.narrativeTechniques, narrativeEntries(state));
    if (!mark) {
        const said = doc.items.filter(t => saysTechnique(words, t.name, ctx.japanese)).sort((a, b) => b.name.length - a.name.length)[0];
        const text = looseText(words), names = [...Object.values(ctx.companions ?? {}), ...Object.values(ctx.npcNames ?? {}), ...(said?.by ?? []).map(p => p.name)].map(looseText);
        const user = said && (fightHelpers(state, '', said.by, ctx).find(p => speaksOf(text, looseText(p.name), names)) ?? said.by.find(p => p.id === HERO.id));
        return user ? readMark(user.id === HERO.id ? said.name : `${user.name}: ${said.name}`, words, state, doc, fight, ctx) : { words };
    }
    return readMark(mark, words, state, doc, fight, ctx);
}
function readMark(mark: string, words: string, state: State, doc: ReturnType<typeof reconcileNarrativeTechniques>, fight: TalkFight, ctx: FightContext): FightOrder {
    const split = /^(.*?)[:：](.*)$/.exec(mark);
    const [who, name] = split ? [split[1].trim(), split[2].trim()] : ['', mark];
    const known = doc.items.find(t => looseText(t.name) === looseText(name)), now = fightNow(fight);
    const people = known ? who ? fightHelpers(state, '', known.by, ctx).filter(p => looseText(p.name) === looseText(who)) : known.by.filter(p => p.id === HERO.id) : [];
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
    end?: FightEnd;
    /** Fight turns told at once. */
    skipped?: number;
}
const standing = (s: FightState): number[] => s.foes.flatMap((hp, i) => hp > 0 ? [i] : []);
const endOf = (s: FightState): FightEnd | undefined => standing(s).length === 0 ? 'won' : s.hero <= 0 ? 'lost' : undefined;

function oneTurn(fight: TalkFight, order: FightOrder, before: FightState, party: Record<string, string> = {}): FightOutcome {
    const now: FightState = structuredClone(before), t = order.technique, by = order.by?.id ?? HERO.id, limitsOff = fight.limitsOff === true;
    now.round++;
    const next = chances(fight.id, now.round, t?.id ?? '', by, looseText(order.words).slice(0, 400));
    const force = t ? techniqueForce(t, limitsOff) : undefined, roll = next();
    let at = roll < .15 ? 0 : roll < .65 ? 1 : roll < .9 ? 2 : 3;
    if (now.edge && at > 0) at--;
    if (force?.sure && at > 1) at = 1;
    const grade = GRADES[at], well = grade === 'great' || grade === 'good', up = standing(now);
    delete now.edge;
    // 城門の兵 is meant, not the 兵 in it.
    const named = up.filter(i => order.words.includes(fight.foes[i].name)).sort((a, b) => fight.foes[b].name.length - fight.foes[a].name.length)[0], aim = named ?? up[0];
    const reached = [aim, ...up.filter(i => i !== aim)].slice(0, force?.targets ?? 1);
    const lasting = new Set(now.slowed), stopped = new Set<number>(), slowed = new Set<number>();
    let guard = 1, blow = 0;
    const strike = (s: FightState, power: number, foes: readonly number[], fell = false, crowd = false): void => {
        if (grade === 'miss') return;
        const base = grade === 'partly' ? Math.ceil(power / 2) : grade === 'great' && power > 0 ? power + 1 : power;
        for (const i of foes) s.foes[i] = fell ? 0 : Math.max(0, s.foes[i] - base - (crowd && fight.foes[i].size === 'horde' && base > 0 ? 2 : 0));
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
        const hit = next() < Math.min(1, chance) * guard, side = next();
        blow = hit ? Math.max(...left.map(i => fight.foes[i].size === 'boss' ? 2 : 1)) : 0;
        for (const s of ifHarm ? [now, ifHarm] : [now]) {
            if (by !== HERO.id && side < .5) s.allies[by] = Math.max(0, (s.allies[by] ?? ALLY_STAMINA) - blow);
            else s.hero = Math.max(0, s.hero - blow);
        }
    }
    for (const s of ifHarm ? [now, ifHarm] : [now]) { s.held = [...stopped]; s.slowed = [...slowed]; }
    return { grade, after: now, ...(ifHarm ? { ifHarm } : {}), aim, ...(help ? { help } : {}), ...(endOf(now) ? { end: endOf(now) } : {}) };
}

/** Decides the turn. Called when the GM is asked and again when the reply is stored; both give the same answer. */
export function resolveFightTurn(state: State, fight: TalkFight, order: FightOrder, ctx: FightContext): FightOutcome {
    if (!order.skip) return oneTurn(fight, order, fightNow(fight), ctx.companions);
    const doc = reconcileNarrativeTechniques(state.narrativeTechniques, narrativeEntries(state));
    let now = fightNow(fight), out: FightOutcome | undefined, n = 0;
    while (n < SKIP_LIMIT && !out?.end) {
        const people = [HERO, ...fightHelpers(state, '', doc.items.flatMap(t => t.by), ctx).filter(p => now.allies[p.id] !== 0)];
        const best = people.flatMap(by => techniquesOf(doc, by.id).filter(t => t.acts.includes('harm') && restLeft(now, t, by.id) === 0)
            .map(technique => ({ technique, by, force: techniqueForce(technique, fight.limitsOff === true) })))
            .sort((a, b) => Number(b.force.fell) - Number(a.force.fell) || b.force.power - a.force.power)[0];
        const step = oneTurn(fight, { words: order.words, ...(best ? { technique: best.technique, by: best.by } : {}) }, now, ctx.companions);
        now = step.ifHarm ?? step.after;
        out = { ...step, after: now, ifHarm: undefined, end: endOf(now) };
        n++;
    }
    return { ...out!, skipped: n, ...(out!.end ? {} : { end: 'left' as const }) };
}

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
        if (size !== 'horde') return [{ name, size }];
        return [horde ? { name, size, count: whole(f.count, 10, 1_000_000) } : { name, size: 'strong' }];
    });
}
const shows = (entry: Parameters<typeof evidenceText>[0], quote: string): boolean =>
    looseText(quote).length >= 2 && looseText(evidenceText(entry)).includes(looseText(quote));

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
            const out = resolveFightTurn(before, fight, order, ctx), act = FIGHT_ACTS.includes(raw.act as FightAct) ? raw.act as FightAct : 'none';
            const well = out.grade === 'great' || out.grade === 'good', state = out.ifHarm && act === 'harm' ? out.ifHarm : out.after;
            if (out.ifHarm && act === 'hinder' && out.grade !== 'miss') state.slowed = [...new Set([...state.slowed, out.aim])];
            const away = out.ifHarm && state.hero > 0 ? act === 'talk' && well ? 'settled' as const : act === 'flee' && out.grade !== 'miss' ? 'fled' as const : undefined : undefined;
            const end = away ?? out.end ?? endOf(state);
            fight.turns.push({ turnId, after: state, ...(order.by && order.by.id !== HERO.id ? { by: order.by.name } : {}), ...(order.technique ? { technique: order.technique.name } : {}), ...(end ? { end } : {}) });
        }
    } else {
        const foes = readFoes(raw.foes, ctx.limitsOff === true), quote = line(raw.quote, 200);
        if (foes.length > 0 && shows(reply, quote)) doc.fights.push({ id: 'fight_' + narrativeDigest([turnId, foes]).slice(0, 16), turnId, foes, ...(ctx.limitsOff ? { limitsOff: true as const } : {}), turns: [] });
        else if (before.narrativeFight === undefined) return undefined;
    }
    doc.fights = doc.fights.slice(-MAX_FIGHTS);
    doc.fights.slice(0, -FULL_FIGHTS).forEach((f) => { f.turns = f.turns.slice(-1); });
    return doc;
}

/** The player leaves the fight by hand. It is tied to the last message, so taking that back reopens it. */
export function leaveFight(state: State): NarrativeFight | undefined {
    const entries = narrativeEntries(state), doc = reconcileNarrativeFight(state.narrativeFight, entries), fight = openFight(doc);
    if (!fight || entries.length === 0) return undefined;
    fight.leftAt = entries[entries.length - 1].id;
    return doc;
}

const START = `[Fights]
When the story truly comes to blows with someone who stands against the protagonist, add turn_result.fight {"foes": [{"name", "size": "weak"|"tough"|"strong"|"boss"HORDE}] (at most 3), "quote": exact words of this reply that show it begins} and stop at that moment, with nobody hurt yet. Not for quarrels, threats or sparring. From then on the program decides each turn.`;
const GRADE_WORDS: Record<FightGrade, string> = { great: 'works better than hoped', good: 'works', partly: 'works only in part', miss: 'fails' };
const LOOK_WORDS: Record<FoeLook, string> = { fresh: 'unhurt', hurt: 'hurt', reeling: 'badly hurt', down: 'beaten' };
const END_WORDS: Record<FightEnd, string> = {
    won: 'The fight is over: the protagonist\'s side has won.', settled: 'The fight is over: it was settled by words.', fled: 'The fight is over: the protagonist got away.', left: 'The fight breaks off here with nobody winning.',
    lost: 'The fight is over: the protagonist can no longer stand. The protagonist does not die: tell what follows (rescue, capture, a loss), unless this adventure\'s own rules on game over are stricter.',
};

function describe(f: TalkFight, s: FightState, out?: FightOutcome): string {
    const foes = f.foes.map((foe, i) => {
        const heads = headsLeft(foe, s.foes[i]), look = heads === undefined ? LOOK_WORDS[foeLook(f, s, i)] : heads > 0 ? `about ${heads} still stand` : 'routed';
        return `${foe.name}: ${look}${out && s.held.includes(i) && s.foes[i] > 0 ? ', could not act this turn' : out && s.slowed.includes(i) && s.foes[i] > 0 ? ', slowed' : ''}`;
    });
    return [...foes, `protagonist: ${LOOK_WORDS[heroLook(s)]}`].join('; ');
}

/** What the GM is told: the rule while there is peace, the decided turn while there is a fight. */
export function formatFightPrompt(state: State, playerAction: string, ctx: FightContext): string {
    if (!ctx.on) return '';
    const entries = narrativeEntries(state), fight = openFight(reconcileNarrativeFight(state.narrativeFight, entries));
    const known = formatTechniques(reconcileNarrativeTechniques(state.narrativeTechniques, entries));
    if (!fight) return [START.replace('HORDE', ctx.limitsOff ? '|"horde", "count": heads of a horde' : ''), TECHNIQUE_REPORT_INSTRUCTION, known].filter(Boolean).join('\n');
    const order = readFightOrder(state, playerAction, fight, ctx), now = fightNow(fight);
    if (!order) return `[Fight, turn ${now.round + 1}]\nThe fight stands still for this message. ${describe(fight, now)}. Nobody is hurt in this reply.\n\n${known}`.trim();
    const out = resolveFightTurn(state, fight, order, ctx), t = order.technique, who = order.by && order.by.id !== HERO.id ? order.by.name : 'the protagonist';
    const hurt = (s: FightState): string => s.hero < now.hero ? 'The protagonist is hit.' : Object.keys(s.allies).some(id => s.allies[id] < (now.allies[id] ?? ALLY_STAMINA)) ? `${who} is hit instead.` : 'The protagonist is not hit.';
    const help = out.help ? `${out.help.names.join(', ')} ${out.help.names.length > 1 ? 'help' : 'helps'}, and the help ${out.help.landed ? 'lands a small blow' : 'does not land'}.` : '';
    const told = out.skipped ? [`The rest of the fight is told at once (${out.skipped} turns). At its end: ${describe(fight, out.after)}.`, out.end ? END_WORDS[out.end] : '']
        : t ? [`${who} uses ${JSON.stringify(t.name)}: it ${GRADE_WORDS[out.grade]}. ${help ? help + ' ' : ''}${hurt(out.after)} Now: ${describe(fight, out.after, out)}.`, out.end ? END_WORDS[out.end] : '']
            : [`${order.unusable ? `${JSON.stringify(order.unusable)} cannot be used now, so the technique does not happen. ` : ''}The protagonist acts without a technique, and it ${GRADE_WORDS[out.grade]}. ${hurt(out.after)}`,
                `If the action is an attack, then: ${help ? help + ' ' : ''}${describe(fight, out.ifHarm!, out)}.${endOf(out.ifHarm!) ? ' ' + END_WORDS[endOf(out.ifHarm!)!] : ''} If it is not: ${describe(fight, out.after, out)}.`,
                `Add turn_result.fight {"act": "harm" (an attack), "hinder" (gets in a foe's way), "talk" (ends the fight by words), "flee" (gets away) or "none"}: what the action came to.${out.grade === 'miss' ? ' It failed, so nobody flees or settles this turn.' : out.grade === 'partly' ? ' It worked only in part, so words do not settle the fight this turn.' : ''}`,
                out.end === 'lost' ? END_WORDS.lost : ''];
    return [`[Fight, turn ${now.round + 1}]`, 'The program has decided this turn. Tell it as a scene in your own words, without numbers or these terms. Do not change who is hurt, who is beaten or who won, and do not start the next turn.',
        ...told, known ? '\n' + known : ''].filter(Boolean).join('\n');
}
