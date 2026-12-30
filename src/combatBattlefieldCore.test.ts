import { strict as assert } from 'node:assert';
import test from 'node:test';
import {
    BattlefieldError, BattlefieldV1, ContactBody, canStandAt, compileBattlefield, isInFront, nextWaypoint, placeOnGround, reachablePoint, separateBodies,
} from './combatBattlefieldCore';

/** 24 x 24 cells of 10: a river across rows 10-13 with a bridge over columns 9-14 (60 wide). */
function riverField(bridge = true): BattlefieldV1 {
    return {
        version: 1, cell: 10,
        cells: Array.from({ length: 24 }, (_, row) => row < 10 || row > 13 ? '.'.repeat(24) : `${'~'.repeat(9)}${(bridge ? '.' : '~').repeat(6)}${'~'.repeat(9)}`),
    };
}
const body = (x: number, y: number, radius = 8, team = 0): ContactBody => ({ pos_x: x, pos_y: y, radius, team, footing: 0, travelling: false });

test('malformed ground is refused, never replaced by open ground', () => {
    const good = riverField();
    const cases: Array<[string, unknown]> = [
        ['INVALID_FIELD', null], ['INVALID_FIELD', []],
        ['INVALID_FIELD_VERSION', { ...good, version: 2 }],
        ['INVALID_FIELD_CELL', { ...good, cell: 0 }], ['INVALID_FIELD_CELL', { ...good, cell: NaN }],
        ['INVALID_FIELD_SIZE', { ...good, cells: [] }], ['INVALID_FIELD_SIZE', { ...good, cells: Array(129).fill('.') }],
        ['INVALID_FIELD_ROW', { ...good, cells: ['..', '.'] }],
        ['INVALID_FIELD_CODE', { ...good, cells: ['.x'] }],
    ];
    for (const [code, raw] of cases) assert.throws(() => compileBattlefield(raw), (e: unknown) => e instanceof BattlefieldError && e.code === code, code);
});

test('a body stands only where it fits', () => {
    const field = compileBattlefield(riverField());
    assert.ok(canStandAt(field, 8, 120, 115));
    assert.ok(!canStandAt(field, 8, 92, 115), 'too close to the rail');
    assert.ok(canStandAt(field, 4, 92, 115), 'a small body fits there');
    assert.ok(!canStandAt(field, 8, 40, 115), 'water');
    assert.ok(!canStandAt(field, 40, 120, 115), 'too big for the bridge');
    assert.ok(!canStandAt(field, 8, -1, 5) && !canStandAt(field, 8, NaN, 5));
});

test('a walker reaches the far bank over the bridge without touching water', () => {
    const field = compileBattlefield(riverField());
    for (const radius of [4, 8, 20]) {
        const walker = body(25, 35, radius);
        const goal = { x: 215, y: 205 };
        let crossed = false;
        let ticks = 0;
        while (Math.hypot(walker.pos_x - goal.x, walker.pos_y - goal.y) > 2 && ticks++ < 600) {
            const next = nextWaypoint(field, walker, goal);
            const d = Math.hypot(next.x - walker.pos_x, next.y - walker.pos_y);
            const step = Math.min(2, d);
            placeOnGround(field, walker, walker.pos_x + ((next.x - walker.pos_x) / d) * step, walker.pos_y + ((next.y - walker.pos_y) / d) * step);
            assert.ok(canStandAt(field, radius, walker.pos_x, walker.pos_y));
            if (walker.pos_y > 100 && walker.pos_y < 140) crossed = true;
        }
        assert.ok(ticks < 600 && crossed, `radius ${radius}: ${ticks} ticks`);
    }
});

test('a point that cannot be walked to becomes the nearest one that can', () => {
    const noBridge = compileBattlefield(riverField(false));
    const bank = reachablePoint(noBridge, body(120, 50), { x: 120, y: 200 });
    assert.deepEqual(bank, { x: 115, y: 85 });
    const open = compileBattlefield(riverField());
    assert.deepEqual(reachablePoint(open, body(120, 50), { x: 120, y: 200 }), { x: 120, y: 200 });
});

test('a held line does not give way to a crowd, but does to something much heavier', () => {
    const field = compileBattlefield({ version: 1, cell: 10, cells: Array(24).fill('.'.repeat(24)) });
    const holder = { ...body(120, 120, 10, 0), footing: 1 as const };
    const crowd = Array.from({ length: 12 }, (_, i) => body(112 + (i % 3) * 8, 104 - Math.floor(i / 3) * 5, 7, 1));
    for (let i = 0; i < 60; i++) { for (const c of crowd) c.pos_y += 1; separateBodies(field, [holder, ...crowd]); }
    assert.deepEqual([holder.pos_x, holder.pos_y], [120, 120]);
    separateBodies(field, [holder, body(120, 95, 26, 1)]);
    assert.ok(holder.pos_y > 120);
});

test('friends on the move pass each other, and stacked bodies come apart', () => {
    const field = compileBattlefield(riverField());
    const mover = { ...body(100, 50), travelling: true };
    const friend = body(104, 50);
    separateBodies(field, [mover, friend]);
    assert.deepEqual([mover.pos_x, friend.pos_x], [100, 104]);
    const a = body(60, 50);
    const b = body(60, 50);
    separateBodies(field, [a, b]);
    assert.ok(Math.abs(b.pos_x - a.pos_x - 16) < 1e-3 && a.pos_y === b.pos_y);
});

test('the front covers sixty degrees either way', () => {
    const unit = body(100, 100);
    assert.ok(isInFront(unit, 0, -5, body(100, 50)));
    assert.ok(isInFront(unit, 0, -5, body(140, 70)));
    assert.ok(!isInFront(unit, 0, -5, body(150, 100)));
    assert.ok(!isInFront(unit, 0, -5, body(100, 150)));
});
