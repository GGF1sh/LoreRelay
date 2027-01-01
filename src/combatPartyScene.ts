/**
 * "Five on the road": a party of four to six, each with skills and tactics of their
 * own, against waves that ask for different answers (docs/RTS_BATTLE_DESIGN.md §6.17).
 * A developer scene with sample people; the practice battlefield plays it.
 *
 * Every number here is provisional (仮決め). Pure: same seed and tactics, same battle.
 */

import { BattlefieldV1 } from './combatBattlefieldCore';
import { BRIDGE_TICK_RATE, member, scatter } from './combatBridgeDefenceScene';
import { CommandInputLog } from './combatRtsCommandInputCore';
import { Skill, Tactic, tacticFields } from './combatTacticsCore';
import { WeaponMount } from './combatWeaponsCore';
import { BattleSpec } from './gambitCombatCore';

export const PARTY_ROLES = ['knight', 'fighter', 'ranger', 'mage', 'cleric', 'rogue'] as const;
export type PartyRole = typeof PARTY_ROLES[number];
/** Who goes unless told otherwise. Four to six may. */
export const PARTY_DEFAULT: readonly PartyRole[] = ['knight', 'fighter', 'ranger', 'mage', 'cleric'];

interface Role { base: 'hero' | 'shield' | 'bow' | 'healer'; role: string; hp: number; attack: number; defense: number; range: number; cooldown: number; speed: number; skills: Skill[]; at: [number, number]; }

const ROLES: Record<PartyRole, Role> = {
    knight: {
        base: 'shield', role: 'Frontline', hp: 300, attack: 9, defense: 5, range: 8, cooldown: 1, speed: 52, at: [180, 415],
        skills: [
            { id: 'taunt', on: 'self', range: 0, cooldownSeconds: 9, taunt: { radius: 95, seconds: 6 } },
            { id: 'bash', on: 'foe', range: 10, cooldownSeconds: 5, damage: 14, stunSeconds: 1.6, interrupts: true },
        ],
    },
    fighter: {
        base: 'hero', role: 'Frontline', hp: 210, attack: 15, defense: 3, range: 14, cooldown: 0.8, speed: 62, at: [215, 425],
        skills: [
            { id: 'cleave', on: 'foe', range: 14, cooldownSeconds: 6, damage: 24, radius: 34 },
            { id: 'crush', on: 'foe', range: 12, cooldownSeconds: 6, castSeconds: 0.5, damage: 50, pierce: true },
        ],
    },
    ranger: {
        base: 'bow', role: 'Shooter', hp: 120, attack: 13, defense: 1, range: 140, cooldown: 1.1, speed: 60, at: [145, 470],
        skills: [
            { id: 'snipe', on: 'foe', range: 200, cooldownSeconds: 6, castSeconds: 0.8, damage: 48 },
            { id: 'pin', on: 'foe', range: 140, cooldownSeconds: 8, damage: 8, stunSeconds: 1.4, interrupts: true },
        ],
    },
    mage: {
        base: 'healer', role: 'Support', hp: 100, attack: 6, defense: 0, range: 110, cooldown: 1.3, speed: 52, at: [215, 480],
        skills: [
            { id: 'fireball', on: 'foe', range: 150, cooldownSeconds: 5, castSeconds: 1.1, damage: 32, radius: 40 },
            { id: 'lance', on: 'foe', range: 150, cooldownSeconds: 4, castSeconds: 0.9, damage: 42, pierce: true },
        ],
    },
    cleric: {
        base: 'healer', role: 'Medic', hp: 120, attack: 5, defense: 1, range: 90, cooldown: 1.4, speed: 54, at: [180, 500],
        skills: [
            { id: 'heal', on: 'ally', range: 120, cooldownSeconds: 2.2, castSeconds: 0.5, heal: 46 },
            { id: 'ward', on: 'ally', range: 120, cooldownSeconds: 9, ward: 60 },
            { id: 'raise', on: 'fallen', range: 60, cooldownSeconds: 18, castSeconds: 2.5, revive: 0.45 },
        ],
    },
    rogue: {
        base: 'hero', role: 'Skirmisher', hp: 140, attack: 12, defense: 1, range: 9, cooldown: 0.6, speed: 82, at: [110, 430],
        skills: [
            { id: 'vital', on: 'foe', range: 9, cooldownSeconds: 5, damage: 26, stunnedBonus: 2.5 },
            { id: 'trip', on: 'foe', range: 12, cooldownSeconds: 7, damage: 6, stunSeconds: 1.3, interrupts: true },
        ],
    },
};
export const PARTY_SKILLS: Record<PartyRole, readonly Skill[]> = Object.fromEntries(PARTY_ROLES.map(role => [role, ROLES[role].skills])) as unknown as Record<PartyRole, readonly Skill[]>;

export type PartyTactics = Partial<Record<PartyRole, readonly Tactic[]>>;
const DODGE: Tactic = { target: 'self_beset', use: 'dodge' };
const STRIKE: Tactic = { target: 'foe_nearest', use: 'attack' };

/** Lists to start from. */
export const PARTY_PLANS: Record<'balanced' | 'brawl', Record<PartyRole, Tactic[]>> = {
    balanced: {
        knight: [{ target: 'foe_preparing', use: 'bash' }, DODGE, { target: 'foe_on_frail', param: 50, use: 'taunt' }, { target: 'self_beset', param: 1, use: 'taunt' }, { target: 'foe_on_frail', param: 40, use: 'attack' }, STRIKE],
        fighter: [DODGE, { target: 'foe_armoured', use: 'crush' }, { target: 'foe_cluster', param: 3, use: 'cleave' }, { target: 'foe_on_frail', param: 40, use: 'attack' }, STRIKE],
        ranger: [DODGE, { target: 'foe_preparing', use: 'pin' }, { target: 'foe_healer', use: 'snipe' }, { target: 'foe_shooter', use: 'snipe' }, { target: 'foe_close', param: 35, use: 'back_off' }, { target: 'foe_marked', use: 'attack' }, STRIKE],
        mage: [DODGE, { target: 'foe_cluster', param: 3, use: 'fireball' }, { target: 'foe_armoured', use: 'lance' }, { target: 'foe_close', param: 35, use: 'back_off' }, { target: 'foe_toughest', use: 'lance' }, STRIKE],
        cleric: [DODGE, { target: 'ally_hurt', param: 0.35, use: 'heal' }, { target: 'ally_fallen', use: 'raise' }, { target: 'ally_hurt', param: 0.75, use: 'heal' }, { target: 'ally_beset', param: 2, use: 'ward' }, { target: 'foe_close', param: 35, use: 'back_off' }, STRIKE],
        rogue: [DODGE, { target: 'foe_preparing', use: 'trip' }, { target: 'foe_stunned', use: 'vital' }, { target: 'foe_healer', use: 'attack' }, { target: 'foe_shooter', use: 'attack' }, STRIKE],
    },
    /** Everyone simply hits whatever is nearest. */
    brawl: { knight: [STRIKE], fighter: [STRIKE], ranger: [STRIKE], mage: [STRIKE], cleric: [STRIKE], rogue: [STRIKE] },
};

const CELL = 10;
const COLS = 36;
const ROWS = 60;
/** [first column, last column, first row, last row] of rocks. */
export const PARTY_ROCKS = [[4, 8, 26, 29], [27, 31, 23, 26], [15, 18, 14, 16]] as const;
export const PARTY_FIELD: BattlefieldV1 = {
    version: 1,
    cell: CELL,
    cells: Array.from({ length: ROWS }, (_, row) => Array.from({ length: COLS }, (_unused, col) =>
        PARTY_ROCKS.some(([x0, x1, y0, y1]) => col >= x0 && col <= x1 && row >= y0 && row <= y1) ? '#' : '.').join('')),
    objective: { type: 'annihilate' },
    timeLimitTicks: BRIDGE_TICK_RATE * 60 * 4,
};

type FoeId = 'imp' | 'sling' | 'shaman' | 'guard' | 'brute';
const SMASH: WeaponMount = { id: 'smash', damage: 95, range: 40, cooldownSeconds: 6, sweepDegrees: 150, windupSeconds: 1.3 };
const FOES: Record<FoeId, { base: 'grunt' | 'archer' | 'spear'; stats: Record<string, unknown>; tactics: Tactic[] }> = {
    imp: { base: 'grunt', stats: { max_hp: 48, hp: 48, attack: 10, move_speed: 44 }, tactics: [STRIKE] },
    // Goes for the ones at the back.
    sling: { base: 'archer', stats: { max_hp: 42, hp: 42, attack: 11, attack_range: 120, attack_cooldown: 1.5, move_speed: 40, role: 'Shooter' }, tactics: [{ target: 'foe_frail', use: 'attack' }, STRIKE] },
    shaman: {
        base: 'archer', stats: { max_hp: 80, hp: 80, attack: 6, attack_range: 90, heal_power: 30, move_speed: 38, role: 'Medic', skills: [{ id: 'chant', on: 'ally', range: 130, cooldownSeconds: 2.5, castSeconds: 0.8, heal: 40 }] },
        tactics: [{ target: 'ally_hurt', param: 0.85, use: 'chant' }, STRIKE],
    },
    guard: { base: 'spear', stats: { max_hp: 120, hp: 120, attack: 13, defense: 9, frontGuard: 0.5, move_speed: 34 }, tactics: [STRIKE] },
    brute: { base: 'spear', stats: { max_hp: 900, hp: 900, attack: 22, defense: 4, radius: 17, attack_range: 14, attack_cooldown: 1.6, move_speed: 34, officer: 0.3, weapons: [SMASH] }, tactics: [STRIKE] },
};
const WAVES: ReadonlyArray<{ atSecond: number; units: ReadonlyArray<readonly [FoeId, number]> }> = [
    { atSecond: 0, units: [['imp', 7], ['sling', 3]] },
    { atSecond: 24, units: [['guard', 4], ['imp', 3], ['shaman', 2], ['sling', 3]] },
    { atSecond: 56, units: [['brute', 2], ['imp', 4], ['shaman', 1], ['sling', 3]] },
];

/** `strike` names what a blow is worth, so attack has to be set in both places. */
function dressed(unit: ReturnType<typeof member>, stats: Record<string, unknown>) {
    const blow = unit.normalAttackAbility;
    const { healAbility: _unused, ...rest } = unit;
    return {
        ...rest, heal_power: 0, ...stats,
        normalAttackAbility: {
            ...blow, delivery: { ...blow.delivery, shape: 'single_target' as const, maxTargets: 1, range: (stats.attack_range as number) ?? blow.delivery.range },
            effects: blow.effects.map(effect => ({ ...effect, magnitude: (stats.attack as number) ?? effect.magnitude })),
            auto: { ...blow.auto, cooldown: (stats.attack_cooldown as number) ?? blow.auto.cooldown },
        },
    };
}

/** Foes are weaker against four and stronger against six. */
const MIGHT: Record<number, number> = { 4: 0.76, 5: 0.94, 6: 1.08 };

export interface PartyOptions { party?: readonly PartyRole[]; tactics?: PartyTactics; /** Sterner foes. */ hard?: boolean; /** Times the foes' health and blows, in place of what the party's size asks for. */ might?: number; }

/** `seed` only moves where enemies appear. `command` is a CommandInputLog at BRIDGE_TICK_RATE. */
export function partySpec(seed = 1, command?: CommandInputLog, options: PartyOptions = {}): BattleSpec {
    const party = options.party ?? PARTY_DEFAULT;
    const might = options.might ?? MIGHT[party.length] * (options.hard ? 1.2 : 1);
    if (party.length < 4 || party.length > 6 || new Set(party).size !== party.length) throw new Error('INVALID_PARTY');
    const allies = party.map(role => {
        const kind = ROLES[role];
        return {
            ...dressed(member(role, kind.base, kind.at[0], kind.at[1]), {
                role: kind.role, max_hp: kind.hp, hp: kind.hp, attack: kind.attack, defense: kind.defense, attack_range: kind.range, attack_cooldown: kind.cooldown, move_speed: kind.speed,
                heal_power: role === 'cleric' ? 40 : 0, skills: kind.skills,
            }),
            ...tacticFields(options.tactics?.[role] ?? PARTY_PLANS.balanced[role]),
        };
    });
    const next = scatter(seed);
    const spawns: NonNullable<BattlefieldV1['spawns']> = [];
    const enemies = WAVES.flatMap((wave, waveIndex) => {
        const kinds = wave.units.flatMap(([kind, count]) => Array.from({ length: count }, () => kind));
        const units = kinds.map((kind, index) => {
            const { base, stats: plain, tactics } = FOES[kind];
            const stats = { ...plain, max_hp: Math.round((plain.max_hp as number) * might), hp: Math.round((plain.hp as number) * might), attack: Math.round((plain.attack as number) * might) };
            return {
                ...dressed(member(`w${waveIndex + 1}_${kind}_${index + 1}`, base, Math.round(50 + next() * 260), 25 + (index % 4) * 22 + Math.round(next() * 10)), stats),
                ...tacticFields(tactics),
            };
        });
        if (wave.atSecond > 0) spawns.push({ atTick: wave.atSecond * BRIDGE_TICK_RATE, units: units.map(unit => unit.name) });
        return units;
    });
    return {
        activePreset: 'party',
        deltaSeconds: 1 / BRIDGE_TICK_RATE,
        viewport: { width: COLS * CELL, height: ROWS * CELL },
        participantOrder: [...allies, ...enemies].map(unit => String(unit.name)),
        initialState: { units: { allies, enemies } },
        combatMode: 'mechanics_v1',
        field: { ...PARTY_FIELD, spawns },
        ...(command ? { command } : {}),
    };
}
