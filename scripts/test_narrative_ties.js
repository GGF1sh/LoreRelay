'use strict';
// The relationship chart: who may appear, which ties are taken, whose words win, what stays private, what is undone.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-ties-'));
const anything = () => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => '' : anything()), apply: () => anything(), construct: () => anything() });
const known = {
    workspace: { workspaceFolders: [{ uri: { fsPath: ws, toString: () => `file://${ws}` }, name: 'w', index: 0 }], isTrusted: true, getConfiguration: () => ({ get: (_k, d) => d, inspect: () => undefined, update: async () => {} }) },
    env: { language: 'ja' }, extensions: { getExtension: () => undefined },
};
const vscode = new Proxy(known, { get: (t, k) => (k in t ? t[k] : anything()) });
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'vscode' ? vscode : load.call(this, name, ...rest); };
const out = path.join(__dirname, '..', 'out');
const core = require(path.join(out, 'narrativeTiesCore.js'));
const { knownPeople, knownNpcs } = require(path.join(out, 'narrativePeopleCore.js'));
const { buildChart, CHART_SIZE } = require(path.join(out, 'narrativeChartCore.js'));
const { chartView, handleChart } = require(path.join(out, 'narrativeChartHost.js'));
const { narrativeMemoryView } = require(path.join(out, 'narrativeMemoryHost.js'));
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
const whisper = (text) => ['[whisper]', { text, speakerId: 'player', scope: 'whisper', targetId: 'npc:npc_mina', participantIds: [], adventureGeneration: '1', branchGeneration: '' }];
const NPCS = { npc_mina: 'ミナ', npc_ren: 'レン', npc_towa: 'トワ' };
const ctx = { npcNames: NPCS, companions: {}, playerIds: ['hero'], playerNames: ['アオ・カイ'] };
const on = { on: true, history: [], people: ctx };
const QUOTE = 'レンとは幼なじみなの', REPLY = `ミナは笑った。「${QUOTE}。」`, TIE = { a: 'ミナ', b: 'レン', tie: '幼なじみ', quote: QUOTE };
const turn = (state, n, action, reply, report, c = on) => {
    const after = { ...state, entries: [...state.entries, ...(Array.isArray(action) ? [user(n, ...action)] : [user(n, action)]), gm(n, reply)] };
    const doc = core.recordTieReport(state, after, report, `t-${n}`, c);
    if (doc) after.narrativeTies = doc;
    return after;
};
const act = (state, request, c = ctx) => {
    const r = core.applyTieAction(state, request, buildChart(state, c).people, c);
    return r.error ? r : { ...state, narrativeTies: r.doc };
};
const record = (e, id, name, extra = {}) => ({ id: `r-${id}-${e.id}`, person: { id: `npc:${id}`, name, npcId: id }, kind: 'memory', content: `${name}の話`, anchorId: e.id, anchorHash: memory.narrativeEvidenceDigest(e),
    sourceId: e.id, sourceHash: memory.narrativeEvidenceDigest(e), quote: e.content, role: 'gm', origin: 'gm', approval: 'accepted', status: 'open', ...extra });
const empty = { entries: [] };
const told = (s) => s.narrativeTies?.told ?? [];

// Who is known: met, heard of, and nobody else.
{
    const first = gm(1, 'ミナが「レンは灯台にいる」と言った。');
    const s = { entries: [user(1, '入る'), first], narrativeMemory: { format: 1, records: [record(first, 'npc_mina', 'ミナ')] } };
    assert.deepEqual(knownPeople(s, ctx).map(p => [p.id, p.met]), [['npc:npc_mina', true], ['npc:npc_ren', false]]);
    assert.deepEqual([...knownNpcs(s, ctx).keys()], ['npc_mina', 'npc_ren']);
    assert.equal(JSON.stringify(buildChart(s, ctx)).includes('トワ'), false);
    assert.equal(JSON.stringify(buildChart(s, ctx)).includes('towa'), false);
    for (const text of ['レントゲンを撮る', 'スタミナがある', '道が続く']) assert.deepEqual(knownPeople({ entries: [gm(1, text)] }, ctx), [], text);
    assert.deepEqual(knownPeople({ entries: [{ ...gm(1, 'トワが来た'), excludedFromPrompt: true }] }, ctx), [], 'an excluded message shows nobody');
    assert.deepEqual(knownPeople({ ...s, entries: [] }, ctx), [], 'undone');
    // Only as much of a name as was read, and no name for someone who has not given it.
    const full = { npcNames: { npc_x: 'ミナ・フォスター' } }, e = gm(1, '給仕の女が会釈した。');
    assert.deepEqual(knownPeople({ entries: [gm(1, 'ミナが来た。')] }, full).map(p => p.name), ['ミナ']);
    const nameless = { entries: [e], narrativeMemory: { format: 1, records: [record(e, 'npc_x', 'ミナ・フォスター')] } };
    assert.deepEqual(knownPeople(nameless, full).map(p => [p.name, p.met]), [['', true]]);
    assert.equal(knownNpcs(nameless, full).size, 0);
    // A shop named after someone is not that someone. Honorifics are, and Chinese runs on without a mark.
    const tanaka = { npcNames: { a: '佐藤 ミナ', b: '田中' } };
    assert.deepEqual(knownPeople({ entries: [gm(1, '佐藤商店でパンを買い、田中商店の角を曲がった。')] }, tanaka), []);
    for (const text of ['佐藤公園を抜けた。', '田中家具で椅子を見た。']) assert.deepEqual(knownPeople({ entries: [gm(1, text)] }, tanaka), [], text);
    assert.deepEqual(knownPeople({ entries: [gm(1, 'ミナ商店でパンを買った。')] }, ctx), []);
    for (const text of ['ミナ達が来た。', 'ミナ本人だ。', '店主ミナの声だ。', 'ミナ、と呼ぶ声がした。']) assert.deepEqual(knownPeople({ entries: [gm(1, text)] }, ctx).map(p => p.name), ['ミナ'], text);
    for (const text of ['田中夫人が来た。', '田中姫様が来た。', '田中が来た。', '田中様がお待ちです。', '田中商店の主、田中だ。', '「田中」と書いてある']) assert.deepEqual(knownPeople({ entries: [gm(1, text)] }, tanaka).map(p => p.name), ['田中'], text);
    assert.deepEqual(knownPeople({ entries: [gm(1, '李雷说道。')] }, { npcNames: { a: '李雷' } }).map(p => p.name), ['李雷']);
    // A save that lost its older messages still has the log.
    assert.deepEqual(knownPeople({ entries: [gm(9, '道が続く。')] }, { ...ctx, log: [gm(1, 'トワが来た。')] }).map(p => p.id), ['npc:npc_towa']);
    // Two people with one name are not given away as two.
    assert.equal(knownPeople({ entries: [gm(1, 'ミナが来た。')] }, { npcNames: { a: 'ミナ', b: 'ミナ' } }).length, 1);
    // Companions and those whispered to are met.
    assert.deepEqual(knownPeople({ entries: [gm(1, 'x')] }, { companions: { sera: 'セラ' } }).map(p => [p.id, p.met, p.party]), [['sera', true, true]]);
    assert.deepEqual(knownPeople({ entries: [user(1, ...whisper('秘密')), gm(1, '頷いた。')] }, ctx).map(p => [p.id, p.name, p.met]), [['npc:npc_mina', 'ミナ', true]]);
}

// Which ties are taken.
{
    const s = turn(empty, 1, '聞く', REPLY, [TIE]);
    assert.deepEqual(told(s).map(t => [t.a.id, t.b.id, t.tie, t.turnId, t.private]), [['npc:npc_mina', 'npc:npc_ren', '幼なじみ', 't-1', undefined]]);
    for (const bad of [{ ...TIE, quote: '二人は兄妹' }, { ...TIE, quote: '' }, { ...TIE, quote: '聞く' }, { ...TIE, tie: ' ' }, { ...TIE, b: 'ミナ' }, { ...TIE, b: 'トワ' }, { ...TIE, b: '謎の男' }, { ...TIE, a: undefined }, null, 'x', 3])
        assert.equal(told(turn(empty, 1, '聞く', REPLY, [bad])).length, 0, JSON.stringify(bad));
    assert.equal(turn(empty, 1, '聞く', REPLY, [TIE], { on: false }).narrativeTies, undefined, 'off');
    assert.equal(turn(empty, 1, '聞く', REPLY, undefined).narrativeTies, undefined, 'nothing to store');
    assert.equal(turn(empty, 1, '聞く', REPLY, { a: 'x' }).narrativeTies, undefined);
    assert.equal(told(turn(empty, 1, '聞く', REPLY, [TIE, { ...TIE, tie: '友人' }, { ...TIE, tie: '恋人' }])).length, 2, 'two at most');
    assert.equal(told(turn(empty, 1, '聞く', REPLY, [{ ...TIE, tie: `長い\n${'あ'.repeat(90)}` }]))[0].tie.length, 40);
    for (const me of ['player', 'アオ', 'アオ・カイ', '主人公', 'You']) assert.equal(told(turn(empty, 1, '聞く', REPLY, [{ ...TIE, b: me }]))[0].b.id, 'player', me);
    // Someone outside the registry counts by name when the text has it.
    const baker = turn(empty, 1, '聞く', 'パン屋のロロはミナの叔父だ。', [{ a: 'ロロ', b: 'ミナ', tie: '叔父と姪', quote: 'ロロはミナの叔父' }]);
    assert.deepEqual(told(baker)[0].a, { id: 'name:ロロ', name: 'ロロ' });
    assert.deepEqual(buildChart(baker, ctx).people.map(p => [p.id, p.met]), [['npc:npc_mina', false], ['name:ロロ', false]]);
    // The same again is not a change. A change keeps what was.
    const again = turn(s, 2, 'また', REPLY, [{ ...TIE, a: 'レン', b: 'ミナ' }]);
    assert.equal(told(again).length, 1);
    const later = turn(again, 3, 'また', 'ミナとレンは口もきかない。', [{ ...TIE, tie: '絶交中', quote: '口もきかない' }]);
    assert.deepEqual(buildChart(later, ctx).ties.map(t => [t.tie, t.told.map(x => x.tie)]), [['絶交中', ['絶交中', '幼なじみ']]]);
    assert.deepEqual(told(turn({ ...later, entries: later.entries.slice(0, 4) }, 4, 'x', 'y', undefined)).map(t => t.tie), ['幼なじみ'], 'undone with its message');
    const edited = { ...s, entries: [s.entries[0], gm(1, '別の話。')] };
    assert.equal(core.reconcileNarrativeTies(s.narrativeTies, edited.entries).told.length, 0, 'the words are gone');
    assert.deepEqual(core.readNarrativeTies('x'), { version: 1, told: [], own: [], hidden: [] });
}

// Whispers: locked, and never sent to the GM.
const sent = (s, action, c = on) => core.formatTiePrompt(s, action, c).split('[Known ties, as the protagonist learned them]\n')[1] ?? '';
{
    const secret = turn(empty, 1, whisper('本当のことを教えて'), REPLY, [TIE]);
    assert.equal(told(secret)[0].private, true);
    assert.equal(sent(secret, 'ミナとレンに話す'), '');
    const open = turn(empty, 1, '聞く', REPLY, [TIE]);
    assert.equal(sent(open, 'レンに話す'), '- ミナ and レン: 幼なじみ');
    assert.equal(sent(open, 'x', { on: false }), '');
    const away = { ...open, entries: [...open.entries, user(2, '歩く'), gm(2, '道が続く。')] };
    assert.equal(sent(away, '歩く'), '', 'only people who matter now');
    assert.equal(sent({ ...open, entries: [open.entries[0], { ...open.entries[1], excludedFromPrompt: true }] }, 'レンに話す'), '');
    // The log still marks a whisper the save has lost.
    assert.equal(sent(open, 'レンに話す', { ...on, history: [{ ...user(1, ...whisper('x')) }, open.entries[1]] }), '');
    for (const change of [{ action: 'untie', a: 'npc:npc_mina', b: 'npc:npc_ren' }, { action: 'tie', a: 'npc:npc_mina', b: 'npc:npc_ren', tie: '実は姉弟' }, { action: 'hide', id: 'npc:npc_ren' }])
        assert.equal(sent(act(open, change), 'レンに話す'), '', change.action);
    // A name that only came up in a whisper stays locked in a later open reply, until it comes up openly.
    const shadow = { a: '影', b: 'ミナ', tie: '顔見知り', quote: '笑った' };
    const named = turn(empty, 1, whisper('あの人は誰'), 'あれは影だ、とミナは囁いた。', [{ a: 'player', b: '影', tie: '名を知った相手', quote: 'あれは影だ' }]);
    const slip = turn(named, 2, '頷く', 'ミナが笑った。', [shadow]);
    assert.deepEqual(told(slip).map(t => t.private), [true, true]);
    assert.equal(sent(slip, 'ミナと影に話す'), '');
    const openly = turn({ ...named, entries: [...named.entries, user(5, '見る'), gm(5, '影が広場に現れた。')] }, 6, '頷く', 'ミナが笑った。', [shadow]);
    assert.deepEqual(told(openly).map(t => t.private), [true, undefined]);
    const shop = turn(named, 2, '頷く', '影響は小さい。ミナが笑った。', [shadow]);
    assert.equal(told(shop).at(-1).private, true, 'another word is not the name');
    assert.equal(told(turn(empty, 1, '見る', '佐藤商店は閉まっている。ミナが笑った。', [{ ...shadow, a: '佐藤' }])).length, 0);
    let many = empty;
    for (let n = 1; n <= 6; n += 1) many = turn(many, n, 'x', `客${n}号はミナの友人だ。`, [{ a: `客${n}号`, b: 'ミナ', tie: `友人${n}`, quote: `客${n}号はミナの友人` }]);
    assert.equal(told(many).length, 6);
    assert.equal(sent(many, 'ミナに聞く').split('\n').length, 3);
}

// The player's words win over later reports, and can be taken back.
{
    const s = turn(empty, 1, '聞く', REPLY, [TIE]), pair = { a: 'npc:npc_ren', b: 'npc:npc_mina' };
    const mine = act(s, { action: 'tie', ...pair, tie: '腐れ縁', tone: 'warm' });
    const later = turn(mine, 2, 'x', 'ミナとレンは口もきかない。', [{ ...TIE, tie: '絶交中', quote: '口もきかない' }]);
    const [tie] = buildChart(later, ctx).ties;
    assert.deepEqual([tie.tie, tie.own, tie.tone, tie.told[0].tie], ['腐れ縁', true, 'warm', '絶交中']);
    assert.equal(buildChart(act(later, { action: 'retie', ...pair }), ctx).ties[0].tie, '絶交中');
    assert.deepEqual((t => [t.tie, t.removed])(buildChart(act(later, { action: 'untie', ...pair }), ctx).ties[0]), ['', true]);
    const tinted = act(s, { action: 'tie', ...pair, tie: '幼なじみ', tone: 'family' });
    assert.equal(buildChart(tinted, ctx).ties[0].own, undefined, 'only a colour: the story still words it');
    assert.equal(act(tinted, { action: 'tie', ...pair, tie: '幼なじみ', tone: 'zzz' }).narrativeTies.own.length, 0, 'back to the story');
    assert.deepEqual(act(s, { action: 'tie', a: 'player', b: 'npc:npc_mina', tie: '' }), { error: 'tieRequired' });
    for (const id of ['npc:npc_towa', 'name:x', '', undefined]) assert.deepEqual(act(s, { action: 'tie', a: 'player', b: id, tie: '友' }), { error: 'missing' }, String(id));
    assert.deepEqual(act(s, { action: 'hide', id: 'player' }), { error: 'missing' });
    const hidden = act(s, { action: 'hide', id: 'npc:npc_ren' });
    assert.deepEqual(buildChart(hidden, ctx).people.map(p => [p.id, p.drawn, p.hidden]), [['npc:npc_mina', true, undefined], ['npc:npc_ren', false, true]]);
    assert.equal(act(hidden, { action: 'show', id: 'npc:npc_ren' }).narrativeTies.hidden.length, 0);
    // Written by hand, it stays when a message is undone and shows again with the person.
    const own = act(s, { action: 'tie', a: 'player', b: 'npc:npc_mina', tie: '親友' });
    assert.equal(buildChart({ ...own, entries: [] }, ctx).ties.length, 0);
    assert.equal(buildChart(own, ctx).ties.find(t => t.a === 'player').tie, '親友');
}

// What the lines and the details are made of.
{
    const e = gm(1, 'ミナに会った。'), w = user(2, ...whisper('手紙をなくした')), r = gm(2, '頷いた。'), x = gm(3, 'x');
    const s = { entries: [user(1, 'a'), e, w, r, user(3, 'b'), x], narrativeMemory: { format: 1, records: [record(e, 'npc_mina', 'ミナ', { kind: 'promise', content: '風鈴を返す' })] },
        narrativeKeepsakes: { version: 1, items: [{ id: 'k', name: '貝殻', from: 'ミナ', state: 'kept', turnId: 't-3', quote: 'x', origin: 'player' }] } };
    const [mina] = buildChart(s, ctx).people;
    assert.equal(mina.bond, 'promise');
    assert.deepEqual(mina.counts, { promise: 1, secret: 1, gift: 1, contact: 0 });
    assert.deepEqual(mina.rows.map(q => [q.kind, q.text, q.private]), [['keepsake', '貝殻', undefined], ['secret', '手紙をなくした', true], ['promise', '風鈴を返す', undefined], ['meeting', '', undefined]]);
}
{
    // Many people: a fixed number is drawn, the rest is listed. Long adventures stay quick.
    const npcNames = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`n${i}`, `住人${String(i).padStart(3, '0')}番`])), s = { entries: [] };
    for (let n = 0; n < 1500; n += 1) s.entries.push(user(n, `行動${n}`), gm(n, `${npcNames[`n${n % 40}`]}がいた。${'波の音が続く。'.repeat(20)}`));
    const t0 = process.hrtime.bigint(), chart = buildChart(s, { npcNames }), ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.equal(chart.people.length, 40);
    assert.equal(chart.people.filter(p => p.drawn).length, CHART_SIZE);
    assert.ok(ms < 1500, `${ms} ms`);
    console.log(`chart of 1500 replies and 40 people: ${Math.round(ms)} ms`);
}

// Rules.
assert.equal(normalizeGameRules({}).tieReports, false);
assert.equal(normalizeGameRules({ enableRpgMechanics: true }, normalizeGameRules({ tieReports: true })).tieReports, true);
assert.equal(worldGenesisRules().tieReports, true);

// The whole GM prompt, the real commit and the screens, with files.
const write = (name, value) => { fs.mkdirSync(path.dirname(path.join(ws, name)), { recursive: true }); fs.writeFileSync(path.join(ws, name), JSON.stringify(value)); };
const read = () => JSON.parse(fs.readFileSync(path.join(ws, 'game_state.json'), 'utf8'));
const rules = value => { write('game_rules.json', { enableNpcRegistry: true, ...value }); clearGameRulesCache(); };
const disposition = { playerTrust: 50, playerRomance: 0, playerFear: 0, mood: 'neutral', lastInteractionTurn: 0 };
write('npc_registry.json', { version: 1, npcs: Object.fromEntries(Object.entries(NPCS).map(([id, name]) => [id, { name, disposition, needs: [], memories: [{ id: `m-${id}`, turn: 1, content: `GMのメモ${name}`, emotionalWeight: 'neutral', tags: [] }], dialogue_hints: {} }])) });
write('game_state.json', { schemaVersion: 2, entries: [user(0, 'x'), gm(0, 'はじまり')], status: {}, options: [] });
write('game_history.json', read().entries); sync.setGameEntryHistory(read().entries);
// An adventure without a cast folder can take a reply back. Looking must not create one.
chartView(ws); narrativeMemoryView(ws);
assert.equal(fs.existsSync(path.join(ws, 'characters')), false);
const commit = (turnId, playerAction, reply, extra = {}) => {
    const now = read(); write('game_state.json', { ...now, entries: [...now.entries, { id: `u-${turnId}`, role: 'user', sender: 'P', content: playerAction }] });
    assert.ok(processTurnResult({ turnId, playerAction, narration: reply, statePatch: [], ...extra }), turnId);
    sync.setGameEntryHistory(read().entries); write('game_history.json', read().entries);
};
rules({});
const plain = prompt.buildGmPromptContext('歩く');
assert.doesNotMatch(plain, /Ties between people|Known ties/);
commit('t-off', '聞く', '道が続く。', { ties: [TIE] });
assert.equal('narrativeTies' in read(), false);
{
    const view = JSON.stringify(narrativeMemoryView(ws));
    for (const secret of ['ミナ', 'レン', 'トワ', 'GMのメモ', 'npc_mina']) assert.equal(view.includes(secret), false, secret);
    assert.deepEqual(chartView(ws).people, []);
}
rules({ tieReports: true });
assert.match(prompt.buildGmPromptContext('歩く'), /\[Ties between people\]/);
commit('t-1', '聞く', REPLY, { ties: [TIE], statePatch: [{ op: 'add', path: '/narrativeTies', value: { version: 1, told: [{ ...told(turn(empty, 1, '聞く', REPLY, [TIE]))[0], tie: '宿敵' }], own: [], hidden: [] } }] });
assert.deepEqual(told(read()).map(t => t.tie), ['幼なじみ'], 'the GM cannot write the record itself');
assert.match(prompt.buildGmPromptContext('レンに会いに行く'), /- ミナ and レン: 幼なじみ/);
commit('t-2', '歩く', '道が続く。');
assert.equal(told(read()).length, 1, 'the next reply leaves it alone');
assert.deepEqual(narrativeMemoryView(ws).npcs.map(n => [n.name, n.memories]), [['ミナ', []], ['レン', []]], 'no unmet people and no GM notes');
rules({});
commit('t-3', '歩く', '道が続く。', { ties: [TIE] });
assert.equal(told(read()).length, 1, 'off keeps what there is');
fs.writeFileSync(path.join(ws, 'game_history.json'), '{broken');
rules({ tieReports: true });
assert.ok(processTurnResult({ turnId: 't-4', playerAction: 'y', narration: 'トワはレンの弟子だ。', statePatch: [], ties: [{ a: 'トワ', b: 'レン', tie: '弟子', quote: 'トワはレンの弟子' }] }));
assert.equal(read().entries.at(-1).id, 't-4', 'an unreadable log costs the tie, not the turn');
assert.equal(told(read()).length, 1);

const llm = { turn_result: { ties: [TIE] }, narrativeTies: { version: 1 }, entries: [] };
assert.deepEqual(buildVscodeLmTurnResult({ turnId: 'x', playerAction: 'a', narrative: 'b', locale: 'ja', llmJson: llm, prev: { entries: [] } }).ties, [TIE]);
const merged = mergeVscodeLmGameState({ entries: [] }, { ...llm, ties: [] }, 'b', 'x', 'ja');
for (const key of ['narrativeTies', 'ties']) assert.equal(key in merged, false, key);
for (const loc of ['en', 'zh-CN', 'zh-TW']) {
    const words = l => JSON.parse(fs.readFileSync(path.join(__dirname, '../locales', `${l}.json`), 'utf8'));
    const keys = l => Object.keys(words(l)).filter(k => /^webview\.chart\.|tieReports/.test(k)).sort();
    assert.deepEqual(keys(loc), keys('ja'), loc);
}

// The world tab: bonds and whereabouts of people never heard of are not sent.
{
    const wv = require(path.join(out, 'worldView.js')), messages = [];
    const place = { id: 'loc_port', name: 'Port', regionId: 'reg_a', type: 'settlement' };
    write('world_forge.json', { format: 'lorerelay-world-forge/1.0', meta: { worldName: 'W', theme: 'fantasy', worldSeed: 's' }, geography: { regions: [{ id: 'reg_a', name: 'A', type: 'coastal', x: 1, y: 1, connectedTo: [] }], locations: [place, { ...place, id: 'loc_hill', name: 'Hill' }] }, factions: [], loreHistory: [] });
    const registry = JSON.parse(fs.readFileSync(path.join(ws, 'npc_registry.json'), 'utf8'));
    // The GM may have moved someone's feelings before they ever appeared.
    for (const npc of Object.values(registry.npcs)) { npc.locationId = 'loc_port'; npc.disposition.lastInteractionTurn = 2; }
    write('npc_registry.json', registry);
    write('world_state.json', { format: 'lorerelay-world-state/1.0', worldTurn: 3, factions: {}, regions: {}, npcRelationships: { 'npc_mina|npc_ren': 80, 'npc_mina|npc_towa': 80, 'npc_ren|npc_towa': -80 },
        playerNpcMilestones: { npc_mina: ['trusted_companion'], npc_towa: ['nemesis'] },
        recentChanges: [['npc_mina', 'ミナの知らせ'], ['npc_towa', 'トワの知らせ']].map(([id, message]) => ({ id: 'c_' + id, worldTurn: 3, category: 'npc', severity: 'info', source: 'simulation', message, npcIds: [id] })) });
    rules({ enableWorldForge: true, enableEmergentSimulation: true, enableNpcRelationships: true, enableNpcAgency: true });
    require(path.join(out, 'worldForge.js')).clearWorldForgeCache?.();
    require(path.join(out, 'worldState.js')).clearWorldStateCache?.();
    require(path.join(out, 'npcRegistry.js')).clearNpcRegistryCache?.();
    write('game_state.json', { ...read(), entries: [user(1, 'x'), gm(1, 'ミナとレンがいた。')], world: { currentLocationId: 'loc_port' } });
    wv.initWorldView({ getPanel: () => ({ webview: { postMessage: m => { messages.push(m); }, asWebviewUri: u => u } }) });
    wv.pushWorldViewToWebview('loc_port');
    const shown = messages.filter(m => m.type === 'worldView').pop();
    assert.deepEqual(shown.npcBonds.map(b => [b.nameA, b.nameB].sort()), [['ミナ', 'レン']]);
    assert.deepEqual(shown.npcWhereabouts.entries.map(e => e.name).sort(), ['ミナ', 'レン']);
    assert.deepEqual(shown.npcsAtLocation.map(n => n.name).sort(), ['ミナ', 'レン']);
    assert.deepEqual(shown.playerBonds.map(b => b.name), ['ミナ']);
    assert.deepEqual(shown.recentChanges.map(c => c.message), ['ミナの知らせ']);
    assert.equal(JSON.stringify({ ...shown, npcTtsCatalog: [] }).includes('トワ'), false, 'nowhere on the tab');
    const overlay = () => JSON.stringify(require(path.join(out, 'mapOverlayBridge.js')).buildWorkspaceMapOverlay('loc_port'));
    assert.equal(overlay().includes('トワ'), false);
    // Only as much of a name as was read, on the map and in the news too.
    registry.npcs.npc_mina.name = 'ミナ・フォスター';
    write('npc_registry.json', registry);
    const ws1 = JSON.parse(fs.readFileSync(path.join(ws, 'world_state.json'), 'utf8'));
    ws1.recentChanges[0].message = 'ミナ・フォスターの知らせ';
    write('world_state.json', ws1);
    require(path.join(out, 'npcRegistry.js')).clearNpcRegistryCache?.();
    require(path.join(out, 'worldState.js')).clearWorldStateCache?.();
    wv.pushWorldViewToWebview('loc_port');
    const partly = messages.filter(m => m.type === 'worldView').pop();
    assert.deepEqual(partly.recentChanges.map(c => c.message), ['ミナの知らせ']);
    assert.equal(JSON.stringify({ ...partly, npcTtsCatalog: [] }).includes('フォスター'), false);
    assert.equal(overlay().includes('ミナ'), true);
    assert.equal(overlay().includes('フォスター'), false);
}

// The screen's own actions go through the gate, and a refused one changes nothing.
(async () => {
    const posted = [], post = m => posted.push(m), gate = { run: async (_w, _a, fn) => { try { await fn(); return { status: 'completed' }; } catch (error) { return { status: 'failed', error }; } } };
    write('game_state.json', { schemaVersion: 2, entries: [user(1, '聞く'), gm(1, REPLY)], status: {}, options: [] });
    await handleChart({ action: 'tie', a: 'npc:npc_mina', b: 'npc:npc_ren', tie: '親友', tone: 'warm' }, gate, post, async () => false);
    assert.equal(posted.at(-1).type, 'chartError');
    assert.equal('narrativeTies' in read(), false);
    await handleChart({ action: 'tie', a: 'npc:npc_mina', b: 'npc:npc_ren', tie: '親友', tone: 'warm' }, gate, post, async () => true);
    assert.deepEqual(posted.at(-1).ties?.map(t => [t.tie, t.tone]), [['親友', 'warm']], JSON.stringify(posted.at(-1)));
    await handleChart({ action: 'hide', id: 'npc:npc_towa' }, gate, post, async () => true);
    assert.equal(posted.at(-1).type, 'chartError', 'someone unknown cannot be named');
    const before = posted.length;
    await handleChart({ action: 'delete', id: 'x' }, gate, post, async () => true);
    assert.equal(posted.length, before);
    console.log('PASS narrative ties');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => fs.rmSync(ws, { recursive: true, force: true }));
