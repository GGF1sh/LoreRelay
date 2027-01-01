import { strict as assert } from 'node:assert';
import test from 'node:test';
import { BattlefieldV1 } from './combatBattlefieldCore';
import { captainSpec } from './combatCaptainScene';
import { Recovery, restTells } from './combatRecoveryCore';
import { TANK_PARTS, tankSpec } from './combatTankScene';
import { BattleSpec, CombatState, createCombatState, createCombatStepContext, stepCombat } from './gambitCombatCore';

const FIELD: BattlefieldV1 = { version: 1, cell: 10, cells: Array.from({ length: 60 }, () => '.'.repeat(60)) };
const NONE: Recovery = { leech: 0, quietReach: 100, squadQuietReach: 100, restAfterSeconds: 2, restPerSecond: 0, spoils: 0 };
const IDLE = [{ cond: 'never', action: 'none' }];
const FIGHT = [{ cond: 'enemy_in_range', action: 'attack_nearest' }];
const unit = (name: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
    name, role: 'Frontline', max_hp: 1000, hp: 500, attack: 100, defense: 0, heal_power: 0, move_speed: 60,
    attack_range: 6, attack_cooldown: 1, radius: 7, pos_x: x, pos_y: y, gambits: IDLE, ...extra,
});
function run(allies: object[], enemies: object[], ticks: number): CombatState {
    const spec = {
        activePreset: 'recovery', deltaSeconds: 1 / 30, viewport: { width: 600, height: 600 }, field: FIELD,
        participantOrder: [...allies, ...enemies].map(u => (u as { name: string }).name), initialState: { units: { allies, enemies } },
    } as unknown as BattleSpec;
    const ctx = createCombatStepContext(spec, spec.viewport);
    let state = createCombatState(spec);
    while (state.tick < ticks) state = stepCombat(state, ctx).state;
    return state;
}

test('striking gives a share back, to the one who carries it only', () => {
    const near = [unit('hero', 300, 300, { gambits: FIGHT, recovery: { ...NONE, leech: 0.1 } }), unit('mate', 314, 330, { gambits: FIGHT, leader: 'hero' })];
    const state = run(near, [unit('foe', 316, 312, { hp: 1000 })], 5);
    assert.ok(state.units.foe.hp < 1000);
    assert.ok(state.units.hero.hp > 500);
    assert.equal(state.units.mate.hp, 500);
});

test('rest tells for the whole squad after a while, never with a foe near', () => {
    const squad = () => [unit('hero', 100, 100, { recovery: { ...NONE, restPerSecond: 0.05 } }), unit('mate', 120, 120, { leader: 'hero' }), unit('stranger', 140, 100)];
    const far = [unit('foe', 550, 550)];
    assert.equal(run(squad(), far, 60).units.hero.hp, 500);
    const rested = run(squad(), far, 150);
    assert.equal(rested.units.hero.hp, 650);
    assert.equal(rested.units.mate.hp, 650);
    assert.equal(rested.units.stranger.hp, 500);
    assert.equal(run(squad(), [unit('foe', 180, 100)], 150).units.hero.hp, 500);
    assert.equal(restTells({ ...NONE, restAfterSeconds: 0 }, 0, 1 / 30), false);
});

test('a fallen officer or a broken part pays the squad once', () => {
    const squad = [unit('hero', 300, 300, { gambits: FIGHT, recovery: { ...NONE, spoils: 0.2 } }), unit('mate', 250, 300, { leader: 'hero' })];
    const fallen = run(squad, [unit('foe', 316, 300, { hp: 1, officer: 0.3 }), unit('other', 500, 500)], 40);
    assert.equal(fallen.units.foe._dead, true);
    assert.equal(fallen.units.hero.hp, 700);
    assert.equal(fallen.units.mate.hp, 700);
    const parts = TANK_PARTS.map(part => ({ ...part, hp: 1, maxHp: 100 }));
    const broken = run(squad, [unit('foe', 340, 300, { hp: 1e4, max_hp: 1e4, radius: 30, parts })], 20);
    assert.equal(broken.units.hero.hp, 700);
});

test('nonsense is refused, and the scenes only recover when asked to', () => {
    assert.throws(() => run([unit('hero', 300, 300, { recovery: { ...NONE, leech: 2 } })], [unit('foe', 500, 500)], 1), /INVALID_RECOVERY/);
    for (const make of [(on: boolean) => captainSpec(1, undefined, { mending: on }), (on: boolean) => tankSpec(1, undefined, undefined, { mending: on })]) {
        assert.equal(make(false).initialState.units.allies.some(u => u.recovery), false);
        assert.deepEqual(make(true).initialState.units.allies.filter(u => u.recovery).map(u => u.name), ['hero']);
    }
});
