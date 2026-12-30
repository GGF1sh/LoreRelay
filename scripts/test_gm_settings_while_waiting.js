#!/usr/bin/env node
/** Settings changed while the GM writes: the reply on its way is kept, another adventure never gets it. And fights with the split-role GM. */
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..'), read = file => fs.readFileSync(path.join(root, file), 'utf8');
const wait = require(path.join(root, 'out/replyWait.js')), { gmFailureKind, countsAgainstConnection } = require(path.join(root, 'out/gmStatusCore.js'));

const make = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lorerelay-gm-settings-')); fs.writeFileSync(path.join(dir, 'game_state.json'), '{}'); return dir; };
const here = make(), there = make();
let workspace = here, settle, changed, folders, profileChanged, noted, saved = 0, made = [], disposed = 0;
const client = name => class {
    constructor() { made.push(name); }
    async initialize() { return 'ready'; }
    generate() { return new Promise((resolve, reject) => { settle = resolve; this.stop = () => reject(new Error('gm_connection_closed')); }); }
    dispose() { disposed++; this.stop?.(); }
};
const file = path.join(root, 'out/gmConnectionHost.js'), native = require('node:module').createRequire(file), out = {};
const mocks = {
    vscode: { workspace: { getConfiguration: () => ({ get: (_k, v) => v }), onDidChangeWorkspaceFolders: f => { folders = f; return {}; }, onDidChangeConfiguration: f => { changed = f; return {}; } } },
    './i18n': require('./japanese_i18n_mock'), './codexGmClient': { CodexGmClient: client('codex') }, './grokGmClient': { GrokGmClient: client('grok') },
    './deepSeekGmClient': { DeepSeekGmClient: client('deepseek') }, './claudeGmClient': { ClaudeGmClient: client('claude') },
    './experience': { onExperienceProfileChanged: f => { profileChanged = f; return {}; } }, './checkpointSnapshot': { CHECKPOINT_MUTABLE_LEDGER_FILES: ['world_state.json'] },
    './workspacePaths': { getWorkspacePath: () => workspace }, './replyWait': wait,
    './gmStatus': { noteGmFailure: kind => { noted = kind; }, forgetGmTurn() {} },
    './acceptedTurnReplayGuard': { loadExistingAcceptedTurnScope: () => ({}), loadAcceptedTurnLedger: () => ({ records: [] }) },
    './gameStateSync': { submitGmTurnCandidate: async (_w, _c, current) => { if (!current()) return { kind: 'stale', reason: 'stale candidate' }; saved++; return { kind: 'newlyAccepted' }; } },
};
vm.runInNewContext(fs.readFileSync(file, 'utf8'), { exports: out, require: id => Object.hasOwn(mocks, id) ? mocks[id] : native(id), console, Buffer }, { filename: file });
out.initializeGmConnectionHost({ subscriptions: [], globalStorageUri: { fsPath: here }, extensionPath: here, workspaceState: { get: () => ({ model: 'm' }) } },
    { run: async (_w, _i, fn) => ({ status: 'completed', value: await fn() }) });

const change = (...keys) => changed({ affectsConfiguration: key => keys.includes(key) });
const provider = () => change('textAdventure.gmBridge.provider'), folder = () => change('textAdventure.workspaceFolder');
const turn = async during => {
    const before = saved;
    const end = out.runConnectedGmCandidate('p', () => ({ turnId: 't' }), () => {}, undefined, 'grok-acp').then(() => 'kept', e => gmFailureKind(new Error(e.message)));
    await new Promise(setImmediate); during(); settle('x');
    return [await end, saved - before, wait.replyWaiting()];
};
const chat = async during => { noted = undefined; const end = out.runConnectedGmChat('p', 'grok-acp'); await new Promise(setImmediate); during(); settle('x'); return end; };

(async () => {
    // ── The reply on its way ──
    made = []; disposed = 0;
    assert.deepEqual(await turn(() => { provider(); assert.ok(wait.replyWaiting(), 'still waiting'); assert.equal(disposed, 0); }), ['kept', 1, false], 'another GM chosen in the settings of VS Code');
    assert.deepEqual(made, ['grok'], 'asked once, of the GM it was sent to');
    assert.deepEqual(await turn(() => { provider(); provider(); change('textAdventure.gmBridge.grokEffort'); }), ['kept', 1, false], 'there and back');
    assert.deepEqual(await turn(folder), ['kept', 1, false], 'the folder setting names the same adventure');
    assert.deepEqual(await turn(() => folders()), ['kept', 1, false], 'another folder added beside it');
    const told = await chat(provider);
    assert.deepEqual([told.ok, told.text, told.isCurrent()], [true, 'x', true], 'a scene or a talk');

    // ── What must still be refused ──
    assert.deepEqual(await turn(() => { workspace = there; folder(); }), ['moved', 0, false], 'another adventure');
    assert.deepEqual(await turn(() => { workspace = here; folders(); }), ['moved', 0, false]);
    assert.deepEqual([(await chat(() => { workspace = there; folder(); })).ok, noted], [false, 'moved']);
    workspace = here;
    assert.deepEqual(await turn(() => { workspace = there; folder(); workspace = here; folder(); }), ['moved', 0, false], 'away and back: the wait was already over');
    assert.equal((await turn(() => { provider(); fs.writeFileSync(path.join(here, 'game_state.json'), '{"entries":[]}'); }))[1], 0, 'a story that went back meanwhile');
    assert.equal((await turn(() => { provider(); fs.writeFileSync(path.join(here, 'world_state.json'), '{}'); }))[1], 0);
    assert.equal((await turn(() => { provider(); out.cancelGmConnection(); }))[1], 0, 'the player stopped waiting');
    assert.equal((await turn(() => { provider(); profileChanged(); }))[1], 0, 'a talk began in its place');
    // Nothing on its way: setting up a GM ends as before when the choice changes under it.
    assert.deepEqual(await turn(() => {}), ['kept', 1, false]);
    const last = await chat(() => {}); provider();
    assert.equal(last.isCurrent(), false);

    // ── The page says it, and does not send the words into the other adventure ──
    assert.equal(countsAgainstConnection('moved'), false);
    const page = read('webview/modules/84d-start-screen.js');
    assert.match(page, /known = \[[^\]]*'moved'/);
    assert.match(page, /again = !\['saved', 'moved'\]\.includes\(failure\.kind\)/);
    assert.match(page, /\['saved', 'busy', 'blocked', 'moved'\]\.includes\(failure\.kind\) \? ''/);
    for (const l of ['ja', 'en', 'zh-CN', 'zh-TW']) assert.ok(JSON.parse(read(`locales/${l}.json`))['webview.start.fail.moved'], l);

    // ── The split-role GM: the stage that writes the story reports the fight ──
    const a = require(path.join(root, 'out/agenticGmCore.js')), f = require(path.join(root, 'out/talkFightCore.js'));
    const ctx = { on: true, companions: [], npcNames: {}, npcLocations: {} };
    const line = (id, role, content) => ({ id, role, sender: role === 'gm' ? 'GM' : 'You', content });
    const run = (state, action, turnId, report, narration, by = 'grok', referee = {}) => {
        const context = f.formatFightPrompt(state, action, ctx), asked = { basePrompt: context, playerAction: action, provider: by };
        const first = a.parseRefereeResultJson(JSON.stringify({ turnId, ...referee }));
        const prompts = [a.buildRefereePrompt({ ...asked, suggestedTurnId: turnId }), a.buildNarratorPrompt({ ...asked, referee: first })];
        const merged = a.mergeAgenticTurnResult({ playerAction: action, referee: first, narrator: a.parseNarratorResultJson(JSON.stringify({ narration, ...report })), fallbackNarration: 'x', provider: by }).result;
        const after = { ...state, entries: [...state.entries, line(turnId, 'gm', merged.narration)] };
        const fight = f.recordFightReport(state, after, merged.fight, turnId, action, ctx);
        return { prompts, merged, state: { ...after, ...(fight ? { narrativeFight: fight } : {}) } };
    };
    const foes = { foes: [{ name: 'Guard', size: 'tough' }], quote: 'The guard draws his blade.' };
    const start = { entries: [line('turn-1', 'gm', 'A quiet pier.'), line('u1', 'user', 'I step in his way.')] };
    let r = run(start, 'I step in his way.', 'turn-2', { fight: foes, technique: { name: 'Lamp Flash' } }, 'The guard draws his blade.', 'grok', { fight: foes });
    assert.equal(r.state.narrativeFight?.fights.length, 1, 'the fight begins once, though both stages spoke of it');
    assert.equal(r.merged.technique.name, 'Lamp Flash');
    assert.match(r.prompts[1], /asks for "fight", "technique", add it yourself/); assert.match(r.prompts[0], /Leave out "fight", "technique": the Narrator reports/);
    r.state.entries.push(line('u2', 'user', 'I strike him.'));
    r = run(r.state, 'I strike him.', 'turn-3', { fight: { act: 'harm' } }, 'Steel rings.');
    const fight = r.state.narrativeFight.fights[0];
    assert.deepEqual([fight.turns.length, fight.turns[0].act], [1, 'harm'], 'one message, one move');
    assert.equal(run(start, 'I step in his way.', 'turn-2', {}, 'The guard draws his blade.', 'grok', { fight: foes }).merged.fight, undefined, 'the first stage alone reports nothing');
    assert.equal(run(start, 'I step in his way.', 'turn-2', { fight: foes }, 'The guard draws his blade.', 'ollama').merged.fight, undefined, 'the page says fights do not work with this GM');
    // The number of a reply. It was always turn-1, as the last entry is the player's: it took the place of an old reply, and the next was refused.
    assert.deepEqual([[], start.entries, r.state.entries, [...r.state.entries, line('user-1798490683212', 'user', 'Go on.')]].map(a.suggestNextTurnId), ['turn-1', 'turn-2', 'turn-4', 'turn-4']);
    // Without fights both prompts stay as they were.
    const plain = { basePrompt: 'context', playerAction: 'look', provider: 'grok' };
    for (const text of [a.buildRefereePrompt({ ...plain, suggestedTurnId: 'turn-2' }), a.buildNarratorPrompt({ ...plain, referee: { turnId: 'turn-2' } })]) assert.doesNotMatch(text, /fight/i);
    assert.match(a.buildNarratorPrompt({ ...plain, referee: { turnId: 'turn-2' } }), /Write narration only\. Do not modify mechanics\.$/);
    for (const dir of [here, there]) fs.rmSync(dir, { recursive: true, force: true });
    console.log('GM settings while waiting, and fights with the split-role GM: OK');
})().catch(error => { console.error(error); process.exitCode = 1; });
