'use strict';
// Moves by button, scenes told of them, and the way back into the story: what may change a fight, and what may not.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-quick-'));
const anything = () => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => '' : anything()), apply: () => anything(), construct: () => anything() });
const settings = { 'gmBridge.provider': 'grok-acp' };
const known = {
    workspace: { workspaceFolders: [{ uri: { fsPath: ws, toString: () => `file://${ws}` }, name: 'w', index: 0 }], isTrusted: true, getConfiguration: () => ({ get: (k, d) => settings[k] ?? d, inspect: () => undefined, update: async () => {} }) },
    env: { language: 'ja' }, extensions: { getExtension: () => undefined },
};
const vscode = new Proxy(known, { get: (t, k) => (k in t ? t[k] : anything()) });
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'vscode' ? vscode : load.call(this, name, ...rest); };
const out = path.join(__dirname, '..', 'out');
const T = require(path.join(out, 'techniquesCore.js'));
const F = require(path.join(out, 'talkFightCore.js'));
const I = require(path.join(out, 'narrativeInitiativeCore.js'));
const { buildRecentTalk } = require(path.join(out, 'recentTalkCore.js'));
const { countGmTurns } = require(path.join(out, 'autoLocationImageCore.js'));
const oneShot = require(path.join(out, 'gmOneShot.js'));
const host = require(path.join(out, 'techniquesHost.js'));
const prompt = require(path.join(out, 'gmPromptBuilder.js'));
const sync = require(path.join(out, 'gameStateSync.js'));
const { processTurnResult } = require(path.join(out, 'statePatch.js'));
const { createDeterministicWorkspaceMutationGate } = require(path.join(out, 'deterministicWorkspaceMutationGate.js'));

const REN = { id: 'npc:ren', name: 'レン' }, on = { on: true, npcNames: { ren: 'レン', mina: 'ミナ' }, companions: {} };
const user = (n, content) => ({ id: `u-${n}`, role: 'user', sender: 'P', content }), gm = (id, content) => ({ id, role: 'gm', sender: 'GM', content });
const technique = (id, extra = {}) => ({ id, name: id, look: '', acts: ['harm'], reach: 'one', size: 'small', kind: 'body', by: [T.HERO], ...extra });
const begin = (foes, extra = {}, items = []) => ({ entries: [user(1, '森へ'), gm('t-1', 'レンとミナがいる。獣が来た。')], narrativeTechniques: { version: 1, items, offers: [] }, narrativeFight: { version: 1, fights: [{ id: 'f', turnId: 't-1', foes, turns: [], ...extra }] } });
const last = s => s.narrativeFight.fights.at(-1), fight = s => F.readNarrativeFight(s.narrativeFight).fights.at(-1);
const go = (s, move, ctx = on) => { const r = F.quickMove(s, move, ctx); assert.equal(r.error, undefined, r.error); return { ...s, narrativeFight: r.doc }; };
const STRONG = [{ name: '獣', size: 'strong' }], BOSS = [{ name: '竜', size: 'boss' }];
const reply = (s, id, action, report, ctx = on) => {
    const asked = { ...s, entries: [...s.entries, user(id, action)] }, after = { ...asked, entries: [...asked.entries, gm(id, '返事')] };
    const doc = F.recordFightReport(asked, after, report, id, action, ctx);
    return { ...after, narrativeFight: doc };
};
const cut = (s, n) => ({ ...s, entries: s.entries.slice(0, -n) });
const now = s => F.reconcileNarrativeFight(s.narrativeFight, s.entries).fights.at(-1);

// ── One move ──
{
    const s = begin(STRONG, {}, [technique('一閃', { size: 'large' }), technique('星読み', { by: [REN] })]);
    const one = go(s, { technique: '一閃', by: 'player' });
    assert.deepEqual([last(one).turns.length, last(one).turns[0].turnId, last(one).turns[0].quick], [1, 't-1', true]);
    assert.deepEqual(go(s, { technique: '一閃', by: 'player' }), one, 'the same move gives the same outcome');
    assert.equal(F.quickMove(one, { technique: '一閃', by: 'player' }, on).error, 'cannotUse', 'it rests');
    assert.equal(F.quickMove(s, { technique: '星読み', by: 'player' }, on).error, 'cannotUse');
    assert.equal(F.quickMove(s, { act: 'win' }, on).error, 'cannotUse');
    assert.equal(F.quickMove(s, { act: 'harm' }, { on: false }).error, 'noFight');
    assert.deepEqual(F.readNarrativeFight(JSON.parse(JSON.stringify(one.narrativeFight))), one.narrativeFight, 'nothing is lost in the save');
    // Those the GM named may help; a name that only came up may not.
    assert.equal(F.quickMove({ ...s, narrativeFight: begin(STRONG, { with: ['レン'] }).narrativeFight }, { technique: '星読み', by: REN.id }, on).error, undefined);
    assert.equal(F.quickMove({ ...s, narrativeFight: begin(STRONG, { with: ['ミナ'] }).narrativeFight }, { technique: '星読み', by: REN.id }, on).error, 'cannotUse');
    assert.equal(F.quickMove({ ...s, narrativeFight: begin(STRONG, { with: [] }).narrativeFight }, { technique: '星読み', by: REN.id }, { ...on, companions: { [REN.id]: 'レン' } }).error, undefined);
    // The foe picked is the one struck.
    const two = begin([{ name: '兵', size: 'tough' }, { name: '将', size: 'tough' }]);
    for (let i = 0; i < 12; i++) { const t = fight(go(two, { act: 'harm', aim: 1, words: `w${i}` })).turns[0]; assert.equal(t.after.foes[0], 4); if (t.grade !== 'miss') assert(t.after.foes[1] < 4); }
}
{
    // Talk: not to a beast, harder with the strong, easier once they are hurt. Never the best answer to everything.
    const beast = begin([{ name: '獣', size: 'weak', mute: true }]);
    assert.equal(F.quickMove(beast, { act: 'talk' }, on).error, 'cannotUse');
    const chance = (foes, left) => F.talkChance({ id: 'f', turnId: 't-1', foes, turns: [] }, { ...F.startOf({ foes }), foes: left });
    assert(chance(BOSS, [11]) < chance(STRONG, [7]) && chance(STRONG, [7]) < chance(STRONG, [2]));
    const rate = (foes, act) => {
        let ok = 0; const N = 800;
        for (let i = 0; i < N; i++) { let s = begin(foes); s.narrativeFight.fights[0].id = `f${i}`; for (let n = 0; n < 60 && !F.fightEnd(last(s)); n++) s = go(s, { act }); ok += ['won', 'settled'].includes(F.fightEnd(last(s))) ? 1 : 0; }
        return ok / N;
    };
    for (const foes of [[{ name: 'x', size: 'tough' }], STRONG]) assert(rate(foes, 'talk') < rate(foes, 'harm') - .1);
}
{
    // To the end at once is the same as pressing the buttons, and every move can be told afterwards.
    const s = begin(BOSS, {}, [technique('一閃', { size: 'large' }), technique('突き', { size: 'medium' })]);
    const all = { ...s, narrativeFight: F.playOut(s, on).doc }, f = last(all);
    assert(['won', 'lost'].includes(F.fightEnd(f)) && f.turns.length > 2 && f.turns.every(t => t.quick && F.moveFacts(f, t)));
    let hand = s;
    for (const t of f.turns) hand = go(hand, t.technique ? { technique: t.technique, by: 'player' } : { act: 'harm' });
    assert.deepEqual(hand.narrativeFight, all.narrativeFight);
    assert.equal(F.openFight(all.narrativeFight), undefined);
    assert.equal(F.fightAtHand(all.narrativeFight).id, 'f', 'it stays at hand until the story takes it up');
    // Losing is an end like any other: the hero cannot act on, and the GM is told that nobody dies of it.
    let lost; for (let i = 0; !lost; i++) { const x = begin(BOSS); x.narrativeFight.fights[0].id = `l${i}`; const y = { ...x, narrativeFight: F.playOut(x, on).doc }; if (F.fightEnd(last(y)) === 'lost') lost = y; }
    assert.equal(F.quickMove(lost, { act: 'harm' }, on).error, 'noFight');
    { const n = last(lost).turns.length; assert.doesNotMatch(F.scenePrompt(lost, last(lost), n, n, '', 'Japanese'), /tell what follows/, 'a scene of the defeat does not decide what comes of it'); }
    assert.match(F.formatFightPrompt({ ...lost, entries: [...lost.entries, user(2, '（続きへ）')] }, '（続きへ）', on), /\[Fight just ended\][\s\S]*does not die/);
}

// ── Back, scenes and undo ──
{
    let s = begin(BOSS);
    for (const w of ['a', 'b', 'c']) s = go(s, { act: 'hinder', words: w });
    const back = { ...s, narrativeFight: F.takeBackMove(s).doc };
    assert.equal(last(back).turns.length, 2);
    assert.deepEqual(go(back, { act: 'hinder', words: 'c' }).narrativeFight, s.narrativeFight, 'taking back is no new throw');

    const at = F.sceneMoves(s, 'f', 2, 3);
    for (const [a, b] of [[0, 1], [3, 2], [2, 4], [1, 9], ['x', 1]]) assert.equal(F.sceneMoves(s, 'f', a, b).error, 'pickMoves', `${a}-${b}`);
    const scene = { fight: 'f', from: 2, to: 3, wish: 'レンの目線で', seal: at.seal, turnId: 'scene-1', text: '剣が鳴った。' };
    // A move made while the scene was written stays, and the scene follows it.
    const later = go(s, { act: 'harm' }), told = F.placeScene(later, scene);
    assert.deepEqual(last(told).turns, last(later).turns);
    assert.deepEqual(last(told).scenes, [{ turnId: 'scene-1', from: 2, to: 3, wish: 'レンの目線で' }]);
    assert.deepEqual(Object.keys(told).filter(k => JSON.stringify(told[k]) !== JSON.stringify(later[k])), ['entries', 'narrativeFight'], 'nothing but the text comes in');
    const again = F.placeScene(told, { ...scene, text: '別の書き方。' });
    assert.deepEqual([again.entries.length, again.entries.at(-1).content, last(again).scenes.length], [told.entries.length, '別の書き方。', 1]);
    // The story went back meanwhile, or the moves are others now.
    assert.equal(F.placeScene({ ...later, entries: [] }, scene), undefined);
    assert.equal(F.placeScene(go(back, { act: 'harm', words: 'other' }), scene), undefined);

    // The next move follows the reply, not the scene; undoing the scene leaves every move.
    const more = go(told, { act: 'harm' });
    assert.equal(last(more).turns.at(-1).turnId, 't-1');
    assert.deepEqual([now(cut(more, 1)).turns.length, now(cut(more, 1)).scenes], [5, undefined]);
    assert.equal(now(cut(more, 3)), undefined, 'the reply that began it takes all of it');
    assert.equal(F.takeBackMove({ ...told, narrativeFight: { version: 1, fights: [{ ...last(told), turns: last(told).turns.slice(0, 3) }] } }).error, 'moveInScene');
    const left = { ...told, narrativeFight: F.leaveFight(told) };
    assert.equal(last(left).leftAt, 't-1');
    assert.equal(F.openFight({ version: 1, fights: [now({ ...left, narrativeFight: F.takeBackMove(left).doc })] })?.id, 'f', 'leaving can be taken back');

    // Back to a message: the moves made after it go, those a scene there tells stay.
    const to = (x, id) => { const entries = x.entries.slice(0, x.entries.findIndex(e => e.id === id) + 1); return F.rewindFight(x.narrativeFight, entries).fights.at(-1); };
    assert.deepEqual([to(more, 't-1').turns.length, to(more, 't-1').scenes, to(left, 't-1').leftAt], [0, undefined, undefined]);
    assert.deepEqual([to(more, 'scene-1').turns.length, to(more, 'scene-1').scenes.length, to(left, 'scene-1').leftAt], [3, 1, 't-1']);
    // A turn a reply told is that reply's, whatever came by button after it.
    { const x = go(reply(s, 't-2', '斬る', { act: 'harm' }), { act: 'harm' }); assert.equal(to(x, 't-2').turns.length, 4); }

    // A scene is no turn of the story.
    assert.equal(countGmTurns(told.entries), countGmTurns(later.entries));
    assert.equal(I.repliesSinceEvent(told), I.repliesSinceEvent(later));
    const talk = [user(1, '合言葉は風'), gm('t-1', '頷いた。'), gm('scene-1', 'a'), gm('scene-2', 'b'), gm('scene-3', 'c')];
    assert.match(buildRecentTalk(talk, { maxChars: 4000, maxTurns: 3, utterances: [], currentIds: new Set(), correctedIds: new Set(), withheldIds: new Set(), nameOf: x => x }).text, /合言葉は風/);

    // What is asked for a scene: the moves picked, what they led to, and no secret.
    const whisper = { ...user(9, '（耳打ち）'), utterance: { text: '鍵は井戸の中', scope: 'whisper' } };
    const text = F.scenePrompt({ ...later, entries: [...later.entries, whisper] }, now(later), 2, 3, 'レンの目線で', 'Japanese');
    assert.match(text, /2\. the protagonist[\s\S]*"b"[\s\S]*3\. the protagonist[\s\S]*"c"/);
    assert.doesNotMatch(text, /^1\. |^4\. |井戸|耳打ち/m);
    assert.match(text, /レンの目線で/);
    assert.equal(F.readScene('```json\n{"turn_result":{"fight":{}}}\n```\n剣が鳴った。'), '剣が鳴った。');
    assert.equal(F.readScene('{"narration":"剣が鳴った。","statePatch":[]}'), '剣が鳴った。');
    assert.equal(F.readScene('{"statePatch":[]}'), undefined);
}
{
    // Both would go down in one exchange: the prompt and the save agree that the attack came first.
    let seen = 0;
    for (let i = 0; i < 400 && seen < 3; i++) {
        const s = begin([{ name: '兵', size: 'weak' }]); s.narrativeFight.fights[0].id = `both${i}`;
        last(s).turns.push({ turnId: 't-1', after: { ...F.startOf({ foes: last(s).foes }), round: 1, foes: [1], hero: 1 } });
        const out = F.resolveFightTurn(last(s), { words: '斬る' }, on);
        if (out.end !== 'lost' || out.ifHarm.foes[0] > 0) continue;
        seen++;
        const x = { ...s, entries: [...s.entries, user(2, '斬る')] };
        assert.match(F.formatFightPrompt(x, '斬る', on), /If the action is an attack, then: [^\n]*side has won\. If it is not: [^\n]*can no longer stand/);
        assert.equal(last(reply(s, 't-2', '斬る', { act: 'harm' })).turns.at(-1).end, 'won');
        assert.equal(last(reply(s, 't-2', '斬る', { act: 'none' })).turns.at(-1).end, 'lost');
    }
    assert.equal(seen, 3);
}
{
    // The story hears of every move once: with the next message, whatever it is, and again if that reply is taken back.
    let s = go(go(begin(BOSS), { act: 'hinder', words: '砂を蹴る' }), { act: 'harm' });
    const ask = (x, words = '続ける') => F.formatFightPrompt({ ...x, entries: [...x.entries, user(8, words)] }, words, on);
    assert.match(ask(s), /\[Fight so far\][\s\S]*砂を蹴る[\s\S]*\[Fight, turn 3\]/);
    const told = reply(s, 't-2', '斬る', { act: 'harm' });
    assert.deepEqual([last(told).turns.length, last(told).turns[2].quick, F.untoldTurns(last(told)).length], [3, undefined, 0]);
    assert.doesNotMatch(ask(told), /Fight so far/);
    assert.equal(F.untoldTurns(now(cut(told, 2))).length, 2);
    assert.equal(F.movesAfter(go(told, { act: 'harm' }), 't-2'), true);
    assert.equal(F.movesAfter(told, 't-2'), false);

    const over = { ...told, narrativeFight: F.playOut(told, on).doc };
    assert.match(ask(over), /\[Fight just ended\][\s\S]*\[Fights\]/, 'and a new one may begin');
    const on_ = reply(over, 't-3', '（続きへ）', {});
    assert.equal(F.fightAtHand(on_.narrativeFight), undefined);
    assert.doesNotMatch(ask(on_), /Fight just ended/);
    assert.equal(F.fightAtHand(F.reconcileNarrativeFight(on_.narrativeFight, cut(on_, 2).entries)).id, 'f', 'undo offers the way on again');
    // A rewrite is told the same.
    const asked = { ...over, entries: [...over.entries, user(8, '（続きへ）')] };
    assert.equal(F.formatFightPrompt(asked, '書き直してください: （続きへ）', on), F.formatFightPrompt(asked, '（続きへ）', on));

    // A foe still slowed and a companion who is down are part of how things stand.
    const hurt = go(begin(BOSS), { act: 'harm' }), at = last(hurt).turns[0];
    at.by = 'レン'; at.after.allies = { [REN.id]: 0 }; at.after.slowed = [0];
    assert.match(ask(hurt), /Now: 竜: [^;]*, slowed; protagonist: [^;]*; レン: can fight no more\./);
    // A long fight is told short, with its end.
    const long = { ...begin([{ name: '群れ', size: 'horde', count: 200 }], { id: 'long', limitsOff: true }) }; let l = long;
    for (let i = 0; i < 30; i++) l = go({ ...l, narrativeFight: { version: 1, fights: [{ ...last(l), turns: last(l).turns.map(t => ({ ...t, end: undefined, after: { ...t.after, hero: 6, foes: [10] } })) }] } }, { act: 'harm' });
    const sum = ask(l); assert(sum.match(/^\d+\. /gm).length <= 12 && /give and take/.test(sum));

    // Fights from before this: read, shown without details, and gone on with.
    const old = begin(STRONG); old.entries.push(user(2, 'x'), gm('t-2', 'y'));
    last(old).turns.push({ turnId: 't-2', after: { ...F.startOf({ foes: STRONG }), round: 1, foes: [5] } });
    assert.equal(F.moveFacts(last(old), last(old).turns[0]), undefined);
    assert.equal(last(go(old, { act: 'harm' })).turns.length, 2);
}

// ── Through the host, the save and the prompt ──
const write = (name, value) => fs.writeFileSync(path.join(ws, name), JSON.stringify(value));
const read = () => JSON.parse(fs.readFileSync(path.join(ws, 'game_state.json'), 'utf8'));
(async () => {
    write('game_rules.json', { talkFights: true });
    const start = { schemaVersion: 2, status: { location: '森' }, options: ['進む'], ...begin(BOSS) };
    write('game_state.json', start); sync.setGameEntryHistory(start.entries); write('game_history.json', start.entries);
    const gate = createDeterministicWorkspaceMutationGate(), posts = [], asks = [];
    oneShot.askGmOnce = (text) => new Promise(resolve => asks.push({ text, resolve }));
    const post = m => posts.push(m), send = (m, running = false) => { posts.length = 0; return host.handleTechniques(m, gate, post, async () => true, () => running).then(() => posts); };
    const view = () => host.techniquesView(ws), press = (move, extra = {}) => send({ action: 'move', fight: 'f', round: view().fight.round, move, ...extra });
    const settle = () => new Promise(r => setTimeout(r, 5));

    await press({ act: 'hinder' });
    assert.equal(view().fight.round, 1);
    assert.equal(asks.length, 0, 'no AI call for a move');
    await send({ action: 'move', fight: 'f', round: 0, move: { act: 'harm' } });
    assert.equal(view().fight.round, 1, 'pressed twice counts once');
    assert.equal(posts[0].done, false, 'and the page keeps the words of the press that did not count');
    await press({ act: 'hinder' });

    // While the scene is written: moves go on, no second GM call starts, and what comes back touches neither moves nor anything else.
    const writing = send({ action: 'describe', fight: 'f', from: 1, to: 2, wish: '短く' });
    await settle();
    assert.deepEqual([asks.length, host.sceneRunning(), view().scene], [1, true, { fight: 'f', from: 1, to: 2 }]);
    await press({ act: 'hinder', words: '待つ間' });
    await press({ act: 'harm' });
    const during = read();
    assert.equal((await send({ action: 'describe', fight: 'f', from: 1, to: 1 })).find(p => p.type === 'techniquesError').action, 'describe');
    // Another change is being saved at the very moment the scene arrives: it waits instead of being lost.
    const lease = gate.acquire(ws, { actionKind: 'x', requestId: 'x' }).lease;
    asks[0].resolve('{"narration":"砂が舞った。","statePatch":[{"op":"replace","path":"/status/location","value":"海"}],"turn_result":{"fight":{"act":"harm"}}}');
    await new Promise(r => setTimeout(r, 150)); lease.release(); await writing;
    const after = read();
    assert.deepEqual([after.entries.at(-1).content, after.entries.at(-1).role], ['砂が舞った。', 'gm']);
    assert.deepEqual([after.narrativeFight.fights[0].turns, after.status, after.options], [during.narrativeFight.fights[0].turns, during.status, during.options]);
    assert.deepEqual([host.sceneRunning(), view().scenes], [false, [{ turnId: after.entries.at(-1).id, from: 1, to: 2 }]]);
    assert.deepEqual(view().fight.moves.map(m => m.told), [true, true, false, false]);

    // Write it again: the words alone. Failed, stopped or late, the old scene stays.
    const rewrite = async (answer) => { const p = host.rewriteLastScene(gate, post, async () => true, () => false); await settle(); assert.doesNotMatch(asks.at(-1).text, /砂が舞った/); assert.match(asks.at(-1).text, /短く/); asks.at(-1).resolve(answer); assert.equal(await p, true); };
    await rewrite(undefined);
    assert.deepEqual(read(), after);
    await rewrite('砂煙が立った。');
    assert.deepEqual([read().entries.at(-1).content, read().entries.length], ['砂煙が立った。', after.entries.length]);
    const saved = read(), stopped = send({ action: 'describe', fight: 'f', from: 3, to: 3 });
    await settle(); host.stopScene(); assert.equal(host.sceneRunning(), false);
    asks.at(-1).resolve('遅い返事'); await stopped;
    assert.deepEqual(read(), saved, 'a scene that was stopped leaves nothing');
    assert.equal(posts.some(p => p.type === 'techniquesError'), false);
    // The story was taken back while the scene was written.
    const gone = send({ action: 'describe', fight: 'f', from: 3, to: 3 });
    await settle(); write('game_state.json', { ...saved, entries: [user(1, 'x')] }); asks.at(-1).resolve('もうない場面'); await gone;
    assert.equal(read().entries.length, 1); assert.equal(host.sceneRunning(), false);
    write('game_state.json', saved);
    assert.equal((await send({ action: 'describe', fight: 'f', from: 3, to: 3 }, true))[0].type, 'techniquesError', 'not while a turn runs');

    write('game_state.json', { ...saved, entries: [...saved.entries, user(7, '返事のない言葉')] });
    const before = asks.length;
    assert.equal((await send({ action: 'describe', fight: 'f', from: 3, to: 3 }))[0].type, 'techniquesError'); assert.equal(asks.length, before);
    // Nor may the fight move on: a reply asked for elsewhere may still come, and it tells the turn as things stood.
    const waiting = read();
    for (const m of [{ action: 'move', move: { act: 'harm' } }, { action: 'playOut' }, { action: 'back' }, { action: 'leave' }]) assert.equal((await send({ fight: 'f', round: view().fight.round, ...m }))[0].type, 'techniquesError', m.action);
    // Writing the reply anew would drop the scene and answer an older line again.
    posts.length = 0; assert.equal(await host.rewriteLastScene(gate, post, async () => true, () => false), true);
    assert.equal(posts[0].type, 'techniquesError'); assert.deepEqual(read(), waiting);
    write('game_state.json', saved);

    // Rewriting the reply under the moves would lose them.
    write('game_state.json', { ...saved, entries: saved.entries.slice(0, 2) }); posts.length = 0;
    assert.equal(await host.rewriteLastScene(gate, post, async () => true, () => false), true);
    assert.equal(posts[0].type, 'techniquesError');
    write('game_state.json', saved);

    // To the end, and on with the story: the message, the reply and the summary go together through the real turn.
    await send({ action: 'playOut', fight: 'f', round: view().fight.round });
    assert(view().fight.over); assert.deepEqual(view().fight.buttons, []);
    const ended = read(), action = '剣を収める';
    write('game_state.json', { ...ended, entries: [...ended.entries, user(5, action)] });
    assert.match(prompt.buildGmPromptContext(action), /\[Fight just ended\][\s\S]*Already told as scenes: moves 1-2/);
    assert.ok(processTurnResult({ turnId: 'turn-7', playerAction: action, narration: '静かになった。', statePatch: [] }));
    assert.equal(view().fight, undefined);
    assert.equal(view().records[0].moves.length, ended.narrativeFight.fights[0].turns.length, 'its moves can still be picked');
    assert.doesNotMatch(prompt.buildGmPromptContext('歩く'), /Fight just ended/);

    // A guest hears at once that a scene is being written, instead of losing a line.
    assert.match(fs.readFileSync(path.join(__dirname, '../src/extension.ts'), 'utf8'), /isGmBusy: \(\) => isGmBridgeBusy\(\) \|\| sceneRunning\(\)/);
    settings['gmBridge.provider'] = 'grok';
    assert.equal(view().noScenes, true);

    // ── The page ──
    const el = (tag = 'div', text = '', cls = '') => ({ tag, text, className: cls, kids: [], dataset: {}, attrs: {}, on: {}, setAttribute(k, v) { this.attrs[k] = v; }, append(...k) { this.kids.push(...k); }, prepend(...k) { this.kids.unshift(...k); }, replaceChildren(...k) { this.kids = k; }, addEventListener(t, f) { this.on[t] = f; } });
    const all = e => typeof e === 'string' ? [] : [e, ...e.kids.flatMap(all)], words = e => typeof e === 'string' ? e : e.text + e.kids.map(words).join('');
    const ids = { 'chat-log': el(), 'fight-bar': el(), techniques: el() }, heard = [], sent = [], notes = [], input = Object.assign(el(), { value: '' });
    let locked = false, went = 0;
    const page = {
        T: key => key.replace('webview.techniques.', ''), vscode: { postMessage: m => sent.push(m) }, freeInput: input, sendFreeInput() { went++; }, isInputLocked: () => locked, resetUtteranceForm() {}, autoGrowFreeInput() {}, setTimeout, clearTimeout, console, showNarrativeStatus: t => notes.push(t),
        document: { body: { append: e => { page.live = e; }, classList: { toggle: (k, v) => { page[k] = v; } } }, getElementById: id => ids[id], querySelectorAll: () => [] },
        adventureUi: { node: el, button: (text, click, cls) => Object.assign(el('button', text, cls), { click }), openDialog: () => el() },
        addEventListener: (type, f) => { if (type === 'message') heard.push(f); },
    };
    page.window = page;
    require('node:vm').createContext(page);
    require('node:vm').runInContext(fs.readFileSync(path.join(__dirname, '../webview/modules/82e-techniques.js'), 'utf8'), page);
    const move = n => ({ n, who: '', quick: true, act: 'harm', grade: 'good', foes: [], told: false });
    const base = (round, extra = {}, more = {}) => ({ type: 'techniquesView', on: true, items: [], offers: [], people: [], ended: [], scenes: [], records: [], ...more, fight: { id: 'f', round, hero: 'fresh', talk: false, back: round > 0, foes: [{ name: '兵', look: 'fresh' }, { name: '将', look: 'fresh' }], allies: [], moves: Array.from({ length: round }, (_, i) => move(i + 1)), buttons: [{ id: 'q', name: '一閃', by: 'レン', who: REN.id, left: 0 }], ...extra } });
    const show = v => heard.forEach(f => f({ data: v })), find = text => all(ids['fight-bar']).find(e => e.tag === 'button' && words(e).startsWith(text));
    show(base(0));
    input.value = '足を払う'; find('将').click(); find('レン: 一閃').click();
    assert.deepEqual(JSON.parse(JSON.stringify(sent.at(-1))), { type: 'techniques', action: 'move', fight: 'f', round: 0, move: { technique: 'q', by: REN.id, aim: 1, words: '足を払う' } });
    const count = sent.length; find('quick.harm').click(); assert.equal(sent.length, count, 'one move at a time');
    show(base(0)); assert.equal(find('quick.harm').disabled, true, 'a view that crossed the press is no answer');
    show(base(0, {}, { done: false })); assert.equal(input.value, '足を払う', 'a press that did not count keeps the words');
    find('quick.harm').click(); show(base(1, {}, { done: true })); assert.equal(input.value, '', 'the words went along');
    assert.match(page.live.textContent, /moves\.harm/, 'a screen reader hears of the move');
    assert.equal(find('quick.talk').disabled, true);
    input.value = 'あ'.repeat(200); find('quick.harm').click();
    assert.equal(sent.at(-1).move.words, ''); show(base(2, {}, { done: true })); assert.equal(input.value.length, 200, 'a long message stays in the field');
    show(base(3)); input.value = '短く';
    find('1').click(); find('3').click(); find('describe').click();
    assert.deepEqual([sent.at(-1).action, sent.at(-1).from, sent.at(-1).to, sent.at(-1).wish], ['describe', 1, 3, '短く']);
    show(base(3, {}, { scene: { fight: 'f', from: 1, to: 3 } }));
    assert.equal(input.value, ''); assert.equal(page.sceneWaits(), true); assert.deepEqual(notes, ['sceneBusy']);
    find('quick.harm').click(); assert.equal(sent.at(-1).action, 'move', 'the fight goes on meanwhile');
    find('3').click(); show(base(4, {}, { done: true, scene: { fight: 'f', from: 1, to: 3 } })); assert.equal(find('3').attrs['aria-pressed'], 'true', 'moves picked for the next scene stay picked');
    find('back').click(); show(base(3, {}, { done: true, scene: { fight: 'f', from: 1, to: 3 } })); assert.equal(page.live.textContent, 'back', 'a move taken back is not told as a new one');
    show({ type: 'techniquesError', action: 'describe', error: 'x' }); show(base(4)); assert.equal(input.value, '短く', 'a wish that came to nothing comes back');
    show(base(5, { over: 'won', buttons: [] }));
    assert.equal(page['fight-moved'], true, 'choices from before the moves are put away');
    find('goOn').click(); assert.deepEqual([went, input.value], [1, '短く']);
    input.value = ''; find('goOn').click(); assert.deepEqual([went, input.value], [2, 'goOnWords']);
    locked = true; show({ type: 'gmStart' }); await settle(); assert.equal(find('goOn').disabled, true); locked = false;

    fs.rmSync(ws, { recursive: true, force: true });
    console.log('quick fights OK');
})().catch((e) => { console.error(e); process.exit(1); });
