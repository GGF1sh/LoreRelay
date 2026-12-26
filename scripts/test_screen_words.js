#!/usr/bin/env node
/** Words a first-time player reads must exist in all four languages. */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const json = (...p) => JSON.parse(read(...p));
const LANGS = ['ja', 'en', 'zh-CN', 'zh-TW'];
const locales = Object.fromEntries(LANGS.map(l => [l, json('locales', `${l}.json`)]));
const has = key => LANGS.every(l => typeof locales[l][key] === 'string' && locales[l][key].trim());

// GM connection window
const host = read('src', 'gmConnectionHost.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
assert.doesNotMatch(host, /[\u3040-\u30ff\u4e00-\u9fff]/, 'gmConnectionHost.ts must not hard-code screen text');
const gmKeys = [...host.matchAll(/\bt\(\s*'([^']+)'/g)].map(m => m[1]);
assert.ok(gmKeys.length > 0);
const { GM_CONNECTION_ERROR_KEYS } = require('../out/gmConnectionCore');
for (const key of [...gmKeys, ...Object.values(GM_CONNECTION_ERROR_KEYS), 'gm.error.unknown']) {
    assert.ok(has(key), `missing translation: ${key}`);
}
for (const key of Object.keys(locales.ja).filter(k => /^gm\.|^webview\.failure\./.test(k))) {
    assert.ok(has(key), `missing translation: ${key}`);
}

// Numbered failures
let codes = 0;
for (const [file, area] of [['deterministicMarketTravel.ts', 'travel'], ['endDayWorldProgression.ts', 'endDay'], ['shopkeeperDirectTradeCore.ts', 'trade']]) {
    for (const [, code] of read('src', file).matchAll(/\bfailure\(\s*'([A-Z][A-Z0-9_]+)'/g)) {
        codes++;
        const base = has(`webview.failure.${area}.${code}`) ? `webview.failure.${area}.${code}` : `webview.failure.${code}`;
        assert.ok(has(base) && has(`${base}.next`), `missing translation for ${area} failure ${code}`);
    }
}
assert.ok(codes > 0);

// Bundled samples
const { BUNDLED_SAMPLE_IDS, applyScenarioLocaleOverlay } = require('../out/scenarioPackCore');
const { parseDebugCommand } = require('../out/debugScenarioCore');
const BASE_LANG = { 'trade-routes': 'en', 'scrapbound-settlement': 'en' };
const shape = value => Array.isArray(value) ? value.map(shape)
    : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'id' ? v : shape(v)]))
        : typeof value === 'string' ? 'text' : value;

for (const id of BUNDLED_SAMPLE_IDS) {
    const source = json('sample-scenarios', id, 'scenario.json');
    const { locales: table, ...base } = source;
    for (const lang of LANGS) {
        const doc = applyScenarioLocaleOverlay(source, lang);
        assert.deepStrictEqual(shape(doc), shape(base), `${id} ${lang} must only change words`);
        if (lang !== (BASE_LANG[id] || 'ja')) {
            for (const read_ of [d => d.meta.description, d => d.opening.narrative,
                d => d.opening.options.join(), d => d.opening.status.location]) {
                assert.notStrictEqual(read_(doc), read_(base), `${id} is not worded for ${lang}`);
            }
        }
    }
    assert.deepStrictEqual(applyScenarioLocaleOverlay(source, 'fr'), base, `${id} falls back to the original`);
    assert.deepStrictEqual(applyScenarioLocaleOverlay({ ...source, locales: 'broken' }, 'en'), base);
}

const trade = json('sample-scenarios', 'trade-routes', 'scenario.json');
const broken = applyScenarioLocaleOverlay({ ...trade, locales: { ja: {
    meta: 'broken', opening: { narrative: '', options: ['one'], commerce: { credits: 9, transportId: 'x' } }
} } }, 'ja');
assert.deepStrictEqual([broken.meta, broken.opening.narrative, broken.opening.options, broken.opening.commerce.credits],
    [trade.meta, trade.opening.narrative, trade.opening.options, trade.opening.commerce.credits],
    'broken words keep the original');

// The sandbox choices are commands: each language must be read the same way.
const forge = json('sample-scenarios', 'debug-sandbox', 'world_forge.json');
const context = {
    npcs: [{ id: 'npc_elda', name: '商人エルダ', trust: 0, romance: 0, fear: 0 }],
    regions: [], locations: [{ id: 'elda_shop', name: 'エルダの店' }],
    worldTurn: 0, discoveredRegionIds: [], rumoredRegionIds: [],
};
assert.ok(JSON.stringify(forge).includes('エルダの店'));
const sandbox = json('sample-scenarios', 'debug-sandbox', 'scenario.json');
for (const lang of LANGS) {
    assert.deepStrictEqual(applyScenarioLocaleOverlay(sandbox, lang).opening.options.map(o => parseDebugCommand(o, context)?.kind),
        ['help', 'trust_delta', 'reveal_all', 'narrative_rest', 'narrative_travel'], `sandbox commands ${lang}`);
}
console.log('OK: screen words');
