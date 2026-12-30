import { strict as assert } from 'node:assert';
import test from 'node:test';
import { BattlefieldV1 } from './combatBattlefieldCore';
import { musouSpec } from './combatMusouScene';
import { stepSiege, validateSiegeGauge } from './combatSiegeCore';
import { CommandInputEvent } from './combatRtsCommandInputCore';
import { PendingBlast, touchesBlast, validateWeapons, wayOut, WeaponError, WeaponMount } from './combatWeaponsCore';
import { BattleSpec, CombatState, createCombatState, createCombatStepContext, resolveCombat, stableCombatOutputBytes, stepCombat } from './gambitCombatCore';

const OPEN: BattlefieldV1 = { version: 1, cell: 10, cells: Array.from({ length: 50 }, () => '.'.repeat(50)) };
const IDLE = [{ cond: 'never', action: 'none' }];
const unit = (name: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
    name, role: 'Frontline', max_hp: 1000, hp: 1000, attack: 10, defense: 0, heal_power: 0, move_speed: 60,
    attack_range: 6, attack_cooldown: 1, radius: 8, pos_x: x, pos_y: y, gambits: IDLE, ...extra,
});
type Unit = ReturnType<typeof unit>;
type Order = Partial<CommandInputEvent>;
const CLEAVE: WeaponMount = { id: 'cleave', damage: 40, range: 60, cooldownSeconds: 5, sweepDegrees: 90, windupSeconds: 1 };
const WHIRL: WeaponMount = { id: 'whirl', damage: 50, range: 80, cooldownSeconds: 5, sweepDegrees: 360, manual: true, knockback: 30 };
const brute = (x = 250, y = 200) => unit('brute', x, y, { weapons: [CLEAVE] });
function battle(allies: Unit[], enemies: Unit[], orders: Order[] = []): BattleSpec {
    return {
        activePreset: 'musou', deltaSeconds: 1 / 30, viewport: { width: 500, height: 500 }, field: OPEN,
        participantOrder: [...allies, ...enemies].map(u => u.name), initialState: { units: { allies, enemies } },
        ...(orders.length ? { command: { schemaVersion: 'combat-command-input-v2', tickRate: 30, events: orders.map((o, seq) => ({ tick: 1, seq, issuerTeam: 0, unitIds: ['hero'], ...o }) as CommandInputEvent) } } : {}),
    };
}
function run(spec: BattleSpec, ticks: number, state: CombatState = createCombatState(spec)): CombatState {
    const ctx = createCombatStepContext(spec, spec.viewport);
    while (state.tick < ticks) state = stepCombat(state, ctx).state;
    return state;
}
const lost = (state: CombatState, name: string) => state.units[name].max_hp - state.units[name].hp;

test('a fan touches what overlaps it, and the way out really leads out', () => {
    for (const degrees of [24, 90, 140, 180, 270]) {
        const blast = { x: 0, y: 0, radius: 70, fan: { dirX: 0, dirY: 1, degrees } };
        assert.ok(touchesBlast(blast, { x: 0, y: 60 }, 8));
        assert.ok(touchesBlast(blast, { x: 0, y: 77 }, 8) && !touchesBlast(blast, { x: 0, y: 79 }, 8));
        assert.equal(touchesBlast(blast, { x: 0, y: -40 }, 8), false, `${degrees}: behind`);
        for (const start of [{ x: 0, y: 40 }, { x: 5, y: 60 }, { x: -20, y: 45 }]) {
            if (!touchesBlast(blast, start, 8)) continue;
            const out = wayOut(blast, start, 8);
            assert.ok(out && Math.abs(Math.hypot(out.x, out.y) - 1) < 1e-5);
            let steps = 0;
            while (steps < 90 && touchesBlast(blast, { x: start.x + out.x * steps, y: start.y + out.y * steps }, 8)) steps++;
            assert.ok(steps <= 48, `${degrees}: ${steps} units to get out`);
        }
    }
});

test('a wind-up is shown first, holds its owner still, and spares its own side', () => {
    const spec = battle([unit('hero', 250, 250)], [brute(), unit('mate', 270, 240)]);
    const early = run(spec, 15);
    const shown = early.pending?.[0] as PendingBlast;
    assert.deepEqual([shown.startTick, shown.impactTick, shown.radius, shown.fan?.degrees], [1, 31, 68, 90]);
    assert.equal(lost(early, 'hero'), 0);
    const late = run(spec, 31);
    assert.equal(lost(late, 'hero'), 40);
    assert.equal(lost(late, 'mate'), 0);
    assert.equal(late.units.brute.pos_y, 200);
});

test('stepping aside by hand or by gambit avoids it', () => {
    const steered = run(battle([unit('hero', 250, 250)], [brute()], [{ command: 'steer', point: { x: 330, y: 250 } }]), 40);
    assert.equal(lost(steered, 'hero'), 0);
    const wary = run(battle([unit('hero', 250, 250, { gambits: [{ cond: 'danger_here', action: 'leave_danger' }] })], [brute()]), 40);
    assert.equal(lost(wary, 'hero'), 0);
});

test('a steered hero stays where it was sent, strikes on its own, and leaves again on resume_gambit', () => {
    const chase = [{ cond: 'nearest_enemy_exists', action: 'move_to_nearest_enemy' }];
    const steer: Order = { command: 'steer', point: { x: 250, y: 300 } };
    const held = run(battle([unit('hero', 250, 350, { gambits: chase })], [unit('far', 250, 100)], [steer]), 200);
    assert.deepEqual([held.units.hero.pos_x, held.units.hero.pos_y, held.orders.hero?.command], [250, 300, 'steer']);
    assert.ok(lost(run(battle([unit('hero', 250, 350)], [unit('near', 250, 280)], [steer]), 100), 'near') > 0);
    const freed = run(battle([unit('hero', 250, 350, { gambits: chase })], [unit('far', 250, 100)], [steer, { command: 'resume_gambit', tick: 100 }]), 200);
    assert.ok(freed.units.hero.pos_y < 250);
});

test('only the light-footed run through a crowd', () => {
    const wall = Array.from({ length: 30 }, (_, i) => unit(`w${i}`, 10 + i * 16.5, 200, { move_speed: 0, attack: 0 }));
    const order: Order = { command: 'steer', point: { x: 250, y: 100 } };
    assert.ok(run(battle([unit('hero', 250, 300, { lightFooted: true })], wall, [order]), 150).units.hero.pos_y < 110);
    assert.ok(run(battle([unit('hero', 250, 300)], wall, [order]), 150).units.hero.pos_y > 200);
});

test('the big sweep waits for its order, throws people back, and breaks wind-ups', () => {
    const hero = unit('hero', 250, 250, { weapons: [WHIRL] });
    assert.equal(lost(run(battle([hero], [brute()]), 20), 'brute'), 0, 'never on its own');
    const spec = battle([hero], [brute()], [{ command: 'fire_at', point: { x: 250, y: 240 }, tick: 10 }]);
    const after = run(spec, 12);
    assert.equal(lost(after, 'brute'), 50);
    assert.ok(after.units.brute.pos_y <= 171, `${after.units.brute.pos_y}`);
    assert.equal(after.pending?.length, 0);
    assert.equal(lost(run(spec, 60), 'hero'), 0);
});

test('a sweep dies with its owner, and a save in mid wind-up resumes', () => {
    const killer = unit('hero', 250, 250, { weapons: [{ ...WHIRL, damage: 5000 }] });
    assert.equal(lost(run(battle([killer, unit('friend', 280, 250)], [brute(), unit('z', 20, 20)], [{ command: 'fire_at', point: { x: 250, y: 240 }, tick: 10 }]), 60), 'friend'), 0);
    const spec = battle([unit('hero', 250, 250)], [brute()]);
    const saved = JSON.parse(JSON.stringify(run(spec, 15))) as CombatState;
    assert.deepEqual(JSON.parse(JSON.stringify(run(spec, 90, saved))), JSON.parse(JSON.stringify(run(spec, 90))));
});

test('the warning goes the moment its owner falls, but a shell in the air keeps its mark', () => {
    const killer = (range: number) => unit('hero', 250, 250, { attack: 5000, attack_range: range, attack_cooldown: 0.5, gambits: [{ cond: 'enemy_in_range', action: 'attack_nearest' }] });
    const falls = (enemy: Unit, range: number) => {
        const spec = battle([killer(range)], [{ ...enemy, max_hp: 6000, hp: 6000 }, unit('z', 20, 20)]);
        const ctx = createCombatStepContext(spec, spec.viewport);
        let state = createCombatState(spec);
        while (!state.units[enemy.name]._dead && state.tick < 60) {
            const before = state.pending?.length ?? 0;
            state = stepCombat(state, ctx).state;
            if (state.units[enemy.name]._dead) assert.equal(before, 1, 'it fell while its attack was shown');
        }
        assert.ok(state.units[enemy.name]._dead);
        return state.pending?.length ?? 0;
    };
    assert.equal(falls(brute(), 60), 0);
    const lob: WeaponMount = { id: 'lob', damage: 10, range: 200, cooldownSeconds: 9, flightSeconds: 2, blastRadius: 20, arcing: true };
    assert.equal(falls(unit('thrower', 250, 200, { weapons: [lob] }), 60), 1);
});

const GAUGE = { reach: 30, loneSeconds: 2, drainSeconds: 1, relief: 0.1, damage: 25 };
const ringed = (count: number) => Array.from({ length: count }, (_, i) => unit(`p${i}`, 250 + [0, 30, 0, -30][i], 250 + [30, 0, -30, 0][i], { presses: true }));

test('a crowd fills the gauge instead of striking: more foes, sooner, and one blow when full', () => {
    const firstHit = (count: number) => {
        const attacks = resolveCombat({ ...battle([unit('hero', 250, 250, { siege: GAUGE })], ringed(count)), field: { ...OPEN, timeLimitTicks: 200 } }).attacks.filter(a => a.target === 'hero');
        assert.ok(attacks.every(a => a.weapon === 'siege' && a.damage === 25));
        return attacks[0].tick;
    };
    assert.ok(Math.abs(firstHit(1) - 60) <= 1 && Math.abs(firstHit(2) - 30) <= 1 && Math.abs(firstHit(4) - 15) <= 1);
});

test('getting away drains the gauge, felling a foe eases it, the big sweep empties it', () => {
    const half = run(battle([unit('hero', 250, 250, { siege: GAUGE })], ringed(1)), 30).units.hero._siege as number;
    assert.ok(Math.abs(half - 0.5) < 0.02);
    const away: Order = { command: 'steer', point: { x: 450, y: 450 }, tick: 31 };
    assert.equal(run(battle([unit('hero', 250, 250, { siege: GAUGE, move_speed: 200, attack_range: 0 })], ringed(1), [away]), 80).units.hero._siege, 0);
    assert.ok(stepSiege(GAUGE, 0.5, 3, 2, 1 / 30).filled < 0.5);
    const sweep: Order = { command: 'fire_at', point: { x: 250, y: 240 }, tick: 30 };
    assert.equal(run(battle([unit('hero', 250, 250, { siege: GAUGE, weapons: [WHIRL] })], ringed(1), [sweep]), 30).units.hero._siege, 0);
    for (const bad of [{ loneSeconds: 0 }, { damage: Number.NaN }, { relief: 2 }]) assert.throws(() => validateSiegeGauge({ ...GAUGE, ...bad }, 'u'));
});

test('gambits read the gauge and break away in time', () => {
    const wary = [{ cond: 'siege_above', param: 0.5, action: 'break_away' }];
    const far = run(battle([unit('hero', 250, 250, { siege: GAUGE, move_speed: 120, lightFooted: true, gambits: wary })], ringed(2)), 200);
    assert.equal(lost(far, 'hero'), 0);
});

test('gambits slip past the side of a wind-up and strike its owner from the flank, without dithering', () => {
    const rules = [{ cond: 'danger_here', param: 0.3, action: 'leave_danger' }, { cond: 'opening', action: 'flank' }, { cond: 'always', action: 'attack_nearest' }];
    const spec = battle([unit('hero', 210, 200, { move_speed: 170, lightFooted: true, gambits: rules })], [brute()]);
    const ctx = createCombatStepContext(spec, spec.viewport);
    let state = createCombatState(spec);
    let turnedBack = 0;
    let struck = 0;
    let last = { x: 0, y: 0 };
    while (state.tick < 60) {
        const from = state.units.hero;
        const swinging = !!state.pending?.length;
        const result = stepCombat(state, ctx);
        state = result.state;
        const step = { x: state.units.hero.pos_x - from.pos_x, y: state.units.hero.pos_y - from.pos_y };
        if (Math.hypot(step.x, step.y) > 1) {
            if (step.x * last.x + step.y * last.y < 0) turnedBack++;
            last = step;
        }
        if (swinging) struck += result.events.attacks.filter(hit => hit.unit === 'hero').length;
    }
    assert.equal(lost(state, 'hero'), 0);
    assert.ok(state.units.hero.pos_x > 240, 'it closed in on the flank instead of backing off');
    assert.ok(struck >= 1 && turnedBack <= 1, `${struck} blows, ${turnedBack} turns back`);
});

test('breaking away from a crowd goes on until the gauge is well down', () => {
    const wary = [{ cond: 'siege_above', param: 0.5, action: 'break_away' }, { cond: 'always', action: 'attack_nearest' }];
    const spec = battle([unit('hero', 250, 250, { siege: GAUGE, move_speed: 120, lightFooted: true, gambits: wary })], ringed(2));
    const ctx = createCombatStepContext(spec, spec.viewport);
    let state = createCombatState(spec);
    let was = false;
    let ended = 0;
    while (state.tick < 200) {
        const before = state.units.hero._siege ?? 0;
        state = stepCombat(state, ctx).state;
        const now = state.units.hero._breaking === true;
        if (was && !now) { ended++; assert.ok(before < 0.2, `turned back at ${before}`); }
        was = now;
    }
    assert.ok(ended >= 1);
});

test('weapon data that makes no sense is refused', () => {
    for (const bad of [{ sweepDegrees: 0 }, { windupSeconds: -1 }, { blastRadius: 5 }, { flightSeconds: 1, blastRadius: 5 }, { sweepDegrees: undefined }, { knockback: Number.NaN }]) {
        assert.throws(() => validateWeapons([{ ...CLEAVE, ...bad }], 'u'), WeaponError, JSON.stringify(bad));
    }
});

test('the hundred: a hundred enemies, all of it repeatable, and gambits alone use every trick', () => {
    const spec = musouSpec(1);
    assert.ok(spec.initialState.units.enemies.length >= 100);
    const first = resolveCombat(spec);
    assert.equal(stableCombatOutputBytes(resolveCombat(musouSpec(1))), stableCombatOutputBytes(first));
    assert.ok(first.shots?.some(shot => shot.unit === 'hero' && shot.weapon === 'whirl'));
    assert.ok(first.decisions.some(entry => entry.unit === 'hero' && JSON.stringify(entry).includes('退避')));
});
