'use strict';
// Rewind, inline edit, reload and promise recording, driven through the real handlers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');

const out = path.join(__dirname, '..', 'out');
const memoryCore = require(path.join(out, 'narrativeMemoryCore'));
const knowledgeCore = require(path.join(out, 'narrativeKnowledgeCore'));
const { salvageGameStateFromUnknown } = require(path.join(out, 'gameStateSanitize'));
const { pickGameStateForWebview } = require(path.join(out, 'gameStateWebviewSanitizeCore'));

const npcNames = { npc_mina: 'ミナ', npc_ren: 'レン' };
const KEPT = { id: 'ks_1', name: '青い硝子', state: 'kept', shelf: 0, turnId: 'turn-1', quote: 'ミナは頷いた', origin: 'gm' };
const SECRET = '灯台守の手紙をなくした';
const user = (n, content, utterance) => ({ id: `user-${n}`, role: 'user', sender: 'Player', content, ...(utterance ? { utterance } : {}) });
const gm = (n, content) => ({ id: `turn-${n}`, role: 'gm', sender: 'GM', content });
const envelope = (scope, text, targetId) => ({ text, speakerId: 'player', scope, ...(targetId ? { targetId } : {}), participantIds: [], adventureGeneration: '1', branchGeneration: '' });
const promise = (quote, extra = {}) => ({ kind: 'promise', promisedBy: 'player', npcId: 'npc_mina', sourceRole: 'user', content: '風鈴を返す', quote, ...extra });

function accept(state, n, playerEntry, reply, proposals = [], knowledge = [], playerAction = playerEntry.content) {
    state.entries.push(playerEntry, gm(n, reply));
    state.narrativeMemory = memoryCore.appendNarrativeProposals(state, proposals, 'auto', npcNames, `turn-${n}`, playerAction);
    const next = knowledgeCore.applyNarrativeKnowledgeProposals(state, knowledge, 'auto', `turn-${n}`, playerAction);
    if (next) state.narrativeKnowledge = next;
    return state;
}

function threeTurns() {
    const state = { schemaVersion: 2, entries: [], status: {}, options: [] };
    accept(state, 1, user(1, '青い風鈴を返すと約束する'), 'ミナは頷いた。', [promise('青い風鈴を返す')]);
    accept(state, 2, user(2, '[whisper:npc:npc_mina]', envelope('whisper', SECRET, 'npc:npc_mina')), 'ミナ「誰にも言わない」', [], [
        { personId: 'npc:npc_mina', content: SECRET, belief: SECRET, confidence: 'confirmed', channel: 'told', sourceRole: 'user', quote: SECRET },
    ]);
    accept(state, 3, user(3, 'レンに会う'), 'レン「星がきれいだ」', [
        { kind: 'memory', npcId: 'npc_ren', sourceRole: 'gm', content: 'レンと星を見た', quote: '星がきれいだ' },
    ]);
    return state;
}

function harness(state, archived = 0) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-rewind-'));
    const statePath = path.join(root, 'game_state.json');
    fs.writeFileSync(statePath, JSON.stringify(state));
    if (archived) writeChapter(root, state.entries.slice(0, archived));
    let history = JSON.parse(JSON.stringify(state.entries.slice(archived))).map(e => e.role === 'gm' ? { ...e, status: { mood: e.id }, options: [e.id] } : e);
    const posted = [], sent = [];
    const mocks = {
        vscode: { window: { showErrorMessage: m => { throw new Error(m); }, showWarningMessage() {}, showInformationMessage() {} } },
        './i18n': { t: (key, args) => args?.action ? args.action : key },
        './archivePrompt': {}, './skillScriptRunner': {}, './gmPromptBuilder': {},
        './workspacePaths': { getWorkspacePath: () => root, getGameStatePath: () => statePath, getGmProvider: () => 'grok-acp' },
        './gameStateSync': {
            clearTurnResultRawHashAuthorityForEpochChange() {}, getGameEntryHistory: () => history, replaceHistoryFromDisk() {},
            saveHistoryToDisk: () => true, sendCurrentState() {}, setGameEntryHistoryWithSeenIds: next => { history = next; },
        },
        './gmBridgeRunner': { resetGmBridgeSessions() {}, invokeGmBridge: async action => { sent.push(action); return true; } },
        './stateManager': { commitGameState: next => { fs.writeFileSync(statePath, JSON.stringify(next)); return { ok: true }; } },
        './waterNavigationStore': { recoverWaterNavigation() {} },
        './acceptedTurnReplayGuard': { runAcceptedTurnTimelineRestoreTransaction: async (_ws, _reason, fn) => { await fn(); return {}; } },
        './mods/modActivationGateCore': {},
        './mods/modActivationGateHost': { acquireModCanonicalAuthorization: async () => ({ mode: 'unmodded' }), isModCanonicalAuthorizationCurrent: () => true },
        './checkpointSnapshot': { CHECKPOINT_MUTABLE_LEDGER_FILES: [] },
    };
    const realLoad = Module._load;
    Module._load = function (name, parent, isMain) {
        if (name === 'vscode' || (parent?.filename.endsWith('checkpointHandlers.js') && mocks[name])) return mocks[name];
        return realLoad.call(this, name, parent, isMain);
    };
    const file = path.join(out, 'checkpointHandlers.js');
    delete require.cache[require.resolve(file)];
    let handlers;
    try { handlers = require(file); } finally { Module._load = realLoad; }
    handlers.initCheckpointHandlers({ getPanel: () => ({ webview: { postMessage: m => posted.push(m) } }), isGameOverActive: () => false });
    return { root, handlers, posted, sent, history: () => history, read: () => JSON.parse(fs.readFileSync(statePath, 'utf8')), done: () => fs.rmSync(root, { recursive: true, force: true }) };
}
/** Old messages made into a chapter: out of the log, still in the save. */
function writeChapter(root, entries, extra = {}) {
    fs.mkdirSync(path.join(root, 'sagas', 'verbatim'), { recursive: true });
    fs.writeFileSync(path.join(root, 'sagas', 'index.json'), JSON.stringify({ chapters: ['chapter-001'], nextChapter: 2 }));
    fs.writeFileSync(path.join(root, 'sagas', 'chapter-001.json'), JSON.stringify({ id: 'chapter-001', title: '港の朝', content: '港で朝を迎えた。', sourceTurnIds: entries.map(e => e.id), ...extra }));
    fs.writeFileSync(path.join(root, 'sagas', 'verbatim', 'chapter-001.json'), JSON.stringify(entries));
}
const active = state => memoryCore.activeNarrativeRecords(memoryCore.reconcileNarrativeMemory(state.narrativeMemory, state.entries)).map(r => r.content);
const beliefs = state => knowledgeCore.activeBeliefs(knowledgeCore.reconcileNarrativeKnowledge(state.narrativeKnowledge, state.entries)).map(b => b.belief);

async function main() {
    // 1. Undo keeps earlier memories, promises and whispered knowledge, also after the next accepted turn.
    {
        const before = threeTurns(), tie = (id) => ({ a: { id: 'name:a', name: 'a' }, b: { id: 'name:b', name: 'b' }, tie: id, quote: before.entries.find(e => e.id === id).content, turnId: id });
        const h = harness({ ...before, narrativeTies: { version: 1, told: [tie('turn-1'), tie('turn-3')], own: [], hidden: [] } });
        await h.handlers.handleUndoLastTurn();
        const state = h.read();
        assert.deepEqual(state.narrativeTies.told.map(t => t.tie), ['turn-1'], 'a tie goes with the reply that told of it');
        assert.deepEqual(state.entries.map(e => e.id), ['user-1', 'turn-1', 'user-2', 'turn-2'], 'the undone player line goes with its reply');
        assert.equal(state.entries[2].utterance.text, SECRET, 'the envelope of an earlier whisper survives');
        assert.equal('options' in state.entries[1], false, 'history snapshots stay out of state entries');
        assert.deepEqual(state.status, { mood: 'turn-2' }, 'status still comes from the restored turn');
        assert.deepEqual(active(state), ['風鈴を返す'], 'only the undone turn loses its memory');
        assert.deepEqual(beliefs(state), [SECRET]);
        accept(state, 3, user(4, 'トワに会う'), 'トワは笑った。');
        assert.deepEqual(state.narrativeMemory.records.map(r => r.content), ['風鈴を返す'], 'the next turn must not erase them from the save');
        assert.deepEqual(beliefs(state), [SECRET]);
        h.done();
    }
    // A scene of a fight goes alone, also after a line nobody answered.
    {
        const before = threeTurns(), scene = { id: 'scene-1', role: 'gm', sender: 'GM', content: '剣が鳴った。' };
        for (const more of [[], [user(9, '待って')]]) {
            const h = harness({ ...before, entries: [...before.entries, ...more, scene] });
            await h.handlers.handleUndoLastTurn();
            assert.deepEqual(h.read().entries.map(e => e.id), [...before.entries, ...more].map(e => e.id));
            h.done();
        }
    }
    // Back to the reply that began a fight, its moves by button go. One message back, they stay.
    {
        const state = threeTurns(), foes = [{ name: '獣', size: 'strong' }], quick = n => ({ turnId: 'turn-2', quick: true, act: 'harm', grade: 'good', after: { round: n, foes: [7 - n], hero: 6, allies: {}, held: [], slowed: [], rest: {} } });
        state.narrativeFight = { version: 1, fights: [{ id: 'f', turnId: 'turn-2', foes, turns: [quick(1), quick(2)] }] };
        for (const [run, left] of [[h => h.handlers.handleUndoLastTurn(), 2], [h => h.handlers.handleRestoreToTurn('turn-2'), 0]]) {
            const h = harness(state); await run(h);
            assert.equal(h.read().entries.at(-1).id, 'turn-2');
            assert.equal(h.read().narrativeFight.fights[0].turns.length, left);
            h.done();
        }
    }
    // 1-. Undo after old messages became a chapter keeps what they hold, down to an empty log.
    {
        const h = harness(threeTurns(), 4);
        await h.handlers.handleUndoLastTurn();
        assert.deepEqual(h.history(), []);
        assert.deepEqual(h.read().entries.map(e => e.id), ['user-1', 'turn-1', 'user-2', 'turn-2'], 'a chapter is not undone');
        assert.deepEqual(active(h.read()), ['風鈴を返す']);
        assert.deepEqual(beliefs(h.read()), [SECRET]);
        h.done();
        const early = harness(threeTurns(), 2);
        await early.handlers.handleUndoLastTurn();
        assert.deepEqual(early.read().entries.map(e => e.id), ['user-1', 'turn-1', 'user-2', 'turn-2']);
        assert.deepEqual(active(early.read()), ['風鈴を返す']);
        early.done();
        // Chapters of an earlier adventure in this folder use the same IDs. The new messages are not theirs.
        const other = threeTurns(), fresh = harness({ entries: other.entries.slice(0, 2) }, 0);
        writeChapter(fresh.root, other.entries.slice(0, 4).map(e => ({ ...e, content: '前の冒険の' + e.content })));
        await fresh.handlers.handleUndoLastTurn();
        assert.deepEqual([fresh.history(), fresh.read().entries.map(e => e.id)], [[], []], 'the undone turn is gone');
        fresh.done();
    }
    // 1--. Messages of a chapter do not come back into the log as new ones, and a chapter that retells a whisper is not sent.
    {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-chapter-'));
        const statePath = path.join(root, 'game_state.json');
        const state = threeTurns();
        fs.writeFileSync(statePath, JSON.stringify(state));
        writeChapter(root, state.entries.slice(0, 4));
        const noop = new Proxy(function () {}, { get: (_t, k) => k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : noop, apply: () => undefined, construct: () => ({}) });
        const real = new Set(['./checkpoint', './memoryBank', './entryId', './validateGameState', './migrateGameState', './gameStateSanitize', './gameStateWebviewSanitize', 'fs', 'path', 'crypto']);
        const realLoad = Module._load, file = path.join(out, 'gameStateSync.js');
        const posted = [];
        delete require.cache[require.resolve(file)];
        let sync;
        Module._load = function (name, parent, isMain) {
            if (name === 'vscode') return { workspace: { getConfiguration: () => ({ get: (_k, d) => d }) }, window: noop, Uri: noop };
            if (parent?.filename === file) {
                if (name === './workspacePaths') return { getActiveWorkspaceFolder: () => ({ uri: { fsPath: root } }), getGameStatePath: () => statePath, getWorkspacePath: () => root, writeJsonAtomic: (f, v) => fs.writeFileSync(f, JSON.stringify(v)) };
                if (name === './gameRules') return { loadGameRules: () => ({}) };
                if (!real.has(name)) return noop;
            }
            return realLoad.call(this, name, parent, isMain);
        };
        try {
            sync = require(file);
            const panel = { webview: { postMessage: m => { posted.push(m); }, asWebviewUri: u => u } };
            sync.initGameStateSync(new Proxy({ getPanel: () => panel, getGameStatePath: () => statePath }, { get: (t, k) => t[k] ?? (() => undefined) }));
            for (const rest of [state.entries.slice(4), []]) {
                sync.setGameEntryHistoryWithSeenIds(JSON.parse(JSON.stringify(rest)), rest.map(e => e.id));
                await sync.sendCurrentState(0, true);
                assert.deepEqual(sync.getGameEntryHistory().map(e => e.id), ['user-3', 'turn-3'], 'only what is not in a chapter');
            }
            assert.ok(posted.some(m => m.type === 'gameStateUpdate'), 'the state was really processed');
        } finally { Module._load = realLoad; delete require.cache[require.resolve(file)]; }
        const { buildSagaPromptContext } = require(path.join(out, 'memoryBank'));
        assert.equal(buildSagaPromptContext(root), '', 'an old chapter with a whisper in it');
        writeChapter(root, state.entries.slice(0, 4), { openOnly: true });
        assert.match(buildSagaPromptContext(root), /港で朝を迎えた/, 'made without the whisper');
        writeChapter(root, state.entries.slice(0, 2));
        assert.match(buildSagaPromptContext(root), /港で朝を迎えた/, 'nothing private in it');
        const { archivedMessages, archivedEntryTest } = require(path.join(out, 'memoryBank'));
        assert.deepEqual(archivedMessages(root).map(e => e.id), ['user-1', 'turn-1']);
        assert.deepEqual([state.entries[1], { ...state.entries[1], content: '別の話' }, { ...state.entries[1], content: '直した話', editedAt: '2026-12-24' }, state.entries[5]].map(archivedEntryTest(root)), [true, false, true, false]);
        const log = path.join(root, 'game_history.json');
        fs.writeFileSync(log, JSON.stringify([{ ...state.entries[1], content: '新しい冒険' }]));
        assert.equal(buildSagaPromptContext(root), '', 'a chapter of another adventure');
        assert.deepEqual(archivedMessages(root), []);
        fs.unlinkSync(log);
        fs.writeFileSync(path.join(root, 'sagas', 'verbatim', 'chapter-001.json'), '{broken');
        assert.equal(buildSagaPromptContext(root), '', 'nobody can tell what it retells');
        fs.writeFileSync(path.join(root, 'sagas', 'verbatim', 'chapter-001.json'), JSON.stringify([state.entries[2], { ...state.entries[0], id: 'later' }]));
        fs.writeFileSync(path.join(root, 'sagas', 'chapter-002.json'), JSON.stringify({ id: 'chapter-002', title: '返事', content: '返事の章', sourceTurnIds: ['turn-9'] }));
        fs.writeFileSync(path.join(root, 'sagas', 'verbatim', 'chapter-002.json'), JSON.stringify([{ ...state.entries[3], id: 'turn-9' }]));
        fs.writeFileSync(path.join(root, 'sagas', 'index.json'), JSON.stringify({ chapters: ['chapter-001', 'chapter-002'] }));
        assert.equal(buildSagaPromptContext(root), '', 'its first reply answers a whisper of the chapter before');
        const second = path.join(root, 'sagas', 'verbatim', 'chapter-002.json');
        fs.writeFileSync(second, JSON.stringify([{ ...state.entries[3], id: 'turn-8' }, { ...state.entries[0], id: 'user-9' }, { ...state.entries[1], id: 'turn-9' }]));
        assert.equal(buildSagaPromptContext(root), '', 'also when open talk follows');
        fs.writeFileSync(path.join(root, 'sagas', 'verbatim', 'chapter-001.json'), JSON.stringify(state.entries.slice(2, 4)));
        fs.writeFileSync(second, JSON.stringify([{ ...state.entries[0], id: 'user-9' }, { ...state.entries[1], id: 'turn-9' }]));
        assert.match(buildSagaPromptContext(root), /返事の章/, 'an answered whisper hides nothing after it');
        fs.writeFileSync(log, JSON.stringify([{ ...state.entries[1], id: 'quickstart-opening' }]));
        assert.equal(buildSagaPromptContext(root), '', 'an adventure that begins in another way');
        fs.rmSync(root, { recursive: true, force: true });
    }
    // 1a. A visit or a letter is forgotten with the turn that told of it, and only then.
    {
        const visited = threeTurns();
        visited.narrativeInitiative = { version: 1, events: [
            { turnId: 'turn-1', kind: 'talk', topic: 'daily', quote: 'ミナは頷いた' }, { turnId: 'turn-3', kind: 'contact', personId: 'npc:npc_ren', quote: '星がきれいだ' },
        ] };
        visited.narrativeWorld = { version: 1, marks: [{ turnId: 'turn-1', day: 1, area: '港町' }, { turnId: 'turn-3', day: 4, area: '都' }],
            news: [{ id: 'nw_1', turnId: 'turn-3', quote: '星がきれいだ', content: '星が降った', size: 'big', day: 4, area: '都' }] };
        visited.narrativeKeepsakes = { version: 1, items: [KEPT, { ...KEPT, id: 'ks_2', turnId: 'turn-3', quote: '星がきれいだ', shelf: 1 }] };
        const h = harness(visited, 2);
        await h.handlers.handleUndoLastTurn();
        assert.deepEqual(h.read().narrativeInitiative.events.map(e => e.turnId), ['turn-1']);
        assert.deepEqual(h.read().narrativeWorld, { version: 1, marks: [{ turnId: 'turn-1', day: 1, area: '港町' }], news: [] }, 'days and news go with the turn');
        assert.deepEqual(h.read().narrativeKeepsakes, { version: 1, items: [KEPT] }, 'an object goes with the message that told of it');
        h.done();
    }
    // 1a'. Writing the last reply again starts from the days and news before it, and is not refused because of them.
    {
        const travelled = threeTurns();
        travelled.narrativeWorld = { version: 1, marks: [{ turnId: 'turn-1', day: 1, area: '港町' }, { turnId: 'turn-3', day: 4, area: '都' }],
            news: [{ id: 'nw_1', turnId: 'turn-3', quote: '星がきれいだ', content: '星が降った', size: 'big', day: 4, area: '都' }] };
        travelled.narrativeKeepsakes = { version: 1, items: [KEPT, { ...KEPT, id: 'ks_2', turnId: 'turn-3', quote: '星がきれいだ', shelf: 1 }] };
        const h = harness(travelled);
        await h.handlers.handleRegenerateLastTurn();
        assert.deepEqual(h.sent, ['レンに会う']);
        assert.deepEqual(h.read().narrativeKeepsakes.items, [KEPT]);
        assert.deepEqual(h.read().narrativeWorld, { version: 1, marks: [{ turnId: 'turn-1', day: 1, area: '港町' }], news: [] });
        h.done();
    }
    // 1b. An undone whisper leaves no trace, an unanswered line goes with the turn before it, and the first turn can be undone.
    {
        const whispered = threeTurns();
        whispered.entries.splice(4);
        const h = harness(whispered);
        await h.handlers.handleUndoLastTurn();
        assert.deepEqual(h.history().map(e => e.id), ['user-1', 'turn-1']);
        assert.equal(JSON.stringify([h.read(), h.history()]).includes(SECRET), false);
        await h.handlers.handleUndoLastTurn();
        assert.deepEqual(h.read().entries, []);
        assert.deepEqual(active(h.read()), []);
        h.done();
        const waiting = threeTurns();
        waiting.entries.push(user(4, '返事のない発言'));
        const w = harness(waiting);
        await w.handlers.handleUndoLastTurn();
        assert.deepEqual(w.history().map(e => e.id), ['user-1', 'turn-1', 'user-2', 'turn-2', 'user-3', 'turn-3'], 'a failed send does not cost an answered turn');
        w.done();
    }
    // 1f. An empty characters folder, which opening the game leaves behind, does not stop a regeneration. A character does.
    {
        const h = harness(threeTurns());
        fs.mkdirSync(path.join(h.root, 'characters'));
        fs.writeFileSync(path.join(h.root, 'characters', 'x.json'), '{}');
        await h.handlers.handleRegenerateLastTurn();
        assert.equal(h.sent.length, 0);
        assert.equal(h.read().entries.some(e => e.id === 'turn-3'), true);
        fs.unlinkSync(path.join(h.root, 'characters', 'x.json'));
        await h.handlers.handleRegenerateLastTurn();
        assert.equal(h.sent.length, 1);
        assert.equal(h.read().entries.some(e => e.id === 'turn-3'), false);
        h.done();
    }
    // 1e. The note the GM keeps about a character goes back with the turn that wrote it.
    {
        const { recordProfileMemoChanges, rollbackProfileMemos } = require(path.join(out, 'profileMemoJournal'));
        const h = harness(threeTurns());
        const file = path.join(h.root, 'characters', 'dynamic_profiles.json');
        fs.mkdirSync(path.dirname(file));
        const notes = () => JSON.parse(fs.readFileSync(file, 'utf8'));
        const write = (turn, updates) => {
            recordProfileMemoChanges(h.root, turn, updates);
            fs.writeFileSync(file, JSON.stringify({ ...(fs.existsSync(file) ? notes() : {}), ...updates }));
        };
        write('turn-1', { npc_mina: '風鈴の話をした' });
        write('turn-2', { npc_mina: SECRET });
        write('turn-3', { npc_mina: `${SECRET}と改めて聞いた`, npc_ren: '旅人に会った' });
        await h.handlers.handleUndoLastTurn();
        assert.deepEqual(notes(), { npc_mina: SECRET }, 'a note first written in the undone turn is removed');
        await h.handlers.handleUndoLastTurn();
        assert.deepEqual(notes(), { npc_mina: '風鈴の話をした' });
        for (const name of fs.readdirSync(h.root, { recursive: true }).map(String).filter(name => name.endsWith('.json'))) {
            assert.equal(fs.readFileSync(path.join(h.root, name), 'utf8').includes(SECRET), false, name);
        }
        // Turn IDs are reused: the same ID with another text is another turn. A note edited later is not overwritten.
        write('turn-2', { npc_mina: '別の話' });
        rollbackProfileMemos(h.root, [gm(1, 'ミナは頷いた。'), gm(2, '新しい返事')], [gm(1, 'ミナは頷いた。'), gm(2, '古い返事')]);
        assert.deepEqual(notes(), { npc_mina: '風鈴の話をした' });
        fs.writeFileSync(file, JSON.stringify({ npc_mina: '手で直した' }));
        await h.handlers.handleUndoLastTurn();
        assert.deepEqual(notes(), { npc_mina: '手で直した' });
        h.done();
        const { buildMemoryPromptContext } = require(path.join(out, 'memoryBank'));
        const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-note-'));
        fs.mkdirSync(path.join(ws, 'characters'));
        fs.writeFileSync(path.join(ws, 'characters', 'dynamic_profiles.json'), JSON.stringify({ npc_mina: SECRET }));
        assert.match(buildMemoryPromptContext(ws, SECRET), /dynamic_profile\) ---\n\(this character's own knowledge; others present do not know it/);
        fs.rmSync(ws, { recursive: true, force: true });
    }
    // 1f. The note history stays right after archiving, hand edits, branches and refused turns.
    {
        const memo = require(path.join(out, 'profileMemoJournal'));
        const fresh = () => {
            const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-memo-'));
            const file = memo.profileNotesPath(ws);
            fs.mkdirSync(path.dirname(file));
            return { ws, put: value => fs.writeFileSync(file, JSON.stringify({ npc_mina: value })),
                write(turn, value) { memo.recordProfileMemoChanges(ws, turn, { npc_mina: value }); this.put(value); },
                note: () => JSON.parse(fs.readFileSync(file, 'utf8')).npc_mina,
                journal: () => JSON.parse(fs.readFileSync(memo.profileJournalPath(ws), 'utf8')),
                done: () => fs.rmSync(ws, { recursive: true, force: true }) };
        };
        const turns = (...ids) => ids.map(id => gm(id, `reply ${id}`));
        let w = fresh();
        w.write('turn-3', '昔の約束');
        memo.rollbackProfileMemos(w.ws, turns(9, 10), turns(9));
        assert.equal(w.note(), '昔の約束', 'a turn moved into a saga chapter keeps its note');
        memo.forgetArchivedProfileMemos(w.ws, turns(9, 10));
        w.write('turn-3', '新しい話');
        memo.rollbackProfileMemos(w.ws, turns(2, 3), turns(2));
        assert.equal(w.note(), '昔の約束', 'a reused ID undoes only its own change');
        w.done();
        w = fresh();
        w.write('turn-1', '約束');
        memo.rollbackProfileMemos(w.ws, [{ ...gm(1, '直した本文'), editedAt: 'x' }, gm(2, 'b')], [gm(1, '元の本文')]);
        assert.equal(w.note(), '約束', 'a reply corrected by hand is still the same turn');
        w.done();
        w = fresh();
        w.write('turn-1', 'A'); w.write('turn-2', '別の分岐の秘密'); w.write('turn-3', 'C');
        w.put('A');
        w.write('turn-3', 'D');
        memo.rollbackProfileMemos(w.ws, turns(1, 2, 3), turns(1, 2));
        assert.equal(w.note(), 'A', 'another branch never supplies the note');
        w.done();
        w = fresh();
        w.write('turn-1', 'A'); w.write('turn-2', '採用されなかった返事'); w.write('turn-2', 'B');
        memo.rollbackProfileMemos(w.ws, turns(1, 2), turns(1));
        assert.equal(w.note(), 'A', 'a refused reply with the same ID goes too');
        w.done();
        w = fresh();
        for (let n = 1; n <= 405; n++) w.write(`turn-${n}`, `note ${n}`);
        assert.equal(w.journal().length, 400);
        memo.rollbackProfileMemos(w.ws, turns(404, 405), turns(404));
        assert.equal(w.note(), 'note 404');
        w.done();
        // The turn is already accepted when its notes arrive: a wrong shape is skipped and never throws.
        w = fresh();
        w.put('A');
        for (const wrong of [undefined, null, 'text', { npc_mina: 'B' }, [], [null, { characterId: '../x', dynamicProfile: 'B' }, { characterId: 'npc_mina', dynamicProfile: { a: 1 } }]]) {
            memo.applyGmProfileUpdates(w.ws, 'turn-1', wrong);
            assert.equal(w.note(), 'A');
        }
        assert.equal(fs.existsSync(memo.profileJournalPath(w.ws)), false, 'nothing noted, nothing recorded');
        memo.applyGmProfileUpdates(w.ws, 'turn-1', [{ characterId: 'npc_mina', dynamicProfile: 'B' }, { characterId: 'npc_ren', dynamicProfile: 'C' }]);
        assert.deepEqual(JSON.parse(fs.readFileSync(memo.profileNotesPath(w.ws), 'utf8')), { npc_mina: 'B', npc_ren: 'C' });
        memo.rollbackProfileMemos(w.ws, turns(1), []);
        assert.deepEqual(JSON.parse(fs.readFileSync(memo.profileNotesPath(w.ws), 'utf8')), { npc_mina: 'A' });
        for (const damaged of ['null', '[]']) {
            fs.writeFileSync(memo.profileNotesPath(w.ws), damaged);
            memo.applyGmProfileUpdates(w.ws, 'turn-2', [{ characterId: 'npc_mina', dynamicProfile: 'B' }]);
            assert.equal(w.note(), 'B', 'a damaged notes file does not swallow the new note');
        }
        w.done();
        // Git Timeline ignores runtime/. The history must be committed with the notes it belongs to.
        assert.equal(memo.PROFILE_MEMO_JOURNAL_FILE.includes('/runtime/'), false);
        assert.match(fs.readFileSync(path.join(__dirname, '..', 'src', 'gitManager.ts'), 'utf8'), /'characters',\s+PROFILE_MEMO_JOURNAL_FILE,/);
    }
    // 1d. Cancelled sends before the answered one go too, and a hand-written correction of an earlier turn stays.
    {
        const state = threeTurns();
        state.entries.splice(4, 0, user('2b', '[whisper:npc:npc_ren]', envelope('whisper', '取り消した秘密', 'npc:npc_ren')));
        const [first, source, last] = [state.narrativeMemory.records[0], state.entries[1], state.entries.at(-1)];
        const digest = memoryCore.narrativeEvidenceDigest;
        state.narrativeMemory.records.push({ ...first, id: 'nm_hand', kind: 'correction', content: '風鈴は緑', origin: 'player', sourceId: source.id, sourceHash: digest(source), anchorId: last.id, anchorHash: digest(last) });
        const h = harness(state);
        await h.handlers.handleUndoLastTurn();
        assert.deepEqual(h.history().map(e => e.id), ['user-1', 'turn-1', 'user-2', 'turn-2']);
        assert.deepEqual(active(h.read()), ['風鈴を返す', '風鈴は緑']);
        h.done();
    }
    // 1c. Regenerating works in an adventure with memories and resends the whisper as a whisper.
    {
        const whispered = threeTurns();
        whispered.entries.splice(4);
        const h = harness(whispered);
        await h.handlers.handleRegenerateLastTurn();
        assert.deepEqual(h.history().map(e => e.id), ['user-1', 'turn-1', 'user-2'], 'the player line stays for the new reply');
        assert.equal(h.sent.length, 1);
        assert.match(h.sent[0], /^\n\[whisper:npc:npc_mina\]\n/);
        assert.deepEqual(active(h.read()), ['風鈴を返す']);
        h.done();
    }
    // 2. Rewind to the first turn removes later knowledge and its fact text.
    {
        const h = harness(threeTurns());
        await h.handlers.handleRestoreToTurn('turn-1');
        const state = h.read();
        assert.deepEqual(state.entries.map(e => e.id), ['user-1', 'turn-1']);
        assert.deepEqual(active(state), ['風鈴を返す']);
        assert.equal(JSON.stringify(state).includes(SECRET), false, 'an undone secret leaves no fact behind');
        h.done();
    }
    // 3. Editing a private line never writes it to the public label, and its old knowledge goes back to review.
    {
        const h = harness(threeTurns());
        await h.handlers.handleEditEntry('user-2', 'ただの挨拶');
        for (const entry of [h.read().entries.find(e => e.id === 'user-2'), h.history().find(e => e.id === 'user-2')]) {
            assert.equal(entry.content, '[whisper:npc:npc_mina]');
            assert.equal(entry.utterance.text, 'ただの挨拶');
        }
        assert.deepEqual(beliefs(h.read()), [], 'the edited evidence no longer supports the secret');
        await h.handlers.handleEditEntry('user-1', '会釈する');
        assert.equal(h.read().entries[0].content, '会釈する', 'public lines edit as before');
        assert.deepEqual(active(h.read()).includes('風鈴を返す'), false);
        h.done();
    }
    // 4. Editing the evidence of an update must not bring back the version it replaced, even after saving again.
    {
        const state = { entries: [], schemaVersion: 2 };
        accept(state, 1, user(1, '青い風鈴を返すと約束する'), 'ミナは頷いた。', [promise('青い風鈴を返す')]);
        const old = state.narrativeMemory.records[0];
        accept(state, 2, user(2, '風鈴を返した'), 'ミナは風鈴を受け取った。', [promise('風鈴を返した', { targetId: old.id, status: 'fulfilled', content: '返却済み' })]);
        assert.deepEqual(active(state), ['返却済み']);
        state.entries.find(e => e.id === 'user-2').content = '店を出た';
        assert.deepEqual(active(state), []);
        accept(state, 3, user(3, '歩く'), '風が吹いた。');
        const saved = JSON.parse(JSON.stringify(state));
        assert.deepEqual(active(saved), [], 'still hidden after the next save');
        assert.equal(saved.narrativeMemory.records.find(r => r.content === '返却済み').approval, 'pending');
        // A proposal nobody approved yet does not hide the accepted version.
        const review = { entries: [], schemaVersion: 2 };
        accept(review, 1, user(1, '青い風鈴を返すと約束する'), 'ミナは頷いた。', [promise('青い風鈴を返す')]);
        review.entries.push(user(2, '風鈴を返した'), gm(2, 'ミナは受け取った。'));
        review.narrativeMemory = memoryCore.appendNarrativeProposals(review, [promise('風鈴を返した', { targetId: review.narrativeMemory.records[0].id, status: 'fulfilled' })], 'review', npcNames, 'turn-2', '風鈴を返した');
        assert.deepEqual(active(review), ['風鈴を返す']);
        // The same rule for knowledge about one fact.
        const row = (id, anchorId, quote, approval, extra = {}) => ({ id, factId: 'f', personId: 'npc:npc_mina', belief: id, confidence: 'confirmed', channel: 'told', quote, quoteHash: memoryCore.narrativeDigest(quote), anchorId, approval, ...extra });
        const known = { format: 1, facts: [], beliefs: [row('old', 'turn-1', '古い', 'accepted'), row('new', 'turn-2', '新しい', 'accepted')], utterances: [] };
        const changed = knowledgeCore.reconcileNarrativeKnowledge(known, [gm(1, '古い話'), gm(2, '書き換えた話')]);
        assert.deepEqual(knowledgeCore.activeBeliefs(changed), []);
        assert.deepEqual(knowledgeCore.activeBeliefs(knowledgeCore.readNarrativeKnowledge(JSON.parse(JSON.stringify(changed))).knowledge), []);
    }
    // 5. Player promises are recorded from option buttons, notes, companion lines and whispers.
    {
        const line = '青い風鈴を返すと約束する', quote = '青い風鈴を返す';
        const count = (entry, action, extra) => {
            const state = accept({ entries: [], schemaVersion: 2 }, 1, entry, 'ミナは頷いた。', [promise(quote, extra)], [], action);
            return state.narrativeMemory.records.length;
        };
        assert.equal(count(user(1, `1. ${line}`), line), 1, 'option button');
        assert.equal(count(user(1, line), `[Author's Note: 静かに]\n${line}`), 1, 'author note');
        assert.equal(count(user(1, line), `${line}\n\n(AI Companions React):\n[レン]: "いいね"`), 1, 'companion lines');
        const whisper = user(1, '[whisper:npc:npc_mina]', envelope('whisper', line, 'npc:npc_mina'));
        assert.equal(count(whisper, `[whisper:npc:npc_mina]\n${line}`), 1, 'whisper');
        assert.equal(count(whisper, line, { npcId: 'npc_ren' }), 0, 'a whisper to Mina cannot become a memory of Ren');
        for (const scope of ['thought', 'covert', 'direction']) {
            assert.equal(count(user(1, `[${scope}]`, envelope(scope, line)), line), 0, `${scope} is not a promise to anyone`);
        }
        assert.equal(count(user(1, line), ''), 1, 'a bridge that reports no action still has the line before the reply');
        assert.equal(count(user(1, line), '港へ移動する'), 0, 'a reply to another action is not evidence');
        assert.equal(count(user(1, '港を歩く'), line), 0, 'a quote the player never wrote is refused');
    }
    // 6. A reload shows the player their own private words, and recovery keeps the envelope.
    {
        const whisper = user(1, '[whisper:npc:npc_mina]', envelope('whisper', SECRET, 'npc:npc_mina'));
        const sent = pickGameStateForWebview({ entries: [whisper, gm(1, 'はい')] }).entries;
        assert.deepEqual(sent[0].utterance, { scope: 'whisper', text: SECRET, targetId: 'npc:npc_mina' });
        assert.equal('utterance' in sent[1], false);
        assert.equal('utterance' in pickGameStateForWebview({ entries: [user(1, 'x', { scope: 'bogus', text: 'y' })] }).entries[0], false);
        const salvaged = salvageGameStateFromUnknown({ entries: [whisper], status: {}, options: [] });
        assert.deepEqual(salvaged.entries[0].utterance, whisper.utterance);
        const source = fs.readFileSync(path.join(__dirname, '../webview/modules/10-game-state.js'), 'utf8');
        const context = {};
        vm.runInNewContext(source.slice(source.indexOf('function isPrivateUtteranceEntry('), source.indexOf('function getMessageDisplayContent('))
            + ';this.edit = applyEntryEdit;', context);
        const shown = JSON.parse(JSON.stringify(whisper));
        context.edit(shown, '直した');
        assert.deepEqual([shown.content, shown.utterance.text], ['[whisper:npc:npc_mina]', '直した']);
        for (const file of ['remotePlayServer.ts', 'replayExportSanitizeCore.ts', 'exportHtml.ts']) {
            assert.equal(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8').includes('utterance'), false, `${file} must not read private words`);
        }
    }
    // 7. What came out of a private exchange says who knows it, in the same line, at any budget.
    {
        const reply = 'ミナは手紙のことを誰にも言わないと約束した。';
        const vow = extra => ({ kind: 'promise', promisedBy: 'npc', npcId: 'npc_mina', sourceRole: 'gm', content: '手紙のことを誰にも言わない', quote: '誰にも言わないと約束した', ...extra });
        const turn = (scope, extra) => accept({ entries: [], schemaVersion: 2 }, 1,
            scope === 'public' ? user(1, '手紙をなくした') : user(1, `[${scope}]`, envelope(scope, SECRET, scope === 'whisper' ? 'npc:npc_mina' : undefined)), reply, [vow(extra)]);
        const select = (state, options = {}) => memoryCore.selectNarrativeContext(state, { maxChars: 900, playerAction: 'レンに話しかける', npcNames, ...options });
        const kept = turn('whisper');
        const full = select(kept).promptText;
        assert.match(full, /whispered: only the protagonist and ミナ know this[^\n]*\] ミナ: 手紙のことを誰にも言わない/);
        for (let cut = 0; cut <= full.length; cut++) {
            const prompt = full.slice(0, cut);
            assert.ok(!prompt.includes('手紙') || prompt.includes('only the protagonist and ミナ know this'), `cut at ${cut}`);
        }
        for (let maxChars = 0; maxChars < 400; maxChars += 10) {
            const prompt = select(kept, { maxChars }).promptText;
            assert.equal(prompt.includes('手紙のこと'), prompt.includes('only the protagonist and ミナ'), `budget ${maxChars}`);
        }
        assert.equal(select(kept, { surface: 'companion', viewerId: 'npc:npc_ren' }).selected.length, 0, 'someone who was not addressed gets nothing');
        assert.equal(select(kept, { surface: 'companion', viewerId: 'npc:npc_mina' }).selected.length, 1);
        assert.equal(memoryCore.projectProtagonistView(kept, { npcNames }).records.length, 1, 'the player still sees it');
        // A party companion is addressed by a bare ID.
        {
            const state = { entries: [user(1, '[whisper:alice]', envelope('whisper', SECRET, 'alice')), gm(1, reply)] };
            for (const who of [{ npcId: 'alice' }, { npcId: undefined, personId: 'npc:alice' }, { npcId: undefined, personName: 'アリス' }]) {
                const [record] = memoryCore.appendNarrativeProposals(state, [vow(who)], 'auto', npcNames, 'turn-1', '', { alice: 'アリス' }).records;
                assert.deepEqual([record.person.id, record.approval], ['alice', 'accepted']);
            }
            const known = knowledgeCore.applyNarrativeKnowledgeProposals(state, [{ personId: 'アリス', content: SECRET, confidence: 'confirmed', channel: 'told', sourceRole: 'user', quote: SECRET }], 'auto', 'turn-1', '', npcNames, { alice: 'アリス' });
            assert.deepEqual(known.beliefs.map(b => [b.personId, b.approval]), [['alice', 'accepted']]);
        }
        assert.equal(turn('whisper', { npcId: 'npc_ren' }).narrativeMemory.records[0].approval, 'pending', 'Ren was not addressed: the player decides');
        assert.match(select(turn('thought')).promptText, /nobody else knows the thought/);
        assert.match(select(turn('covert')).promptText, /only if it was discovered/);
        for (const scope of ['public', 'direction']) assert.equal(/know this|nobody else|discovered/.test(select(turn(scope)).promptText), false, scope);
        // The player's private words are knowledge only for the person who heard them.
        const know = (scope, personId) => {
            const state = { entries: [user(1, `[${scope}]`, envelope(scope, SECRET, scope === 'whisper' ? 'npc:npc_mina' : undefined)), gm(1, reply)] };
            return knowledgeCore.applyNarrativeKnowledgeProposals(state, [{ personId, content: SECRET, confidence: 'confirmed', channel: 'told', sourceRole: 'user', quote: SECRET }], 'auto', 'turn-1', '', npcNames).beliefs.map(b => b.personId);
        };
        for (const id of ['npc:npc_mina', 'npc_mina', 'ミナ']) assert.deepEqual(know('whisper', id), ['npc:npc_mina']);
        const status = (quote, scope = 'whisper') => {
            const entry = scope === 'public' ? user(1, quote) : user(1, '[whisper:npc:npc_mina]', envelope('whisper', quote, 'npc:npc_mina'));
            return knowledgeCore.applyNarrativeKnowledgeProposals({ entries: [entry, gm(1, reply)] }, [{ personId: 'npc_mina', content: SECRET, confidence: 'confirmed', channel: 'told', sourceRole: 'user', quote }], 'auto', 'turn-1', '', npcNames).beliefs[0].approval;
        };
        assert.equal(status('手紙をなくした。誰にも言わないで'), 'accepted', 'a request for silence does not weaken what Mina heard');
        assert.equal(status('もし手紙をなくしたら？'), 'pending');
        assert.equal(status('手紙をなくしていない', 'public'), 'pending', 'public negations are reviewed as before');
        assert.deepEqual(know('whisper', 'npc:npc_ren'), []);
        assert.deepEqual(know('thought', 'npc:npc_mina'), []);
        assert.deepEqual(know('thought', 'player'), ['player']);
        // The narrator's own words about a private exchange do not make an outsider know it, and suspicion stays usable.
        const claim = (scope, personId, confidence) => knowledgeCore.applyNarrativeKnowledgeProposals(
            { entries: [scope === 'public' ? user(1, 'やあ') : user(1, `[${scope}]`, envelope(scope, SECRET, 'npc:npc_mina')), gm(1, reply)] },
            [{ personId, content: 'x', confidence, channel: 'witness', sourceRole: 'gm', quote: 'ミナは手紙のこと' }], 'auto', 'turn-1', '', npcNames).beliefs[0].approval;
        assert.deepEqual([claim('whisper', 'npc_ren', 'confirmed'), claim('thought', 'npc_ren', 'suspected'), claim('whisper', 'npc_mina', 'confirmed'),
            claim('public', 'npc_ren', 'suspected'), claim('direction', 'npc_ren', 'confirmed')], ['pending', 'pending', 'accepted', 'accepted', 'accepted']);
        const twice = knowledgeCore.applyNarrativeKnowledgeProposals({ entries: [user(1, 'やあ'), gm(1, reply)] }, ['limited', 'gm'].map((visibility, i) => (
            { personId: ['npc_ren', 'npc_mina'][i], content: '同じ事実', confidence: 'confirmed', channel: 'witness', sourceRole: 'gm', quote: 'ミナは手紙のこと', visibility })), 'auto', 'turn-1', '', npcNames);
        assert.deepEqual(['npc:npc_ren', 'npc:npc_mina'].map(id => knowledgeCore.projectKnowledge(twice, id, 'companion').length), [1, 0], 'a GM-only fact is not merged into a known one');
        const hidden = { facts: [{ id: 'f', visibility: 'gm' }], beliefs: [{ id: 'b', factId: 'f', personId: 'player', belief: 'x', approval: 'accepted' }] };
        assert.deepEqual(['gm', 'companion', 'public'].map(surface => knowledgeCore.projectKnowledge(hidden, 'player', surface).length), [1, 0, 0]);
    }
    // 8. Only the exchange just finished decides who "he" is. A thought has no addressee.
    {
        const target = (state, playerAction = '彼に尋ねる') => memoryCore.selectNarrativeContext(state, { maxChars: 900, playerAction, npcNames }).resolvedTargetIds;
        const whispered = { entries: [user(1, '[whisper:npc:npc_mina]', envelope('whisper', SECRET, 'npc:npc_mina')), gm(1, '彼女は頷いた。')] };
        assert.deepEqual(target(whispered), ['npc:npc_mina']);
        whispered.entries.push(user(2, '灯台へ行く'), gm(2, 'レンが手を振った。'));
        assert.deepEqual(target(whispered), ['npc:npc_ren']);
        assert.deepEqual(target(whispered, '[whisper:npc:npc_mina]\n聞いて'), ['npc:npc_mina'], 'the current whisper names its listener');
        const thought = { entries: [user(1, '[thought]', { ...envelope('thought', SECRET), participantIds: ['char_ao'] }), gm(1, 'レンが手を振った。')] };
        assert.deepEqual(target(thought), ['npc:npc_ren']);
    }
    // 9. The GM is told what the tags mean, only where they are used, and how to record who knows what.
    {
        const { privateInputRule } = require(path.join(out, 'utteranceScopeCore'));
        assert.equal(privateInputRule('港を歩く', [user(1, 'やあ')]), '');
        assert.equal(privateInputRule('[direction]', [user(1, '[direction]', envelope('direction', '雨'))]), '');
        assert.match(privateInputRule('[whisper:npc:npc_mina]\n秘密', []), /only that person hears/);
        assert.match(privateInputRule('港を歩く', threeTurns().entries), /stays unaware/);
        const builder = fs.readFileSync(path.join(__dirname, '../src/gmPromptBuilder.ts'), 'utf8');
        assert.equal(builder.split('buildNarrativeGuidanceForPrompt(playerAction))').length, 3, 'sent and inspected prompts both explain the tags');
        assert.match(memoryCore.NARRATIVE_MEMORY_INSTRUCTION, /narrativeKnowledgeProposals: up to 8/);
    }
    console.log('PASS narrative rewind and privacy: undo keeps memories, private edits stay private, replaced versions stay hidden');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
