'use strict';
// "Fight with stats": what the four stats do in a fight, that ordinary ones change nothing, and that they are the player's alone.
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), vm = require('node:vm');
const Module = require('node:module');
const root = path.join(__dirname, '..'), out = path.join(root, 'out');
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lorerelay-stats-'));
const load = Module._load;
Module._load = function (id, ...rest) {
    return id === 'vscode' ? { workspace: { workspaceFolders: [{ uri: { fsPath: ws } }], getConfiguration: () => ({ get: (_k, d) => d }), onDidChangeConfiguration: () => ({ dispose() {} }) }, window: {}, env: { language: 'ja' }, EventEmitter: class { event() {} fire() {} } } : load.call(this, id, ...rest);
};
const H = require(path.join(out, 'heroStatsCore.js')), F = require(path.join(out, 'talkFightCore.js')), C = require(path.join(out, 'gameRulesCore.js'));
const { narrativeDigest } = require(path.join(out, 'narrativeMemoryCore.js'));
const on = { on: true, npcNames: { ren: 'レン' }, companions: {} }, REN = { id: 'npc:ren', name: 'レン' }, HERO = { id: 'player', name: '' };
const user = (n, content) => ({ id: `u-${n}`, role: 'user', sender: 'P', content }), gm = (id, content) => ({ id, role: 'gm', sender: 'GM', content });
const tech = (name, extra = {}) => ({ id: name, name, look: '', acts: ['harm'], reach: 'one', size: 'small', kind: 'body', by: [HERO], ...extra });
const BOSS = [{ name: '竜', size: 'boss' }], S = (power = 3, speed = 3, guard = 3, heart = 3) => ({ power, speed, guard, heart });
const begin = (id, stats, items = [], foes = BOSS, extra = {}) => ({ entries: [user(1, '森へ'), gm('t-1', 'レンがいる。竜が来た。')], narrativeTechniques: { version: 1, items, offers: [] }, narrativeFight: { version: 1, fights: [{ id, turnId: 't-1', foes, turns: [], with: ['レン'], ...(stats ? { stats } : {}), ...extra }] } });
const go = (s, move, ctx = on) => { const r = F.quickMove(s, move, ctx); assert.equal(r.error, undefined, JSON.stringify(move)); return { ...s, narrativeFight: r.doc }; };
const last = s => s.narrativeFight.fights.at(-1), turn = s => last(s).turns.at(-1);
const KIT = [tech('突き'), tech('一閃', { size: 'large' }), tech('叫び', { kind: 'mind', size: 'medium' }), tech('火', { kind: 'arcane' }), tech('星読み', { by: [REN] })];
const MOVES = [{ act: 'harm' }, { act: 'hinder', words: '砂' }, { act: 'talk' }, { act: 'flee' }, { technique: '突き', by: 'player' }, { technique: '一閃', by: 'player' }, { technique: '叫び', by: 'player' }, { technique: '火', by: 'player' }, { technique: '星読み', by: REN.id }];
const N = 400;

// ── Ordinary stats change nothing, and neither does this version ──
{
    const all = [];
    for (let i = 0; i < 60; i++) for (const m of MOVES) {
        const plain = go(begin('o' + i, undefined, KIT), m), three = go(begin('o' + i, S(), KIT), m);
        assert.deepEqual(last(three).turns, last(plain).turns);
        assert.equal('felt' in turn(plain), false);
        all.push(turn(plain));
    }
    // Taken with main at c1072ce, before there were stats: saved fights go on as they would have.
    assert.equal(narrativeDigest(all).slice(0, 16), 'fc161005ad721d12');
}
// ── What each one does ──
const many = (stats, move, items = KIT) => Array.from({ length: N }, (_, i) => turn(go(begin('m' + i, stats, items), move)));
const depth = turns => turns.reduce((n, t) => n + 11 - t.after.foes[0], 0) / N, hits = turns => turns.filter(t => t.hit === '').length / N;
{
    const at = (stats, id) => depth(many(stats, id === 'harm' ? { act: 'harm' } : { technique: id, by: 'player' }));
    for (const id of ['harm', '一閃']) assert(at(S(5), id) > at(S(), id) + .3 && at(S(1), id) < at(S(), id) - .3, id);
    assert(at(S(3, 3, 3, 5), '叫び') > at(S(), '叫び') + .3, 'heart for a technique of the mind');
    assert.equal(at(S(5), '叫び'), at(S(), '叫び'), 'strength does nothing for it');
    assert.equal(at(S(5, 3, 3, 5), '火'), at(S(), '火'), 'other kinds stay ordinary');
    const miss = s => many(s, { act: 'harm' }).filter(t => t.grade === 'miss').length;
    assert(miss(S(3, 5)) < miss(S()) && miss(S()) < miss(S(3, 1)));
    const away = s => many(s, { act: 'flee' }).filter(t => t.end === 'fled').length;
    assert(away(S(3, 5)) > away(S()) && away(S()) > away(S(3, 1)));
    assert(hits(many(S(3, 3, 5), { act: 'harm' })) < hits(many(S(), { act: 'harm' })) && hits(many(S(), { act: 'harm' })) < hits(many(S(3, 3, 1), { act: 'harm' })));
    const settled = s => many(s, { act: 'talk' }).filter(t => t.end === 'settled').length;
    assert(settled(S(3, 3, 3, 5)) > settled(S()) && settled(S()) > settled(S(3, 3, 3, 1)) && settled(S(3, 3, 3, 1)) > 0, 'words are never quite hopeless');
}
// ── The record says when a stat made the difference, and only then ──
{
    for (const stats of [S(5, 5, 5, 5), S(1, 1, 1, 1), S(10, 10, 10, 10), S(5, 1, 5, 1)]) for (const m of MOVES) for (let i = 0; i < 80; i++) {
        const a = turn(go(begin('r' + i, stats, KIT), m)), b = turn(go(begin('r' + i, undefined, KIT), m)), felt = a.felt ?? [];
        assert(a.after.foes[0] >= 0 && a.after.hero >= 0 && a.after.hero <= 6);
        if (a.grade !== b.grade) assert(felt.some(x => /^(speed|heart)/.test(x)));
        else assert(!felt.some(x => /^(speed|heart)/.test(x)));
        if (a.grade === b.grade) assert.equal(a.after.foes[0] < b.after.foes[0], felt.some(x => /^(power|mind)\+/.test(x)));
        if (a.grade === b.grade && a.hit !== b.hit) assert(felt.includes(a.hit === undefined ? 'guard+' : 'guard-'));
        if (m.act && m.act !== 'harm') assert(!felt.some(x => /^(power|mind)/.test(x)), 'only an attack has a depth');
        if (m.by === REN.id) assert(!felt.some(x => !/^guard/.test(x)), 'a companion is ordinary');
    }
}
// ── Kept with the fight: back, again and to the end ──
{
    let s = begin('k', S(5, 1, 5, 1), KIT);
    for (const m of [{ act: 'harm' }, { technique: '一閃', by: 'player' }, { act: 'harm' }]) if (F.openFight(s.narrativeFight)) s = go(s, m);
    const n = last(s).turns.length, back = { ...s, narrativeFight: F.takeBackMove(s).doc };
    assert.equal(last(back).turns.length, n - 1);
    assert.deepEqual(last(back).stats, S(5, 1, 5, 1));
    // The stats set meanwhile do not reach a fight that is on.
    assert.deepEqual(go(back, { act: 'harm' }, { ...on, stats: S(1, 5, 1, 5) }).narrativeFight, s.narrativeFight);
    const start = begin('p', S(5, 1, 5, 1), KIT), all = { ...start, narrativeFight: F.playOut(start, on).doc };
    let hand = start; for (const t of last(all).turns) hand = go(hand, t.technique ? { technique: t.technique, by: t.by ? REN.id : 'player' } : { act: 'harm' });
    assert.deepEqual(hand.narrativeFight, all.narrativeFight);
    const read = F.readNarrativeFight(JSON.parse(JSON.stringify(all.narrativeFight)));
    assert.deepEqual(read, all.narrativeFight);
    assert.deepEqual(F.readNarrativeFight({ fights: [{ ...last(start), stats: { power: 99, speed: -4, guard: 'x' } }] }).fights[0].stats, S(10, 1));
    assert.deepEqual(F.readNarrativeFight({ fights: [{ ...last(s), turns: [{ ...last(s).turns[0], felt: ['power+', 'x'] }] }] }).fights[0].turns[0].felt, ['power+']);
}
// ── The GM: starts the fight, cannot set the stats, and hears little ──
{
    const before = { entries: [user(1, '森へ')] }, after = { entries: [user(1, '森へ'), gm('t-1', '竜が襲いかかる。')] };
    const report = { foes: BOSS, quote: '竜が襲いかかる', stats: S(9, 9, 9, 9) };
    assert.deepEqual(F.recordFightReport(before, after, report, 't-1', '森へ', { on: true, stats: S(5, 1) }).fights[0].stats, S(5, 1));
    assert.equal('stats' in F.recordFightReport(before, after, report, 't-1', '森へ', { on: true }).fights[0], false);
    const ask = (s, ctx) => F.formatFightPrompt({ ...s, entries: [...s.entries, user(2, '斬りつける')] }, '斬りつける', ctx);
    assert.match(ask(begin('g', S(5, 2)), on), /The protagonist is very strong, slow\./);
    assert.doesNotMatch(ask(begin('g', S()), on), /The player set this/);
    assert.equal(ask(begin('g', S()), on), ask(begin('g'), on), 'nothing is added for ordinary ones');
    assert.match(F.formatFightPrompt(before, '森へ', { on: true, stats: S(3, 3, 3, 1) }), /very faint of heart/);
    // A move in the player's own words: the reply is told the same as is stored.
    for (let i = 0; i < 60; i++) {
        const s = begin('w' + i, S(5, 1, 5, 3)), asked = { ...s, entries: [...s.entries, user(2, '斬りつける')] }, text = F.formatFightPrompt(asked, '斬りつける', on);
        const told = F.recordFightReport(asked, { ...asked, entries: [...asked.entries, gm('t-2', '剣が当たる。')] }, { act: 'harm' }, 't-2', '斬りつける', on).fights[0].turns[0].felt ?? [];
        assert.equal(told.includes('power+'), text.includes('strength drives the blow deeper'));
        assert.equal(told.includes('speed-'), text.includes('slowness hinders'));
    }
}
// ── Limits ──
{
    const play = (base, free) => H.statsInPlay(base && { base }, free);
    assert.deepEqual(play(undefined, false), S());
    assert.deepEqual(play(S(10, 10, 10, 10), true), S(10, 10, 10, 10));
    assert.deepEqual(play(S(10, 10, 10, 10), false), S());
    assert.deepEqual(play(S(10, 1, 3, 3), false), S(5, 1, 3, 3));
    assert.deepEqual(play(S(1, 1, 1, 1), false), S(1, 1, 1, 1), 'fewer than twelve is allowed');
    for (let i = 0; i < 300; i++) { const v = Object.values(play(S(...[7, 11, 13, 17].map(p => 1 + i * p % 10)), false)); assert(v.every(x => x >= 1 && x <= 5) && v.reduce((a, b) => a + b) <= 12); }
    assert.deepEqual(H.readHeroStats({ base: { power: 4.9, speed: NaN, extra: 3 } }), { base: S(4) });
    assert.equal(H.readHeroStats('x'), undefined);
    const n = (r, base) => C.normalizeGameRules(r, base ?? C.DEFAULT_GAME_RULES);
    assert.equal('heroStats' in n({ playStyle: 'techniques' }), false, 'older adventures get nothing new');
    assert.deepEqual(n({ playStyle: 'story' }, n({ playStyle: 'stats', heroStats: { base: S(5, 1) } })).heroStats, { base: S(5, 1) }, 'kept while another way is chosen');
    assert.equal(C.rulesInPlay(n({ playStyle: 'stats' })).talkFights, true);
    assert.equal(C.shownPlayStyle(n({ playStyle: 'stats' })), 'stats');
    assert.deepEqual(C.newAdventureRules('stats', S(5, 1)).heroStats, { base: S(5, 1) });
    assert.deepEqual(C.newAdventureRules('techniques', S(5, 1)).heroStats, { base: S() }, 'a new protagonist does not take over the last one\'s');
}
// ── Said only when it told ──
{
    const felt = (size, item) => Array.from({ length: 200 }, (_, i) => turn(go(begin('d' + i, S(7), [item], [{ name: '小物', size }], { limitsOff: true }), { technique: item.name, by: 'player' })))
        .filter(x => x.grade === 'good' && x.felt?.includes('power+')).length;
    assert.equal(felt('weak', tech('一閃', { size: 'large' })), 0, 'it would have gone down anyway');
    assert(felt('boss', tech('一閃', { size: 'large' })) > 20);
}
// ── The host ──
{
    const G = require(path.join(out, 'gameRules.js')), host = require(path.join(out, 'playStyleHost.js')), sync = require(path.join(out, 'gameStateSync.js')), { fightContext } = require(path.join(out, 'talkFightHost.js'));
    const put = (name, v) => fs.writeFileSync(path.join(ws, name), JSON.stringify(v));
    const rules = r => { put('game_rules.json', r); G.clearGameRulesCache(); };
    rules({ playStyle: 'stats', talkFights: true, heroStats: { base: S(5, 1) } });
    assert.deepEqual(fightContext().stats, S(5, 1));
    rules({ playStyle: 'techniques', talkFights: true, heroStats: { base: S(5, 1) } });
    assert.equal(fightContext().stats, undefined, 'techniques alone go without');
    const s = begin('h', S(5, 1)); put('game_state.json', s); sync.setGameEntryHistory(s.entries);
    rules({ playStyle: 'stats', talkFights: true, heroStats: { base: S(5, 1) } });
    assert.equal(host.heroStatsHeld({ base: S(1, 5) }), true);
    assert.equal(host.heroStatsHeld({ base: S(5, 1) }), false, 'the same again changes nothing');
    assert.equal(host.playStyleHeld('techniques', false), true);
    put('game_state.json', { ...s, narrativeFight: { version: 1, fights: [] } });
    assert.equal(host.heroStatsHeld({ base: S(1, 5) }), false);
    // A story under way keeps its protagonist's stats unless new ones are set with the choice.
    host.beginWithPlayStyle('story', { shown: true, touched: true }, false);
    assert.deepEqual([G.loadGameRules().playStyle, G.loadGameRules().heroStats], ['story', { base: S(5, 1) }]);
    host.beginWithPlayStyle('stats', { shown: true, touched: true, stats: S(2, 4) }, false);
    assert.deepEqual(G.loadGameRules().heroStats, { base: S(2, 4) });
    host.beginWithPlayStyle('stats', { shown: true, touched: true }, false);
    assert.deepEqual(G.loadGameRules().heroStats, { base: S(2, 4) }, 'the way alone was picked');
    put('game_state.json', s);
    assert.equal(host.beginWithPlayStyle('stats', { shown: true, touched: true, stats: S(1, 5) }, false), false, 'not in a fight, from the start screen either');
    assert.deepEqual(G.loadGameRules().heroStats, { base: S(2, 4) });
    // What was set beyond the limits stays saved while they are on.
    rules({ playStyle: 'stats', heroStats: { base: S(10, 1, 1, 1) } });
    assert.deepEqual(host.heroStatsToSave({ base: S(5, 2, 1, 1) }), { base: S(10, 2, 1, 1) });
    assert.deepEqual(host.heroStatsToSave({ base: S(4, 1, 1, 1) }), { base: S(4, 1, 1, 1) }, 'unless it is the one changed');
    rules({ playStyle: 'stats', techniqueLimitsOff: true, heroStats: { base: S(10, 1, 1, 1) } });
    assert.deepEqual(host.heroStatsToSave({ base: S(5, 2, 1, 1) }), { base: S(5, 2, 1, 1) });
    for (let i = 0; i < 4000; i++) {
        const r = () => 1 + Math.floor(Math.random() * 10), saved = { base: S(r(), r(), r(), r()) }, sent = H.statsInPlay({ base: S(r(), r(), r(), r()) }, false);
        assert.deepEqual(H.statsInPlay({ base: H.keepLiftedStats(saved, sent) }, false), sent, 'the four come out as they were sent');
    }
    sync.setGameEntryHistory([]); put('game_state.json', { entries: [] });
    host.beginWithPlayStyle('techniques', { shown: true, touched: false }, false);
    assert.deepEqual([G.loadGameRules().playStyle, G.loadGameRules().heroStats], ['techniques', { base: S() }]);
}
// ── The page ──
{
    class Node {
        constructor(tag = 'div') { Object.assign(this, { tag, dataset: {}, children: [], on: {}, attrs: {}, textContent: '', value: '', hidden: false, disabled: false }); }
        append(...all) { for (const c of all) { c.parentElement = this; this.children.push(c); } }
        replaceChildren(...all) { this.children = []; this.append(...all); }
        setAttribute(k, v) { this.attrs[k] = v; }
        addEventListener(type, run) { this.on[type] = run; }
        focus() { page.document.activeElement = this; }
        querySelectorAll(q) { return this.children.flatMap(c => [...(c.tag === q || q === '.' + c.className ? [c] : []), ...c.querySelectorAll(q)]); }
        querySelector(q) { return q.startsWith('option') ? this.old : this.querySelectorAll(q)[0] ?? null; }
    }
    const nodes = Object.fromEntries(['start-style', 'quickstart-style', 'hero-stats', 'gr-play-style', 'gr-play-style-now', 'gr-play-style-refused'].map(id => [id, Object.assign(new Node(), { id })]));
    nodes['gr-play-style'].old = new Node('option');
    const posts = [], hear = [], timers = [];
    const page = { document: { body: new Node(), activeElement: null, getElementById: id => nodes[id], createElement: tag => new Node(tag) }, T: (key, args) => key + (args ? JSON.stringify(args) : ''),
        setTimeout: (run, ms) => ms ? timers.push(run) : run(), clearTimeout: n => { if (n) timers[n - 1] = undefined; }, vscode: { postMessage: m => posts.push(JSON.parse(JSON.stringify(m))) }, addEventListener: (_t, run) => hear.push(run) };
    page.window = page;
    vm.runInNewContext(fs.readFileSync(path.join(root, 'webview/modules/84e-play-style.js'), 'utf8'), page);
    const tell = data => hear.forEach(run => run({ data })), fire = () => { const now = timers.splice(0, timers.length, ...timers.map(() => undefined)); now.forEach(run => run?.()); };
    const steps = box => box.querySelectorAll('button'), box = nodes['start-style'].querySelector('.stat-box'), radio = v => nodes['start-style'].querySelectorAll('input').find(i => i.value === v);
    assert.equal(box.hidden, true, 'the four show only with the way that uses them');
    assert.equal(page.LoreRelayPlayStyle.stats(), undefined);
    radio('stats').on.change();
    assert.equal(box.hidden, false);
    const at = k => { const i = ['power', 'speed', 'guard', 'heart'].indexOf(k); return [steps(box)[i * 2], steps(box)[i * 2 + 1]]; };
    assert.equal(at('power')[1].disabled, true, 'twelve are spent already');
    page.LoreRelayPlayStyle.begin(true);
    assert.deepEqual(posts.pop(), { type: 'newAdventurePlayStyle', style: 'stats', shown: true, touched: true }, 'stats nobody set are not sent');
    radio('stats').on.change();
    at('heart')[0].on.click(); at('heart')[0].on.click(); at('power')[1].on.click(); at('power')[1].on.click();
    assert.deepEqual({ ...page.LoreRelayPlayStyle.stats() }, S(5, 3, 3, 1));
    assert.deepEqual([at('power')[1].disabled, at('heart')[0].disabled], [true, true]);
    page.LoreRelayPlayStyle.begin(true);
    assert.deepEqual(posts.pop(), { type: 'newAdventurePlayStyle', style: 'stats', shown: true, touched: true, stats: S(5, 3, 3, 1) });
    assert.equal(page.LoreRelayPlayStyle.stats(), undefined, 'the next adventure starts from the usual choice');

    const rulesCome = (stats, free = false, playStyle = 'stats') => tell({ type: 'gameRules', rules: { playStyle, techniqueLimitsOff: free }, playStyle: { shown: playStyle, before: 'techniques', stats } });
    const own = nodes['hero-stats'];
    rulesCome(S(), false, 'techniques'); assert.equal(own.hidden, true);
    rulesCome(S(5, 1)); assert.equal(own.hidden, false);
    steps(own)[0].on.click(); steps(own)[0].on.click(); steps(own)[3].on.click();
    assert.equal(posts.length, 0);
    rulesCome(S(5, 1)); fire();
    assert.deepEqual(posts.splice(0), [{ type: 'updateGameRules', rules: { heroStats: { base: S(3, 2) } } }], 'several presses are saved once, and an older answer does not undo them');
    tell({ type: 'techniquesView', limitsOff: false, fight: { id: 'f' } });
    assert(steps(own).every(b => b.disabled) && own.querySelector('.stat-note').textContent === 'webview.stats.inFight');
    tell({ type: 'techniquesView', limitsOff: false });
    assert.equal(steps(own)[0].disabled, false);
    tell({ type: 'techniquesView', limitsOff: true }); assert.deepEqual(posts.pop(), { type: 'getGameRules' });
    rulesCome(S(9, 9, 9, 10), true);
    assert.deepEqual([steps(own)[1].disabled, steps(own)[7].disabled], [false, true]);
    page.replyWaitBlocks = () => true; steps(own)[0].on.click(); fire();
    assert.equal(posts.length, 0, 'while a GM writes nothing changes');

    const keys = l => Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'locales', `${l}.json`), 'utf8'))).filter(k => /^webview\.(stats|techniques\.felt)\./.test(k)).sort();
    assert.equal(keys('ja').length, 27);
    for (const l of ['en', 'zh-CN', 'zh-TW']) assert.deepEqual(keys(l), keys('ja'));
    for (const x of F.FELT) assert(keys('ja').includes('webview.techniques.felt.' + x.slice(0, -1) + (x.endsWith('+') ? 'Up' : 'Down')));
}
console.log('Hero stats: all passed');
