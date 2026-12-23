#!/usr/bin/env node
'use strict';

/**
 * Painted 2D and 3D world map: unknown land is not in the data, every style kit draws both maps,
 * and the pointer text tells only what the player knows. Real webview modules and packaged Three.js.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = (f) => require(path.join(root, 'out', f));
const { buildTileOvermap, TILE_CODE_SET } = out('tileOvermapCore.js');
const { buildWorldTerrainView, UNKNOWN_TERRAIN_CODE } = out('worldTerrainViewCore.js');
const layout = out('cartographyLayoutCore.js');
const fogCore = out('fogOfWarCore.js');
const { resolveRegionTileCoords } = out('mapOverlayCore.js');

const world = (hidden = {}) => ({
    meta: { worldName: 'Test', theme: 'fantasy' },
    geography: {
        regions: [
            { id: 'coast', name: 'Coast', type: 'coast', biome: 'coast', dangerLevel: 2, x: 250, y: 300, connectedTo: ['wood'] },
            { id: 'wood', name: 'Wood', type: 'forest', biome: 'forest', dangerLevel: 3, x: 520, y: 320, connectedTo: ['coast', 'secret'] },
            { id: 'secret', name: 'Secret Realm', type: 'volcanic', biome: 'volcanic', dangerLevel: 9, x: 700, y: 760, hazards: ['lava'], connectedTo: ['wood'], ...hidden },
        ],
        locations: [
            { id: 'port', name: 'Blue Port', regionId: 'coast', type: 'settlement', connectedTo: ['glade'] },
            { id: 'glade', name: 'Glade', regionId: 'wood', type: 'wilderness', connectedTo: ['port', 'lair'] },
            { id: 'lair', name: 'Hidden Lair', regionId: 'secret', type: 'dungeon', connectedTo: ['glade'] },
        ],
    },
    factions: [], history: [],
});
const fogOf = (discovered, rumored = []) => ({ discoveredRegionIds: discovered, rumoredRegionIds: rumored, visitedLocationIds: [] });
const terrain = (forge, fog) => buildWorldTerrainView(forge, buildTileOvermap(forge), fog);

// --- what leaves the host -------------------------------------------------------
const all = terrain(world(), fogOf(['coast', 'wood', 'secret']));
assert.ok(all.codes.join('').includes('v'), 'discovered volcanic land is drawn');
const part = terrain(world(), fogOf(['coast'], ['wood']));
const text = part.codes.join('');
assert.ok(text.includes(UNKNOWN_TERRAIN_CODE) && !text.includes('v'), 'unknown land is blank');
assert.deepStrictEqual(part.regions.map((r) => [r.id, r.rumored]).sort(), [['coast', false], ['wood', true]]);
assert.ok(!JSON.stringify(part).includes('secret'), 'unknown region id is not sent');
assert.strictEqual(part.hazards.length, 0);
assert.ok(part.roads.every(([x, y]) => part.codes[y][x] !== UNKNOWN_TERRAIN_CODE), 'no road on unknown land');
for (const c of new Set(text)) { assert.ok(c === UNKNOWN_TERRAIN_CODE || TILE_CODE_SET.has(c), c); }
const none = terrain(world(), fogOf([]));
assert.ok(none.codes.every((row) => [...row].every((c) => c === UNKNOWN_TERRAIN_CODE)));
// The hidden region may be anything: the player's map is the same.
const other = terrain(world({ biome: 'snow', type: 'snow', dangerLevel: 1, hazards: [], name: 'Else' }), fogOf(['coast'], ['wood']));
assert.deepStrictEqual({ ...other, seed: 0 }, { ...part, seed: 0 });

// A coast nobody has heard of does not show as sea at the edge of known land.
let outerSea = 0;
for (let k = 0; k < 24; k++) {
    const edge = (biome) => {
        const forge = world({ biome, type: biome, hazards: [], x: 900, y: 900 });
        forge.meta.worldSeed = `edge-${k}`;
        Object.assign(forge.geography.regions[0], { type: 'plains', biome: 'plains', x: 60, y: 60 });
        return forge;
    };
    const hidden = fogOf(['coast'], ['wood']);
    assert.deepStrictEqual(terrain(edge('coast'), hidden), terrain(edge('snow'), hidden), `world ${k}: the hidden coast stays hidden`);
    if (terrain(edge('coast'), fogOf(['coast', 'secret'])).codes.join('').includes('s')) { outerSea++; }
}
assert.ok(outerSea > 0, 'the outer sea shows once a coast is known');
// Water drawn on the map is known where its region is.
{
    const wet = world({ biome: 'snow', type: 'snow' });
    Object.assign(wet.geography.regions[0], { type: 'plains', biome: 'plains' });
    wet.geography.waterways = { roads: [], seaRows: Array.from({ length: 128 }, () => '1'.repeat(128)) };
    const seen = terrain(wet, fogOf(['coast'])).codes.join('');
    assert.deepStrictEqual([...new Set(seen)].sort(), [UNKNOWN_TERRAIN_CODE, 's']);
}

// A region without coordinates: overlay markers follow the layout instead of piling up in the corner.
const loose = world({ x: undefined, y: undefined });
const spot = layout.buildCartographyLayoutSpec(loose).regions.find((r) => r.id === 'secret');
assert.deepStrictEqual(resolveRegionTileCoords(loose, 'secret', 64), { x: Math.floor(spot.x / 1000 * 64), y: Math.floor(spot.y / 1000 * 64) });

// --- page -----------------------------------------------------------------------
const modules = path.join(root, 'webview', 'modules');
const kits = fs.readdirSync(modules).filter((f) => /^86g-town-kit-.*\.js$/.test(f));
const drawnText = [];
const context2d = () => new Proxy({ measureText: (s) => ({ width: s.length * 6 }), fillText: (s) => drawnText.push(s), createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), createLinearGradient: () => ({ addColorStop() {} }) },
    { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
const make = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute() {}, addEventListener() {}, appendChild() {}, getContext: context2d });
const sandbox = {
    localStorage: { getItem: () => null, setItem() {} },
    document: { createElement: make, getElementById: () => null, addEventListener() {} },
    addEventListener() {}, T: (k) => k, currentLocale: 'ja', worldMapMode: 'tile',
};
sandbox.window = { addEventListener() {}, devicePixelRatio: 1 };
sandbox.THREE = require(path.join(root, 'webview', 'vendor', 'three.min.js'));
const source = ['86-tile-overmap.js', '86c-settlement-diorama.js', '86f-town-engine.js', ...kits, '86h-world-terrain.js', '86i-world-relief.js']
    .map((f) => fs.readFileSync(path.join(modules, f), 'utf8')).join('\n');
// One function scope instead of a vm context: the maps are drawn pixel by pixel, and global lookups in a context are slow.
const run = new Function(...Object.keys(sandbox), `let __msg;\n${source}\nreturn (code) => eval(code);`)(...Object.values(sandbox));

const message = (forge, fog) => ({
    worldName: 'Test', worldStyleTheme: 'fantasy', regionCount: 3, currentLocationId: 'port', fog, tileOvermap: buildTileOvermap(forge), worldTerrain: terrain(forge, fog),
    cartographyPins: fogCore.maskCartographyPinsForFog(layout.buildCartographyPinPositions(forge), forge, fog),
    cartographyRegionLabels: fogCore.maskCartographyRegionLabelsForFog(layout.buildCartographyRegionLabels(forge), fog),
    locationPinCatalog: fogCore.buildLocationPinCatalog(forge, 'port', undefined, fog),
    regionMapFeedback: [{ regionId: 'coast', dangerLevel: 2 }],
});
const msg = message(world(), fogOf(['coast'], ['wood']));
run('(m) => { __msg = m; }')(msg);
const json = (code) => JSON.parse(run(`JSON.stringify(${code})`));

// Every terrain the host can send has a height and a name in all four languages.
for (const code of TILE_CODE_SET) { assert.ok(json(`WORLD_HEIGHT[${JSON.stringify(code)}] || null`), `height of ${code}`); }
for (const locale of ['en', 'ja', 'zh-CN', 'zh-TW']) {
    const words = JSON.parse(fs.readFileSync(path.join(root, 'locales', `${locale}.json`), 'utf8'));
    for (const code of TILE_CODE_SET) { assert.ok(words[`webview.world.terrain.${code}`], `${locale} ${code}`); }
}

// Both maps draw with every kit, and no shape needs replacing.
for (const { id, roof } of json('TOWN_KITS.map((k) => ({ id: k.id, roof: WORLD_KIT_ROOF[k.id] || null }))')) {
    assert.ok(roof, `roof colour of ${id}`);
    const scene = json(`(() => { const m = buildReliefScene(__msg, getTownKit('${id}')); let n = 0; let bad = 0;
        m.scene.traverse((o) => { if (o.geometry) { const p = o.geometry.attributes.position; n += p.count; for (const v of p.array) { if (!Number.isFinite(v)) { bad++; } } } });
        m.setTime('night'); m.animate(1); const f = m.frame(1.5); m.dispose(); return { n, bad, warnings: m.warnings, f }; })()`);
    assert.deepStrictEqual([scene.bad, scene.warnings], [0, []], id);
    assert.ok(scene.n > 50000 && Object.values(scene.f).every(Number.isFinite), id);
    run(`_townPrefs.kit = '${id}'; paintWorldBase(worldTerrainOf(__msg), __msg, 8, 1)`);
}
assert.ok(drawnText.includes('Blue Port') && drawnText.includes('Coast'));
assert.ok(!drawnText.some((s) => /Secret|Lair|Glade/.test(s)), 'unknown and rumoured names are not written');

// Pointer text.
const pins = msg.cartographyPins;
const at = (id) => { const p = layout.buildCartographyPinPositions(world()).find((o) => o.locationId === id); return `${p.leftPct / 100 * 64}, ${p.topPct / 100 * 64}`; };
assert.ok(pins.length);
const port = json(`describeWorldPoint(__msg, ${at('port')})`);
assert.strictEqual(port.title, 'Blue Port');
assert.strictEqual(port.placeId, 'port');
assert.ok(port.lines.includes('webview.world.terrainHere') && port.lines.includes('webview.world.terrainDanger 2'));
assert.deepStrictEqual(json(`describeWorldPoint(__msg, ${at('lair')})`), { title: 'webview.world.terrainUnknown', lines: [] });
const glade = json(`describeWorldPoint(__msg, ${at('glade')})`);
assert.strictEqual(glade.title, 'webview.world.terrainRumoredPlace');
assert.strictEqual(glade.placeId, undefined);

// --- the 3D map's controls end by themselves -------------------------------------
{
    const listeners = { window: {} };
    const element = (id) => {
        const on = listeners[id] = {};
        return { clientWidth: 600, clientHeight: 400, style: {}, addEventListener: (type, fn) => { (on[type] = on[type] || []).push(fn); }, setPointerCapture() { on.captured = true; },
            getBoundingClientRect: () => ({ left: 0, top: 0, bottom: 400, width: 600, height: 400 }) };
    };
    const elements = new Map();
    const timers = new Map();
    const page = { ...sandbox, document: { createElement: make, addEventListener() {}, getElementById: (id) => { if (!elements.has(id)) { elements.set(id, element(id)); } return elements.get(id); } },
        window: { innerHeight: 800, addEventListener: (type, fn) => { (listeners.window[type] = listeners.window[type] || []).push(fn); } },
        setInterval: (fn) => { timers.set(1, fn); return 1; }, clearInterval: (id) => timers.delete(id), requestAnimationFrame: () => 7, cancelAnimationFrame() {} };
    const relief = new Function(...Object.keys(page), `${source}\nreturn (code) => eval(code);`)(...Object.values(page));
    const code = fs.readFileSync(path.join(modules, '86i-world-relief.js'), 'utf8');
    const setup = code.slice(code.lastIndexOf("window.addEventListener('DOMContentLoaded', () => {")).replace("window.addEventListener('DOMContentLoaded', () => {", '(() => {').replace(/\}\);\s*$/, '})();');
    relief(setup);
    const id = (name) => relief(`reliefEl('${name}')`) && [...elements].find(([, el]) => el === relief(`reliefEl('${name}')`))[0];
    const fire = (where, type, event = {}) => (listeners[where][type] || []).forEach((fn) => fn({ preventDefault() {}, button: 0, buttons: 1, pointerId: 1, clientX: 0, clientY: 0, ...event }));
    const arrow = id('pan-left');
    fire(arrow, 'pointerdown', { button: 2 });
    assert.strictEqual(timers.size, 0, 'the right button does not move the map');
    fire(arrow, 'pointerdown');
    assert.ok(timers.size === 1 && listeners[arrow].captured);
    fire(arrow, 'lostpointercapture');
    assert.strictEqual(timers.size, 0);
    fire(arrow, 'pointerdown');
    relief("reliefEl('canvas')").clientWidth = 0;
    timers.get(1)();
    assert.strictEqual(timers.size, 0, 'leaving the view stops it');
    relief('_reliefView = { yaw: 0, pitch: 40, distance: 30, x: 5, y: 0, z: 5 }');
    fire(id('canvas'), 'mousedown');
    fire('window', 'mousemove', { buttons: 0, clientX: 90 });
    assert.strictEqual(relief('_reliefDrag'), null, 'a release outside the view ends the drag');
    relief("_worldMapStyle = 'relief'; _relief = { model: { hasMotion: true } }; reliefTick(1000)");
    assert.strictEqual(relief('_reliefFrame'), null, 'no size: no loop');
}

console.log('test_world_terrain_view: all assertions passed');
