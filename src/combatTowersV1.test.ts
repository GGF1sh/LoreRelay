import { strict as assert } from 'node:assert';
import test from 'node:test';
import { BattlefieldV1, compileBattlefield } from './combatBattlefieldCore';
import { fortressDefenceSpec } from './combatFortressScene';
import { BattleSpec, resolveCombat, stableCombatOutputBytes, towerHolders } from './gambitCombatCore';

const STILL = [{ cond: 'enemy_in_range', action: 'attack_nearest' }];
const unit = (name: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
    name, role: 'Shooter', max_hp: 1000, hp: 1000, attack: 10, defense: 0, heal_power: 0, move_speed: 0,
    attack_range: 100, attack_cooldown: 1, radius: 8, pos_x: x, pos_y: y, gambits: STILL, ...extra,
});
const TOWER = { id: 't', x: 100, y: 300, r: 9, reach: 1.5, power: 2 };
const battle = (allies: ReturnType<typeof unit>[], foeY: number, towers = [TOWER], combatMode?: 'mechanics_v1'): BattleSpec => {
    const enemies = [unit('foe', 100, foeY, { attack_range: 6, gambits: [{ cond: 'never', action: 'none' }] })];
    const field: BattlefieldV1 = { version: 1, cell: 10, cells: Array.from({ length: 40 }, () => '.'.repeat(40)), towers, timeLimitTicks: 150 };
    return {
        activePreset: 'towers', deltaSeconds: 1 / 30, viewport: { width: 400, height: 400 }, field, ...(combatMode ? { combatMode } : {}),
        participantOrder: [...allies, ...enemies].map(u => u.name), initialState: { units: { allies, enemies } },
    };
};
const blows = (spec: BattleSpec, name = 'bow') => resolveCombat(spec).attacks.filter(a => a.unit === name).map(a => a.damage);

test('a shooter on a tower reaches a foe it cannot reach from the ground', () => {
    assert.equal(blows(battle([unit('bow', 100, 300)], 150, [])).length, 0);
    assert.ok(blows(battle([unit('bow', 100, 300)], 150)).length > 0);
    assert.equal(blows(battle([unit('bow', 100, 300)], 100)).length, 0, 'and no further than its reach');
});

test('its shots are stronger in both damage models', () => {
    for (const mode of [undefined, 'mechanics_v1'] as const) {
        const ground = blows(battle([unit('bow', 100, 300)], 220, [], mode));
        const raised = blows(battle([unit('bow', 100, 300)], 220, [TOWER], mode));
        assert.equal(raised[0], ground[0] * 2, String(mode));
        assert.equal(raised.length, ground.length);
    }
});

test('one shooter a tower, and only shooters', () => {
    const tie = [unit('bow', 98, 300), unit('bow2', 102, 300)] as never[];
    assert.deepEqual([...towerHolders([TOWER], tie).keys()], ['bow']);
    const others = [unit('sword', 100, 300, { attack_range: 6 }), unit('healer', 100, 300, { heal_power: 9 }), unit('dead', 100, 300, { hp: 0 }), unit('far', 120, 300)] as never[];
    assert.equal(towerHolders([TOWER], others).size, 0);
});

test('bad towers are refused', () => {
    const field = (towers: unknown) => () => compileBattlefield({ version: 1, cell: 10, cells: ['....', '....'], towers });
    for (const bad of ['x', [null], [{ ...TOWER, x: 999 }], [{ ...TOWER, x: 5, y: 5, reach: 0.5 }], [{ ...TOWER, x: 5, y: 5, power: 9 }], [{ ...TOWER, x: 5, y: 5, r: 0 }],
        [{ ...TOWER, x: 5, y: 5 }, { ...TOWER, x: 5, y: 5 }]]) assert.throws(field(bad), /INVALID_FIELD_TOWER/);
    assert.equal(compileBattlefield({ version: 1, cell: 10, cells: ['....'] }).towers.length, 0);
});

test('the fort: bows sent up do more from the same spots than without the towers, and it replays', () => {
    const towers = fortressDefenceSpec(1).field!.towers!;
    const events = [['bow_1', towers[0]], ['bow_2', towers[1]]].map(([name, tower], seq) => ({
        tick: 1, seq, issuerTeam: 0, unitIds: [name as string], command: 'take_post' as const, point: { x: (tower as typeof TOWER).x, y: (tower as typeof TOWER).y },
    }));
    const command = { schemaVersion: 'combat-command-input-v2' as const, tickRate: 30, events };
    const run = (on: boolean) => resolveCombat(fortressDefenceSpec(2, command, { towers: on }));
    const harm = (r: ReturnType<typeof run>) => r.attacks.filter(a => /^bow/.test(String(a.unit))).reduce((sum, a) => sum + a.damage, 0);
    const up = run(true);
    assert.ok(harm(up) > harm(run(false)) * 1.2);
    assert.deepEqual(stableCombatOutputBytes(run(true)), stableCombatOutputBytes(up));
});

const BREAKER = [{ cond: 'tower_held', action: 'assault_tower' }];
const breakers = (bow: Record<string, unknown>, hp: number | undefined): BattleSpec => {
    const spec = battle([unit('bow', 100, 300, bow)], 180, [{ ...TOWER, ...(hp ? { hp } : {}) }] as never);
    Object.assign(spec.initialState.units.enemies[0], { move_speed: 60, attack: 25, gambits: BREAKER });
    spec.field!.timeLimitTicks = 400;
    return spec;
};

test('a breaker goes for a tower with a shooter on it, and once it falls nobody gains from it', () => {
    const idle = { gambits: [{ cond: 'never', action: 'none' }] };
    const result = resolveCombat(breakers(idle, 100));
    const hits = result.objectHits!.filter(hit => hit.object === 't');
    assert.deepEqual(hits.map(hit => hit.hp), [75, 50, 25, 0]);
    const roster = [unit('bow', 100, 300)] as never[];
    assert.equal(towerHolders([{ ...TOWER, hp: 100 }], roster, { t: 0 }).size, 0);
    assert.equal(towerHolders([{ ...TOWER, hp: 100 }], roster, { t: 1 }).size, 1);
});

test('it leaves empty towers and unbreakable ones alone', () => {
    const idle = { gambits: [{ cond: 'never', action: 'none' }] };
    assert.equal((resolveCombat(breakers({ ...idle, attack_range: 6 }, 100)).objectHits ?? []).length, 0);
    assert.equal((resolveCombat(breakers(idle, undefined)).objectHits ?? []).length, 0);
});

test('a tower may not share its id with an object', () => {
    const gate = { id: 't', kind: 'gate', x: 20, y: 10, hw: 5, hh: 5, hp: 10 };
    assert.throws(() => compileBattlefield({ version: 1, cell: 10, cells: ['....', '....'], objects: [gate], towers: [{ ...TOWER, x: 5, y: 5 }] }), /INVALID_FIELD_TOWER/);
});

test('an archer climbs an empty tower in sight, only the nearest one, and never one that is held or broken', () => {
    const climb = [{ cond: 'tower_free', param: 120, action: 'climb_tower' }, { cond: 'on_tower', action: 'none' }, { cond: 'nearest_enemy_exists', action: 'move_to_nearest_enemy' }];
    const end = (ally: Record<string, unknown>, tower: Record<string, unknown> = {}, second = 0) => {
        const spec = battle([unit('bow', 390, 390, { gambits: [{ cond: 'never', action: 'none' }], ...ally })], 220, [{ ...TOWER, ...tower }]);
        Object.assign(spec.initialState.units.enemies[0], { move_speed: 60, attack_range: 90, gambits: climb });
        if (second) {
            spec.initialState.units.enemies.push({ ...unit('foe2', 100, second, { move_speed: 60, attack_range: 90, gambits: climb }) } as never);
            spec.participantOrder.push('foe2');
        }
        const units = resolveCombat(spec).finalState.units as unknown as Array<{ name: string; pos_x: number; pos_y: number }>;
        return units.filter(u => Math.hypot(u.pos_x - TOWER.x, u.pos_y - TOWER.y) <= TOWER.r).map(u => u.name);
    };
    assert.deepEqual(end({}), ['foe']);
    assert.deepEqual(end({}, {}, 200), ['foe'], 'the farther one leaves it alone');
    assert.deepEqual(end({ pos_x: 100, pos_y: 300, hp: 5000, max_hp: 5000 }), ['bow']);
});
