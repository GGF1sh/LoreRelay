#!/usr/bin/env node
'use strict';
/** A scenario is loaded completely, or the adventure that is there stays exactly as it was. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const root = path.join(__dirname, '..'), out = path.join(root, 'out');
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-promote-'));
process.on('exit', () => fs.rmSync(ws, { recursive: true, force: true }));
const config = { get: (key, fallback) => (key === 'locale' ? 'ja' : fallback), inspect: () => undefined, update: async (key, value) => { settings.push([key, value]); } };
let said = [], asked = 0, picked, settings = [];
const vscode = {
    workspace: { workspaceFolders: [{ uri: { fsPath: ws }, name: 'x', index: 0 }], getConfiguration: () => config, isTrusted: true, onDidChangeConfiguration: () => ({ dispose() {} }), textDocuments: [], createFileSystemWatcher: () => ({ onDidChange() {}, onDidCreate() {}, onDidDelete() {}, dispose() {} }) },
    RelativePattern: class {},
    window: {
        showWarningMessage: async (text, _options, yes) => { asked += 1; said.push(text); return yes; }, showErrorMessage: async text => { said.push(text); }, showInformationMessage: async text => { said.push(text); },
        showOpenDialog: async () => [{ fsPath: picked }], showQuickPick: async items => items[0],
        createOutputChannel: () => ({ appendLine() {}, show() {} }),
    },
    env: { language: 'ja' }, commands: { executeCommand: async () => undefined }, extensions: { getExtension: () => ({ extensionPath: root }) },
    Uri: { file: p => ({ fsPath: p }), joinPath: (u, ...p) => ({ fsPath: path.join(u.fsPath, ...p) }) },
    EventEmitter: class { event() {} fire() {} }, ConfigurationTarget: { Workspace: 2 },
};
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'vscode' ? vscode : load.call(this, name, ...rest); };
const { loadBundledSampleScenario, loadScenarioPack } = require(path.join(out, 'scenarioPack.js'));
const sync = require(path.join(out, 'gameStateSync.js'));
const rules = require(path.join(out, 'gameRules.js'));
const guard = require(path.join(out, 'acceptedTurnReplayGuard.js'));
const characters = require(path.join(out, 'characterManager.js'));
const i18n = require(path.join(out, 'i18n.js'));
i18n.initI18n(root);
sync.initGameStateSync({ getPanel: () => undefined, getHistoryPath: () => path.join(ws, 'game_history.json'), getWorkspacePath: () => ws, getGameStatePath: () => path.join(ws, 'game_state.json') });
characters.initCharacterManager({ getPanel: () => undefined });
require(path.join(out, 'mediaManifest.js')).initMediaManifest({ getPanel: () => undefined });
console.error = () => {};

const packRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-pack-'));
process.on('exit', () => fs.rmSync(packRoot, { recursive: true, force: true }));
const write = (base, name, value) => { const file = path.join(base, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)); };
const p = name => path.join(ws, name), put = (name, value) => write(ws, name, value);
const read = name => JSON.parse(fs.readFileSync(p(name), 'utf8'));
/** One pack with everything a pack can hold, and one with only its scene. */
const full = path.join(packRoot, 'full'), bare = path.join(packRoot, 'bare');
const scene = { format: 'text-adventure-scenario/1.0', meta: { title: '塔' }, setup: { theme: 'fantasy', playerCharacter: { id: 'rin', name: 'リン', description: '測量士。' } }, opening: { narrative: '塔の前に立つ。', summary: '塔に着いた。', options: ['入る'] } };
write(full, 'scenario.json', scene);
write(full, 'world_forge.json', { meta: { worldName: '塔の国' }, regions: [] });
write(full, 'world_forge.names.json', { ja: { worldName: '塔の国' } });
write(full, 'campaign_kit.json', { new: true });
write(full, 'discoveries.json', { new: true });
write(full, 'world_map.layout.png', 'new picture');
write(full, 'game_rules.json', { playStyle: 'story' });
write(full, 'bgm.json', { new: true }); write(full, 'bgm/night/a.ogg', 'new music');
write(full, 'sfx.json', { new: true }); write(full, 'sfx/a.ogg', 'new sound');
const land = path.join(packRoot, 'land'); write(land, 'scenario.json', scene); write(land, 'world_forge.json', { meta: { worldName: '塔の国' }, regions: [] });
write(bare, 'scenario.json', { ...scene, setup: { theme: 'fantasy' } });

const old = [{ id: 'old-1', role: 'gm', sender: 'GM', content: '前の冒険の一行。' }];
const all = (dir = ws, base = '') => Object.fromEntries(fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const name = path.join(base, e.name);
    // The lease of this window and old counts put aside are no part of the adventure.
    return name.startsWith(path.join('.text-adventure', 'runtime') + path.sep) && !/accepted_turn_(scope|ledger)\.json/.test(name) || name.endsWith('.quarantined') ? [] : e.isDirectory() ? Object.entries(all(path.join(dir, e.name), name)) : [[name, fs.readFileSync(path.join(dir, e.name), 'latin1')]];
}));
const turn = text => ({ schemaVersion: 1, turnId: 'turn-1', narration: text, narrative: text });
function begin({ adventure }) {
    for (const name of fs.readdirSync(ws)) fs.rmSync(p(name), { recursive: true, force: true });
    put('keep.txt', 'mine'); put('lorebook.json', { mine: true }); put('parlor_session.mina.json', { mine: true });
    if (adventure) {
        put('game_state.json', { schemaVersion: 2, stateRevision: 7, status: {}, options: [], entries: old, narrativeTechniques: { version: 1, items: [] }, summary: '前のあらすじ' });
        put('game_history.json', old);
        put('game_rules.json', { playStyle: 'techniques', talkFights: true, enableCampaignKit: true, campaignKitId: 'classic_fantasy_guild', narrativeLength: 'long' });
        for (const name of ['scenario.json', 'world_forge.json', 'campaign_kit.json', 'discoveries.json', 'npc_registry.json', 'world_state.json', 'vehicle_state.json']) put(name, { old: name });
        put('world_map.layout.png', 'old picture'); put('world_map.png', 'old map');
        put('state_journal.ndjson', '{"turnId":"turn-1","narration":"前の返事"}\n'); put('state_journal.ndjson.bak', 'older turns');
        put('scenario_assets/bgm.json', { old: true }); put('scenario_assets/bgm/mine.ogg', 'my music');
        put('characters/party.json', ['friend']); put('characters/friend.json', { id: 'friend', name: '友', description: '', personality: '', controlledBy: 'ai' });
        fs.writeFileSync(p('characters/active_character.txt'), 'friend');
        guard.ensureAcceptedTurnScope(ws);
        guard.recordAcceptedTurnAfterCommit(ws, guard.preflightAcceptedTurn(ws, turn('前の返事'), 'raw-old', 'file').context);
    }
    rules.clearGameRulesCache();
    sync.setGameEntryHistoryWithSeenIds(adventure ? old : [], adventure ? ['old-1', 'taken-back'] : []);
    said = []; asked = 0; settings = [];
}
const rename = fs.renameSync, writeFile = fs.writeFileSync, copy = fs.copyFileSync;
/** Another program holds this file. */
const held = name => {
    const stop = target => { if (path.resolve(String(target)) === p(name)) throw Object.assign(new Error(`EPERM ${name}`), { code: 'EPERM' }); };
    fs.renameSync = (from, to) => { stop(to); return rename(from, to); };
    fs.writeFileSync = (target, ...rest) => { stop(target); return writeFile(target, ...rest); };
    fs.copyFileSync = (from, to, ...rest) => { stop(to); return copy(from, to, ...rest); };
};
const free = () => { fs.renameSync = rename; fs.writeFileSync = writeFile; fs.copyFileSync = copy; };
const loadPack = dir => { picked = dir; return loadScenarioPack(); };
const failures = [];
const check = async (name, run) => { try { await run(); } catch (error) { failures.push(name); console.log(`FAIL ${name}: ${error.message.split('\n').slice(0, 14).join(' | ')}`); } finally { free(); } };
const unchanged = before => { free(); assert.deepEqual(all(), before, 'every file is as it was, and nothing is left over'); };

(async () => {
    const written = ['game_history.json', 'game_state.json', 'characters/rin.json', 'characters/active_character.txt', 'characters/party.json', 'scenario.json', 'world_forge.json', 'campaign_kit.json', 'discoveries.json',
        'world_map.layout.png', 'game_rules.json', 'scenario_assets/bgm.json', 'scenario_assets/bgm/night/a.ogg', 'scenario_assets/sfx.json', 'scenario_assets/sfx/a.ogg'];
    for (const adventure of [true, false]) for (const file of [...written, ...(adventure ? ['npc_registry.json.bak', 'state_journal.ndjson.bak'] : [])]) await check(`${file} held, ${adventure ? 'over an adventure' : 'in an empty folder'}`, async () => {
        begin({ adventure });
        const before = all();
        held(file);
        await loadPack(full);
        unchanged(before);
        assert.deepEqual(sync.getGameEntryHistory(), adventure ? old : []);
        assert.equal(sync.getSeenEntryIds().has('taken-back'), adventure);
        assert.equal(rules.loadGameRules().playStyle, adventure ? 'techniques' : 'unset');
        assert.match(said.at(-1), /シナリオを読み込めませんでした。.*元のままです/);
        assert.ok(said.at(-1).includes(path.basename(file).replace('.bak', '')), said.at(-1));
        assert.deepEqual(settings, []);
        assert.equal(fs.existsSync(p('scenario_assets/sfx')), false);
        // Nothing has to be repaired first.
        await loadPack(full);
        assert.equal(read('scenario.json').meta.title, '塔');
    });

    await check('a voyage that cannot be put right', async () => {
        for (const load of [() => loadPack(full), () => loadBundledSampleScenario('harbor-mist')]) {
            begin({ adventure: true });
            put('.water-navigation.json', { version: 1, phase: 'prepared', worldHash: 'another world', requestId: 'r', writes: [], receipts: [] });
            const before = all();
            await load();
            unchanged(before);
            assert.match(said.at(-1), /船旅.*元のままです/);
            assert.equal(asked, 0, 'said before the question');
        }
    });

    await check('a pack that cannot be read', async () => {
        const broken = path.join(packRoot, 'broken');
        fs.cpSync(full, broken, { recursive: true }); write(broken, 'world_forge.names.json', '{');
        begin({ adventure: true });
        const before = all();
        await loadPack(broken);
        unchanged(before);
    });

    await check('putting back fails as well', async () => {
        begin({ adventure: true });
        const before = all();
        let block = false;
        fs.copyFileSync = (from, to, ...rest) => { if (String(to).endsWith('a.ogg')) { block = true; throw new Error('EPERM'); } return copy(from, to, ...rest); };
        fs.writeFileSync = (target, ...rest) => { if (block && path.resolve(String(target)) === p('campaign_kit.json')) throw new Error('EPERM'); return writeFile(target, ...rest); };
        await loadPack(full);
        free();
        const folder = /控えは (.+?) にあります/.exec(said.at(-1))?.[1];
        assert.ok(folder && !said.at(-1).includes('元のままです'), said.at(-1));
        for (const name of ['campaign_kit.json', 'game_state.json', 'npc_registry.json', path.join('characters', 'party.json'), path.join('scenario_assets', 'bgm.json')]) assert.equal(fs.readFileSync(path.join(folder, name), 'latin1'), before[name], name);
        assert.equal(all()['npc_registry.json'], before['npc_registry.json'], 'the rest is put back all the same');
    });

    for (const adventure of [true, false]) await check(`it works, ${adventure ? 'over an adventure' : 'in an empty folder'}`, async () => {
        begin({ adventure });
        const before = all();
        await loadPack(full);
        const state = read('game_state.json');
        assert.deepEqual(state.entries.map(e => e.content), ['塔の前に立つ。']);
        assert.equal(state.summary, '塔に着いた。');
        assert.ok(!JSON.stringify(state).includes('前の') && !('narrativeTechniques' in state));
        assert.deepEqual(read('game_history.json').map(e => e.id), ['scenario-opening']);
        assert.deepEqual([...sync.getSeenEntryIds()], ['scenario-opening']);
        assert.equal(guard.preflightAcceptedTurn(ws, turn('新しい返事'), 'raw-new', 'file').kind, 'unseen', 'the first reply of the new adventure is taken');
        assert.equal(read('world_forge.json').meta.worldName, '塔の国');
        assert.equal(read('game_rules.json').playStyle, 'story');
        assert.equal(fs.readFileSync(p('world_map.layout.png'), 'utf8'), 'new picture');
        assert.equal(fs.readFileSync(p('scenario_assets/bgm/night/a.ogg'), 'utf8'), 'new music');
        assert.deepEqual(settings, [['bgm.manifestPath', p('scenario_assets/bgm.json')], ['sfx.manifestPath', p('scenario_assets/sfx.json')]]);
        assert.equal(fs.readFileSync(p('characters/active_character.txt'), 'utf8'), 'rin');
        for (const name of ['keep.txt', 'lorebook.json', 'parlor_session.mina.json']) assert.equal(all()[name], before[name], name);
        assert.equal(fs.existsSync(p('state_journal.ndjson')), false, 'the turns of the old story are not told as the new one');
        if (adventure) {
            assert.match(fs.readFileSync(p('state_journal.ndjson.bak'), 'utf8'), /前の返事/);
            assert.equal(fs.existsSync(p('world_map.png')), false, 'the old map is not shown for the new world');
            assert.deepEqual(read('characters/party.json'), ['friend', 'rin']);
            assert.equal(all()[path.join('scenario_assets', 'bgm', 'mine.ogg')], 'my music');
            for (const name of ['npc_registry.json', 'world_state.json', 'vehicle_state.json']) assert.deepEqual([fs.existsSync(p(name)), read(`${name}.bak`).old], [false, name], 'the old world is put aside');
        }
        assert.equal(fs.existsSync(p('.text-adventure/scenario-load')), false);
        assert.match(said.at(-1), /塔/);
    });

    await check('a pack with a world and nothing else puts all of the old world aside', async () => {
        begin({ adventure: true });
        await loadPack(land);
        for (const name of ['npc_registry.json', 'world_state.json', 'vehicle_state.json', 'discoveries.json', 'campaign_kit.json']) assert.deepEqual([fs.existsSync(p(name)), read(`${name}.bak`).old], [false, name], name);
        assert.deepEqual([fs.existsSync(p('world_map.layout.png')), fs.readFileSync(p('world_map.layout.png.bak'), 'utf8')], [false, 'old picture']);
        assert.deepEqual([fs.existsSync(p('world_map.png')), fs.readFileSync(p('world_map.png.bak'), 'utf8')], [false, 'old map']);
        const now = read('game_rules.json');
        assert.equal(now.playStyle, 'techniques');
        assert.deepEqual([now.enableCampaignKit, now.campaignKitId, now.narrativeLength], [true, '', 'long'], 'the old kit does not come back by its name, and the settings stay');
    });

    await check('a reply is still being written for the old story', async () => {
        const { initAdventureReplace } = require(path.join(out, 'adventureReplace.js'));
        let running = true;
        initAdventureReplace({ turnRunning: () => running });
        begin({ adventure: true });
        const before = all();
        await loadPack(land);
        unchanged(before);
        assert.match(said.at(-1), /GMが返事を書いています.*元のままです/);
        assert.equal(asked, 0);
        // It may also begin while the player looks for the folder.
        let looks = 0;
        initAdventureReplace({ turnRunning: () => ++looks > 1 });
        await loadPack(land);
        unchanged(before);
        running = false;
        initAdventureReplace({ turnRunning: () => running });
        await loadPack(land);
        assert.equal(read('scenario.json').meta.title, '塔');
        assert.match(fs.readFileSync(path.join(root, 'src/extension.ts'), 'utf8'), /initAdventureReplace\(\{ turnRunning: \(\) => activeGameplayRequestCount > 0 \}\)/);
    });

    await check('a pack without a world leaves the world that is here', async () => {
        begin({ adventure: true });
        const before = all();
        await loadPack(bare);
        for (const name of ['world_forge.json', 'npc_registry.json', 'world_state.json', 'discoveries.json', 'campaign_kit.json']) assert.equal(all()[name], before[name], name);
        assert.equal(read('game_rules.json').playStyle, 'techniques');
    });

    if (failures.length) { console.log(`${failures.length} failed`); process.exit(1); }
    console.log('Scenario load save: all passed');
    process.exit(0);
})();
