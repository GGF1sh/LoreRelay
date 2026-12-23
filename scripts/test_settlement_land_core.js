#!/usr/bin/env node
'use strict';

/** Land around the 3D town: biome from the world map, neutral when unknown, nothing undiscovered. */

const assert = require('assert');
const path = require('path');

const out = path.join(__dirname, '..', 'out');
const { TILE_BIOME_CODES, TILE_CODE_SET, buildTileOvermap } = require(path.join(out, 'tileOvermapCore.js'));
const land = require(path.join(out, 'settlementLandCore.js'));
const { buildSettlementTownPlan } = require(path.join(out, 'settlementTownCore.js'));
const { buildSettlementDioramaSnapshot } = require(path.join(out, 'settlementDioramaCore.js'));
const { buildSettlementSurroundings, buildTownLand, NEUTRAL_LAND_CODE, SURROUNDINGS_REACH, TOWN_LAND_PAD } = land;

const SIDE = SURROUNDINGS_REACH * 2 + 1;

/** Home region in the middle; a close neighbour on each side so the view reaches them. */
function world(homeBiome, east = 'desert', west = 'volcanic', extra = {}) {
    return {
        meta: { worldName: 'Land Test', worldSeed: 'land-test' },
        factions: [],
        geography: {
            regions: [
                { id: 'home', name: 'Home', type: 'other', biome: homeBiome, x: 500, y: 500, connectedTo: ['east'], ...extra },
                { id: 'east', name: 'East', type: 'other', biome: east, x: 600, y: 500, connectedTo: ['home'] },
                { id: 'west', name: 'West', type: 'other', biome: west, x: 400, y: 500, hazard: 'radiation' },
            ],
            locations: [{ id: 'town', name: 'Town', regionId: 'home', type: 'settlement' }, { id: 'nowhere', name: 'Nowhere', type: 'settlement' }],
        },
    };
}
const fogOf = (discovered, rumored = []) => ({ discoveredRegionIds: discovered, rumoredRegionIds: rumored, visitedLocationIds: [] });
const around = (forge, fog, locationId = 'town') => buildSettlementSurroundings({ forge, overmap: buildTileOvermap(forge), fog, locationId });
const codes = (rows) => new Set(rows.join('').replace(/ /g, ''));
const ALL = fogOf(['home', 'east', 'west']);

// The planner spells its codes out; they must stay the tile map's.
assert.strictEqual(NEUTRAL_LAND_CODE, TILE_BIOME_CODES.other);
assert.deepStrictEqual([TILE_BIOME_CODES.sea, TILE_BIOME_CODES.coast, TILE_BIOME_CODES.swamp], ['s', 'c', 'w']);

// --- biome selection -----------------------------------------------------------
const plain = Array(10).fill('.'.repeat(12));
for (const [biome, code] of Object.entries(TILE_BIOME_CODES)) {
    if (biome === 'other') { continue; }
    const forge = world(biome);
    const before = JSON.stringify(forge);
    const view = around(forge, ALL);
    assert.strictEqual(view.home, code, `${biome}: the settlement's region decides`);
    assert.strictEqual(view.rows.length, SIDE);
    assert(view.rows.every((r) => r.length === SIDE && [...r].every((c) => TILE_CODE_SET.has(c))), `${biome}: known codes only`);
    assert.strictEqual(view.rows[SURROUNDINGS_REACH][SURROUNDINGS_REACH], code, `${biome}: the town's own tile`);
    assert(view.rows.join('').includes('d'), `${biome}: the discovered neighbour is in sight`);
    const band = buildTownLand(plain, view);
    assert(codes(band.rows).has(code), `${biome}: its land is around the town`);
    assert.deepStrictEqual(buildTownLand(plain, around(forge, ALL)), band, `${biome}: same world and place, same land`);
    assert.strictEqual(JSON.stringify(forge), before, `${biome}: the world is not edited`);
}
assert(codes(buildTownLand(plain, around(world('sea'), ALL)).rows).has('s'), 'an island has open water around it');
assert(codes(buildTownLand(plain, around(world('coast'), ALL)).rows).has('s'), 'a coast town has the sea on some side');
assert(!codes(buildTownLand(plain, around(world('mountain'), ALL)).rows).has('s'), 'a mountain town has none');

// --- unknown biome, no place on the map --------------------------------------------
assert.strictEqual(around(world('other'), ALL), undefined, 'unknown biome: neutral ground');
assert.strictEqual(around(world('no_such_biome'), ALL), undefined, 'a biome this version does not know: neutral ground');
assert.strictEqual(around(world('forest'), ALL, 'nowhere'), undefined, 'a place outside every region: neutral ground');
assert.strictEqual(around(world('forest'), ALL, 'missing'), undefined);
assert.strictEqual(around(world('forest'), ALL, null), undefined);

// --- undiscovered regions never show ---------------------------------------------------
{
    const forge = world('forest');
    for (const [name, fog] of [['unknown', fogOf(['home'])], ['rumored', fogOf(['home'], ['east', 'west'])]]) {
        const seen = codes(around(forge, fog).rows);
        assert.deepStrictEqual([...seen].sort(), ['f', NEUTRAL_LAND_CODE], `${name} neighbours are plain ground`);
    }
    // Nothing tells which biome lies behind the fog. (Sea, mountain and city regions are larger or smaller
    // on the map, so only where the fog begins can shift, exactly as on the tile map.)
    const hidden = fogOf(['home'], ['east']);
    const reference = around(world('forest', 'desert', 'volcanic'), hidden);
    for (const [east, west] of [['snow', 'swamp'], ['ruins', 'coast'], ['dungeon', 'underground']]) {
        assert.deepStrictEqual(around(world('forest', east, west), hidden).rows, reference.rows, `hidden ${east}/${west} does not leak`);
    }
    for (const [east, west] of [['mountain', 'sea'], ['city', 'mountain']]) {
        assert.deepStrictEqual([...codes(around(world('forest', east, west), hidden).rows)].sort(), ['f', NEUTRAL_LAND_CODE], `hidden ${east}/${west} is never drawn`);
    }
    assert.deepStrictEqual(around(world('forest', 'desert', 'volcanic', { hazard: 'toxic' }), hidden).rows, reference.rows, 'hazards are not drawn');
    assert(codes(around(forge, fogOf(['home', 'east'])).rows).has('d'), 'discovering a neighbour shows it');
    assert.strictEqual(around(forge, fogOf(['east'])), undefined, 'a previewed town in an undiscovered region gives nothing away');
}

// A hidden neighbour stays hidden even when its biome is known from somewhere else.
for (let k = 0; k < 40; k++) {
    const twin = (east) => {
        const forge = world('plains', east, 'desert');
        forge.meta.worldSeed = `twin-${k}`;
        forge.geography.regions.push({ id: 'far', name: 'Far', type: 'other', biome: 'volcanic', x: 100, y: 100 });
        return around(forge, fogOf(['home', 'far'])).rows;
    };
    assert.deepStrictEqual(twin('volcanic'), twin('snow'), `world ${k}: the hidden neighbour's biome does not leak`);
}
// The outer sea exists because some region has a coast. While that is unknown, nothing at the map's edge changes.
{
    let edges = 0;
    for (let k = 0; k < 40; k++) {
        const edge = (far) => {
            const forge = world('plains', 'desert', 'volcanic');
            forge.meta.worldSeed = `edge-${k}`;
            forge.geography.regions[0].x = 60; forge.geography.regions[0].y = 60;
            forge.geography.regions.push({ id: 'far', name: 'Far', type: 'other', biome: far, x: 900, y: 900 });
            return forge;
        };
        const hidden = fogOf(['home']);
        assert.deepStrictEqual(around(edge('coast'), hidden).rows, around(edge('snow'), hidden).rows, `world ${k}: a hidden coast does not show at the edge`);
        if (codes(around(edge('coast'), fogOf(['home', 'far'])).rows).has('s')) { edges++; }
    }
    assert(edges > 0, 'the outer sea shows once a coast is known');

    // A river or lake drawn on the map lies in the discovered region, coast or not.
    const wet = world('plains');
    const seaRows = Array.from({ length: 128 }, (_, y) => Array.from({ length: 128 }, (_, x) => (Math.abs(x - 63) < 12 && Math.abs(y - 63) < 12 ? '1' : '0')).join(''));
    wet.geography.waterways = { seaRows, roads: [] };
    assert(codes(around(wet, fogOf(['home'])).rows).has('s'), 'known inland water is drawn');
}
assert(!JSON.stringify(buildTileOvermap(world('plains'))).includes('east'), 'the map sent to the webview names no region');

// --- the town always wins ------------------------------------------------------------------
{
    const cells = ['..........', '..pp......', '..pp...www', '.......www'];
    const copy = [...cells];
    const band = buildTownLand(cells, around(world('mountain'), ALL));
    assert.deepStrictEqual(cells, copy, 'town cells are not edited');
    assert.strictEqual(band.rows.length, cells.length + TOWN_LAND_PAD * 2);
    band.rows.forEach((row, y) => [...row].forEach((c, x) => {
        const inside = y >= TOWN_LAND_PAD && y < TOWN_LAND_PAD + cells.length && x >= TOWN_LAND_PAD && x < TOWN_LAND_PAD + 10;
        assert.strictEqual(c === ' ', inside, `land is drawn only outside the town (${x},${y})`);
    }));
    assert.strictEqual(band.rows[TOWN_LAND_PAD + 2][TOWN_LAND_PAD + 10], 's', 'water at the town rim carries on outside');

    const view = {
        version: 1, settlementId: 't', name: 't', layerId: 'z0', layers: [], legend: [], width: 8, height: 8, markers: [],
        tiles: [{ x: 1, y: 1, z: 0, code: 'market', label: 'Market' }, { x: 5, y: 4, z: 0, code: 'quarters', label: 'Homes' }],
    };
    const bare = buildSettlementTownPlan(view);
    const dressed = buildSettlementTownPlan(view, around(world('desert'), ALL));
    assert.strictEqual(bare.land, undefined, 'no world map: the ground stays as it was');
    assert.deepStrictEqual({ ...dressed, land: undefined, revision: '' }, { ...bare, land: undefined, revision: '' }, 'buildings, roads and markers are the same');
    assert.notStrictEqual(dressed.revision, bare.revision, 'newly discovered land redraws the view');
    const options = { theme: 'fantasy', surroundings: around(world('desert'), ALL) };
    assert.strictEqual(buildSettlementDioramaSnapshot({ view, options }).town, undefined, 'land alone does not switch the town on');
    assert.strictEqual(buildSettlementDioramaSnapshot({ view, options: { ...options, includeTown: true } }).town.land.home, 'd');
}
console.log('settlement land core: all passed');
