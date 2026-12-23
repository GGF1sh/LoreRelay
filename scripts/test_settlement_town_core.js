#!/usr/bin/env node
'use strict';

/** Town plan for the kit-drawn settlement view: building types, lots, roads and its opt-in payload. */

const assert = require('assert');
const path = require('path');

const out = path.join(__dirname, '..', 'out');
const town = require(path.join(out, 'settlementTownCore.js'));
const { buildSettlementDioramaSnapshot } = require(path.join(out, 'settlementDioramaCore.js'));
const { buildSettlementViewSnapshot, SETTLEMENT_TILE_CODES } = require(path.join(out, 'settlementViewCore.js'));
const { parseSettlementState } = require(path.join(out, 'settlementCore.js'));
const { SETTLEMENT_BUILDING_TYPES, SETTLEMENT_BUILDING_LOTS, settlementBuildingType, buildSettlementTownPlan } = town;

function view(width, height, tiles, extra = {}) {
    return {
        version: 1, settlementId: 'test_town', name: 'Test Town', layerId: 'z0', layers: [], legend: [],
        width, height, markers: [], tiles: tiles.map(([x, y, code, label]) => ({ x, y, z: 0, code, label })), ...extra,
    };
}

/** Rows of characters -> a view that describes every tile. */
function dense(rows, names) {
    return view(rows[0].length, rows.length, rows.flatMap((row, y) => [...row].map((c, x) => [x, y, ...names[c]])));
}

function checkPlan(plan, name) {
    const most = town.MAX_TOWN_SIZE + 4; // a two-cell rim is added around spread-out settlements
    assert(plan.width <= most && plan.depth <= most, `${name}: size is capped`);
    assert.strictEqual(plan.cells.length, plan.depth, `${name}: one row per depth`);
    for (const row of plan.cells) { assert(new RegExp(`^[.prwdbxGh]{${plan.width}}$`).test(row), `${name}: row "${row}"`); }
    const taken = new Set();
    for (const b of plan.buildings) {
        assert(SETTLEMENT_BUILDING_TYPES.includes(b.type), `${name}: ${b.type} is a known type`);
        for (let y = b.y; y < b.y + b.d; y++) {
            for (let x = b.x; x < b.x + b.w; x++) {
                assert(x >= 0 && y >= 0 && x < plan.width && y < plan.depth, `${name}: ${b.label} stays on the map`);
                assert(!taken.has(`${x},${y}`), `${name}: ${b.label} overlaps another lot at ${x},${y}`);
                assert(!'wx'.includes(plan.cells[y][x]), `${name}: ${b.label} stands on land`);
                taken.add(`${x},${y}`);
            }
        }
    }
    const f = plan.focus;
    assert(f.x0 >= 0 && f.y0 >= 0 && f.x1 < plan.width && f.y1 < plan.depth && f.x0 <= f.x1 && f.y0 <= f.y1, `${name}: focus on the map`);
}

// --- building types ---------------------------------------------------------
for (const [code, label, expected] of [
    ['floor', '宿屋', 'inn'], ['floor', 'The Gilded Inn', 'inn'], ['floor', '客栈', 'inn'],
    ['market', '朝市', 'market'], ['floor', '雑貨店', 'shop'], ['floor', 'Customs Office', 'shop'],
    ['stockpile', '倉庫', 'warehouse'], ['workshop', '鍛冶屋', 'workshop'], ['floor', '古い灯台', 'tower'],
    ['floor', 'Watchtower', 'tower'], ['floor', '神社', 'shrine'], ['floor', 'Chapel', 'shrine'],
    ['floor', '診療所', 'clinic'], ['floor', 'Harbor Guard Barracks', 'barracks'], ['floor', '民家', 'house'],
    // No useful name: the tile code decides.
    ['market', '', 'market'], ['workshop', 'No. 4', 'workshop'], ['stockpile', 'X', 'warehouse'],
    ['quarters', '', 'house'], ['clinic', '', 'clinic'], ['barracks', '', 'barracks'], ['shrine', '', 'shrine'],
    ['ruins', '宿屋', 'ruins'],
    // Nothing recognised: an ordinary house.
    ['floor', 'ぬるぽ館の謎', 'house'], ['floor', 'Zorblax', 'house'], ['no_such_code', 'Zorblax', 'house'], ['floor', '', 'house'],
]) {
    assert.strictEqual(settlementBuildingType(code, label), expected, `${code} "${label}"`);
}
assert.deepStrictEqual(Object.keys(SETTLEMENT_BUILDING_LOTS), [...SETTLEMENT_BUILDING_TYPES], 'every type has a lot');

// --- a view that describes every tile keeps its own shape --------------------
const names = {
    '.': ['empty', ''], '#': ['wall', '城壁'], G: ['gate', '門'], '~': ['water', '海'], '=': ['floor', '桟橋'],
    ',': ['floor', '岸壁'], I: ['floor', '宿屋'], M: ['market', '朝市'], T: ['floor', '灯台'], r: ['floor', '灯台への道'], Q: ['floor', '謎の館'],
};
const harbourRows = [
    '####G#######',
    '....r.......',
    '.III.r..QQ..',
    '.III.r..QQ..',
    '.III.r......',
    '.....r.MMM..',
    ',,,,,,,,,,,,',
    '~~=~~~~~~~TT',
    '~~=~~~~~~~TT',
    '~~~~~~~~~~~~',
];
const harbour = dense(harbourRows, names);
{
    const before = JSON.stringify(harbour);
    const plan = buildSettlementTownPlan(harbour);
    checkPlan(plan, 'harbour');
    assert.strictEqual(JSON.stringify(harbour), before, 'planning never edits its input');
    assert.deepStrictEqual(buildSettlementTownPlan(harbour), plan, 'the same view gives the same town');
    assert.deepStrictEqual([plan.width, plan.depth], [12, 10], 'a dense view is not stretched');
    const types = plan.buildings.map((b) => b.type).sort();
    assert.deepStrictEqual(types, ['house', 'inn', 'market', 'tower'], 'the road to the lighthouse is not a second tower');
    assert.strictEqual(plan.buildings.find((b) => b.type === 'house').label, '謎の館', 'an unknown building stands as a house');
    assert.strictEqual(plan.buildings.find((b) => b.type === 'tower').beacon, true, 'a tower beside water is a lighthouse');
    assert.strictEqual(plan.cells[7][2], 'd', 'the pier stays where it was');
    assert.strictEqual(plan.cells[0][4], 'G', 'the gate stays in the wall');
}

// --- a handful of points is spread into lots joined by roads ------------------
for (const [width, height] of [[8, 8], [12, 5], [3, 3], [1, 1]]) {
    const points = [[0, 0, 'market', 'Market'], [6, 1, 'workshop', 'Forge'], [2, 4, 'quarters', 'Homes'], [7, 7, 'water', 'Harbor'], [9, 3, 'shrine', 'Shrine']]
        .filter(([x, y]) => x < width && y < height);
    const plan = buildSettlementTownPlan(view(width, height, points));
    checkPlan(plan, `${width}x${height}`);
    const wanted = points.filter(([, , code]) => code !== 'water').length;
    assert.strictEqual(new Set(plan.buildings.map((b) => b.label)).size, wanted, `${width}x${height}: every building got a lot`);
}
assert.strictEqual(buildSettlementTownPlan(view(8, 8, [])), undefined, 'nothing to draw: no town, so the box view is used');
for (const size of [32, 60]) {
    const crowd = [];
    for (let y = 0; y < size; y++) { for (let x = 0; x < size; x++) { crowd.push([x, y, 'quarters', `Home ${x}-${y}`]); } }
    const plan = buildSettlementTownPlan(view(size, size, crowd));
    checkPlan(plan, `crowded ${size}x${size}`);
    assert(plan.buildings.length <= town.MAX_TOWN_BUILDINGS, 'building count is capped');
}

// --- real settlement files (points with places, structures and people) ------------
for (const withLayout of [true, false]) {
    const state = parseSettlementState({
        version: 1, settlementId: 'river_post', name: 'River Post', morale: 50, safety: 50, stocks: [],
        structures: [{ id: 'mill', name: 'River Mill', status: 'intact', layerId: 'z0' }],
        residents: [{ id: 'npc_a', role: 'Miller' }], visitors: [], merchants: [], incidents: [],
    });
    const layout = withLayout ? {
        version: 1, settlementId: 'river_post', layers: ['z0'], markers: [],
        zones: [{ id: 'mill', label: 'River Mill', layerId: 'z0', x: 2, y: 3 }, { id: 'dock', label: 'River Dock', layerId: 'z0', x: 6, y: 6 }],
    } : undefined;
    const plan = buildSettlementTownPlan(buildSettlementViewSnapshot({ state, layout, selectedLayerId: 'z0' }));
    checkPlan(plan, `river post, layout ${withLayout}`);
    if (withLayout) { assert.deepStrictEqual(plan.buildings.map((b) => b.type), ['workshop'], 'a River Mill is a building, not water'); }
}

// --- payload: only when asked for, only for the ground layer ---------------------
{
    const plain = buildSettlementDioramaSnapshot({ view: harbour, options: { theme: 'fantasy' } });
    const withTown = buildSettlementDioramaSnapshot({ view: harbour, options: { theme: 'fantasy', includeTown: true } });
    assert.strictEqual(plain.town, undefined, 'no town unless asked for');
    assert(withTown.town, 'town included when asked for');
    assert.deepStrictEqual({ ...withTown, town: undefined }, { ...plain, town: undefined }, 'the box view data is untouched');
    const cellar = buildSettlementDioramaSnapshot({ view: { ...harbour, layerId: 'z-1' }, options: { theme: 'fantasy', includeTown: true } });
    assert(cellar && cellar.town === undefined, 'cellars and upper floors stay boxes');

    const planner = require(path.join(out, 'settlementTownCore.js'));
    const real = planner.buildSettlementTownPlan;
    planner.buildSettlementTownPlan = () => { throw new Error('planner bug'); };
    const survived = buildSettlementDioramaSnapshot({ view: harbour, options: { theme: 'fantasy', includeTown: true } });
    planner.buildSettlementTownPlan = real;
    assert(survived.blocks.length > 0 && survived.town === undefined, 'a planner failure leaves the box view intact');
}

assert(!SETTLEMENT_TILE_CODES || SETTLEMENT_TILE_CODES.every((code) => SETTLEMENT_BUILDING_TYPES.includes(settlementBuildingType(code, ''))),
    'every tile code maps to a drawable type');
// --- no building is squeezed out, however crowded the town ---------------------------------
{
    const { buildSettlementViewSnapshot } = require(path.join(out, 'settlementViewCore.js'));
    const names = ['House', 'Warehouse', 'Clinic', 'Barracks', 'Shrine', 'Workshop', 'Market', 'Quarters'];
    const state = (id, structures = []) => ({ version: 1, settlementId: id, name: 'Town', morale: 50, safety: 50, stocks: [], structures, residents: [], visitors: [], merchants: [], incidents: [] });
    let seed = 7;
    const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
    for (let k = 0; k < 160; k++) {
        const labels = Array.from({ length: 4 + (k % 14) }, (_, i) => `${names[(i + k) % 8]} ${i}`);
        const zones = [['North Wall', 0, 0], ['South Wall', 15, 15], ...labels.map((label) => [label, 2 + random(6), 2 + random(6)])];
        const layout = { version: 1, settlementId: `c${k}`, layers: ['z0'], markers: [], zones: zones.map(([label, x, y], i) => ({ id: `z${i}`, layerId: 'z0', label, x, y })) };
        const structures = labels.map((name, i) => ({ id: `b${k}_${i}`, name, status: 'intact', layerId: 'z0' }));
        for (const input of [{ state: state(`c${k}`), layout }, { state: state(`f${k}`, structures) }]) {
            const town = buildSettlementTownPlan(buildSettlementViewSnapshot(input));
            const drawn = town.buildings.map((b) => b.label);
            assert.deepStrictEqual(labels.filter((label) => { const n = drawn.filter((d) => d === label).length; return /^Market/.test(label) ? n < 1 || n > 3 : n !== 1; }), [], `town ${k}: every building once, a market with up to two street stalls`);
            assert.deepStrictEqual(town.buildings, buildSettlementTownPlan(buildSettlementViewSnapshot(input)).buildings, `town ${k}: same town, same stalls`);
            const cells = town.buildings.flatMap((b) => Array.from({ length: b.w * b.d }, (_, i) => `${b.x + (i % b.w)},${b.y + Math.floor(i / b.w)}`));
            assert.strictEqual(new Set(cells).size, cells.length, `town ${k}: buildings do not overlap`);
        }
    }
    // Two places may share a name, also when it is one the tile map files under plain floor.
    for (const label of ['Blacksmith', 'Mill', '屋台', '朝市', 'Workshop', '工房']) {
        for (const [x, y] of [[9, 9], [3, 3], [4, 3]]) {
            const zones = [[3, 3], [x, y]].map(([zx, zy], i) => ({ id: `s${i}`, layerId: 'z0', label, x: zx, y: zy }));
            const plan = buildSettlementTownPlan(buildSettlementViewSnapshot({ state: state('same'), layout: { version: 1, settlementId: 'same', layers: ['z0'], markers: [], zones } }));
            assert(plan.buildings.filter((b) => b.label === label).length >= 2, `${label} at ${x},${y}: both places are built`);
        }
    }
    // Fully tiled map: small houses with one name, far apart, are separate houses.
    const tiles = [];
    for (let y = 0; y < 8; y++) { for (let x = 0; x < 8; x++) {
        const house = (x === 1 && y === 1) || (x === 6 && y === 6);
        tiles.push({ x, y, z: 0, code: house ? 'quarters' : 'empty', label: house ? '民家' : '' });
    } }
    assert.strictEqual(buildSettlementTownPlan({ settlementId: 'd', name: 'd', layerId: 'z0', layers: [], legend: [], width: 8, height: 8, tiles, markers: [] }).buildings.length, 2);
}

console.log('settlement town core: all passed');
