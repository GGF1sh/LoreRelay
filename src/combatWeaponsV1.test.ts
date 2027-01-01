import { strict as assert } from 'node:assert';
import test from 'node:test';
import { BattlefieldV1, canStandAt, compileBattlefield } from './combatBattlefieldCore';
import { CommandInputEvent } from './combatRtsCommandInputCore';
import { fortressDefenceSpec } from './combatFortressScene';
import { blastShare, directionAt, toCarrier, toWorld, traverse, WeaponError, WeaponMount, withinArc } from './combatWeaponsCore';
import {
    BattleSpec, BlastEvent, CombatState, createCombatState, createCombatStepContext, resolveCombat, ShotEvent, stableCombatOutputBytes, stepCombat,
} from './gambitCombatCore';

const OPEN: BattlefieldV1 = { version: 1, cell: 10, cells: Array.from({ length: 50 }, () => '.'.repeat(50)) };
const IDLE = [{ cond: 'never', action: 'none' }];
const unit = (name: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
    name, role: 'Frontline', max_hp: 1000, hp: 1000, attack: 10, defense: 0, heal_power: 0, move_speed: 60,
    attack_range: 6, attack_cooldown: 1, radius: 8, pos_x: x, pos_y: y, gambits: IDLE, ...extra,
});
type Unit = ReturnType<typeof unit>;
const GUN: WeaponMount = { id: 'gun', damage: 20, range: 200, cooldownSeconds: 1 };
const MORTAR: WeaponMount = { id: 'mortar', damage: 100, range: 300, minRange: 60, cooldownSeconds: 2, flightSeconds: 1, blastRadius: 40, blastEdge: 0.2, arcing: true };
/** Built into the ground, facing north. */
const turret = (weapons: WeaponMount[], extra: Record<string, unknown> = {}) => unit('t', 250, 300, { move_speed: 0, face_x: 0, face_y: -1, weapons, ...extra });

function battle(allies: Unit[], enemies: Unit[], orders: Array<Partial<CommandInputEvent>> = [], field: Partial<BattlefieldV1> = {}, extra: Partial<BattleSpec> = {}): BattleSpec {
    return {
        activePreset: 'weapons', deltaSeconds: 1 / 30, viewport: { width: 500, height: 500 },
        participantOrder: [...allies, ...enemies].map(u => u.name), initialState: { units: { allies, enemies } }, field: { ...OPEN, ...field },
        ...(orders.length ? { command: { schemaVersion: 'combat-command-input-v2', tickRate: 30, events: orders.map((o, seq) => ({ tick: 1, seq, issuerTeam: 0, ...o })) } } : {}),
        ...extra,
    };
}
function run(spec: BattleSpec, ticks: number) {
    const ctx = createCombatStepContext(spec, spec.viewport);
    let state = createCombatState(spec);
    const shots: ShotEvent[] = [];
    const blasts: BlastEvent[] = [];
    const receipts: string[] = [];
    while (state.tick < ticks) {
        const stepped = stepCombat(state, ctx);
        state = stepped.state;
        shots.push(...stepped.events.shots || []);
        blasts.push(...stepped.events.blasts || []);
        receipts.push(...stepped.events.commandReceipts.map(r => `${r.command}:${r.kind}`));
    }
    return { state, shots, blasts, receipts };
}
const lost = (state: CombatState, name: string) => state.units[name].max_hp - state.units[name].hp;

test('directions match sine and cosine and survive a trip through the carrier frame', () => {
    for (let degrees = -720; degrees <= 720; degrees += 7.5) {
        const d = directionAt(degrees);
        assert.ok(Math.abs(d.x - Math.cos(degrees * Math.PI / 180)) < 1e-6 && Math.abs(d.y - Math.sin(degrees * Math.PI / 180)) < 1e-6, `${degrees}`);
    }
    const face = { x: 0, y: -3 };
    assert.deepEqual(toCarrier(face, { x: 5, y: 0 }), { x: 0, y: 1 }, 'east is to the right of a carrier facing north');
    const back = toWorld(face, toCarrier(face, { x: 3, y: 4 }));
    assert.ok(Math.abs(back.x - 0.6) < 1e-6 && Math.abs(back.y - 0.8) < 1e-6);
});

test('a turret turns at its own pace and never through its blind side', () => {
    const slow: WeaponMount = { ...GUN, turnDegrees: 90, arcDegrees: 300 };
    let aim = directionAt(140);
    const wanted = directionAt(-140);
    let ticks = 0;
    while (aim !== wanted && ticks < 500) {
        aim = traverse(slow, aim, wanted, 1 / 30);
        assert.ok(withinArc({ ...slow, arcDegrees: 302 }, aim), 'swung through the blind side');
        ticks++;
    }
    assert.ok(Math.abs(ticks - 280 / 3) <= 1.5, `${ticks} ticks for 280 degrees`);
    aim = directionAt(140);
    ticks = 0;
    while (aim !== wanted && ticks < 500) { aim = traverse({ ...slow, arcDegrees: 360 }, aim, wanted, 1 / 30); ticks++; }
    assert.ok(Math.abs(ticks - 80 / 3) <= 1.5, 'the short way when nothing is in it');
});

test('a gun fires only inside its arc and range, after turning', () => {
    const gun = { ...GUN, arcDegrees: 90, turnDegrees: 60 };
    const ahead = run(battle([turret([gun])], [unit('b', 250, 150)]), 100);
    assert.equal(ahead.shots[0].tick, 1);
    assert.equal(lost(ahead.state, 'b'), 20 * ahead.shots.length);
    const aside = run(battle([turret([gun])], [unit('b', 350, 180)]), 100);
    assert.ok(Math.abs(aside.shots[0].tick - 20) <= 2, `40 degrees at 60 a second, fired at ${aside.shots[0].tick}`);
    assert.equal(run(battle([turret([gun])], [unit('b', 400, 300)]), 100).shots.length, 0, 'outside the arc');
    assert.equal(run(battle([turret([gun])], [unit('b', 250, 70)]), 100).shots.length, 0, 'out of range');
});

test('a turret turns with whatever carries it', () => {
    const side: WeaponMount = { ...GUN, mountDegrees: 90, arcDegrees: 60 };
    const enemy = unit('b', 400, 300);
    assert.ok(run(battle([turret([side])], [enemy]), 40).shots.length > 0, 'facing north, the right-hand gun bears east');
    assert.equal(run(battle([turret([side], { face_y: 1 })], [enemy]), 40).shots.length, 0, 'facing south it points west');
});

test('walls stop direct fire, water does not, and lobbed shells go over', () => {
    const cells = (code: string) => OPEN.cells.map((row, y) => y === 22 ? code.repeat(50) : row);
    const enemy = unit('b', 250, 150);
    assert.equal(run(battle([turret([GUN])], [enemy], [], { cells: cells('#') }), 60).shots.length, 0);
    assert.ok(run(battle([turret([GUN])], [enemy], [], { cells: cells('~') }), 60).shots.length > 0);
    assert.ok(run(battle([turret([MORTAR])], [enemy], [], { cells: cells('#') }), 60).blasts.length > 0);
    const archer = unit('t', 250, 300, { attack_range: 200, gambits: [{ cond: 'enemy_in_range', action: 'attack_nearest' }] });
    assert.equal(lost(run(battle([archer], [enemy], [], { cells: cells('#') }), 60).state, 'b'), 0, 'arrows need a line of fire too');
});

test('a shell takes its time, hurts most at the centre, and spares nobody', () => {
    const far = [unit('mid', 250, 150), unit('edge', 285, 150), unit('out', 310, 150)];
    const friend = unit('friend', 250, 175);
    const orders = [{ unitIds: ['t'], command: 'fire_at' as const, point: { x: 250, y: 150 } }];
    const spec = battle([turret([MORTAR]), friend], far, orders);
    const before = run(spec, 30);
    assert.deepEqual([before.shots[0].tick, before.shots[0].impactTick, before.blasts.length], [1, 31, 0]);
    assert.equal(before.state.pending?.length, 1, 'visible while it is in the air');
    const { state, blasts, receipts } = run(spec, 31);
    assert.deepEqual([blasts[0].x, blasts[0].y, blasts[0].radius], [250, 150, 40]);
    assert.deepEqual(['mid', 'edge', 'out', 'friend'].map(name => lost(state, name)), [100, 46, 0, 66]);
    assert.ok(receipts.includes('fire_at:order_completed'));
    assert.equal(blastShare(40, 0.2, 40.1), 0);
});

test('left alone, a mortar respects its minimum range and holds fire near friends', () => {
    assert.equal(run(battle([turret([MORTAR])], [unit('b', 250, 240)]), 90).shots.length, 0, 'too close');
    assert.equal(run(battle([turret([MORTAR]), unit('friend', 250, 180)], [unit('b', 250, 150)]), 90).shots.length, 0, 'a friend is in the blast');
    const short = { ...MORTAR, minRange: 0 };
    const own = run(battle([turret([short])], [unit('b', 250, 100)], [{ unitIds: ['t'], command: 'fire_at', point: { x: 250, y: 290 } }]), 40);
    assert.ok(lost(own.state, 't') > 0, 'ordered onto its own feet, it blows itself up');
    assert.deepEqual(run(battle([turret([MORTAR])], [unit('b', 250, 100)], [{ unitIds: ['t'], command: 'fire_at', point: { x: 250, y: 290 } }]), 3).receipts, ['fire_at:order_rejected']);
});

test('shells lead a walking target, and still land after the gunner falls', () => {
    const walker = unit('b', 100, 150, { gambits: [{ cond: 'nearest_enemy_exists', action: 'move_to_nearest_enemy' }], move_speed: 40 });
    assert.ok(lost(run(battle([turret([MORTAR])], [walker]), 32).state, 'b') > 60);
    const killer = unit('k', 250, 330, { attack: 5000, gambits: [{ cond: 'enemy_in_range', action: 'attack_nearest' }], attack_range: 20 });
    const { state } = run(battle([turret([MORTAR]), unit('z', 20, 20)], [killer, unit('b', 250, 150)], [{ unitIds: ['t'], command: 'fire_at', point: { x: 250, y: 150 } }]), 2);
    assert.equal(state.units.t._dead, true);
    const ctx = createCombatStepContext(battle([turret([MORTAR]), unit('z', 20, 20)], [killer, unit('b', 250, 150)]));
    let later: CombatState = { ...state, pending: [{ unit: 't', weapon: 'mortar', fromX: 250, fromY: 300, x: 250, y: 150, radius: 40, edge: 0.2, damage: 100, startTick: 1, impactTick: 31 }] };
    while (later.tick < 31) later = stepCombat(later, ctx).state;
    assert.equal(lost(later, 'b'), 100);
});

test('gambits can see a shell coming and step out of the way, even from a post', () => {
    const shelled = (gambits: object[]) => {
        const target = unit('a', 250, 150, { gambits, move_speed: 70 });
        const enemy = { ...turret([MORTAR]), name: 'e' };
        const orders = [{ unitIds: ['a'], command: 'set_stance' as const, stance: 'hold' as const }];
        return run(battle([target], [enemy], orders), 33).state;
    };
    assert.ok(lost(shelled(IDLE), 'a') > 60);
    const dodged = shelled([{ cond: 'danger_here', action: 'leave_danger' }]);
    assert.equal(lost(dodged, 'a'), 0);
});

test('turrets are built in: a crowd cannot shove one aside', () => {
    const crowd = Array.from({ length: 12 }, (_, i) => unit(`b${i}`, 200 + (i % 6) * 18, 200 + Math.floor(i / 6) * 18, { radius: 14, gambits: [{ cond: 'nearest_enemy_exists', action: 'move_to_nearest_enemy' }] }));
    const { state } = run(battle([turret([])], crowd), 300);
    assert.deepEqual([state.units.t.pos_x, state.units.t.pos_y], [250, 300]);
    const ground = compileBattlefield(OPEN);
    for (const u of Object.values(state.units)) assert.ok(canStandAt(ground, u.radius, u.pos_x, u.pos_y));
});

test('weapons that make no sense are refused, and without a field weapons are ignored', () => {
    for (const bad of [{ range: 0 }, { minRange: 200 }, { arcDegrees: 0 }, { turnDegrees: NaN }, { flightSeconds: 1 }, { id: '' }, { blastEdge: 2 }]) {
        assert.throws(() => createCombatStepContext(battle([turret([{ ...GUN, ...bad }])], [unit('b', 250, 100)])), WeaponError, JSON.stringify(bad));
    }
    const out = resolveCombat({ ...battle([turret([GUN], { max_hp: 5, hp: 5 })], [unit('b', 250, 290, { gambits: [] })]), field: undefined });
    assert.equal(out.shots, undefined);
});

test('a battle with shells in the air resumes from a save, in both damage models', () => {
    for (const combatMode of ['legacy_gambit', 'mechanics_v1'] as const) {
        const walkers = Array.from({ length: 8 }, (_, i) => unit(`b${i}`, 100 + i * 40, 60, { hp: 200, max_hp: 200, gambits: [{ cond: 'nearest_enemy_exists', action: 'move_to_nearest_enemy' }], move_speed: 30 }));
        const spec = battle([turret([MORTAR, { ...GUN, turnDegrees: 45 }])], walkers, [], {}, { combatMode });
        const whole = run(spec, 200);
        assert.ok(whole.blasts.length > 0 && whole.shots.some(s => s.weapon === 'gun'));
        let state = JSON.parse(JSON.stringify(run(spec, (whole.shots.find(s => s.weapon === 'mortar') as ShotEvent).tick + 5).state)) as CombatState;
        assert.ok(state.pending?.length);
        const ctx = createCombatStepContext(spec, spec.viewport);
        while (state.tick < 200) state = stepCombat(state, ctx).state;
        assert.equal(stableCombatOutputBytes(state), stableCombatOutputBytes(JSON.parse(JSON.stringify(whole.state))));
    }
});

test('the fort plays through: every weapon speaks, and a front line in the gap holds the gate', () => {
    const at = (id: string, x: number, y: number) => ({ unitIds: [id], command: 'take_post' as const, point: { x, y } });
    const events = [at('hero', 180, 375), at('shield_1', 150, 385), at('shield_2', 215, 385), at('bow_1', 160, 415), at('bow_2', 200, 415), at('healer', 180, 440)]
        .map((order, seq) => ({ tick: 1, seq, issuerTeam: 0, ...order }));
    const command = { schemaVersion: 'combat-command-input-v2' as const, tickRate: 30, events };
    const held = resolveCombat(fortressDefenceSpec(1, command));
    assert.equal(held.outcome, '勝利！ 守りきった');
    for (const weapon of ['ballista', 'mortar', 'catapult']) assert.ok(held.shots?.some(shot => shot.weapon === weapon), weapon);
    assert.equal(stableCombatOutputBytes(resolveCombat(fortressDefenceSpec(1, command))), stableCombatOutputBytes(held));
    assert.notEqual(resolveCombat(fortressDefenceSpec(1)).outcome, held.outcome, 'with nobody given a place to stand it falls');
});
