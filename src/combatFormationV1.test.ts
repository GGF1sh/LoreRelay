import { strict as assert } from 'node:assert';
import test from 'node:test';
import { BattlefieldV1 } from './combatBattlefieldCore';
import { captainSpec } from './combatCaptainScene';
import { closeRanks, Formation, FORMATIONS, formationSeats, relief, Seated, seatAll } from './combatFormationCore';
import { CommandInputEvent, normalizeCommandInputLog } from './combatRtsCommandInputCore';
import { directionAt } from './combatWeaponsCore';
import { BattleSpec, CombatState, createCombatState, createCombatStepContext, resolveCombat, stableCombatOutputBytes, stepCombat } from './gambitCombatCore';

const OPEN: BattlefieldV1 = { version: 1, cell: 10, cells: Array.from({ length: 60 }, () => '.'.repeat(60)) };
const FIGHT = [{ cond: 'enemy_in_range', action: 'attack_nearest' }, { cond: 'nearest_enemy_exists', action: 'move_to_nearest_enemy' }];
const IDLE = [{ cond: 'never', action: 'none' }];
const unit = (name: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
    name, role: 'Frontline', max_hp: 1000, hp: 1000, attack: 20, defense: 0, heal_power: 0, move_speed: 60,
    attack_range: 8, attack_cooldown: 1, radius: 7, pos_x: x, pos_y: y, gambits: FIGHT, ...extra,
});
type Unit = ReturnType<typeof unit>;
const hand = (i: number, extra: Record<string, unknown> = {}) => unit(`hand_${i}`, 260 + (i % 4) * 20, 330 + Math.floor(i / 4) * 20, { leader: 'hero', ...extra });
const archer = (i: number, extra: Record<string, unknown> = {}) => unit(`bow_${i}`, 270 + i * 20, 400, { leader: 'hero', attack_range: 104, ...extra });
function battle(allies: Unit[], enemies: Unit[], events: Array<Partial<CommandInputEvent>> = []): BattleSpec {
    return {
        activePreset: 'formation', deltaSeconds: 1 / 30, viewport: { width: 600, height: 600 }, field: OPEN,
        participantOrder: [...allies, ...enemies].map(u => u.name), initialState: { units: { allies, enemies } },
        ...(events.length ? { command: { schemaVersion: 'combat-command-input-v2', tickRate: 30, events: events.map((e, seq) => ({ tick: 1, seq, issuerTeam: 0, unitIds: ['hero'], ...e }) as CommandInputEvent) } } : {}),
    };
}
function run(spec: BattleSpec, ticks: number, each?: (state: CombatState) => void): CombatState {
    const ctx = createCombatStepContext(spec, spec.viewport);
    let state = createCombatState(spec);
    while (state.tick < ticks) { state = stepCombat(state, ctx).state; each?.(state); }
    return state;
}
const hero = (extra: Record<string, unknown> = {}) => unit('hero', 300, 300, { gambits: IDLE, face_x: 0, face_y: -1, ...extra });
const far = () => [unit('foe', 300, 20, { gambits: IDLE })];

test('a ring surrounds, a wedge trails its point, a horseshoe closes the front', () => {
    for (const shape of FORMATIONS) {
        const seats = formationSeats(shape, 18, directionAt);
        assert.equal(seats.length, 18);
        for (let a = 0; a < 18; a++) for (let b = 0; b < a; b++) assert.ok(Math.hypot(seats[a].x - seats[b].x, seats[a].y - seats[b].y) > 14, `${shape} ${a} ${b}`);
    }
    const ring = formationSeats('ring', 18, directionAt);
    assert.ok(ring.some(s => s.x > 25) && ring.some(s => s.x < -25) && ring.some(s => s.y > 25) && ring.some(s => s.y < -25));
    assert.ok(formationSeats('wedge', 18, directionAt).every(s => s.x < 0));
    const shoe = formationSeats('horseshoe', 18, directionAt);
    assert.ok(shoe[0].x > 30 && !shoe.some(s => s.x < -45) && shoe.slice(12).every(s => s.x < 0 && Math.abs(s.y) <= 20));
});

test('seats: strikers in front, holes filled from behind, the worn change with the fresh', () => {
    const people = (healths: number[], bows: number[] = []): Seated[] => healths.map((health, seat) => ({ name: `p${seat}`, seat, health, striker: !bows.includes(seat) }));
    assert.deepEqual([...seatAll(people([1, 1, 1], [0]))], [['p1', 0], ['p2', 1], ['p0', 2]]);
    const four = people([1, 1, 1, 1, 1], [4]).filter(p => p.seat !== 1);
    assert.deepEqual([...closeRanks(four)].sort((a, b) => a[1] - b[1]).map(([name]) => name), ['p0', 'p3', 'p2', 'p4']);
    const seats = formationSeats('wedge', 5, directionAt);
    assert.deepEqual(relief(people([0.3, 1, 0.9, 1, 1]), seats), ['p0', 'p3']);
    assert.equal(relief(people([0.9, 1, 1, 0.3, 1]), seats), null);
    assert.equal(relief(people([0.3, 1, 0.35, 0.4, 0.3]), seats), null);
});

test('form_up changes shape without stopping anyone, and nonsense is refused', () => {
    const allies = [hero(), ...Array.from({ length: 8 }, (_, i) => hand(i, { gambits: IDLE })), archer(0, { gambits: IDLE })];
    for (const shape of FORMATIONS) {
        const state = run(battle(allies, far(), [{ command: 'form_up', formation: shape }]), 150);
        assert.equal(state.units.hero._formation?.shape, shape);
        for (const ally of allies.slice(1)) {
            const post = state.posts?.[ally.name];
            assert.ok(post && Math.hypot(state.units[ally.name].pos_x - post.x, state.units[ally.name].pos_y - post.y) < 12, `${shape} ${ally.name}`);
        }
        assert.equal(state.posts?.bow_0.squad?.slot, 8);
    }
    const bad = normalizeCommandInputLog({ schemaVersion: 'combat-command-input-v2', tickRate: 30, events: [{ tick: 1, seq: 0, issuerTeam: 0, unitIds: ['hero'], command: 'form_up', formation: 'blob' }] });
    assert.equal(!bad.ok && bad.error, 'INVALID_FORMATION');
    assert.throws(() => run(battle([hero({ formation: 'blob' })], far()), 1), /INVALID_FORMATION/);
});

test('the worn fall back, out of a charge too, and a fresh one steps up', () => {
    const allies = [hero({ formation: 'wedge' }), ...Array.from({ length: 6 }, (_, i) => hand(i, i === 0 ? { hp: 300 } : {}))];
    const calm = run(battle(allies, far()), 40);
    assert.equal(calm.posts?.hand_0.squad?.resting, true);
    assert.ok((calm.posts?.hand_0.squad?.slot ?? 0) >= 2);
    const charging = run(battle(allies, far(), [{ tick: 2, command: 'charge', unitIds: allies.slice(1).map(u => u.name), point: { x: 300, y: 100 } }]), 40);
    assert.equal(charging.posts?.hand_0.squad?.rush, undefined);
    assert.ok(charging.posts?.hand_1.squad?.rush);
});

test('a ring guards only while it stands, and a horseshoe only to the front', () => {
    const taken = (shape: Formation | undefined, foeY: number, walk = false) => {
        const mate = unit('mate', 300, 340, { leader: 'hero', gambits: IDLE });
        // The decoy, nearer, keeps the front facing north.
        const foe = unit('foe', 300, foeY, { gambits: [FIGHT[0]], attack: 100, attack_range: 400, move_speed: 0 });
        const spec = battle([hero({ hp: 1e6, max_hp: 1e6, formation: shape, radius: 3, pos_x: 340, move_speed: 8 }), mate], [foe, unit('decoy', 340, 230, { gambits: IDLE })], walk ? [{ command: 'steer', point: { x: 340, y: 500 } }] : []);
        let last = 0;
        let before = 1000;
        run(spec, 75, state => { if (state.units.mate.hp < before) last = before - state.units.mate.hp; before = state.units.mate.hp; });
        return last;
    };
    assert.equal(taken('ring', 180), 65);
    assert.equal(taken('ring', 180, true), 100);
    assert.equal(taken('horseshoe', 180), 65);
    assert.equal(taken('horseshoe', 480), 100);
    assert.equal(taken('wedge', 480), 135);
});

test('archers follow a leader who walks away instead of standing to shoot', () => {
    const allies = [hero({ formation: 'ring' }), ...Array.from({ length: 3 }, (_, i) => hand(i)), archer(0), archer(1)];
    const foes = Array.from({ length: 4 }, (_, i) => unit(`foe_${i}`, 240 + i * 40, 215, { move_speed: 40 }));
    const state = run(battle(allies, foes, [{ tick: 40, command: 'steer', point: { x: 300, y: 560 } }]), 150);
    for (const name of ['bow_0', 'bow_1']) {
        assert.equal(state.units[name]._dead ?? false, false);
        assert.ok(Math.hypot(state.units[name].pos_x - state.units.hero.pos_x, state.units[name].pos_y - state.units.hero.pos_y) < 75, name);
    }
});

test('the great battle in formation repeats exactly', () => {
    const spec = captainSpec(1, undefined, { formation: 'wedge', bow: true, mending: true });
    spec.field = { ...spec.field as BattlefieldV1, timeLimitTicks: 500, spawns: [] };
    assert.deepEqual(stableCombatOutputBytes(resolveCombat(spec)), stableCombatOutputBytes(resolveCombat(spec)));
});
