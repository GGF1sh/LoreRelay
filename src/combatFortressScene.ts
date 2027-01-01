/**
 * "Hold the fort": turrets with a firing arc, a mortar the player aims, ruins that
 * stop arrows, and enemy catapults whose shells can be seen coming and dodged
 * (docs/RTS_BATTLE_DESIGN.md §6). A developer scene with sample people; nothing in
 * the story or the UI starts it yet.
 *
 * Every number here is provisional (仮決め). Pure: same seed and commands, same battle.
 */

import { BattlefieldV1 } from './combatBattlefieldCore';
import { BRIDGE_TICK_RATE, FIGHT, KindId, member, raid, scatter } from './combatBridgeDefenceScene';
import { CommandInputLog } from './combatRtsCommandInputCore';
import { WeaponMount } from './combatWeaponsCore';
import { BattleSpec } from './gambitCombatCore';

const CELL = 10;
const COLS = 36;
const ROWS = 60;
/** [first column, last column, first row, last row] of each ruined house. */
const RUINS = [[5, 10, 22, 26], [22, 29, 17, 20], [14, 18, 32, 35], [28, 32, 33, 37]] as const;

/** What a bow gains by standing on a tower. */
const TOWER = { reach: 1.4, power: 1.5, hp: 160 };

export const FORTRESS_FIELD: BattlefieldV1 = {
    version: 1,
    cell: CELL,
    cells: Array.from({ length: ROWS }, (_, row) => Array.from({ length: COLS }, (_unused, col) =>
        row >= ROWS - 2 || RUINS.some(([x0, x1, y0, y1]) => col >= x0 && col <= x1 && row >= y0 && row <= y1) ? '#' : '.').join('')),
    objects: [{ id: 'gate', kind: 'gate', x: 180, y: 585, hw: 50, hh: 5, hp: 400 }],
    // Provisional: the west tower sees furthest but stands in front of the shields' line, the east one is safer.
    towers: [{ id: 'west', x: 110, y: 405, r: 9, ...TOWER }, { id: 'east', x: 250, y: 455, r: 9, ...TOWER }],
    objective: { type: 'defend', objectId: 'gate' },
    timeLimitTicks: BRIDGE_TICK_RATE * 60 * 5,
};

export const FORTRESS_WEAPONS = {
    ballista: { id: 'ballista', damage: 26, range: 190, cooldownSeconds: 1.1, arcDegrees: 130, turnDegrees: 70 },
    mortar: {
        id: 'mortar', damage: 80, range: 400, minRange: 90, cooldownSeconds: 4, turnDegrees: 90,
        flightSeconds: 1.6, blastRadius: 42, blastEdge: 0.25, arcing: true,
    },
    catapult: {
        id: 'catapult', damage: 70, range: 230, minRange: 60, cooldownSeconds: 5,
        flightSeconds: 2, blastRadius: 36, blastEdge: 0.25, arcing: true,
    },
} satisfies Record<string, WeaponMount>;

/** Steps out of a marked circle first, then fights as ordered. */
const WARY = [{ cond: 'danger_here', action: 'leave_danger' }, ...FIGHT];
const STILL = [{ cond: 'never', action: 'none' }];

const emplacement = (name: string, x: number, y: number, weapon: WeaponMount) => ({
    ...member(name, 'shield', x, y), role: 'Emplacement', max_hp: 260, hp: 260, move_speed: 0, radius: 12, frontGuard: undefined,
    face_x: 0, face_y: -1, gambits: STILL, weapons: [weapon],
});
const catapult = (name: string, x: number, y: number) => ({
    ...member(name, 'spear', x, y), role: 'Siege', max_hp: 150, hp: 150, move_speed: 15, radius: 12,
    attack_range: 200, attack: 6, gambits: raid(0), weapons: [FORTRESS_WEAPONS.catapult],
});

/** An archer who takes an empty tower nearby and then shoots from it instead of marching on. */
const climber = (name: string, x: number, y: number) => ({
    ...member(name, 'archer', x, y),
    gambits: [{ cond: 'tower_free', param: 170, action: 'climb_tower' }, raid(0)[0], { cond: 'on_tower', action: 'none' }, ...raid(0).slice(1)],
});

/** Goes past everybody for a tower with a bow on it, and for the gate when there is none. */
const sapper = (name: string, x: number, y: number) => ({
    ...member(name, 'spear', x, y), max_hp: 120, hp: 120, move_speed: 42, attack: 20, attack_range: 7,
    gambits: [{ cond: 'tower_held', action: 'assault_tower' }, ...raid(45)],
});

const WAVES: ReadonlyArray<{ atSecond: number; units: ReadonlyArray<readonly [KindId | 'catapult' | 'sapper', number]> }> = [
    { atSecond: 0, units: [['grunt', 20]] },
    { atSecond: 20, units: [['grunt', 24], ['archer', 8], ['catapult', 2]] },
    { atSecond: 34, units: [['sapper', 2]] },
    { atSecond: 48, units: [['grunt', 30], ['spear', 13], ['archer', 9], ['catapult', 3]] },
    { atSecond: 60, units: [['sapper', 3]] },
];

export const FORTRESS_ALLIES = ['hero', 'shield_1', 'shield_2', 'bow_1', 'bow_2', 'healer', 'ballista_1', 'ballista_2', 'mortar'] as const;

/** `seed` only moves where enemies appear. `command` is a CommandInputLog at BRIDGE_TICK_RATE. */
export function fortressDefenceSpec(seed = 1, command?: CommandInputLog, options: { towers?: boolean } = {}): BattleSpec {
    const allies = [
        ...([['hero', 'hero', 180, 440], ['shield_1', 'shield', 140, 430], ['shield_2', 'shield', 220, 430],
            ['bow_1', 'bow', 150, 490], ['bow_2', 'bow', 210, 490]] as const).map(([name, kind, x, y]) => ({ ...member(name, kind, x, y), gambits: WARY })),
        member('healer', 'healer', 180, 505),
        emplacement('ballista_1', 80, 470, FORTRESS_WEAPONS.ballista), emplacement('ballista_2', 280, 470, FORTRESS_WEAPONS.ballista),
        emplacement('mortar', 180, 545, FORTRESS_WEAPONS.mortar),
    ];
    const next = scatter(seed);
    const spawns: NonNullable<BattlefieldV1['spawns']> = [];
    const enemies = WAVES.flatMap((wave, waveIndex) => {
        const kinds = wave.units.flatMap(([kind, count]) => Array.from({ length: count }, () => kind));
        const units = kinds.map((kind, index) => {
            const name = `w${waveIndex + 1}_${kind}_${index + 1}`;
            // Sappers slip in along both edges, away from the crowd.
            const x = kind === 'sapper' ? (index % 2 ? 340 : 20) : Math.round(40 + next() * 280);
            const y = kind === 'sapper' ? 150 - index * 10 : 15 + (index % 6) * 14 + Math.round(next() * 8);
            return kind === 'catapult' ? catapult(name, x, y) : kind === 'sapper' ? sapper(name, x, y) : kind === 'archer' ? climber(name, x, y) : member(name, kind, x, y);
        });
        if (wave.atSecond > 0) spawns.push({ atTick: wave.atSecond * BRIDGE_TICK_RATE, units: units.map(unit => unit.name) });
        return units;
    });
    return {
        activePreset: 'fortress_defence',
        deltaSeconds: 1 / BRIDGE_TICK_RATE,
        viewport: { width: COLS * CELL, height: ROWS * CELL },
        participantOrder: [...allies, ...enemies].map(unit => unit.name),
        initialState: { units: { allies, enemies } },
        combatMode: 'mechanics_v1',
        field: { ...FORTRESS_FIELD, ...(options.towers === false ? { towers: [] } : {}), spawns },
        ...(command ? { command } : {}),
    };
}
