'use strict';
// World lines in the open game: the real host, history, checkpoints and accepted-turn guard in a throwaway folder. Only vscode is a stub.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-world-lines-host-'));
const said = [];
let answer;
const say = (kind) => async (text, ...rest) => { said.push(`${kind}: ${text}`); return answer?.(text, rest); };
const anything = () => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => '' : anything()), apply: () => anything(), construct: () => anything() });
const known = {
    workspace: { workspaceFolders: [{ uri: { fsPath: ws, toString: () => `file://${ws}` }, name: 'w', index: 0 }], isTrusted: true, getConfiguration: () => ({ get: (_k, d) => d, update: async () => {} }) },
    window: { showWarningMessage: say('warn'), showErrorMessage: say('error'), showInformationMessage: say('info') },
};
const vscode = new Proxy(known, { get: (t, k) => (k in t ? t[k] : anything()) });
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'vscode' ? vscode : load.call(this, name, ...rest); };
const out = (name) => require(path.join(__dirname, '..', 'out', name));
const sync = out('gameStateSync.js'), host = out('worldLineHost.js'), store = out('worldLineStoreCore.js'), checkpoints = out('checkpointHandlers.js'), guard = out('acceptedTurnReplayGuard.js');
const mods = out('mods/modActivationGateHost.js');
const { buildGmPromptContext } = out('gmPromptBuilder.js');
const bridge = out('gmBridgeRunner.js'), { createDeterministicWorkspaceMutationGate } = out('deterministicWorkspaceMutationGate.js');
Module._load = load;
let resets = 0;
const reset = bridge.resetGmBridgeSessions;
bridge.resetGmBridgeSessions = () => { resets += 1; reset(); };

const file = (name) => path.join(ws, name);
const write = (name, value) => { fs.mkdirSync(path.dirname(file(name)), { recursive: true }); fs.writeFileSync(file(name), typeof value === 'string' ? value : JSON.stringify(value, null, 2)); };
const read = (name) => JSON.parse(fs.readFileSync(file(name), 'utf8'));
const posted = [], logged = [];
let onPost;
const panel = { webview: { postMessage: (m) => { posted.push(m); onPost?.(m); }, asWebviewUri: (u) => u } };
const gate = createDeterministicWorkspaceMutationGate();
let recording = Promise.resolve();
sync.initGameStateSync({ getPanel: () => panel, getGameStatePath: () => file('game_state.json'), getWorkspacePath: () => ws, getSkillDir: () => undefined, getHistoryPath: () => file('game_history.json'),
    processProfileUpdates() {}, maybeSuggestArchive() {}, appendGmBridgeLog() {}, onHistoryGrown: () => { recording = host.recordReply(); } });
checkpoints.initCheckpointHandlers({ getPanel: () => panel, isGameOverActive: () => false, mutationGate: gate });
host.initWorldLines({ gate, post: (m) => posted.push(m), log: (l) => logged.push(l) });

let extra = {};
// Replies are long enough to be looked up as memories.
const REST = 'そのあと、しばらく誰も口を開かなかった。遠くで波の音がして、灯りがひとつ、またひとつと消えていった。';
const entries = () => read('game_state.json').entries.map(e => ({ ...e, content: e.content.replace(REST, '') })), ids = () => entries().map(e => e.id);
async function turn(k, words, reply, more = {}) {
    const now = fs.existsSync(file('game_state.json')) ? read('game_state.json').entries : [];
    write('game_state.json', { schemaVersion: 2, ...extra, entries: [...now, { id: `u${k}`, role: 'user', sender: 'P', content: words, ...more }, { id: `g${k}`, role: 'gm', sender: 'GM', content: reply + REST }] });
    await sync.sendCurrentState(); await recording;
}
const last = (type) => posted.filter(m => m.type === type).at(-1);
// Set-aside replies are told apart by the millisecond; no player starts the next change within the same one.
const act = async (action, more = {}) => { posted.length = 0; for (const now = Date.now(); Date.now() === now;) await new Promise(setImmediate); await host.handleWorldLines({ type: 'worldLines', action, ...more }); return last('worldLinesError')?.error; };
const view = async () => { assert.equal(await act('view'), undefined); return last('worldLinesView'); };
const current = () => store.loadIndex(ws).current;

(async () => {
    // Nothing yet: the screen stays quiet.
    await host.handleWorldLines({ type: 'worldLines', action: 'view' });
    assert.equal(posted.length, 0);

    await turn(1, '港を歩く', '朝の港。');
    await turn(2, '王国に残る', '城門が閉じる。');
    extra = { narrativeMemory: { format: 1, records: [] } };
    // A trade the player is being asked to confirm holds an authorization. Keeping a turn must not make it stale.
    const trade = await mods.acquireModCanonicalAuthorization(ws);
    await turn(3, '城へ行く', '城の中。');
    assert.ok(mods.isModCanonicalAuthorizationCurrent(trade), 'keeping a turn asks for no new authorization');
    assert.equal(store.lastReply(store.messagesOf(store.turnReader(ws, store.readTurn(ws, store.loadIndex(ws).lines[0].tip)))).id, 'g3', 'and it was kept');
    const origin = current();
    assert.equal(store.loadIndex(ws).lines.length, 1);

    // ── Another story from the first reply. The player's own line leads to the reply before it. ──
    resets = 0;
    assert.equal(await act('fork', { entryId: 'u2' }), undefined, logged.join('\n'));
    assert.deepEqual(ids(), ['u1', 'g1']);
    assert.deepEqual(sync.getGameEntryHistory().map(e => e.id), ['u1', 'g1'], 'memory holds this story only');
    assert.deepEqual(last('gameStateUpdate')?.state.entries.map(e => e.id), ['u1', 'g1'], 'and so does the screen');
    assert.ok(last('worldLineStarted')); assert.ok(resets >= 1, 'the GM does not go on with the other story');
    assert.equal(read('game_state.json').narrativeMemory, undefined);
    assert.equal(guard.getAcceptedTurnRestoreRepairLatchOutcome(ws), undefined);
    await turn(2, '反乱軍に加わる', '地下の灯り。');
    const rebel = current();
    assert.notEqual(rebel, origin);

    let seen = await view();
    assert.equal(seen.lines.length, 2);
    const [a, b] = seen.lines;
    assert.deepEqual([a.id, a.current, b.id, b.current, b.name, b.from, b.start], [origin, false, rebel, true, '反乱軍に加わる', origin, 1]);
    assert.equal(seen.forks[0].entryId, 'g1');

    // Read the other story without going there. IDs are the same in both; the words are not.
    await act('read', { line: origin, entryId: 'g2' });
    assert.match(JSON.stringify(last('worldLineTalk').lines), /城門が閉じる/); assert.equal(last('worldLineTalk').canFork, true);
    await act('read', { line: rebel, entryId: 'g2' });
    assert.match(JSON.stringify(last('worldLineTalk').lines), /地下の灯り/);
    await act('compare', { line: origin, other: rebel });
    assert.match(JSON.stringify(last('worldLinesCompared').rows), /王国に残る.*反乱軍に加わる/);

    // ── What the GM is sent: this story, and nothing of the other ──
    let prompt = buildGmPromptContext('城門と地下のことを思い出す');
    assert.match(prompt, /地下の灯り/); assert.doesNotMatch(prompt, /城門が閉じる|城の中|王国に残る|worldline/i);

    // ── Back, and there again ──
    assert.equal(await act('switch', { line: origin }), undefined);
    prompt = buildGmPromptContext('城門と地下のことを思い出す');
    assert.match(prompt, /城門が閉じる/); assert.doesNotMatch(prompt, /地下の灯り|反乱軍に加わる/);
    assert.deepEqual(entries().map(e => e.content), ['港を歩く', '朝の港。', '王国に残る', '城門が閉じる。', '城へ行く', '城の中。']);
    assert.ok(read('game_state.json').narrativeMemory);
    assert.equal(await act('switch', { line: rebel }), undefined);
    assert.equal(entries().at(-1).content, '地下の灯り。');

    // A story that nobody said a word in leaves nothing behind.
    await act('fork', { entryId: 'g1' });
    assert.equal(store.loadIndex(ws).lines.length, 3);
    await act('switch', { line: rebel });
    assert.equal(store.loadIndex(ws).lines.length, 2);
    // From a point of the line that is not being played.
    assert.equal(await act('fork', { entryId: 'g2', line: origin }), undefined);
    assert.equal(entries().at(-1).content, '城門が閉じる。');
    await turn(3, 'ふたりで逃げる', '船の上。');
    const away = current();
    seen = await view();
    assert.equal(seen.lines.find(l => l.id === away).from, origin);

    // ── Names, notes, putting away, deleting ──
    const quote = await mods.acquireModCanonicalAuthorization(ws);
    await act('name', { line: away, name: ' <b>船\nの</b> ', note: 'x'.repeat(500) });
    let line = last('worldLinesView').lines.find(l => l.id === away);
    assert.ok(mods.isModCanonicalAuthorizationCurrent(quote));
    assert.equal(line.name, '<b>船 の</b>'); assert.equal(line.note.length, 200);
    await act('forkName', { turn: 1, entryId: 'g1', name: '裏切りの夜' });
    assert.equal(last('worldLinesView').forks.find(f => f.entryId === 'g1').name, '裏切りの夜');
    assert.ok(await act('hide', { line: away }), 'not the one being played');
    await act('hide', { line: rebel });
    line = last('worldLinesView').lines.find(l => l.id === rebel);
    assert.equal(line.hidden, true); assert.equal(line.now, undefined);
    answer = () => undefined;
    await act('remove', { line: rebel }); assert.equal(store.loadIndex(ws).lines.length, 3, 'only after a yes');
    await act('show', { line: rebel });

    // ── Not while a reply is awaited ──
    await gate.run(ws, { actionKind: 'gm_turn', requestId: 'r' }, async () => {
        const before = fs.readFileSync(file('game_state.json'), 'utf8');
        assert.ok(await act('switch', { line: origin })); assert.ok(await act('fork', { entryId: 'g1' }));
        assert.equal(fs.readFileSync(file('game_state.json'), 'utf8'), before); assert.equal(current(), away);
        assert.equal(await act('view'), undefined, 'looking is always possible');
    });

    // ── A checkpoint of another line does not write over this one ──
    await act('switch', { line: rebel });
    await checkpoints.handleSaveCheckpoint('地下');
    const cp = read(path.join('.text-adventure/checkpoints', fs.readdirSync(file('.text-adventure/checkpoints')).find(f => f.startsWith('cp-')))).meta;
    assert.equal(cp.worldLine, rebel);
    assert.equal(host.checkpointFromOtherLine(cp.id), false);
    await turn(3, '夜明けを待つ', '夜明け。');
    await act('switch', { line: away });
    assert.equal(host.checkpointFromOtherLine(cp.id), true);
    const count = store.loadIndex(ws).lines.length, untouched = fs.readFileSync(file('game_state.json'), 'utf8');
    assert.equal(await host.restoreCheckpointInItsLine(cp.id), true, said.join('\n'));
    assert.equal(store.loadIndex(ws).lines.length, count + 1); assert.equal(entries().at(-1).content, '地下の灯り。');
    await act('switch', { line: away });
    assert.deepEqual(JSON.parse(fs.readFileSync(file('game_state.json'), 'utf8')).entries, JSON.parse(untouched).entries);
    await act('switch', { line: rebel });
    assert.equal(entries().at(-1).content, '夜明け。', 'neither is the line it came from');
    // In its own line it is as ever.
    assert.equal(await host.restoreCheckpointInItsLine(cp.id), true);
    assert.equal(current(), rebel); assert.equal(entries().at(-1).content, '地下の灯り。');

    // ── A file that cannot be written: the present story stays, and play goes on ──
    const rename = fs.renameSync, before = entries();
    fs.renameSync = (from, to) => { if (path.basename(String(to)) === 'game_state.json' && fs.readFileSync(from, 'utf8').includes('城の中')) throw Object.assign(new Error('locked'), { code: 'EISDIR' }); return rename(from, to); };
    try { assert.ok(await act('switch', { line: origin })); } finally { fs.renameSync = rename; }
    assert.deepEqual(entries(), before); assert.equal(current(), rebel);
    assert.equal(guard.getAcceptedTurnRestoreRepairLatchOutcome(ws), undefined, 'no repair is asked for when nothing is broken');

    // The last reply still fits its replay epoch, so the next one is accepted.
    const result = (id, words) => write('turn_result.json', { schemaVersion: 1, turnId: id, narration: words, entries: [{ id, role: 'gm', sender: 'GM', content: words }], options: [] });
    const answered = async () => { const r = await sync.processTurnResultFileAtForTests(file('turn_result.json')); await sync.sendCurrentState(); await recording; return r; };
    const lock = (blocked) => { fs.renameSync = (from, to) => { if (path.basename(String(to)) === 'game_state.json' && blocked(from)) throw Object.assign(new Error('locked'), { code: 'EISDIR' }); return rename(from, to); }; };
    result('r1', '鐘が鳴る。');
    let outcome = await answered();
    assert.equal(outcome.accepted, true, JSON.stringify(outcome)); assert.equal(entries().at(-1).content, '鐘が鳴る。');
    lock(from => fs.readFileSync(from, 'utf8').includes('城の中'));
    try { assert.ok(await act('switch', { line: origin })); } finally { fs.renameSync = rename; }
    // A reply that was waiting when the change failed is not lost.
    result('r2', '鐘がやむ。');
    lock(from => fs.readFileSync(from, 'utf8').includes('城の中'));
    try { assert.ok(await act('switch', { line: origin })); } finally { fs.renameSync = rename; }
    await sync.sendCurrentState(); await recording;
    assert.equal(entries().at(-1).content, '鐘がやむ。', logged.join('\n'));

    // ── Not even the old story could be put back: the change is finished at the next start, past its own mark ──
    lock(() => true); const remove = fs.rmSync;
    fs.rmSync = (name, ...rest) => { if (path.basename(String(name)) === 'pending.json') throw new Error('locked'); return remove(name, ...rest); };
    try { assert.ok(await act('switch', { line: origin })); } finally { fs.renameSync = rename; fs.rmSync = remove; }
    assert.ok(store.readPending(ws)); assert.ok(guard.getAcceptedTurnRestoreRepairLatchOutcome(ws), 'no reply is accepted meanwhile');
    // Failing again changes nothing about that.
    lock(() => true);
    try { assert.equal(await host.finishWorldLineChange(), false); } finally { fs.renameSync = rename; }
    assert.ok(store.readPending(ws)); assert.ok(guard.getAcceptedTurnRestoreRepairLatchOutcome(ws));
    assert.equal(await host.finishWorldLineChange(), true, logged.join('\n'));
    assert.equal(guard.getAcceptedTurnRestoreRepairLatchOutcome(ws), undefined); assert.equal(store.readPending(ws), undefined);
    assert.equal(current(), origin); assert.equal(entries().at(-1).content, '城の中。');

    // ── A prompt was copied for a GM outside, and the line was left before its reply came ──
    await act('switch', { line: rebel });
    store.notePrompt(ws);
    await act('switch', { line: origin });
    const before2 = fs.readFileSync(file('game_state.json'), 'utf8');
    result('r3', '地下の扉が開く。');
    outcome = await answered();
    assert.equal(outcome.accepted, false); assert.equal(fs.readFileSync(file('game_state.json'), 'utf8'), before2, 'it does not enter this story');
    assert.ok(!fs.existsSync(file('turn_result.json'))); assert.ok(said.at(-1).startsWith('warn'));
    // Handed in again it is still the other story's, unless the player says otherwise.
    result('r3', '地下の扉が開く。');
    assert.equal((await answered()).accepted, false); assert.equal(fs.readFileSync(file('game_state.json'), 'utf8'), before2);
    answer = (_text, [use]) => use;
    result('r3b', '城の猫。'); assert.equal((await answered()).accepted, false);
    for (let i = 0; i < 100 && entries().at(-1).content !== '城の猫。'; i += 1) await new Promise(r => setTimeout(r, 20));
    answer = undefined;
    assert.equal(entries().at(-1).content, '城の猫。', 'the player can let it in');
    await sync.sendCurrentState(); await recording;
    // Back in the line it was asked for in, it is welcome.
    store.notePrompt(ws);
    await act('switch', { line: rebel }); await act('switch', { line: origin });
    result('r4', '城の鐘。');
    outcome = await answered();
    assert.equal(outcome.accepted, true, JSON.stringify(outcome)); assert.equal(entries().at(-1).content, '城の鐘。');
    assert.equal(store.isStrayReply(ws), false); assert.ok(!fs.existsSync(file('.text-adventure/worldlines/prompt.json')), 'answered');
    await act('switch', { line: rebel });

    // ── Cut off half way: finished at the next start ──
    const now = store.recordNow(ws, store.loadIndex(ws).lines[0].campaign), target = store.loadIndex(ws).lines.find(l => l.id === origin);
    write('.text-adventure/worldlines/pending.json', { from: now.turn.id, to: target.tip, line: origin });
    write('game_history.json', '[]');
    assert.ok(await act('fork', { entryId: 'g1' }), 'nothing else until then');
    assert.equal(await host.finishWorldLineChange(), true, logged.join('\n'));
    assert.equal(current(), origin); assert.equal(entries().at(-1).content, '城の鐘。'); assert.equal(read('game_history.json').length, 8);
    assert.equal(await host.finishWorldLineChange(), true);

    // ── A line played with other MODs is not opened ──
    const index = store.loadIndex(ws), other = index.lines.find(l => l.id === rebel), files = store.turnFiles(ws, store.readTurn(ws, other.tip));
    other.tip = store.importTurn(ws, files, 'other-mods').id; store.saveIndex(ws, index);
    assert.ok(await act('switch', { line: rebel })); assert.equal(current(), origin);

    // ── Turns from before world lines ──
    fs.renameSync(file('.text-adventure/worldlines'), file('old-lines'));
    await act('view');
    // The words could be taken back only in part: the whole story is put back, and no half line is left over.
    const whole = entries(), first = current();
    lock(from => !fs.readFileSync(from, 'utf8').includes('城の中'));
    try { assert.ok(await act('fork', { entryId: 'g1' })); } finally { fs.renameSync = rename; }
    assert.deepEqual(entries(), whole); assert.equal(read('game_history.json').length, 8); assert.equal(sync.getGameEntryHistory().length, 8);
    assert.equal(current(), first); assert.equal(store.loadIndex(ws).lines.length, 1);
    assert.equal(guard.getAcceptedTurnRestoreRepairLatchOutcome(ws), undefined, logged.join('\n'));
    // A reply that was waiting belongs to the story that came back, and goes on with it.
    const outside = '外からの返事。', offers = () => said.filter(s => s.includes('別に取って') || s.includes('set aside')).length, sofar = offers();
    result('w1', outside);
    lock(from => !fs.readFileSync(from, 'utf8').includes('城の中'));
    try { assert.ok(await act('fork', { entryId: 'g1' })); } finally { fs.renameSync = rename; }
    assert.equal(offers(), sofar, 'nothing to ask: ' + said.slice(-3).join('\n'));
    // No watcher has to notice the file for that.
    await sync.sendCurrentState(); await recording;
    assert.equal(entries().at(-1).content, outside, logged.slice(-3).join('\n'));
    // The same file is no news once it was accepted.
    assert.ok(fs.existsSync(file('turn_result.json')));
    lock(from => !fs.readFileSync(from, 'utf8').includes('城の中'));
    try { assert.ok(await act('fork', { entryId: 'g1' })); } finally { fs.renameSync = rename; }
    assert.ok(!fs.existsSync(file('turn_result.json'))); assert.equal(entries().filter(e => e.content === outside).length, 1);
    // One that comes while the new story is still being put in place waits, and does not get lost in it.
    let early;
    onPost = (m) => { if (!early && m.type === 'gameStateUpdate' && store.isBeingChanged(ws)) { result('w2', '遅れてきた返事。'); early = sync.processTurnResultFileAtForTests(file('turn_result.json')); } };
    try { assert.equal(await act('fork', { entryId: 'g1' }), undefined, logged.join('\n') + said.join('\n')); } finally { onPost = undefined; }
    assert.ok(early); assert.equal((await early).accepted, false);
    assert.deepEqual(ids(), ['u1', 'g1']); assert.equal(store.loadIndex(ws).lines.length, 2);
    assert.equal(offers(), sofar + 1, 'the player is asked'); assert.ok(!fs.existsSync(file('turn_result.json')));
    // Nor one that comes when the files are changed and only the screen is still to be told.
    const aside = store.loadIndex(ws).lines[1].id; early = undefined;
    onPost = (m) => { if (!early && m.type === 'gameStateUpdate' && !store.readPending(ws)) { result('w2b', '間の悪い返事。'); early = sync.processTurnResultFileAtForTests(file('turn_result.json')); } };
    try { await act('switch', { line: store.loadIndex(ws).lines[0].id }); } finally { onPost = undefined; }
    assert.equal((await early).accepted, false); assert.notEqual(entries().at(-1).content, '間の悪い返事。');
    assert.equal(offers(), sofar + 2, 'the player is asked'); assert.ok(!fs.existsSync(file('turn_result.json')));
    // Another change that is asked for in that moment is refused, and leaves the reply alone.
    assert.equal(await act('fork', { entryId: 'g1' }), undefined);
    let second2; const wrong = '人違いの返事。';
    onPost = (m) => { if (!second2 && m.type === 'gameStateUpdate' && !store.readPending(ws)) { result('w2d', wrong);
        second2 = Promise.all([host.handleWorldLines({ type: 'worldLines', action: 'switch', line: store.loadIndex(ws).lines[0].id }), host.finishWorldLineChange()]); } };
    try { await act('switch', { line: store.loadIndex(ws).lines[0].id }); } finally { onPost = undefined; }
    await second2; await sync.sendCurrentState(); await recording;
    assert.ok(!entries().some(e => e.content === wrong)); assert.equal(offers(), sofar + 3); assert.equal(store.readLeaving(ws), undefined);
    // Cut off by a version that left no note.
    assert.equal(await act('fork', { entryId: 'g1' }), undefined); await turn(2, '岬へ行く', '岬。');
    const cut = store.recordNow(ws, store.loadIndex(ws).lines[0].campaign), first3 = store.loadIndex(ws).lines[0];
    result('w2e', '昔の版の返事。'); guard.quarantineRetainedTurnResult(ws, 'world-line-change'); await new Promise(r => setTimeout(r, 20));
    write('.text-adventure/worldlines/pending.json', { from: cut.turn.id, to: first3.tip, line: first3.id });
    assert.equal(await host.finishWorldLineChange(), true); assert.equal(current(), first3.id); assert.equal(offers(), sofar + 4);
    sync.forgetStoryInMemory(); sync.replaceHistoryFromDisk(); await act('remove', { line: cut.line.id });
    // The game was closed after the change was made, but before anybody looked for a reply.
    const leaving = store.noteLeaving(ws);
    result('w2c', '閉じる前の返事。'); guard.quarantineRetainedTurnResult(ws, 'world-line-change');
    write('.text-adventure/worldlines/leaving.json', { ...leaving, line: aside });
    assert.equal(await host.finishWorldLineChange(), true); assert.equal(offers(), sofar + 5, 'the player is asked at the next start');
    assert.equal(store.readLeaving(ws), undefined);
    assert.equal(await host.finishWorldLineChange(), true); assert.equal(offers(), sofar + 5, 'once');
    // The same on a plain change of lines, and the player lets it in.
    assert.equal(await act('fork', { entryId: 'g1' }), undefined);
    result('w3', '岬の返事。');
    answer = (_text, [use]) => use;
    await act('switch', { line: store.loadIndex(ws).lines[0].id });
    for (let i = 0; i < 100 && entries().at(-1).content !== '岬の返事。'; i += 1) await new Promise(r => setTimeout(r, 20));
    answer = undefined;
    assert.equal(offers(), sofar + 6); assert.equal(entries().at(-1).content, '岬の返事。'); assert.equal(entries().length, 10);
    await sync.sendCurrentState(); await recording;

    // ── A chat outside still knows what was taken back ──
    const copied = async () => { await bridge.fallbackToClipboard('先へ進む', 'clipboard'); return /新しい|new AI chat/.test(said.at(-1)); };
    assert.equal(await copied(), false); assert.equal(await copied(), false);
    await checkpoints.handleUndoLastTurn();
    assert.equal(await copied(), true, said.at(-1)); assert.equal(await copied(), false, 'said once');
    await act('switch', { line: store.loadIndex(ws).lines[0].id }); assert.equal(await copied(), false, 'nothing was left');
    store.forgetPrompt(ws);
    // A simulated world cannot be taken back without a record: refused, nothing changed, no line left over.
    write('world_state.json', { day: 4 });
    const lines = store.loadIndex(ws).lines.length, size = entries().length;
    assert.ok(await act('fork', { entryId: 'g1' }));
    assert.equal(entries().length, size); assert.equal(store.loadIndex(ws).lines.length, lines);
    await act('read', { line: current(), entryId: 'g1' }); assert.equal(last('worldLineTalk').canFork, false);

    // ── What Git Timeline had is taken over once, and named after where it parts ──
    fs.renameSync(file('.text-adventure/worldlines'), file('older-lines'));
    fs.rmSync(file('world_state.json'));
    const { execFileSync } = require('node:child_process');
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', ...args], { cwd: ws, env: { ...process.env, GIT_CONFIG_GLOBAL: file('none'), GIT_CONFIG_NOSYSTEM: '1' }, encoding: 'utf8' });
    const commit = () => { git('add', 'game_state.json', 'game_history.json'); git('commit', '-qm', 'Turn 1', '-m', 'LoreRelay-Timeline: 2'); };
    git('init', '-q', '-b', 'master'); commit();
    git('checkout', '-q', '-b', 'timeline/turn_1_1');
    const all = read('game_state.json').entries, side = [...all.slice(0, 2), { ...all[2], content: '北へ逃げる' }, { ...all[3], content: '雪の道。' }];
    write('game_state.json', { schemaVersion: 2, entries: side }); write('game_history.json', side); commit();
    sync.forgetStoryInMemory();
    seen = await view();
    assert.deepEqual(seen.lines.map(l => [l.name, l.current, Boolean(l.from)]), [['はじまりの話', false, false], ['北へ逃げる', true, true]].map(([n, ...r], i) => [i ? n : seen.lines[0].name, ...r]));
    assert.equal(store.loadIndex(ws).lines[0].origin, true);
    assert.equal((await view()).lines.length, 2, 'only once');
    assert.equal(await act('switch', { line: seen.lines[0].id }), undefined);
    assert.deepEqual(read('game_state.json').entries.map(e => e.content), all.map(e => e.content), 'the first story can be reached again');
    assert.equal(git('rev-parse', '--abbrev-ref', 'HEAD').trim(), 'timeline/turn_1_1', 'Git is left alone');

    // Whatever the screen sends, only known lines and IDs are used.
    for (const bad of [{ action: 'switch', line: '../x' }, { action: 'fork', entryId: '../../x' }, { action: 'read', line: 'w_a_00000000', entryId: 'g1' }, { action: 'format' }, { action: 'compare', line: current() }]) {
        await host.handleWorldLines({ type: 'worldLines', ...bad });
    }
    assert.equal(entries().length, size);

    // ── Whatever fails, and wherever it is cut off: one whole story is there, no line is half filled, and the next reply is accepted ──
    for (const f of ['.git', 'old-lines', 'older-lines', '.text-adventure/worldlines', '.text-adventure/checkpoints']) fs.rmSync(file(f), { recursive: true, force: true, maxRetries: 5 });
    await act('view');
    const main = current();
    // The reply that was waiting may have joined the story it was meant for.
    const known = (list) => list.map(e => e.id).filter(id => !id.startsWith('waiting'));
    const story = () => JSON.stringify([known(entries()), known(read('game_history.json')), known(sync.getGameEntryHistory())]);
    const tale = (list) => JSON.stringify([list, list, list]);
    assert.equal(await act('fork', { entryId: 'g2' }), undefined, logged.join('\n'));
    const second = current(); await turn(9, '塔に登る', '塔の上。');
    await checkpoints.handleSaveCheckpoint('塔');
    const tower = read(path.join('.text-adventure/checkpoints', fs.readdirSync(file('.text-adventure/checkpoints')).filter(f => f.startsWith('cp-')).find(f => read(path.join('.text-adventure/checkpoints', f)).meta.worldLine === second))).meta.id;
    await act('switch', { line: main });
    // A GM outside has just answered.
    const WAIT = '待っていた返事。';
    result('waiting', WAIT);
    const replies = () => [file('turn_result.json'), ...guard.listQuarantinedTurnResults(ws)].filter(f => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes(WAIT));
    const saved = store.loadIndex(ws), quiet = { error: console.error, warn: console.warn };
    const jobs = { switch: () => act('switch', { line: second }), fork: () => act('fork', { entryId: 'g1' }), checkpoint: () => host.restoreCheckpointInItsLine(tower) };
    const ends = { switch: tale(['u1', 'g1', 'u2', 'g2', 'u9', 'g9']), checkpoint: tale(['u1', 'g1', 'u2', 'g2', 'u9', 'g9']), fork: tale(['u1', 'g1']) };
    const real = { renameSync: fs.renameSync, writeFileSync: fs.writeFileSync, rmSync: fs.rmSync, unlinkSync: fs.unlinkSync };
    const start = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-world-lines-start-')); fs.cpSync(ws, start, { recursive: true });
    // Every third step; all of them with LORERELAY_ALL_FAULTS=1 (about a minute).
    const step = process.env.LORERELAY_ALL_FAULTS === '1' ? 1 : 3;
    let tried = 0, back = 0, offered = offers();
    const began = Date.now();
    try {
        console.error = console.warn = () => {};
        for (const [name, job] of Object.entries(jobs)) for (const forGood of [false, true]) {
            for (let n = 1, hit = true; hit; n += step) {
                for (const f of fs.readdirSync(ws)) real.rmSync(file(f), { recursive: true, force: true });
                fs.cpSync(start, ws, { recursive: true });
                guard.resetAcceptedTurnReplayGuardForTests(); sync.forgetStoryInMemory(); sync.replaceHistoryFromDisk();
                const left = story();
                let calls = 0; hit = false; offered = offers();
                for (const k of Object.keys(real)) fs[k] = (...args) => {
                    if (!String(args[0]).startsWith(ws)) return real[k](...args);
                    calls += 1;
                    if (calls === n || (forGood && calls > n)) { hit = true; throw Object.assign(new Error('fault'), { code: 'EFAULT' }); }
                    return real[k](...args);
                };
                try { await job().catch(() => undefined); await recording; } finally { Object.assign(fs, real); }
                const at = `${name} ${forGood ? 'cut off' : 'fault'} ${n}`;
                assert.equal(replies().length, 1, at + ' the reply that was waiting');
                assert.equal(await host.finishWorldLineChange(), true, at + logged.slice(-3).join('\n'));
                sync.forgetStoryInMemory(); sync.replaceHistoryFromDisk();
                const now = story(), index = store.loadIndex(ws);
                assert.ok(now === left || now === ends[name], `${at}: ${now}`);
                assert.equal(guard.getAcceptedTurnRestoreRepairLatchOutcome(ws), undefined, at); assert.equal(store.readPending(ws), undefined, at);
                assert.equal(index.current === main, now === left, at);
                // Wherever it was cut off: in its own story the reply is there, in another one the player was asked.
                await answered();
                if (now === left) { back += 1; assert.equal(entries().filter(e => e.content === WAIT).length, 1, at + ' handed back ' + logged.slice(-3).join('\n')); }
                else { assert.ok(offers() > offered, at + ' the player is asked'); assert.equal(entries().filter(e => e.content === WAIT).length, 0, at); }
                result(`after${tried}`, '続き。');
                const next = await answered();
                assert.equal(next.accepted, true, at + JSON.stringify(next)); assert.equal(entries().at(-1).content, '続き。', at);
                assert.equal(store.turnReader(ws, store.readTurn(ws, store.loadIndex(ws).lines.find(l => l.id === index.current).tip)).get('game_state.json').includes('続き。'), true, at + ' kept');
                tried += 1;
            }
        }
    } finally { Object.assign(fs, real); Object.assign(console, quiet); real.rmSync(start, { recursive: true, force: true, maxRetries: 5 }); }
    assert.ok(tried > 180 / step && back > 30 / step && saved.lines.length === 2, `${tried} ${back}`);
    console.log('Faults tried:', tried, 'reply handed back:', back, 'in', Math.round((Date.now() - began) / 1000), 's');
    console.log('World lines host: all passed');
    fs.rmSync(ws, { recursive: true, force: true, maxRetries: 5 });
    process.exit(0);
})().catch((e) => { console.error(e, said.slice(-6), logged.slice(-6)); process.exit(1); });
