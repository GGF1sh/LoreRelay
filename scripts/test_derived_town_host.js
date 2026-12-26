#!/usr/bin/env node
'use strict';
/** The real worldView message and GM prompt for towns worked out from the world map. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const root = path.join(__dirname, '..');
const out = path.join(root, 'out');
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-derived-town-'));
process.on('exit', () => { try { fs.rmSync(ws, { recursive: true, force: true }); } catch { /* temp */ } });

const quiet = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : quiet), apply: () => quiet, construct: () => quiet });
const vscode = {
    workspace: {
        isTrusted: true, workspaceFolders: [{ uri: { fsPath: ws }, name: 'w' }],
        getConfiguration: () => ({ get: (_k, d) => d, update: async () => undefined }),
        onDidChangeConfiguration: () => ({ dispose() {} }), createFileSystemWatcher: () => quiet,
    },
    window: quiet, commands: quiet, extensions: quiet, env: { language: 'en' }, EventEmitter: class { event() {} fire() {} dispose() {} },
    Uri: { file: (p) => ({ fsPath: p, toString: () => p }) },
};
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'vscode' ? vscode : load.call(this, name, ...rest); };
require(path.join(out, 'i18n.js')).initI18n(root);
const { clearGameRulesCache } = require(path.join(out, 'gameRules.js'));
const { clearWorldForgeCache } = require(path.join(out, 'worldForge.js'));
const { buildGmPromptContext } = require(path.join(out, 'gmPromptBuilder.js'));
const wv = require(path.join(out, 'worldView.js'));

const write = (name, value) => {
    fs.mkdirSync(path.dirname(path.join(ws, name)), { recursive: true });
    fs.writeFileSync(path.join(ws, name), typeof value === 'string' ? value : JSON.stringify(value));
};
const place = (id, name, regionId, type = 'settlement', more = {}) => ({ id, name, regionId, type, ...more });
write('world_forge.json', {
    format: 'lorerelay-world-forge/1.0', meta: { worldName: 'W', worldSeed: 's', theme: 'fantasy' }, factions: [], loreHistory: [],
    geography: {
        regions: ['a', 'b', 'c'].map((id, i) => ({ id, name: id.toUpperCase(), type: 'forest', biome: 'forest', x: 200 + i * 300, y: 300, connectedTo: i ? [['a', 'b'][i - 1]] : ['b'] })),
        locations: [
            place('port', 'Oak Port', 'a', 'settlement', { population: 700, description: 'Secretly ruled by a dragon.' }), place('hill', 'Hill', 'a'),
            place('cave', 'Cave', 'a', 'dungeon'), place('rumor', 'Whisper', 'b'), place('far', 'Farthest', 'c'), place('nowhere', 'Nowhere', undefined),
        ],
    },
});
const rules = (more) => { write('game_rules.json', { enableWorldForge: true, ...more }); clearGameRulesCache(); clearWorldForgeCache(); };
const at = (id, more = {}) => write('game_state.json', { entries: [], status: {}, world: { currentLocationId: id, discoveredRegionIds: ['a'], ...more } });
let last;
wv.initWorldView({ getPanel: () => ({ webview: { postMessage: (m) => { if (m.type === 'worldView') { last = m; } }, asWebviewUri: (u) => u, cspSource: '' } }) });
const push = (id) => { last = undefined; wv.pushWorldViewToWebview(id); return last; };
const look = (id) => { wv.setWorldSettlementFocus(id); return last; };
const prompt = () => buildGmPromptContext('look around');
const TOWN_LINE = /Town as the player's map draws it: ([^\n]*)/;

// An ordinary adventure, nothing switched on: the town is there, the management view is not.
rules({});
at('port');
const here = push('port');
assert.deepEqual(here.townView, { source: 'map' });
assert.equal(here.enableSettlementMode, false);
assert.equal(here.settlementView, null, 'the management view stays off');
assert.equal(here.settlementDiorama.settlementId, 'port');
assert(here.settlementDiorama.town.buildings.length > 10);
assert.equal(here.settlementDisplayContext.displayLocationName, 'Oak Port');
assert.deepEqual(push('port').settlementDiorama, here.settlementDiorama, 'the same town every time');
assert.equal(fs.existsSync(path.join(ws, 'settlements')), false, 'nothing is saved');

// The GM hears the same places as the picture has, and only for this town.
const said = TOWN_LINE.exec(prompt())[1];
assert.match(said, /^inn, market, shrine, forge, warehouse, lighthouse, pier, well\. Other places may exist\.$/);
assert(said.length < 130);
const drawn = new Set(here.settlementDiorama.town.buildings.map((b) => b.type));
for (const type of ['inn', 'market', 'shrine', 'workshop', 'warehouse', 'tower']) { assert(drawn.has(type), type); }

// Other towns: discovered ones only, and the GM's text does not follow the player's eyes.
const before = prompt();
assert.deepEqual([look('hill').townView, last.settlementDiorama.settlementId, last.settlementDisplayContext.mode], [{ source: 'map' }, 'hill', 'preview']);
assert.equal(prompt(), before);
const own = { version: 1, settlementId: 'own_far', name: 'Farthest', locationId: 'far', morale: 50, safety: 50, stocks: [], structures: [], residents: [], visitors: [], merchants: [], incidents: [] };
write('settlements/far/settlement_state.json', own);
const seesOnlyHome = (message, why) => {
    assert.deepEqual([message.settlementDisplayContext.mode, message.settlementDiorama.settlementId], ['current', 'port'], why);
    assert.doesNotMatch(JSON.stringify([message.settlementDisplayContext, message.settlementDiorama]), /Whisper|Farthest|Nowhere|rumor|own_far/, why);
};
for (const id of ['rumor', 'far', 'nowhere']) { seesOnlyHome(look(id), `${id}: neither town, files nor name`); }
// Looking at a town, then going back to a time before it was discovered.
at('port', { discoveredRegionIds: ['a', 'b'] });
assert.deepEqual([look('rumor').settlementDiorama.settlementId, last.settlementDisplayContext.mode], ['rumor', 'preview']);
at('port');
seesOnlyHome(push('port'), 'undone discovery');
assert.deepEqual(look('cave').townView, { source: null, reason: 'not_town' });
wv.clearWorldSettlementFocus();
assert.equal(last.settlementDiorama.settlementId, 'port');

// Not a town, or not on the map.
at('cave');
assert.deepEqual(push('cave').townView, { source: null, reason: 'not_town' });
assert.doesNotMatch(prompt(), TOWN_LINE);
write('game_state.json', { entries: [], status: {}, world: {} });
assert.deepEqual(push(undefined).townView, { source: null, reason: 'no_place' });

// The place's own files win, whether or not settlement management is on; broken ones are not papered over.
at('hill');
write('settlements/hill/settlement_state.json', {
    version: 1, settlementId: 'own_hill', name: 'Hill', locationId: 'hill', morale: 50, safety: 50, stocks: [], residents: [], visitors: [], merchants: [], incidents: [],
    structures: [{ id: 'm', name: 'Harbor Market', status: 'intact', layerId: 'z0' }],
});
write('settlements/hill/settlement_layout.json', { version: 1, settlementId: 'own_hill', layers: ['z0'], zones: [{ id: 'z', layerId: 'z0', label: 'Harbor Market', x: 2, y: 2 }], markers: [] });
for (const enableSettlementMode of [false, true]) {
    rules({ enableSettlementMode });
    const own = push('hill');
    assert.deepEqual([own.townView, own.settlementDiorama.settlementId], [{ source: 'files' }, 'own_hill']);
    assert.equal(Boolean(own.settlementView), enableSettlementMode);
    assert.doesNotMatch(prompt(), TOWN_LINE);
}
rules({});
write('settlements/hill/settlement_state.json', '{ broken');
assert.deepEqual(push('hill').townView, { source: null, reason: 'broken' });
assert.equal(last.settlementDiorama, null);
assert.doesNotMatch(prompt(), TOWN_LINE);

// Switched off: no town, and the GM's text is what it was without this feature.
at('port');
const on = prompt();
rules({ enableTownView: false });
const off = push('port');
assert.deepEqual([off.townView, off.settlementDiorama, off.enableSettlementDiorama, off.settlementDisplayContext], [null, null, false, null]);
assert.equal(prompt(), on.replace(/\n {2}Town as the player's map draws it:[^\n]*/, ''));
console.log('derived town host: all passed');
process.exit(0);
