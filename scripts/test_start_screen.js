'use strict';
// The start screen, the line about the GM, the language, and a turn that did not come back.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Module = require('module');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const { gmFailureKind, gmStatus, countsAgainstConnection } = require('../out/gmStatusCore');
const { formatGmConnectionError } = require('../out/gmConnectionCore');

// ----- Why a turn failed: every code of the connections has a reason a player can act on -----
{
  const codes = [...read('src/gmConnectionCore.ts').matchAll(/^\s+'?((?:grok|codex|claude|antigravity|deepseek)_[a-z_]+)'?: '/gm)].map(m => m[1]);
  assert(codes.length > 25);
  const later = new Set(['codex_login_browser_failed']); // only while signing in, never during a turn
  for (const code of codes) if (!later.has(code)) assert.notEqual(gmFailureKind(new Error(code)), 'unknown', code);
  const kinds = { grok_login_required: 'login', deepseek_balance_required: 'limit', claude_usage_limit: 'limit', codex_thread_or_model_mismatch: 'model',
    grok_request_timeout: 'timeout', grok_start_failed: 'start', antigravity_invalid_candidate: 'reply', WORLD_MUTATION_IN_PROGRESS: 'busy',
    'Configure GM in AI connections first': 'unset', 'GM connection is busy or unavailable': 'busy' };
  for (const [code, kind] of Object.entries(kinds)) assert.equal(gmFailureKind(new Error(code)), kind, code);
  // Accepted turns must never offer another try.
  for (const tail of ['partial persistence requires inspection', 'profile persistence incomplete']) {
    const error = new Error(`GM turn accepted; ${tail}. Do not replay.`);
    assert.equal(gmFailureKind(error), 'saved');
    assert.match(formatGmConnectionError(error, key => require('../locales/ja.json')[key]), /再送せず/);
  }
  assert.equal(gmFailureKind('secret text'), 'unknown');
  for (const kind of ['saved', 'busy', 'folder', 'blocked', 'changed', 'cannot', undefined]) assert(!countsAgainstConnection(kind));
  assert(countsAgainstConnection('login'));
}

// ----- Which GM, and whether it has answered -----
{
  const base = { provider: 'grok', chosen: false, saved: false, relay: false, folder: true };
  const state = extra => gmStatus({ ...base, ...extra }).state;
  assert.equal(state({}), 'unset', 'a default nobody chose is not a GM');
  assert.equal(state({ last: { provider: 'grok', ok: true } }), 'ready', 'unless it has answered');
  assert.equal(state({ provider: 'grok-acp', chosen: true }), 'unset', 'chosen, but never signed in for this folder');
  assert.equal(state({ provider: 'grok-acp', saved: true, model: 'm' }), 'set', 'not called connected before the first reply');
  assert.equal(state({ provider: 'grok-acp', saved: true, last: { provider: 'grok-acp', ok: false } }), 'failed');
  assert.equal(state({ provider: 'grok-acp', saved: true, last: { provider: 'ollama', ok: false } }), 'set', 'the result of another GM does not count');
  assert.deepEqual(gmStatus({ ...base, relay: true }), { state: 'manual', provider: 'relay', model: '', folder: true });
  assert.equal(state({ provider: 'clipboard', chosen: true }), 'manual');
}

// ----- The language: the chosen one, else the one of VS Code -----
{
  let inspected, language = 'ja';
  const load = Module._load;
  Module._load = function (request, ...rest) {
    if (request !== 'vscode') return load.call(this, request, ...rest);
    return { env: { get language() { return language; } }, workspace: { getConfiguration: () => ({ inspect: () => inspected, get: () => 'en' }) } };
  };
  delete require.cache[require.resolve('../out/i18n')];
  const { getConfiguredLocale } = require('../out/i18n');
  Module._load = load;
  delete require.cache[require.resolve('../out/i18n')];
  inspected = { defaultValue: 'en' };
  assert.equal(getConfiguredLocale(), 'ja', 'the default "en" is nobody\'s choice');
  for (const [editor, want] of [['zh-cn', 'zh-CN'], ['zh-tw', 'zh-TW'], ['zh-hant', 'zh-TW'], ['en-GB', 'en'], ['fr', 'en'], ['ja-JP', 'ja']]) {
    language = editor;
    assert.equal(getConfiguredLocale(), want, editor);
  }
  language = 'ja';
  inspected = { defaultValue: 'en', globalValue: 'en' };
  assert.equal(getConfiguredLocale(), 'en', 'English chosen on a Japanese VS Code stays English');
  inspected = { globalValue: 'en', workspaceValue: 'zh-TW' };
  assert.equal(getConfiguredLocale(), 'zh-TW');
  inspected = undefined;
  assert.equal(getConfiguredLocale(), 'en');
}

// ----- Words: every sentence the page can ask for exists in four languages -----
{
  const html = read('webview/index.html');
  const providers = JSON.parse(read('package.json')).contributes.configuration;
  const all = Object.assign({}, ...[providers].flat().map(part => part.properties));
  const names = [...all['textAdventure.gmBridge.provider'].enum, 'relay'];
  const kinds = ['unset', 'login', 'limit', 'start', 'model', 'timeout', 'reply', 'saved', 'busy', 'folder', 'blocked', 'changed', 'cannot', 'unknown'];
  for (const code of ['ja', 'en', 'zh-CN', 'zh-TW']) {
    const words = JSON.parse(read(`locales/${code}.json`));
    for (const id of names) assert(words[`webview.start.gm.name.${id}`], `${code} ${id}`);
    for (const id of kinds) assert(words[`webview.start.fail.${id}`], `${code} ${id}`);
    for (const id of ['unset', 'set', 'manual', 'ready', 'failed', 'folder']) assert(words[`webview.start.gm.${id}`], `${code} ${id}`);
    const hub = html.slice(html.indexOf('id="start-hub"'), html.indexOf('id="world-genesis-setup"'));
    for (const [, key] of hub.matchAll(/data-i18n="([^"]+)"/g)) assert(words[key], `${code} ${key}`);
  }
}

// ----- The page: what is left after a failed turn -----
function page() {
  const nodes = {};
  class Node {
    constructor(id = '') { Object.assign(this, { id, children: [], dataset: {}, listeners: {}, hidden: false, textContent: '', value: '', className: '', attrs: {}, style: {} }); }
    get classList() { return { contains: () => false, toggle() {}, add() {}, remove() {} }; }
    addEventListener(type, run) { (this.listeners[type] ??= []).push(run); }
    click() { for (const run of this.listeners.click || []) run({ currentTarget: this, target: this }); }
    setAttribute(name, value) { this.attrs[name] = value; }
    appendChild(child) { child.parent = this; this.children.push(child); if (child.id) nodes[child.id] = child; return child; }
    remove() { this.parent.children = this.parent.children.filter(item => item !== this); delete nodes[this.id]; }
    querySelectorAll() { return []; }
    querySelector() { return null; }
    focus() {}
    set innerHTML(_) { for (const child of [...this.children]) child.remove(); }
    all() { return [this, ...this.children.flatMap(child => child.all())]; }
  }
  const get = id => (nodes[id] ??= ['turn-failed', 'gm-loading'].includes(id) ? undefined : new Node(id));
  const posted = [], listeners = [];
  const context = {
    console, posted, nodes, T: (key, vars) => (vars?.name ? `${key}|${vars.name}` : key), setTimeout: run => run(), setInterval: () => 0, clearInterval() {},
    window: { addEventListener: (_, run) => listeners.push(run) }, vscode: { postMessage: message => posted.push(message) },
    document: { getElementById: get, createElement: () => new Node(), querySelectorAll: () => [] },
    messageHistory: [{ id: 'g1', role: 'gm', content: 'Fog.' }], chatLog: get('chat-log'), freeInput: get('free-input'), sendBtn: get('send-btn'), optionsBar: get('options-bar'),
    gameOverActive: false, relayUiState: 'idle', gmLoadingTimer: null, scrollToBottom() {}, saveState() {}, autoGrowFreeInput() {}, restoreUtteranceForm() {},
    getAuthorsNote: () => 'note', clearAuthorsNote() {}, pushOptimisticPlayerEntry: () => 'user-1', setRelayUiState() {}, addSystemMessage() {}, sent: 0,
  };
  // Objects made inside the page have other prototypes.
  context.last = () => JSON.parse(JSON.stringify(posted.at(-1)));
  context.sendFreeInput = () => { context.sent += 1; };
  context.hear = data => listeners.forEach(run => run({ data }));
  vm.createContext(context);
  const state = read('webview/modules/10-game-state.js').replace(/\r\n/g, '\n');
  const input = read('webview/modules/20-input-audio-prep.js').replace(/\r\n/g, '\n');
  const cut = (source, from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert(a >= 0 && b > a, from); return source.slice(a, b); };
  vm.runInContext([
    cut(state, 'function isInputLocked()', 'function setInputLocked('),
    cut(state, 'let lastOptions', '// ===== ギャラリー'),
    cut(input, 'function setTurnControlsLocked(', 'function setRelayUiState('),
    cut(input, 'function showGmLoading()', 'function showRelayWaitingState()'),
    cut(input, 'function hideGmLoading(', 'function showRelayWaitingError('),
    read('webview/modules/84d-start-screen.js'),
  ].join('\n').replace('window.speechSynthesis?.cancel();', ''), context);
  context.buttons = () => (nodes['turn-failed']?.all() || []).filter(node => node.listeners.click);
  context.texts = () => (nodes['turn-failed']?.all() || []).map(node => node.textContent).filter(Boolean);
  context.press = key => { const button = context.buttons().find(node => node.textContent === `webview.start.${key}`); assert(button, key); button.click(); };
  return context;
}
{
  // A choice: the same message goes out again, and the choices are back.
  const p = page();
  p.renderOptions(['Go in', 'Wait']);
  p.optionsBar.children[0].click();
  const first = p.last();
  assert.equal(first.type, 'selectOption');
  assert.equal(p.optionsBar.children.length, 0);
  p.hear({ type: 'gmStatus', status: { state: 'set', provider: 'grok-acp', model: 'm1', folder: true } });
  p.hideGmLoading(false, { kind: 'timeout' });
  assert.equal(p.optionsBar.children.length, 2, 'the choices come back');
  assert(p.texts().includes('webview.start.fail.timeout|webview.start.gm.name.grok-acp (m1)'));
  assert.deepEqual(p.buttons().map(b => b.textContent), ['webview.start.fail.again', 'webview.start.fail.fix']);
  p.press('fail.again');
  assert.deepEqual(p.last(), first, 'exactly the same request, with the same entry id');
  assert(!p.nodes['turn-failed'], 'the notice goes when the next try starts');
  assert(p.nodes['gm-loading']);
  p.hideGmLoading(true);
  assert.equal(p.window.gmLastSend, undefined, 'nothing to send again after a reply');
}
{
  // Typed words: they are back in the box, and what stands there now is sent.
  const p = page();
  p.window.gmPendingInput = { text: 'Hello' };
  p.window.gmLastSend = { type: 'freeInput', text: 'Hello' };
  p.hideGmLoading(false, { kind: 'unknown' });
  assert.equal(p.freeInput.value, 'Hello');
  p.freeInput.value = 'Hello there';
  p.press('fail.again');
  assert.equal(p.sent, 1);
  // Something newer was typed while waiting: it is kept, and the failed words are sent.
  const q = page();
  q.window.gmPendingInput = { text: 'First' };
  q.window.gmLastSend = { type: 'freeInput', text: 'First' };
  q.freeInput.value = 'A later thought';
  q.hideGmLoading(false);
  q.press('fail.again');
  assert.equal(q.sent, 0);
  assert.deepEqual(q.last(), { type: 'freeInput', text: 'First' });
  assert.equal(q.freeInput.value, 'A later thought');
}
{
  // Accepted but not fully saved: no second try, and the words are not offered again.
  const p = page();
  p.window.gmPendingInput = { text: 'Open the door' };
  p.window.gmLastSend = { type: 'freeInput', text: 'Open the door' };
  p.hideGmLoading(false, { kind: 'saved' });
  assert.equal(p.freeInput.value, '');
  assert.deepEqual(p.buttons(), []);
  // No GM yet: choosing one comes first, and it opens the list of GMs.
  const q = page();
  q.window.gmLastSend = { type: 'freeInput', text: 'Hi' };
  q.hideGmLoading(false, { kind: 'unset' });
  assert.deepEqual(q.buttons().map(b => b.textContent), ['webview.start.gm.choose', 'webview.start.fail.again']);
  q.press('gm.choose');
  assert.deepEqual(q.last(), { type: 'openSettingsTarget', target: 'gm' });
  // The notice survives a redrawn log, and goes when a newer reply arrives.
  q.chatLog.innerHTML = '';
  q.hear({ type: 'gameStateUpdate' });
  assert(q.nodes['turn-failed']);
  q.messageHistory.push({ id: 'g2', role: 'gm', content: 'Later.' });
  q.hear({ type: 'gameStateUpdate' });
  assert(!q.nodes['turn-failed']);
}
{
  // Another story, or this one at an earlier point: the failed words are not offered there.
  const fail = (entries, kind = 'unknown') => {
    const p = page();
    p.messageHistory.push(...entries);
    p.window.gmLastSend = { type: 'freeInput', text: 'Hi' };
    p.hideGmLoading(false, { kind });
    assert(p.nodes['turn-failed']);
    return p;
  };
  const mine = { id: 'u1', role: 'user', content: 'Hi' };
  const gone = (p, why) => { assert(!p.nodes['turn-failed'], why); assert.equal(p.window.gmLastSend, undefined, why); };
  let p = fail([mine]);
  p.chatLog.innerHTML = '';
  p.hear({ type: 'gameStateUpdate', fullHistory: true });
  assert(p.nodes['turn-failed'] && p.window.gmLastSend, 'the same story drawn again keeps it');
  p.messageHistory.pop();
  p.hear({ type: 'gameStateUpdate', fullHistory: true });
  gone(p, 'taken back');
  p = fail([mine]);
  p.messageHistory.splice(0, 2, { id: 'g1', role: 'gm', content: 'Another opening with the same id.' });
  p.hear({ type: 'gameStateUpdate', fullHistory: true });
  gone(p, 'another adventure');
  p = fail([mine], 'saved');
  p.messageHistory.push({ id: 'g2', role: 'gm', content: 'Done.' });
  p.hear({ type: 'gameStateUpdate' });
  assert(p.nodes['turn-failed'], 'the warning stays beside the reply that came');
  p.hear({ type: 'gameStateUpdate', fullHistory: true });
  gone(p, 'saved');
  p = fail([mine]);
  p.messageHistory.splice(0, 2);
  p.hear({ type: 'parlorSessionUpdate' });
  gone(p, 'a conversation');
}
{
  // A hero without a story: the way to begin comes before the sample, and goes when there is a story.
  const p = page();
  p.messageHistory.length = 0;
  const start = p.window.LoreRelayStart;
  start.sync(true, false);
  assert(p.nodes['start-hub-ready'].hidden && !p.nodes['start-hub-first'].hidden);
  start.show('new', false);
  start.hero([{ id: 'npc', name: 'Mina' }, { id: 'me', name: 'Nagi', controlledBy: 'player' }], '');
  assert(!p.nodes['start-hub-ready'].hidden && p.nodes['start-hub-first'].hidden);
  assert.equal(p.nodes['start-hub-ready-name'].textContent, 'Nagi');
  assert.equal(p.nodes['start-hub'].dataset.view, 'home');
  start.sync(true, true);
  assert(p.nodes['start-hub-ready'].hidden && p.nodes['start-hub-first'].hidden);
}
{
  // An empty conversation with a chosen character is open; without one, the start screen is.
  const source = read('webview/modules/90-bootstrap.js').replace(/\r\n/g, '\n');
  const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
  const hub = { open: undefined, classList: { toggle: (_, off) => { hub.open = !off; } } };
  const context = { window: {}, saveState() {}, renderMessage() {}, chatLog: { classList: { toggle() {} }, appendChild() {} }, messageHistory: [],
    document: { body: { classList: { toggle() {} } }, getElementById: id => (id === 'start-hub' ? hub : null) } };
  vm.createContext(context);
  vm.runInContext(`let startHubForcedVisible = false, startHubLeft = false;\n${cut('function updateStartHubVisibility()', '\n}\n')}\n}\n${cut('function applyParlorSession(msg)', '\n}\n')}\n}`, context);
  context.applyParlorSession({ entries: [], activeCharacterId: 'mina' });
  assert.equal(hub.open, false, 'a card without a greeting can be talked to');
  context.applyParlorSession({ entries: [] });
  assert.equal(hub.open, true);
}
// ----- The end of a turn reaches the page, once, with its reason -----
{
  const status = require('../out/gmStatus');
  const before = status.turnsEnded();
  status.noteGmFailure('start', 'why');
  assert.deepEqual(status.turnEnd(false), { success: false, failure: { kind: 'start', detail: 'why' } });
  assert.deepEqual(status.turnEnd(false), { success: false }, 'a reason is told once');
  assert.equal(status.turnsEnded(), before + 2);
  status.noteGmFailure('busy');
  assert.deepEqual(status.takeGmFailure(), { kind: 'busy' });
  assert.equal(status.takeGmFailure(), undefined);
  assert.equal(status.turnsEnded(), before + 2, 'a one-line adventure does not end a turn');
  const failed = read('src/agenticGmRunner.ts').split('\n').filter(line => line.includes('turnEnd(false)'));
  assert.equal(failed.length, 3);
  for (const line of failed) assert.match(line, /if \(!agenticCfg\.fallbackToSingleStage\)/, 'the turn goes on: no end yet');
  for (const file of ['gmBridgeRunner', 'agenticGmRunner', 'parlorBridge']) {
    const ends = read(`src/${file}.ts`).match(/type: 'gmEnd'[^)]*\)?/g);
    for (const end of ends) assert.match(end, /\.\.\.turnEnd\(/, `${file}: every end is counted`);
  }
}

// ----- "Say it in one line" touches nothing before there is a whole answer -----
const { readQuickstartReply } = require('../out/quickstartCore');
const idea = { theme: 'harbour', seed: 'rain', characterName: 'Nagi', characterDescription: 'postman', scenarioTitle: 'Rain', scenarioObjective: 'Deliver it' };
{
  assert.deepEqual(readQuickstartReply('Here:\n```json\n' + JSON.stringify(idea) + '\n```'), idea);
  assert.equal(readQuickstartReply(JSON.stringify({ ...idea, theme: undefined })).theme, 'custom');
  for (const bad of ['', 'no', 'null', '[]', '{"theme":"cyberpunk"}', JSON.stringify({ ...idea, seed: 7 }), JSON.stringify({ ...idea, characterName: ' ' }), JSON.stringify(idea).slice(0, -5)])
    assert.equal(readQuickstartReply(bad), undefined, bad);
}
async function quickstart() {
  const os = require('os');
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'lorerelay-quickstart-'));
  const world = { provider: 'grok-acp', state: 'set', reply: async () => ({ ok: true, text: JSON.stringify(idea) }), generated: null, folder: own };
  const done = [];
  let noted;
  const stubs = {
    vscode: {}, './workspacePaths': { getGmProvider: () => world.provider, getWorkspacePath: () => world.folder }, './llmClient': { generateText: async () => world.generated },
    './gmConnectionHost': { runConnectedGmChat: () => world.reply() }, './gmStatus': { noteGmFailure: kind => { noted = kind; } }, './gmChooser': { currentGmStatus: () => ({ state: world.state }) },
    './i18n': { t: key => key, getConfiguredLocale: () => 'ja' }, './worldForgeGenerator': { getDefaultGeneratorInput: () => ({}), generateAndSaveWorldForge: async () => { done.push('world'); world.onWorld?.(); return { success: true }; } },
    './worldForge': { loadWorldForge: () => null, clearWorldForgeCache() {} }, './worldState': { clearWorldStateCache() {} }, './protagonistBootstrap': { quickstartFieldsToDraft: () => null }, './gmBridgeRunner': { resetGmBridgeSessions: () => done.push('reset') },
    './gameRules': { saveGameRules: rules => { done.push(rules.playStyle); world.onRules?.(); return true; }, clearGameRulesCache() {} },
    './gameStateSync': {}, './campaignStatePublication': { publishNewCampaignState: async () => { world.onPublish?.(); done.push('published'); } }, './waterNavigationStore': { recoverWaterNavigation() {} },
  };
  const load = Module._load;
  Module._load = function (request, ...rest) { return stubs[request] ?? load.call(this, request, ...rest); };
  let runQuickstart;
  try { ({ runQuickstart } = require('../out/quickstartRunner')); } finally { Module._load = load; }
  const saved = path.join(own, 'game_state.json');
  const story = JSON.stringify({ entries: [{ id: 'a', role: 'gm', content: 'Fog.' }] });
  const run = async (overwrite, hooks) => { done.length = 0; noted = undefined; const result = await runQuickstart('idea', overwrite, hooks); return [result.success, result.error, noted, [...done]]; };
  try {
    fs.writeFileSync(saved, story);
    assert.deepEqual(await run(false), [false, 'ALREADY_EXISTS', undefined, []], 'a story without a world file is an adventure too');
    fs.writeFileSync(saved, '{broken');
    assert.equal((await run(false))[1], 'ALREADY_EXISTS', 'so is one that cannot be read');
    fs.writeFileSync(saved, story);
    const nothing = async (kind, why) => { const [ok, , said, did] = await run(true, { beforeReplace: () => done.push('relay') }); assert.deepEqual([ok, said, did], [false, kind, []], why); assert.equal(fs.readFileSync(saved, 'utf8'), story); };
    world.reply = async () => ({ ok: false, text: '' });
    await nothing(undefined, 'no answer; the connection has noted why');
    world.reply = async () => ({ ok: true, text: '{"theme":"cyberpunk"}' });
    await nothing('reply', 'half an answer');
    Object.assign(world, { provider: 'grok', state: 'unset' });
    await nothing('unset', 'no GM');
    Object.assign(world, { provider: 'clipboard', state: 'manual' });
    await nothing('cannot', 'a GM that cannot be asked');
    world.provider = 'ollama';
    await nothing('unknown', 'a local model that is not running');
    world.provider = 'grok-acp';
    world.reply = async () => { fs.writeFileSync(saved, JSON.stringify({ entries: [{ id: 'b', content: 'Another story' }] })); return { ok: true, text: JSON.stringify(idea) }; };
    assert.deepEqual(await run(true), [false, 'GM', 'changed', []], 'the adventure changed meanwhile');
    world.reply = async () => ({ ok: true, text: JSON.stringify(idea) });
    assert.deepEqual(await run(true, { hold: () => undefined }), [false, 'GM', 'busy', []]);
    let held = 0;
    assert.deepEqual(await run(true, { hold: () => { held += 1; return () => { held -= 1; }; }, beforeReplace: () => done.push('relay') }), [true, undefined, undefined, ['relay', 'reset', 'world', 'techniques', 'published']]);
    assert.deepEqual((await run(true, { playStyle: 'story' }))[3], ['reset', 'world', 'story', 'published'], 'the chosen way to play is saved before the story');
    assert.equal(held, 0, 'let go again');
    // It fails halfway: the files around the story go back as well.
    const files = ['world_forge.json', 'character.json', 'scenario.json', 'world_state.json', 'game_rules.json'];
    const put = names => { for (const name of files) fs.rmSync(path.join(own, name), { force: true }); for (const name of names) fs.writeFileSync(path.join(own, name), 'old ' + name); fs.writeFileSync(saved, story); };
    const now = () => files.map(name => (fs.existsSync(path.join(own, name)) ? fs.readFileSync(path.join(own, name), 'utf8') : ''));
    world.onWorld = () => { for (const name of ['world_forge.json', 'world_state.json']) fs.writeFileSync(path.join(own, name), 'new'); };
    world.onRules = () => fs.writeFileSync(path.join(own, 'game_rules.json'), 'new');
    world.onPublish = () => { throw new Error('open in another window'); };
    put(files);
    const old = now();
    assert.deepEqual((await run(true)).slice(0, 2), [false, 'Error: open in another window']);
    assert.deepEqual(now(), old);
    put(['character.json']);
    await run(true);
    assert.deepEqual(now(), ['', 'old character.json', '', '', ''], 'what was not there is gone again');
    put(files);
    world.onPublish = () => { fs.writeFileSync(saved, '{"entries":[]}'); throw new Error('history'); };
    await run(true);
    assert.notDeepEqual(now(), old, 'the new story keeps its own world');
  } finally { fs.rmSync(own, { recursive: true, force: true }); }
}

// ----- A message that MOD protection stops: the page hears about it -----
async function blocked() {
  const load = Module._load;
  Module._load = function (request, ...rest) { return request === 'vscode' ? { workspace: {}, window: {} } : load.call(this, request, ...rest); };
  try {
    const { handleWebviewMessage } = require('../out/webviewHandlers');
    const told = [];
    for (const type of ['freeInput', 'runQuickstart']) await handleWebviewMessage({ type, text: 'x', prompt: 'x' }, { authorizeCanonicalMutation: async () => false, handleBlockedMessage: kind => told.push(kind) });
    assert.deepEqual(told, ['freeInput', 'runQuickstart']);
  } finally { Module._load = load; }
}
quickstart().then(blocked).then(() => console.log('Start screen: failure reasons, retry, GM status, language and words passed.')).catch(error => { console.error(error); process.exitCode = 1; });
