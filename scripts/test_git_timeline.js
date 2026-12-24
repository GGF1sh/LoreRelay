'use strict';
// The optional copy in Git (off by default since 1.97) with the real git and the real gitManager in a throwaway folder. Only vscode is a stub.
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

    // The commit waits for the reply to reach the history.
    assert.equal(await timeline.commitTurn(3, 'g3'), true, 'nothing new is no failure');
    history = read('game_state.json').entries;
    sync.setGameEntryHistory(history.slice());
    const before = timeline.latestGmTurnId();
    setTimeout(() => write('game_state.json', { schemaVersion: 2, entries: [...history, { id: 'g9', role: 'gm', sender: 'GM', content: 'late' }] }), 200);
    const saved = await timeline.waitForSavedTurn(before);
    assert.equal(saved?.id, 'g9');
    assert.equal(read('game_history.json').at(-1).id, 'g9');
    assert.equal(await timeline.waitForSavedTurn('g9', 2), undefined, 'no new turn, no commit');

    // Going back is no longer Git's work: nothing here changes branches.
    assert.deepEqual(Object.keys(timeline).filter(k => /branch/i.test(k)), []);

    fs.rmSync(ws, { recursive: true, force: true, maxRetries: 5 });
    console.log('Git Timeline: all passed');
    process.exit(0);
})().catch((error) => { console.error(error, said); process.exit(1); });
