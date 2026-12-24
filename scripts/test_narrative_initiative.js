'use strict';
// People who act first: what may be offered, how it is spaced, what is recorded, and what never leaves the host.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-initiative-'));
const anything = () => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => '' : anything()), apply: () => anything(), construct: () => anything() });
const known = {
    workspace: { workspaceFolders: [{ uri: { fsPath: ws, toString: () => `file://${ws}` }, name: 'w', index: 0 }], isTrusted: true, getConfiguration: () => ({ get: (_k, d) => d, inspect: () => undefined, update: async () => {} }) },
    env: { language: 'ja' }, extensions: { getExtension: () => undefined },
};
const vscode = new Proxy(known, { get: (t, k) => (k in t ? t[k] : anything()) });
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'vscode' ? vscode : load.call(this, name, ...rest); };
const out = path.join(__dirname, '..', 'out');
const core = require(path.join(out, 'narrativeInitiativeCore.js'));
const memoryCore = require(path.join(out, 'narrativeMemoryCore.js'));
const { normalizeGameRules } = require(path.join(out, 'gameRulesCore.js'));
const { clearGameRulesCache } = require(path.join(out, 'gameRules.js'));
const sync = require(path.join(out, 'gameStateSync.js'));
const prompt = require(path.join(out, 'gmPromptBuilder.js'));
const { processTurnResult } = require(path.join(out, 'statePatch.js'));
const { worldGenesisRules } = require(path.join(out, 'worldGenesisExperienceCore.js'));

const npcNames = { npc_mina: 'ミナ', npc_ren: 'レン', npc_towa: 'トワ' };
const SECRET = '灯台守の手紙をなくした';
const envelope = (scope, text, targetId) => ({ text, speakerId: 'player', scope, ...(targetId ? { targetId } : {}), participantIds: [], adventureGeneration: '1', branchGeneration: '' });
const ctx = (extra = {}) => ({ level: 'subtle', npcNames, companions: {}, playerIds: ['hero'], ...extra });

function turn(state, action, reply, proposals = [], utterance) {
    const n = state.entries.filter(e => e.role === 'gm').length + 1;
    state.entries.push({ id: `user-${n}`, role: 'user', sender: 'P', content: action, ...(utterance ? { utterance } : {}) },
        { id: `turn-${n}`, role: 'gm', sender: 'GM', content: reply });
    state.narrativeMemory = memoryCore.appendNarrativeProposals(state, proposals, 'auto', npcNames, `turn-${n}`, utterance ? `${action}\n${utterance.text}` : action, { ally: 'セラ' });
    return state;
}
const quiet = (state, count) => { for (let i = 0; i < count; i++) turn(state, '本を読む', `静かな時間が過ぎた。${state.entries.length}`); return state; };
const promised = (extra = {}) => ({ kind: 'promise', promisedBy: 'player', npcId: 'npc_mina', sourceRole: 'user', content: '青い風鈴を必ず返す', quote: '青い風鈴を必ず返す', ...extra });
const base = (wait = 14) => quiet(turn({ schemaVersion: 2, status: {}, options: [], entries: [] }, '青い風鈴を必ず返すと言う', 'ミナは頷いた。', [promised()]), wait);
const REST = '宿屋で休む';
const offer = (state, action = REST, extra) => core.offerInitiative(state, action, ctx(extra));

// An adventure with no world day and no recorded places still hears from the person it made a promise to.
const state = base();
const [contact] = offer(state);
assert.equal(contact.personId, 'npc:npc_mina');
assert.match(contact.text, /the protagonist promised this and ミナ is waiting for it\): 青い風鈴を必ず返す/);
const theirs = quiet(turn({ schemaVersion: 2, status: {}, options: [], entries: [] }, '星の本の話をする', 'レン「今度、星の本を貸そう」', [{ kind: 'promise', promisedBy: 'npc', npcId: 'npc_ren', sourceRole: 'gm', content: '星の本を貸す', quote: '星の本を貸そう' }]), 14);
assert.match(offer(theirs)[0].text, /レン promised this to the protagonist/);
delete theirs.narrativeMemory.records[0].promisedBy;
assert.match(offer(theirs)[0].text, /open promise between them/, 'older records do not say who promised');
assert.deepEqual(offer(state), offer(state), 'the same state offers the same things');

// Off, too early, or a moment that belongs to the player.
assert.deepEqual(offer(state, REST, { level: 'off' }), []);
assert.deepEqual(offer(base(5)), []);
for (const action of ['「おやすみ」と言って休む', 'レン、宿へ行こう', 'レンに話を聞いてから休む', '休める場所はある？', '敵を攻撃して移動する',
    `[whisper:npc:npc_ren]\n${REST}`, `[thought]\n${REST}`, `[covert]\n${REST}`, `[Author's Note: 宿屋で休む場面にする]\n`, '']) {
    assert.deepEqual(offer(state, action), [], action);
}
assert.deepEqual(offer({ ...state, gameOver: { active: true } }), []);
assert.deepEqual(offer({ ...state, mood: 'battle' }), []);
for (const action of ['焚き火を囲んで夜を明かす', '少し待つ', '昼食にする', 'カフェを出て、灯台へ向かう。', '1. 宿屋で休む', 'I set out for the harbor', 'rest at the inn', '在旅馆休息', '前往燈塔', '離開咖啡館',
    "[Author's Note: 会話は短く「簡潔に」？]\n宿屋で休む", '宿屋で休む\n\n(AI Companions React):\n[セラ]: "Shall we talk?"']) {
    assert.equal(offer(state, action).length, 1, action);
}
// Without a break in the scene: nothing at first, then only something that can be delivered. A changed place is a break.
assert.deepEqual(offer(state, '棚を調べる'), []);
const [letter] = offer(base(26), '棚を調べる');
assert.match(letter.text, /parcel\. Grounds/);
assert.doesNotMatch(letter.text, /drop by|chance/);
const moved = ['カフェ', '灯台'].map((location, i) => ({ id: `m${i}`, role: 'gm', content: '', status: { location } }));
assert.equal(offer(state, '棚を調べる', { history: moved }).length, 1);

// Someone who was just there, a companion, and the protagonist are not visitors.
assert.deepEqual(offer(turn(base(), '窓を見る', 'ミナが手を振った。')), []);
assert.equal(offer(turn(base(), '窓を見る', 'スタミナが戻った。')).length, 1, 'part of another word is not the person');
assert.deepEqual(offer(state, REST, { companions: { npc_mina: 'ミナ' }, companionTalk: false }), []);
assert.deepEqual(offer(state, REST, { playerIds: ['npc_mina'] }), []);

// A known distance leaves only what can be sent.
const far = { ...base(), world: { currentLocationId: 'lighthouse' } };
assert.match(offer(far, REST, { npcLocations: { npc_mina: 'cafe' } })[0].text, /is elsewhere/);

// Whispered words, their answers, and updates that grew out of them never become a reason.
const secret = quiet(turn({ schemaVersion: 2, status: {}, options: [], entries: [] }, '[whisper:npc:npc_mina]', 'ミナ「誰にも言わない」', [
    promised({ content: SECRET, quote: SECRET }), { kind: 'promise', promisedBy: 'npc', npcId: 'npc_mina', sourceRole: 'gm', content: '手紙の件を黙っている', quote: '誰にも言わない' },
], envelope('whisper', SECRET, 'npc:npc_mina')), 14);
assert.equal(secret.narrativeMemory.records.length, 2);
assert.deepEqual(offer(secret), []);
assert.deepEqual(offer(secret, REST, { companions: { npc_mina: 'ミナ' } }).filter(c => /手紙/.test(c.text)), []);
const grown = secret.narrativeMemory.records[1].id;
turn(secret, '約束の話をする', 'ミナは改めて頷いた。', [{ kind: 'promise', promisedBy: 'npc', targetId: grown, sourceRole: 'gm', content: '手紙の件をまだ黙っている', quote: '改めて頷いた' }]);
assert.equal(secret.narrativeMemory.records.length, 3);
assert.deepEqual(offer(quiet(secret, 14)), []);

// Settled, rejected and pending records are no reason either.
for (const change of [{ status: 'fulfilled' }, { status: 'cancelled' }, { approval: 'rejected' }, { approval: 'pending' }, { needsIdentity: true }]) {
    const s = base(); Object.assign(s.narrativeMemory.records[0], change);
    assert.deepEqual(offer(s), [], JSON.stringify(change));
}

// Recording: the ID must be one the state allows and the quote must be in the reply. The reply stands either way.
const answer = (before, report, reply = '宿の戸を叩いたのは子どもだった。「ミナさんから手紙だよ」', extra) => {
    const after = JSON.parse(JSON.stringify(before)); turn(after, REST, reply);
    const id = after.entries.at(-1).id, result = core.applyInitiativeReport(before, after, report, id, ctx(extra));
    if (result) after.narrativeInitiative = result; else delete after.narrativeInitiative;
    return after;
};
const report = { id: contact.id, quote: 'ミナさんから 手紙だよ' };
const done = answer(state, report);
assert.deepEqual(done.narrativeInitiative.events.map(e => [e.turnId, e.kind, e.personId]), [['turn-16', 'contact', 'npc:npc_mina']]);
for (const bad of [undefined, null, 'x', {}, { id: 'n-deadbeef', quote: 'ミナさんから手紙だよ' }, { id: contact.id, quote: 'ミナが来た' }, { id: contact.id, quote: '。' }, { id: contact.id }]) {
    assert.equal(answer(state, bad).narrativeInitiative, undefined, JSON.stringify(bad));
}
assert.equal(answer(state, report, undefined, { level: 'off' }).narrativeInitiative, undefined);
assert.equal(answer(done, report).narrativeInitiative.events.length, 1, 'too soon after the last event');

// The same promise is raised once, and once more only when its day comes near.
assert.deepEqual(offer(quiet(JSON.parse(JSON.stringify(done)), 40)), []);
const dated = base(); dated.narrativeMemory.records[0].due = { clock: 'world', value: 20 };
const raised = quiet(answer(dated, report), 40);
assert.deepEqual(offer(raised, REST, { worldDay: 10 }), []);
const again = offer(raised, REST, { worldDay: 19 });
assert.equal(again[0].due, true);
const twice = quiet(answer(raised, { id: again[0].id, quote: 'ミナさんから手紙だよ' }, undefined, { worldDay: 19 }), 40);
assert.equal(twice.narrativeInitiative.events.length, 2);
assert.deepEqual(offer(twice, REST, { worldDay: 25 }), []);

// Undo, a changed reply, and an edit elsewhere in the reply.
const entries = done.entries;
assert.equal(core.reconcileNarrativeInitiative(done.narrativeInitiative, entries.slice(0, -2)).events.length, 0);
const edited = text => core.reconcileNarrativeInitiative(done.narrativeInitiative, entries.map(e => e.id === 'turn-16' ? { ...e, content: text } : e)).events.length;
assert.equal(edited('夜は静かに更けた。'), 0);
assert.equal(edited('雨の夜。「ミナさんから手紙だよ」と子どもが言った。'), 1);
assert.deepEqual(core.reconcileNarrativeInitiative({ events: [null, 1, { turnId: 'turn-1' }, { turnId: 'turn-1', kind: 'x', quote: '頷いた' }] }, entries).events, []);
assert.deepEqual(core.reconcileNarrativeInitiative('junk', entries), { version: 1, events: [] });

// Companions: only in a pause, never the muted, nothing when banter is off, and no topic twice in a row.
const pair = { companions: { ally: 'セラ', scout: 'ジョレン' } };
const silent = quiet({ schemaVersion: 2, status: {}, options: [], entries: [] }, 14);
assert.equal(offer(silent, REST, pair)[0].kind, 'talk');
assert.deepEqual(offer(quiet(JSON.parse(JSON.stringify(silent)), 20), '棚を調べる', pair), []);
assert.deepEqual(offer(silent, REST, { ...pair, companionTalk: false }), []);
assert.deepEqual(offer(silent, REST, { ...pair, mutedIds: ['ally', 'scout'] }), []);
assert.doesNotMatch(offer(silent, REST, { ...pair, mutedIds: ['ally'] })[0].text, /セラ/);
assert.deepEqual(core.initiativeParty([{ id: 'hero', char: { name: 'アオ', controlledBy: 'player' } }, { id: 'me', char: { name: 'リク' } }, { id: 'ally', char: { name: 'セラ', controlledBy: 'ai' } }, { id: 'gone' }], 'me'),
    { playerIds: ['hero', 'me'], companions: { ally: 'セラ' } });

// A long adventure in which the GM takes every chance: the spacing holds and nobody dominates.
for (const [level, { any, person }] of Object.entries(core.INITIATIVE_SPACING)) {
    let s = { schemaVersion: 2, status: {}, options: [], entries: [] };
    turn(s, '青い風鈴を必ず返すと言う', '三人は頷いた。', [promised(),
        ...['npc_ren', 'npc_towa'].map(npcId => promised({ npcId, content: `${npcId}との約束` }))]);
    const seen = [];
    for (let i = 0; i < 100; i++) {
        const before = JSON.parse(JSON.stringify(s));
        const picks = offer(before, REST, { level, ...pair });
        assert.ok(picks.length <= 3 && new Set(picks.map(p => p.kind)).size <= 1);
        turn(s, REST, `夜が更けた。${i}回目の知らせ`);
        const n = s.entries.filter(e => e.role === 'gm').length;
        const next = core.applyInitiativeReport(before, s, picks[0] && { id: picks[0].id, quote: `${i}回目の知らせ` }, `turn-${n}`, ctx({ level, ...pair }));
        if (next) s.narrativeInitiative = next;
        if (picks[0]) seen.push({ n, ...picks[0] });
    }
    assert.equal(s.narrativeInitiative.events.length, seen.length, `${level}: every reported event is kept`);
    assert.ok(seen.length >= Math.floor(100 / any) - 1, `${level}: ${seen.length}`);
    seen.forEach((e, i) => {
        if (i > 0) assert.ok(e.n - seen[i - 1].n >= any, `${level}: too close`);
        const last = seen.slice(0, i).reverse().find(p => p.personId && p.personId === e.personId);
        if (last) assert.ok(e.n - last.n >= person, `${level}: same person too soon`);
        const talk = seen.slice(0, i).reverse().find(p => p.kind === 'talk');
        if (e.kind === 'talk' && talk) assert.notEqual(e.topic, talk.topic);
    });
    assert.equal(new Set(seen.filter(e => e.kind === 'contact').map(e => e.recordId)).size, 3, `${level}: each promise once`);
}

// The setting: absent means off, a new adventure starts gently.
assert.equal(normalizeGameRules({}).npcInitiative, 'off');
assert.equal(normalizeGameRules({ npcInitiative: 'loud' }).npcInitiative, 'off');
assert.equal(normalizeGameRules({ npcInitiative: 'normal' }).npcInitiative, 'normal');
assert.equal(normalizeGameRules({ enableRpgMechanics: true }, normalizeGameRules({ npcInitiative: 'normal' })).npcInitiative, 'normal');
assert.equal(worldGenesisRules().npcInitiative, 'subtle');

// The whole GM prompt and the real commit, with files.
const write = (name, value) => { fs.mkdirSync(path.dirname(path.join(ws, name)), { recursive: true }); fs.writeFileSync(path.join(ws, name), JSON.stringify(value)); };
const read = () => JSON.parse(fs.readFileSync(path.join(ws, 'game_state.json'), 'utf8'));
const rules = value => { write('game_rules.json', { enableNpcRegistry: true, ...value }); clearGameRulesCache(); };
const live = base();
write('game_state.json', live); write('game_history.json', live.entries);
write('npc_registry.json', { format: 'lorerelay-npc-registry/1.0', npcs: Object.fromEntries(Object.entries(npcNames).map(([id, name]) => [id, { name, disposition: { playerTrust: 50, playerRomance: 0, playerFear: 0, mood: 'neutral' }, needs: [], memories: [] }])) });
write('characters/party.json', ['hero']); write('characters/hero.json', { id: 'hero', name: 'アオ', controlledBy: 'player' });
sync.setGameEntryHistory(live.entries);
rules({});
const without = prompt.buildGmPromptContext(REST);
assert.doesNotMatch(without, /People acting on their own/);
rules({ npcInitiative: 'off' });
assert.equal(prompt.buildGmPromptContext(REST), without, 'off changes nothing');
rules({ npcInitiative: 'subtle' });
assert.equal(prompt.buildGmPromptContext('棚を調べる').includes('People acting on their own'), false);
const withOffer = prompt.buildGmPromptContext(REST);
assert.ok(withOffer.includes(`- ${contact.id}: ミナ`));
assert.ok(core.formatInitiativePrompt(offer(state)).length < 1700);

const accept = (turnId, extra) => processTurnResult({ turnId, playerAction: REST, narration: '子どもが包みを差し出した。「ミナさんからだよ」', statePatch: [], ...extra });
assert.ok(accept('turn-16', { initiative: { id: contact.id, quote: 'ミナさんからだよ' } }));
assert.deepEqual(read().narrativeInitiative.events.map(e => [e.turnId, e.personId]), [['turn-16', 'npc:npc_mina']]);
assert.ok(accept('turn-17', { initiative: { id: 'n-00000000', quote: 'ミナさんからだよ' }, statePatch: [{ op: 'replace', path: '/narrativeInitiative', value: { version: 1, events: [] } }] }));
assert.equal(read().narrativeInitiative.events.length, 1, 'the GM cannot write the record itself');
assert.equal(read().entries.at(-1).id, 'turn-17', 'a wrong report does not lose the reply');

// The report is judged by what was offered: the same silent companions, and the day on which the prompt was made.
{
    const s = quiet(turn({ schemaVersion: 2, status: {}, options: [], entries: [] }, '二人に礼を言う', 'セラは「帳簿を見せる」と言い、ジョレンは「船の結び方を教える」と言った。', [
        { kind: 'promise', promisedBy: 'npc', personId: 'ally', sourceRole: 'gm', content: '帳簿を見せる', quote: '帳簿を見せる' },
    ]), 14);
    const [sera] = s.narrativeMemory.records;
    s.narrativeMemory.records.push({ ...sera, id: 'nm_joren', person: { id: 'scout', name: 'ジョレン' }, content: '船の結び方を教える', quote: '船の結び方を教える' });
    write('characters/party.json', ['hero', 'ally', 'scout']);
    write('characters/ally.json', { id: 'ally', name: 'セラ', controlledBy: 'gm' }); write('characters/scout.json', { id: 'scout', name: 'ジョレン', controlledBy: 'gm' });
    write('characters/party_director.json', { format: 'lorerelay-party-director/1.0', global: { npcBanterEnabled: true, combatQuietMode: true }, members: { ally: { verbosity: 50, muted: true, forceSpeak: false } } });
    const start = () => { write('game_state.json', s); write('game_history.json', s.entries); sync.setGameEntryHistory(s.entries); };
    start();
    const offered = prompt.buildGmPromptContext(REST);
    assert.match(offered, /船の結び方/); assert.doesNotMatch(offered.split('\n').find(l => l.startsWith('- t-')), /セラ/);
    const talk = /- (t-memory[^:]*):/.exec(offered)[1];
    accept('turn-20', { initiative: { id: talk, quote: 'ミナさんからだよ' } });
    assert.equal(read().narrativeInitiative.events[0].recordId, 'nm_joren');
    write('characters/party_director.json', { format: 'lorerelay-party-director/1.0', global: { npcBanterEnabled: false, combatQuietMode: true }, members: {} });
    start();
    accept('turn-21', { initiative: { id: 't-recent', quote: 'ミナさんからだよ' } });
    assert.equal(read().narrativeInitiative, undefined, 'banter that is switched off is not recorded');

    // The world day exists on disk, but this adventure does not use it.
    const dated = base(); dated.narrativeMemory.records[0].due = { clock: 'world', value: 20 };
    write('characters/party.json', ['hero']); write('game_state.json', dated); write('game_history.json', dated.entries); sync.setGameEntryHistory(dated.entries);
    write('world_state.json', { format: 'lorerelay-world-state/1.0', worldTurn: 19, regions: {}, factions: {}, recentChanges: [] });
    accept('turn-22', { initiative: { id: contact.id, quote: 'ミナさんからだよ' } });
    assert.equal(read().narrativeInitiative.events.length, 1);
    assert.equal(read().narrativeInitiative.events[0].due, undefined);

    // The reply itself moves the world from day 10 to day 19. The offer was made on day 10, when day 20 was not near.
    rules({ npcInitiative: 'normal', enableWorldForge: true, enableEmergentSimulation: true });
    const sample = name => JSON.parse(fs.readFileSync(path.join(__dirname, '../sample-scenarios/trade-routes', name), 'utf8'));
    write('world_forge.json', sample('world_forge.json')); write('world_state.json', sample('world_state.json'));
    write('game_state.json', dated); write('game_history.json', dated.entries); sync.setGameEntryHistory(dated.entries);
    assert.match(prompt.buildGmPromptContext(REST), /by world day 20; today is 10/);
    accept('turn-24', { initiative: { id: contact.id, quote: 'ミナさんからだよ' }, elapsedWorldTurns: 9 });
    assert.equal(JSON.parse(fs.readFileSync(path.join(ws, 'world_state.json'), 'utf8')).worldTurn, 19);
    assert.equal(read().narrativeInitiative.events.length, 1);
    assert.equal(read().narrativeInitiative.events[0].due, undefined, 'the day of the offer counts');
    for (const name of ['world_forge.json', 'world_state.json']) fs.rmSync(path.join(ws, name));
    rules({ npcInitiative: 'normal' });

    // An unreadable file costs the record, not the turn.
    const active = path.join(ws, 'characters', 'active_character.txt');
    fs.rmSync(active, { force: true }); fs.mkdirSync(active);
    write('game_state.json', base()); write('game_history.json', base().entries); sync.setGameEntryHistory(base().entries);
    const before = read().entries.length;
    accept('turn-23', { initiative: { id: contact.id, quote: 'ミナさんからだよ' } });
    assert.ok(read().entries.length > before); assert.equal(read().narrativeInitiative, undefined);
    fs.rmdirSync(active);

    // A whisper that only the history on disk still knows as one stays out as well.
    const lost = JSON.parse(JSON.stringify(base()));
    const kept = lost.entries.map(e => e.id === 'user-1' ? { ...e, content: '[whisper:npc:npc_mina]', utterance: envelope('whisper', e.content, 'npc:npc_mina') } : e);
    write('game_state.json', lost); write('game_history.json', kept); sync.setGameEntryHistory(kept);
    assert.doesNotMatch(prompt.buildGmPromptContext(REST), /People acting/);
}

fs.rmSync(ws, { recursive: true, force: true });
console.log('Initiative: offers, spacing, privacy, recording, rewind and real prompt/commit hold.');
