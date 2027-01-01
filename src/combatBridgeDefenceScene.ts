/**
 * "Hold the bridge": the first battle that uses terrain, posts, waves and a goal
 * together (docs/RTS_BATTLE_DESIGN.md, stage 1c). A developer scene with sample
 * people; nothing in the story or the UI starts it yet.
 *
 * Every number here is provisional (仮決め) and exists to be tuned after playing.
 * Pure: the same seed and commands always build the same battle.
 */

import { AbilityDefinition } from './combatAbilityTypes';
import { BattlefieldV1 } from './combatBattlefieldCore';
import { CommandInputLog } from './combatRtsCommandInputCore';
import { BattleSpec } from './gambitCombatCore';

export const BRIDGE_TICK_RATE = 30;
/** Ally ids, front line first. */
export const BRIDGE_ALLIES = ['hero', 'shield_1', 'shield_2', 'bow_1', 'bow_2', 'bow_3', 'healer'] as const;

const CELL = 10;
const COLS = 36;
const ROWS = 60;
/** The river runs across rows 25-31 and the bridge over it is four cells (40 units) wide: two shields fill it. */
const isRiver = (row: number) => row >= 25 && row <= 31;
const RIVER_ROW = `${'~'.repeat(16)}....${'~'.repeat(16)}`;

export const BRIDGE_FIELD: BattlefieldV1 = {
    version: 1,
    cell: CELL,
    cells: Array.from({ length: ROWS }, (_, row) =>
        isRiver(row) ? RIVER_ROW : row >= ROWS - 2 ? '#'.repeat(COLS) : '.'.repeat(COLS)),
    objects: [{ id: 'gate', kind: 'gate', x: 180, y: 585, hw: 50, hh: 5, hp: 300 }],
    objective: { type: 'defend', objectId: 'gate' },
    timeLimitTicks: BRIDGE_TICK_RATE * 60 * 5,
};

/** `range` is the gap between body edges. */
interface Kind {
    role: string; radius: number; hp: number; attack: number; defense: number; range: number;
    cooldown: number; speed: number; targets?: number; heal?: number; frontGuard?: number; gambits: object[];
}

export const FIGHT = [{ cond: 'enemy_in_range', action: 'attack_nearest' }, { cond: 'nearest_enemy_exists', action: 'move_to_nearest_enemy' }];
/** Goes for the gate, and turns on whoever comes within `sight` on the way. */
export const raid = (sight: number) => [
    { cond: 'enemy_in_range', action: 'attack_nearest' },
    { cond: 'enemy_too_close', param: sight, action: 'attack_nearest' },
    { cond: 'objective_standing', action: 'assault_objective' },
];

const KINDS = {
    hero: { role: 'Frontline', radius: 9, hp: 190, attack: 13, defense: 3, range: 22, cooldown: 0.8, speed: 62, targets: 4, gambits: FIGHT },
    shield: { role: 'Frontline', radius: 9.5, hp: 270, attack: 8, defense: 5, range: 8, cooldown: 1, speed: 46, frontGuard: 0.4, gambits: FIGHT },
    bow: { role: 'Shooter', radius: 8, hp: 80, attack: 11, defense: 0, range: 140, cooldown: 1.25, speed: 54, gambits: FIGHT },
    healer: {
        role: 'Medic', radius: 8, hp: 85, attack: 4, defense: 0, range: 84, cooldown: 1.7, speed: 52, heal: 14,
        gambits: [{ cond: 'ally_hp_below', param: 0.8, action: 'heal_lowest_hp_ally' }],
    },
    grunt: { role: 'Raider', radius: 7.5, hp: 42, attack: 10, defense: 1, range: 7, cooldown: 1, speed: 30, gambits: raid(45) },
    spear: { role: 'Raider', radius: 8.5, hp: 75, attack: 13, defense: 2, range: 16, cooldown: 1.3, speed: 26, gambits: raid(45) },
    archer: { role: 'Raider', radius: 7.5, hp: 34, attack: 8, defense: 0, range: 104, cooldown: 1.7, speed: 28, gambits: raid(0) },
} satisfies Record<string, Kind>;
export type KindId = keyof typeof KINDS;

const WAVES: ReadonlyArray<{ atSecond: number; units: ReadonlyArray<readonly [KindId, number]> }> = [
    { atSecond: 0, units: [['grunt', 16]] },
    { atSecond: 24, units: [['grunt', 18], ['archer', 5]] },
    { atSecond: 52, units: [['grunt', 20], ['spear', 10], ['archer', 7]] },
];

function strike(id: string, kind: Kind, effect: 'damage' | 'heal', magnitude: number): AbilityDefinition {
    const targets = effect === 'damage' ? kind.targets ?? 1 : 1;
    return {
        id, name: id, tier: 'normal',
        delivery: { shape: targets > 1 ? 'sweep' : 'single_target', range: kind.range, maxTargets: targets, falloff: 1, dodgeable: false, blockedByCover: false, pierces: false },
        effects: [{
            kind: effect, vector: 'physical', magnitude, targetRequirement: [],
            penetration: { barrier: 'blocked', armor: 'blocked', requiresBodyContact: false, requiresDamageDealt: false },
        }],
        auto: { cooldown: kind.cooldown, gambitTags: [] },
        scaleBehavior: { individual: 'full', huge: 'full', squad: 'full', fleet: 'full' },
        counters: [], tags: [],
    };
}

export function member(name: string, kindId: KindId, x: number, y: number) {
    const kind: Kind = KINDS[kindId];
    return {
        name, role: kind.role, max_hp: kind.hp, hp: kind.hp, attack: kind.attack, defense: kind.defense,
        heal_power: kind.heal ?? 0, move_speed: kind.speed, attack_range: kind.range, attack_cooldown: kind.cooldown,
        radius: kind.radius, pos_x: x, pos_y: y, gambits: kind.gambits,
        normalAttackAbility: strike(`${kindId}_strike`, kind, 'damage', kind.attack),
        ...(kind.heal ? { healAbility: strike(`${kindId}_heal`, kind, 'heal', kind.heal) } : {}),
        ...(kind.frontGuard !== undefined ? { frontGuard: kind.frontGuard } : {}),
    };
}

/** Repeatable scatter in [0, 1). Integer arithmetic only, so every machine agrees. */
export function scatter(seed: number): () => number {
    let a = seed | 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** `seed` only moves where enemies appear. `command` is a CommandInputLog at BRIDGE_TICK_RATE. */
export function bridgeDefenceSpec(seed = 1, command?: CommandInputLog): BattleSpec {
    const allies = [
        member('hero', 'hero', 180, 470), member('shield_1', 'shield', 145, 480), member('shield_2', 'shield', 215, 480),
        member('bow_1', 'bow', 130, 520), member('bow_2', 'bow', 180, 525), member('bow_3', 'bow', 230, 520),
        member('healer', 'healer', 180, 550),
    ];
    const next = scatter(seed);
    const spawns: NonNullable<BattlefieldV1['spawns']> = [];
    const enemies = WAVES.flatMap((wave, waveIndex) => {
        const kinds = wave.units.flatMap(([kind, count]) => Array.from({ length: count }, () => kind));
        const units = kinds.map((kind, index) => member(
            `w${waveIndex + 1}_${kind}_${index + 1}`, kind,
            Math.round(70 + next() * 220), 15 + (index % 6) * 14 + Math.round(next() * 8),
        ));
        if (wave.atSecond > 0) spawns.push({ atTick: wave.atSecond * BRIDGE_TICK_RATE, units: units.map(unit => unit.name) });
        return units;
    });
    return {
        activePreset: 'bridge_defence',
        deltaSeconds: 1 / BRIDGE_TICK_RATE,
        viewport: { width: COLS * CELL, height: ROWS * CELL },
        participantOrder: [...allies, ...enemies].map(unit => unit.name),
        initialState: { units: { allies, enemies } },
        combatMode: 'mechanics_v1',
        field: { ...BRIDGE_FIELD, spawns },
        ...(command ? { command } : {}),
    };
}
