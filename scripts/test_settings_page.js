'use strict';
// The settings page: nothing was lost in the move, every rule is still saved, and search finds folded rows.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('webview/index.html');
const locales = Object.fromEntries(['ja', 'en', 'zh-CN', 'zh-TW'].map(code => [code, JSON.parse(read(`locales/${code}.json`))]));
const words = text => text.trim().split(/\s+/);

// ----- A small page: enough of the DOM for the two modules -----
const VOID = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
class Node {
  constructor(tag, attrs = {}) {
    Object.assign(this, { tag, attrs, children: [], parent: null, listeners: {}, text: '', style: {} });
    this.hidden = 'hidden' in attrs;
    this.open = 'open' in attrs;
    this.checked = 'checked' in attrs;
    this.disabled = 'disabled' in attrs;
    this.type = attrs.type || (tag === 'select' ? 'select-one' : '');
    this.tagName = tag.toUpperCase();
  }
  add(child) { child.parent = this; this.children.push(child); return child; }
  appendChild(child) { return this.add(child); }
  get id() { return this.attrs.id || ''; }
  get dataset() {
    return Object.fromEntries(Object.entries(this.attrs).filter(([k]) => k.startsWith('data-'))
      .map(([k, v]) => [k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()), v]));
  }
  get classList() {
    const names = () => new Set((this.attrs.class || '').split(/\s+/).filter(Boolean));
    const store = set => { this.attrs.class = [...set].join(' '); };
    return {
      contains: name => names().has(name),
      add: name => store(names().add(name)),
      remove: name => { const set = names(); set.delete(name); store(set); },
      toggle: (name, on = !names().has(name)) => { const set = names(); if (on) set.add(name); else set.delete(name); store(set); return on; },
    };
  }
  get textContent() { return this.children.length ? this.children.map(c => c.textContent).join('') : this.text; }
  set textContent(value) { this.children = []; this.text = String(value); }
  set innerHTML(value) { this.children = []; this.text = value; }
  get options() { return this.querySelectorAll('option'); }
  get value() {
    if (this.current !== undefined) return this.current;
    if (this.tag === 'select') {
      const option = this.options.find(o => 'selected' in o.attrs) || this.options[0];
      return option ? option.attrs.value : '';
    }
    return this.attrs.value || '';
  }
  set value(next) { this.current = String(next); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getAttribute(name) { return this.attrs[name] ?? null; }
  addEventListener(type, run) { (this.listeners[type] ??= []).push(run); }
  fire(type, event = {}) {
    for (let node = this; node; node = node.parent) for (const run of node.listeners[type] || []) run({ target: this, preventDefault() {}, ...event });
  }
  click() { this.fire('click'); }
  focus() { Node.focused = this; }
  showModal() { this.open = true; }
  close() { this.open = false; this.fire('close'); }
  all() { return this.children.flatMap(c => [c, ...c.all()]); }
  contains(other) { for (let node = other; node; node = node.parent) if (node === this) return true; return false; }
  matches(selector) { return selector.split(',').some(one => matchChain(this, one.trim().split(/\s*(>)\s*|\s+/).filter(Boolean))); }
  querySelectorAll(selector) { return this.all().filter(node => node.matches(selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  closest(selector) { for (let node = this; node; node = node.parent) if (node.matches(selector)) return node; return null; }
}
function matchOne(node, compound) {
  const parts = compound.match(/:not\([^)]*\)|\[[^\]]*\]|[#.]?[\w-]+/g) || [];
  return parts.every(part => {
    if (part[0] === '#') return node.id === part.slice(1);
    if (part[0] === '.') return node.classList.contains(part.slice(1));
    if (part[0] === ':') return !matchOne(node, part.slice(5, -1));
    if (part[0] === '[') {
      const [, name, value] = part.match(/^\[([\w-]+)(?:="?([^"\]]*)"?)?\]$/);
      return name in node.attrs && (value === undefined || node.attrs[name] === value);
    }
    return node.tag === part;
  });
}
function matchChain(node, chain) {
  if (!matchOne(node, chain[chain.length - 1])) return false;
  const rest = chain.slice(0, -1);
  if (!rest.length) return true;
  if (rest[rest.length - 1] === '>') return Boolean(node.parent) && matchChain(node.parent, rest.slice(0, -1));
  for (let up = node.parent; up; up = up.parent) if (matchChain(up, rest)) return true;
  return false;
}
function parse(source) {
  const top = new Node('#root');
  let at = top;
  const clean = source.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');
  for (const [token, closing, tag, attrs, selfClosing, text] of clean.matchAll(/<(\/?)([\w-]+)((?:\s+[^\s"'=<>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)|</g)) {
    if (text !== undefined || !tag) { at.add(new Node('#text')).text = text ?? token; continue; }
    if (closing) {
      let node = at;
      while (node && node.tag !== tag.toLowerCase()) node = node.parent;
      if (node?.parent) at = node.parent;
      continue;
    }
    const parsed = {};
    for (const [, name, a, b, c] of attrs.matchAll(/([^\s"'=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) parsed[name] = a ?? b ?? c ?? '';
    const node = at.add(new Node(tag.toLowerCase(), parsed));
    if (!selfClosing && !VOID.has(node.tag)) at = node;
  }
  return top;
}

function page({ parlor = false, locale = 'ja' } = {}) {
  const doc = parse(html), posts = [], windowListeners = {};
  const byId = id => doc.all().find(node => node.id === id) || null;
  const body = doc.querySelector('body');
  if (parlor) body.classList.add('profile-parlor');
  // The words a player of this language would see.
  for (const node of doc.querySelectorAll('[data-i18n]')) node.textContent = locales[locale][node.attrs['data-i18n']] ?? node.textContent;
  const context = {
    document: { getElementById: byId, querySelector: q => doc.querySelector(q), createElement: tag => new Node(tag), body, documentElement: doc.querySelector('html') },
    vscode: { postMessage: message => posts.push(JSON.parse(JSON.stringify(message))) },
    T: key => locales[locale][key] ?? key,
    applyMediaTemplate() {},
    activateStatusPane: pane => { context.pane = pane; },
    MutationObserver: class { constructor(run) { context.bodyChanged = run; } observe() {} },
    setTimeout: run => run(), clearTimeout() {},
    window: { addEventListener: (type, run) => (windowListeners[type] ??= []).push(run), LoreRelay: { openQuickstart: () => { context.quickstart = true; } } },
  };
  vm.createContext(context);
  const pictures = read('webview/modules/60-tts-quickreply-imagegen.js');
  vm.runInContext(pictures.slice(pictures.indexOf('let imageGenConfigDraft'), pictures.indexOf('function speakText(')), context);
  vm.runInContext(read('webview/modules/70-game-rules.js'), context);
  vm.runInContext(read('webview/modules/70b-settings-page.js'), context);
  const dialog = byId('settings-page');
  const rowOf = id => byId(id).closest('.set-row');
  return {
    context, posts, byId, dialog, rowOf,
    message: data => windowListeners.message.forEach(run => run({ data })),
    open: () => byId('header-secondary-toggle').click(),
    category: cat => byId(`settings-cat-${cat}`).click(),
    search: text => { byId('settings-search').value = text; byId('settings-search').fire('input'); },
    visible: id => { for (let node = byId(id); node && node !== dialog; node = node.parent) if (node.hidden) return false; return true; },
    set: (id, value) => { const node = byId(id); if (typeof value === 'boolean') node.checked = value; else node.value = value; node.fire('change'); },
    saved: () => posts.filter(m => m.type === 'updateGameRules').at(-1),
    categories: () => dialog.querySelectorAll('.set-cats [data-cat]').filter(b => !b.hidden).map(b => b.dataset.cat),
  };
}

// ----- Nothing was lost -----
const fields = words(`checkpoint mode steps cfg width height samplerName scheduler positivePrefix positiveSuffix negativePrompt protagonistControl
  controlDialogue controlThought controlBody controlDaily controlRomance controlDecision narrativeLength narrativeDialogue narrativeDensity narrativePace
  narrativeRepetition narrativeChoices narrativeChapterSummary npcInitiative worldMovesOn keepsakeOffers enableTownView tieReports talkFights enableRpgMechanics enableStoryCombat
  defaultMaxHp defaultMaxMp diceDifficulty skillCommentary backgroundSimulation autoLorebookGrowth enableNpcRegistry enableWorldForge
  enableEmergentSimulation enableFactionReputation enableCampaignKit enableWorldObservatory campaignKitId enableCommerce enableCommerceUi economyProfile
  playerRole enableNpcAgency enableDomainMode enableDomainAudience enableDomainRivals enableDomainMissions enableMassBattle enableGuildMode
  enableGuildRequests enableGuildParties enableNpcRelationships enableTravelEncounters travelEncounterDensity`);
for (const field of fields) assert.equal(html.split(`data-field="${field}"`).length, 2, `data-field ${field} exists once`);
const traySide = words(`dice-header dice-area dice-presets dice-custom-row dice-count dice-sides dice-custom-btn dice-result dice-send-gm dice-log
  calc-header calc-area calc-input calc-btn calc-result calc-history`);
const homes = {
  story: words(`gr-protagonist-control gr-narrative-length gr-narrative-dialogue gr-narrative-density gr-narrative-pace gr-narrative-repetition
    gr-narrative-choices gr-narrative-chapter gr-control-dialogue gr-control-thought gr-control-body gr-control-daily gr-control-romance
    gr-control-decision parlor-settings-btn`),
  world: words(`gr-npc-initiative gr-world-moves-on gr-keepsake-offers gr-town-view gr-tie-reports gr-npc-registry gr-npc-relationships gr-npc-agency
    gr-faction-reputation gr-relationship-pace gr-pacing-preset gr-economy-profile gr-food-demand gr-conflict-enabled gr-conflict-active
    gr-conflict-rest gr-emergent-sim gr-bg-sim gr-sim-interval gr-world-observatory`),
  play: words(`gr-enable-rpg gr-default-hp gr-default-mp gr-dice-diff gr-skill-commentary gr-story-combat gr-commerce gr-commerce-ui gr-player-role
    gr-travel-encounters gr-travel-density gr-domain-mode gr-domain-audience gr-domain-rivals gr-domain-missions gr-mass-battle gr-guild-mode
    gr-guild-requests gr-guild-parties gr-campaign-kit gr-campaign-kit-id gr-world-forge gr-domain-count gr-domain-events-list gr-guild-count
    gr-guild-events-list gr-audience-count gr-audience-events-list`),
  gm: words('settings-ai-connection-btn relay-toggle-btn remote-play-btn'),
  look: words(`shell-look-select presentation-select locale-select theme-header bgm-header bgm-mode bgm-area bgm-now bgm-controls bgm-toggle bgm-volume
    bgm-mute bgm-list bgm-empty tts-wrap tts-toggle-btn tts-menu tts-enabled-cb tts-speed-slider tts-speed-val tts-volume-slider tts-volume-val tts-npc-voice-count`),
  art: words(`img-gen-panel ig-workflow-template ig-workflow-template-summary ig-resolved-size ig-ignored-stale-size ig-cartography-template
    ig-cartography-template-summary ig-profile ig-model-family ig-checkpoint ig-suggest-models ig-suggest-status ig-suggest-list ig-mode ig-steps ig-cfg
    ig-width ig-height ig-sampler ig-scheduler ig-pos-prefix ig-pos-suffix ig-negative ig-tpl-scene ig-tpl-portrait ig-tpl-background ig-tpl-freeform
    img-gen-saved img-gen-panel-close`),
  maker: words(`settings-open-lorebook settings-open-inspector settings-open-director memory-search-tools gr-auto-lore mod-manager-btn settings-vscode-btn`),
};
const elsewhere = words('img-gen-wrap img-gen-settings-btn img-gen-backdrop game-rules-settings-btn start-hub-home-btn quickstart-btn experience-profile-btn dice-open-btn');
for (const id of [...Object.values(homes).flat(), ...traySide, ...elsewhere]) assert.equal(html.split(`id="${id}"`).length, 2, `${id} exists once`);
{
  const p = page();
  for (const [cat, ids] of Object.entries(homes)) {
    for (const id of ids) assert.equal(p.byId(id).closest('.set-main > section')?.dataset.cat, cat, `${id} is in ${cat}`);
  }
  for (const id of traySide) assert(p.byId(id).closest('#dice-tray'), `${id} is in the tray above the input`);
  for (const id of ['start-hub-home-btn', 'quickstart-btn', 'experience-profile-btn']) assert(p.byId(id).closest('.set-cats'), `${id} is under the categories`);
}

// ----- Every row says what it is, in four languages -----
{
  const p = page();
  const rows = p.dialog.querySelectorAll('.set-row');
  assert(rows.length > 80);
  for (const row of rows) {
    const text = row.querySelector('.set-text');
    const keys = [text.querySelector('.set-name'), text.querySelector('small')].map(node => node?.attrs['data-i18n']);
    for (const key of keys) {
      assert(key, `a row has a name and an explanation: ${text.textContent}`);
      for (const [code, strings] of Object.entries(locales)) assert(strings[key]?.trim(), `${code} has ${key}`);
    }
  }
}

// ----- Saving a rule sends the whole object, folded rows included (the same one the page before 2.0 sent) -----
{
  const p = page();
  p.open();
  assert.equal(p.visible('gr-default-hp'), false, 'HP is folded away while HP and MP are off');
  p.category('play');
  p.set('gr-enable-rpg', true);
  p.byId('gr-protagonist-control').fire('blur');
  assert.equal(p.saved(), undefined, 'before the saved rules arrive nothing is written over them');
  p.message({ type: 'gameRules', rules: { enableRpgMechanics: false } });
  p.set('gr-enable-rpg', false);
  const { protagonistControl, npcInitiative, worldMovesOn, keepsakeOffers, tieReports, talkFights, enableTownView, ...others } = p.saved().rules;
  assert.equal(enableTownView, true, 'towns are shown unless switched off');
  assert(protagonistControl && npcInitiative && [worldMovesOn, keepsakeOffers, tieReports, talkFights].every(v => v === false));
  const inOld = Object.fromEntries(Object.entries(others).filter(([key]) => !/^(control|narrative)[A-Z]/.test(key)));
  assert.deepEqual({ type: p.saved().type, rules: inOld }, {
    type: 'updateGameRules',
    rules: {
      worldPacing: { foodDemandMultiplier: 1, conflictEnabled: true, conflictActiveDays: 10, conflictRestDays: 20, relationshipPace: 'standard' },
      enableRpgMechanics: false, enableStoryCombat: false, defaultMaxHp: 100, defaultMaxMp: 50, diceDifficulty: 'Normal',
      skillCommentary: false, backgroundSimulation: false, autoLorebookGrowth: false, enableNpcRegistry: false, enableWorldForge: false,
      enableEmergentSimulation: false, enableFactionReputation: false, enableCampaignKit: false, campaignKitId: '',
      enableWorldObservatory: false, enableCommerce: false, enableCommerceUi: false, economyProfile: 'normal', playerRole: 'merchant',
      enableNpcAgency: false, enableDomainMode: false, enableDomainAudience: false, enableDomainRivals: false,
      enableDomainMissions: false, enableMassBattle: false, enableGuildMode: false, enableGuildRequests: false, enableGuildParties: false,
      enableNpcRelationships: false, enableTravelEncounters: false, travelEncounterDensity: 'low', simIntervalTurns: 5,
    },
  });
  p.set('gr-enable-rpg', true);
  assert.equal(p.visible('gr-default-hp'), true);
  p.set('gr-default-hp', '150');
  p.set('gr-enable-rpg', false);
  assert.equal(p.visible('gr-default-hp'), false);
  assert.equal(p.saved().rules.defaultMaxHp, 150, 'a folded value is kept');
}

// ----- Categories and search -----
{
  const p = page();
  p.open();
  assert.equal(p.dialog.open, true);
  assert.deepEqual(p.categories(), ['story', 'world', 'play', 'gm', 'look', 'art', 'maker']);
  assert(p.posts.some(m => m.type === 'requestImageGenConfig'), 'the picture form is filled when the page opens');
  p.category('play');
  p.byId('settings-close').click();
  p.open();
  assert.equal(p.visible('gr-enable-rpg'), true, 'the category used last is shown again');
  p.search('最大ＨＰ');
  const hp = locales.ja[p.rowOf('gr-default-hp').querySelector('small').attrs['data-i18n']];
  p.search(hp);
  assert.equal(p.visible('gr-default-hp'), true, 'a folded row is found');
  assert.equal(p.visible('gr-enable-rpg'), true, 'together with the setting it hangs under');
  assert.equal(p.visible('gr-default-mp') && p.visible('gr-protagonist-control'), false);
  p.search('ｈｐ');
  assert.equal(p.visible('gr-default-hp'), true, 'case and width do not matter');
  p.search('冒頭にない言葉zzz');
  assert.equal(p.byId('settings-none').hidden, false);
  p.search('');
  assert.equal(p.byId('settings-none').hidden, true);
  assert.equal(p.visible('gr-enable-rpg'), true);
  assert.equal(p.visible('gr-default-hp'), false);
  p.category('story');
  assert.equal(p.visible('parlor-settings-btn'), false, 'character chat settings stay in a character chat');
}
{
  const p = page({ parlor: true });
  p.open();
  assert.deepEqual(p.categories(), ['story', 'gm', 'look', 'maker']);
  assert.equal(p.visible('parlor-settings-btn'), true);
  assert.equal(p.visible('gr-protagonist-control'), false);
  p.search('HP');
  assert.equal(p.visible('gr-enable-rpg'), false, 'search does not bring back what a character chat lacks');
  assert(!p.posts.some(m => m.type === 'requestImageGenConfig'));
}

// ----- The picture form is saved only after it was filled -----
{
  const p = page({ parlor: true });
  const sent = () => p.posts.filter(m => ['updateImageGenConfig', 'selectImageGenTemplate'].includes(m.type)).length;
  const asked = () => p.posts.filter(m => m.type === 'requestImageGenConfig').length;
  p.open();
  p.context.document.body.classList.remove('profile-parlor');
  p.context.bodyChanged();
  assert.equal(asked(), 1, 'leaving a character chat with the page open asks for the settings');
  for (const id of ['ig-negative', 'ig-model-family', 'ig-workflow-template', 'ig-cartography-template']) { p.byId(id).fire('blur'); p.byId(id).fire('change'); }
  assert.equal(sent(), 0, 'blanks are never written');
  vm.runInContext('imageGenConfigDraft = {}', p.context);
  p.byId('ig-negative').fire('change');
  assert.equal(sent(), 1);
  p.byId('settings-close').click(); p.open();
  p.byId('ig-negative').fire('blur');
  assert.equal(sent(), 1, 'opening again waits for the file again');
}
{
  const p = page();
  p.open(); p.search('HP');
  p.byId('settings-search').fire('keydown', { key: 'Escape', isComposing: true });
  assert.equal(p.byId('settings-search').value, 'HP', 'Escape during composition keeps the words');
  p.byId('settings-search').fire('keydown', { key: 'Escape' });
  assert.equal(p.byId('settings-search').value, '');
  // Buttons that all say "Open" carry the name of their setting.
  for (const button of p.dialog.querySelectorAll('.set-control button.set-button')) {
    const ids = words(button.attrs['aria-labelledby'] || '');
    assert(ids.length === 2 && ids.every(id => p.byId(id)), `${button.id} is named`);
  }
}

// ----- What the buttons do -----
{
  const p = page();
  p.byId('game-rules-settings-btn').click();
  assert.equal(p.dialog.open, true, 'the old openers lead to the page');
  p.byId('mod-manager-btn').click();
  assert.equal(p.dialog.open, false, 'the page closes before a panel it would cover');
  p.open();
  p.byId('settings-ai-connection-btn').click();
  p.byId('settings-vscode-btn').click();
  assert.deepEqual(p.posts.filter(m => m.type === 'openSettingsTarget').map(m => m.target), ['aiConnection', 'vscode']);
  p.byId('settings-open-inspector').click();
  assert.equal(p.dialog.open, false);
  assert.equal(p.context.pane, 'pane-inspector');
}
{
  const host = read('src/extension.ts');
  const block = host.slice(host.indexOf("message.type === 'openSettingsTarget'"), host.indexOf("message.type === 'setUiShell'"));
  assert(block.includes("target === 'aiConnection'") && block.includes("target === 'vscode'"));
  assert(!/executeCommand\((?:message|target)/.test(block), 'the page never names a command');
  assert(!read('src/remotePlayServer.ts').includes('openSettingsTarget'), 'a remote player cannot ask for it');
}

console.log('PASS settings page: ids kept, categories, four languages, whole-object saving, search, Parlor, buttons.');
