'use strict';
// Git Timeline with the real git and the real gitManager in a throwaway folder. Only vscode is a stub.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { execFileSync } = require('node:child_process');

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-git-timeline-'));
// No identity and no settings from this computer: a player may never have configured Git.
for (const key of Object.keys(process.env)) { if (/^GIT_/.test(key)) { delete process.env[key]; } }
Object.assign(process.env, { GIT_CONFIG_GLOBAL: path.join(ws, 'no-config'), GIT_CONFIG_NOSYSTEM: '1' });

const said = [];
const say = (kind) => async (text) => { said.push(`${kind}: ${text}`); return /Enable Git Timeline/.test(text) ? 'Enable Git Timeline' : undefined; };
const anything = () => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => '' : anything()), apply: () => anything(), construct: () => anything() });
const known = {
    workspace: { workspaceFolders: [{ uri: { fsPath: ws, toString: () => `file://${ws}` }, name: 'w', index: 0 }], isTrusted: true, getConfiguration: () => ({ get: (_k, d) => d, update: async () => {} }) },
    window: { showWarningMessage: say('warn'), showErrorMessage: say('error'), showInformationMessage: say('info') },
};
const vscode = new Proxy(known, { get: (t, k) => (k in t ? t[k] : anything()) });
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'vscode' ? vscode : load.call(this, name, ...rest); };
const out = path.join(__dirname, '..', 'out');
const sync = require(path.join(out, 'gameStateSync.js'));
const bridge = require(path.join(out, 'gmBridgeRunner.js'));
const timeline = require(path.join(out, 'gitManager.js'));
let resets = 0;
const reset = bridge.resetGmBridgeSessions;
bridge.resetGmBridgeSessions = () => { resets++; reset(); };
const posted = [];
const panel = { webview: { postMessage: (m) => { posted.push(m); }, asWebviewUri: (u) => u } };
Module._load = load;

const git = (...args) => execFileSync('git', args, { cwd: ws, encoding: 'utf8' });
const file = (name) => path.join(ws, name);
const write = (name, value) => fs.writeFileSync(file(name), typeof value === 'string' ? value : JSON.stringify(value));
const read = (name) => JSON.parse(fs.readFileSync(file(name), 'utf8'));
let history = [];
sync.initGameStateSync({
    getPanel: () => panel, getGameStatePath: () => file('game_state.json'), getWorkspacePath: () => ws,
    getSkillDir: () => undefined, getHistoryPath: () => file('game_history.json'), processProfileUpdates() {}, maybeSuggestArchive() {}, appendGmBridgeLog() {},
});
require(path.join(out, 'checkpointHandlers.js')).initCheckpointHandlers({ getPanel: () => panel });
function turn(k) {
    history.push({ id: `u${k}`, role: 'user', sender: 'P', content: `go ${k}` }, { id: `g${k}`, role: 'gm', sender: 'GM', content: `返事 ${k}` });
    write('game_state.json', { schemaVersion: 2, entries: history.slice(-4) });
    write('settlement_state.json', { day: k });
    write('state_journal.ndjson', '{}\n'.repeat(k));
    write('last_good_game_state.json', { k });
    write('game_history.json', history);
    sync.setGameEntryHistory(history.slice());
}
const lastId = () => read('game_state.json').entries.at(-1).id;

// The two buttons wait their turn: during a reply or another change nothing moves to another timeline.
const extensionSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'extension.ts'), 'utf8');
for (const call of ['branchFromTurn(turnId)', 'switchToBranch(branchName)']) {
    assert.equal(extensionSource.split(call).length, 2);
    assert.ok(extensionSource.includes(`changeTimelineExclusively(() => ${call})`), call);
}

(async () => {
    // Someone's own files, one of them being edited, stay out of the timeline.
    write('notes.txt', 'mine');
    for (let k = 1; k <= 3; k++) { turn(k); assert.equal(await timeline.commitTurn(k, `g${k}`), true); }
    assert.doesNotMatch(git('ls-files'), /notes|last_good/, 'the rest of the folder is not added');
    assert.equal(git('diff', '--cached', '--name-only').trim(), '');
    write('notes.txt', 'mine, edited');
    write('new-notes.txt', 'mine');
    git('add', 'new-notes.txt');
    assert.deepEqual(git('log', '--format=%s').trim().split('\n').slice(0, 3), ['Turn 3', 'Turn 2', 'Turn 1']);

    // Back to turn 2 although other files changed; what happened after turn 3 is kept on the old branch.
    const main = git('rev-parse', '--abbrev-ref', 'HEAD').trim();
    write('settlement_state.json', { day: 3, sold: true });
    assert.equal(await timeline.branchFromTurn('g2'), true, said.join('\n'));
    assert.equal(lastId(), 'g2');
    assert.deepEqual(read('settlement_state.json'), { day: 2 });
    assert.equal(fs.readFileSync(file('state_journal.ndjson'), 'utf8'), '{}\n{}\n');
    assert.equal(fs.readFileSync(file('notes.txt'), 'utf8'), 'mine, edited');
    assert.match(git('diff', '--cached', '--name-only'), /new-notes/, 'what the player staged stays staged');
    assert.deepEqual(JSON.parse(git('show', `${main}:settlement_state.json`)), { day: 3, sold: true });
    assert.deepEqual(sync.getGameEntryHistory().map((e) => e.id), ['u1', 'g1', 'u2', 'g2'], 'memory no longer holds the other timeline');
    assert.equal(resets, 1, 'the GM does not continue the session of the other timeline');
    const shown = posted.filter((m) => m.type === 'gameStateUpdate' && m.fullHistory).at(-1);
    assert.deepEqual(shown?.state.entries.map((e) => e.id), ['u1', 'g1', 'u2', 'g2'], 'the open screen shows the new timeline');

    // A different third turn here, then back to the first branch of it. Numbers repeat; the entries do not.
    history = history.slice(0, 4);
    const first = git('rev-parse', '--abbrev-ref', 'HEAD').trim();
    turn(3); history.at(-1).id = 'g3b'; write('game_history.json', history); write('game_state.json', { schemaVersion: 2, entries: history.slice(-4) }); sync.setGameEntryHistory(history.slice());
    await timeline.commitTurn(3, 'g3b');
    assert.equal(await timeline.branchFromTurn('g1'), true, said.join('\n'));
    assert.equal(lastId(), 'g1');
    assert.equal(await timeline.switchToBranch(first), true, said.join('\n'));
    assert.equal(lastId(), 'g3b');
    assert.equal(await timeline.branchFromTurn('g3b'), true, 'the latest turn');
    assert.equal(await timeline.branchFromTurn('nobody'), false);

    // After an undo the next reply has the same ID. Its own text decides which commit is meant.
    history = read('game_history.json').slice(0, 2);
    turn(2); history.at(-1).content = '新しい返事 2'; write('game_history.json', history); write('game_state.json', { schemaVersion: 2, entries: history.slice(-4) }); sync.setGameEntryHistory(history.slice());
    await timeline.commitTurn(2, 'g2');
    turn(3); await timeline.commitTurn(3, 'g3');
    assert.equal(await timeline.branchFromTurn('g2'), true, said.join('\n'));
    assert.equal(read('game_state.json').entries.at(-1).content, '新しい返事 2');

    // An edited reply comes along when the branch starts right there.
    history = read('game_history.json');
    Object.assign(history.at(-1), { content: '直した返事 2', editedAt: '2026-12-24T00:00:00.000Z' });
    write('game_history.json', history); write('game_state.json', { schemaVersion: 2, entries: history.slice(-4) }); sync.setGameEntryHistory(history.slice());
    assert.equal(await timeline.branchFromTurn('g2'), true, said.join('\n'));
    assert.equal(read('game_state.json').entries.at(-1).content, '直した返事 2');
    // Edited later, after another turn: the commit of that turn still is the one, whatever its text was.
    turn(3); await timeline.commitTurn(3, 'g3');
    Object.assign(history[3], { content: 'あとで直した返事 2' }); write('game_history.json', history); sync.setGameEntryHistory(history.slice());
    assert.equal(await timeline.branchFromTurn('g2'), true, said.join('\n'));
    assert.equal(lastId(), 'g2');

    // Staged, then changed back in the folder: refused before anything is touched, and play can go on.
    const base = git('rev-parse', 'HEAD').trim();
    const c = (...args) => git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', ...args);
    write('map.txt', 'A'); git('add', 'map.txt'); c('m', '--', 'map.txt');
    const here = git('rev-parse', '--abbrev-ref', 'HEAD').trim();
    git('checkout', '-q', '-b', 'timeline/map'); write('map.txt', 'B'); git('add', 'map.txt'); c('n', '--', 'map.txt');
    git('checkout', '-q', here); write('map.txt', 'C'); git('add', 'map.txt'); write('map.txt', 'A');
    assert.equal(await timeline.switchToBranch('timeline/map'), false);
    assert.match(said.at(-1), /map\.txt/);
    assert.equal(fs.existsSync(file('.text-adventure/runtime/accepted_turn_restore_repair_latch.json')), false);
    git('reset', '-q', base, '--', 'map.txt'); fs.rmSync(file('map.txt')); c('o', '--', 'map.txt');

    // A timeline from before 1.93: numbers one behind, fewer files, no entry IDs.
    git('checkout', '-q', '-f', '--orphan', 'timeline/old');
    git('rm', '-rq', '--cached', '.');
    history = [];
    const old = (k, number) => {
        turn(k);
        write('game_history.json', history.slice(0, -1));
        git('add', 'game_state.json', 'game_history.json');
        git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', `Turn ${number}`);
        write('game_history.json', history);
    };
    fs.mkdirSync(file('sagas/verbatim'), { recursive: true }); fs.mkdirSync(file('.text-adventure'), { recursive: true });
    write('sagas/index.json', { chapters: ['chapter-001', 'chapter-002', 'chapter-003'], nextChapter: 4 });
    for (const [chapter, ids] of [['chapter-001', ['u0', 'g0']], ['chapter-002', ['u1', 'g1']], ['chapter-003', ['u3', 'g3']]]) { write(`sagas/${chapter}.json`, { id: chapter, content: 'x' }); write(`sagas/verbatim/${chapter}.json`, ids.map((id) => ({ id }))); }
    write('.text-adventure/profile_memo_journal.json', { later: true });
    old(1, 1); write('npc_registry.json', { npcs: {} }); git('add', 'npc_registry.json'); old(2, 1); old(3, 2);
    assert.equal(await timeline.branchFromTurn('g2'), true, said.join('\n'));
    assert.deepEqual(sync.getGameEntryHistory().map((e) => e.id), ['u1', 'g1', 'u2', 'g2'], 'the reply the old history file lacks is there');
    assert.equal(lastId(), 'g2');
    assert.deepEqual(read('settlement_state.json'), { day: 3 }, 'a file the old commit never held is kept');
    assert.deepEqual(read('sagas/index.json'), { chapters: ['chapter-001'], nextChapter: 4 }, 'chapters written later are not told here');
    assert.equal(fs.existsSync(file('.text-adventure/profile_memo_journal.json')), false, 'neither are later notes');
    assert.equal(await timeline.branchFromTurn('g1'), true, said.join('\n'));
    assert.equal(fs.existsSync(file('npc_registry.json')), false, 'old commits did hold this one: it did not exist yet');

    // The commit waits for the reply to reach the history.
    history = read('game_state.json').entries;
    sync.setGameEntryHistory(history.slice());
    const before = timeline.latestGmTurnId();
    setTimeout(() => write('game_state.json', { schemaVersion: 2, entries: [...history, { id: 'g9', role: 'gm', sender: 'GM', content: 'late' }] }), 200);
    const saved = await timeline.waitForSavedTurn(before);
    assert.equal(saved?.id, 'g9');
    assert.equal(read('game_history.json').at(-1).id, 'g9');
    assert.equal(await timeline.waitForSavedTurn('g9', 2), undefined, 'no new turn, no commit');

    // A file the player made in the way of the target is not overwritten.
    await timeline.commitTurn(saved.index, saved.id);
    write('dice_ledger.json', [1]);
    git('add', 'dice_ledger.json'); git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'x', '--', 'dice_ledger.json');
    const head = git('rev-parse', 'HEAD').trim();
    git('checkout', '-q', '-b', 'timeline/with-notes'); write('plan.txt', 'theirs'); git('add', 'plan.txt');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'y', '--', 'plan.txt');
    git('checkout', '-q', '-b', 'timeline/without', head); write('plan.txt', 'mine');
    assert.equal(await timeline.switchToBranch('timeline/with-notes'), false);
    assert.match(said.at(-1), /plan\.txt/);
    assert.equal(fs.readFileSync(file('plan.txt'), 'utf8'), 'mine');

    fs.rmSync(ws, { recursive: true, force: true, maxRetries: 5 });
    console.log('Git Timeline: all passed');
    process.exit(0);
})().catch((error) => { console.error(error, said); process.exit(1); });
