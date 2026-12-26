#!/usr/bin/env node
'use strict';

/**
 * Kit-drawn town view: style kit files, the unknown-shape fallback, and the fallback to the box view.
 * Runs the real webview modules and the packaged Three.js; only the GPU and the page are stand-ins.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const modules = path.join(root, 'webview', 'modules');
const { SETTLEMENT_BUILDING_LOTS, SETTLEMENT_BUILDING_TYPES } = require(path.join(root, 'out', 'settlementTownCore.js'));
const { TILE_CODE_SET } = require(path.join(root, 'out', 'tileOvermapCore.js'));
const { buildSettlementDioramaSnapshot } = require(path.join(root, 'out', 'settlementDioramaCore.js'));

const kitFiles = fs.readdirSync(modules).filter((f) => /^86g-town-kit-.*\.js$/.test(f)).sort();
const read = (f) => fs.readFileSync(path.join(modules, f), 'utf8');

/** A page with just enough DOM for the diorama module, and a renderer that records what it is asked to draw. */
function createPage({ webgl = true, saved = null } = {}) {
    const elements = new Map();
    const make = (id) => {
        const classes = new Set();
        const listeners = {};
        return {
            id, style: {}, attributes: {}, children: [], textContent: '', innerHTML: '', value: '', clientWidth: 600, clientHeight: 400,
            classList: {
                add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c),
                toggle: (c, on = !classes.has(c)) => { if (on) { classes.add(c); } else { classes.delete(c); } return on; },
            },
            setAttribute(k, v) { this.attributes[k] = v; }, getAttribute(k) { return this.attributes[k]; },
            replaceChildren(...list) { this.children = list; }, querySelectorAll: () => [],
            addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
            fire(type, event = {}) { for (const fn of listeners[type] || []) { fn(event); } },
            getBoundingClientRect: () => ({ left: 0, top: 0, right: 600, bottom: 400, width: 600, height: 400 }),
            getContext: (kind) => (kind === '2d'
                ? { createLinearGradient: () => ({ addColorStop() {} }), fillRect() {} }
                : (webgl ? {} : null)),
        };
    };
    const store = new Map(saved ? [['lorerelay.townView', JSON.stringify(saved)]] : []);
    const loaded = [];
    const onWindow = {};
    const timers = new Map();
    const sandbox = {
        console: { error() {}, warn() {}, log() {} },
        performance: { now: () => 0 }, requestAnimationFrame: () => 1, cancelAnimationFrame() {},
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) },
        document: {
            createElement: () => make(''), addEventListener() {}, head: { appendChild() {} },
            getElementById: (id) => { if (!elements.has(id)) { elements.set(id, make(id)); } return elements.get(id); },
        },
        T: (key) => key, currentLocale: 'ja', worldMapMode: 'diorama',
    };
    sandbox.window = sandbox;
    sandbox.innerHeight = 800;
    sandbox.WebGLRenderingContext = function WebGLRenderingContext() {};
    sandbox.addEventListener = (type, fn) => { if (type === 'DOMContentLoaded') { loaded.push(fn); } (onWindow[type] = onWindow[type] || []).push(fn); };
    sandbox.setInterval = (fn) => { timers.set(timers.size + 1, fn); return timers.size; };
    sandbox.clearInterval = (id) => timers.delete(id);
    const context = vm.createContext(sandbox);
    const run = (code, name) => vm.runInContext(code, context, { filename: name });
    run(fs.readFileSync(path.join(root, 'webview', 'vendor', 'three.min.js'), 'utf8'), 'three.min.js');
    run(`THREE.WebGLRenderer = class {
        constructor() { this.shadowMap = {}; this.drawn = []; }
        setPixelRatio() {} setSize() {} compile() {} dispose() {}
        render(scene) { this.drawn.push(scene); }
    };`);
    for (const file of ['86c-settlement-diorama.js', '86f-town-engine.js', ...kitFiles]) { run(read(file), file); }
    loaded.forEach((fn) => fn());
    const fireWindow = (type, event = {}) => { for (const fn of onWindow[type] || []) { fn(event); } };
    return { run, sandbox, store, timers, fireWindow, el: (id) => sandbox.document.getElementById(id) };
}

function snapshot(options = { includeTown: true }) {
    const tiles = [];
    const rows = ['##G###', '......', '.II.Q.', '.II...', 'rrrrrr', '~~=~~~'];
    const names = { '.': ['empty', ''], '#': ['wall', '城壁'], G: ['gate', '門'], '~': ['water', '海'], '=': ['floor', '桟橋'], r: ['floor', '通り'], I: ['floor', '宿屋'], Q: ['floor', '謎の館'] };
    rows.forEach((row, y) => [...row].forEach((c, x) => tiles.push({ x, y, z: 0, code: names[c][0], label: names[c][1] })));
    return buildSettlementDioramaSnapshot({
        view: { version: 1, settlementId: 't', name: 't', layerId: 'z0', layers: [], legend: [], width: 6, height: 6, tiles, markers: [] },
        options: { theme: 'fantasy', includeLabels: true, ...options },
    });
}

const flush = () => new Promise((resolve) => setImmediate(resolve));
async function show(page, snap) {
    page.sandbox.__snap = snap;
    page.run('_dioramaWorldMsg = { enableSettlementDiorama: true, settlementDiorama: __snap }; renderSettlementDiorama();');
    await flush();
}
const state = (page) => JSON.parse(page.run(`JSON.stringify({
    town: Boolean(_dioramaThree && _dioramaThree.town), box: Boolean(_dioramaThree && _dioramaThree.group),
    drawnIsTown: Boolean(_dioramaThree && _dioramaThree.town && _dioramaThree.renderer.drawn.at(-1) === _dioramaThree.town.scene),
    warnings: _dioramaThree && _dioramaThree.town ? [..._dioramaThree.town.warnings] : [],
})`));
const noteHidden = (page) => page.el('world-diorama-town-note').classList.contains('hidden');

(async () => {
    // --- kits ------------------------------------------------------------------
    const page = createPage();
    assert.deepStrictEqual(JSON.parse(page.run('JSON.stringify(TOWN_LOTS)')), JSON.parse(JSON.stringify(SETTLEMENT_BUILDING_LOTS)),
        'the webview and the planner use the same lot sizes');
    const kits = page.run('TOWN_KITS');
    assert.strictEqual(kits.length, kitFiles.length, 'one file registers one kit');
    for (const kit of kits) {
        for (const locale of ['en', 'ja', 'zh-CN', 'zh-TW']) { assert(kit.names[locale], `${kit.id} has a ${locale} name`); }
        // Every type, variant and scenery shape draws without being replaced.
        page.sandbox.__plan = everyBuilding();
        for (const time of ['day', 'night']) {
            const result = page.run(`(() => {
                const town = buildTownScene(__plan, getTownKit(${JSON.stringify(kit.id)}), { time: '${time}' });
                town.animate(1.5);
                let triangles = 0;
                let broken = 0;
                town.scene.traverse((o) => {
                    if (!o.isMesh) { return; }
                    const p = o.geometry.attributes.position;
                    triangles += p.count / 3;
                    for (let i = 0; i < p.array.length; i++) { if (!Number.isFinite(p.array[i])) { broken++; } }
                });
                const out = { warnings: [...town.warnings], hits: town.hitMeshes.length, triangles, broken };
                town.dispose();
                return out;
            })()`);
            assert.deepStrictEqual([...result.warnings], [], `${kit.id} ${time}: no shape failed`);
            assert.strictEqual(result.broken, 0, `${kit.id} ${time}: all coordinates are numbers`);
            assert(result.hits >= page.sandbox.__plan.buildings.length, `${kit.id} ${time}: every building can be pointed at`);
            assert(result.triangles > 5000 && result.triangles < 600000, `${kit.id} ${time}: ${result.triangles} vertices/3 is a sane weight`);
        }
    }

    // --- land from the world map ---------------------------------------------------
    for (const kit of kits) {
        for (const code of TILE_CODE_SET) {
            const plan = {
                width: 6, depth: 5, cells: Array(5).fill('......'), wells: [], markers: [], focus: { x0: 1, y0: 1, x1: 3, y1: 3 }, revision: code,
                buildings: [{ id: 'b0', type: 'house', x: 2, y: 2, w: 2, d: 2, front: 0, variant: 0, label: 'house' }],
            };
            const pad = 6;
            plan.land = { pad, home: code, rows: Array.from({ length: plan.depth + pad * 2 }, (_, y) => Array.from({ length: plan.width + pad * 2 }, (__, x) => (
                y >= pad && y < pad + plan.depth && x >= pad && x < pad + plan.width ? ' ' : code)).join('')) };
            page.sandbox.__plan = plan;
            const result = page.run(`(() => {
                const town = buildTownScene(__plan, getTownKit(${JSON.stringify(kit.id)}), { time: 'day' });
                let hiding = 0;
                town.scene.updateMatrixWorld(true);
                town.scene.traverse((o) => {
                    if (!o.isMesh || !o.geometry.attributes.color) { return; }
                    const p = o.geometry.attributes.position;
                    const v = new THREE.Vector3();
                    for (let i = 0; i < p.count; i++) {
                        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
                        const dx = v.x - __plan.width + 0.5;
                        const dz = v.z - __plan.depth + 0.5;
                        if (Math.max(dx, dz) > 0.9 && v.y > townSightLine(Math.hypot(Math.max(0, dx, -0.5 - v.x), Math.max(0, dz, -0.5 - v.z)), true) + 0.45) { hiding++; }
                    }
                });
                const out = { warnings: [...town.warnings], hits: town.hitMeshes.length, hiding };
                town.dispose();
                return out;
            })()`);
            assert.deepStrictEqual([...result.warnings], [], `${kit.id} land ${code}: no shape failed`);
            assert.strictEqual(result.hits, plan.buildings.length + plan.wells.length + plan.markers.length, `${kit.id} land ${code}: land is never selectable`);
            assert.strictEqual(result.hiding, 0, `${kit.id} land ${code}: nothing between camera and town is tall enough to hide it`);
        }
    }
    assert.strictEqual(page.run(`(() => { __plan.land = { pad: 1, home: '?', rows: [] }; return buildTownScene(__plan, getTownKit('fantasy'), {}).warnings.length; })()`), 0,
        'a code from a newer version is drawn as neutral ground');

    const pickKit = (choice, theme) => page.run(`resolveTownKit(${JSON.stringify(choice)}, ${JSON.stringify(theme)}).id`);
    assert.strictEqual(pickKit('auto', 'eastern'), 'japan', 'an eastern world gets the Japanese kit');
    assert.strictEqual(pickKit('auto', 'chinese'), 'china', 'a chinese world gets the Chinese kit');
    for (const [theme, id] of [['cyberpunk', 'cyberpunk'], ['postapoc', 'wasteland'], ['zombie', 'wasteland'], ['gothic', 'gothic'], ['horror', 'gothic'], ['scifi', 'colony'], ['industrial', 'steampunk']]) {
        assert.strictEqual(pickKit('auto', theme), id, `${theme} world gets its own kit`);
    }
    assert.strictEqual(pickKit('auto', 'fantasy'), 'fantasy');
    assert.strictEqual(pickKit('auto', 'no_such_theme'), 'fantasy', 'a theme without a kit uses the base kit');
    assert.strictEqual(pickKit('japan', 'fantasy'), 'japan', 'the player choice wins');
    assert.strictEqual(pickKit('removed_kit', 'eastern'), 'japan', 'a saved kit that no longer exists follows the world');

    // --- a kit without a shape, or with a broken one, draws its house ------------
    page.sandbox.__plan = everyBuilding();
    const partial = page.run(`(() => {
        const calls = {};
        const count = (name) => (t) => { calls[name] = (calls[name] || 0) + 1; t.box(1, 1, 1, '#ffffff', 0, 0.5, 0); };
        const town = buildTownScene(__plan, { id: 'half', names: {}, shapes: (t) => ({
            house: () => count('house')(t), inn: () => { throw new Error('broken inn'); },
        }) }, { time: 'day' });
        return { calls, warnings: [...town.warnings] };
    })()`);
    assert.strictEqual(partial.calls.house, SETTLEMENT_BUILDING_TYPES.length, 'missing and broken types all became the kit\'s house');
    assert.strictEqual(partial.warnings.length, 1, 'the broken shape is reported once');
    assert(/half\.inn: broken inn/.test(partial.warnings[0]));

    // --- the town is the default; boxes are a choice for places with their own files ----
    const townOnly = { town: true, box: false, drawnIsTown: true, warnings: [] };
    await show(page, snapshot());
    assert.deepStrictEqual(state(page), townOnly, 'the town unless the player chooses boxes');
    page.el('world-diorama-view-box').fire('click');
    await flush();
    assert.deepStrictEqual(state(page), { town: false, box: true, drawnIsTown: false, warnings: [] }, 'one click shows the boxes');
    const boxButtonHidden = () => page.el('world-diorama-view-box').classList.contains('hidden');
    assert.strictEqual(boxButtonHidden(), false);
    // A town from the world map ignores that choice and does not offer it.
    page.sandbox.__snap = snapshot();
    page.run('_dioramaWorldMsg = { enableSettlementDiorama: true, townView: { source: "map" }, settlementDisplayContext: { mode: "current", availability: "missing", displayLocationName: "Oak" }, settlementDiorama: __snap }; renderSettlementDiorama();');
    await flush();
    assert.deepStrictEqual(state(page), townOnly, 'a map town is never shown as boxes');
    assert.strictEqual(boxButtonHidden(), true);
    // No town: a sentence that says why.
    for (const [reason, key] of [['not_town', 'townNotTown'], ['undiscovered', 'townUndiscovered'], ['broken', 'townBroken']]) {
        page.run(`_dioramaWorldMsg = { enableSettlementDiorama: true, townView: { source: null, reason: "${reason}" }, settlementDisplayContext: { mode: "current", availability: "missing", displayLocationName: "Oak" }, settlementDiorama: null }; renderSettlementDiorama();`);
        await flush();
        assert(page.el('world-diorama-empty').textContent.includes(key), reason);
    }
    await show(page, snapshot());
    page.el('world-diorama-view-town').fire('click');
    await flush();
    assert.deepStrictEqual(state(page), townOnly, 'and back');
    assert.strictEqual(noteHidden(page), true);
    page.el('world-diorama-time').fire('click');
    assert.strictEqual(page.run('_townPrefs.time'), 'night');
    assert.deepStrictEqual(JSON.parse(page.store.get('lorerelay.townView')), { view: 'town', kit: 'auto', time: 'night' }, 'the choice is kept in this Webview');
    page.el('world-diorama-kit').fire('change', { target: { value: 'japan' } });
    await flush();
    assert(/^town:japan:/.test(page.run('_lastDioramaViewKey')), 'the kit menu redraws with that kit');
    page.el('world-diorama-view-box').fire('click');
    await flush();
    assert.deepStrictEqual(state(page), { town: false, box: true, drawnIsTown: false, warnings: [] }, 'back to boxes');

    // --- hiding the pane and showing it again restarts the motion ------------------
    const folded = createPage({ saved: { view: 'town' } });
    await show(folded, snapshot());
    assert.strictEqual(folded.run('Boolean(_dioramaThree.town.hasMotion) && _townAnimHandle !== null'), true, 'the sea moves');
    folded.run('noteDioramaStageWidth(600)');
    const pictures = () => folded.run('_dioramaThree.renderer.drawn.length');
    folded.el('world-diorama-canvas').checkVisibility = () => false;
    const before = pictures();
    folded.run('townAnimTick(5000)');
    assert.strictEqual(pictures(), before, 'a folded section is not drawn');
    folded.el('world-diorama-canvas').checkVisibility = () => true;
    folded.run('townAnimTick(9000)');
    assert(pictures() > before, 'and is drawn again once it opens');
    folded.el('world-diorama-canvas').clientWidth = 0;
    folded.run('townAnimTick(1000); noteDioramaStageWidth(0)');
    assert.strictEqual(folded.run('_townAnimHandle'), null, 'no size: no loop');
    folded.el('world-diorama-canvas').clientWidth = 600;
    folded.run('noteDioramaStageWidth(600)');
    await flush();
    assert.strictEqual(folded.run('_townAnimHandle !== null'), true, 'open again: it moves again');

    // --- the GPU context comes back: shadows and picture are redrawn --------------------
    folded.sandbox.setTimeout = (fn) => fn();
    const drawn = folded.run('_dioramaThree.renderer.shadowMap.needsUpdate = false; _dioramaThree.renderer.drawn.length');
    folded.el('world-diorama-canvas').fire('webglcontextrestored');
    assert.strictEqual(folded.run('_dioramaThree.renderer.shadowMap.needsUpdate'), true);
    assert(folded.run('_dioramaThree.renderer.drawn.length') > drawn, 'the scene is drawn again');

    // --- the town fails: boxes and a note, and choosing it again retries --------------
    const failing = createPage({ saved: { view: 'town' } });
    failing.run('globalThis.__real = buildTownScene; buildTownScene = () => { throw new Error("no GPU memory"); };');
    await show(failing, snapshot());
    assert.deepStrictEqual(state(failing), { town: false, box: true, drawnIsTown: false, warnings: [] }, 'a failed town falls back to boxes');
    assert.strictEqual(noteHidden(failing), false, 'and says so');
    assert.strictEqual(failing.el('world-diorama-town-note').textContent, 'webview.world.dioramaTownFailed');
    failing.run('buildTownScene = __real;');
    failing.el('world-diorama-view-town').fire('click');
    await flush();
    assert.strictEqual(state(failing).town, true, 'choosing the town again retries');
    assert.strictEqual(noteHidden(failing), true);

    // --- places without a town plan (cellars, vehicle decks, older hosts) stay boxes ----
    const noPlan = createPage({ saved: { view: 'town' } });
    await show(noPlan, snapshot({}));
    assert.deepStrictEqual(state(noPlan), { town: false, box: true, drawnIsTown: false, warnings: [] }, 'no plan: boxes');
    assert.strictEqual(noPlan.el('world-diorama-town-note').textContent, 'webview.world.dioramaTownNotHere');
    await show(noPlan, snapshot());
    assert.strictEqual(state(noPlan).town, true, 'the town returns where there is a plan');

    // --- no WebGL: neither 3D view can draw; the existing message and marker list stay ----
    const noGl = createPage({ webgl: false, saved: { view: 'town' } });
    noGl.sandbox.__LR_THREE_SCRIPT_URI__ = '';
    await show(noGl, snapshot());
    assert.strictEqual(noGl.run('_dioramaThree'), null, 'no renderer is created');
    assert.strictEqual(noGl.el('world-diorama-stage').classList.contains('hidden'), true);
    assert.strictEqual(noGl.el('world-diorama-unavailable').classList.contains('hidden'), false, 'the existing message shows');

    // --- a damaged preference is ignored ---------------------------------------------
    const odd = createPage({ saved: { view: 'castle', kit: 7, time: 'noon' } });
    assert.deepStrictEqual(JSON.parse(odd.run('JSON.stringify(_townPrefs)')), { view: 'town', kit: 'auto', time: 'day' });

    // --- markets: one to three stalls, each kit draws exactly what fits its lot ----
    for (const kit of kits) {
        for (const front of [0, 1]) {
            for (const n of [1, 2, 3]) {
                const [w, d] = front ? [n, 1] : [1, n];
                const { parts, reach, warnings } = JSON.parse(page.run(`(() => {
                    const kit = getTownKit(${JSON.stringify(kit.id)});
                    let on = false, parts = 0, reach = 0;
                    const counted = { ...kit, shapes: (t) => {
                        const tools = { ...t };
                        for (const tool of ['box', 'cyl', 'ball']) { tools[tool] = (...a) => { parts += on ? 1 : 0; return t[tool](...a); }; }
                        tools.place = (x, y, z, ...rest) => { if (on) { reach = Math.max(reach, Math.abs(z)); } return t.place(x, y, z, ...rest); };
                        const shapes = kit.shapes(tools);
                        return { ...shapes, market: (site) => { on = true; try { shapes.market(site); } finally { on = false; } } };
                    } };
                    const lot = { id: 'b0', type: 'market', x: 3, y: 3, w: ${w}, d: ${d}, front: ${front}, variant: 1, label: 'M' };
                    const town = buildTownScene({ ...__plan, width: 9, depth: 9, cells: Array.from({ length: 9 }, () => '.'.repeat(9)), buildings: [lot], wells: [], markers: [], land: undefined }, counted, { time: 'day' });
                    return JSON.stringify({ parts, reach, warnings: [...town.warnings] });
                })()`));
                assert.deepStrictEqual(warnings, [], `${kit.id}: ${n} stalls drawn`);
                assert(parts >= n * 8, `${kit.id}: ${n} stalls are ${parts} parts`);
                assert(reach <= Math.max(1, (n - 1) / 2), `${kit.id}: ${n} stalls stay on their lot`);
            }
        }
    }

    // --- moving over the town ----------------------------------------------------
    const mover = createPage({ saved: { view: 'town', kit: 'auto', time: 'day' } });
    await show(mover, snapshot());
    const at = () => JSON.parse(mover.run('JSON.stringify(_dioramaTarget)'));
    const home = at();
    mover.run('_dioramaOrbit.yaw = 0');
    mover.el('world-diorama-pan-right').fire('click', { detail: 0 });
    assert(at().x > home.x && Math.abs(at().y - home.y) < 1e-6, 'right moves right as seen on screen');
    mover.el('world-diorama-canvas').fire('keydown', { key: 'ArrowUp', preventDefault() {} });
    assert(at().y < home.y, 'up moves away from the camera');
    mover.run("for (let i = 0; i < 500; i++) { panDioramaStep('left'); }");
    assert(at().x > home.x - 200 && Number.isFinite(at().x), 'the town cannot be lost');
    mover.el('world-diorama-zoom-reset').fire('click');
    assert.deepStrictEqual(at(), home, 'reset returns to the middle');

    // A slow Shift+drag is still a drag: the click that ends it selects nothing.
    const canvas = mover.el('world-diorama-canvas');
    const mouse = (x, extra = {}) => ({ clientX: x, clientY: 10, button: 0, buttons: 1, shiftKey: true, preventDefault() {}, ...extra });
    canvas.fire('mousedown', mouse(10));
    for (let x = 12; x <= 60; x += 2) { mover.fireWindow('mousemove', mouse(x)); }
    assert.notDeepStrictEqual(at(), home, 'the town moved');
    mover.fireWindow('mouseup', mouse(60, { buttons: 0 }));
    mover.run('_dioramaSelected = "kept"');
    canvas.fire('click', mouse(60, { buttons: 0 }));
    assert.strictEqual(mover.run('_dioramaSelected'), 'kept', 'no selection after a drag');
    // Released outside the view: the next move without a button does not drag.
    canvas.fire('mousedown', mouse(10));
    const before2 = at();
    mover.fireWindow('mousemove', mouse(200, { buttons: 0 }));
    assert.deepStrictEqual(at(), before2, 'the drag ended outside');

    // A held arrow button: only the main button, captured, and it ends by itself.
    const arrow = mover.el('world-diorama-pan-left');
    let captured = 0;
    arrow.setPointerCapture = () => { captured++; };
    arrow.fire('pointerdown', { button: 2, pointerId: 1 });
    assert.strictEqual(mover.timers.size, 0, 'the right button does not move the town');
    arrow.fire('pointerdown', { button: 0, pointerId: 1 });
    assert.deepStrictEqual([mover.timers.size, captured], [1, 1]);
    arrow.fire('lostpointercapture');
    assert.strictEqual(mover.timers.size, 0, 'letting go stops it');
    arrow.fire('pointerdown', { button: 0, pointerId: 1 });
    canvas.clientWidth = 0;
    [...mover.timers.values()].forEach((fn) => fn());
    assert.strictEqual(mover.timers.size, 0, 'leaving the view stops it');

    // The box view's water also rests while another tab is open.
    const boxes = createPage({ saved: { view: 'box' } });
    await show(boxes, snapshot());
    assert.strictEqual(boxes.run('_dioramaThree.waterMeshes.length > 0 && _dioramaWaterAnimHandle !== null'), true, 'the water moves');
    boxes.el('world-diorama-canvas').clientWidth = 0;
    boxes.run('dioramaWaterAnimTick(1000)');
    assert.strictEqual(boxes.run('_dioramaWaterAnimHandle'), null, 'no size: no loop');
    boxes.el('world-diorama-canvas').clientWidth = 600;
    boxes.run('renderSettlementDiorama()');
    await flush();
    assert.strictEqual(boxes.run('_dioramaWaterAnimHandle !== null'), true, 'open again: it moves again');

    console.log(`webview town view: all passed (${kits.map((k) => k.id).join(', ')})`);
})().catch((error) => {
    console.error(error.stack || String(error));
    process.exit(1);
});

/** One of each building type and every kind of ground, whatever the settlement data happens to hold. */
function everyBuilding() {
    const width = 24;
    const rows = Array.from({ length: 24 }, (_, y) => {
        if (y === 0) { return 'xxxxxGxxxxxxxxxxxxxxxxxx'; }
        if (y === 18) { return 'p'.repeat(width); }
        if (y > 18) { return 'wwwdwwwwwbwwwwwwwwwwwwww'; }
        return y === 9 ? 'r'.repeat(width) : '.'.repeat(width);
    });
    const buildings = SETTLEMENT_BUILDING_TYPES.map((type, i) => {
        const [w, d] = SETTLEMENT_BUILDING_LOTS[type];
        return { id: `b${i}`, type, x: 1 + (i % 4) * 5, y: 2 + Math.floor(i / 4) * 5, w, d, front: i % 2 ? 2 : 0, variant: i % 4, label: type, ...(type === 'tower' ? { beacon: true } : {}) };
    });
    return {
        width, depth: 24, cells: rows, buildings, wells: [{ x: 22, y: 5, label: 'well' }],
        markers: [{ id: 'm1', x: 21, y: 9, kind: 'resident', label: 'r' }, { id: 'm2', x: 22, y: 9, kind: 'player', label: 'p' }, { id: 'm3', x: 20, y: 9, kind: 'incident', label: 'i' }],
        focus: { x0: 0, y0: 0, x1: 23, y1: 23 }, revision: 'test',
    };
}
