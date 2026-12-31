import { strict as assert } from 'node:assert';
import test from 'node:test';
import { BattlefieldError, BattlefieldV1 } from './combatBattlefieldCore';
import { CAPTAIN_SQUAD_SIZE, captainSpec } from './combatCaptainScene';
import { hasteUnder, shiftMorale, strengthUnder } from './combatMoraleCore';
import { CommandInputEvent } from './combatRtsCommandInputCore';
import { freeSlot, SQUAD_TUNING, squadOffset } from './combatSquadCore';
import { directionAt } from './combatWeaponsCore';
import { BattleSpec, CombatState, createCombatState, createCombatStepContext, resolveCombat, stableCombatOutputBytes, stepCombat } from './gambitCombatCore';

const OPEN: BattlefieldV1 = { version: 1, cell: 10, cells: Array.from({ length: 60 }, () => '.'.repeat(60)) };
const FIGHT = [{ cond: 'enemy_in_range', action: 'attack_nearest' }, { cond: 'nearest_enemy_exists', action: 'move_to_nearest_enemy' }];
const unit = (name: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
    name, role: 'Frontline', max_hp: 1000, hp: 1000, attack: 10, defense: 0, heal_power: 0, move_speed: 60,
    attack_range: 6, attack_cooldown: 1, radius: 7, pos_x: x, pos_y: y, gambits: FIGHT, ...extra,
});
type Unit = ReturnType<typeof unit>;
type Order = Partial<CommandInputEvent>;
const IDLE = { gambits: [{ cond: 'never', action: 'none' }] };
function battle(allies: Unit[], enemies: Unit[], orders: Order[] = [], field: Partial<BattlefieldV1> = {}): BattleSpec {
    return {
        activePreset: 'squad', deltaSeconds: 1 / 30, viewport: { width: 600, height: 600 }, field: { ...OPEN, ...field },
        participantOrder: [...allies, ...enemies].map(u => u.name), initialState: { units: { allies, enemies } },
        ...(orders.length ? { command: { schemaVersion: 'combat-command-input-v2', tickRate: 30, events: orders.map((o, seq) => ({ tick: 1, seq, issuerTeam: 0, unitIds: ['a'], ...o }) as CommandInputEvent) } } : {}),
    };
}
function run(spec: BattleSpec, ticks: number, watch?: (state: CombatState) => void): CombatState {
    const ctx = createCombatStepContext(spec, spec.viewport);
    let state = createCombatState(spec);
    while (state.tick < ticks) { state = stepCombat(state, ctx).state; watch?.(state); }
    return state;
}
const gap = (state: CombatState, a: string, b: string) => Math.hypot(state.units[a].pos_x - state.units[b].pos_x, state.units[a].pos_y - state.units[b].pos_y);
const FAR = unit('far', 580, 20, { ...IDLE, move_speed: 0 });

test('places in a squad do not overlap, and the lowest free one is given', () => {
    const at = Array.from({ length: 36 }, (_, slot) => squadOffset(slot, directionAt));
    at.forEach((p, i) => at.slice(i + 1).forEach(q => assert.ok(Math.hypot(p.x - q.x, p.y - q.y) > 14)));
    assert.equal(freeSlot(new Set([0, 1, 3])), 2);
});

test('a follower drops its fight and catches up, even through enemies', () => {
    const foes = [unit('e1', 300, 470, IDLE), unit('e2', 285, 470, IDLE), unit('e3', 315, 470, IDLE), FAR];
    const men = ['a', 'b', 'c'].map((name, i) => unit(name, 280 + i * 20, 500, { leader: 'hero' }));
    const walk: Order = { unitIds: ['hero'], command: 'steer', point: { x: 300, y: 100 } };
    let longest = 0;
    let away = 0;
    const end = run(battle([unit('hero', 300, 520, { lightFooted: true }), ...men], foes, [walk]), 330, state => {
        away = Math.max(...men.map(man => gap(state, man.name, 'hero'))) > 110 ? away + 1 : 0;
        longest = Math.max(longest, away);
    });
    for (const man of men) assert.ok(gap(end, man.name, 'hero') < 60, man.name);
    assert.ok(longest < 60, `left behind for ${longest} ticks`);
});

test('a charge hits with the weight of the run, throws back, and everyone returns by themselves', () => {
    const spec = battle([unit('hero', 300, 500, IDLE), unit('a', 300, 480, { leader: 'hero' })], [unit('e', 300, 340, IDLE), FAR], [{ tick: 5, command: 'charge', point: { x: 300, y: 340 } }]);
    const hits = resolveCombat({ ...spec, field: { ...OPEN, timeLimitTicks: 120 } }).attacks.filter(hit => hit.weapon === 'charge');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].damage, SQUAD_TUNING.impactDamage);
    assert.ok(run(spec, 110).units.e.pos_y < 330, 'thrown back');
    const home = run(spec, 5 + SQUAD_TUNING.rushSeconds * 30 + 90);
    assert.ok(gap(home, 'a', 'hero') < 40 && !home.posts?.a.squad?.rush);
});

test('orders that make no sense are refused one by one', () => {
    const refused = (order: Order, allies = [unit('hero', 300, 500), unit('a', 300, 480)]) =>
        resolveCombat({ ...battle(allies, [FAR], [order]), field: { ...OPEN, timeLimitTicks: 3 } }).commandReceipts?.find(r => r.unitId === 'a')?.reason;
    assert.equal(refused({ command: 'rally', targetId: 'hero' }), undefined);
    for (const targetId of ['a', 'far', 'nobody']) assert.equal(refused({ command: 'rally', targetId }), 'no_leader');
    assert.equal(refused({ command: 'charge', point: { x: 300, y: 100 } }), 'no_leader');
});

test('without their leader followers fight on, and a kept person falling loses the battle', () => {
    const doomed = [unit('hero', 300, 300, { hp: 1, max_hp: 1, ...IDLE }), unit('a', 300, 320, { leader: 'hero' })];
    const spec = battle(doomed, [unit('e', 300, 285), FAR]);
    const end = run(spec, 60);
    assert.ok(end.units.hero._dead && end.posts?.a && !end.posts.a.squad);
    assert.equal(resolveCombat({ ...spec, field: { ...OPEN, objective: { type: 'slay', unitId: 'far', keepId: 'hero' } } }).outcome, '敗北… 隊長が倒れた');
    assert.throws(() => createCombatState({ ...spec, field: { ...OPEN, objective: { type: 'slay', unitId: 'far', keepId: 'e' } } }) && resolveCombat({ ...spec, field: { ...OPEN, objective: { type: 'slay', unitId: 'far', keepId: 'e' } } }), BattlefieldError);
});

test('an officer falling swings morale: one side strikes weaker, the other more often', () => {
    assert.equal(shiftMorale(0, 1, 0.3), Math.fround(0.3));
    assert.equal(shiftMorale(-0.9, 0, 0.3), -1);
    assert.ok(strengthUnder(1, 1) < 1 && strengthUnder(1, 0) === 1 && hasteUnder(1, 0) > 1 && hasteUnder(1, 1) === 1);
    const blows = (officer: number) => {
        const spec = battle([unit('a', 300, 300, { attack: 20 }), unit('b', 100, 300)], [unit('e', 300, 285, { hp: 1, max_hp: 1, officer }), unit('f', 100, 285, { attack: 20, ...{} }), FAR]);
        const out = resolveCombat({ ...spec, field: { ...OPEN, timeLimitTicks: 300 } }).attacks;
        return { dealt: out.filter(hit => hit.unit === 'f' && hit.target === 'b')[3].damage, count: out.filter(hit => hit.unit === 'b').length };
    };
    const calm = blows(0);
    const swung = blows(1);
    assert.ok(swung.dealt < calm.dealt && swung.count > calm.count, JSON.stringify({ calm, swung }));
    assert.throws(() => blows(2), BattlefieldError);
});

test('the great battle: repeatable, and gambits alone call in soldiers, gather, charge', () => {
    const spec = captainSpec(1);
    const first = resolveCombat(spec);
    assert.equal(stableCombatOutputBytes(resolveCombat(captainSpec(1))), stableCombatOutputBytes(first));
    assert.ok(first.attacks.some(hit => hit.weapon === 'charge'));
    const said = JSON.stringify(first.decisions.filter(entry => entry.unit === 'hero'));
    for (const word of ['突撃の号令', '集合の号令', '進軍']) assert.ok(said.includes(word), word);
    assert.equal(spec.initialState.units.allies.filter(u => u.leader === 'hero').length, CAPTAIN_SQUAD_SIZE);
});
