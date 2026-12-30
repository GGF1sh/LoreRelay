import { strict as assert } from 'node:assert';
import test from 'node:test';
import { BattlefieldError, canStandAt, compileBattlefield } from './combatBattlefieldCore';
import {
    BattleSpec, CombatEvent, CombatState, combatTerminalOutcome, createCombatState, createCombatStepContext, resolveCombat, stableCombatOutputBytes, stepCombat,
} from './gambitCombatCore';

const CELLS = Array.from({ length: 24 }, (_, row) => row < 10 || row > 13 ? '.'.repeat(24) : `${'~'.repeat(9)}......${'~'.repeat(9)}`);
const FIELD = { version: 1 as const, cell: 10, cells: CELLS };

const unit = (name: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
    name, role: 'Frontline', max_hp: 100, hp: 100, attack: 10, defense: 0, heal_power: 0, move_speed: 60,
    attack_range: 20, attack_cooldown: 1, radius: 8, pos_x: x, pos_y: y, ...extra,
});
type Unit = ReturnType<typeof unit>;
type Order = { unitIds: string[]; command: string; team?: number; tick?: number; point?: { x: number; y: number }; targetId?: string };

function battle(allies: Unit[], enemies: Unit[], orders: Order[] = [], extra: Partial<BattleSpec> = {}): BattleSpec {
    return {
        activePreset: 'field', deltaSeconds: 1 / 30, viewport: { width: 900, height: 900 },
        participantOrder: [...allies, ...enemies].map(u => u.name), initialState: { units: { allies, enemies } }, field: FIELD,
        ...(orders.length ? {
            command: {
                schemaVersion: 'combat-command-input-v1', tickRate: 30,
                events: orders.map((o, seq) => ({ tick: o.tick ?? 1, seq, issuerTeam: o.team ?? 0, unitIds: o.unitIds, command: o.command, point: o.point, targetId: o.targetId })),
            },
        } : {}),
        ...extra,
    };
}
function run(spec: BattleSpec, ticks: number, each?: (state: CombatState) => void): { state: CombatState; attacks: CombatEvent[]; receipts: string[] } {
    const ctx = createCombatStepContext(spec, spec.viewport);
    let state = createCombatState(spec);
    const attacks: CombatEvent[] = [];
    const receipts: string[] = [];
    while (state.tick < ticks && !combatTerminalOutcome(state, ctx)) {
        const stepped = stepCombat(state, ctx);
        state = stepped.state;
        attacks.push(...stepped.events.attacks);
        receipts.push(...stepped.events.commandReceipts.map(r => `${r.unitId}:${r.kind}`));
        each?.(state);
    }
    return { state, attacks, receipts };
}
const STOP = (ids: string[], team = 0): Order => ({ unitIds: ids, command: 'stop', team });

test('units cross by the bridge and never stand in the water', () => {
    const ground = compileBattlefield(FIELD);
    const allies = Array.from({ length: 5 }, (_, i) => unit(`a${i}`, 25 + i * 18, 205));
    const enemies = Array.from({ length: 9 }, (_, i) => unit(`b${i}`, 160 + (i % 4) * 18, 25 + Math.floor(i / 4) * 18));
    const { attacks } = run(battle(allies, enemies), 900, state => {
        for (const u of Object.values(state.units)) if (!u._dead) assert.ok(canStandAt(ground, u.radius, u.pos_x, u.pos_y), `${u.name} at ${u.pos_x}, ${u.pos_y}`);
    });
    assert.ok(attacks.length > 10, 'they must meet and fight');
});

test('someone backing away from an enemy stops at the water', () => {
    const ground = compileBattlefield(FIELD);
    const archer = unit('a', 40, 160, { role: 'Shooter', attack_range: 120, max_hp: 1e6, hp: 1e6 });
    let closest = Infinity;
    run(battle([archer], [unit('b', 40, 220, { move_speed: 20, max_hp: 1e6, hp: 1e6 })]), 200, state => {
        assert.ok(canStandAt(ground, 8, state.units.a.pos_x, state.units.a.pos_y), `at ${state.units.a.pos_y}`);
        closest = Math.min(closest, state.units.a.pos_y);
    });
    assert.ok(closest < 152, 'it must have been driven to the bank');
});

test('three shields across the bridge cannot be walked past; with a gap they can', () => {
    const crowd = Array.from({ length: 24 }, (_, i) => unit(`b${i}`, 70 + (i % 6) * 18, 20 + Math.floor(i / 6) * 18, { radius: 7 }));
    const ids = crowd.map(u => u.name);
    const cross = (shields: Unit[]) => {
        const past = new Set<string>();
        const { state } = run(battle(shields, crowd, [STOP(shields.map(u => u.name)), { unitIds: ids, command: 'move_to', team: 1, point: { x: 120, y: 210 } }]), 900, now => {
            for (const id of ids) if (now.units[id].pos_y > 145) past.add(id);
        });
        assert.equal(state.tick, 900, 'the line must be tested for the whole time');
        return past.size;
    };
    const line = [102, 120, 138].map((x, i) => unit(`s${i}`, x, 135, { radius: 10, max_hp: 1e6, hp: 1e6 }));
    assert.equal(cross(line), 0);
    assert.ok(cross([line[0]]) > 12);
});

test('a front guard takes less from ahead, and the full blow from behind', () => {
    const hits = (guard?: number) => {
        const shield = unit('s', 120, 180, { frontGuard: guard, max_hp: 1000, hp: 1000 });
        const foes = [unit('front', 120, 162), unit('back', 120, 199, { attack_range: 20 })];
        const { attacks } = run(battle([shield], foes, [STOP(['s'])]), 2);
        return Object.fromEntries(attacks.filter(a => a.target === 's').map(a => [a.unit, a.damage]));
    };
    assert.deepEqual(hits(0.4), { front: 4, back: 10 });
    assert.deepEqual(hits(), { front: 10, back: 10 });
});

test('being surrounded gives no engagement-slot relief from behind', () => {
    const ability = { id: 'hit', tags: [], delivery: { shape: 'single_target', range: 30, maxTargets: 1 }, auto: { cooldown: 1 }, effects: [{ kind: 'damage', vector: 'physical', magnitude: 10, targetRequirement: [], penetration: { barrier: 'blocked', armor: 0 } }] };
    const around = [[0, -18], [18, 0], [0, 18], [-18, 0], [13, 13]].map(([dx, dy], i) => unit(`b${i}`, 120 + dx, 190 + dy, { normalAttackAbility: ability, radius: 4 }));
    const { attacks } = run(battle([unit('s', 120, 190, { max_hp: 900, hp: 900 })], around, [STOP(['s'])], { combatMode: 'mechanics_v1' }), 1);
    const damage = Object.fromEntries(attacks.filter(a => a.target === 's').map(a => [a.unit, a.damage]));
    assert.equal(Object.keys(damage).length, 5);
    assert.equal(damage.b3, damage.b0, 'fourth attacker, from the side');
    assert.equal(damage.b4, damage.b0, 'fifth attacker, from behind');
});

test('bodies in contact can strike even when the target is larger than the weapon is long', () => {
    const giant = unit('g', 120, 60, { radius: 27, move_speed: 0, max_hp: 1000, hp: 1000 });
    const { attacks } = run(battle([unit('a', 120, 180)], [giant]), 300);
    assert.ok(attacks.some(a => a.unit === 'a' && a.target === 'g'));
});

test('a squad sent to one point arrives, and a point in the water means its bank', () => {
    const squad = Array.from({ length: 6 }, (_, i) => unit(`a${i}`, 30 + i * 18, 220));
    const ids = squad.map(u => u.name);
    const far = unit('b', 225, 15, { move_speed: 0 });
    // stop at once after arriving would be a second order, so only completion is checked here
    const together = run(battle(squad, [far], [{ unitIds: ids, command: 'move_to', point: { x: 120, y: 180 } }]), 400);
    for (const id of ids) assert.ok(together.receipts.includes(`${id}:order_completed`), id);
    const wet = run(battle([squad[0]], [far], [{ unitIds: ['a0'], command: 'move_to', point: { x: 30, y: 120 } }]), 400);
    assert.ok(wet.receipts.includes('a0:order_completed'));
});

test('a battle on bad ground is refused when it is set up', () => {
    const refused = (spec: BattleSpec, code: string) => assert.throws(() => createCombatStepContext(spec), (e: unknown) => e instanceof BattlefieldError && e.code === code);
    refused(battle([unit('a', 30, 120)], [unit('b', 30, 20)]), 'UNIT_OFF_GROUND');
    refused(battle([unit('a', 30, 200, { radius: 0 })], [unit('b', 30, 20)]), 'INVALID_UNIT_RADIUS');
    refused(battle([unit('a', 30, 200)], [unit('b', 30, 20)], [], { field: { ...FIELD, version: 9 } as never }), 'INVALID_FIELD_VERSION');
});

test('the same ground and commands give the same battle, also when resumed from saved state', () => {
    const spec = battle(
        Array.from({ length: 6 }, (_, i) => unit(`a${i}`, 40 + i * 20, 200, { frontGuard: i < 2 ? 0.4 : undefined })),
        Array.from({ length: 10 }, (_, i) => unit(`b${i}`, 30 + i * 18, 30)),
        [{ unitIds: ['a0', 'a1'], command: 'attack_move', point: { x: 120, y: 145 } }],
    );
    assert.ok(resolveCombat(spec).replayHash);
    assert.equal(resolveCombat(spec).replayHash, resolveCombat(structuredClone(spec)).replayHash);
    // A fresh context has empty route caches; carrying on from JSON must not differ.
    const whole = run(spec, 240).state;
    let state = run(spec, 100).state;
    state = JSON.parse(JSON.stringify(state)) as CombatState;
    const ctx = createCombatStepContext(spec, spec.viewport);
    while (state.tick < whole.tick) state = stepCombat(state, ctx).state;
    assert.equal(stableCombatOutputBytes(state), stableCombatOutputBytes(JSON.parse(JSON.stringify(whole))));
});
