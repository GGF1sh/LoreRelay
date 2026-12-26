#!/usr/bin/env node
/** Towns worked out from the world map: same place -> same town, every named place stands, nothing undiscovered. */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'out');
const { buildDerivedTownView, townFeatures, townPromptLine, townWaterSide } = require(path.join(out, 'derivedTownCore'));
const { buildSettlementTownPlan } = require(path.join(out, 'settlementTownCore'));
const { generateWorldForge } = require(path.join(out, 'worldForgeGeneratorCore'));
const { parseWorldForge } = require(path.join(out, 'worldForgeCore'));
const { localizeSampleForge, applyScenarioLocaleOverlay } = require(path.join(out, 'scenarioPackCore'));

const LOCALES = ['ja', 'en', 'zh-CN', 'zh-TW'];
const bundle = Object.fromEntries(LOCALES.map((l) => [l, JSON.parse(fs.readFileSync(path.join(root, 'locales', `${l}.json`), 'utf8'))]));
const labels = Object.fromEntries(LOCALES.map((l) => [l, Object.fromEntries(Object.entries(bundle[l])
    .filter(([k]) => k.startsWith('extension.town.')).map(([k, v]) => [k.slice('extension.town.'.length), v]))]));
const BUILDING = { inn: 'inn', market: 'market', shop: 'shop', shrine: 'shrine', forge: 'workshop', clinic: 'clinic', barracks: 'barracks', shipyard: 'workshop', warehouse: 'warehouse', lighthouse: 'tower' };

// Every town stands as listed, in every language, on dry ground and without overlaps.
const services = [undefined, ['river_landing'], ['inn', 'market', 'temple', 'blacksmith', 'clinic', 'barracks', 'shipwright', 'warehouse', 'library'], ['Night Market', '宿', '鍛冶屋']];
let towns = 0;
for (const population of [undefined, 1, 60, 300, 800, 6000, 42000]) {
    for (const name of ['Mist Village', 'South Port', '銀月の砦', '港町']) {
        for (const listed of services) {
            for (let n = 0; n < 4; n++) {
                const place = { id: `p_${n}`, name, type: 'settlement', population, services: listed };
                const land = { biome: n % 2 ? 'plains' : 'coast', type: 'other' };
                const locale = LOCALES[towns % 4];
                const make = () => buildDerivedTownView({ place, land, worldSeed: 'seed', labels: labels[locale], waterSide: n });
                const view = make();
                assert.deepEqual(make(), view, 'same place, same town');
                const plan = buildSettlementTownPlan(view);
                const town = townFeatures(place, land, 'seed');
                const where = `${name} ${population} ${listed} ${locale} side ${n}`;
                const types = new Map();
                const taken = new Set();
                for (const b of plan.buildings) {
                    types.set(b.type, (types.get(b.type) || 0) + 1);
                    for (let y = b.y; y < b.y + b.d; y++) {
                        for (let x = b.x; x < b.x + b.w; x++) {
                            assert(!taken.has(`${x},${y}`), `${where}: buildings overlap`);
                            taken.add(`${x},${y}`);
                            assert(!'wdbxG'.includes(plan.cells[y][x]), `${where}: ${b.type} stands on ${plan.cells[y][x]}`);
                        }
                    }
                }
                for (const kind of town.facilities) {
                    if (BUILDING[kind]) { assert(types.get(BUILDING[kind]), `${where}: no ${kind}`); }
                }
                const workshops = town.facilities.filter((k) => BUILDING[k] === 'workshop').length;
                assert((types.get('workshop') || 0) >= workshops, `${where}: a workshop is missing`);
                assert.equal(types.get('house'), town.homes, `${where}: houses`);
                assert(plan.wells.length === 1, `${where}: well`);
                assert.equal(plan.cells.some((row) => row.includes('d')), town.facilities.includes('pier'), `${where}: pier`);
                assert.equal(plan.cells.some((row) => row.includes('G')), town.walled, `${where}: gate`);
                towns++;
            }
        }
    }
}
console.log(`OK: ${towns} towns stand as listed`);

// Different places differ; nothing but the place's own words decides.
const base = { id: 'a', name: 'Oak', type: 'settlement', population: 400 };
const tiles = (place) => JSON.stringify(buildDerivedTownView({ place, land: undefined, worldSeed: 's', labels: labels.en }).tiles);
assert.notEqual(tiles(base), tiles({ ...base, id: 'b' }));
assert.equal(tiles(base), tiles({ ...base, description: 'Secretly a port ruled by a dragon.' }), 'the description is never read');
assert.equal(buildDerivedTownView({ place: { ...base, type: 'dungeon' }, land: undefined, worldSeed: 's', labels: labels.en }), undefined);
assert.deepEqual(townFeatures({ ...base, name: 'Airport Support' }, undefined, 's').water, undefined);
assert.match(townPromptLine(townFeatures(base, undefined, 's')), /: inn, market, shrine, well\./);
const rows = (x, y) => Array.from({ length: 15 }, (_, j) => Array.from({ length: 15 }, (_, i) => (i === x && j === y ? 's' : 'f')).join(''));
assert.deepEqual([[10, 7], [7, 10], [3, 7], [7, 3]].map(([x, y]) => townWaterSide({ home: 'f', rows: rows(x, y), seed: 1 })), [0, 1, 2, 3]);
assert.equal(townWaterSide(undefined), 1);

// Every generated world has a town.
let settled = 0;
const themes = ['fantasy', 'cyberpunk', 'post-apocalyptic', 'default'];
for (let i = 0; i < 1200; i++) {
    const { forge, valid } = generateWorldForge({ worldSeed: `t${i}`, theme: themes[i % 4], regionCount: 3 + (i % 6), factionCount: 3, npcCount: 3 });
    assert(valid);
    const found = forge.geography.locations.filter((l) => l.type === 'settlement');
    assert(found.length, `world t${i} has no town`);
    assert(found.every((l) => l.population >= 50 && l.population <= 800));
    assert.equal(new Set(forge.geography.locations.map((l) => l.id)).size, forge.geography.locations.length);
    settled++;
}
console.log(`OK: ${settled} worlds have a town`);

// Hand-written words for a town are understood; other words stay "other".
const forgeOf = (type) => parseWorldForge({ format: 'lorerelay-world-forge/1.0', meta: { worldName: 'W' }, geography: { regions: [], locations: [{ id: 'x', name: 'X', type }] }, factions: [] });
for (const [word, type] of [['village', 'settlement'], ['Town', 'settlement'], ['city', 'settlement'], ['port', 'settlement'], ['bridge', 'other'], ['ruins', 'ruins']]) {
    assert.equal(forgeOf(word).geography.locations[0].type, type, word);
}

// The three samples start in a town, and the cyberpunk one is named in the player's language.
const sample = (id, file) => JSON.parse(fs.readFileSync(path.join(root, 'sample-scenarios', id, file), 'utf8'));
for (const id of ['trade-routes', 'scrapbound-settlement', 'neon-rain']) {
    assert.equal(sample(id, 'game_rules.json').enableWorldForge, true);
    for (const locale of LOCALES) {
        const start = applyScenarioLocaleOverlay(sample(id, 'scenario.json'), locale).opening.world.currentLocationId;
        const place = parseWorldForge(sample(id, 'world_forge.json')).geography.locations.find((l) => l.id === start);
        assert.equal(place?.type, 'settlement', `${id} ${locale}`);
    }
}
const neon = sample('neon-rain', 'world_forge.json');
const names = sample('neon-rain', 'world_forge.names.json');
const ids = [...neon.geography.regions, ...neon.geography.locations, ...neon.factions].map((row) => row.id).sort();
for (const locale of ['en', 'zh-CN', 'zh-TW']) {
    assert.deepEqual(Object.keys(names[locale]).filter((k) => k !== 'worldName').sort(), ids, locale);
    const forge = parseWorldForge(localizeSampleForge(neon, names, locale));
    assert.equal(forge.geography.locations[0].name, names[locale].neon_bay_lower.name);
    assert.equal(forge.meta.worldName, names[locale].worldName);
    assert.equal(forge.geography.locations[0].population, 4800);
}
assert.equal(localizeSampleForge(neon, names, 'ja'), neon);
console.log('OK: samples');
