/**
 * "A captain in a great battle": two hosts push at each other while the player leads one
 * squad, calling it in, charging with it, and going for the enemy general
 * (docs/RTS_BATTLE_DESIGN.md §6.13). A developer scene with sample people; nothing in the
 * story or the UI starts it yet.
 *
 * Every number here is provisional (仮決め). Pure: same seed and commands, same battle.
 */

import { BattlefieldV1 } from './combatBattlefieldCore';
import { BRIDGE_TICK_RATE, FIGHT, member, scatter } from './combatBridgeDefenceScene';
import { CommandInputLog } from './combatRtsCommandInputCore';
import { striking } from './combatMusouScene';
import { Formation } from './combatFormationCore';
import { Recovery } from './combatRecoveryCore';
import { WeaponMount } from './combatWeaponsCore';
import { BattleSpec } from './gambitCombatCore';

const CELL = 10;
const COLS = 64;
const ROWS = 90;
const WIDTH = COLS * CELL;
const HEIGHT = ROWS * CELL;

/** Woods on both sides of the middle: room to slip round the flanks, not to march a host through. */
const WOODS: ReadonlyArray<readonly [number, number, number, number]> = [
    [11, 36, 7, 5], [46, 36, 7, 5], [12, 50, 6, 5], [46, 50, 6, 5], [15, 22, 5, 4], [44, 22, 5, 4],
];
const inWoods = (col: number, row: number) => WOODS.some(([x, y, w, h]) => col >= x && col < x + w && row >= y && row < y + h);

export const CAPTAIN_FIELD: BattlefieldV1 = {
    version: 1,
    cell: CELL,
    cells: Array.from({ length: ROWS }, (_, row) => Array.from({ length: COLS }, (_unused, col) => (inWoods(col, row) ? '#' : '.')).join('')),
    timeLimitTicks: BRIDGE_TICK_RATE * 60 * 5,
};

const GREAT_BLADE: WeaponMount = { id: 'great_blade', damage: 42, range: 52, cooldownSeconds: 4.5, sweepDegrees: 130, windupSeconds: 1.1 };

export const WATCHFUL = { cond: 'danger_here', param: 0.35, action: 'leave_danger' };
/** Stays put until someone comes within `sight`. */
const guard = (sight: number) => [WATCHFUL, { cond: 'enemy_in_range', action: 'attack_nearest' }, { cond: 'enemy_too_close', param: sight, action: 'attack_nearest' }];
/** Losses are made up from soldiers standing near when the squad is called in. */
export const CAPTAIN_SQUAD_SIZE = 18;
/** Closes into a ring when foes are on three sides, and goes back to its own shape once they are not. */
export const DRILL = [{ cond: 'beset', param: 60, action: 'form_ring' }, { cond: 'ring_done', param: 90, action: 'form_own' }];
/** Leads a squad with nobody at the controls: keeps it together, charges when it is, and goes for the general. */
const LEAD = [
    WATCHFUL, ...DRILL, { cond: 'squad_short', param: CAPTAIN_SQUAD_SIZE, action: 'call_squad' }, { cond: 'squad_ready', param: 0.7, action: 'charge_squad' }, { cond: 'enemy_in_range', action: 'attack_nearest' },
    { cond: 'squad_scattered', param: 0.6, action: 'none' }, { cond: 'quarry_standing', action: 'advance_on_quarry' }, ...FIGHT,
];

type Trooper = 'foot' | 'bow' | 'officer' | 'hand' | 'guard';
const TROOPERS: Record<Trooper, { base: 'spear' | 'archer' | 'hero'; hp: number; speed: number; radius: number; attack: number; more?: Record<string, unknown> }> = {
    foot: { base: 'spear', hp: 80, speed: 27, radius: 7.5, attack: 8, more: { enlists: true } },
    bow: { base: 'archer', hp: 40, speed: 27, radius: 7, attack: 6 },
    officer: { base: 'spear', hp: 240, speed: 26, radius: 9.5, attack: 14, more: { officer: 0.3 } },
    hand: { base: 'spear', hp: 95, speed: 58, radius: 7.5, attack: 11 },
    guard: { base: 'spear', hp: 120, speed: 40, radius: 8.5, attack: 12 },
};

export function trooper(name: string, kind: Trooper, x: number, y: number, extra: Record<string, unknown> = {}) {
    const { base, hp, speed, radius, attack, more } = TROOPERS[kind];
    return { ...striking(member(name, base, x, y), attack, base === 'archer' ? 1.7 : 1.3), role: 'Trooper', max_hp: hp, hp, move_speed: speed, radius, gambits: FIGHT, ...more, ...extra };
}

/** When each side's next company marches in, from its own edge. */
const RELIEF_SECONDS = [30, 60, 90, 120];

/** The captain's own people are hardier than the rank and file, so that the worn live to be relieved. */
export const PICKED = { hand: { max_hp: 130, hp: 130 }, bow: { max_hp: 60, hp: 60 } } as const;

export interface CaptainOptions {
    /** Turns recovery on. */
    mending?: boolean;
    /** The shape the squad starts in. Default: loosely around the leader. */
    formation?: Formation;
    /** The captain shoots from behind the squad instead of fighting hand to hand. */
    bow?: boolean;
}
const { attack, attack_cooldown, attack_range, normalAttackAbility } = striking(member('hero', 'bow', 0, 0), 22, 1);
const BOW_CAPTAIN = { role: 'Shooter', max_hp: 200, hp: 200, attack, attack_cooldown, attack_range, normalAttackAbility };
/** What the options change about the captain. */
export const captainWith = (options: CaptainOptions) => ({
    ...(options.mending ? { recovery: MENDING } : {}), ...(options.formation ? { formation: options.formation } : {}),
    ...(options.bow ? BOW_CAPTAIN : {}),
});

/** Whether to have this at all is undecided, so scenes take it as a switch. */
export const MENDING: Recovery = { leech: 0.05, quietReach: 150, squadQuietReach: 45, restAfterSeconds: 4, restPerSecond: 0.03, spoils: 0.1 };

/** `seed` only moves where people stand. `command` is a CommandInputLog at BRIDGE_TICK_RATE. */
export function captainSpec(seed = 1, command?: CommandInputLog, options: CaptainOptions = {}): BattleSpec {
    const next = scatter(seed);
    const middle = WIDTH / 2;
    const jitter = () => Math.round((next() - 0.5) * 8);
    /** Ranks of eight either side of the middle; `back` is the way its rear lies. */
    const company = (prefix: string, foot: number, bows: number, front: number, back: 1 | -1, officerAt?: number) => {
        const place = (index: number, rank: number) => [middle + ((index % 8) - 3.5) * 24 + jitter(), front + back * (rank * 22) + jitter()] as const;
        const units = Array.from({ length: foot }, (_, i) => trooper(`${prefix}_foot_${i + 1}`, 'foot', ...place(i, Math.floor(i / 8))));
        const ranks = Math.ceil(foot / 8);
        units.push(...Array.from({ length: bows }, (_, i) => trooper(`${prefix}_bow_${i + 1}`, 'bow', ...place(i, ranks + Math.floor(i / 8)))));
        if (officerAt !== undefined) units.push(trooper(`${prefix}_officer_1`, 'officer', middle + officerAt, front + back * (ranks * 22 + 8)));
        return units;
    };
    const hero = {
        ...member('hero', 'hero', middle - 150, 640), max_hp: 260, hp: 260, move_speed: 66, gambits: LEAD, ...captainWith(options),
    };
    const squad = [
        ...Array.from({ length: 13 }, (_, i) => trooper(`squad_hand_${i + 1}`, 'hand', middle - 190 + (i % 5) * 20, 665 + Math.floor(i / 5) * 20, { ...PICKED.hand, leader: 'hero', gambits: [WATCHFUL, ...FIGHT] })),
        ...Array.from({ length: 4 }, (_, i) => trooper(`squad_bow_${i + 1}`, 'bow', middle - 180 + i * 20, 730, { ...PICKED.bow, leader: 'hero', move_speed: 58, gambits: [WATCHFUL, ...FIGHT] })),
    ];
    const healer = { ...member('squad_healer_1', 'healer', middle - 160, 735), move_speed: 58, leader: 'hero' };
    const allies = [hero, ...squad, healer, ...company('ally1', 24, 6, 540, 1, -40), ...company('ally2', 16, 4, 650, 1, 50)];
    const general = {
        ...member('general', 'spear', middle, 95), role: 'General', max_hp: 700, hp: 700, radius: 12, move_speed: 34, gambits: guard(120),
        weapons: [GREAT_BLADE], officer: 1,
    };
    const enemies = [
        general,
        ...Array.from({ length: 12 }, (_, i) => trooper(`guard_guard_${i + 1}`, 'guard', middle + ((i % 6) - 2.5) * 30, 130 + Math.floor(i / 6) * 24, { gambits: guard(130) })),
        // Pickets where the ways round the flanks come out.
        ...[90, WIDTH - 90].flatMap((x, side) => Array.from({ length: 6 }, (_, i) => trooper(`picket${side + 1}_${i < 4 ? 'guard' : 'bow'}_${i + 1}`, i < 4 ? 'guard' : 'bow', x + ((i % 2) - 0.5) * 30, 300 - Math.floor(i / 2) * 26, { gambits: guard(i < 4 ? 110 : 150) }))),
        ...company('foe1', 24, 7, 400, -1, -40), ...company('foe2', 24, 6, 290, -1, 50),
    ];
    const spawns: NonNullable<BattlefieldV1['spawns']> = [];
    RELIEF_SECONDS.forEach((second, index) => {
        const ours = company(`ally${index + 3}`, 8, 2, 850, 1);
        const theirs = company(`foe${index + 3}`, 8, 3, 40, -1);
        allies.push(...ours);
        enemies.push(...theirs);
        spawns.push({ atTick: second * BRIDGE_TICK_RATE, units: [...ours, ...theirs].map(unit => unit.name) });
    });
    return {
        activePreset: 'captain_in_a_great_battle',
        deltaSeconds: 1 / BRIDGE_TICK_RATE,
        viewport: { width: WIDTH, height: HEIGHT },
        participantOrder: [...allies, ...enemies].map(unit => unit.name),
        initialState: { units: { allies, enemies } },
        combatMode: 'mechanics_v1',
        field: { ...CAPTAIN_FIELD, spawns, objective: { type: 'slay', unitId: 'general', keepId: 'hero' } },
        ...(command ? { command } : {}),
    };
}
