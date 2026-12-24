'use strict';
// Kept objects and the adventure so far: what is offered, who decides, what stays private, what is undone, how it is laid out.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-keepsakes-'));
const anything = () => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => '' : anything()), apply: () => anything(), construct: () => anything() });
const known = {
    workspace: { workspaceFolders: [{ uri: { fsPath: ws, toString: () => `file://${ws}` }, name: 'w', index: 0 }], isTrusted: true, getConfiguration: () => ({ get: (_k, d) => d, inspect: () => undefined, update: async () => {} }) },
    env: { language: 'ja' }, extensions: { getExtension: () => undefined },
};
const vscode = new Proxy(known, { get: (t, k) => (k in t ? t[k] : anything()) });
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'vscode' ? vscode : load.call(this, name, ...rest); };
const out = path.join(__dirname, '..', 'out');
const core = require(path.join(out, 'narrativeKeepsakesCore.js'));
const recap = require(path.join(out, 'narrativeRecapCore.js'));
const memory = require(path.join(out, 'narrativeMemoryCore.js'));
const { normalizeGameRules } = require(path.join(out, 'gameRulesCore.js'));
const { clearGameRulesCache } = require(path.join(out, 'gameRules.js'));
const { worldGenesisRules } = require(path.join(out, 'worldGenesisExperienceCore.js'));
const { buildVscodeLmTurnResult, mergeVscodeLmGameState } = require(path.join(out, 'vscodeLmTurnResultCore.js'));
const prompt = require(path.join(out, 'gmPromptBuilder.js'));
const sync = require(path.join(out, 'gameStateSync.js'));
const { processTurnResult } = require(path.join(out, 'statePatch.js'));

const user = (n, content, utterance) => ({ id: `u-${n}`, role: 'user', sender: 'P', content, ...(utterance ? { utterance } : {}) });
const gm = (n, content) => ({ id: `t-${n}`, role: 'gm', sender: 'GM', content });
const envelope = (scope, text) => ({ text, speakerId: 'player', scope, participantIds: [], adventureGeneration: '1', branchGeneration: '', ...(scope === 'whisper' ? { targetId: 'npc:npc_mina' } : {}) });
const REPORT = { name: 'クレヨンの絵', from: '迷子の子ども', quote: '折り紙を掌へ載せた' };
const REPLY = '子はポケットの折り紙を掌へ載せた。';
const on = { on: true, history: [] };
const turn = (state, n, action, reply, report, ctx = on) => {
    const after = { ...state, entries: [...state.entries, ...(Array.isArray(action) ? [user(n, ...action)] : [user(n, action)]), gm(n, reply)] };
    const doc = core.recordKeepsakeReport(state, after, report, `t-${n}`, ctx);
    if (doc) after.narrativeKeepsakes = doc;
    return after;
};
const act = (state, request, history) => {
    const r = core.applyKeepsakeAction(state, request, history);
    return r.error ? r : { ...state, narrativeKeepsakes: r.doc };
};
const empty = { entries: [] };

// A report becomes a question only with the words of the reply. Nothing is kept unasked.
{
    const offered = turn(empty, 1, '子を送る', REPLY, REPORT);
    const [item] = offered.narrativeKeepsakes.items;
    assert.deepEqual([item.state, item.name, item.from, item.turnId, item.private], ['offered', 'クレヨンの絵', '迷子の子ども', 't-1', undefined]);
    for (const bad of [{ ...REPORT, quote: '剣を渡した' }, { ...REPORT, quote: '' }, { ...REPORT, name: ' ' }, { ...REPORT, quote: '子を送る' }, 'x', [], null, undefined])
        assert.equal(turn(empty, 1, '子を送る', REPLY, bad).narrativeKeepsakes?.items.length ?? 0, 0, JSON.stringify(bad));
    assert.equal(turn(empty, 1, '子を送る', REPLY, REPORT, { on: false }).narrativeKeepsakes, undefined, 'off');
    assert.equal(turn(empty, 1, '子を送る', REPLY, undefined).narrativeKeepsakes, undefined, 'nothing to store');
    assert.equal(turn(offered, 2, '歩く', REPLY, REPORT).narrativeKeepsakes.items.length, 1, 'not asked twice');
    const no = act(offered, { action: 'decline', id: item.id });
    assert.equal(turn(no, 2, '歩く', REPLY, REPORT).narrativeKeepsakes.items.filter(i => i.state === 'offered').length, 0, 'no means no');
    const yes = act(offered, { action: 'keep', id: item.id });
    assert.deepEqual([yes.narrativeKeepsakes.items[0].state, yes.narrativeKeepsakes.items[0].shelf], ['kept', 0]);
    const twin = turn(yes, 2, '歩く', REPLY, REPORT).narrativeKeepsakes;
    assert.equal(twin.items.length, 2); assert.equal(core.hasTwin(twin, twin.items[1]), true, 'a hint, not a merge');
    assert.equal(offered.narrativeKeepsakes.items[0].state, 'offered', 'input is not changed');

    let many = empty;
    for (let n = 1; n <= 14; n += 1) many = turn(many, n, '拾う', `貝殻その${n}番を拾った。`, { name: `貝${n}番`, from: '', quote: `貝殻その${n}番` });
    assert.deepEqual(many.narrativeKeepsakes.items.map(i => i.name), Array.from({ length: 10 }, (_, i) => `貝${i + 5}番`));
}

// Undo, edits, the shelf and its limits.
{
    let s = empty;
    for (let n = 1; n <= 14; n += 1) { s = { ...s, entries: [...s.entries, user(n, '拾う'), gm(n, `貝${n}`)] }; s = act(s, { action: 'add', id: `ks_${n}`, entryId: `t-${n}`, name: `貝${n}` }); }
    const order = x => x.narrativeKeepsakes.items.filter(i => i.shelf !== undefined).sort((a, b) => a.shelf - b.shelf).map(i => i.name);
    assert.equal(order(s).length, 12);
    assert.deepEqual(act(s, { action: 'shelve', id: 'ks_14' }), { error: 'shelfFull' });
    s = act(s, { action: 'later', id: 'ks_1' });
    assert.deepEqual(order(s).slice(0, 3), ['貝2', '貝1', '貝3']);
    s = act(act(s, { action: 'gone', id: 'ks_2' }), { action: 'shelve', id: 'ks_14' });
    assert.deepEqual([order(s)[0], order(s).at(-1), order(s).length], ['貝1', '貝14', 12]);
    assert.equal(s.narrativeKeepsakes.items.find(i => i.id === 'ks_2').gone, true);
    s = act(s, { action: 'back', id: 'ks_2' });
    assert.equal(s.narrativeKeepsakes.items.find(i => i.id === 'ks_2').gone, undefined);
    s = act(s, { action: 'edit', id: 'ks_1', name: '白い貝', note: '<b>朝</b>', icon: '🐚', from: '' });
    assert.deepEqual([s.narrativeKeepsakes.items[0].name, s.narrativeKeepsakes.items[0].note, s.narrativeKeepsakes.items[0].turnId], ['白い貝', '<b>朝</b>', 't-1']);
    assert.deepEqual(act(s, { action: 'edit', id: 'ks_1', name: ' ' }), { error: 'nameRequired' });
    assert.deepEqual(act(s, { action: 'keep', id: 'zz' }), { error: 'missing' });
    assert.deepEqual(act(s, { action: 'add', id: 'k', entryId: 'zz', name: 'x' }), { error: 'missing' });
    assert.equal(act(s, { action: 'shelfName', name: ' カフェの二階 ' }).narrativeKeepsakes.shelfName, 'カフェの二階');
    const undone = core.reconcileNarrativeKeepsakes(s.narrativeKeepsakes, s.entries.slice(0, 4));
    assert.deepEqual(undone.items.map(i => i.id), ['ks_1', 'ks_2'], 'gone with its message');
    const offered = turn(empty, 1, '子を送る', REPLY, REPORT), rewritten = [user(1, 'x'), gm(1, '何もない。')];
    assert.equal(core.reconcileNarrativeKeepsakes(offered.narrativeKeepsakes, rewritten).items.length, 0, 'an offer without its words');
    const kept = act(offered, { action: 'keep', id: offered.narrativeKeepsakes.items[0].id });
    assert.equal(core.reconcileNarrativeKeepsakes(kept.narrativeKeepsakes, rewritten).items.length, 1, 'an edit does not take a kept object');
    const full = { entries: [gm(1, 'x')], narrativeKeepsakes: { version: 1, items: Array.from({ length: 200 }, (_, i) => ({ id: `k${i}`, name: `品${i}`, state: 'kept', turnId: 't-1', quote: 'x', origin: 'player' })) } };
    assert.deepEqual(act(full, { action: 'add', id: 'new', entryId: 't-1', name: '品' }), { error: 'limit' });
    assert.equal(core.reconcileNarrativeKeepsakes(full.narrativeKeepsakes, full.entries).items.length, 200);
    assert.deepEqual(core.readNarrativeKeepsakes({ items: [null, 3, { id: 'a' }, { id: 'b', name: 'x', state: 'kept' }] }).items, []);
}

// What the GM is told: only what the player speaks of, never anything from a private moment.
{
    let s = turn({ ...empty, narrativeWorld: { version: 1, marks: [{ turnId: 't-1', day: 3, area: '港町' }], news: [] } }, 1, '子を送る', REPLY, REPORT);
    s = act(s, { action: 'keep', id: s.narrativeKeepsakes.items[0].id });
    const off = { on: false, history: [] };
    assert.equal(core.formatKeepsakePrompt(s, '棚を調べる', off), '');
    assert.equal(core.formatKeepsakePrompt(s, 'クレヨンの絵を見せる', off), '[Kept objects]\n- クレヨンの絵: the protagonist has it (from 迷子の子ども, since day 3).');
    assert.match(core.formatKeepsakePrompt(act(s, { action: 'gone', id: s.narrativeKeepsakes.items[0].id }), 'クレヨンの絵を見せる', off), /no longer has it/);
    assert.match(core.formatKeepsakePrompt(s, '棚を調べる', on), /^\[Keepsakes\][\s\S]*usually none\.$/);
    for (const [name, said, hit] of [['青い風鈴', '風鈴を鳴らす', true], ['白い貝殻（浜辺）', '白い貝殻を出す', true], ['glass ring', 'I read during lunch', false], ['Ring', 'I read during lunch', false], ['Ring', 'I show the ring.', true], ['絵', '絵を見る', false]]) {
        const t = act({ entries: [gm(1, 'x')] }, { action: 'add', id: 'k', entryId: 't-1', name });
        assert.equal(core.formatKeepsakePrompt(t, said, off) !== '', hit, name + ' / ' + said);
    }
    for (const scope of ['whisper', 'thought', 'covert']) {
        let p = turn(empty, 1, [`[${scope}]`, envelope(scope, '絵をちょうだい')], REPLY, REPORT);
        assert.equal(p.narrativeKeepsakes.items[0].private, true, scope);
        p = act(p, { action: 'keep', id: p.narrativeKeepsakes.items[0].id });
        assert.equal(core.formatKeepsakePrompt(p, 'クレヨンの絵を見せる', off), '');
        const waiting = { entries: [user(1, `[${scope}]`, envelope(scope, '絵をちょうだい'))] };
        assert.equal(turn(waiting, 2, '歩く', REPLY, REPORT).narrativeKeepsakes.items[0].private, true, 'an unanswered line before it was private');
        const byHand = act({ entries: p.entries }, { action: 'add', id: 'k', entryId: 'u-1', name: 'クレヨンの絵' });
        assert.equal(byHand.narrativeKeepsakes.items[0].private, true, 'kept by hand from ' + scope);
        // The save lost both the mark and the flag; the message log still knows.
        const lost = { entries: [user(1, 'x'), p.entries[1]], narrativeKeepsakes: { version: 1, items: [{ ...p.narrativeKeepsakes.items[0], private: undefined }] } };
        assert.equal(core.formatKeepsakePrompt(lost, 'クレヨンの絵を見せる', { on: false, history: p.entries }), '');
    }
}

// The adventure so far, with days and without.
const SECRET = '王子だと明かした', GM_ONLY = '宿の主人は密偵';
function story(days) {
    const names = { npc_mina: 'ミナ', npc_ren: 'レン' };
    const s = { entries: [], world: {} };
    const add = (n, action, reply, proposals = []) => { s.entries.push(user(n, ...(Array.isArray(action) ? action : [action])), gm(n, reply)); s.narrativeMemory = memory.appendNarrativeProposals(s, proposals, 'auto', names, `t-${n}`, Array.isArray(action) ? action[1].text : action); };
    add(1, '風鈴を返すと約束する', 'ミナは頷いた。', [{ kind: 'promise', promisedBy: 'player', npcId: 'npc_mina', sourceRole: 'user', content: '風鈴を返す', quote: '風鈴を返すと約束する' }]);
    add(2, ['[whisper]', envelope('whisper', SECRET)], 'ミナは黙って頷いた。', [{ kind: 'memory', npcId: 'npc_mina', sourceRole: 'gm', content: 'ミナに正体を明かした', quote: 'ミナは黙って頷いた' }]);
    add(3, '灯台へ行く', 'レンが星を指した。', [{ kind: 'memory', npcId: 'npc_ren', sourceRole: 'gm', content: 'レンと星を見た', quote: 'レンが星を指した' }]);
    add(4, '町へ戻る', '桟橋が新しくなっていた。');
    s.narrativeMemory.records.push({ ...s.narrativeMemory.records[0], id: 'nm_done', targetId: s.narrativeMemory.records[0].id, status: 'fulfilled', anchorId: 't-4', anchorHash: memory.narrativeEvidenceDigest(s.entries[7]) });
    s.narrativeMemory.records.push({ ...s.narrativeMemory.records[2], id: 'nm_wait', approval: 'pending', content: '確認待ちの話' });
    s.narrativeKnowledge = { format: 1, facts: [{ id: 'f', subjectRef: '', content: GM_ONLY, visibility: 'gm', evidence: '' }], beliefs: [], utterances: [] };
    s.narrativeInitiative = { version: 1, events: [{ turnId: 't-4', kind: 'change', area: '港町', recordId: 'c', quote: '桟橋が新しくなっていた' }, { turnId: 't-3', kind: 'talk', topic: 'daily', quote: 'レンが星を指した' }] };
    s.narrativeKeepsakes = { version: 1, items: [{ id: 'k', name: '星図', from: 'レン', state: 'kept', turnId: 't-3', quote: 'レンが星を指した', origin: 'gm' }, { id: 'o', name: '未回答の品', state: 'offered', turnId: 't-3', quote: 'レンが星を指した', origin: 'gm' }] };
    if (days) s.narrativeWorld = { version: 1, marks: [{ turnId: 't-1', day: 1, area: '港町' }, { turnId: 't-3', day: 6, area: '灯台' }, { turnId: 't-4', day: 16, area: '港町' }], news: [] };
    return { s, names };
}
{
    const { s, names } = story(true);
    assert.equal(s.narrativeMemory.records.filter(r => r.approval === 'accepted').length, 4, 'the sample is what it says');
    const sections = recap.buildRecap(s, { npcNames: names });
    assert.deepEqual(sections.map(x => [x.day, x.area]), [[1, '港町'], [6, '灯台'], [16, '港町']]);
    assert.deepEqual(sections.map(x => x.rows.map(r => [r.kind, r.status, r.private])), [
        [['meeting', undefined, undefined], ['promise', 'open', undefined], ['memory', undefined, true]],
        [['meeting', undefined, undefined], ['memory', undefined, undefined], ['keepsake', undefined, undefined]],
        [['change', undefined, undefined], ['promise', 'fulfilled', undefined]],
    ]);
    const shown = JSON.stringify(sections);
    for (const hidden of [GM_ONLY, '確認待ちの話', '未回答の品']) assert.equal(shown.includes(hidden), false, hidden);
    const undone = recap.buildRecap({ ...s, entries: s.entries.slice(0, 4) }, { npcNames: names });
    assert.deepEqual(undone.map(x => x.day), [1]);

    const old = story(false), places = new Map([['t-1', '港町'], ['t-2', '港町'], ['t-3', '灯台'], ['t-4', '港町']]);
    const plain = recap.buildRecap(old.s, { npcNames: names, locationOf: places });
    assert.deepEqual(plain.map(x => [x.day, x.area, x.rows.length]), [[undefined, '港町', 3], [undefined, '灯台', 3], [undefined, '港町', 2]], 'no invented days');
    assert.equal(recap.buildRecap(old.s, { npcNames: names }).length, 1, 'no place recorded, one section');
    assert.deepEqual(recap.buildRecap({ entries: [] }), []);
    // An empty town still shows that it was visited, once.
    assert.deepEqual(recap.buildRecap({ entries: s.entries, narrativeWorld: s.narrativeWorld }).map(x => x.area), ['港町', '灯台', '港町']);

    // Reading again.
    assert.deepEqual(recap.readExchange(s.entries, 't-2'), { id: 't-2', lines: [{ id: 'u-2', role: 'user', sender: 'P', text: SECRET, private: true }, { id: 't-2', role: 'gm', sender: 'GM', text: 'ミナは黙って頷いた。', private: true }], previous: 'u-1', next: 'u-3' });
    assert.equal(recap.readExchange(s.entries, 'u-1').previous, undefined);
    assert.equal(recap.readExchange(s.entries, 'nope'), undefined);
}
{
    // A thousand replies stay quick.
    const s = { entries: [], narrativeMemory: { format: 1, records: [] }, narrativeWorld: { version: 1, marks: [], news: [] }, narrativeKeepsakes: { version: 1, items: [] } };
    for (let n = 1; n <= 1000; n += 1) {
        const e = gm(n, `話${n}`); s.entries.push(user(n, `行動${n}`), e);
        s.narrativeMemory.records.push({ id: `r${n}`, person: { id: 'npc:npc_mina', name: 'ミナ', npcId: 'npc_mina' }, kind: 'memory', content: `思い出${n}`, anchorId: e.id, anchorHash: memory.narrativeEvidenceDigest(e), sourceId: e.id, sourceHash: memory.narrativeEvidenceDigest(e), quote: e.content, role: 'gm', origin: 'gm', approval: 'accepted', status: 'open' });
        if (n % 3 === 0) s.narrativeWorld.marks.push({ turnId: e.id, day: n, area: `町${n % 9}` });
        if (n % 5 === 0) s.narrativeKeepsakes.items.push({ id: `k${n}`, name: `品${n}`, state: 'kept', turnId: e.id, quote: 'x', origin: 'player' });
    }
    const t0 = process.hrtime.bigint(), rows = recap.buildRecap(s).flatMap(x => x.rows).length, ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.equal(rows, 1000 + 200 + 1);
    assert.ok(ms < 1500, `${ms} ms`);
    console.log(`recap of 1000 replies: ${Math.round(ms)} ms`);
}

// Rules.
assert.equal(normalizeGameRules({}).keepsakeOffers, false);
assert.equal(normalizeGameRules({ enableRpgMechanics: true }, normalizeGameRules({ keepsakeOffers: true })).keepsakeOffers, true);
assert.equal(worldGenesisRules().keepsakeOffers, true);

// The whole GM prompt and the real commit, with files.
const write = (name, value) => { fs.mkdirSync(path.dirname(path.join(ws, name)), { recursive: true }); fs.writeFileSync(path.join(ws, name), JSON.stringify(value)); };
const read = () => JSON.parse(fs.readFileSync(path.join(ws, 'game_state.json'), 'utf8'));
const rules = value => { write('game_rules.json', { enableNpcRegistry: true, ...value }); clearGameRulesCache(); };
write('game_state.json', { schemaVersion: 2, entries: [user(0, 'x'), gm(0, 'はじまり')], status: {}, options: [] });
write('game_history.json', read().entries); sync.setGameEntryHistory(read().entries);
const commit = (turnId, playerAction, reply, extra = {}) => {
    const now = read(); write('game_state.json', { ...now, entries: [...now.entries, { id: `u-${turnId}`, role: 'user', sender: 'P', content: playerAction }] });
    assert.ok(processTurnResult({ turnId, playerAction, narration: reply, statePatch: [], ...extra }), turnId);
    sync.setGameEntryHistory(read().entries); write('game_history.json', read().entries);
};
rules({});
const plain = prompt.buildGmPromptContext('歩く');
assert.doesNotMatch(plain, /Keepsakes|Kept objects/);
rules({ keepsakeOffers: false });
assert.equal(prompt.buildGmPromptContext('歩く'), plain, 'off changes nothing');
commit('t-off', '子を送る', REPLY, { keepsake: REPORT });
assert.equal('narrativeKeepsakes' in read(), false);
rules({ keepsakeOffers: true });
assert.match(prompt.buildGmPromptContext('歩く'), /\[Keepsakes\]/);
commit('t-1', '子を送る', REPLY, { keepsake: REPORT, statePatch: [{ op: 'add', path: '/narrativeKeepsakes', value: { version: 1, items: [{ id: 'gm', name: '王冠', state: 'kept', turnId: 't-1', quote: 'x' }] } }] });
assert.deepEqual(read().narrativeKeepsakes.items.map(i => [i.name, i.state]), [['クレヨンの絵', 'offered']], 'the GM cannot keep anything itself');
write('game_state.json', act(read(), { action: 'keep', id: read().narrativeKeepsakes.items[0].id }));
commit('t-2', '歩く', '道が続く。');
assert.equal(read().narrativeKeepsakes.items[0].state, 'kept', 'the next reply leaves it alone');
rules({});
assert.match(prompt.buildGmPromptContext('クレヨンの絵を見せる'), /\[Kept objects\]\n- クレヨンの絵: the protagonist has it/);
assert.equal(prompt.buildGmPromptContext('歩く').includes('クレヨン'), false);
rules({ keepsakeOffers: true });
write('game_history.json', [...read().entries, { ...user(9, '[whisper]', envelope('whisper', 'x')), id: 'u-t-3' }]);
{
    const now = read(); write('game_state.json', { ...now, entries: [...now.entries, { id: 'u-t-3', role: 'user', sender: 'P', content: 'x' }] });
    assert.ok(processTurnResult({ turnId: 't-3', playerAction: 'x', narration: '石をもらった。', statePatch: [], keepsake: { name: '黒い石', quote: '石をもらった' } }));
    assert.equal(read().narrativeKeepsakes.items.at(-1).private, true, 'the log still marks the whisper');
}
fs.writeFileSync(path.join(ws, 'game_history.json'), '{broken');
assert.ok(processTurnResult({ turnId: 't-4', playerAction: 'y', narration: '白い石をもらった。', statePatch: [], keepsake: { name: '白い石', quote: '白い石をもらった' } }));
assert.equal(read().entries.at(-1).id, 't-4', 'an unreadable log costs the offer, not the turn');
assert.equal(read().narrativeKeepsakes.items.length, 2);

const llm = { turn_result: { keepsake: REPORT }, narrativeKeepsakes: { version: 1, items: [] }, entries: [] };
assert.deepEqual(buildVscodeLmTurnResult({ turnId: 'x', playerAction: 'a', narrative: 'b', locale: 'ja', llmJson: llm, prev: { entries: [] } }).keepsake, REPORT);
const merged = mergeVscodeLmGameState({ entries: [] }, { ...llm, keepsake: {} }, 'b', 'x', 'ja');
for (const key of ['narrativeKeepsakes', 'keepsake']) assert.equal(key in merged, false, key);
for (const loc of ['en', 'zh-CN', 'zh-TW']) {
    const words = l => JSON.parse(fs.readFileSync(path.join(__dirname, '../locales', `${l}.json`), 'utf8'));
    const keys = l => Object.keys(words(l)).filter(k => /keepsake/i.test(k)).sort();
    assert.deepEqual(keys(loc), keys('ja'), loc);
}
fs.rmSync(ws, { recursive: true, force: true });
console.log('narrative keepsakes tests passed');
