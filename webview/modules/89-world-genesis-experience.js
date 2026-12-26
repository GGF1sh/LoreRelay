window.worldGenesisExperience = (() => {
  const keys = ['commerce', 'reputation', 'encounters', 'npcAgency', 'relationships', 'simulation', 'domain', 'guild', 'settlement', 'vehicles'];
  const node = (tag, value, parent) => { const n = document.createElement(tag); if (value) n.textContent = value; if (parent) parent.append(n); return n; };
  // Labels carry their key, so they follow the language like the rest of the page.
  const words = (tag, key, parent) => { const n = node(tag, T(`webview.worldGenesis.${key}`), parent); n.dataset.i18n = `webview.worldGenesis.${key}`; return n; };
  let container, select, language, saved = [];
  const presets = [
    { id: 'light', counts: [5, 2, 6], on: [] },
    { id: 'adventure', counts: [8, 3, 10], on: ['commerce', 'reputation', 'encounters', 'relationships'] },
    { id: 'living', counts: [10, 5, 15], on: ['commerce', 'reputation', 'encounters', 'relationships', 'npcAgency', 'simulation'] },
    { id: 'management', counts: [12, 6, 20], on: [...keys] },
  ];
  function options() {
    const chosen = select.value;
    select.replaceChildren();
    presets.forEach(p => { words('option', `style.${p.id}`, select).value = p.id; });
    saved.forEach((p, i) => { node('option', p.name, select).value = `saved-${i}`; });
    words('option', 'style.own', select).value = '';
    select.value = [...select.options].some(option => option.value === chosen) ? chosen : '';
  }
  function init(dirty, collect) {
    if (container) return;
    container = document.getElementById('world-genesis-options');
    const style = node('label', '', document.getElementById('world-genesis-style')); style.className = 'world-genesis-field';
    words('span', 'style', style);
    select = node('select', '', style);
    words('small', 'styleHelp', style);
    const grid = node('fieldset', '', container);
    words('legend', 'features', grid);
    const boxes = node('div', '', grid); boxes.className = 'world-genesis-features';
    keys.forEach(key => {
      const row = node('label', '', boxes), input = node('input', '', row); input.type = 'checkbox'; input.dataset.genesisFeature = key;
      words('span', `feature.${key}`, row);
      input.addEventListener('change', () => { select.value = ''; dirty(); });
    });
    const form = node('div', '', container); form.className = 'world-genesis-form';
    const names = node('label', '', form); names.className = 'world-genesis-field';
    words('span', 'nameLanguage', names);
    language = node('select', '', names);
    [['ja', '日本語'], ['en', 'English'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文']].forEach(([id, title]) => { node('option', title, language).value = id; });
    language.addEventListener('change', dirty);
    const keep = node('div', '', form); keep.className = 'world-genesis-field';
    const keepLabel = words('label', 'saveStyle', keep); keepLabel.htmlFor = 'world-genesis-style-name';
    const saveRow = node('span', '', keep); saveRow.className = 'world-genesis-row';
    const name = node('input', '', saveRow); name.id = 'world-genesis-style-name'; name.type = 'text'; name.maxLength = 80;
    const save = words('button', 'saveStyleButton', saveRow); save.type = 'button'; save.className = 'start-plain';
    words('small', 'saveStyleHelp', keep);
    save.addEventListener('click', () => { if (!name.value.trim()) { name.focus(); return; } vscode.postMessage({ type: 'worldGenesisPresetSave', ...collect(), name: name.value.trim() }); });
    select.addEventListener('change', () => {
      const p = presets.find(p => p.id === select.value);
      if (p) {
        set({ version: 1, locale: language.value, features: Object.fromEntries(keys.map(k => [k, p.on.includes(k)])) });
        ['region', 'faction', 'npc'].forEach((k, i) => { document.getElementById(`world-genesis-${k}-count`).value = p.counts[i]; });
      } else if (select.value.startsWith('saved-')) { const s = saved[Number(select.value.slice(6))]; if (s) { applyWorldGenesisInput(s.draft); name.value = s.name; } }
      dirty();
    });
    options();
  }
  function set(e) { if (!container || !e) return; language.value = e.locale; keys.forEach(k => { container.querySelector(`[data-genesis-feature="${k}"]`).checked = e.features[k] === true; }); if (!select.value) select.value = presets.find(p => keys.every(k => p.on.includes(k) === (e.features[k] === true)))?.id || ''; }
  function read() { return { version: 1, locale: language?.value || currentLocale, features: Object.fromEntries(keys.map(k => [k, container?.querySelector(`[data-genesis-feature="${k}"]`)?.checked === true])) }; }
  // `fresh`: the form is being filled anew, so the style is worked out from what is filled in.
  function updatePresets(items, fresh) {
    const name = select?.value.startsWith('saved-') ? saved[Number(select.value.slice(6))]?.name : undefined;
    saved = Array.isArray(items) ? items.filter(p => p && typeof p.name === 'string' && p.draft) : [];
    if (!select) return;
    options();
    const at = saved.findIndex(p => p.name === name);
    if (fresh) select.value = '';
    else if (name !== undefined) select.value = at < 0 ? '' : `saved-${at}`;
  }
  function busy(value) { if (select) select.disabled = value; container?.querySelectorAll('input, select, button').forEach(n => { n.disabled = value; }); }
  function overview(data, parent) {
    parent.replaceChildren(); if (!data?.regions?.length) return;
    if (parent.id === 'world-genesis-current-map' && data.worldName) node('h3', data.worldName, parent);
    words('p', 'mapHelp', parent).className = 'start-note';
    const make = (tag, attrs, value) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v))); if (value) n.textContent = value; return n; };
    const svg = make('svg', { viewBox: '0 0 1100 730', role: 'img', 'aria-label': T('webview.worldGenesis.mapLabel') }); svg.classList.add('world-genesis-overview-map'); parent.append(svg);
    const raw = data.regions.map((r, i) => ({ ...r, x: Number.isFinite(r.x) ? r.x : (i % 4) * 270, y: Number.isFinite(r.y) ? r.y : Math.floor(i / 4) * 300 }));
    const xs = raw.map(r => r.x), ys = raw.map(r => r.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const spanX = Math.max(120, maxX - minX), spanY = Math.max(120, maxY - minY);
    const pad = 90, innerW = 1100 - pad * 2, innerH = 620;
    const scale = Math.min(innerW / spanX, innerH / spanY);
    const ox = (1100 - spanX * scale) / 2, oy = 36 + (innerH - spanY * scale) / 2;
    const regions = new Map(raw.map(r => [r.id, { ...r, px: ox + (r.x - minX) * scale, py: oy + (r.y - minY) * scale }]));
    const seen = new Set();
    for (const r of regions.values()) for (const id of r.connectedTo || []) {
      const target = regions.get(id), key = [r.id, id].sort().join('|');
      if (target && !seen.has(key)) { seen.add(key); svg.append(make('line', { x1: r.px, y1: r.py, x2: target.px, y2: target.py })); }
    }
    const detail = node('div', '', parent); detail.className = 'world-genesis-region-detail'; detail.setAttribute('aria-live', 'polite');
    const picks = new Map();
    const choose = r => { picks.forEach((b, id) => b.setAttribute('aria-pressed', String(id === r.id))); detail.replaceChildren(); node('strong', `${r.name} · ${T(`webview.worldGenesis.regionType.${r.type}`)}`, detail); const list = node('ul', '', detail); (data.locations || []).filter(l => l.regionId === r.id).forEach(l => node('li', l.name, list)); };
    const colors = { forest: '#38865a', mountains: '#897759', ocean: '#337ab0', urban: '#a373b8', dungeon: '#b95255', ruins: '#a68143', wilderness: '#588943', other: '#617484' };
    for (const r of regions.values()) {
      const circle = make('circle', { cx: r.px, cy: r.py, r: 18, fill: colors[r.type] || colors.other }); circle.addEventListener('click', () => choose(r)); svg.append(circle);
      svg.append(make('text', { x: r.px, y: r.py + 42 }, r.name));
    }
    const buttons = node('div', '', parent); buttons.className = 'world-genesis-region-buttons';
    for (const r of regions.values()) { const b = node('button', r.name, buttons); b.type = 'button'; picks.set(r.id, b); b.addEventListener('click', () => choose(r)); }
    choose(regions.values().next().value);
    if (data.factions?.length) node('p', `${T('webview.worldGenesis.factionCount')}: ${data.factions.map(f => f.name).join(' · ')}`, parent);
  }
  return { init, set, read, updatePresets, busy, overview };
})();
