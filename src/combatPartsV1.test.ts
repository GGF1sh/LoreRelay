import { strict as assert } from 'node:assert';
import test from 'node:test';
import { BattlefieldError, BattlefieldV1 } from './combatBattlefieldCore';
import { conditionOf, driveLeft, modulesAfterBattle, partsFromModules, partsProblem, struckPart, UnitPart } from './combatPartsCore';
import { CommandInputEvent } from './combatRtsCommandInputCore';
import { TANK_PARTS, tankSpec } from './combatTankScene';
import { directionAt, toWorld } from './combatWeaponsCore';
import { BattleSpec, CombatState, createCombatState, createCombatStepContext, resolveCombat, stableCombatOutputBytes, stepCombat } from './gambitCombatCore';
import type { VehicleModule } from './vehicleCore';

const OPEN: BattlefieldV1 = { version: 1, cell: 10, cells: Array.from({ length: 60 }, () => '.'.repeat(60)) };
const IDLE = [{ cond: 'never', action: 'none' }];
const FIGHT = [{ cond: 'enemy_in_range', action: 'attack_nearest' }, { cond: 'nearest_enemy_exists', action: 'move_to_nearest_enemy' }];
const unit = (name: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
    name, role: 'Frontline', max_hp: 1000, hp: 1000, attack: 50, defense: 0, heal_power: 0, move_speed: 60,
    attack_range: 6, attack_cooldown: 1, radius: 7, pos_x: x, pos_y: y, gambits: IDLE, ...extra,
});
type Unit = ReturnType<typeof unit>;
const parts = (extra: Partial<UnitPart> = {}): UnitPart[] => TANK_PARTS.map(part => ({ ...part, hp: 100, maxHp: 100, ...extra }));
/** Stands at the middle, facing south (down the screen). */
const tank = (extra: Record<string, unknown> = {}) => unit('tank', 300, 300, { radius: 30, move_speed: 0, attack_range: 1, parts: parts(), turnDegrees: 30, ...extra });
function battle(allies: Unit[], enemies: Unit[], orders: Array<Partial<CommandInputEvent>> = []): BattleSpec {
    return {
        activePreset: 'parts', deltaSeconds: 1 / 30, viewport: { width: 600, height: 600 }, field: OPEN,
        participantOrder: [...allies, ...enemies].map(u => u.name), initialState: { units: { allies, enemies } },
        ...(orders.length ? { command: { schemaVersion: 'combat-command-input-v2', tickRate: 30, events: orders.map((o, seq) => ({ tick: 1, seq, issuerTeam: 0, unitIds: ['a'], ...o }) as CommandInputEvent) } } : {}),
    };
}
function run(spec: BattleSpec, ticks: number): CombatState {
    const ctx = createCombatStepContext(spec, spec.viewport);
    let state = createCombatState(spec);
    while (state.tick < ticks) state = stepCombat(state, ctx).state;
    return state;
}

test('the side a blow comes from decides the part; shots find the high one first', () => {
    const left = Object.fromEntries(TANK_PARTS.map(part => [part.id, part.hp]));
    const from = (degrees: number, shot = false, now = left) => struckPart(TANK_PARTS, now, directionAt(degrees), shot)?.id;
    assert.deepEqual([0, 50, 90, -90, 180, 170].map(d => from(d)), ['front', 'front', 'track_right', 'track_left', 'engine', 'engine']);
    assert.equal(from(0, true), 'turret');
    assert.equal(from(0, true, { ...left, turret: 0 }), 'front');
    assert.equal(from(0, false, { ...left, front: 0 }), undefined);
    assert.equal(driveLeft(TANK_PARTS, { ...left, track_left: 0 }), 0.5);
});

test('armour ahead shrugs off what the flank feels', () => {
    const hurt = (x: number, y: number) => 1000 - run(battle([unit('a', x, y, { gambits: FIGHT, move_speed: 0 })], [tank()]), 40).units.tank.hp;
    const ahead = hurt(300, 342);
    const beside = hurt(258, 300);
    assert.ok(ahead > 0 && beside > ahead * 3, `${ahead} / ${beside}`);
});

test('a broken turret falls silent, and broken tracks stop it', () => {
    const cannon = { id: 'cannon', part: 'turret', damage: 5, range: 400, cooldownSeconds: 0.5 };
    const shots = (hp: number) => resolveCombat({ ...battle([unit('a', 300, 500)], [tank({ weapons: [cannon], parts: parts().map(part => (part.id === 'turret' ? { ...part, hp } : part)) })]), field: { ...OPEN, timeLimitTicks: 60 } }).shots?.length ?? 0;
    assert.ok(shots(100) > 2);
    assert.equal(shots(0), 0);
    const goes = (broken: string[]) => run(battle([unit('a', 300, 560)], [tank({ move_speed: 40, gambits: FIGHT, parts: parts().map(part => (broken.includes(part.id) ? { ...part, hp: 0 } : part)) })]), 60).units.tank.pos_y - 300;
    const whole = goes([]);
    assert.ok(whole > 70 && Math.abs(goes(['track_left']) - whole / 2) < 3);
    assert.equal(goes(['track_left', 'track_right']), 0);
});

test('a slow body turns before it moves', () => {
    const spec = battle([unit('a', 300, 40)], [tank({ move_speed: 40, gambits: FIGHT, turnDegrees: 60 })]);
    const early = run(spec, 45).units.tank;
    assert.ok(early.pos_y === 300 && (early.face_y as number) < 0.3 && (early.face_y as number) > -0.3, 'a quarter turn in a second and a half, on the spot');
    assert.ok(run(spec, 150).units.tank.pos_y < 280);
});

test('parts that make no sense are refused', () => {
    const [first] = parts();
    for (const bad of [[{ ...first, hp: 101 }], [{ ...first, maxHp: 0, hp: 0 }], [{ ...first, role: 'wing' }], [first, first], 'x', [{ ...first, arcDegrees: 0 }]]) assert.ok(partsProblem(bad), JSON.stringify(bad));
    assert.throws(() => resolveCombat(battle([unit('a', 100, 100)], [tank({ weapons: [{ id: 'w', part: 'nothing', damage: 1, range: 9, cooldownSeconds: 1 }] })])), BattlefieldError);
    assert.throws(() => resolveCombat(battle([unit('a', 100, 100)], [tank({ turnDegrees: 0 })])), BattlefieldError);
});

test('a story vehicle brings its damage in and takes the new damage home', () => {
    const modules: VehicleModule[] = [
        { id: 'gun', slot: 'weapon', name: '主砲', condition: 'damaged' }, { id: 'drive', slot: 'engine', name: '機関' }, { id: 'radio', slot: 'sensor', name: '無線', condition: 'worn' },
    ];
    const moduleOf = { turret: 'gun', engine: 'drive', track_left: 'drive', track_right: 'drive' };
    const carried = partsFromModules(parts(), modules, moduleOf);
    assert.equal(carried.find(part => part.id === 'turret')?.hp, 40);
    const left = Object.fromEntries(carried.map(part => [part.id, part.hp]));
    assert.deepEqual(modulesAfterBattle(modules, carried, left, moduleOf), modules, 'an uneventful battle changes nothing');
    const after = modulesAfterBattle(modules, carried, { ...left, track_left: 0, turret: 30 }, moduleOf);
    assert.deepEqual(after.map(module => module.condition), ['damaged', 'disabled', 'worn']);
    assert.deepEqual([100, 75, 40, 0].map(hp => conditionOf(hp, 100)), ['ok', 'worn', 'damaged', 'disabled']);
});

test('one tank against a squad: repeatable, and gambits alone go round to the side', () => {
    const first = resolveCombat(tankSpec(2));
    assert.equal(stableCombatOutputBytes(resolveCombat(tankSpec(2))), stableCombatOutputBytes(first));
    assert.ok(JSON.stringify(first.decisions.filter(entry => entry.unit === 'hero')).includes('回り込み'));
    const wreck = first.finalState.units.find((u: { name: string }) => u.name === 'tank') as unknown as { _parts?: Record<string, number> } | undefined;
    assert.ok(!wreck?._parts || wreck._parts.front > 0, 'not by battering its front');
});

test('a barrel stays on the spot it fired at, and a ram goes the way the hull faces', () => {
    const spec = tankSpec(1);
    const ctx = createCombatStepContext(spec, spec.viewport);
    let state = createCombatState(spec);
    let shells = 0;
    let rams = 0;
    while (state.tick < 1200 && !state.units.tank._dead) {
        state = stepCombat(state, ctx).state;
        const { tank: t } = state.units;
        const face = { x: t.face_x ?? 0, y: t.face_y ?? 1 };
        for (const blast of state.pending ?? []) {
            if (blast.unit !== 'tank') continue;
            const aim = blast.fan ? toWorld(face, { x: 1, y: 0 }) : toWorld(face, { x: t._weapons![0].aimX, y: t._weapons![0].aimY });
            const to = blast.fan ? { x: blast.fan.dirX, y: blast.fan.dirY } : { x: blast.x - t.pos_x, y: blast.y - t.pos_y };
            const along = (aim.x * to.x + aim.y * to.y) / Math.hypot(to.x, to.y);
            assert.ok(along > 0.999, `${blast.weapon} at ${state.tick}: ${along}`);
            if (blast.fan) rams++; else shells++;
        }
    }
    assert.ok(shells > 0 && rams > 0);
});
