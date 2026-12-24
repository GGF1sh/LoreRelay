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
const timeline = require(path.join(out, 'gitManager.js'));
Module._load = load;

const git = (...args) => execFileSync('git', args, { cwd: ws, encoding: 'utf8' });
const file = (name) => path.join(ws, name);
const write = (name, value) => fs.writeFileSync(file(name), typeof value === 'string' ? value : JSON.stringify(value));
const read = (name) => JSON.parse(fs.readFileSync(file(name), 'utf8'));
let history = [];
sync.initGameStateSync({
    getPanel: () => ({ webview: { postMessage() {}, asWebviewUri: (u) => u } }), getGameStatePath: () => file('game_state.json'), getWorkspacePath: () => ws,
    getSkillDir: () => undefined, getHistoryPath: () => file('game_history.json'), processProfileUpdates() {}, maybeSuggestArchive() {}, appendGmBridgeLog() {},
});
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

(async () => {
    // Someone's own files, one of them being edited, stay out of the timeline.
    write('notes.txt', 'mine');
    for (let k = 1; k <= 3; k++) { turn(k); assert.equal(await timeline.commitTurn(k, `g${k}`), true); }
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
    old(1, 1); old(2, 1); old(3, 2);
    assert.equal(await timeline.branchFromTurn('g2'), true, said.join('\n'));
    assert.equal(lastId(), 'g2');
    assert.deepEqual(read('settlement_state.json'), { day: 3 }, 'a file the old commit never held is kept');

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
