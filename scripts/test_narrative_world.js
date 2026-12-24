'use strict';
// Days, towns, talk of the town and changed places: what is counted, what is offered, what is never offered, what is undone.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-world-time-'));
const anything = () => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => '' : anything()), apply: () => anything(), construct: () => anything() });
const known = {
    workspace: { workspaceFolders: [{ uri: { fsPath: ws, toString: () => `file://${ws}` }, name: 'w', index: 0 }], isTrusted: true, getConfiguration: () => ({ get: (_k, d) => d, inspect: () => undefined, update: async () => {} }) },
    env: { language: 'ja' }, extensions: { getExtension: () => undefined },
};
const vscode = new Proxy(known, { get: (t, k) => (k in t ? t[k] : anything()) });
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'vscode' ? vscode : load.call(this, name, ...rest); };
const out = path.join(__dirname, '..', 'out');
const core = require(path.join(out, 'narrativeWorldCore.js'));
const people = require(path.join(out, 'narrativeInitiativeCore.js'));
const memoryCore = require(path.join(out, 'narrativeMemoryCore.js'));
const { normalizeGameRules } = require(path.join(out, 'gameRulesCore.js'));
const { clearGameRulesCache } = require(path.join(out, 'gameRules.js'));
const { worldGenesisRules } = require(path.join(out, 'worldGenesisExperienceCore.js'));
const { buildVscodeLmTurnResult, mergeVscodeLmGameState } = require(path.join(out, 'vscodeLmTurnResultCore.js'));
const sync = require(path.join(out, 'gameStateSync.js'));
const prompt = require(path.join(out, 'gmPromptBuilder.js'));
const { processTurnResult } = require(path.join(out, 'statePatch.js'));

const npcNames = { npc_mina: 'ミナ' };
const ctx = (extra = {}) => ({ on: true, people: { level: 'off', npcNames, companions: {}, playerIds: ['hero'] }, ...extra });
const fresh = () => ({ schemaVersion: 2, status: {}, options: [], entries: [] });
const envelope = (scope, text, targetId) => ({ text, speakerId: 'player', scope, ...(targetId ? { targetId } : {}), participantIds: [], adventureGeneration: '1', branchGeneration: '' });

/** One accepted exchange, as statePatch does it. */
function turn(state, { action = '棚を調べる', reply = '静かな時間が過ぎた。', days = 0, utterance, id, use, proposals = [], ...report } = {}, c = ctx()) {
    const n = state.entries.filter(e => e.role === 'gm').length + 1, turnId = id ?? `turn-${n}`;
    const before = { ...state, entries: [...state.entries] };
    const after = { ...state, entries: [...state.entries, { id: `user-${turnId}`, role: 'user', sender: 'P', content: action, ...(utterance ? { utterance } : {}) }, { id: turnId, role: 'gm', sender: 'GM', content: reply }] };
    if (proposals.length) after.narrativeMemory = memoryCore.appendNarrativeProposals(after, proposals, 'auto', npcNames, turnId, action, {});
    after.narrativeWorld = core.recordWorldTurn(before, after, { elapsedDays: days, playerAction: action, ...report }, turnId, c);
    after.narrativeInitiative = people.applyInitiativeReport(before, after, use, turnId, c.people, wanted => core.resolveWorldReport(before, after, wanted, turnId, action, c));
    for (const key of ['narrativeWorld', 'narrativeInitiative']) if (after[key] === undefined) delete after[key];
    return after;
}
const run = (state, steps, c) => steps.reduce((s, step) => turn(s, step, c), state);
const day = state => state.narrativeWorld.marks.at(-1).day;
const offer = (state, action, c = ctx()) => core.offerWorld(state, action, c);
const REST = '宿屋で休む';
const RESCUE = { reply: '橋から落ちた2人を引き上げると、人だかりから拍手が起きた。', area: '港町', news: { content: '旅人が橋から落ちた2人を助けた', quote: '橋から落ちた2人を引き上げる', size: 'big' } };
const quiet = (n, extra = {}) => Array.from({ length: n }, () => extra);

// Days and towns. Missing or odd reports cost nothing but the count.
let s = run(fresh(), [{ area: '港町' }, {}, { days: 1, action: REST, area: ' 港町 ' }, { days: 3, area: '' }, { days: 0, area: '山の村' }]);
assert.deepEqual(s.narrativeWorld.marks.map(m => [m.day, m.area]), [[1, '港町'], [2, '港町'], [5, ''], [5, '山の村']], 'one mark per change of day or town');
assert.equal(core.daysBetween(s.narrativeWorld, '港町', '山の村', ctx()), 3);
assert.equal(core.daysBetween(s.narrativeWorld, '山の村', '港町', ctx()), 3);
assert.equal(core.daysBetween(s.narrativeWorld, '港町', '都', ctx()), undefined);
s = run(s, [{ days: 2, area: '都' }]);
assert.equal(core.daysBetween(s.narrativeWorld, '港町', '都', ctx()), 5, 'roads add up');
s = run(s, [{ area: 7, news: 'x' }, { area: '北の港町', days: 1 }]);
assert.deepEqual(s.narrativeWorld.marks.slice(-2).map(m => m.area), ['都', '北の港町'], 'a similar name is another town');
assert.match(core.formatWorldTime(s, ctx()), /Now: day 8, in 北の港町\./);
assert.match(core.formatWorldTime(s, ctx()), /Visited so far: 港町, 山の村, 都, 北の港町\./);
assert.match(core.formatWorldTime(fresh(), ctx()), /Now: day 1, area not recorded yet\./);
assert.ok(core.formatWorldTime(fresh(), ctx()).length < 1200);

// Off: nothing said, nothing kept, nothing added.
const off = ctx({ on: false });
assert.equal(core.formatWorldTime(s, off), '');
assert.equal('narrativeWorld' in run(fresh(), [RESCUE, { days: 9 }], off), false);
assert.deepEqual(core.offerWorld(s, '噂を聞く', off).candidates, []);

// Word travels: the next day at home, twice the journey elsewhere, five days where no road is known.
const saved = run(fresh(), [RESCUE]);
const at = (state, days, area = '港町') => turn(state, { days, area });
const heard = (state, action = '酒場で何か噂はないか尋ねる') => offer(state, action).candidates;
assert.deepEqual(heard(saved), [], 'nobody knows yet on the same day');
assert.match(heard(at(saved, 1))[0].text, /close to the facts/);
const roads = run(fresh(), [{ area: '山の村' }, { days: 3, area: '港町' }, RESCUE]);
assert.deepEqual(heard(at(roads, 3, '山の村')), [], 'the traveller is faster than the talk');
const village = run(roads, [{ days: 3, area: '山の村' }, { days: 3 }]);
assert.match(heard(village)[0].text, /What really happened in 港町 6 day\(s\) ago: 旅人が橋から落ちた2人を助けた .* What people in 山の村 say: mostly right, but/);
assert.deepEqual(heard(run(saved, [{ days: 4, area: '都' }])), []);
const far = run(saved, [{ days: 4, area: '都' }, { days: 4 }]);
assert.match(heard(far)[0].text, /much exaggerated/);
assert.deepEqual(heard(turn(far, { days: 120 })), [], 'old news is no news');
const small = run(fresh(), [{ ...RESCUE, news: { ...RESCUE.news, size: 'small' } }]);
assert.equal(heard(at(small, 1)).length, 1);
assert.deepEqual(heard(run(small, [{ days: 4, area: '都' }, { days: 8 }])), [], 'small talk stays near');
assert.deepEqual(heard(at(small, 31)), []);

// Unasked it waits for a pause and for the shared spacing. Asked, it comes at once, and only once per town.
assert.deepEqual(offer(at(saved, 1), '棚を調べる').candidates, []);
assert.deepEqual(offer(at(saved, 1), REST).candidates, [], 'too soon');
const later = run(at(saved, 1), quiet(12));
assert.equal(offer(later, REST).candidates.length, 1);
assert.equal(offer(later, REST).first, false, 'a person with a reason to come goes first');
assert.equal(offer(later, '酒場で噂を聞く').first, true);
for (const action of ['酒場で変わった話はないか尋ねる', '有什么消息吗', 'Any news?']) assert.equal(offer(later, action).first, true, action);
assert.deepEqual(offer(later, '敵を攻撃しながら噂を聞く').candidates, []);
assert.deepEqual(offer(later, '[whisper:ミナ] 何か噂は？').candidates, []);
const [talk] = heard(later);
const told = turn(later, { action: '酒場で噂を聞く', reply: '「橋で三人も助けたってさ」と客が笑う。', use: { id: talk.id, quote: '橋で三人も助けた' } });
assert.deepEqual(told.narrativeInitiative.events.map(e => [e.kind, e.area, e.recordId]), [['rumor', '港町', saved.narrativeWorld.news[0].id]]);
assert.deepEqual(heard(told), [], 'once per town');
assert.equal(heard(run(told, [{ days: 4, area: '都' }, { days: 4 }])).length, 1, 'another town has not told it yet');
assert.equal(turn(later, { action: '酒場で噂を聞く', reply: '客は黙っている。', use: { id: talk.id, quote: '橋で三人も助けた' } }).narrativeInitiative, undefined, 'a quote that is not there');
assert.equal(turn(later, { action: '酒場で噂を聞く', reply: '客が笑う。', use: { id: 'r-00000000', quote: '客が笑う' } }).narrativeInitiative, undefined);

// What was private never becomes talk.
const news = extra => run(fresh(), [{ ...RESCUE, ...extra }]).narrativeWorld.news.length;
assert.equal(news({}), 1);
assert.equal(news({ confided: true }), 0, 'someone was told something others do not know');
assert.equal(news({ news: { ...RESCUE.news, quote: '橋が崩れた' } }), 0);
assert.equal(news({ action: '「誰にも言わないで」と頼む' }), 0);
for (const scope of ['thought', 'whisper', 'covert'])
    assert.equal(news({ action: '（非公開）', utterance: envelope(scope, '手紙をなくした', scope === 'whisper' ? 'npc:npc_mina' : undefined) }), 0, scope);
assert.equal(news({ action: '[covert] 橋へ行く' }), 0);
const whisperedLog = at(saved, 1).entries.map(e => e.id === 'user-turn-1' ? { ...e, utterance: envelope('whisper', '手紙をなくした', 'npc:npc_mina') } : e);
assert.deepEqual(heard(at(saved, 1), '噂を聞く').length, 1);
assert.deepEqual(offer(at(saved, 1), '噂を聞く', { ...ctx(), people: { ...ctx().people, history: whisperedLog } }).candidates, [], 'only the message log knows of the whisper');

{
    const before = fresh(), asked = { id: 'user-turn-1', role: 'user', sender: 'P', content: '橋へ行く' };
    const after = { ...before, entries: [asked, { id: 'turn-1', role: 'gm', sender: 'GM', content: RESCUE.reply }] };
    const record = (history, playerAction = '橋へ行く') => core.recordWorldTurn(before, after, { elapsedDays: 0, playerAction, news: RESCUE.news, area: '港町' }, 'turn-1', { ...ctx(), people: { ...ctx().people, history } }).news.length;
    assert.equal(record([asked]), 1);
    assert.equal(record([{ ...asked, utterance: envelope('whisper', '手紙をなくした', 'npc:npc_mina') }]), 0, 'the log alone knows of the whisper, and has no reply yet');
    assert.equal(record([asked], "[Author's Note: 静かに]\n[covert]\n橋へ行く"), 0, 'a note before the tag');
}

// Undo, edit, exclusion and correction take the talk and the days with them.
const cut = (state, count) => { const entries = state.entries.slice(0, -2 * count); return { ...state, entries, narrativeWorld: core.reconcileNarrativeWorld(state.narrativeWorld, entries), narrativeInitiative: people.reconcileNarrativeInitiative(state.narrativeInitiative, entries) }; };
assert.deepEqual(cut(far, 2).narrativeWorld, saved.narrativeWorld);
assert.equal(day(cut(far, 1)), 5);
assert.deepEqual(cut(told, 1).narrativeInitiative.events, []);
const edit = (state, change) => ({ ...state, entries: state.entries.map(e => e.id === 'turn-1' ? { ...e, ...change } : e) });
assert.deepEqual(heard(edit(at(saved, 1), { content: '何も起きなかった。' })), []);
assert.deepEqual(heard(edit(at(saved, 1), { excludedFromPrompt: true })), []);
const redone = turn(cut(at(saved, 1), 1), { days: 5, id: 'turn-2' });
assert.equal(day(redone), 6, 'a reused turn number starts from the state before it');
const corrected = turn(at(saved, 1), { action: '訂正する' });
const [wrong] = corrected.entries.filter(e => e.id === 'turn-1'), wrongHash = memoryCore.narrativeDigest(wrong.content);
corrected.narrativeMemory = { format: 1, records: [{ id: 'c1', kind: 'correction', person: { id: 'npc:npc_mina', name: 'ミナ' }, content: '助けたのは1人', quote: '2人を引き上げる', role: 'gm', sourceId: 'turn-1', sourceHash: wrongHash, anchorId: 'turn-1', anchorHash: wrongHash, status: 'open', approval: 'accepted' }] };
assert.ok(memoryCore.correctedSourceIds(corrected).has('turn-1'));
assert.deepEqual(heard(corrected), []);

// Coming back after some days: one small change, bigger with time, kept for the next visit.
const away = (days, extra = []) => run(fresh(), [{ area: '港町' }, ...extra, { area: '都', days: 1 }, { days: days - 1 }]);
const back = (state, extra = {}) => turn(state, { action: '港町へ向かう', area: '港町', reply: '港の看板が新しい。', ...extra });
assert.deepEqual(offer(away(1), '港町へ向かう').candidates, [], 'two days, with the way back, change nothing');
let change = offer(away(5), '港町へ向かう');
assert.equal(change.first, true);
assert.match(change.candidates[0].text, /^港町, about 6 days/);
assert.match(change.candidates.at(-1).text, /a small change.*No grounds needed/);
assert.match(core.formatWorldOffer(change), /No named person dies, marries, moves away/);
const arrived = back(away(5));
assert.equal(offer(arrived, '棚を調べる').candidates[0].id, change.candidates[0].id, 'the first reply after arriving');
assert.equal(offer(turn(arrived), '棚を調べる').candidates.length, 1, 'and the next');
assert.deepEqual(offer(turn(turn(arrived)), '棚を調べる').candidates, [], 'then the moment has passed');
const seen = back(away(5), { use: { id: change.candidates[0].id, quote: '港の看板が新しい' } });
assert.deepEqual(seen.narrativeInitiative.events.map(e => [e.kind, e.area]), [['change', '港町']]);
assert.deepEqual(offer(seen, '棚を調べる').candidates, [], 'one change per return');
assert.match(core.formatWorldTime(seen, ctx()), /Changed in 港町 since the first visit, and still so: "港の看板が新しい"/);
assert.doesNotMatch(core.formatWorldTime(turn(seen, { area: '都', days: 1 }), ctx()), /still so/);
assert.equal(back(away(5), { area: '', use: { id: change.candidates[0].id, quote: '港の看板が新しい' } }).narrativeInitiative, undefined, 'still on the road');
const grown = offer(away(12, [RESCUE]), '港町へ戻る');
assert.match(grown.candidates[0].text, /a noticeable change.*what became of this: 旅人が橋から落ちた2人を助けた/);
assert.match(offer(away(40, [RESCUE]), '港町へ戻る').candidates[0].text, /a clear change/);
assert.equal(people.repliesSinceEvent(seen), seen.entries.filter(e => e.role === 'gm').length + 1, 'scenery does not delay people');
const promised = away(5, [{ action: '青い風鈴を必ず返すと言う', reply: 'ミナは頷いた。', proposals: [{ kind: 'promise', promisedBy: 'player', npcId: 'npc_mina', sourceRole: 'user', content: '青い風鈴を必ず返す', quote: '青い風鈴を必ず返す' }] }, ...quiet(4)]);
assert.match(offer(promised, '港町へ戻る').candidates[0].text, /something around this, not the people in it: 青い風鈴を必ず返す/);

// With a map and a running world, those know better than the GM's words.
const places = [{ id: 'a', name: '港町', regionId: 'r1' }, { id: 'b', name: '都', regionId: 'r3' }];
const regions = [{ id: 'r1', connectedTo: ['r2'] }, { id: 'r2', connectedTo: ['r3'] }, { id: 'r3' }];
const sim = (worldDay, events = []) => ctx({ worldDay, places, regions, events });
let w = turn({ ...fresh(), world: { currentLocationId: 'a' } }, { area: '別の町', worldDayAfter: 21 }, sim(20));
assert.deepEqual([w.narrativeWorld.marks[0].area, w.narrativeWorld.marks[0].day, w.narrativeWorld.marks[0].worldDay], ['港町', 2, 21]);
w = turn(w, { worldDayAfter: 25, days: 99 }, sim(21));
assert.equal(day(w), 6, 'the simulation counts the days');
assert.equal(day(turn(w, { worldDayAfter: 30 }, sim(30))), 11, 'days that passed outside a turn count too');
assert.doesNotMatch(core.formatWorldTime(w, sim(25)), /turn_result\.area/);
assert.match(core.formatWorldTime(w, sim(25)), /Now: day 25, in 港町/);
assert.equal(core.daysBetween({ version: 1, marks: [], news: [] }, '港町', '都', sim(1)), 6);
const flood = [{ id: 'flood', message: '都で洪水が起きた', worldTurn: 20, severity: 'critical', regionId: 'r3', locationId: 'b' }, { id: 'x', message: '市場は静か', worldTurn: 20, severity: 'info', regionId: 'r1' }];
assert.match(core.formatWorldTime(w, sim(25, flood)), /nobody in 港町 has heard of it yet: 都で洪水が起きた$/);
assert.deepEqual(offer(w, '噂を聞く', sim(25, flood)).candidates, []);
assert.equal(offer(w, '噂を聞く', sim(32, flood)).candidates.length, 1);
assert.doesNotMatch(core.formatWorldTime(w, sim(32, flood)), /has heard of it yet/);

// A long adventure stays small and keeps its distances and its memory of places.
let long = run(fresh(), [{ area: '始まりの村' }, { area: '港町', days: 4 }]);
const started = Date.now();
for (let i = 0; i < 460; i++) long = { ...turn(long, { area: i % 2 ? '港町' : '都', days: 2, ...(i % 3 ? {} : { reply: `通りで騒ぎ${i}が起きた。`, news: { content: `騒ぎ${i}`, quote: `騒ぎ${i}が起きた`, size: 'big' } }) }) };
assert.ok(long.narrativeWorld.marks.length <= 400 && long.narrativeWorld.news.length <= 100);
assert.equal(core.daysBetween(long.narrativeWorld, '始まりの村', '港町', ctx()), 4);
assert.equal(offer(long, '始まりの村へ戻る').candidates.length > 0, true);
assert.ok(JSON.stringify(long.narrativeWorld).length < 80000);
const early = long.entries.slice(0, 40);
const rewound = core.reconcileNarrativeWorld(long.narrativeWorld, early);
assert.equal(rewound.archive, undefined, 'journeys after the point of return are not remembered');
assert.equal(core.reconcileNarrativeWorld(long.narrativeWorld, long.entries.slice(0, -2)).archive.until, long.narrativeWorld.archive.until);
const one = Date.now(); offer(long, '噂を聞く'); assert.ok(Date.now() - one < 1500, `one offer took ${Date.now() - one} ms`);
console.log(`460 turns in ${Date.now() - started} ms`);

// Broken files are read as far as they go.
for (const raw of [null, 5, [], { marks: 'x', news: [null, { id: 1 }] }, { marks: [{ turnId: 'turn-1', day: -1 }], archive: { seen: [], roads: 3 } }, { archive: { seen: { a: 'x' }, roads: [[1]] } }])
    assert.deepEqual(core.reconcileNarrativeWorld(raw, saved.entries).marks, []);

// The setting.
assert.equal(normalizeGameRules({}).worldMovesOn, false);
assert.equal(normalizeGameRules({ worldMovesOn: true }).worldMovesOn, true);
assert.equal(normalizeGameRules({ enableRpgMechanics: true }, normalizeGameRules({ worldMovesOn: true })).worldMovesOn, true);
assert.equal(worldGenesisRules().worldMovesOn, true);

// The whole GM prompt and the real commit, with files.
const write = (name, value) => { fs.mkdirSync(path.dirname(path.join(ws, name)), { recursive: true }); fs.writeFileSync(path.join(ws, name), JSON.stringify(value)); };
const read = () => JSON.parse(fs.readFileSync(path.join(ws, 'game_state.json'), 'utf8'));
const rules = value => { write('game_rules.json', { enableNpcRegistry: true, ...value }); clearGameRulesCache(); };
const live = run(fresh(), [{}, {}]);
delete live.narrativeWorld;
write('game_state.json', live); write('game_history.json', live.entries);
write('characters/party.json', ['hero']); write('characters/hero.json', { id: 'hero', name: 'アオ', controlledBy: 'player' });
sync.setGameEntryHistory(live.entries);
const commit = (turnId, playerAction, reply, extra = {}) => {
    const user = { id: `u-${turnId}`, role: 'user', sender: 'P', content: playerAction };
    const now = read(); write('game_state.json', { ...now, entries: [...now.entries, user] });
    assert.ok(processTurnResult({ turnId, playerAction, narration: reply, statePatch: [], ...extra }), turnId);
    sync.setGameEntryHistory(read().entries); write('game_history.json', read().entries);
};
rules({});
const plain = prompt.buildGmPromptContext(REST);
assert.doesNotMatch(plain, /Where and when|Talk of the town/);
rules({ worldMovesOn: false });
assert.equal(prompt.buildGmPromptContext(REST), plain, 'off changes nothing');
commit('t-off', REST, '朝が来た。', { elapsedWorldTurns: 1, area: '港町', news: { content: 'x', quote: '朝が来た', size: 'big' } });
assert.equal('narrativeWorld' in read(), false);
rules({ worldMovesOn: true });
assert.match(prompt.buildGmPromptContext(REST), /\[Where and when\]\nNow: day 1, area not recorded yet/);
commit('t-1', '橋へ行く', RESCUE.reply, { area: '港町', news: RESCUE.news });
commit('t-2', REST, '朝が来た。', { elapsedWorldTurns: 1 });
assert.deepEqual(read().narrativeWorld.marks.map(m => [m.turnId, m.day, m.area]), [['t-1', 1, '港町'], ['t-2', 2, '港町']]);
const asked = prompt.buildGmPromptContext('酒場で噂を聞く');
assert.match(asked, /\[Talk of the town\]/);
const rumorId = /- (r-[0-9a-f]{8}):/.exec(asked)[1];
commit('t-3', '酒場で噂を聞く', '「橋で何人も助けたらしい」と客が言う。', { initiative: { id: rumorId, quote: '橋で何人も助けたらしい' }, statePatch: [{ op: 'add', path: '/narrativeWorld', value: { version: 1, marks: [], news: [] } }] });
assert.equal(read().narrativeInitiative.events[0].kind, 'rumor');
assert.equal(read().narrativeWorld.marks.length, 2, 'the GM cannot rewrite the record');
assert.doesNotMatch(prompt.buildGmPromptContext('酒場で噂を聞く'), /Talk of the town/);
fs.writeFileSync(path.join(ws, 'game_rules.json'), JSON.stringify({ worldMovesOn: true, npcInitiative: 'subtle' })); clearGameRulesCache();
commit('t-4', '棚を調べる', '何もない。');
{
    // The save lost the mark of a whisper, the message log still has it.
    const log = JSON.parse(fs.readFileSync(path.join(ws, 'game_history.json'), 'utf8'));
    write('game_history.json', [...log, { id: 'u-t-4b', role: 'user', sender: 'P', content: '[whisper]', utterance: envelope('whisper', '手紙をなくした', 'npc:npc_mina') }]);
    commit('t-4b', '橋へ行く', '橋が光った。', { news: { content: '橋が光った', quote: '橋が光った', size: 'big' } });
    assert.equal(read().narrativeWorld.news.some(n => n.turnId === 't-4b'), false);
}

// A running simulation counts the days itself, and its map names the place.
{
    const sample = name => JSON.parse(fs.readFileSync(path.join(__dirname, '../sample-scenarios/trade-routes', name), 'utf8'));
    const forge = sample('world_forge.json');
    write('world_forge.json', forge); write('world_state.json', sample('world_state.json'));
    rules({ worldMovesOn: true, enableWorldForge: true, enableEmergentSimulation: true });
    const [home] = forge.geography.locations;
    write('game_state.json', { ...read(), world: { currentLocationId: home.id } });
    const said = prompt.buildGmPromptContext(REST);
    assert.ok(said.includes(`Now: day 10, in ${home.name}.`)); assert.doesNotMatch(said, /Set turn_result\.area/);
    commit('t-5', REST, '三日が過ぎた。', { elapsedWorldTurns: 3, area: '別の町' });
    const mark = read().narrativeWorld.marks.at(-1);
    assert.deepEqual([mark.worldDay, mark.area], [13, home.name]);
    fs.writeFileSync(path.join(ws, 'world_forge.json'), '{broken');
    commit('t-6', '棚を調べる', '何もない。');
    assert.equal(read().entries.at(-1).id, 't-6', 'an unreadable map costs the record, not the turn');
}

// The chat-model route carries the new fields and never takes the record from the model.
const llm = { turn_result: { area: '港町', news: RESCUE.news }, narrativeWorld: { version: 1, marks: [] }, entries: [] };
const made = buildVscodeLmTurnResult({ turnId: 'x', playerAction: 'a', narrative: 'b', locale: 'ja', llmJson: llm, prev: fresh() });
assert.deepEqual([made.area, made.news], ['港町', RESCUE.news]);
const merged = mergeVscodeLmGameState(fresh(), { ...llm, area: 'x', news: {} }, 'b', 'x', 'ja');
for (const key of ['narrativeWorld', 'area', 'news']) assert.equal(key in merged, false, key);
fs.rmSync(ws, { recursive: true, force: true });
console.log('narrative world tests passed');
