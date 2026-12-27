#!/usr/bin/env node
'use strict';
/** A Parlor talk becomes a whole new adventure, or the adventure that is there stays exactly as it was. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const root = path.join(__dirname, '..'), out = path.join(root, 'out');
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-promote-'));
process.on('exit', () => fs.rmSync(ws, { recursive: true, force: true }));
const config = { get: (key, fallback) => (key === 'locale' ? 'ja' : fallback), inspect: () => undefined, update: async () => {} };
let said = [], asked = 0, overwrite = 0;
const vscode = {
    workspace: { workspaceFolders: [{ uri: { fsPath: ws }, name: 'x', index: 0 }], getConfiguration: () => config, isTrusted: true, onDidChangeConfiguration: () => ({ dispose() {} }), textDocuments: [] },
    window: {
        showWarningMessage: async (text, _options, yes) => { overwrite += 1; said.push(text); return yes; }, showErrorMessage: async text => { said.push(text); }, showInformationMessage: async text => { said.push(text); },
        showInputBox: async options => { asked += 1; return options.value; }, showQuickPick: async items => items.find(i => i.playStyle === 'story') ?? items[0],
        createOutputChannel: () => ({ appendLine() {}, show() {} }),
    },
    env: { language: 'ja' }, commands: { executeCommand: async () => undefined }, extensions: { getExtension: () => ({ extensionPath: root }) },
    Uri: { file: p => ({ fsPath: p }), joinPath: (u, ...p) => ({ fsPath: path.join(u.fsPath, ...p) }) },
    EventEmitter: class { event() {} fire() {} }, ConfigurationTarget: { Workspace: 2 },
};
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'vscode' ? vscode : load.call(this, name, ...rest); };
const { promoteParlorToCampaign } = require(path.join(out, 'parlorPromote.js'));
const sync = require(path.join(out, 'gameStateSync.js'));
const rules = require(path.join(out, 'gameRules.js'));
const experience = require(path.join(out, 'experience.js'));
const queue = require(path.join(out, 'workspaceStateQueue.js'));
const guard = require(path.join(out, 'acceptedTurnReplayGuard.js'));
const i18n = require(path.join(out, 'i18n.js'));
i18n.initI18n(root);
sync.initGameStateSync({ getPanel: () => undefined, getHistoryPath: () => path.join(ws, 'game_history.json'), getWorkspacePath: () => ws, getStatePath: () => path.join(ws, 'game_state.json'), getGameStatePath: () => path.join(ws, 'game_state.json') });
console.error = () => {};

const at = '2026-01-01T00:00:00.000Z', p = name => path.join(ws, name);
const put = (name, value) => { fs.mkdirSync(path.dirname(p(name)), { recursive: true }); fs.writeFileSync(p(name), JSON.stringify(value)); };
const read = name => JSON.parse(fs.readFileSync(p(name), 'utf8'));
const old = [{ id: 'old-1', role: 'gm', sender: 'GM', content: '前の冒険の一行。' }];
/** Everything in the folder, byte for byte. */
const all = (dir = ws, base = '') => Object.fromEntries(fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const name = path.join(base, e.name);
    // The lease of this window and old counts put aside are no part of the adventure.
    return name.startsWith(path.join('.text-adventure', 'runtime') + path.sep) && !/accepted_turn_(scope|ledger)\.json/.test(name) || name.endsWith('.quarantined') ? [] : e.isDirectory() ? Object.entries(all(path.join(dir, e.name), name)) : [[name, fs.readFileSync(path.join(dir, e.name), 'latin1')]];
}));
const turn = text => ({ schemaVersion: 1, turnId: 'turn-1', narration: text, narrative: text });
function begin({ adventure }) {
    for (const name of fs.readdirSync(ws)) fs.rmSync(p(name), { recursive: true, force: true });
    put('characters/mina.json', { id: 'mina', name: 'ミナ', description: '灯台守。', personality: 'おだやか' });
    fs.writeFileSync(p('characters/active_character.txt'), 'mina');
    put('parlor_session.mina.json', { version: 1, activeCharacterId: 'mina', updatedAt: at, messages: [{ id: 'p1', role: 'user', content: '静かだね。', createdAt: at }, { id: 'p2', role: 'assistant', content: 'ええ。', characterId: 'mina', createdAt: at }] });
    put('experience.json', { version: 1, profile: 'parlor', ...(adventure ? { campaign: { frozenAt: at } } : {}) });
    if (adventure) {
        put('game_state.json', { schemaVersion: 2, stateRevision: 7, status: {}, options: ['前の選択肢'], entries: old, narrativeTechniques: { version: 1, items: [] }, summary: '前のあらすじ' });
        put('game_history.json', old);
        put('game_history.json.bak', [{ id: 'older' }]);
        put('game_rules.json', { playStyle: 'techniques', talkFights: true, enableRpgMechanics: true });
        put('scenario.json', { meta: { title: '前の冒険' } });
        const scope = guard.ensureAcceptedTurnScope(ws), seen = guard.preflightAcceptedTurn(ws, turn('前の返事'), 'raw-old', 'file');
        assert.equal(seen.kind, 'unseen', JSON.stringify([scope, seen]));
        guard.recordAcceptedTurnAfterCommit(ws, seen.context);
    }
    rules.clearGameRulesCache(); experience.clearExperienceCache();
    sync.setGameEntryHistoryWithSeenIds(adventure ? old : [], adventure ? ['old-1', 'taken-back'] : []);
    said = []; asked = 0; overwrite = 0;
}
const rename = fs.renameSync, writeFile = fs.writeFileSync;
/** Another program holds this file. */
const held = name => { fs.renameSync = (from, to) => { if (path.basename(String(to)) === name) throw Object.assign(new Error(`EPERM ${name}`), { code: 'EPERM' }); return rename(from, to); }; };
const free = () => { fs.renameSync = rename; fs.writeFileSync = writeFile; };
const promote = () => promoteParlorToCampaign({ intent: 'fresh' });
const failures = [];
const check = async (name, run) => { try { await run(); } catch (error) { failures.push(name); console.log(`FAIL ${name}: ${error.message.split('\n').slice(0, 12).join(' | ')}`); } finally { free(); } };

(async () => {
    for (const adventure of [true, false]) for (const file of ['game_rules.json', 'game_history.json', 'game_state.json', 'scenario.json', 'accepted_turn_scope.json', 'experience.json']) {
        await check(`${file} held, ${adventure ? 'over an adventure' : 'in an empty folder'}`, async () => {
            begin({ adventure });
            const before = all();
            held(file);
            const result = await promote();
            free();
            assert.equal(result.ok, false);
            assert.deepEqual(all(), before, 'every file is as it was, and nothing is left over');
            assert.deepEqual(sync.getGameEntryHistory(), adventure ? old : []);
            assert.equal(sync.getSeenEntryIds().has('taken-back'), adventure);
            assert.equal(rules.loadGameRules().playStyle, adventure ? 'techniques' : 'unset');
            assert.equal(experience.loadExperienceConfig().profile, 'parlor');
            const last = said.at(-1);
            assert.ok(last.includes(file) && last.includes('元のままです'), last);
            assert.ok(!said.some(text => text.includes('冒険を作成しました')));
        });
        // The failed writes above must not add up to a pause in saving.
        begin({ adventure: false }); queue.runSerializedGameStateMutation(() => {});
    }

    await check('a voyage that cannot be put right', async () => {
        begin({ adventure: true });
        put('world_forge.json', { meta: {} });
        put('.water-navigation.json', { version: 1, phase: 'prepared', worldHash: 'another world', requestId: 'r', writes: [], receipts: [] });
        const before = all(), result = await promote();
        assert.equal(result.ok, false);
        assert.deepEqual(all(), before);
        assert.match(said.at(-1), /船旅.*元のままです/);
        assert.deepEqual([asked, overwrite], [0, 0], 'said before the questions');
    });

    await check('an unverified mod', async () => {
        begin({ adventure: true });
        put('.text-adventure/mod-lock.json', { broken: true });
        const before = all(), result = await promote();
        assert.equal(result.ok, false);
        assert.deepEqual(all(), before);
        assert.match(said.at(-1), /MOD.*元のままです/);
    });

    await check('the adventure is held by another window, or by this one before a reload', async () => {
        begin({ adventure: true });
        const lease = guard.getAcceptedTurnWriterLeasePath(ws), mine = guard.ensureAcceptedTurnWriterLease(ws, 'test');
        assert.equal(mine, undefined);
        fs.writeFileSync(lease, JSON.stringify({ ...JSON.parse(fs.readFileSync(lease, 'utf8')), hostInstanceId: 'another' }));
        const before = all(), result = await promote();
        assert.equal(result.ok, false);
        assert.deepEqual(all(), before);
        assert.match(said.at(-1), /別のウィンドウ.*開き直した.*30秒.*元のままです/);
        assert.equal(asked, 0);
    });

    await check('no copy can be made first', async () => {
        begin({ adventure: true });
        const before = all();
        fs.writeFileSync = (target, ...rest) => { if (String(target).includes('parlor-promote')) throw new Error('ENOSPC'); return writeFile(target, ...rest); };
        const result = await promote();
        free();
        assert.equal(result.ok, false);
        assert.deepEqual(all(), before);
        assert.match(said.at(-1), /控えを作れませんでした.*元のままです/);
    });

    await check('putting back fails as well', async () => {
        begin({ adventure: true });
        const before = all();
        held('scenario.json');
        fs.writeFileSync = (target, ...rest) => { if (path.resolve(String(target)) === p('game_state.json')) throw new Error('EPERM'); return writeFile(target, ...rest); };
        const result = await promote();
        free();
        assert.equal(result.ok, false);
        const folder = /控えは (.+?) にあります/.exec(said.at(-1))?.[1];
        assert.ok(folder, said.at(-1));
        assert.ok(!said.at(-1).includes('今ある冒険とParlorの会話は、元のまま'));
        for (const name of ['game_state.json', 'game_history.json', 'game_rules.json', 'scenario.json', 'experience.json', 'game_history.json.bak']) assert.equal(fs.readFileSync(path.join(folder, name), 'latin1'), before[name], name);
        assert.ok(read('game_state.json').entries.every(entry => sync.getSeenEntryIds().has(entry.id)), 'the story left there is not added to the old history');
        for (const name of ['game_history.json', 'game_rules.json', 'scenario.json', 'experience.json', 'parlor_session.mina.json']) assert.equal(fs.readFileSync(p(name), 'latin1'), before[name], `${name} is put back all the same`);
    });

    for (const adventure of [true, false]) await check(`it works, ${adventure ? 'over an adventure' : 'in an empty folder'}`, async () => {
        begin({ adventure });
        const before = all(), result = await promote();
        assert.deepEqual(result, { ok: true });
        const state = read('game_state.json');
        assert.ok(state.entries.length > 0 && !JSON.stringify(state).includes('前の'), 'nothing of the old adventure is in the new one');
        assert.equal('narrativeTechniques' in state, false);
        assert.deepEqual(read('game_history.json'), state.entries);
        assert.equal(read('game_rules.json').playStyle, 'story');
        assert.notEqual(read('scenario.json').meta?.title, '前の冒険');
        assert.deepEqual([read('experience.json').profile, read('experience.json').campaign.frozenAt], ['campaign', null]);
        assert.equal(all()['parlor_session.mina.json'], before['parlor_session.mina.json'], 'the talk is untouched');
        if (adventure) assert.equal(all()['game_state.json.bak'], before['game_state.json'], 'the old story is the backup');
        assert.equal(fs.existsSync(p('.text-adventure/parlor-promote')), false);
        assert.match(said.at(-1), /冒険を作成しました/);
        assert.equal(guard.preflightAcceptedTurn(ws, turn('新しい返事'), 'raw-new', 'file').kind, 'unseen', 'the first reply of the new adventure is taken');
    });

    if (failures.length) { console.log(`${failures.length} failed`); process.exit(1); }
    console.log('Parlor promotion save: all passed');
    process.exit(0);
})();
