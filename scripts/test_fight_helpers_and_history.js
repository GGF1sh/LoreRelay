'use strict';
// Who may lend a technique in a fight, and what is left of an older fight when the story goes back into it.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..');
const F = require(path.join(root, 'out', 'talkFightCore.js'));

const HERO = { id: 'player', name: '' }, REN = { id: 'npc:ren', name: 'レン' }, MINA = { id: 'npc:mina', name: 'ミナ' };
const user = (n, content) => ({ id: `u-${n}`, role: 'user', sender: 'P', content }), gm = (id, content) => ({ id, role: 'gm', sender: 'GM', content });
const tech = (name, by = [HERO], size = 'small') => ({ id: name, name, look: '', acts: ['harm'], reach: 'one', size, kind: 'body', by });
const on = { on: true, npcNames: { ren: 'レン', mina: 'ミナ' }, companions: {} }, FOE = [{ name: '獣', size: 'strong' }];

// ── 1. A name that only came up lends nothing ──
{
    const story = (text, extra = {}, more = {}) => ({ entries: [user(1, '森へ'), gm('t-1', text)], narrativeTechniques: { version: 1, items: [tech('星読み', [REN])], offers: [] },
        narrativeFight: { version: 1, fights: [{ id: 'f', turnId: 't-1', foes: FOE, turns: [], ...extra }] }, ...more });
    const press = (s, ctx = on) => F.quickMove(s, { technique: '星読み', by: REN.id }, ctx).error;
    const typed = (s, ctx = on) => { const said = '〔レン: 星読み〕'; const o = F.readFightOrder({ ...s, entries: [...s.entries, user(2, said)] }, said, s.narrativeFight.fights[0], ctx); return o.technique ? undefined : 'cannotUse'; };
    const at = (here, ren) => [{ world: { currentLocationId: here } }, { ...on, npcLocations: { ren } }];
    for (const use of [press, typed]) {
        // The GM did not say who stands by. The reply speaks of レン, who is not there.
        assert.equal(use(story('獣が来た。レンがいてくれたら、と思う。')), 'cannotUse', 'only spoken of');
        const [away, awayCtx] = at('forest', 'port'); assert.equal(use(story('レンの噂を思い出す。獣が来た。', {}, away), awayCtx), 'cannotUse', 'known to be elsewhere');
        const [near, nearCtx] = at('forest', 'forest');
        assert.equal(use(story('レンのそばに獣が来た。', {}, near), nearCtx), undefined, 'at the same place by the records, and in the scene');
        assert.equal(use(story('獣が来た。', {}, near), nearCtx), 'cannotUse', 'the same place alone is not the scene');
        assert.equal(use(story('レンのそばに獣が来た。', {}, near), on), 'cannotUse', 'nobody knows where レン is');
        assert.equal(use(story('レンのそばに獣が来た。'), nearCtx), 'cannotUse', 'nobody knows where the protagonist is');
        assert.equal(use(story('レンが剣を抜いた。', { foes: [{ name: 'レン', size: 'strong' }] }, near), nearCtx), 'cannotUse', 'a foe lends nothing');
        // As before: those who travel along, always; and those the GM named.
        for (const extra of [{}, { with: [] }, { with: ['ミナ'] }]) assert.equal(use(story('獣が来た。', extra, away), { ...awayCtx, companions: { [REN.id]: 'レン' } }), undefined, 'a companion always may');
        assert.equal(use(story('獣が来た。', { with: ['レン'] })), undefined);
        assert.equal(use(story('レンのそばに獣が来た。', { with: [] }, near), nearCtx), 'cannotUse', 'the GM said nobody');
    }
    // Playing on by itself keeps to the same people.
    const out = F.playOut(story('獣が来た。レンがいてくれたら、と思う。'), on).doc.fights[0];
    assert(out.turns.every(t => t.technique === undefined && t.by === undefined));
    // A single name instead of a list counts as named.
    const before = { entries: [user(1, '森へ')] }, after = { entries: [user(1, '森へ'), gm('t-1', 'レンの前に獣が躍り出た。')] };
    assert.deepEqual(F.recordFightReport(before, after, { foes: FOE, quote: '獣が躍り出た', with: 'レン' }, 't-1', '森へ', on).fights[0].with, ['レン']);
    // The page is told who is missing.
    const items = [tech('星読み', [REN]), tech('盾', [MINA, HERO])];
    assert.deepEqual(F.fightAbsent(story('レンとミナの噂。獣が来た。', { with: ['ミナ'] }), items, on, { with: ['ミナ'], foes: FOE }).map(p => p.name), ['レン']);
    assert.deepEqual(F.fightAbsent(story('獣が来た。'), [{ ...items[0], away: [REN.id] }], on, { foes: FOE }), [], 'one put aside is not missed');
}

// ── 2. Back into an older fight ──
/** `n` fights of moves by button, with a reply told in the middle of each and one after it. */
function adventure(n) {
    let s = { entries: [], narrativeTechniques: { version: 1, items: [tech('一閃', [HERO], 'large')], offers: [] } };
    const say = (id, text, action, report) => {
        const asked = { ...s, entries: [...s.entries, user(id, action)] }, after = { ...asked, entries: [...asked.entries, gm(id, text)] };
        s = { ...after, narrativeFight: F.recordFightReport(asked, after, report, id, action, on) };
    };
    const press = move => { const r = F.quickMove(s, move, on); assert.equal(r.error, undefined); s = { ...s, narrativeFight: r.doc }; }, wasAt = {};
    for (let i = 1; i <= n; i++) {
        say(`begin-${i}`, '獣が襲ってきた。', '進む', { foes: [{ name: '獣', size: 'boss' }], quote: '獣が襲ってきた', with: [] });
        press({ technique: '一閃', by: 'player' }); press({ act: 'hinder' });
        say(`middle-${i}`, '獣がうなる。', '斬る', { act: 'harm' });
        wasAt[i] = structuredClone(s.narrativeFight.fights.at(-1));
        if (F.openFight(s.narrativeFight)) press({ act: 'harm' });
        if (F.openFight(s.narrativeFight)) s = { ...s, narrativeFight: F.playOut(s, on).doc };
        say(`after-${i}`, '静けさが戻った。', '息をつく');
    }
    return { s, wasAt };
}
const backTo = (s, id, how = F.rewindFight) => { const entries = s.entries.slice(0, s.entries.findIndex(e => e.id === id) + 1); return { ...s, entries, narrativeFight: how(s.narrativeFight, entries) }; };
{
    const { s, wasAt } = adventure(9);
    for (let i = 1; i <= 9; i++) {
        const back = backTo(s, `middle-${i}`), f = back.narrativeFight.fights.at(-1);
        assert.equal(back.narrativeFight.fights.length, i, `fight ${i} is still there`);
        assert.deepEqual(f.turns, wasAt[i].turns, `fight ${i} stands as it stood`);
        assert.equal(F.fightEnd(f), F.fightEnd(wasAt[i]));
        // It goes on as it would have: the same button, the same outcome.
        if (F.openFight(back.narrativeFight)) assert.deepEqual(F.quickMove(back, { act: 'harm' }, on).doc.fights.at(-1).turns.at(-1), s.narrativeFight.fights[i - 1].turns[f.turns.length]);
        const start = backTo(s, `begin-${i}`).narrativeFight.fights.at(-1);
        assert.deepEqual([start.id, start.turns], [f.id, []]);
    }
    // One message back keeps the moves by button, and one of them can still be taken back; the scenes can be picked.
    const one = backTo(s, 'middle-2', F.reconcileNarrativeFight), f = one.narrativeFight.fights.at(-1), quick = f.turns.length;
    assert(quick > wasAt[2].turns.length);
    assert.equal(F.takeBackMove(one).doc.fights.at(-1).turns.length, quick - 1);
    assert.equal(F.sceneMoves(one, f.id, 1, 3).error, undefined);
    assert.equal(F.sceneMoves(s, s.narrativeFight.fights[0].id, 1, 3).error, undefined, 'an old fight can be told too');
    assert.deepEqual(F.readNarrativeFight(JSON.parse(JSON.stringify(s.narrativeFight))), s.narrativeFight);
}
// ── The save does not grow without end ──
{
    const turn = (id, round) => ({ turnId: id, quick: true, act: 'harm', grade: 'good', words: 'あ'.repeat(80), after: { round, foes: [5], hero: 6, allies: {}, held: [], slowed: [], rest: { '一閃|player': 9 } } });
    const entries = [], fights = [];
    for (let i = 0; i < 60; i++) { entries.push(user(i, '進む'), gm(`g-${i}`, '獣が襲ってきた。')); fights.push({ id: `f-${i}`, turnId: `g-${i}`, foes: [{ name: '獣', size: 'boss' }], turns: Array.from({ length: 40 }, (_, n) => ({ ...turn(`g-${i}`, n + 1), ...(n === 39 ? { end: 'won' } : {}) })) }); }
    const asked = { entries: [...entries, user(99, '行く')], narrativeFight: { version: 1, fights } }, after = { ...asked, entries: [...asked.entries, gm('g-99', '静かだ。')] };
    const doc = F.recordFightReport(asked, after, undefined, 'g-99', '行く', on), kept = doc.fights.map(f => f.turns.length);
    assert.equal(kept.length, 60, 'how each one ended stays');
    assert(kept.reduce((a, b) => a + b) <= 480 + 60, String(kept));
    assert(kept.slice(-12).every(n => n === 40) && kept[0] === 1);
    assert(JSON.stringify(doc, null, 2).length < 700_000);
    // Three long ones are whole, whatever they come to.
    const long = fights.slice(-4).map(f => ({ ...f, turns: Array.from({ length: 300 }, (_, n) => turn(f.turnId, n + 1)) }));
    assert.deepEqual(F.recordFightReport({ ...asked, narrativeFight: { version: 1, fights: long } }, after, undefined, 'g-99', '行く', on).fights.map(f => f.turns.length), [1, 300, 300, 301], 'the one that is on got a move more');
}
// ── Fights saved with their last move alone, as before ──
{
    const { s } = adventure(5), old = { ...s, narrativeFight: { version: 1, fights: s.narrativeFight.fights.map((f, i) => i < 2 ? { ...f, turns: f.turns.slice(-1) } : f) } };
    assert.deepEqual(F.reconcileNarrativeFight(old.narrativeFight, old.entries), old.narrativeFight, 'opened as it is');
    const back = backTo(old, 'middle-2'), f = back.narrativeFight.fights.at(-1);
    assert.deepEqual([f.id, f.faded, f.turns, F.fightEnd(f)], [old.narrativeFight.fights[1].id, true, [], 'left'], 'it stays, and says that its middle is not known');
    assert.equal(F.openFight(back.narrativeFight), undefined, 'and does not begin anew as if nobody had been hurt');
    assert.equal(F.fightAtHand(back.narrativeFight), undefined);
    assert.equal(F.takeBackMove(back).error, 'nothingBack');
    assert.equal(F.quickMove(back, { act: 'harm' }, on).error, 'noFight');
    assert.deepEqual(F.reconcileNarrativeFight(JSON.parse(JSON.stringify(back.narrativeFight)), back.entries), back.narrativeFight, 'also after saving');
    assert.match(F.formatFightPrompt({ ...back, entries: [...back.entries, user('x', '斬る')] }, '斬る', on), /not known how it stood/);
    // Its beginning is known: nobody was hurt yet.
    for (const from of [old, back]) { const start = backTo(from, 'begin-2').narrativeFight.fights.at(-1); assert.deepEqual([start.faded, start.turns, F.fightEnd(start)], [undefined, [], undefined]); }
    // The last move alone cannot be taken back: how it stood before is not known.
    const end = { ...old, entries: s.entries.slice(0, s.entries.findIndex(e => e.id === 'middle-2') + 1) }, only = old.narrativeFight.fights[1];
    const last = { ...end, narrativeFight: { version: 1, fights: [{ ...only, told: undefined, turns: [{ ...only.turns[0], turnId: 'middle-2', quick: true }] }] } };
    assert.equal(F.canTakeBack(F.readNarrativeFight(last.narrativeFight).fights[0]), false);
    assert.equal(F.takeBackMove(last).error, 'nothingBack');
    // A scene of moves that are gone does not make the fight new either.
    const scene = gm('scene-1', '剣が鳴った。'), told = { ...only, turns: [{ ...only.turns[0], turnId: 'begin-2', quick: true }], scenes: [{ turnId: 'scene-1', from: 1, to: 2 }] };
    const upTo = [...s.entries.slice(0, s.entries.findIndex(e => e.id === 'begin-2') + 1), scene];
    assert.equal(F.rewindFight({ version: 1, fights: [told] }, upTo).fights[0].faded, true);
}
// ── Wording ──
for (const l of ['ja', 'en', 'zh-CN', 'zh-TW']) {
    const words = JSON.parse(fs.readFileSync(path.join(root, 'locales', `${l}.json`), 'utf8'));
    assert(words['webview.techniques.absent'].includes('{names}'), l); assert(words['webview.techniques.faded'].includes('{foes}'), l);
}
console.log('Fight helpers and history: all passed');
