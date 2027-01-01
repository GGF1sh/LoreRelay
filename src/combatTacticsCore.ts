/**
 * Tactics: a list of "whom, then what", read from the top (docs/RTS_BATTLE_DESIGN.md
 * §6.17). The first line that finds somebody and whose skill is ready is what a
 * person does. Unlike the older `{ cond, action }` gambits, the condition picks the
 * target, so "the foe winding up a blow" can be paired with any skill.
 *
 * Definitions and target picking only; gambitCombatCore carries them out. Pure.
 */

export interface Skill {
    id: string;
    /** Whom it is used on. `self` skills may follow any condition: somebody found means go. */
    on: 'foe' | 'ally' | 'fallen' | 'self';
    /** Gap between body edges. */
    range: number;
    cooldownSeconds: number;
    /** Stands still this long first. Being stunned, or dodging, breaks it off. */
    castSeconds?: number;
    /** Reaches everyone of the target's side this near to the target's centre. */
    radius?: number;
    damage?: number;
    /** Ignores armour and shields. */
    pierce?: boolean;
    /** Times the damage against somebody stunned. */
    stunnedBonus?: number;
    stunSeconds?: number;
    /** Breaks off the target's cast or wind-up, even when it cannot be stunned. */
    interrupts?: boolean;
    heal?: number;
    /** Back on their feet with this share of full health. */
    revive?: number;
    /** Damage the target will be spared. Does not add up: the larger one stays. */
    ward?: number;
    /** Foes this near to the user go for the user for a while. */
    taunt?: { radius: number; seconds: number };
}

/** What everyone can do besides skills. */
export const PLAIN_MOVES = ['attack', 'dodge', 'back_off'] as const;
export type PlainMove = typeof PLAIN_MOVES[number];

export interface Tactic {
    target: TacticTarget;
    /** Share of health, number of foes, or distance, depending on the target. */
    param?: number;
    /** A skill's id, or a plain move. */
    use: string;
    off?: boolean;
}

export interface Cast { skill: string; target: string; rule: number; startTick: number; endTick: number; }
export interface SkillEvent { tick: number; unit: string; skill: string; target: string; phase: 'cast' | 'done' | 'broken'; x: number; y: number; radius?: number; }

interface Body { name: string; hp: number; max_hp: number; defense: number; heal_power: number; attack_range: number; frontGuard?: number; }

/** What a person can tell about the battle when choosing. */
export interface TacticView<T extends Body> {
    self: T;
    foes: readonly T[];
    /** Living, the chooser included. */
    friends: readonly T[];
    fallen: readonly T[];
    gap(a: T, b: T): number;
    /** Casting or winding up. */
    preparing(unit: T): boolean;
    stunned(unit: T): boolean;
    /** Whom the first of the side last struck. */
    marked: string | null;
    /** Somebody who should not be fought hand to hand. */
    frail(unit: T): boolean;
}

type Pick = <T extends Body>(view: TacticView<T>, param: number) => T | null;
const FAR_SHOOTER = 60;
const CLUSTER_REACH = 45;

/** The one with the least `cost`; the earlier one on a tie. */
function least<T>(list: readonly T[], cost: (item: T) => number): T | null {
    let best: T | null = null;
    let low = Infinity;
    for (const item of list) {
        const c = cost(item);
        if (c < low) { low = c; best = item; }
    }
    return best;
}
const near = <T extends Body>(view: TacticView<T>, list: readonly T[]): T | null => least(list, foe => view.gap(view.self, foe));
const hurt = <T extends Body>(list: readonly T[], share: number): T | null => least(list.filter(unit => unit.hp < unit.max_hp * share), unit => unit.hp / unit.max_hp);

/** `param` is the value used when a line gives none; 0 means it takes none. */
export const TACTIC_TARGETS = {
    foe_nearest: { on: 'foe', param: 0, pick: view => near(view, view.foes) },
    foe_weakest: { on: 'foe', param: 0, pick: view => least(view.foes, foe => foe.hp) },
    foe_toughest: { on: 'foe', param: 0, pick: view => least(view.foes, foe => -foe.max_hp) },
    foe_marked: { on: 'foe', param: 0, pick: view => view.foes.find(foe => foe.name === view.marked) ?? null },
    foe_preparing: { on: 'foe', param: 0, pick: view => near(view, view.foes.filter(foe => view.preparing(foe))) },
    foe_stunned: { on: 'foe', param: 0, pick: view => near(view, view.foes.filter(foe => view.stunned(foe))) },
    foe_healer: { on: 'foe', param: 0, pick: view => near(view, view.foes.filter(foe => foe.heal_power > 0)) },
    foe_shooter: { on: 'foe', param: 0, pick: view => near(view, view.foes.filter(foe => foe.attack_range >= FAR_SHOOTER)) },
    foe_armoured: { on: 'foe', param: 0, pick: view => near(view, view.foes.filter(foe => foe.defense >= 6 || foe.frontGuard !== undefined)) },
    foe_frail: { on: 'foe', param: 0, pick: view => near(view, view.foes.filter(foe => view.frail(foe))) },
    foe_cluster: {
        on: 'foe', param: 3,
        pick: (view, count) => {
            const around = (foe: (typeof view.foes)[number]) => view.foes.filter(other => view.gap(foe, other) <= CLUSTER_REACH || other === foe).length;
            return least(view.foes.filter(foe => around(foe) >= count), foe => -around(foe) * 1e4 + view.gap(view.self, foe));
        },
    },
    foe_on_frail: {
        on: 'foe', param: 40,
        pick: (view, reach) => {
            const frail = view.friends.filter(friend => view.frail(friend));
            const closest = (foe: (typeof view.foes)[number]) => Math.min(Infinity, ...frail.map(friend => view.gap(foe, friend)));
            return least(view.foes.filter(foe => closest(foe) <= reach), closest);
        },
    },
    foe_close: { on: 'foe', param: 40, pick: (view, reach) => near(view, view.foes.filter(foe => view.gap(view.self, foe) <= reach)) },
    ally_hurt: { on: 'ally', param: 0.7, pick: (view, share) => hurt(view.friends, share) },
    ally_beset: {
        on: 'ally', param: 2,
        pick: (view, count) => {
            const pressed = (friend: (typeof view.friends)[number]) => view.foes.filter(foe => view.gap(foe, friend) <= 20).length;
            return least(view.friends.filter(friend => pressed(friend) >= count), friend => -pressed(friend));
        },
    },
    ally_fallen: { on: 'fallen', param: 0, pick: view => near(view, view.fallen) },
    self_hurt: { on: 'ally', param: 0.5, pick: (view, share) => (view.self.hp < view.self.max_hp * share ? view.self : null) },
    self_beset: { on: 'ally', param: 2, pick: (view, count) => (view.foes.filter(foe => view.gap(view.self, foe) <= 25).length >= count ? view.self : null) },
} satisfies Record<string, { on: 'foe' | 'ally' | 'fallen'; param: number; pick: Pick }>;
export type TacticTarget = keyof typeof TACTIC_TARGETS;

/** Can these two stand in one line? */
export function tacticFits(target: TacticTarget, use: string, skills: readonly Skill[]): boolean {
    if (use === 'dodge' || use === 'back_off') return true;
    if (use === 'attack') return TACTIC_TARGETS[target].on === 'foe';
    const skill = skills.find(item => item.id === use);
    return skill !== undefined && (skill.on === 'self' || skill.on === TACTIC_TARGETS[target].on);
}

export function pickTarget<T extends Body>(view: TacticView<T>, tactic: Tactic): T | null {
    const rule: { param: number; pick: Pick } = TACTIC_TARGETS[tactic.target];
    return rule.pick(view, tactic.param ?? rule.param);
}

/** What is wrong with a person's skills or tactics; null when nothing is. */
export function tacticsProblem(skills: unknown, tactics: unknown): string | null {
    if (skills === undefined && tactics === undefined) return null;
    const known: Skill[] = [];
    if (skills !== undefined && !Array.isArray(skills)) return 'skills';
    const amount = (value: unknown, max: number) => value === undefined || (typeof value === 'number' && value >= 0 && value <= max);
    for (const raw of (skills ?? []) as Skill[]) {
        if (!raw || typeof raw.id !== 'string' || !raw.id || (PLAIN_MOVES as readonly string[]).includes(raw.id) || known.some(skill => skill.id === raw.id)) return 'skill id';
        if (!['foe', 'ally', 'fallen', 'self'].includes(raw.on) || typeof raw.range !== 'number' || typeof raw.cooldownSeconds !== 'number') return `skill ${raw.id}`;
        if (![raw.range, raw.radius, raw.damage, raw.heal, raw.ward, raw.taunt?.radius].every(value => amount(value, 1e4))
            || ![raw.cooldownSeconds, raw.castSeconds, raw.stunSeconds, raw.stunnedBonus, raw.taunt?.seconds].every(value => amount(value, 600)) || !amount(raw.revive, 1)) return `skill ${raw.id}`;
        known.push(raw);
    }
    if (tactics === undefined) return null;
    if (!Array.isArray(tactics) || tactics.length > 16) return 'tactics';
    for (const [index, raw] of (tactics as Tactic[]).entries()) {
        if (!raw || !Object.prototype.hasOwnProperty.call(TACTIC_TARGETS, raw.target) || !amount(raw.param, 1e4) || !tacticFits(raw.target, raw.use, known)) return `tactic ${index + 1}`;
    }
    return null;
}

/** Seconds before a person with a `dodge` line notices a warning. */
const REFLEX = 0.3;
/** The fields to put on a unit for these tactics. The gambit is how the core knows who minds warnings. */
export function tacticFields(tactics: readonly Tactic[]): { tactics: Tactic[]; gambits: object[] } {
    const minds = tactics.some(tactic => tactic.use === 'dodge' && !tactic.off);
    return { tactics: tactics.map(tactic => ({ ...tactic })), gambits: minds ? [{ cond: 'danger_here', action: 'leave_danger', param: REFLEX }] : [{ cond: 'never', action: 'none' }] };
}
