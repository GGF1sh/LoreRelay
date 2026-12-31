/**
 * "One against a hundred": one light-footed hero, moved by hand or left to gambits,
 * among enemies whose heavy blows are shown before they land
 * (docs/RTS_BATTLE_DESIGN.md §6). A developer scene with sample people; nothing in
 * the story or the UI starts it yet.
 *
 * Every number here is provisional (仮決め). Pure: same seed and commands, same battle.
 */

import { BattlefieldV1 } from './combatBattlefieldCore';
import { BRIDGE_TICK_RATE, FIGHT, member, scatter } from './combatBridgeDefenceScene';
import { CommandInputLog } from './combatRtsCommandInputCore';
import { SiegeGauge } from './combatSiegeCore';
import { WeaponMount } from './combatWeaponsCore';
import { BattleSpec } from './gambitCombatCore';

const CELL = 10;
const COLS = 36;
const ROWS = 60;

export const MUSOU_FIELD: BattlefieldV1 = {
    version: 1,
    cell: CELL,
    cells: Array.from({ length: ROWS }, () => '.'.repeat(COLS)),
    timeLimitTicks: BRIDGE_TICK_RATE * 60 * 5,
};

export const MUSOU_WEAPONS = {
    /** The hero's big one: only when told, all around, and it breaks wind-ups. */
    whirl: { id: 'whirl', damage: 60, range: 78, cooldownSeconds: 7, sweepDegrees: 360, manual: true, knockback: 34 },
    cleave: { id: 'cleave', damage: 40, range: 62, cooldownSeconds: 2.8, sweepDegrees: 100, windupSeconds: 0.9 },
    pike: { id: 'pike', damage: 34, range: 105, cooldownSeconds: 3.2, sweepDegrees: 24, windupSeconds: 0.7 },
    bomb: { id: 'bomb', damage: 30, range: 210, minRange: 50, cooldownSeconds: 4.5, flightSeconds: 1.5, blastRadius: 30, blastEdge: 0.4, arcing: true },
    slam: { id: 'slam', damage: 70, range: 110, cooldownSeconds: 4, sweepDegrees: 140, windupSeconds: 1.2 },
    stomp: { id: 'stomp', damage: 55, range: 60, cooldownSeconds: 7, sweepDegrees: 360, windupSeconds: 1 },
} satisfies Record<string, WeaponMount>;

/** The small fry never strike: they crowd in, and this fills. */
export const MUSOU_SIEGE: SiegeGauge = { reach: 34, loneSeconds: 2.5, drainSeconds: 1.5, relief: 0.05, damage: 30 };

const CLOSE_IN = [{ cond: 'enemy_in_range', action: 'none' }, { cond: 'nearest_enemy_exists', action: 'move_to_nearest_enemy' }];
/** Steps out of what is about to land, then fights: what the hero does with nobody at the controls. */
const WARY = [
    { cond: 'sweep_would_catch', param: 6, action: 'unleash_sweep' }, { cond: 'danger_here', param: 0.3, action: 'leave_danger' }, { cond: 'opening', action: 'flank' },
    { cond: 'siege_above', param: 0.6, action: 'break_away' }, ...FIGHT,
];

type Foe = 'grunt' | 'captain' | 'pikeman' | 'bomber' | 'ogre';
/** `near` is how close it comes before it stops and lets its weapon work. */
const HEAVIES: Record<Exclude<Foe, 'grunt'>, { hp: number; speed: number; radius: number; near: number; weapons: WeaponMount[] }> = {
    captain: { hp: 95, speed: 30, radius: 10, near: 36, weapons: [MUSOU_WEAPONS.cleave] },
    pikeman: { hp: 60, speed: 28, radius: 8.5, near: 80, weapons: [MUSOU_WEAPONS.pike] },
    bomber: { hp: 40, speed: 26, radius: 8, near: 170, weapons: [MUSOU_WEAPONS.bomb] },
    ogre: { hp: 620, speed: 24, radius: 20, near: 60, weapons: [MUSOU_WEAPONS.slam, MUSOU_WEAPONS.stomp] },
};

/** The same person with a different everyday blow. */
export function striking(base: ReturnType<typeof member>, attack: number, cooldown: number, targets = 1) {
    const blow = base.normalAttackAbility;
    return {
        ...base, attack, attack_cooldown: cooldown,
        normalAttackAbility: {
            ...blow, auto: { ...blow.auto, cooldown }, delivery: { ...blow.delivery, maxTargets: targets },
            effects: blow.effects.map(effect => ({ ...effect, magnitude: attack })),
        },
    };
}

function foe(name: string, kind: Foe, x: number, y: number) {
    if (kind === 'grunt') {
        return { ...member(name, 'grunt', x, y), max_hp: 24, hp: 24, attack_range: 6, gambits: CLOSE_IN, presses: true };
    }
    const heavy = HEAVIES[kind];
    return {
        ...member(name, 'spear', x, y), role: 'Heavy', max_hp: heavy.hp, hp: heavy.hp, move_speed: heavy.speed, radius: heavy.radius,
        attack_range: heavy.near, gambits: CLOSE_IN, weapons: heavy.weapons,
    };
}

const WAVES: ReadonlyArray<{ atSecond: number; units: ReadonlyArray<readonly [Foe, number]> }> = [
    { atSecond: 0, units: [['grunt', 20], ['captain', 2]] },
    { atSecond: 14, units: [['grunt', 22], ['captain', 3], ['pikeman', 3]] },
    { atSecond: 32, units: [['grunt', 24], ['captain', 3], ['pikeman', 3], ['bomber', 3]] },
    { atSecond: 52, units: [['grunt', 12], ['captain', 3], ['bomber', 2], ['ogre', 1]] },
];

/** `seed` only moves where enemies appear. `command` is a CommandInputLog at BRIDGE_TICK_RATE. */
export function musouSpec(seed = 1, command?: CommandInputLog): BattleSpec {
    const allies = [{
        ...striking(member('hero', 'hero', 180, 330), 26, 0.4, 6), max_hp: 360, hp: 360, move_speed: 170, attack_range: 28,
        gambits: WARY, lightFooted: true, siege: MUSOU_SIEGE, weapons: [MUSOU_WEAPONS.whirl],
    }];
    const next = scatter(seed);
    const spawns: NonNullable<BattlefieldV1['spawns']> = [];
    const enemies = WAVES.flatMap((wave, waveIndex) => {
        const kinds = wave.units.flatMap(([kind, count]) => Array.from({ length: count }, () => kind));
        const units = kinds.map((kind, index) => {
            // Ranks along the top and bottom edges by turns, so the hero is always between them.
            const row = 25 + (Math.floor(index / 2) % 4) * 16 + Math.round(next() * 6);
            return foe(`w${waveIndex + 1}_${kind}_${index + 1}`, kind, Math.round(35 + next() * 290), index % 2 ? ROWS * CELL - row : row);
        });
        if (wave.atSecond > 0) spawns.push({ atTick: wave.atSecond * BRIDGE_TICK_RATE, units: units.map(unit => unit.name) });
        return units;
    });
    return {
        activePreset: 'one_against_a_hundred',
        deltaSeconds: 1 / BRIDGE_TICK_RATE,
        viewport: { width: COLS * CELL, height: ROWS * CELL },
        participantOrder: [...allies, ...enemies].map(unit => unit.name),
        initialState: { units: { allies, enemies } },
        combatMode: 'mechanics_v1',
        field: { ...MUSOU_FIELD, spawns },
        ...(command ? { command } : {}),
    };
}
