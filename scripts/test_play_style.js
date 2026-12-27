'use strict';
/** The way to play: story only, or fights with techniques. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');

const root = path.join(__dirname, '..'), out = path.join(root, 'out');
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-play-style-'));
process.on('exit', () => fs.rmSync(ws, { recursive: true, force: true }));
const config = { get: (_key, fallback) => fallback, inspect: () => undefined, update: async () => {} };
const vscode = {
    workspace: { workspaceFolders: [{ uri: { fsPath: ws }, name: 'x', index: 0 }], getConfiguration: () => config, isTrusted: true, onDidChangeConfiguration: () => ({ dispose() {} }), textDocuments: [] },
    window: { showWarningMessage: async () => undefined, showErrorMessage: async () => undefined, showInformationMessage: async () => undefined, createOutputChannel: () => ({ appendLine() {}, show() {} }) },
    env: { language: 'ja' }, commands: { executeCommand: async () => undefined }, extensions: { getExtension: () => undefined },
    Uri: { file: p => ({ fsPath: p }), joinPath: (u, ...p) => ({ fsPath: path.join(u.fsPath, ...p) }) },
    EventEmitter: class { event() {} fire() {} }, ConfigurationTarget: { Workspace: 2 },
};
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'vscode' ? vscode : load.call(this, name, ...rest); };
const C = require(path.join(out, 'gameRulesCore.js'));
const G = require(path.join(out, 'gameRules.js'));
const host = require(path.join(out, 'playStyleHost.js'));
const techniques = require(path.join(out, 'techniquesHost.js'));
const prompt = require(path.join(out, 'gmPromptBuilder.js'));
const sync = require(path.join(out, 'gameStateSync.js'));
const { fightContext } = require(path.join(out, 'talkFightHost.js'));
const { buildParlorSafeGameRules } = require(path.join(out, 'parlorPromoteCore.js'));
const { losesTheReply, beginReplyWait } = require(path.join(out, 'replyWait.js'));

const switches = r => [r.talkFights, r.enableRpgMechanics, r.enableStoryCombat];
const file = path.join(ws, 'game_rules.json');
const rules = value => { if (value) fs.writeFileSync(file, JSON.stringify(value)); else fs.rmSync(file, { force: true }); G.clearGameRulesCache(); };
const story = (entries, more = {}) => {
    fs.writeFileSync(path.join(ws, 'game_state.json'), JSON.stringify({ schemaVersion: 2, status: {}, options: [], entries, ...more }));
    sync.setGameEntryHistory(entries);
};

// ── What is saved, and what it amounts to ──
{
    const n = C.normalizeGameRules;
    assert.equal(n({}).playStyle, 'unset');
    assert.equal(n({ playStyle: 'abilities' }).playStyle, 'unset', 'a way this version does not know is no way');
    assert.equal(n({ skillCommentary: true }, n({ playStyle: 'story' })).playStyle, 'story', 'saving another rule keeps it');
    for (const old of [{}, { talkFights: true }, { enableStoryCombat: true }, { talkFights: true, enableRpgMechanics: false }]) {
        assert.deepEqual(C.rulesInPlay(n(old)), n(old), 'an adventure without a choice works as it did');
    }
    const shown = old => C.shownPlayStyle(n(old));
    assert.deepEqual([shown({ talkFights: true }), shown({ enableRpgMechanics: false }), shown({}), shown({ talkFights: true, enableStoryCombat: true })], ['techniques', 'story', 'unset', 'unset']);
    const full = n({ talkFights: true, enableRpgMechanics: true, enableStoryCombat: true, playStyle: 'story' });
    assert.deepEqual(switches(C.rulesInPlay(full)), [false, false, false]);
    assert.deepEqual(switches(full), [true, true, true], 'the switches themselves stay');
    const promoted = buildParlorSafeGameRules({ playStyle: 'story' });
    assert.deepEqual([promoted.playStyle, promoted.talkFights, buildParlorSafeGameRules({}).playStyle], ['story', true, 'techniques']);
}

// ── Through the save, the prompt and the fight ──
const gm = (id, content) => ({ id, role: 'gm', sender: 'GM', content });
const user = (id, content) => ({ id, role: 'user', sender: 'P', content });
const TECHNIQUE = { id: 'tq_' + 'a'.repeat(32), name: '霧払い', look: '霧ごと斬る', acts: ['harm'], reach: 'one', size: 'small', kind: 'body', by: [{ id: 'player', name: '' }] };
const ask = text => prompt.buildGmPromptContext(text);
{
    const log = [user('u1', 'x'), gm('t-1', '用心棒が斬りかかる。')];
    story(log, { narrativeTechniques: { version: 1, items: [TECHNIQUE], offers: [] } });
    rules({ talkFights: true, enableRpgMechanics: true, enableStoryCombat: true, defaultMaxHp: 77 });
    G.saveGameRules({ playStyle: 'story' });
    const told = ask('剣を抜く');
    assert.match(told, /STORY ONLY/);
    assert.match(told, /DISABLED/);
    assert.match(told, /霧払い/, 'techniques may still be told of');
    assert.doesNotMatch(told, /\[Fights\]|RPG mechanics ENABLED/);
    assert.equal(fightContext().on, false);
    assert.equal(techniques.techniquesView(ws).off, 'storyOnly');
    assert.equal(techniques.techniquesView(ws).items.length, 1);
    G.saveGameRules({ playStyle: 'techniques' });
    assert.deepEqual([...switches(G.loadGameRules()), G.loadGameRules().defaultMaxHp], [true, true, true, 77], 'going back finds everything as it was');
    assert.equal(techniques.techniquesView(ws).off, 'battleScreen');
    G.saveGameRules({ enableStoryCombat: false });
    const back = ask('剣を抜く');
    assert.match(back, /\[Fights\]/);
    assert.match(back, /RPG mechanics ENABLED/);
    assert.doesNotMatch(back, /STORY ONLY/);
}

// ── Not during a fight ──
{
    const log = [user('u1', 'x'), gm('f', '用心棒が斬りかかる。')];
    const fight = { version: 1, fights: [{ id: 'f', turnId: 'f', foes: [{ name: '用心棒', size: 'strong' }], turns: [] }] };
    story(log, { narrativeFight: fight });
    rules({ playStyle: 'techniques', talkFights: true });
    assert.equal(techniques.fightAtHandNow(), true);
    assert.equal(host.playStyleHeld('story', false), true);
    assert.equal(host.playStyleHeld('techniques', false), false, 'the same way again changes nothing');
    assert.equal(host.beginWithPlayStyle('story', { shown: true, touched: true }, false), false);
    assert.equal(G.loadGameRules().playStyle, 'techniques');
    // Gone back to a fight while the story alone is told: it sleeps, and must not lock the way out.
    rules({ playStyle: 'story', talkFights: true });
    assert.equal(host.playStyleHeld('techniques', false), false);
    assert.equal(host.playStyleHeld('techniques', true), true, 'a battle on its own screen holds it as well');
}

// ── Where an adventure begins ──
{
    const unseen = { shown: false, touched: false }, seen = { shown: true, touched: false };
    story([]);
    rules({ enableRpgMechanics: true });
    host.beginWithPlayStyle('techniques', unseen, false);
    assert.equal(G.loadGameRules().playStyle, 'unset', 'an adventure from before, without a line yet, stays as it was');
    fs.rmSync(G.getGameRulesPath()); G.clearGameRulesCache();
    host.beginWithPlayStyle('techniques', unseen, false);
    assert.deepEqual([G.loadGameRules().playStyle, G.loadGameRules().talkFights], ['techniques', true], 'the first choice of a new adventure');
    rules({ playStyle: 'story' });
    host.beginWithPlayStyle('techniques', unseen, false);
    assert.equal(G.loadGameRules().playStyle, 'story', 'a choice nobody touched changes none that was made');
    host.beginWithPlayStyle('techniques', seen, false);
    assert.equal(G.loadGameRules().playStyle, 'techniques');
    story([user('u1', 'x'), gm('t-1', 'y')]);
    rules({ enableRpgMechanics: true });
    host.beginWithPlayStyle('techniques', unseen, false);
    host.beginWithPlayStyle('techniques', seen, false);
    host.beginWithPlayStyle('techniques', { shown: false, touched: true }, false);
    assert.equal(G.loadGameRules().playStyle, 'unset', 'an adventure under way stays as it was');
    host.beginWithPlayStyle('story', { shown: true, touched: true }, false);
    assert.equal(G.loadGameRules().playStyle, 'story', 'unless its player picks a way');
    const end = beginReplyWait();
    assert.equal(losesTheReply('newAdventurePlayStyle') && losesTheReply('updateGameRules'), true);
    end();
}

{
    const promote = fs.readFileSync(path.join(root, 'src/parlorPromote.ts'), 'utf8');
    assert.ok(promote.indexOf('if (!saveGameRules(') > 0 && promote.indexOf('if (!saveGameRules(') < promote.indexOf('setGameEntryHistoryWithSeenIds(entries)'), 'a promotion whose rules cannot be saved replaces nothing');
}

{
    const parts = fs.readFileSync(path.join(root, 'src/extension.ts'), 'utf8').split(/promoteParlorToCampaign\(/).slice(1);
    assert.equal(parts.length, 3);
    for (const part of parts) assert.match(part.slice(0, 260), /if \(result\.ok\) \{\s*sendGameRules\(\);/, 'the page hears which way to play was chosen for a Parlor talk');
}

// ── The page ──
{
    class Node {
        constructor(tag = 'div') { Object.assign(this, { tag, dataset: {}, children: [], on: {}, textContent: '', value: '', hidden: false, disabled: false }); }
        append(...all) { this.children.push(...all); }
        addEventListener(type, run) { this.on[type] = run; }
        querySelectorAll(tag) { return this.children.flatMap(c => [...(c.tag === tag ? [c] : []), ...c.querySelectorAll(tag)]); }
        querySelector() { return this.old; }
    }
    const nodes = Object.fromEntries(['start-style', 'quickstart-style', 'gr-play-style', 'gr-play-style-now', 'gr-play-style-refused', 'settings-page'].map(id => [id, Object.assign(new Node(), { id })]));
    const old = nodes['gr-play-style'].old = new Node('option'), posts = [], hear = [];
    const page = { document: { body: new Node(), getElementById: id => nodes[id], createElement: tag => new Node(tag) }, T: key => key, setTimeout: run => run(),
        vscode: { postMessage: m => posts.push(JSON.parse(JSON.stringify(m))) }, addEventListener: (_t, run) => hear.push(run) };
    page.window = page;
    vm.runInNewContext(fs.readFileSync(path.join(root, 'webview/modules/84e-play-style.js'), 'utf8'), page);
    const radios = id => nodes[id].querySelectorAll('input'), picked = id => radios(id).find(i => i.checked).value;
    assert.deepEqual([picked('start-style'), picked('quickstart-style')], ['techniques', 'techniques']);
    radios('start-style')[1].on.change();
    assert.equal(picked('quickstart-style'), 'story', 'both places show one choice');
    page.LoreRelayPlayStyle.begin();
    assert.deepEqual(posts.pop(), { type: 'newAdventurePlayStyle', style: 'story', shown: false, touched: true });
    assert.equal(picked('start-style'), 'techniques', 'the next adventure starts from the usual choice');
    page.LoreRelayPlayStyle.begin();
    assert.equal(posts.pop().touched, false);

    const select = nodes['gr-play-style'], rulesCome = (r, shown, before) => hear.forEach(run => run({ data: { type: 'gameRules', rules: r, playStyle: { shown, before } } }));
    rulesCome({ playStyle: 'unset' }, 'unset', 'unset');
    assert.deepEqual([select.value, old.hidden, page.document.body.dataset.playStyle], ['unset', false, 'unset']);
    select.value = 'story'; select.on.change();
    assert.deepEqual(posts.pop(), { type: 'updateGameRules', rules: { playStyle: 'story' } }, 'nothing else goes along');
    rulesCome({ playStyle: 'story' }, 'story', 'unset');
    assert.deepEqual([select.value, old.hidden], ['story', false], 'the way back to the old settings stays open');
    rulesCome({ playStyle: 'story' }, 'story', 'techniques');
    assert.equal(old.hidden, true);
    page.replyWaitBlocks = () => true;
    select.value = 'techniques'; select.on.change();
    assert.deepEqual(posts.pop(), { type: 'getGameRules' }, 'while a GM writes the choice goes back');
    hear.forEach(run => run({ data: { type: 'playStyleRefused', reason: 'not now' } }));
    assert.equal(nodes['gr-play-style-refused'].textContent, 'not now');

    const keys = l => Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'locales', `${l}.json`), 'utf8'))).filter(k => k.startsWith('webview.playStyle.')).sort();
    assert.equal(keys('ja').length, 11);
    for (const l of ['en', 'zh-CN', 'zh-TW']) assert.deepEqual(keys(l), keys('ja'));
}
console.log('Play style: all passed');
