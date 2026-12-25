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
assert.deepEqual(normalizeUiShell(undefined), { look: 'night', side: '' });
assert.deepEqual(normalizeUiShell({ look: 'book', side: 'map', extra: 1 }), { look: 'book', side: 'map' });
assert.deepEqual(normalizeUiShell({ look: '"><script>', side: '"><script>' }), { look: 'night', side: '' }, 'both values go into the page');
assert(html.includes('data-side="{{shellSide}}"') && html.includes('data-look="{{shellLook}}"'));

// ----- Nothing became unreachable -----
const targets = [...html.matchAll(/class="tab-btn[^"]*"[^>]*data-target="([^"]+)"/g)].map(m => m[1]);
const placed = [...source.match(/const GROUPS = \{([\s\S]*?)\n {2}\};/)[1].matchAll(/'(pane-[a-z]+)'/g)].map(m => m[1]);
assert(targets.length >= 9);
assert.deepEqual([...targets].sort(), [...placed].sort(), 'every pane belongs to exactly one place');
assert.deepEqual([...html.matchAll(/class="rail-btn"[^>]*data-group="([a-z]+)"/g)].map(m => m[1]), ['now', 'people', 'map', 'memory']);
for (const id of ['qr-undo', 'qr-retry', 'turn-fork', 'turn-keep', 'qr-genimage', 'note-open-btn', 'dice-open-btn', 'qr-forcespeak', 'qr-checkpoint',
  'qr-summary', 'qr-archive', 'qr-questflow', 'qr-relations', 'qr-export', 'qr-loadpack', 'shell-look-btn', 'shell-look-select', 'presentation-select', 'game-rules-settings-btn']) {
  assert.equal(html.split(`id="${id}"`).length, 2, `${id} is on the page once`);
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
function page({ mode = 'wide', side = '', look = 'night', parlor = false, note = '' } = {}) {
  const posts = [], ready = [], listeners = {};
  const classes = (...initial) => { const set = new Set(initial); return { contains: c => set.has(c), toggle: (c, on) => { if (on) set.add(c); else set.delete(c); return on; } }; };
  const nodes = {};
  const node = id => (nodes[id] ??= { id, dataset: {}, classList: classes(), hidden: false, value: '', textContent: '', attributes: {},
    addEventListener(type, run) { (listeners[id] ??= {})[type] = run; }, setAttribute(k, v) { this.attributes[k] = v; }, getAttribute(k) { return this.attributes[k]; },
    contains: () => false, focus() { this.focused = true; }, closest: () => null });
  const tabs = targets.map(target => ({ dataset: { target }, classList: parlor && !['pane-character', 'pane-memory'].includes(target) ? classes('profile-parlor-hidden') : classes() }));
  const rail = ['now', 'people', 'map', 'memory'].map(group => Object.assign(Object.create(Element.prototype), { ...node(`rail-${group}`), dataset: { group } }));
  rail.forEach(b => { b.closest = () => b; });
  node('status-area').dataset.activePane = 'pane-status';
  node('authors-note-input').value = note; node('status-location').textContent = '灯台の麓'; node('status-time').textContent = '夕方';
  let drawer = false;
  const context = {
    Element, posts, T: key => key, experienceProfile: parlor ? 'parlor' : 'campaign', messageHistory: parlor ? [{ id: 'a', role: 'gm', sender: 'ミナ' }] : [], MutationObserver: class { observe() {} }, ResizeObserver: class { observe() {} },
    vscode: { postMessage: message => posts.push(JSON.parse(JSON.stringify(message))) },
    activateStatusPane: pane => { node('status-area').dataset.activePane = pane; context.window.LoreRelayShell.sync(); },
    document: { documentElement: { dataset: { side } }, body: { dataset: { look } }, addEventListener() {},
      getElementById: node, querySelector: q => rail.find(b => q.includes(`"${b.dataset.group}"`)) || (q.includes(':not([hidden])') ? rail.find(b => !b.hidden) : null),
      querySelectorAll: q => (q.includes('.tab-btn') ? tabs : rail) },
    window: { addEventListener: (type, run) => ready.push(run),
      LoreRelayResponsive: { getMode: () => mode, isDrawerOpen: () => drawer, openDrawer: () => { drawer = true; }, closeDrawer: () => { drawer = false; } } },
  };
  vm.runInNewContext(source, context);
  context.window.LoreRelayShell.sync(); // the responsive shell does this before the page is ready
  ready.forEach(run => run());
  return { posts, node, rail, tabs, context, root: context.document.documentElement, body: context.document.body,
    click: group => listeners['shell-rail'].click({ target: rail.find(b => b.dataset.group === group) }),
    fire: (id, type, event = {}) => listeners[id][type](event), pane: () => node('status-area').dataset.activePane, drawer: () => drawer };
}
class Element {}

let p = page();
assert.equal(p.root.dataset.side, '', 'the story starts alone');
assert.equal(p.posts.length, 0, 'opening the page saves nothing');
p.click('map');
assert.equal(p.root.dataset.side, 'map'); assert.equal(p.pane(), 'pane-world');
assert.deepEqual(p.posts.at(-1), { type: 'setUiShell', look: 'night', side: 'map' });
assert.equal(p.rail[2].attributes['aria-expanded'], 'true');
p.context.activateStatusPane('pane-vehicles');
p.click('people'); p.click('map');
assert.equal(p.pane(), 'pane-vehicles', 'a place remembers the pane used last');
p.click('map');
assert.equal(p.root.dataset.side, '', 'the same button closes it'); assert.equal(p.posts.at(-1).side, '');
p.fire('shell-look-btn', 'click');
assert.equal(p.body.dataset.look, 'book'); assert.deepEqual(p.posts.at(-1), { type: 'setUiShell', look: 'book', side: '' });
p.fire('shell-look-select', 'change', { target: { value: 'night' } });
assert.equal(p.body.dataset.look, 'night');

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

p = page({ parlor: true });
assert.deepEqual(p.rail.map(b => b.hidden), [true, false, true, false], 'places with nothing to show are not offered');
assert.equal(p.node('shell-where').textContent, 'ミナ', 'a character chat does not show where the adventure is'); assert.equal(p.node('shell-when').textContent, '');
assert.equal(page().node('shell-where').textContent, '灯台の麓');

p = page({ note: '' });
assert.equal(p.node('authors-note-row').hidden, true);
p.fire('note-open-btn', 'click');
assert.equal(p.node('authors-note-row').hidden, false); assert.equal(p.node('authors-note-input').focused, true);
p.fire('authors-note-input', 'blur');
assert.equal(p.node('authors-note-row').hidden, true);
assert.equal(page({ note: '雨を降らせて' }).node('authors-note-row').hidden, false, 'a note that will be sent is always in sight');

console.log('PASS story shell: saved values, every pane reachable, readable looks, open/close/switch, drawer, Parlor, note.');
