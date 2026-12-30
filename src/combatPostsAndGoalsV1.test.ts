import { strict as assert } from 'node:assert';
import test from 'node:test';
import { BATTLEFIELD_TUNING, BattlefieldError, BattlefieldV1 } from './combatBattlefieldCore';
import { BRIDGE_ALLIES, bridgeDefenceSpec } from './combatBridgeDefenceScene';
import { CommandInputEvent, CommandInputLog, normalizeCommandInputLog } from './combatRtsCommandInputCore';
import {
    BattleSpec, CombatState, combatTerminalOutcome, createCombatState, createCombatStepContext, resolveCombat, stableCombatOutputBytes, stepCombat,
} from './gambitCombatCore';

const OPEN: BattlefieldV1 = { version: 1, cell: 10, cells: Array.from({ length: 50 }, () => '.'.repeat(50)) };
const FIGHT = [{ cond: 'enemy_in_range', action: 'attack_nearest' }, { cond: 'nearest_enemy_exists', action: 'move_to_nearest_enemy' }];
const RAID = [{ cond: 'enemy_in_range', action: 'attack_nearest' }, { cond: 'objective_standing', action: 'assault_objective' }];

const unit = (name: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
    name, role: 'Frontline', max_hp: 100, hp: 100, attack: 10, defense: 0, heal_power: 0, move_speed: 60,
    attack_range: 6, attack_cooldown: 1, radius: 8, pos_x: x, pos_y: y, gambits: FIGHT, ...extra,
});
/** Stands still and never fights. */
const dummy = (name: string, x: number, y: number, extra: Record<string, unknown> = {}) =>
    unit(name, x, y, { move_speed: 0, gambits: [{ cond: 'never', action: 'none' }], max_hp: 1e6, hp: 1e6, ...extra });
type Unit = ReturnType<typeof unit>;
type Order = Omit<Partial<CommandInputEvent>, 'unitIds'> & { unitIds: string[]; command: CommandInputEvent['command'] };

const log = (orders: Order[], schemaVersion: CommandInputLog['schemaVersion'] = 'combat-command-input-v2'): CommandInputLog =>
    ({ schemaVersion, tickRate: 30, events: orders.map((order, seq) => ({ tick: 1, seq, issuerTeam: 0, ...order })) });

function battle(allies: Unit[], enemies: Unit[], orders: Order[] = [], field: Partial<BattlefieldV1> = {}, extra: Partial<BattleSpec> = {}): BattleSpec {
    return {
        activePreset: 'posts', deltaSeconds: 1 / 30, viewport: { width: 500, height: 500 },
        participantOrder: [...allies, ...enemies].map(u => u.name), initialState: { units: { allies, enemies } },
        field: { ...OPEN, ...field }, ...(orders.length ? { command: log(orders) } : {}), ...extra,
    };
}
function run(spec: BattleSpec, ticks: number, each?: (state: CombatState) => void) {
    const ctx = createCombatStepContext(spec, spec.viewport);
    let state = createCombatState(spec);
    const attacks: string[] = [];
    const receipts: string[] = [];
    while (state.tick < ticks && !combatTerminalOutcome(state, ctx)) {
        const stepped = stepCombat(state, ctx);
        state = stepped.state;
        attacks.push(...stepped.events.attacks.map(a => `${a.unit}>${a.target}`));
        receipts.push(...stepped.events.commandReceipts.map(r => `${r.tick}:${r.unitId}:${r.command}:${r.kind}${r.reason ? `:${r.reason}` : ''}`));
        each?.(state);
    }
    return { state, attacks, receipts, outcome: combatTerminalOutcome(state, ctx) };
}
const away = (state: CombatState, name: string, x: number, y: number) => Math.hypot(state.units[name].pos_x - x, state.units[name].pos_y - y);
const post = (id: string, x: number, y: number, tick = 1): Order => ({ unitIds: [id], command: 'take_post', point: { x, y }, tick });
const stance = (id: string, value: 'hold' | 'chase', tick = 1): Order => ({ unitIds: [id], command: 'set_stance', stance: value, tick });

test('post verbs need a v2 log; v1 logs keep their meaning and version', () => {
    for (const order of [post('a', 1, 2), stance('a', 'chase')]) {
        assert.equal(normalizeCommandInputLog(log([order]), 30).ok, true);
        const old = normalizeCommandInputLog(log([order], 'combat-command-input-v1'), 30);
        assert.equal(!old.ok && old.error, 'INVALID_COMMAND');
    }
    const v1 = normalizeCommandInputLog(log([{ unitIds: ['a'], command: 'stop' }], 'combat-command-input-v1'), 30);
    assert.equal(v1.ok && v1.log.schemaVersion, 'combat-command-input-v1');
    const extra = normalizeCommandInputLog(log([{ ...stance('a', 'hold'), point: { x: 1, y: 1 } }]), 30);
    assert.deepEqual(extra.ok && extra.log.events[0], { tick: 1, seq: 0, issuerTeam: 0, unitIds: ['a'], command: 'set_stance', stance: 'hold' });
    const bad = normalizeCommandInputLog(log([{ ...stance('a', 'hold'), stance: 'dance' as never }]), 30);
    assert.equal(!bad.ok && bad.error, 'INVALID_STANCE');
});

test('at a post gambits keep fighting, but only within its leash', () => {
    const far = dummy('far', 250, 60);
    const held = run(battle([unit('a', 250, 400)], [far], [post('a', 250, 300)]), 600);
    assert.ok(held.receipts.some(r => r.endsWith('a:take_post:order_completed')));
    assert.ok(away(held.state, 'a', 250, 300) <= BATTLEFIELD_TUNING.postSlack, 'an enemy out of reach is left alone');
    assert.deepEqual(held.attacks, []);

    let furthest = 0;
    const near = run(battle([unit('a', 250, 300)], [dummy('near', 250, 250)], [post('a', 250, 300)]), 300, now => { furthest = Math.max(furthest, away(now, 'a', 250, 300)); });
    assert.ok(near.attacks.length > 3, 'an enemy within the leash is fought');
    assert.ok(furthest > 10 && furthest <= BATTLEFIELD_TUNING.postLeash.hold);

    const mid = dummy('mid', 250, 150);
    assert.deepEqual(run(battle([unit('a', 250, 300)], [mid], [post('a', 250, 300)]), 400).attacks, []);
    assert.ok(run(battle([unit('a', 250, 300)], [mid], [stance('a', 'chase')]), 400).attacks.length > 3, 'chasing reaches further');
});

test('a holder off to one side still gets to an enemy its post covers', () => {
    // Straight ahead of the unit lies outside the leash; the post itself can reach.
    for (const value of ['hold', 'chase'] as const) {
        const far = BATTLEFIELD_TUNING.postLeash[value] + 18;
        const spec = battle([unit('a', 250, 300)], [dummy('b', 250, 300 - far)], [post('a', 250, 300), stance('a', value)]);
        const ctx = createCombatStepContext(spec, spec.viewport);
        let state = run(spec, 3).state;
        state = { ...state, units: { ...state.units, a: { ...state.units.a, pos_x: 250 - BATTLEFIELD_TUNING.postLeash[value] + 3 } } };
        let hits = 0;
        while (state.tick < 400) { const stepped = stepCombat(state, ctx); state = stepped.state; hits += stepped.events.attacks.length; }
        assert.ok(hits > 3, value);
    }
});

test('a holder goes home after an errand, and gives the post up when sent away', () => {
    const foe = () => unit('b', 250, 60, { move_speed: 0, max_hp: 10, hp: 10 });
    const other = dummy('z', 40, 40);
    const errand = run(battle([unit('a', 250, 300)], [foe(), other], [post('a', 250, 300), { unitIds: ['a'], command: 'attack_target', targetId: 'b', tick: 5 }]), 900);
    assert.equal(errand.state.units.b.hp, 0);
    assert.ok(away(errand.state, 'a', 250, 300) <= BATTLEFIELD_TUNING.postSlack);

    const moved = run(battle([unit('a', 250, 300)], [other], [post('a', 250, 300), { unitIds: ['a'], command: 'move_to', point: { x: 250, y: 400 }, tick: 5 }]), 100);
    assert.equal(moved.state.posts?.a, undefined);
    const stopped = run(battle([unit('a', 250, 300)], [other], [post('a', 250, 300), { unitIds: ['a'], command: 'stop', tick: 5 }]), 20);
    assert.ok(stopped.state.posts?.a, 'stop only interrupts');
    const freed = run(battle([unit('a', 250, 300)], [other], [post('a', 250, 300), { unitIds: ['a'], command: 'resume_gambit', tick: 5 }]), 100);
    assert.ok(away(freed.state, 'a', 250, 300) > 60, 'back to gambits alone');
});

test('holding means shooting instead of backing off; chasing may back off', () => {
    const archer = unit('a', 250, 300, { role: 'Shooter', gambits: [], attack_range: 120 });
    const lunger = dummy('b', 250, 220);
    const hold = run(battle([archer], [lunger], [stance('a', 'hold')]), 150);
    assert.ok(hold.attacks.length >= 3);
    assert.ok(away(hold.state, 'a', 250, 300) < 1);
    assert.ok(run(battle([archer], [lunger], [stance('a', 'chase')]), 150).state.units.a.pos_y > 305);
});

test('a healer at a post tends whoever it can reach from there', () => {
    const healer = unit('h', 250, 400, { heal_power: 10, attack_range: 60, gambits: [{ cond: 'ally_hp_below', param: 0.9, action: 'heal_lowest_hp_ally' }] });
    const hurt = (name: string, y: number, hp: number) => dummy(name, 250, y, { max_hp: 100, hp });
    const { state } = run(battle([healer, hurt('near', 330, 50), hurt('far', 100, 10)], [dummy('b', 20, 20)], [post('h', 250, 400)]), 400);
    assert.ok(state.units.near.hp >= 90);
    assert.equal(state.units.far.hp, 10);
});

test('a friend standing in the way is not taken for the end of the road', () => {
    const front = unit('front', 250, 320);
    const { state } = run(battle([front, unit('a', 250, 400)], [dummy('b', 20, 20)], [stance('front', 'hold'), post('a', 250, 290)]), 300);
    assert.ok(away(state, 'a', 250, 290) <= BATTLEFIELD_TUNING.postSlack);
});

test('later waves arrive on their tick, and the battle waits for them', () => {
    const foes = [unit('b1', 250, 270, { hp: 10, max_hp: 10 }), dummy('b2', 100, 100)];
    const orders: Order[] = [{ unitIds: ['a'], command: 'attack_target', targetId: 'b2', tick: 50 }];
    const spec = battle([unit('a', 250, 300)], foes, orders, { spawns: [{ atTick: 200, units: ['b2'] }] });
    const early = run(spec, 199);
    assert.equal(early.state.units.b1.hp, 0);
    assert.equal(early.outcome, '', 'an empty field is not a win while a wave is coming');
    assert.equal(early.state.units.b2, undefined);
    assert.ok(early.receipts.includes('50:a:attack_target:order_rejected:target_not_found'));
    assert.deepEqual([run(spec, 200).state.units.b2.pos_x, run(spec, 200).state.units.b2.pos_y], [100, 100]);
    assert.equal(run(battle([unit('a', 250, 300)], foes, [], { spawns: [{ atTick: 200, units: ['b2'] }], objective: { type: 'slay', unitId: 'b1' } }), 400).outcome, '勝利！ 狙った敵を討った');
    const cut = resolveCombat(battle([unit('a', 250, 300)], foes, [], { spawns: [{ atTick: 200, units: ['b2'] }], objective: { type: 'slay', unitId: 'b1' } }));
    assert.deepEqual(cut.finalState.units.map(u => u.name), ['a', 'b1'], 'who never came is not reported');
});

const GATE = { id: 'gate', kind: 'gate' as const, x: 250, y: 450, hw: 40, hh: 5, hp: 35 };

test('defending: the battle is lost when the gate breaks and won when the raiders are gone', () => {
    const defend = { objects: [GATE], objective: { type: 'defend' as const, objectId: 'gate' } };
    const idle = dummy('a', 20, 20);
    const lost = resolveCombat(battle([idle], [unit('b', 250, 300, { gambits: RAID })], [], defend));
    assert.equal(lost.outcome, '敗北… 守る物を壊された');
    assert.deepEqual(lost.objectHits?.map(hit => [hit.damage, hit.hp]), [[10, 25], [10, 15], [10, 5], [5, 0]]);
    assert.deepEqual(lost.finalState.objects, { gate: 0 });
    const won = resolveCombat(battle([unit('a', 250, 400, { attack: 200 })], [unit('b', 250, 300, { gambits: RAID })], [], defend));
    assert.equal(won.outcome, '勝利！ 守りきった');
    assert.deepEqual(won.finalState.objects, { gate: 35 });
});

test('holding out: standing at the given tick wins, dying before it loses', () => {
    const hold = { objective: { type: 'hold' as const, untilTick: 90 } };
    const stand = run(battle([dummy('a', 250, 300)], [dummy('b', 250, 100)], [], hold), 500);
    assert.deepEqual([stand.outcome, stand.state.tick], ['勝利！ 時間まで持ちこたえた', 90]);
    assert.equal(run(battle([dummy('a', 250, 300, { hp: 5, max_hp: 5 })], [unit('b', 250, 280)], [], hold), 500).outcome, '敗北… 味方が全滅した');
});

test('reach is measured between edges, and a sweep only hits those within it', () => {
    const giant = dummy('g', 250, 100, { radius: 40 });
    const archer = run(battle([unit('a', 250, 300, { attack_range: 60 })], [giant]), 400);
    assert.ok(Math.abs(archer.state.units.a.pos_y - (100 + 40 + 60 + 8)) < 3, `stopped at ${archer.state.units.a.pos_y}`);

    const sweep = { id: 's', tags: [], delivery: { shape: 'sweep', range: 6, maxTargets: 5, falloff: 1 }, auto: { cooldown: 1 }, effects: [{ kind: 'damage', vector: 'physical', magnitude: 10, targetRequirement: [], penetration: { barrier: 'blocked', armor: 0 } }] };
    const spec = battle([unit('a', 250, 300, { normalAttackAbility: sweep })], [dummy('b1', 250, 280), dummy('b2', 268, 292), dummy('b3', 250, 200)], [stance('a', 'hold')], {}, { combatMode: 'mechanics_v1' });
    assert.deepEqual(new Set(run(spec, 60).attacks), new Set(['a>b1', 'a>b2']));
});

test('goals, objects and waves that make no sense are refused when the battle is set up', () => {
    const refused = (field: Record<string, unknown>, code: string) => assert.throws(
        () => createCombatStepContext(battle([unit('a', 250, 300)], [unit('b', 250, 100)], [], field)),
        (e: unknown) => e instanceof BattlefieldError && e.code === code, code);
    refused({ objective: { type: 'defend', objectId: 'gate' } }, 'INVALID_FIELD_OBJECTIVE');
    refused({ objective: { type: 'slay', unitId: 'a' } }, 'INVALID_FIELD_OBJECTIVE');
    refused({ objective: { type: 'hold', untilTick: 0 } }, 'INVALID_FIELD_OBJECTIVE');
    refused({ objective: { type: 'hold', untilTick: 900 }, timeLimitTicks: 600 }, 'INVALID_FIELD_OBJECTIVE');
    refused({ spawns: [{ atTick: 900, units: ['b'] }], timeLimitTicks: 600 }, 'INVALID_FIELD_SPAWN');
    refused({ objects: [GATE, GATE] }, 'INVALID_FIELD_OBJECT');
    refused({ objects: [{ ...GATE, kind: 'volcano' }] }, 'INVALID_FIELD_OBJECT');
    refused({ objects: [{ ...GATE, x: 480 }] }, 'INVALID_FIELD_OBJECT');
    refused({ spawns: [{ atTick: 0, units: ['b'] }] }, 'INVALID_FIELD_SPAWN');
    refused({ spawns: [{ atTick: 5, units: ['b'] }, { atTick: 9, units: ['b'] }] }, 'INVALID_FIELD_SPAWN');
    refused({ spawns: [{ atTick: 5, units: ['nobody'] }] }, 'UNKNOWN_SPAWN_UNIT');
    refused({ timeLimitTicks: 1e9 }, 'INVALID_FIELD_TIME_LIMIT');
});

const at = (id: string, x: number, y: number) => post(id, x, y);
const ON_THE_BRIDGE = log([
    at('shield_1', 170.2, 305), at('shield_2', 189.8, 305), at('hero', 180, 324),
    at('bow_1', 145, 328), at('bow_2', 180, 344), at('bow_3', 215, 328), at('healer', 180, 364),
]);

test('bridge defence: where you stand decides it', () => {
    const inTheOpen = log([{ unitIds: [...BRIDGE_ALLIES], command: 'set_stance', stance: 'hold' }]);
    for (const seed of [1, 2]) {
        const held = resolveCombat(bridgeDefenceSpec(seed, ON_THE_BRIDGE));
        assert.equal(held.outcome, '勝利！ 守りきった');
        assert.deepEqual(held.finalState.objects, { gate: 300 }, 'nobody got past the bridge');
        assert.match(resolveCombat(bridgeDefenceSpec(seed, inTheOpen)).outcome, /敗北/);
    }
});

test('bridge defence plays out the same again, and from a save in the middle of a wave', () => {
    const spec = bridgeDefenceSpec(3, ON_THE_BRIDGE);
    const whole = run(spec, 900).state;
    let state = JSON.parse(JSON.stringify(run(spec, 700).state)) as CombatState;
    const ctx = createCombatStepContext(structuredClone(spec), spec.viewport);
    while (state.tick < 900) state = stepCombat(state, ctx).state;
    assert.equal(stableCombatOutputBytes(state), stableCombatOutputBytes(JSON.parse(JSON.stringify(whole))));
    assert.ok(state.posts && state.objects && Object.keys(state.units).length > 23, 'the second wave is in');
});
