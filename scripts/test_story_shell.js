'use strict';
// The screen around the story: four places in the rail, two looks, and what is remembered.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { normalizeUiShell } = require('../out/uiPresentationCore');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('webview/index.html');
const source = read('webview/modules/84c-story-shell.js');
const css = read('webview/styles/9e-story-shell.css');

// ----- What is saved -----
assert.deepEqual(normalizeUiShell(undefined), { look: 'night', side: '', guided: false });
assert.deepEqual(normalizeUiShell({ look: 'book', side: 'map', guided: true, extra: 1 }), { look: 'book', side: 'map', guided: true });
assert.deepEqual(normalizeUiShell({ look: '"><script>', side: '"><script>', guided: '"><script>' }), { look: 'night', side: '', guided: false }, 'all values go into the page');
assert(html.includes('data-side="{{shellSide}}"') && html.includes('data-look="{{shellLook}}"'));

// ----- Nothing became unreachable -----
const targets = [...html.matchAll(/class="tab-btn[^"]*"[^>]*data-target="([^"]+)"/g)].map(m => m[1]);
const placed = [...source.match(/const GROUPS = \{([\s\S]*?)\n {2}\};/)[1].matchAll(/'(pane-[a-z]+)'/g)].map(m => m[1]);
assert(targets.length >= 9);
assert.deepEqual([...targets].sort(), [...placed].sort(), 'every pane belongs to exactly one place');
assert.deepEqual([...html.matchAll(/class="rail-btn"[^>]*data-group="([a-z]+)"/g)].map(m => m[1]), ['now', 'people', 'map', 'memory'], 'the makers\u2019 panes have no rail button');
for (const id of ['qr-undo', 'qr-retry', 'turn-fork', 'turn-keep', 'qr-genimage', 'note-open-btn', 'dice-open-btn', 'qr-forcespeak', 'qr-checkpoint',
  'qr-summary', 'qr-archive', 'qr-questflow', 'qr-relations', 'qr-export', 'qr-loadpack', 'shell-look-btn', 'shell-look-select', 'presentation-select', 'game-rules-settings-btn']) {
  assert.equal(html.split(`id="${id}"`).length, 2, `${id} is on the page once`);
}

// ----- While a reply is awaited, a page update must not free the buttons -----
{
  const gameState = read('webview/modules/10-game-state.js'), input = read('webview/modules/20-input-audio-prep.js');
  const fn = (text, name) => text.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0];
  const nodes = {}, node = id => (nodes[id] ??= { disabled: false, classList: { add() {}, remove() {} }, querySelector: () => null });
  let waiting = true;
  const context = vm.createContext({
    window: {}, T: key => key, micBtn: node('mic-btn'), imgBtn: null, undoBtn: null, freeInput: node('free-input'), sendBtn: node('send-btn'), gameOverActive: false, relayUiState: 'idle',
    document: { getElementById: id => (id === 'gm-loading' ? (waiting ? {} : null) : node(id)), querySelectorAll: () => ['qr-undo', 'qr-retry', 'turn-fork'].map(node) }
  });
  vm.runInContext(['isInputLocked', 'setInputLocked', 'setGameOverOverlay'].map(name => fn(gameState, name)).join('\n') + '\n' + fn(input, 'setTurnControlsLocked'), context);
  const locked = () => ['send-btn', 'qr-undo', 'qr-retry', 'turn-fork'].map(id => nodes[id].disabled);
  context.setTurnControlsLocked(true);
  context.setGameOverOverlay({ active: false });
  assert.deepEqual(locked(), [true, true, true, true], 'still locked after an update');
  assert.equal(nodes['free-input'].disabled, false, 'the next line can be written meanwhile');
  waiting = false;
  context.setGameOverOverlay({ active: false });
  assert.deepEqual(locked(), [false, false, false, false]);
  context.setGameOverOverlay({ active: true });
  context.setTurnControlsLocked(context.isInputLocked());
  assert.deepEqual([...locked(), nodes['free-input'].disabled], [true, true, true, true, true], 'the end of a game stays locked');
}

// ----- Both looks can be read -----
const lum = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4));
  return .2126 * r + .7152 * g + .0722 * b;
};
const contrast = (a, b) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05);
for (const [name, block] of [['night', css.slice(css.indexOf('--lk-bg: #'))], ['book', css.slice(css.lastIndexOf('--lk-bg: #'))]]) {
  const color = key => block.match(new RegExp(`--lk-${key}: (#[0-9a-f]{6})`))[1];
  for (const ground of ['bg', 'page', 'panel', 'me']) {
    assert(contrast(color('ink'), color(ground)) >= 7, `${name}: text on ${ground}`);
    for (const key of ['soft', 'say', 'green', 'red', 'yellow', 'blue', 'purple']) {
      assert(contrast(color(key), color(ground)) >= 4, `${name}: ${key} on ${ground} is ${contrast(color(key), color(ground)).toFixed(2)}`);
    }
  }
}

// ----- Opening, closing, switching -----
function page({ mode = 'wide', side = '', look = 'night', parlor = false, note = '', guided = '1' } = {}) {
  const posts = [], ready = [], listeners = {};
  const classes = (...initial) => { const set = new Set(initial); return { contains: c => set.has(c), toggle: (c, on) => { if (on) set.add(c); else set.delete(c); return on; } }; };
  const nodes = {};
  const node = id => (nodes[id] ??= { id, dataset: {}, classList: classes(), hidden: false, value: '', textContent: '', attributes: {},
    addEventListener(type, run) { (listeners[id] ??= {})[type] = run; }, setAttribute(k, v) { this.attributes[k] = v; }, getAttribute(k) { return this.attributes[k]; },
    contains: () => false, focus() { this.focused = true; }, closest: () => null });
  const parlorOpen = ['pane-people', 'pane-character', 'pane-lorebook', 'pane-memory', 'pane-ooc'];
  const tabs = targets.map(target => ({ focus() { this.focused = true; }, dataset: { target }, classList: parlor && !parlorOpen.includes(target) ? classes('profile-parlor-hidden') : classes() }));
  const rail = ['now', 'people', 'map', 'memory'].map(group => Object.assign(Object.create(Element.prototype), { ...node(`rail-${group}`), dataset: { group } }));
  rail.forEach(b => { b.closest = () => b; });
  node('status-area').dataset.activePane = 'pane-status';
  const guide = ['now', 'people', 'map', 'memory'].map(group => ({ dataset: { guide: group }, hidden: false }));
  node('authors-note-input').value = note; node('status-location').textContent = '灯台の麓'; node('status-time').textContent = '夕方';
  let drawer = false;
  const context = {
    Element, posts, T: key => key, experienceProfile: parlor ? 'parlor' : 'campaign', messageHistory: parlor ? [{ id: 'a', role: 'gm', sender: 'ミナ' }] : [], MutationObserver: class { observe() {} }, ResizeObserver: class { observe() {} },
    vscode: { postMessage: message => posts.push(JSON.parse(JSON.stringify(message))) },
    activateStatusPane: pane => { node('status-area').dataset.activePane = pane; context.window.LoreRelayShell.sync(); },
    document: { documentElement: { dataset: { side, guided } }, body: { dataset: { look } }, addEventListener() {},
      getElementById: node, querySelector: q => rail.find(b => q.includes(`"${b.dataset.group}"`)) || (q.includes(':not([hidden])') ? rail.find(b => !b.hidden) : null),
      querySelectorAll: q => (q.includes('.tab-btn') ? tabs : q.includes('data-guide') ? guide : rail) },
    window: { addEventListener: (type, run) => ready.push(run),
      LoreRelayResponsive: { getMode: () => mode, isDrawerOpen: () => drawer, openDrawer: () => { drawer = true; }, closeDrawer: () => { drawer = false; } } },
  };
  context.isInputLocked = () => context.locked === true;
  vm.runInNewContext(source, context);
  context.window.LoreRelayShell.sync(); // the responsive shell does this before the page is ready
  ready.forEach(run => run());
  return { posts, node, rail, tabs, guide, context, root: context.document.documentElement, body: context.document.body,
    click: group => listeners['shell-rail'].click({ target: rail.find(b => b.dataset.group === group) }),
    fire: (id, type, event = {}) => listeners[id][type](event), pane: () => node('status-area').dataset.activePane, resize: next => { mode = next; drawer = false; context.window.LoreRelayShell.sync(); }, drawer: () => drawer };
}
class Element {}

let p = page();
assert.equal(p.root.dataset.side, '', 'the story starts alone');
assert.equal(p.posts.length, 0, 'opening the page saves nothing');
p.click('map');
assert.equal(p.root.dataset.side, 'map'); assert.equal(p.pane(), 'pane-world');
assert.deepEqual(p.posts.at(-1), { type: 'setUiShell', look: 'night', side: 'map', guided: true });
assert.equal(p.rail[2].attributes['aria-expanded'], 'true');
p.context.activateStatusPane('pane-vehicles');
p.click('people'); p.click('map');
assert.equal(p.pane(), 'pane-vehicles', 'a place remembers the pane used last');
p.click('map');
assert.equal(p.root.dataset.side, '', 'the same button closes it'); assert.equal(p.posts.at(-1).side, '');
p.fire('shell-look-btn', 'click');
assert.equal(p.body.dataset.look, 'book'); assert.deepEqual(p.posts.at(-1), { type: 'setUiShell', look: 'book', side: '', guided: true });
p.fire('shell-look-select', 'change', { target: { value: 'night' } });
assert.equal(p.body.dataset.look, 'night');

// ----- The four buttons are explained once -----
p = page();
assert.equal(p.node('shell-guide').hidden, true, 'not again after it was answered');
p = page({ guided: '' });
assert.equal(p.node('shell-guide').hidden, false); assert.equal(p.posts.length, 0);
p.fire('shell-look-btn', 'click');
assert.equal(p.node('shell-guide').hidden, false, 'another button does not answer it'); assert.equal(p.posts.at(-1).guided, false);
p.fire('shell-guide-close', 'click');
assert.equal(p.node('shell-guide').hidden, true); assert.equal(p.posts.at(-1).guided, true);
p = page({ guided: '', mode: 'drawer-narrow' });
p.click('map');
assert.equal(p.node('shell-guide').hidden, true, 'using a button answers it'); assert.equal(p.posts.at(-1).guided, true); assert.equal(p.drawer(), true);
p = page({ guided: '' });
{ let stopped = 0; p.fire('shell-guide', 'keydown', { key: 'Escape', preventDefault() {}, stopPropagation() { stopped++; } }); assert.equal(stopped, 1); assert.equal(p.posts.at(-1).guided, true); }
p = page({ guided: '', parlor: true });
assert.deepEqual(p.guide.filter(row => !row.hidden).map(row => row.dataset.guide), ['people', 'memory'], 'only buttons that are there');
assert(html.includes('data-guided="{{shellGuided}}"'));

p = page({ side: 'memory', look: 'book' });
assert.equal(p.root.dataset.side, 'memory', 'the saved panel is open again'); assert.equal(p.pane(), 'pane-memory'); assert.equal(p.body.dataset.look, 'book');
p.context.window.LoreRelayShell.followPresentation('cinematic');
assert.equal(p.root.dataset.side, '');
p.context.window.LoreRelayShell.followPresentation('management');
assert.equal(p.root.dataset.side, 'memory');

p = page({ mode: 'drawer-compact', side: 'map' });
assert.equal(p.root.dataset.side, '', 'a drawer over the story starts closed');
p.click('now'); assert.equal(p.drawer(), true); assert.equal(p.root.dataset.side, 'now');
p.click('now'); assert.equal(p.drawer(), false);
assert.equal(p.posts.length, 0, 'the drawer does not change what the wide layout remembers');
p.fire('shell-look-btn', 'click');
assert.equal(p.posts.at(-1).side, 'map', 'changing the look in a narrow window keeps it too');
p.resize('wide');
assert.equal(p.root.dataset.side, 'map', 'and a wide window shows it again'); assert.equal(p.pane(), 'pane-world');
p.context.activateStatusPane('pane-vehicles');
p.resize('drawer-compact'); p.click('people'); p.fire('shell-look-btn', 'click');
assert.equal(p.posts.at(-1).side, 'map');
p.resize('wide'); assert.equal(p.pane(), 'pane-vehicles');

p = page({ side: 'memory' });
const forks = []; p.context.window.startWorldLine = id => forks.push(id); p.context.messageHistory.push({ id: 'g1', role: 'gm' });
p.context.locked = true; p.fire('turn-fork', 'click'); assert.deepEqual(forks, [], 'no other story while a reply is awaited');
p.context.locked = false; p.fire('turn-fork', 'click'); assert.deepEqual(forks, ['g1']);

p = page({ parlor: true });
assert.deepEqual(p.rail.map(b => b.hidden), [true, false, true, false], 'places with nothing to show are not offered');
assert.equal(p.node('shell-where').textContent, 'ミナ', 'a character chat does not show where the adventure is'); assert.equal(p.node('shell-when').textContent, '');
assert.equal(page().node('shell-where').textContent, '灯台の麓');

// The makers' panes are reached from the settings page and left with their own close button.
p = page();
p.context.activateStatusPane('pane-inspector'); p.context.window.LoreRelayShell.reveal();
assert.equal(p.root.dataset.side, 'maker'); assert.equal(p.node('shell-side-close').hidden, false);
assert(p.rail.every(b => b.attributes['aria-expanded'] === 'false'));
p.fire('shell-side-close', 'click');
assert.equal(p.root.dataset.side, ''); assert.equal(p.node('header-secondary-toggle').focused, true);

p = page({ note: '' });
assert.equal(p.node('authors-note-row').hidden, true);
p.fire('note-open-btn', 'click');
assert.equal(p.node('authors-note-row').hidden, false); assert.equal(p.node('authors-note-input').focused, true);
p.fire('authors-note-input', 'blur');
assert.equal(p.node('authors-note-row').hidden, true);
assert.equal(page({ note: '雨を降らせて' }).node('authors-note-row').hidden, false, 'a note that will be sent is always in sight');

// ----- Each moved piece lives in one place -----
function paneHtml(id) {
  const start = html.indexOf(`id="${id}"`);
  const end = html.indexOf(`<!-- /${id} -->`, start);
  assert(end > start, `${id} has a closing comment`);
  return html.slice(start, end);
}
function once(id) {
  assert.equal(html.split(`id="${id}"`).length, 2, `${id} exists once`);
}
assert.deepEqual([...html.matchAll(/\bid="(pane-[a-z]+)"/g)].map(m => m[1]), placed, 'pane order follows the four places');
const home = {
  'pane-status': ['now-objective', 'world-quests-details', 'checkpoint-save-btn'],
  'pane-people': ['people-status', 'people-panel', 'world-npc-whereabouts-details', 'world-npc-bonds-details'],
  'pane-powers': ['world-domain-details', 'world-guild-details', 'world-campaign-kit-details', 'world-factions-details'],
  'pane-world': ['world-empty', 'world-gen-details', 'world-gen-mount', 'world-commerce-details', 'world-markets-details', 'world-logistics-details'],
  'pane-memory': ['keepsake-status', 'adventure-recap', 'keepsake-shelf', 'narrative-memory-slot', 'gallery', 'archive-suggest-banner', 'summary-container', 'story-summary', 'world-lines-panel', 'checkpoint-header', 'rewind-select', 'checkpoint-list', 'inspector-replay-section', 'inspector-chronicle-section'],
};
for (const [pane, ids] of Object.entries(home)) {
  const slice = paneHtml(pane);
  for (const id of ids) {
    once(id);
    assert(slice.includes(`id="${id}"`), `${id} is inside ${pane}`);
  }
}
assert(!html.includes('id="inspector-lane-timeline"') && !html.includes('data-lane="timeline"'), 'the timeline lane left the inspector');
assert(!paneHtml('pane-status').includes('id="summary-container"') && !paneHtml('pane-memory').includes('id="people-panel"'));
assert(!paneHtml('pane-world').includes('id="world-quests-details"') && !paneHtml('pane-world').includes('id="world-factions-details"'));
for (const id of ['world-npc-whereabouts-details', 'world-npc-bonds-details', 'archive-suggest-banner', 'summary-container', 'checkpoint-header', 'checkpoint-area']) {
  const at = html.indexOf(`id="${id}"`);
  assert(html.slice(at, html.indexOf('>', at)).includes('story-only'), `${id} stays out of a character chat`);
}
for (const id of ['inspector-replay-section', 'inspector-chronicle-section']) {
  const at = html.indexOf(`id="${id}"`);
  assert(html.slice(at - 220, at).includes('story-only'), `${id} stays out of a character chat`);
}
assert(/<details class="status-tool-section story-only">\s*<summary id="gallery-header">/.test(html), 'the scene gallery stays out of a character chat');
once('memory-search-tools');
{
  const at = html.indexOf('id="memory-search-tools"'), row = html.slice(html.lastIndexOf('<div class="set-row', at), at);
  assert(row && !row.includes('data-parlor') && !row.includes('story-only'), 'memory search stays in a character chat');
}
assert(css.includes('body.profile-parlor .story-only'), 'a character chat hides story-only blocks');
const worldJs = read('webview/modules/85-world.js');
const bound = worldJs.slice(worldJs.indexOf('WORLD_BOUND_SECTIONS'), worldJs.indexOf('function hideSectionsWhenWorldOff'));
for (const id of ['world-quests-details', 'world-npc-whereabouts-details', 'world-npc-bonds-details', 'world-domain-details', 'world-guild-details', 'world-campaign-kit-details', 'world-factions-details']) {
  assert(bound.includes(`'${id}'`), `world off hides ${id}`);
}
assert(worldJs.includes('hideSectionsWhenWorldOff()') && worldJs.includes("tab.classList.toggle('hidden', !shown)"));
{
  const vm = require('vm'), listeners = {}, seen = new Set(['hidden']);
  const tab = { classList: { toggle: (name, on) => (on ? seen.add(name) : seen.delete(name)), contains: name => seen.has(name) } };
  const context = vm.createContext({ window: { addEventListener: (type, fn) => { listeners[type] = fn; } }, document: { getElementById: () => null, querySelector: () => tab } });
  vm.runInContext(read('webview/modules/84-party.js'), context);
  const state = (members, characters) => {
    listeners.DOMContentLoaded?.();
    listeners.message({ data: { type: 'characterList', characters } });
    vm.runInContext(`partyDirectorDraft = ${JSON.stringify({ members })}; syncPartyTab()`, context);
    return tab.classList.contains('hidden');
  };
  const me = { id: 'char_me', name: 'Ao', controlledBy: 'player' }, friend = { id: 'char_friend', name: 'Alicia', controlledBy: 'gm' };
  assert.equal(state({ char_me: {} }, [me]), true, 'alone there is no companion to set up');
  assert.equal(state({ char_me: {}, char_friend: {} }, [me, friend]), false, 'a companion brings the tab back');
  assert.equal(state({}, [me, friend]), true);
}
assert(read('webview/modules/90-bootstrap.js').includes("oocTab.classList.remove('hidden')"));

p = page();
p.context.activateStatusPane('pane-party');
p.tabs.find(tab => tab.dataset.target === 'pane-party').classList.toggle('hidden', true);
p.context.window.LoreRelayShell.sync();
assert.equal(p.pane(), 'pane-people', 'a hidden companion tab gives way to the people already met');
p = page();
p.context.activateStatusPane('pane-people');
p.tabs.find(tab => tab.dataset.target === 'pane-status').classList.toggle('hidden', true);
p.context.window.LoreRelayShell.sync();
assert.equal(p.rail[0].hidden, true, 'now disappears from the rail when its only tab is hidden');

// ----- The keyboard is not left in a hidden part -----
for (const inPane of [false, true]) {
  p = page({ side: 'people' });
  p.context.activateStatusPane('pane-party');
  const gone = p.tabs.find(tab => tab.dataset.target === 'pane-party'), field = {};
  p.context.document.activeElement = inPane ? field : gone;
  p.node('pane-party').contains = item => item === field;
  gone.classList.toggle('hidden', true);
  p.context.window.LoreRelayShell.sync();
  assert.equal(p.tabs.find(tab => tab.dataset.target === 'pane-people').focused, true, 'focus follows to the tab shown instead');
}
p = page({ side: 'map' });
p.context.activateStatusPane('pane-powers');
for (const tab of p.tabs) if (['pane-powers', 'pane-vehicles'].includes(tab.dataset.target)) tab.classList.toggle('hidden', true);
p.context.document.activeElement = p.tabs.find(tab => tab.dataset.target === 'pane-powers');
p.context.window.LoreRelayShell.sync();
assert.equal(p.rail[2].focused, true, 'with one tab left the rail button takes the focus');
p = page({ side: 'people' });
p.context.activateStatusPane('pane-party');
p.context.document.activeElement = {};
p.tabs.find(tab => tab.dataset.target === 'pane-party').classList.toggle('hidden', true);
p.context.window.LoreRelayShell.sync();
assert(!p.tabs.some(tab => tab.focused) && !p.rail.some(b => b.focused), 'someone typing in the story is not disturbed');

// ----- Values from data -----
{
  const vm = require('vm'), core = read('webview/modules/00-core.js'), state = read('webview/modules/10-game-state.js');
  const from = (text, name) => { const at = text.indexOf(`function ${name}(`); return text.slice(at, text.indexOf('\n}', at) + 2); };
  const context = vm.createContext({ i18nStrings: { k: 'Allies: {names}' } });
  vm.runInContext(from(core, 'T') + from(state, 'shownStatusText'), context);
  assert.equal(context.T('k', { names: "Cash$$ A$&B $'" }), "Allies: Cash$$ A$&B $'", 'a name with a dollar sign stays as it is');
  assert.deepEqual([0, '0', '', '---', null, undefined, ' 朝 '].map(context.shownStatusText), ['0', '0', '', '', '', '', '朝']);
  assert(/getElementById\('status-time'\)\.textContent = timeText;\s*if \(timeText\)/.test(state), 'a time that is gone leaves the line above the story too');
}
assert.equal(p.pane(), 'pane-people', 'hiding now leaves the pane that was open');
p = page();
for (const id of ['pane-powers', 'pane-vehicles']) p.tabs.find(tab => tab.dataset.target === id).classList.toggle('hidden', true);
p.context.window.LoreRelayShell.sync();
assert.equal(p.rail[2].hidden, false, 'the map stays while the world tab remains');
p.click('map');
assert.equal(p.pane(), 'pane-world');

console.log('PASS story shell: saved values, every pane reachable, readable looks, open/close/switch, drawer, Parlor, note.');
