// While a connected GM writes, nothing may change the story under it, and nothing may stay locked afterwards.
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..'), read = file => fs.readFileSync(path.join(root, file), 'utf8');
const wait = require('../out/replyWait.js');

// ── The wait itself ──
{
    const told = [], done = [];
    wait.onReplyWait(w => told.push(w));
    wait.whenReplyIsIn(() => done.push('at once'));
    const first = wait.beginReplyWait();
    wait.whenReplyIsIn(() => { throw new Error('one bad write'); });
    wait.whenReplyIsIn(() => done.push('later'));
    assert.deepEqual(done, ['at once']);
    assert.ok(wait.losesTheReply('editEntry'));
    for (const free of ['cancelGmTurn', 'freeInput', 'requestState', 'getGmStatus', 'generateImage', 'saveCharacter', undefined]) assert.ok(!wait.losesTheReply(free), String(free));
    const error = console.error; console.error = () => {};
    wait.endReplyWait();
    console.error = error;
    assert.deepEqual(done, ['at once', 'later'], 'a write that fails does not hold back the next one');
    assert.ok(!wait.losesTheReply('editEntry'));
    const second = wait.beginReplyWait();
    first();
    assert.ok(wait.replyWaiting(), 'the late end of a canceled turn leaves the next wait alone');
    second(); second();
    assert.ok(!wait.replyWaiting());
    assert.deepEqual(told, [true, false, true, false]);
}

// Each name must be a message the page can really send.
for (const type of read('src/replyWait.ts').match(/LOSES_THE_REPLY = new Set\(\[([\s\S]*?)\]\)/)[1].match(/'(\w+)'/g))
    assert.ok(read('src/webviewHandlers.ts').includes(`case ${type}`), type);

// ── The connected turn begins and ends it on every way out ──
(async () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'lorerelay-reply-wait-'));
    fs.writeFileSync(path.join(workspace, 'game_state.json'), '{}');
    let settle, dies = false, outcome = 'newlyAccepted', during;
    class Client {
        async initialize() { if (dies) throw new Error('no login'); return 'ready'; }
        generate() { return new Promise((resolve, reject) => { settle = { resolve, reject }; }); }
        dispose() {}
    }
    const file = path.join(root, 'out/gmConnectionHost.js'), native = require('node:module').createRequire(file), out = {};
    const mocks = {
        vscode: { workspace: { getConfiguration: () => ({ get: (_k, v) => v }), onDidChangeWorkspaceFolders: () => ({}), onDidChangeConfiguration: () => ({}) } },
        './i18n': require('./japanese_i18n_mock'), './codexGmClient': { CodexGmClient: Client }, './grokGmClient': { GrokGmClient: Client },
        './deepSeekGmClient': { DeepSeekGmClient: Client }, './claudeGmClient': { ClaudeGmClient: Client },
        './experience': { onExperienceProfileChanged: () => ({}) }, './checkpointSnapshot': { CHECKPOINT_MUTABLE_LEDGER_FILES: [] },
        './workspacePaths': { getWorkspacePath: () => workspace }, './replyWait': wait,
        './acceptedTurnReplayGuard': { loadExistingAcceptedTurnScope: () => ({}), loadAcceptedTurnLedger: () => ({ records: [] }) },
        './gameStateSync': { submitGmTurnCandidate: async (_w, _c, current) => { during = wait.replyWaiting(); return current() ? { kind: outcome } : { kind: 'stale' }; } },
    };
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), { exports: out, require: id => Object.hasOwn(mocks, id) ? mocks[id] : native(id), console, Buffer }, { filename: file });
    out.initializeGmConnectionHost({ subscriptions: [], globalStorageUri: { fsPath: workspace }, extensionPath: workspace, workspaceState: { get: () => ({ model: 'm' }) } },
        { run: async (_w, _i, fn) => ({ status: 'completed', value: await fn() }) });
    const start = async () => {
        const end = out.runConnectedGmCandidate('p', () => ({ turnId: 't' }), () => {}, undefined, 'grok-acp').then(() => 'kept', () => 'lost');
        await new Promise(setImmediate);
        return end;
    };
    const turn = async finish => { const end = out.runConnectedGmCandidate('p', () => ({ turnId: 't' }), () => {}, undefined, 'grok-acp').then(() => 'kept', () => 'lost');
        await new Promise(setImmediate); const held = wait.replyWaiting(); finish(); return [held, await end, wait.replyWaiting()]; };
    assert.deepEqual(await turn(() => settle.resolve('x')), [true, 'kept', false], 'a reply');
    assert.equal(during, true, 'still held while the reply is saved');
    assert.deepEqual(await turn(() => settle.reject(new Error('timeout'))), [true, 'lost', false], 'a failure or running out of time');
    outcome = 'rejected';
    assert.deepEqual(await turn(() => settle.resolve('x')), [true, 'lost', false], 'a refused reply');
    outcome = 'newlyAccepted';
    // The picture of the last scene is ready while the next reply is written.
    assert.deepEqual(await turn(() => { wait.whenReplyIsIn(() => fs.writeFileSync(path.join(workspace, 'game_state.json'), '{"latestImage":"a.png"}')); settle.resolve('x'); }), [true, 'kept', false], 'a picture');
    assert.match(fs.readFileSync(path.join(workspace, 'game_state.json'), 'utf8'), /a\.png/, 'and the picture is saved after it');
    // The safety stays: a file changed from outside still refuses the reply.
    assert.deepEqual(await turn(() => { fs.writeFileSync(path.join(workspace, 'game_state.json'), '{"x":1}'); settle.resolve('x'); }), [true, 'lost', false]);
    // Canceled, and the GM never answers: free at once.
    void start(); await new Promise(setImmediate);
    out.cancelGmConnection();
    assert.equal(wait.replyWaiting(), false, 'canceling frees the page at once');
    dies = true;
    assert.deepEqual([await start(), wait.replyWaiting()], ['lost', false], 'a GM that cannot start');

    // ── Pictures and their descriptions go through it ──
    for (const name of ['imageGenRunner', 'vlmQueue']) assert.match(read(`src/${name}.ts`), /whenReplyIsIn\(/, name);

    // ── The host turns the request down before anything else sees it ──
    const host = read('src/extension.ts');
    assert.match(host, /async function dispatchGateCheckedWebviewMessage\(message: WebviewMessage\): Promise<void> \{\s*if \(losesTheReply\(message\.type\)\) \{ refuseWhileWriting\(message\.type\); return; \}/);
    assert.match(host, /type: 'replyWait', waiting: replyWaiting\(\)/);
    // A battle that ends by itself writes the save too. Only the command, turned down during a wait, may do so directly.
    assert.match(host, /lifecycle === 'receipt_pending'\) \{[^}]*?whenReplyIsIn\(\(\) => \{\s*try \{\s*applyAllPendingCombatOutcomes\(ws\)/);

    // ── The page ──
    const node = () => ({ classList: { set: new Set(), toggle(c, on) { on ? this.set.add(c) : this.set.delete(c); }, contains(c) { return this.set.has(c); } }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, append() {}, textContent: '', hidden: true });
    const heard = [], ids = { 'story-summary': node(), 'settings-wait': node() }, rows = [node(), node()], sent = [];
    const body = { ...node(), append(n) { ids.note = n; } };
    const page = { T: k => k, vscode: { postMessage: m => sent.push(m) }, setTimeout: () => 1, clearTimeout() {}, addEventListener: (_t, f) => heard.push(f),
        document: { body, createElement: node, getElementById: id => ids[id] ?? null, querySelectorAll: () => rows } };
    page.window = page;
    vm.runInNewContext(read('webview/modules/82f-reply-wait.js'), page);
    const say = data => heard.forEach(f => f({ data }));
    assert.equal(page.replyWaitBlocks(), false);
    say({ type: 'replyWait', waiting: true });
    assert.ok(rows.every(r => r.inert === true) && ids['story-summary'].readOnly === true && ids['settings-wait'].hidden === false && body.classList.contains('reply-wait'));
    assert.equal(page.replyWaitBlocks(), true);
    assert.equal(ids.note.hidden, false); assert.equal(ids.note.textContent, 'webview.replyWait.blocked');
    say({ type: 'replyWait', waiting: false });
    assert.ok(rows.every(r => r.inert === false) && ids['story-summary'].readOnly === false && ids['settings-wait'].hidden === true && !body.classList.contains('reply-wait') && ids.note.hidden === true);
    assert.equal(page.replyWaitBlocks(), false);
    // An edit already open keeps its words: saving asks first, and only then closes the field.
    const saga = read('webview/modules/50-character-saga.js');
    assert.match(saga, /saveBtn\.onclick = \(\) => \{\s*if \(window\.replyWaitBlocks\?\.\(\)\) return;/);
    assert.match(saga, /function startInlineEdit\([^)]*\) \{\s*if \(window\.replyWaitBlocks\?\.\(\)\) return;/);
    assert.match(read('webview/modules/70-game-rules.js'), /function triggerSave\(\) \{\s*if \(!rulesReady \|\| window\.replyWaitBlocks\?\.\(\)\) return;/);
    for (const lang of ['ja', 'en', 'zh-CN', 'zh-TW']) for (const key of ['webview.replyWait.blocked', 'webview.replyWait.settings'])
        assert.ok(JSON.parse(read(`locales/${lang}.json`))[key]?.length > 8, `${lang} ${key}`);
    console.log('reply wait OK');
})().catch(error => { console.error(error); process.exitCode = 1; });
