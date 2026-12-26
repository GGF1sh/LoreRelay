'use strict';
// Techniques of one's own and fights in the conversation: what a player may set, what the GM may not change, and what a taken-back reply undoes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-tech-'));
const anything = () => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => '' : anything()), apply: () => anything(), construct: () => anything() });
const settings = {};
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
const A = require(path.join(out, 'techniqueAbilityCore.js'));
const { techniquesView, handleTechniques } = require(path.join(out, 'techniquesHost.js'));
const { normalizeGameRules } = require(path.join(out, 'gameRulesCore.js'));
const { clearGameRulesCache } = require(path.join(out, 'gameRules.js'));
const { worldGenesisRules } = require(path.join(out, 'worldGenesisExperienceCore.js'));
const { buildRecap } = require(path.join(out, 'narrativeRecapCore.js'));
const { buildVscodeLmTurnResult, mergeVscodeLmGameState } = require(path.join(out, 'vscodeLmTurnResultCore.js'));
const prompt = require(path.join(out, 'gmPromptBuilder.js'));
const sync = require(path.join(out, 'gameStateSync.js'));
const { processTurnResult } = require(path.join(out, 'statePatch.js'));

const REN = { id: 'npc:ren', name: 'レン' }, MINA = { id: 'npc:mina', name: 'ミナ' };
const user = (n, content, scope) => ({ id: `u-${n}`, role: 'user', sender: 'P', content, ...(scope ? { utterance: { text: content, speakerId: 'player', scope, participantIds: [], adventureGeneration: '1', branchGeneration: '' } } : {}) });
const gm = (n, content) => ({ id: `t-${n}`, role: 'gm', sender: 'GM', content });
const parts = (name, extra = {}) => ({ name, look: '', acts: ['harm'], reach: 'one', size: 'small', kind: 'body', ...extra });
const make = (state, name, extra = {}, limitsOff = false, more = {}) => {
    const r = T.applyTechniqueAction(state, { action: 'save', id: 'tq-' + name, parts: parts(name, extra), ...more }, limitsOff);
    return r.error ? r : { ...state, narrativeTechniques: r.doc, reserved: r.reserved };
};
const item = (s, name) => s.narrativeTechniques.items.find(i => i.name === name);
const empty = { entries: [] };

// ── Making techniques ──
{
    // The limits hold whatever is sent, and a wish for power never becomes a number.
    let s = make(empty, '風鈴止め', { acts: ['harm', 'stop', 'weaken'], free: { harm: 'fell', sure: true } });
    assert.deepEqual(item(s, '風鈴止め').acts, ['harm', 'stop']);
    assert.equal(item(s, '風鈴止め').free, undefined);
    assert.equal(make(s, '風鈴 止め', {}, false, { id: 'other' }).error, 'sameName');
    assert.equal(make(s, ' 〔〕 ').error, 'nameRequired');
    assert.equal(make(s, '〔波〕: 切り').narrativeTechniques.items[1].name, '波 切り', 'a name cannot close its own bracket');

    // Lifted: numbers as set. The switch off keeps them and works at the plain size; saving then does not wipe them.
    s = make(empty, '星落とし', { size: 'large', acts: ['harm', 'stop', 'weaken'], free: { harm: 'fell', rest: 0, everyone: true, sure: true } }, true);
    assert.deepEqual(T.techniqueForce(item(s, '星落とし'), true), { power: 2, fell: true, rest: 0, targets: Infinity, sure: true });
    assert.deepEqual(T.techniqueForce(item(s, '星落とし'), false), { power: 2, fell: false, rest: 4, targets: 1, sure: false });
    s = make(s, '星落とし', { size: 'large', look: '直した' });
    assert.equal(item(s, '星落とし').free.harm, 'fell');
    assert.equal(T.readTechniqueParts({ name: 'x', free: { harm: 1e9, rest: -1 } }, true).free.harm, T.MAX_FREE_HARM);
    assert.equal(T.readTechniqueParts({ name: 'x', free: { rest: -1 } }, true).free, undefined);

    // Room: eight for the protagonist, three for a companion, two large, one ultimate. The rest waits.
    s = empty;
    for (let i = 0; i < 8; i++) s = make(s, 'n' + i);
    s = make(s, 'n8');
    assert.equal(s.reserved, true);
    assert.equal(T.techniquesOf(s.narrativeTechniques, 'player').length, 8);
    assert.equal(T.applyTechniqueAction(s, { action: 'ready', id: 'tq-n8', person: T.HERO }, false).error, 'full');
    assert.equal(T.applyTechniqueAction(s, { action: 'ready', id: 'tq-n8', person: T.HERO }, true).error, undefined, 'lifted limits have no room to run out of');
    let u = make(make(empty, 'a', { size: 'ultimate' }), 'b', { size: 'ultimate' });
    assert.deepEqual(item(u, 'b').away, ['player']);

    // One person's own technique cannot be taught or shared; an ordinary one can.
    s = make(empty, '星読みの一矢', {}, false, { only: true, owner: REN });
    assert.equal(T.applyTechniqueAction(s, { action: 'teach', id: 'tq-星読みの一矢', person: MINA }, false).error, 'exclusive');
    assert.equal(T.techniquesOf(s.narrativeTechniques, 'player').length, 0);
    s = make(s, '足払い');
    s = { ...s, narrativeTechniques: T.applyTechniqueAction(s, { action: 'teach', id: 'tq-足払い', person: REN }, false).doc };
    assert.deepEqual(item(s, '足払い').by.map(p => p.id), ['player', REN.id]);
    s = make(s, '足払い', {}, false, { only: true, owner: T.HERO });
    assert.deepEqual(item(s, '足払い').by.map(p => p.id), ['player'], 'made exclusive, others lose it');

    assert.equal(T.readTechniqueDraft('はい。{"name":"風","acts":["harm"],"free":{"harm":"fell"}} どうぞ', false).free, undefined);
    assert.equal(T.readTechniqueDraft('できません', false), undefined);
    assert.match(T.techniqueDraftPrompt('何でも"倒す\n技', 'Japanese', true), /"fell"/);
    assert.doesNotMatch(T.techniqueDraftPrompt('何でも倒す', 'Japanese', false), /"fell"/);
}

// ── Learned in the story: a question first, never from a whisper, and gone with its reply ──
{
    const said = 'トワから「波返し」を教わった', rep = { name: '波返し', look: '波のように受け流す', from: 'トワ', quote: said };
    const learn = (action, report, scope) => { const after = { entries: [user(1, action, scope), gm(1, `${said}。`)] }; const doc = T.recordTechniqueReport(empty, after, report, 't-1', { on: true, history: after.entries }); return doc ? { ...after, narrativeTechniques: doc } : after; };
    let s = learn('教わる', rep);
    assert.deepEqual([s.narrativeTechniques.items.length, s.narrativeTechniques.offers.length], [0, 1]);
    assert.equal(learn('教わる', { ...rep, quote: '書かれていない言葉' }).narrativeTechniques, undefined);
    assert.equal(learn('教えて', rep, 'whisper').narrativeTechniques, undefined);
    s = make(s, '波返し', {}, false, { offerId: s.narrativeTechniques.offers[0].id });
    s = make(s, '自作');
    assert.deepEqual([s.narrativeTechniques.offers.length, item(s, '波返し').turnId], [0, 't-1']);
    assert.deepEqual(T.reconcileNarrativeTechniques(s.narrativeTechniques, []).items.map(i => i.name), ['自作'], 'what was made on the screen stays');
}

// What a message names when it has no brackets. The host and the page must agree.
const NAMED = [['松明の火を消す', undefined], ['火で攻める', undefined], ['「火」を使う', '火'], ['〔火〕 投げる', '火'], ['火球を投げる', '火球'], ['2. 火球で攻める', '火球'], ['火 球を投げる', '火球'], ['大火球を避ける', undefined], ['使用火球攻击', '火球'], ['(A-1)*で撃つ', '(A-1)*']];
const NO_KANA = [['大火球', undefined, '火球'], ['火球！', '火球', '火球'], ['使用火球攻击', undefined, '火球']];

// ── Fights ──
const on = { on: true, npcNames: { ren: 'レン', mina: 'ミナ' }, companions: {} };
const QUOTE = '影の獣が牙をむいた', START = { foes: [{ name: '影の獣', size: 'strong' }], quote: QUOTE };
const turn = (state, n, action, report, ctx = on, reply = `${QUOTE}。レンが身構える。`, scope) => {
    const asked = { ...state, entries: [...state.entries, user(n, action, scope)] };
    const after = { ...asked, entries: [...asked.entries, gm(n, reply)] }, doc = F.recordFightReport(asked, after, report, `t-${n}`, action, ctx);
    if (doc) after.narrativeFight = doc;
    return after;
};
const live = s => F.openFight(F.reconcileNarrativeFight(s.narrativeFight, s.entries));
{
    assert.equal(turn(empty, 1, 'x', { ...START, quote: 'ない言葉' }).narrativeFight, undefined);
    assert.equal(turn(empty, 1, 'x', START, { on: false }).narrativeFight, undefined);
    assert.equal(turn(empty, 1, 'x', { ...START, foes: [{ name: '兵', size: 'horde', count: 200 }] }).narrativeFight.fights[0].foes[0].size, 'strong', 'no hordes unless the limits are lifted');
    let s = make(make(empty, '一閃', { size: 'large' }), '星読みの一矢', {}, false, { only: true, owner: REN });
    s = turn(s, 1, '森へ', START);
    assert.equal(F.fightNow(live(s)).round, 0);

    // The GM is told what is then stored, and the same words give the same outcome however they are asked again.
    const action = '〔一閃〕 踏み込む', asked = { ...s, entries: [...s.entries, user(2, action)] };
    const told = F.formatFightPrompt(asked, action, on), order = F.readFightOrder(asked, action, live(s), on), out1 = F.resolveFightTurn(asked, live(s), order, on);
    assert.match(told, /\[Fight, turn 1\][\s\S]*uses "一閃"/);
    assert.equal(F.formatFightPrompt(asked, `次の行動への返事を書き直してください: ${action}`, on), told, 'a rewrite does not roll again');
    assert.notEqual(new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(w => F.resolveFightTurn(asked, live(s), { ...order, words: w }, on).grade)).size, 1);
    const s2 = turn(s, 2, action, { act: 'talk', foes: [{ name: '影の獣', size: 'weak' }] });
    assert.deepEqual(F.fightNow(live(s2)), out1.after, 'the reply cannot settle or rewrite a decided turn');
    assert.equal(F.restLeft(F.fightNow(live(s2)), item(s, '一閃'), 'player'), 4);
    assert.equal(F.readFightOrder(s2, '〔一閃〕 もう一度', live(s2), on).unusable, '一閃');

    // A companion's own technique needs the companion here.
    assert.equal(F.readFightOrder(s, '〔レン: 星読みの一矢〕', live(s), on).by.id, REN.id);
    assert.equal(F.readFightOrder(s, '〔星読みの一矢〕', live(s), on).technique, undefined);
    assert.equal(F.readFightOrder({ ...s, world: { currentLocationId: 'port' } }, '〔レン: 星読みの一矢〕', live(s), { ...on, npcLocations: { ren: 'tower' } }).technique, undefined);

    // A choice the GM offered names the technique without brackets.
    assert.equal(F.readFightOrder(s, '2. 一閃で斬りこむ', live(s), on).technique?.name, '一閃');
    assert.equal(F.readFightOrder(s, 'レンに星読みの一矢を頼む', live(s), on).by?.id, REN.id);
    assert.equal(F.readFightOrder(s, '星読みの一矢をまねる', live(s), on).technique, undefined);
    assert.equal(F.readFightOrder(s2, '一閃で斬りこむ', live(s2), on).unusable, '一閃');

    // Those who travel along join an attack, not a talk, and only while they stand.
    const party = { ...on, companions: { [REN.id]: 'レン' } }, tries = [...Array(80).keys()].map(i => `斬る${i}`), at = (w, c, f = live(s)) => F.resolveFightTurn(s, f, { words: w }, c);
    const landed = tries.filter(w => at(w, party).help.landed);
    assert(landed.length > 25 && landed.length < 55, String(landed.length));
    for (const w of tries) {
        assert.equal(at(w, on).ifHarm.foes[0] - at(w, party).ifHarm.foes[0], landed.includes(w) ? 1 : 0);
        assert.equal(at(w, party).after.foes[0], 7, 'nobody strikes while the action is something else');
    }
    const fallen = { ...live(s), turns: [{ turnId: 't-1', after: { ...F.startOf(live(s)), allies: { [REN.id]: 0 } } }] };
    assert.equal(at('斬る', party, fallen).help, undefined);

    // Whispers and thoughts take no turn.
    for (const scope of ['whisper', 'thought', 'direction']) assert.equal(F.fightNow(live(turn(s, 3, 'ねえ', { act: 'harm' }, on, 'レンが頷く。', scope))).round, 0, scope);
    assert.equal(F.fightWords(empty, '[whisper:npc:ren]\nねえ'), undefined);

    // Words and flight end a fight only when the action worked.
    let settled = 0, fled = 0;
    for (let i = 0; i < 60; i++) {
        const words = `話しかける${i}`, a = { ...s, entries: [...s.entries, user(5, words)] }, { grade } = F.resolveFightTurn(a, live(s), F.readFightOrder(a, words, live(s), on), on);
        const talk = F.fightEnd(turn(s, 5, words, { act: 'talk' }).narrativeFight.fights[0]), flee = F.fightEnd(turn(s, 5, words, { act: 'flee' }).narrativeFight.fights[0]);
        assert.equal(talk, grade === 'great' || grade === 'good' ? 'settled' : undefined);
        assert.equal(flee, grade === 'miss' ? undefined : 'fled');
        settled += talk ? 1 : 0; fled += flee ? 1 : 0;
    }
    assert(settled > 20 && settled < 55 && fled > settled, `${settled} ${fled}`);

    // Taking replies back takes turns back, then the fight.
    const cut = (state, n) => ({ ...state, entries: state.entries.slice(0, -n) });
    assert.equal(F.fightNow(live(cut(s2, 2))).round, 0);
    assert.equal(live(cut(s2, 4)), undefined);
    const left = { ...s2, narrativeFight: F.leaveFight(s2) };
    assert.equal(live(left), undefined);
    assert.equal(F.fightNow(live(cut(left, 2))).round, 0, 'leaving is undone with the message it followed');
    assert.deepEqual(buildRecap(left).flatMap(x => x.rows).map(r => [r.kind, r.status]), [['fight', 'left']]);

    const done = turn(s, 2, '〔⏩ 結果だけ〕', {}), end = F.fightEnd(done.narrativeFight.fights[0]);
    assert(['won', 'lost'].includes(end), end);
    assert.equal(live(done), undefined);

    // Old fights keep their last turn only; without it there is nothing left to stand on.
    let many = s;
    for (let i = 0; i < 5; i++) { for (const [k, w] of [['a', '構える'], ['b', '〔⏩ 〕']]) many = turn(many, `${i}${k}`, w, {}); many = turn(many, `${i}c`, '進む', START); }
    assert(many.narrativeFight.fights.slice(0, -3).every(f => f.turns.length === 1));
    assert(JSON.stringify(many.narrativeFight).length < 20000);
}
{
    // A name inside another word, or inside a longer name, is not that name.
    const LONG = { id: 'npc:rent', name: 'レン太郎' }, both = { ...on, npcNames: { ren: 'レン', rent: 'レン太郎' }, companions: { [REN.id]: 'レン', [LONG.id]: 'レン太郎' } };
    let s = make(make(make(make(empty, '火'), '火球'), '(A-1)*'), '星読み', {}, false, { owner: REN });
    s = { ...s, narrativeTechniques: T.applyTechniqueAction(s, { action: 'teach', id: 'tq-星読み', person: LONG }, false).doc };
    s = turn(s, 1, 'x', START);
    const used = (words) => { const o = F.readFightOrder(s, words, live(s), both); return [o.technique?.name, o.by?.name]; };
    for (const [words, name] of NAMED) assert.equal(used(words)[0], name, words);
    // Without kana, only the language of the page tells 大火球 from Chinese words that stand side by side.
    for (const [words, ja, zh] of NO_KANA) for (const [japanese, name] of [[true, ja], [false, zh]]) assert.equal(F.readFightOrder(s, words, live(s), { ...both, japanese }).technique?.name, name, `${words} ${japanese}`);
    assert.deepEqual(used('レン太郎が星読みを放つ'), ['星読み', 'レン太郎']);
    assert.deepEqual(used('レンが星読みを放つ'), ['星読み', 'レン']);
    s.narrativeTechniques.items.find(i => i.name === '星読み').by.reverse();
    assert.deepEqual(used('レンが星読みを放つ'), ['星読み', 'レン']);
    assert.deepEqual(used('レン太郎が星読みを放つ'), ['星読み', 'レン太郎']);
    for (const names of [['兵', '城門の兵'], ['城門の兵', '兵']]) {
        const f = { id: 'f', turnId: 't-1', foes: names.map(name => ({ name, size: 'tough' })), turns: [] }, aim = words => names[F.resolveFightTurn(s, f, { words }, on).aim];
        assert.deepEqual([aim('城門の兵を斬る'), aim('兵を斬る')], ['城門の兵', '兵']);
    }
}
{
    // Lifted: one sweep fells everyone, and a horde is counted, not listed.
    const lifted = { ...on, limitsOff: true }, foes = [{ name: '兵の群れ', size: 'horde', count: 200 }, { name: '将', size: 'boss' }];
    let s = make(empty, '星落とし', { reach: 'group', free: { harm: 'fell', rest: 0, everyone: true, sure: true } }, true);
    s = turn(s, 1, 'x', { ...START, foes }, lifted);
    assert.equal(F.headsLeft(foes[0], 5), 100);
    assert.equal(F.fightEnd(turn(s, 2, '〔星落とし〕', {}, lifted).narrativeFight.fights[0]), 'won');
    // The switch counts from when the fight began.
    assert.equal(F.fightEnd(turn(s, 2, '〔星落とし〕', {}, on).narrativeFight.fights[0]), 'won');
    const plain = turn({ ...s, narrativeFight: undefined, entries: [] }, 1, 'x', START);
    assert.equal(F.fightEnd(turn(plain, 2, '〔星落とし〕', {}, lifted).narrativeFight.fights[0]), undefined);
}
{
    // How long and how hard: a boss is a real fight, a weak foe is not.
    const kit = T.readNarrativeTechniques({ items: ['small', 'medium', 'large'].map(size => ({ id: size, ...parts(size, { size }), by: [T.HERO] })) });
    const run = (size) => {
        let won = 0, rounds = 0; const N = 600;
        for (let i = 0; i < N; i++) {
            const f = { id: `f${i}`, turnId: 'x', foes: [{ name: '敵', size }], turns: [] };
            for (let r = 0; r < 40 && !F.fightEnd(f); r++) {
                const t = [...kit.items].reverse().find(x => F.restLeft(F.fightNow(f), x, 'player') === 0), o = F.resolveFightTurn({}, f, { words: `w${r}`, technique: t, by: T.HERO }, on);
                f.turns.push({ turnId: `t${r}`, after: o.after, ...(o.end ? { end: o.end } : {}) });
            }
            won += F.fightEnd(f) === 'won' ? 1 : 0; rounds += f.turns.length;
        }
        return [won / N, rounds / N];
    };
    const [weak, weakLen] = run('weak'), [boss, bossLen] = run('boss');
    assert(weak > .97 && weakLen < 2.5, `${weak} ${weakLen}`);
    assert(boss > .4 && boss < .7 && bossLen > 4 && bossLen < 9, `${boss} ${bossLen}`);
}

// ── The page: the button pressed goes out with a choice too, names are read as the host reads them, and a GM that cannot play fights is named ──
{
    const file = name => fs.readFileSync(path.join(__dirname, '../webview/modules', name), 'utf8');
    const el = (tag = 'div', text = '', cls = '') => ({ tag, text, cls, kids: [], dataset: {}, attrs: {}, on: {}, setAttribute(k, v) { this.attrs[k] = v; }, append(...k) { this.kids.push(...k); }, appendChild(k) { this.kids.push(k); }, replaceChildren(...k) { this.kids = k; }, addEventListener(t, f) { this.on[t] = f; }, focus() {} });
    const all = (e) => typeof e === 'string' ? [e] : [e.text, ...e.kids.flatMap(all)].filter(Boolean);
    const ids = { 'chat-log': el(), 'fight-bar': el(), techniques: el() }, heard = [], sent = [], input = Object.assign(el(), { value: '' });
    const page = {
        T: key => key, vscode: { postMessage: m => sent.push(m) }, freeInput: input, sendFreeInput() {}, isInputLocked: () => false, resetUtteranceForm() {}, setTimeout, clearTimeout, console,
        document: { documentElement: { lang: 'zh-CN' }, getElementById: id => ids[id], querySelectorAll: () => [], createElement: tag => { const e = el(tag); Object.defineProperty(e, 'textContent', { set(v) { e.text = v; }, get: () => e.text }); return e; } },
        optionsBar: Object.assign(el(), { innerHTML: '' }), pushOptimisticPlayerEntry: text => { page.shown = text; return 'user-1'; }, getAuthorsNote: () => '', clearAuthorsNote() {}, scrollToBottom() {}, saveState() {}, showGmLoading() {},
        adventureUi: { node: (tag, text, cls) => el(tag, text, cls), button: (text, click) => Object.assign(el('button', text), { click }), openDialog: () => el() },
        addEventListener: (type, f) => { if (type === 'message') heard.push(f); },
    };
    page.window = page;
    require('node:vm').createContext(page);
    require('node:vm').runInContext(file('82e-techniques.js'), page);
    const start = file('10-game-state.js').indexOf('let lastOptions = [];'), code = file('10-game-state.js').slice(start), stop = code.search(/\r?\n}\r?\n/);
    require('node:vm').runInContext(code.slice(0, stop + 3), page);
    const button = (name, by = '') => ({ id: name, name, by, look: '', left: 0 });
    const view = { type: 'techniquesView', on: true, items: [], offers: [], people: [], ended: [], fight: { id: 'f', round: 0, hero: 'fresh', foes: [], allies: [], buttons: [button('火'), button('火球'), button('一閃'), button('(A-1)*')] } };
    const show = v => heard.forEach(f => f({ data: v })), press = name => ids['fight-bar'].kids[1].kids.find(b => b.text === name).click(), choose = () => page.optionsBar.kids.at(-1).on.click();
    show(view);
    page.renderOptions(['踏み込む']);
    choose();
    assert.deepEqual([sent.at(-1).text, page.shown], ['踏み込む', '1. 踏み込む']);
    press('一閃');
    page.renderOptions(['踏み込む']);
    choose();
    assert.deepEqual([sent.at(-1).type, sent.at(-1).text, page.shown], ['selectOption', '〔一閃〕 踏み込む', '〔一閃〕 踏み込む']);

    let round = 0;
    const lit = () => ids['fight-bar'].kids[1].kids.filter(b => b.attrs['aria-pressed'] === 'true').map(b => b.text);
    const fresh = (buttons = view.fight.buttons) => { input.value = ''; show({ ...view, fight: { ...view.fight, buttons, round: ++round } }); };
    const type = words => { input.value = words; input.on.input(); return lit(); };
    for (const [lang, cases] of [['zh-CN', NAMED], ['ja', NAMED.filter(([w]) => /[ぁ-ん]/.test(w))], ['ja', NO_KANA], ['zh-CN', NO_KANA.map(([w, , zh]) => [w, zh])]]) for (const [words, name] of cases.filter(([w]) => !w.startsWith('〔'))) {
        page.document.documentElement.lang = lang;
        fresh();
        assert.deepEqual(type(words), name ? [name] : [], `page: ${lang} ${words}`);
        assert.equal(page.withTechnique(words, 'public'), words, 'words alone go out as they are: the host reads who does what');
    }

    // One technique, two people: the words say whose it is, and a button pressed says it for certain.
    fresh([button('星読み'), button('星読み', 'レン'), button('星読み', 'レン太郎'), button('一閃'), button('霧抜き', 'レン')]);
    assert.deepEqual(type('レンが星読みを放つ'), ['レン: 星読み']);
    assert.deepEqual(type('レン太郎が星読みを放つ'), ['レン太郎: 星読み']);
    assert.deepEqual(type('星読みを放つ'), ['星読み']);
    assert.deepEqual(type('霧抜きをまねる'), [], 'a technique of a companion needs the name');
    assert.deepEqual(type('歩く'), [], 'the light goes out with the words');
    const s1 = turn(make(empty, '星読み'), 1, 'x', START), taught = { ...s1, narrativeTechniques: T.applyTechniqueAction(s1, { action: 'teach', id: 'tq-星読み', person: REN }, false).doc };
    const goes = words => F.readFightOrder(taught, page.withTechnique(words, 'public'), live(taught), on).by?.id;
    type('レンが星読みを放つ');
    assert.equal(goes('レンが星読みを放つ'), REN.id, 'from the text field to the record');
    fresh([button('星読み'), button('星読み', 'レン'), button('一閃')]);
    press('レン: 星読み');
    assert.deepEqual(type('星読みを頼む'), ['レン: 星読み']);
    assert.equal(page.withTechnique('星読みを頼む', 'public'), '〔レン: 星読み〕 星読みを頼む');
    assert.deepEqual(type('一閃で斬る'), ['一閃'], 'naming another one lets go of the button');
    assert.equal(page.withTechnique('一閃で斬る', 'public'), '一閃で斬る');

    const notice = 'webview.techniques.gmCannot', told = root => all(ids[root]).includes(notice);
    show(view);
    assert.deepEqual([told('techniques'), told('fight-bar')], [false, false]);
    show({ ...view, gmCannot: true });
    assert.deepEqual([told('techniques'), told('fight-bar')], [true, true]);
    show({ ...view, on: false, fight: undefined, gmCannot: true });
    assert.equal(told('techniques'), false, 'with the rule off, only that is said');
}

// ── Every ordinary technique is a legal ability for the battle engine ──
{
    const { statuses } = JSON.parse(fs.readFileSync(path.join(__dirname, '../resources/combat-abilities/v1-reference-abilities.json'), 'utf8'));
    for (const size of T.TECHNIQUE_SIZES) for (const reach of T.TECHNIQUE_REACHES) for (const kind of T.TECHNIQUE_KINDS) for (const a of T.TECHNIQUE_ACTS) for (const b of T.TECHNIQUE_ACTS) {
        const t = { id: 'x', by: [T.HERO], ...T.readTechniqueParts(parts('x', { size, reach, kind, acts: [a, b] }), false) };
        assert.deepEqual(A.validateTechniqueAbility(A.techniqueAbility(t, false), false, statuses).errors, [], `${size} ${reach} ${kind} ${a} ${b}`);
    }
    const wild = { id: 'x', by: [T.HERO], ...T.readTechniqueParts(parts('x', { acts: [...T.TECHNIQUE_ACTS], reach: 'group', free: { harm: 'fell', rest: 0, everyone: true } }), true) };
    assert.equal(A.validateTechniqueAbility(A.techniqueAbility(wild, true), true, statuses).valid, true);
}

// ── Through the real turn, prompt and screen ──
const write = (name, value) => fs.writeFileSync(path.join(ws, name), JSON.stringify(value));
const read = () => JSON.parse(fs.readFileSync(path.join(ws, 'game_state.json'), 'utf8'));
const rules = r => { write('game_rules.json', r); clearGameRulesCache(); };
const ask = (content) => { const now = read(); write('game_state.json', { ...now, entries: [...now.entries, { id: `u-${now.entries.length}`, role: 'user', sender: 'P', content }] }); return prompt.buildGmPromptContext(content); };
const answer = (turnId, playerAction, narration, extra = {}) => {
    assert.ok(processTurnResult({ turnId, playerAction, narration, statePatch: [], ...extra }), turnId);
    sync.setGameEntryHistory(read().entries); write('game_history.json', read().entries);
};
(async () => {
    write('game_state.json', { schemaVersion: 2, entries: [user(0, 'x'), gm(0, 'はじまり')], status: {}, options: [] });
    write('game_history.json', read().entries); sync.setGameEntryHistory(read().entries);
    assert.deepEqual([normalizeGameRules({}).talkFights, normalizeGameRules({}).techniqueLimitsOff, worldGenesisRules().talkFights], [false, false, true]);
    rules({});
    assert.doesNotMatch(ask('歩く'), /\[Fights\]|\[Techniques\]/);
    answer('t-off', '歩く', `${QUOTE}。`, { fight: START });
    assert.equal('narrativeFight' in read(), false);
    rules({ talkFights: true, enableStoryCombat: true });
    assert.doesNotMatch(ask('歩く'), /\[Fights\]/, 'the battle screen has the fights when it is on');
    answer('t-off2', '歩く', '道が続く。');
    rules({ talkFights: true });

    const posts = [], gate = { run: async (_w, _r, fn) => { try { return { status: 'completed', value: await fn() }; } catch (error) { return { status: 'failed', error }; } } };
    const press = async (message) => { posts.length = 0; await handleTechniques(message, gate, m => posts.push(m), async () => true, () => false); return posts.at(-1); };
    assert.equal((await press({ action: 'save', parts: parts('一閃', { size: 'large' }) })).saved, true);
    assert.equal((await press({ action: 'limits', off: true })).limitsOff, true);
    await press({ action: 'limits', off: false });

    assert.match(ask('森へ'), /\[Fights\][\s\S]*\[Techniques\][\s\S]*一閃/);
    answer('t-1', '森へ', `${QUOTE}。`, { fight: START, statePatch: [{ op: 'add', path: '/narrativeFight', value: { version: 1, fights: [] } }, { op: 'add', path: '/narrativeTechniques', value: { version: 1, items: [] } }] });
    assert.equal(live(read()).foes[0].name, '影の獣', 'the GM cannot write the record itself');
    assert.equal(read().narrativeTechniques.items.length, 1);
    assert.deepEqual(techniquesView(ws).fight.buttons.map(b => b.name), ['一閃']);
    assert.match((await press({ action: 'remove', id: techniquesView(ws).items[0].id })).error, /./, 'no changes during a fight');

    const text = ask('〔一閃〕 踏み込む');
    assert.match(text, /The program has decided this turn/);
    const s = read(), expected = F.resolveFightTurn(s, live(s), F.readFightOrder(s, '〔一閃〕 踏み込む', live(s), on), on).after;
    answer('t-2', '〔一閃〕 踏み込む', '刃が走る。');
    assert.deepEqual(read().narrativeFight.fights[0].turns[0].after, expected);
    if (live(read())) { await press({ action: 'leave' }); assert.equal(live(read()), undefined); }
    assert.equal(techniquesView(ws).ended.length, 1);
    // The reply is stored under the words and rules the GM was told, whatever is changed while it is written.
    const change = (f) => { const now = read(); f(now); write('game_state.json', now); };
    const begin = (n) => { ask('森へ'); answer(`t-b${n}`, '森へ', `${QUOTE}。`, { fight: START }); assert.ok(live(read()), 'a fight is open'); };
    begin(1);
    for (let i = 0; i < 6 && live(read()); i++) {
        ask(`踏み込む${i}`);
        const now = read(), told = F.resolveFightTurn(now, live(now), F.readFightOrder(now, '', live(now), on), on).after;
        change(st => { st.entries.at(-1).content = `逃げる${i}`; });
        rules({ talkFights: i % 2 === 0, techniqueLimitsOff: true });
        answer(`t-e${i}`, `踏み込む${i}`, '刃が走る。');
        assert.deepEqual(read().narrativeFight.fights.at(-1).turns.at(-1).after, told, `turn ${i}`);
        assert.equal(read().entries.at(-2).content, `逃げる${i}`, 'the edit itself stays');
        rules({ talkFights: true });
    }
    if (live(read())) await press({ action: 'leave' });
    // The relay asks too, before the page's copy of the state has the new message.
    {
        const { noteFightAsked } = require(path.join(out, 'talkFightHost.js'));
        begin('r');
        change(st => { st.entries.push({ id: 'u-relay', role: 'user', sender: 'P', content: '〔一閃〕 踏み込む' }); });
        noteFightAsked();
        const now = read(), told = F.resolveFightTurn(now, live(now), F.readFightOrder(now, '', live(now), on), on).after;
        change(st => { st.entries.at(-1).content = '逃げる'; });
        rules({ talkFights: false });
        answer('t-r', '〔一閃〕 踏み込む', '刃が走る。');
        assert.deepEqual(read().narrativeFight.fights.at(-1).turns.at(-1)?.after, told, 'relay');
        rules({ talkFights: true });
        if (live(read())) await press({ action: 'leave' });
        assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../src/extension.ts'), 'utf8'), /noteFightAsked\([^)]/, 'the host reads the saved state itself');
    }
    const HORDE = { ...START, foes: [{ name: '影の獣', size: 'horde', count: 200 }] };
    ask('進む'); rules({ talkFights: true, techniqueLimitsOff: true });
    answer('t-h', '進む', `${QUOTE}。`, { fight: HORDE });
    assert.equal(live(read()).foes[0].size, 'strong', 'no horde: the GM was not told of any');
    await press({ action: 'leave' });
    // The next turn goes by the rules of its own time, and so does a turn whose prompt was not made here.
    ask('進む'); answer('t-h2', '進む', `${QUOTE}。`, { fight: HORDE });
    assert.equal(live(read()).foes[0].size, 'horde');
    await press({ action: 'leave' });
    rules({ talkFights: false });
    change(st => st.entries.push({ id: 'u-hand', role: 'user', sender: 'P', content: '進む' }));
    const count = read().narrativeFight.fights.length;
    answer('t-h3', '進む', `${QUOTE}。`, { fight: START });
    assert.equal(read().narrativeFight.fights.length, count);
    rules({ talkFights: true });

    // Which GMs are never told of a fight.
    const { fightsReachGm } = require(path.join(out, 'talkFightHost.js'));
    for (const p of ['ollama', 'koboldcpp', 'openrouter', 'command', 'clipboard']) assert.deepEqual([fightsReachGm(p, false), fightsReachGm(p, true)], [false, true], p);
    for (const p of ['grok', 'grok-acp', 'vscode-lm', 'codex-app-server', 'claude-code-subscription', 'antigravity-cli', 'deepseek-api']) assert.equal(fightsReachGm(p, false), true, p);
    settings['gmBridge.provider'] = 'ollama';
    assert.equal(techniquesView(ws).gmCannot, true);
    delete settings['gmBridge.provider'];
    assert.equal(techniquesView(ws).gmCannot, undefined);
    fs.writeFileSync(path.join(ws, 'game_history.json'), '{broken');
    assert.ok(processTurnResult({ turnId: 't-9', playerAction: 'y', narration: '波返しを覚えた。', statePatch: [], technique: { name: '波返し', quote: '波返しを覚えた' } }));
    assert.equal(read().narrativeTechniques.offers.length, 0, 'an unreadable log costs the offer, not the turn');

    const llm = { turn_result: { fight: START, technique: { name: 'x' } }, narrativeFight: { version: 1 }, narrativeTechniques: { version: 1 }, entries: [] };
    const built = buildVscodeLmTurnResult({ turnId: 'x', playerAction: 'a', narrative: 'b', locale: 'ja', llmJson: llm, prev: { entries: [] } });
    assert.deepEqual([built.fight, built.technique], [START, { name: 'x' }]);
    const merged = mergeVscodeLmGameState({ entries: [] }, { ...llm, fight: {}, technique: {} }, 'b', 'x', 'ja');
    for (const key of ['narrativeFight', 'narrativeTechniques', 'fight', 'technique']) assert.equal(key in merged, false, key);
    const keys = l => Object.keys(JSON.parse(fs.readFileSync(path.join(__dirname, '../locales', `${l}.json`), 'utf8'))).filter(k => /^webview\.techniques\.|talkFights/.test(k)).sort();
    for (const loc of ['en', 'zh-CN', 'zh-TW']) assert.deepEqual(keys(loc), keys('ja'), loc);
    fs.rmSync(ws, { recursive: true, force: true });
    console.log('own techniques OK');
})().catch((e) => { console.error(e); process.exit(1); });
