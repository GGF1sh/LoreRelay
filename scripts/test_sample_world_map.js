#!/usr/bin/env node
/**
 * A bundled sample that ships a world must open with the world map on, and the
 * world creation form must not keep raw i18n keys when its words arrive late.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { BUNDLED_SAMPLE_IDS, OPTIONAL_PACK_FILES, resolveBundledSampleDir } = require('../out/scenarioPackCore');
const { normalizeGameRules } = require('../out/gameRulesCore');

const root = path.join(__dirname, '..');

// 1. Loading a pack copies OPTIONAL_PACK_FILES; the map panel stays empty unless enableWorldForge is on.
assert(OPTIONAL_PACK_FILES.includes('game_rules.json'));
for (const id of BUNDLED_SAMPLE_IDS) {
    const dir = resolveBundledSampleDir(id);
    if (!fs.existsSync(path.join(dir, 'world_forge.json'))) { continue; }
    const rulesPath = path.join(dir, 'game_rules.json');
    assert(fs.existsSync(rulesPath), `${id}: has a world but no game_rules.json`);
    const rules = normalizeGameRules(JSON.parse(fs.readFileSync(rulesPath, 'utf-8')));
    assert.strictEqual(rules.enableWorldForge, true, `${id}: world map is off`);
    // Without a starting place every region is unknown land and the whole map is black.
    const forge = JSON.parse(fs.readFileSync(path.join(dir, 'world_forge.json'), 'utf-8'));
    const start = JSON.parse(fs.readFileSync(path.join(dir, 'scenario.json'), 'utf-8')).opening.world?.currentLocationId;
    assert(id === 'debug-sandbox' || forge.geography.locations.some((place) => place.id === start), `${id}: no starting place on its map`);
}
assert(fs.existsSync(path.join(resolveBundledSampleDir('lost-catacombs'), 'world_map.layout.png')));

// 2. The form is built on DOMContentLoaded, before the locale bundle.
const all = [];
function element() {
    const el = {
        dataset: {}, children: [], textContent: '', innerHTML: '',
        appendChild(child) { this.children.push(child); return child; },
        addEventListener() {},
    };
    all.push(el);
    return el;
}
const mount = element();
const source = fs.readFileSync(path.join(root, 'webview', 'modules', '85-world.js'), 'utf-8');
const context = vm.createContext({
    window: { addEventListener() {} },
    document: {
        head: element(),
        createElement: element,
        getElementById: (id) => (id === 'world-gen-mount' ? mount : null),
        addEventListener() {},
    },
    T: (key) => key,
});
const start = source.indexOf('function buildWorldGenForm()');
const end = source.indexOf('function setWorldMapLayoutBusy(');
assert(start >= 0 && end > start);
vm.runInContext(source.slice(start, end), context);
context.buildWorldGenForm();

const unbound = all.filter((el) => el.textContent.startsWith('webview.') && el.dataset.i18n !== el.textContent);
assert.deepStrictEqual(unbound.map((el) => el.textContent), []);
const markup = all.map((el) => el.innerHTML).join('');
assert(markup.includes('data-i18n="webview.world.forgeBtn"'), 'generate button label is not bound');

console.log('OK: sample world map and world form words');
