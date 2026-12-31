/**
 * "One tank against a squad": a big body in parts, slow to turn, met by the captain and
 * the squad of combatCaptainScene (docs/RTS_BATTLE_DESIGN.md §6.14). Head-on its armour
 * shrugs everything off; round the side the tracks can be broken, and arrows silence the
 * turret. A developer scene; nothing in the story or the UI starts it yet.
 *
 * Every number here is provisional (仮決め). Pure: same seed and commands, same battle.
 */

import { BattlefieldV1 } from './combatBattlefieldCore';
import { BRIDGE_TICK_RATE, FIGHT, member, scatter } from './combatBridgeDefenceScene';
import { CAPTAIN_SQUAD_SIZE, CaptainOptions, captainWith, DRILL, trooper, WATCHFUL } from './combatCaptainScene';
import { striking } from './combatMusouScene';
import { UnitPart } from './combatPartsCore';
import { CommandInputLog } from './combatRtsCommandInputCore';
import { WeaponMount } from './combatWeaponsCore';
import { BattleSpec } from './gambitCombatCore';

const CELL = 10;
const COLS = 52;
const ROWS = 72;
const WIDTH = COLS * CELL;
const HEIGHT = ROWS * CELL;

/** Ruins to break the cannon's view with. Column, row, width, height. */
const RUINS: ReadonlyArray<readonly [number, number, number, number]> = [
    [9, 40, 6, 4], [36, 41, 6, 4], [21, 47, 5, 3], [6, 21, 5, 5], [41, 20, 5, 5],
];
const inRuins = (col: number, row: number) => RUINS.some(([x, y, w, h]) => col >= x && col < x + w && row >= y && row < y + h);

export const TANK_FIELD: BattlefieldV1 = {
    version: 1,
    cell: CELL,
    cells: Array.from({ length: ROWS }, (_, row) => Array.from({ length: COLS }, (_unused, col) => (inRuins(col, row) ? '#' : '.')).join('')),
    timeLimitTicks: BRIDGE_TICK_RATE * 60 * 4,
};

export const TANK_PARTS: readonly UnitPart[] = [
    { id: 'turret', role: 'turret', hp: 110, maxHp: 110, high: true },
    { id: 'front', role: 'armor', mountDegrees: 0, arcDegrees: 120, hp: 900, maxHp: 900 },
    { id: 'engine', role: 'engine', mountDegrees: 180, arcDegrees: 80, hp: 260, maxHp: 260 },
    { id: 'track_right', role: 'drive', mountDegrees: 90, arcDegrees: 160, hp: 240, maxHp: 240 },
    { id: 'track_left', role: 'drive', mountDegrees: -90, arcDegrees: 160, hp: 240, maxHp: 240 },
];

const CANNON: WeaponMount = {
    id: 'cannon', part: 'turret', damage: 44, range: 300, minRange: 34, cooldownSeconds: 4.2, turnDegrees: 50, flightSeconds: 1, blastRadius: 40, blastEdge: 0.4, knockback: 14,
};
const GUN: WeaponMount = { id: 'gun', damage: 7, range: 125, cooldownSeconds: 0.45, arcDegrees: 70, turnDegrees: 90 };
const RAM: WeaponMount = { id: 'ram', damage: 42, range: 46, cooldownSeconds: 5, arcDegrees: 90, fixed: true, sweepDegrees: 110, windupSeconds: 1.1, knockback: 26 };

/** Leads the squad with nobody at the controls: round to the side first, then in. */
const HUNT = [
    WATCHFUL, ...DRILL, { cond: 'squad_short', param: CAPTAIN_SQUAD_SIZE, action: 'call_squad' }, { cond: 'before_quarry', param: 260, action: 'circle_quarry' },
    { cond: 'squad_ready', param: 0.6, action: 'charge_squad' }, { cond: 'enemy_in_range', action: 'attack_nearest' },
    { cond: 'quarry_standing', action: 'advance_on_quarry' }, ...FIGHT,
];

/** `seed` only moves where people stand. `command` is a CommandInputLog at BRIDGE_TICK_RATE. */
export function tankSpec(seed = 1, command?: CommandInputLog, parts: readonly UnitPart[] = TANK_PARTS, options: CaptainOptions = {}): BattleSpec {
    const next = scatter(seed);
    const middle = WIDTH / 2;
    const jitter = () => Math.round((next() - 0.5) * 10);
    const own = { leader: 'hero', gambits: [WATCHFUL, ...FIGHT] };
    const allies = [
        { ...member('hero', 'hero', middle, 560), max_hp: 260, hp: 260, move_speed: 66, gambits: HUNT, ...captainWith(options) },
        ...Array.from({ length: 12 }, (_, i) => trooper(`squad_hand_${i + 1}`, 'hand', middle - 60 + (i % 6) * 24 + jitter(), 590 + Math.floor(i / 6) * 24, own)),
        ...Array.from({ length: 5 }, (_, i) => trooper(`squad_bow_${i + 1}`, 'bow', middle - 50 + i * 24 + jitter(), 645, { ...own, move_speed: 58 })),
        { ...member('squad_healer_1', 'healer', middle, 670), move_speed: 58, leader: 'hero' },
        // Two small posts of local soldiers who can be called in.
        ...[60, WIDTH - 60].flatMap((x, side) => Array.from({ length: 5 }, (_, i) => trooper(`ally${side + 1}_foot_${i + 1}`, 'foot', x + ((i % 3) - 1) * 22, 480 + Math.floor(i / 3) * 24 + jitter(), {
            move_speed: 40, gambits: [WATCHFUL, { cond: 'enemy_in_range', action: 'attack_nearest' }, { cond: 'enemy_too_close', param: 120, action: 'attack_nearest' }],
        }))),
    ];
    const tank = {
        ...striking(member('tank', 'spear', middle + jitter(), 150), 8, 1.2, 3), role: 'Tank', max_hp: 1200, hp: 1200, radius: 32, attack_range: 6, move_speed: 24, turnDegrees: 26, gambits: FIGHT,
        weapons: [CANNON, GUN, RAM], parts: parts.map(part => ({ ...part })), officer: 1,
    };
    const enemies = [
        tank,
        ...Array.from({ length: 6 }, (_, i) => trooper(`foe1_foot_${i + 1}`, 'foot', middle + (i < 3 ? -1 : 1) * (70 + (i % 3) * 22), 175 + jitter())),
        ...Array.from({ length: 4 }, (_, i) => trooper(`foe1_bow_${i + 1}`, 'bow', middle + (i - 1.5) * 34, 85 + jitter())),
    ];
    return {
        activePreset: 'tank_against_a_squad',
        deltaSeconds: 1 / BRIDGE_TICK_RATE,
        viewport: { width: WIDTH, height: HEIGHT },
        participantOrder: [...allies, ...enemies].map(unit => unit.name),
        initialState: { units: { allies, enemies } },
        combatMode: 'mechanics_v1',
        field: { ...TANK_FIELD, objective: { type: 'slay', unitId: 'tank', keepId: 'hero' } },
        ...(command ? { command } : {}),
    };
}
