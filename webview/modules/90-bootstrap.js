// ===== Initialization =====
function showConsistencyWarning(warnings) {
  const existing = document.getElementById('consistency-warning');
  if (existing) existing.remove();
  const rows = Array.isArray(warnings) ? warnings.filter(warning => warning && typeof warning.evidence === 'string' && warning.evidence.trim()) : [];
  if (!rows.length || !chatLog) return;
  const box = document.createElement('div');
  box.id = 'consistency-warning';
  box.className = 'msg system';
  const sender = document.createElement('div');
  sender.className = 'msg-sender';
  sender.style.color = '#ffd700';
  sender.textContent = T('webview.consistency.title');
  const body = document.createElement('div');
  body.className = 'msg-body';
  for (const warning of rows.slice(0, 4)) {
    const line = document.createElement('p');
    line.textContent = warning.evidence;
    body.appendChild(line);
  }
  const note = document.createElement('p');
  const actions = document.createElement('div');
  const finish = (text) => {
    actions.remove();
    if (!text) { box.remove(); return; }
    note.textContent = text;
    body.appendChild(note);
  };
  for (const [key, follow] of [
    ['webview.consistency.correct', 'webview.consistency.correctNote'],
    ['webview.consistency.register', 'webview.consistency.registerNote'],
    ['webview.consistency.ignore', ''],
  ]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'glass-btn';
    button.textContent = T(key);
    button.addEventListener('click', () => finish(follow ? T(follow) : ''));
    actions.appendChild(button);
  }
  body.appendChild(actions);
  box.appendChild(sender);
  box.appendChild(body);
  chatLog.appendChild(box);
  if (typeof scrollToBottom === 'function') scrollToBottom();
}

function updateRelayToggleButton(enabled) {
  const relayToggleBtn = document.getElementById('relay-toggle-btn');
  if (!relayToggleBtn) return;
  relayToggleBtn.classList.toggle('active', !!enabled);
  // i18nStrings is populated asynchronously by the 'localeBundle' message, which
  // can arrive after DOMContentLoaded; skip the text/title write until it has
  // loaded so the button keeps its static HTML label instead of a raw i18n key.
  if (typeof i18nStrings !== 'undefined' && Object.keys(i18nStrings).length > 0) {
    relayToggleBtn.textContent = enabled ? T('webview.relay.toggle.on') : T('webview.relay.toggle.off');
    relayToggleBtn.title = T('webview.relay.toggle.title');
  }
  if (typeof relayToggleBtn.setAttribute === 'function') {
    relayToggleBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  }
}

let isResizingBanner = false;
let bannerStartY = 0;
let bannerStartHeight = 0;
// Session-only memory of the last valid expanded height, kept even after the
// banner collapses (or Relay is toggled off/on) so the explicit expand
// control can restore it instead of falling back to the natural default.
// Intentionally not persisted under a second localStorage key -- see
// HUMAN-SMOKE-RELAY-BANNER-RECOVERY-001 report for the single-key rationale.
let relayBannerLastExpandedHeight = null;

// ===== Relay banner collapse/expand state =====
const RELAY_BANNER_STORAGE_KEY = 'lorerelay.relayBannerHeight';
// Heights below this normalize to the explicit collapsed strip; this is also
// the safe expanded minimum (an "expanded" banner is never shorter than this).
const RELAY_BANNER_COLLAPSE_THRESHOLD = 20;
const RELAY_BANNER_VIEWPORT_MAX_RATIO = 0.5;
// Used only when window.innerHeight is unavailable (e.g. a non-browser harness).
const RELAY_BANNER_FALLBACK_VIEWPORT_HEIGHT = 600;

/** Safe expanded maximum for the current viewport; floored at the collapse threshold so a
 * tiny viewport can never produce an inverted (max < min) clamp range. */
function relayBannerViewportMax() {
  const vh = (typeof window !== 'undefined' && typeof window.innerHeight === 'number' && window.innerHeight > 0)
    ? window.innerHeight
    : RELAY_BANNER_FALLBACK_VIEWPORT_HEIGHT;
  return Math.max(RELAY_BANNER_COLLAPSE_THRESHOLD, vh * RELAY_BANNER_VIEWPORT_MAX_RATIO);
}

/**
 * Normalizes a raw localStorage value (string|null|undefined) into a safe banner
 * preference. Pure and DOM-free so it is directly unit-testable.
 * Returns { collapsed: boolean, height: number|null } -- height is null for the
 * natural/default expanded height (no inline height should be applied).
 */
function normalizeRelayBannerHeight(raw, viewportMax) {
  const max = (typeof viewportMax === 'number' && viewportMax > 0) ? viewportMax : relayBannerViewportMax();
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return { collapsed: false, height: null };
  }
  const h = parseFloat(raw);
  // Number.isFinite rejects NaN and +/-Infinity in one check; negative values
  // and non-numeric/whitespace strings (parseFloat -> NaN) are also covered.
  if (!Number.isFinite(h) || h < 0) {
    return { collapsed: false, height: null };
  }
  if (h < RELAY_BANNER_COLLAPSE_THRESHOLD) {
    return { collapsed: true, height: 0 };
  }
  return { collapsed: false, height: Math.min(h, max) };
}

function readRelayBannerPreference() {
  let raw = null;
  try {
    raw = localStorage.getItem(RELAY_BANNER_STORAGE_KEY);
  } catch (e) {
    raw = null;
  }
  return normalizeRelayBannerHeight(raw, relayBannerViewportMax());
}

function relayBannerCollapsedInDom(content) {
  return !content || content.style.display === 'none';
}

function setRelayBannerCollapsed(content) {
  if (!content) { return; }
  content.style.display = 'none';
  content.style.height = '0px';
}

function setRelayBannerExpanded(content, height) {
  if (!content) { return; }
  content.style.display = '';
  content.style.height = (typeof height === 'number' && height > 0) ? `${height}px` : '';
}

/** Snapshots the current expanded height before a collapse so the explicit
 * expand control can restore it later in this session. */
function rememberRelayBannerHeightIfValid(content) {
  if (!content || relayBannerCollapsedInDom(content)) { return; }
  const rect = typeof content.getBoundingClientRect === 'function' ? content.getBoundingClientRect() : null;
  const height = rect && typeof rect.height === 'number' ? rect.height : NaN;
  if (Number.isFinite(height) && height >= RELAY_BANNER_COLLAPSE_THRESHOLD) {
    relayBannerLastExpandedHeight = height;
  }
}

function persistRelayBannerHeight(content) {
  if (!content) { return; }
  try {
    if (relayBannerCollapsedInDom(content)) {
      localStorage.setItem(RELAY_BANNER_STORAGE_KEY, '0');
    } else {
      const rect = typeof content.getBoundingClientRect === 'function' ? content.getBoundingClientRect() : null;
      const height = rect && typeof rect.height === 'number' ? rect.height : 0;
      localStorage.setItem(RELAY_BANNER_STORAGE_KEY, String(height));
    }
  } catch (e) { /* ignore persistence failures (e.g. storage disabled) */ }
}

/** Applies the persisted preference to a freshly created banner and seeds the
 * in-session "last expanded height" memory so an immediate collapse -> expand
 * cycle restores it instead of jumping to the natural default. */
function applyRelayBannerPreference(content) {
  if (!content) { return; }
  const pref = readRelayBannerPreference();
  if (pref.collapsed) {
    setRelayBannerCollapsed(content);
  } else {
    setRelayBannerExpanded(content, pref.height);
    if (typeof pref.height === 'number') {
      relayBannerLastExpandedHeight = pref.height;
    }
  }
}

// The collapse/expand control and header label are created entirely in JS (no
// static HTML fallback exists for them, unlike #relay-toggle-btn). If
// i18nStrings has not loaded yet, an English fallback is used instead of
// skipping the write -- skipping would leave the control blank/unlabeled,
// which is worse than a briefly-English label that self-corrects once
// 'localeBundle' arrives and calls updateRelayBannerI18n() again.
const RELAY_BANNER_FALLBACK_STRINGS = {
  active: 'Antigravity Relay ON',
  expand: 'Show details',
  collapse: 'Hide details',
  resetTitle: 'Double-click to reset banner height',
};

function relayBannerText(key, fallback) {
  if (typeof i18nStrings !== 'undefined' && Object.keys(i18nStrings).length > 0) {
    return T(key);
  }
  return fallback;
}

/** Refreshes the collapse/expand control's localized text and aria-expanded
 * state from the banner's current DOM state. Safe to call at any time
 * (banner creation, toggle, drag, dblclick reset, and locale change). */
function updateRelayBannerI18n() {
  const label = document.getElementById('relay-banner-header-label');
  const toggleBtn = document.getElementById('relay-banner-toggle-btn');
  const content = document.getElementById('relay-mode-banner-content');
  const sash = document.getElementById('relay-banner-sash');
  if (label) {
    label.textContent = relayBannerText('webview.relay.toggle.on', RELAY_BANNER_FALLBACK_STRINGS.active);
  }
  const collapsed = relayBannerCollapsedInDom(content);
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    const text = collapsed
      ? relayBannerText('webview.relay.banner.expand', RELAY_BANNER_FALLBACK_STRINGS.expand)
      : relayBannerText('webview.relay.banner.collapse', RELAY_BANNER_FALLBACK_STRINGS.collapse);
    toggleBtn.textContent = text;
    toggleBtn.title = text;
  }
  if (sash) {
    sash.title = relayBannerText('webview.relay.banner.resetTitle', RELAY_BANNER_FALLBACK_STRINGS.resetTitle);
  }
}

/** Click/keyboard handler for the explicit collapse/expand control. */
function toggleRelayBannerCollapsed() {
  const content = document.getElementById('relay-mode-banner-content');
  if (!content) { return; }
  if (relayBannerCollapsedInDom(content)) {
    setRelayBannerExpanded(content, relayBannerLastExpandedHeight);
  } else {
    rememberRelayBannerHeightIfValid(content);
    setRelayBannerCollapsed(content);
  }
  persistRelayBannerHeight(content);
  updateRelayBannerI18n();
}

window.addEventListener('DOMContentLoaded', () => {
  // 保存された状態を復元
  const savedState = vscode.getState();
  if (savedState) {
    messageHistory = savedState.messageHistory || [];
    // Migrate old string[] gallery format to GalleryEntry[] object format
    galleryImages = (savedState.galleryImages || []).map(item =>
      typeof item === 'string' ? { src: item } : item
    );
    currentTheme = savedState.currentTheme || 'fantasy';
    renderAllMessages();
    renderGallery();
    setTheme(currentTheme);
    if (savedState.draftText && freeInput) {
      freeInput.value = savedState.draftText;
      autoGrowFreeInput();
    }
    const noteEl = document.getElementById('authors-note-input');
    if (savedState.authorsNoteText && noteEl) {
      noteEl.value = savedState.authorsNoteText;
    }
    if (savedState.utteranceScope && typeof restoreUtteranceForm === 'function') {
      restoreUtteranceForm({ utteranceScope: savedState.utteranceScope, utteranceTarget: savedState.utteranceTarget || '' });
    }
    const summaryEl = document.getElementById('story-summary');
    if (typeof savedState.storySummary === 'string' && summaryEl) {
      summaryEl.value = savedState.storySummary;
    }
  }

  // extension に状態リクエスト
  vscode.postMessage({ type: 'requestState' });
  vscode.postMessage({ type: 'getRemotePlayStatus' });

  // 入力の変更時に状態を自動保存
  if (freeInput) {
    freeInput.addEventListener('input', saveState);
  }
  const noteEl = document.getElementById('authors-note-input');
  if (noteEl) {
    noteEl.addEventListener('input', saveState);
  }

  const sel = localeSelect();
  if (sel) {
    sel.addEventListener('change', () => {
      vscode.postMessage({ type: 'setLocale', locale: sel.value });
    });
  }

  const relayToggleBtn = document.getElementById('relay-toggle-btn');
  if (relayToggleBtn) {
    relayToggleBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'setAntigravityRelayMode', enabled: !window.antigravityRelayMode });
    });
    updateRelayToggleButton(!!window.antigravityRelayMode);
  }

  if (savedState && messageHistory.length > 0) {
    welcomeShown = true;
  }

  // ===== TTS (Voice Narration) Initialization =====
  const ttsToggleBtn = document.getElementById('tts-toggle-btn');
  const ttsMenu = document.getElementById('tts-menu');
  const ttsEnabledCb = document.getElementById('tts-enabled-cb');
  const ttsSpeedSlider = document.getElementById('tts-speed-slider');
  const ttsVolumeSlider = document.getElementById('tts-volume-slider');
  const ttsSpeedVal = document.getElementById('tts-speed-val');
  const ttsVolumeVal = document.getElementById('tts-volume-val');

  if (savedState) {
    ttsEnabled = savedState.ttsEnabled || false;
    ttsSpeed = typeof savedState.ttsSpeed === 'number' ? savedState.ttsSpeed : 1.0;
    ttsVolume = typeof savedState.ttsVolume === 'number' ? savedState.ttsVolume : 0.8;
  }

  if (ttsEnabledCb && ttsToggleBtn) {
    ttsEnabledCb.checked = ttsEnabled;
    ttsToggleBtn.classList.toggle('active', ttsEnabled);
  }
  if (ttsSpeedSlider && ttsSpeedVal) {
    ttsSpeedSlider.value = ttsSpeed;
    ttsSpeedVal.textContent = ttsSpeed.toFixed(1) + 'x';
  }
  if (ttsVolumeSlider && ttsVolumeVal) {
    ttsVolumeSlider.value = ttsVolume;
    ttsVolumeVal.textContent = Math.round(ttsVolume * 100) + '%';
  }

  if (ttsToggleBtn && ttsMenu) {
    ttsToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      ttsMenu.classList.toggle('hidden');
    });

    document.addEventListener('click', (e) => {
      if (!ttsMenu.classList.contains('hidden') && !ttsMenu.contains(e.target) && e.target !== ttsToggleBtn) {
        ttsMenu.classList.add('hidden');
      }
    });
  }

  if (ttsEnabledCb && ttsToggleBtn) {
    ttsEnabledCb.addEventListener('change', () => {
      ttsEnabled = ttsEnabledCb.checked;
      ttsToggleBtn.classList.toggle('active', ttsEnabled);
      if (!ttsEnabled) {
        window.speechSynthesis?.cancel();
      }
      saveState();
    });
  }

  if (ttsSpeedSlider && ttsSpeedVal) {
    ttsSpeedSlider.addEventListener('input', () => {
      ttsSpeed = parseFloat(ttsSpeedSlider.value);
      ttsSpeedVal.textContent = ttsSpeed.toFixed(1) + 'x';
      saveState();
    });
  }

  if (ttsVolumeSlider && ttsVolumeVal) {
    ttsVolumeSlider.addEventListener('input', () => {
      ttsVolume = parseFloat(ttsVolumeSlider.value);
      ttsVolumeVal.textContent = Math.round(ttsVolume * 100) + '%';
      saveState();
    });
  }

  // ===== Start Hub (空ワークスペース時の導線) =====
  initStartHub();
});

const START_HUB_PRESETS = {
  beginnerFantasy: '初心者向けの、危険度低めの牧歌的ファンタジー世界。',
  postApocalypse: '文明が崩壊した後のポストアポカリプス世界。生存と探索が中心。',
  cyberpunk: '巨大企業が支配するネオンきらめくサイバーパンク都市。',
  urbanFantasy: '現代日本を舞台にした、隠された異能・怪異が存在する世界。',
  freeform: ''
};

let selectedStartHubPreset = '';
let startHubForcedVisible = false;
let worldGenesisSetupData = null;
let worldGenesisPreviewSummary = null;
let worldGenesisPreviewAccepted = false;
let worldGenesisApplying = false;

function worldGenesisPresetOption(presetId, presetVersion) {
  return worldGenesisSetupData?.presets?.find((preset) => (
    preset.presetId === presetId && Number(preset.presetVersion) === Number(presetVersion)
  ));
}

function worldGenesisPresetLabel(presetId, presetVersion) {
  const preset = worldGenesisPresetOption(presetId, presetVersion);
  if (!preset) return T('webview.worldGenesis.unknownPreset');
  const translated = T(preset.labelKey);
  return translated === preset.labelKey ? preset.fallbackLabel : translated;
}

function updateWorldGenesisPresetDescription() {
  const select = document.getElementById('world-genesis-preset');
  const description = document.getElementById('world-genesis-preset-description');
  if (!select || !description) return;
  const option = select.selectedOptions?.[0];
  const preset = worldGenesisPresetOption(option?.dataset?.presetId, Number(option?.dataset?.presetVersion));
  if (!preset) {
    description.textContent = T('webview.worldGenesis.chooseAvailablePreset');
    return;
  }
  const translated = T(preset.descriptionKey);
  description.textContent = translated === preset.descriptionKey
    ? T('webview.worldGenesis.presetFallbackDescription')
    : translated;
}

function renderWorldGenesisPresetOptions(selectedId, selectedVersion) {
  const select = document.getElementById('world-genesis-preset');
  if (!select || !worldGenesisSetupData) return;
  const current = select.selectedOptions?.[0];
  const keepId = selectedId ?? current?.dataset?.presetId;
  const keepVersion = selectedVersion ?? Number(current?.dataset?.presetVersion);
  select.innerHTML = '';
  const empty = document.createElement('option');
  empty.value = '';
  empty.textContent = T('webview.worldGenesis.choosePreset');
  select.appendChild(empty);
  worldGenesisSetupData.presets.forEach((preset) => {
    const option = document.createElement('option');
    option.value = `${preset.presetId}@${preset.presetVersion}`;
    option.dataset.presetId = preset.presetId;
    option.dataset.presetVersion = String(preset.presetVersion);
    option.textContent = worldGenesisPresetLabel(preset.presetId, preset.presetVersion);
    option.selected = preset.presetId === keepId && Number(preset.presetVersion) === Number(keepVersion);
    select.appendChild(option);
  });
  updateWorldGenesisPresetDescription();
}

function setWorldGenesisWarning(warning) {
  const el = document.getElementById('world-genesis-warning');
  if (!el) return;
  if (!warning) {
    el.textContent = '';
    el.classList.add('hidden');
    return;
  }
  const key = `webview.worldGenesis.prefill.${warning}`;
  const translated = T(key);
  el.textContent = translated === key ? T('webview.worldGenesis.prefill.fallback') : translated;
  el.classList.remove('hidden');
}

function setWorldGenesisStatus(key, vars) {
  const el = document.getElementById('world-genesis-status');
  if (el) el.textContent = key ? T(key, vars) : '';
}

function invalidateWorldGenesisPreview() {
  worldGenesisPreviewAccepted = false;
  worldGenesisPreviewSummary = null;
  document.getElementById('world-genesis-next-actions')?.classList.add('hidden');
  const preview = document.getElementById('world-genesis-preview');
  const apply = document.getElementById('world-genesis-apply-btn');
  if (preview) preview.classList.add('hidden');
  if (apply) apply.disabled = true;
  if (!worldGenesisApplying) setWorldGenesisStatus('webview.worldGenesis.previewRequired');
}

function collectWorldGenesisDraft() {
  const preset = document.getElementById('world-genesis-preset')?.selectedOptions?.[0];
  return {
    experience: window.worldGenesisExperience.read(),
    presetId: preset?.dataset?.presetId || '',
    presetVersion: Number(preset?.dataset?.presetVersion),
    seed: document.getElementById('world-genesis-seed')?.value || '',
    regionCount: Number(document.getElementById('world-genesis-region-count')?.value),
    factionCount: Number(document.getElementById('world-genesis-faction-count')?.value),
    npcCount: Number(document.getElementById('world-genesis-npc-count')?.value),
    connectionDensity: document.getElementById('world-genesis-connection-density')?.value || '1',
  };
}

function syncWorldGenesisDensityLabel() {
  const slider = document.getElementById('world-genesis-connection-density');
  const output = document.getElementById('world-genesis-connection-density-value');
  if (!slider || !output) return;
  const value = Number(slider.value);
  output.textContent = Number.isFinite(value) ? `×${value.toFixed(2)}` : '×1.00';
}

function applyWorldGenesisInput(input) {
  if (!input) return;
  window.worldGenesisExperience.set(input.experience);
  renderWorldGenesisPresetOptions(input.presetId, input.presetVersion);
  const values = {
    'world-genesis-seed': input.seed,
    'world-genesis-region-count': input.regionCount,
    'world-genesis-faction-count': input.factionCount,
    'world-genesis-npc-count': input.npcCount,
    'world-genesis-connection-density': input.connectionDensity ?? '1',
  };
  Object.entries(values).forEach(([id, value]) => {
    const el = document.getElementById(id);
    if (el && value !== undefined) el.value = String(value);
  });
  syncWorldGenesisDensityLabel();
}

function applyWorldGenesisSetupMessage(msg) {
  window.worldGenesisExperience.init(invalidateWorldGenesisPreview, collectWorldGenesisDraft);
  window.worldGenesisExperience.updatePresets(msg.userPresets);
  worldGenesisSetupData = {
    presets: Array.isArray(msg.presets) ? msg.presets : [],
    prefill: msg.prefill || {},
  };
  applyWorldGenesisInput(msg.prefill);
  setWorldGenesisWarning(msg.prefill?.warning);
  invalidateWorldGenesisPreview();
  const current = document.getElementById('world-genesis-current-overview');
  current.classList.toggle('hidden', !msg.currentOverview);
  window.worldGenesisExperience.overview(msg.currentOverview, document.getElementById('world-genesis-current-map'));
}

function addWorldGenesisFact(container, value, labelKey) {
  const fact = document.createElement('div');
  fact.className = 'world-genesis-preview-fact';
  const strong = document.createElement('strong');
  strong.textContent = String(value);
  const label = document.createElement('span');
  label.textContent = T(labelKey);
  fact.append(strong, label);
  container.appendChild(fact);
}

function renderWorldGenesisPreview(summary) {
  if (!summary) return;
  const preview = document.getElementById('world-genesis-preview');
  const title = document.getElementById('world-genesis-preview-title');
  const preset = document.getElementById('world-genesis-preview-preset');
  const facts = document.getElementById('world-genesis-preview-facts');
  const composition = document.getElementById('world-genesis-preview-composition');
  const regions = document.getElementById('world-genesis-preview-regions');
  const warnings = document.getElementById('world-genesis-preview-warnings');
  const apply = document.getElementById('world-genesis-apply-btn');
  if (!preview || !title || !preset || !facts || !composition || !regions || !warnings || !apply) return;

  title.textContent = summary.worldName || T('webview.worldGenesis.unnamedWorld');
  preset.textContent = `${worldGenesisPresetLabel(summary.presetId, summary.presetVersion)} · v${summary.presetVersion}`;
  facts.innerHTML = '';
  addWorldGenesisFact(facts, summary.regionCount, 'webview.worldGenesis.regionCount');
  addWorldGenesisFact(facts, summary.locationCount, 'webview.worldGenesis.locationCount');
  addWorldGenesisFact(facts, summary.factionCount, 'webview.worldGenesis.factionCount');
  addWorldGenesisFact(facts, summary.npcCount, 'webview.worldGenesis.npcCount');
  const densityValue = Number(summary.connectionDensity);
  addWorldGenesisFact(
    facts,
    Number.isFinite(densityValue) ? `×${densityValue.toFixed(2)}` : String(summary.connectionDensity),
    'webview.worldGenesis.connectionDensity'
  );
  if (Number.isFinite(summary.routeCount)) {
    addWorldGenesisFact(facts, summary.routeCount, 'webview.worldGenesis.routeCount');
  }

  composition.innerHTML = '';
  (summary.regionComposition || []).forEach((entry) => {
    const chip = document.createElement('span');
    chip.textContent = `${T(`webview.worldGenesis.regionType.${entry.type}`)} × ${entry.count}`;
    composition.appendChild(chip);
  });
  regions.textContent = (summary.sampleRegionNames || []).join(' · ');
  window.worldGenesisExperience.overview(summary.overview, document.getElementById('world-genesis-overview'));
  if (Array.isArray(summary.warnings) && summary.warnings.length > 0) {
    warnings.textContent = `${T('webview.worldGenesis.validationWarnings')} ${summary.warnings.join(' / ')}`;
    warnings.classList.remove('hidden');
  } else {
    warnings.textContent = '';
    warnings.classList.add('hidden');
  }
  preview.classList.remove('hidden');
  apply.disabled = !worldGenesisPreviewAccepted || worldGenesisApplying;
  const current = document.getElementById('world-genesis-current-overview');
  if (current) current.open = false;
  preview.scrollIntoView({ block: 'nearest' });
}

function setWorldGenesisApplying(applying) {
  window.worldGenesisExperience.busy(applying);
  worldGenesisApplying = applying;
  [
    'world-genesis-preset', 'world-genesis-seed', 'world-genesis-region-count',
    'world-genesis-faction-count', 'world-genesis-npc-count', 'world-genesis-connection-density',
    'world-genesis-preview-btn',
    'world-genesis-reroll-btn', 'world-genesis-back-btn'
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.disabled = applying;
  });
  const apply = document.getElementById('world-genesis-apply-btn');
  const rerollPreview = document.getElementById('world-genesis-reroll-preview-btn');
  if (rerollPreview) rerollPreview.disabled = applying;
  if (apply) apply.disabled = applying || !worldGenesisPreviewAccepted;
}

function openWorldGenesisSetup() {
  const hub = document.getElementById('start-hub');
  const setup = document.getElementById('world-genesis-setup');
  if (!hub || !setup) return;
  hub.classList.add('world-genesis-open');
  setup.classList.remove('hidden');
  setWorldGenesisStatus('webview.worldGenesis.loading');
  vscode.postMessage({ type: 'requestWorldGenesisSetup' });
}

function closeWorldGenesisSetup() {
  document.getElementById('start-hub')?.classList.remove('world-genesis-open');
  document.getElementById('world-genesis-setup')?.classList.add('hidden');
  setWorldGenesisApplying(false);
}

function openStartHubHome() {
  if (messageHistory.length === 0) return;
  startHubForcedVisible = true;
  updateStartHubVisibility();
}

function resumeCurrentSession() {
  startHubForcedVisible = false;
  updateStartHubVisibility();
}

/** Empty state shows Start Hub by default; active sessions can also reopen it without clearing progress. */
function updateStartHubVisibility() {
  const hub = document.getElementById('start-hub');
  const homeBtn = document.getElementById('start-hub-home-btn');
  const resumeRow = document.getElementById('start-hub-resume-row');
  if (!hub || !chatLog) return;
  const hasHistory = messageHistory.length > 0;
  const showHub = !hasHistory || startHubForcedVisible;
  hub.classList.toggle('hidden', !showHub);
  chatLog.classList.toggle('hidden', showHub);
  if (homeBtn) {
    homeBtn.classList.toggle('hidden', !hasHistory || showHub);
  }
  if (resumeRow) {
    resumeRow.classList.toggle('hidden', !hasHistory || !showHub);
  }
}

function applyExperienceProfile(profile) {
  experienceProfile = profile === 'parlor' || profile === 'inworld' ? profile : 'campaign';
  document.body.classList.toggle('profile-parlor', experienceProfile === 'parlor');
  document.body.classList.toggle('profile-inworld', experienceProfile === 'inworld');
  document.body.classList.toggle('profile-campaign', experienceProfile === 'campaign');
  if (typeof window.setParlorSettingsPanelAvailability === 'function') {
    window.setParlorSettingsPanelAvailability(experienceProfile === 'parlor');
  }
  if (typeof window.syncStatusTabsForExperienceProfile === 'function') {
    window.syncStatusTabsForExperienceProfile(experienceProfile);
  }
  const profileBtn = document.getElementById('experience-profile-btn');
  if (profileBtn) {
    profileBtn.textContent = experienceProfile === 'parlor' ? '🎭' : (experienceProfile === 'inworld' ? '🌐' : '⚔️');
    profileBtn.title = experienceProfile === 'parlor'
      ? (T('webview.parlor.modeLabel') || 'Parlor')
      : (experienceProfile === 'inworld'
        ? (T('webview.inWorld.modeLabel') || 'In-World Chat')
        : (T('webview.campaign.modeLabel') || 'Campaign'));
  }
}

function applyParlorSession(msg) {
  if (!Array.isArray(msg.entries)) return;
  // A user-message update arrives before the model finishes. Keep the existing
  // loading node (including its cancel handler and timer) until gmEnd arrives.
  const loading = document.getElementById('gm-loading');
  startHubForcedVisible = false;
  messageHistory = msg.entries.map((e) => ({
    id: e.id,
    role: e.role,
    sender: e.sender,
    content: e.content,
  }));
  chatLog.innerHTML = '';
  messageHistory.forEach((entry) => renderMessage(entry));
  if (loading) chatLog.appendChild(loading);
  updateStartHubVisibility();
  saveState();
}

function initStartHub() {
  const parlorBtn = document.getElementById('start-hub-parlor-btn');
  const inWorldBtn = document.getElementById('start-hub-inworld-btn');
  const demoBtn = document.getElementById('start-hub-demo-btn');
  const tradingDemoBtn = document.getElementById('start-hub-trading-demo-btn');
  const mapDemoBtn = document.getElementById('start-hub-map-demo-btn');
  const debugBtn = document.getElementById('start-hub-debug-btn');
  const scavengerDemoBtn = document.getElementById('start-hub-scavenger-demo-btn');
  const quickBtn = document.getElementById('start-hub-quick-btn');
  const interviewBtn = document.getElementById('start-hub-interview-btn');
  const worldGenesisBtn = document.getElementById('start-hub-world-genesis-btn');
  const presetsWrap = document.getElementById('start-hub-presets');
  const charNewBtn = document.getElementById('start-hub-char-new-btn');
  const charImportBtn = document.getElementById('start-hub-char-import-btn');
  const homeBtn = document.getElementById('start-hub-home-btn');
  const resumeBtn = document.getElementById('start-hub-resume-btn');
  const worldGenesisBackBtn = document.getElementById('world-genesis-back-btn');
  const worldGenesisPreset = document.getElementById('world-genesis-preset');
  const worldGenesisPreviewBtn = document.getElementById('world-genesis-preview-btn');
  const worldGenesisRerollBtn = document.getElementById('world-genesis-reroll-btn');
  const worldGenesisApplyBtn = document.getElementById('world-genesis-apply-btn');

  if (homeBtn) {
    homeBtn.addEventListener('click', () => {
      openStartHubHome();
    });
  }

  if (resumeBtn) {
    resumeBtn.addEventListener('click', () => {
      resumeCurrentSession();
    });
  }

  const heroCta = document.getElementById('genesis-hero-cta');
  if (heroCta) {
    heroCta.addEventListener('click', openWorldGenesisSetup);
  }
  if (worldGenesisBtn) {
    worldGenesisBtn.addEventListener('click', openWorldGenesisSetup);
  }
  if (worldGenesisBackBtn) {
    worldGenesisBackBtn.addEventListener('click', closeWorldGenesisSetup);
  }
  document.getElementById('world-genesis-create-player-btn')?.addEventListener('click', () => {
    closeWorldGenesisSetup();
    resumeCurrentSession();
    window.openCharacterCreator?.({ controlledBy: 'player' });
  });
  document.getElementById('world-genesis-continue-btn')?.addEventListener('click', () => {
    closeWorldGenesisSetup();
    resumeCurrentSession();
  });
  if (worldGenesisPreset) {
    worldGenesisPreset.addEventListener('change', () => {
      updateWorldGenesisPresetDescription();
      invalidateWorldGenesisPreview();
    });
  }
  ['world-genesis-seed', 'world-genesis-region-count', 'world-genesis-faction-count', 'world-genesis-npc-count']
    .forEach((id) => document.getElementById(id)?.addEventListener('input', invalidateWorldGenesisPreview));
  document.getElementById('world-genesis-connection-density')?.addEventListener('input', () => {
    syncWorldGenesisDensityLabel();
    invalidateWorldGenesisPreview();
  });
  if (worldGenesisPreviewBtn) {
    worldGenesisPreviewBtn.addEventListener('click', () => {
      invalidateWorldGenesisPreview();
      setWorldGenesisStatus('webview.worldGenesis.previewing');
      setWorldGenesisApplying(true);
      vscode.postMessage({ type: 'previewWorldGenesis', ...collectWorldGenesisDraft() });
    });
  }
  if (worldGenesisRerollBtn) {
    document.getElementById('world-genesis-reroll-preview-btn')?.addEventListener('click', () => worldGenesisRerollBtn.click());
    worldGenesisRerollBtn.addEventListener('click', () => {
      invalidateWorldGenesisPreview();
      setWorldGenesisStatus('webview.worldGenesis.rerolling');
      setWorldGenesisApplying(true);
      vscode.postMessage({ type: 'rerollWorldGenesis', ...collectWorldGenesisDraft() });
    });
  }
  if (worldGenesisApplyBtn) {
    worldGenesisApplyBtn.addEventListener('click', () => {
      if (!worldGenesisPreviewAccepted || worldGenesisApplying) return;
      setWorldGenesisApplying(true);
      vscode.postMessage({ type: 'applyWorldGenesis', ...collectWorldGenesisDraft() });
    });
  }

  if (parlorBtn) {
    parlorBtn.addEventListener('click', () => {
      resumeCurrentSession();
      if (!parlorHasCharacter) {
        vscode.postMessage({ type: 'importTavernCard' });
        return;
      }
      vscode.postMessage({ type: 'startParlor' });
    });
  }

  if (inWorldBtn) {
    inWorldBtn.addEventListener('click', () => {
      resumeCurrentSession();
      if (!parlorHasCharacter) {
        vscode.postMessage({ type: 'importTavernCard' });
        return;
      }
      vscode.postMessage({ type: 'startInWorld' });
    });
  }

  const profileBtn = document.getElementById('experience-profile-btn');
  if (profileBtn) {
    profileBtn.addEventListener('click', () => {
      if (document.getElementById('gm-loading')) {
        return;
      }
      const next = experienceProfile === 'campaign'
        ? 'parlor'
        : (experienceProfile === 'parlor' ? 'inworld' : 'campaign');
      if ((next === 'parlor' || next === 'inworld') && !parlorHasCharacter) {
        vscode.postMessage({ type: 'importTavernCard' });
        return;
      }
      vscode.postMessage({ type: 'switchExperienceProfile', profile: next });
    });
  }

  if (demoBtn) {
    demoBtn.addEventListener('click', () => {
      resumeCurrentSession();
      vscode.postMessage({ type: 'loadBundledScenario', sampleId: 'harbor-mist' });
    });
  }
  if (tradingDemoBtn) {
    tradingDemoBtn.addEventListener('click', () => {
      resumeCurrentSession();
      vscode.postMessage({ type: 'loadBundledScenario', sampleId: 'trade-routes' });
    });
  }
  if (mapDemoBtn) {
    mapDemoBtn.addEventListener('click', () => {
      resumeCurrentSession();
      vscode.postMessage({ type: 'loadBundledScenario', sampleId: 'lost-catacombs' });
    });
  }
  if (debugBtn) {
    debugBtn.addEventListener('click', () => {
      resumeCurrentSession();
      vscode.postMessage({ type: 'loadBundledScenario', sampleId: 'debug-sandbox' });
    });
  }
  if (scavengerDemoBtn) {
    scavengerDemoBtn.addEventListener('click', () => {
      resumeCurrentSession();
      vscode.postMessage({ type: 'loadBundledScenario', sampleId: 'scrapbound-settlement' });
    });
  }

  if (presetsWrap) {
    presetsWrap.querySelectorAll('.start-hub-preset-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const key = chip.dataset.preset || '';
        const alreadyActive = chip.classList.contains('active');
        presetsWrap.querySelectorAll('.start-hub-preset-chip').forEach((c) => c.classList.remove('active'));
        if (alreadyActive) {
          selectedStartHubPreset = '';
        } else {
          chip.classList.add('active');
          selectedStartHubPreset = key;
        }
      });
    });
  }

  if (quickBtn) {
    quickBtn.addEventListener('click', () => {
      resumeCurrentSession();
      const presetText = START_HUB_PRESETS[selectedStartHubPreset] || '';
      const promptField = document.getElementById('quickstart-prompt');
      if (promptField && presetText) {
        promptField.value = presetText;
      }
      window.LoreRelay?.openQuickstart?.();
    });
  }

  if (interviewBtn) {
    interviewBtn.addEventListener('click', () => {
      if (isInputLocked()) return;
      resumeCurrentSession();
      const presetText = START_HUB_PRESETS[selectedStartHubPreset] || '';
      const template = presetText
        ? T('webview.startHub.interviewTemplateWithPreset', { preset: presetText })
        : T('webview.startHub.interviewTemplate');
      const selectedChip = presetsWrap?.querySelector('.start-hub-preset-chip.active');
      const presetLabel = selectedChip?.textContent?.trim() || '';
      const presentationText = presetLabel
        ? T('webview.startHub.interviewRequestWithPreset', { preset: presetLabel })
        : T('webview.startHub.interviewRequest');
      const entryId = pushOptimisticPlayerEntry(presentationText);
      vscode.postMessage({ type: 'freeInput', text: template, presentationText, entryId });
      scrollToBottom();
      saveState();
      showGmLoading();
    });
  }

  if (charNewBtn) {
    charNewBtn.addEventListener('click', () => {
      window.openCharacterCreator?.({ controlledBy: 'player' });
    });
  }

  if (charImportBtn) {
    charImportBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'importTavernCard' });
    });
  }

  updateStartHubVisibility();
}

// ===== Extension → Webview メッセージ受信 =====
window.addEventListener('message', (event) => {
  const msg = event.data;
  if (msg.type === 'gameStateUpdate') {
    if (!shouldApplyGameStateUpdate(msg)) {
      return;
    }
    if (msg.state) {
      applyGameState(msg.state, msg.fullHistory);
    }
  } else if (msg.type === 'imageGenStart') {
    showImageLoading();
  } else if (msg.type === 'imageGenEnd') {
    hideImageLoading(msg.success);
  } else if (msg.type === 'mediaTrigger') {
    if (msg.bgm) { playBgmById(msg.bgm); }
    else if (msg.mood) { playBgmByMood(msg.mood); }
    if (msg.sfx) {
      const ids = Array.isArray(msg.sfx) ? msg.sfx : [msg.sfx];
      ids.forEach((id) => playSfx(id));
    }
  } else if (msg.type === 'turnResult') {
    if (window.antigravityRelayMode) {
      hideGmLoading(true);
    }
    setBgmManifest(msg.tracks, msg.defaultVolume, msg.enabled);
  } else if (msg.type === 'sfxManifest') {
    setSfxManifest(msg.sounds, msg.defaultVolume, msg.enabled);
  } else if (msg.type === 'consistencyWarning') {
    showConsistencyWarning(msg.warnings);
  } else if (msg.type === 'utteranceRejected') {
    if (typeof hideGmLoading === 'function') hideGmLoading(true);
    if (freeInput && !freeInput.value) freeInput.value = msg.text || '';
    const note = document.getElementById('authors-note-input');
    if (note && !note.value) note.value = msg.authorsNote || '';
    if (typeof restoreUtteranceForm === 'function') {
      restoreUtteranceForm({ utteranceScope: msg.utteranceScope || 'whisper', utteranceTarget: msg.utteranceTarget || '' });
    }
    if (typeof autoGrowFreeInput === 'function') autoGrowFreeInput();
    addSystemMessage(T('webview.utterance.whisperNeedsTarget'));
    if (typeof saveState === 'function') saveState();
  } else if (msg.type === 'gmStart' || msg.type === 'grokStart') {
    showGmLoading();
  } else if (msg.type === 'gmEnd' || msg.type === 'grokEnd') {
    // Cancellation is an intentional player action, not a bridge failure.
    // Unlock the controls without adding the generic failure row.
    hideGmLoading(msg.canceled ? true : msg.success);
    if (msg.canceled) {
      if (window.gmPendingInput && freeInput && !freeInput.value) {
        freeInput.value = window.gmPendingInput.text;
        const note = document.getElementById('authors-note-input');
        if (note && !note.value) note.value = window.gmPendingInput.authorsNote;
        if (typeof restoreUtteranceForm === 'function') restoreUtteranceForm(window.gmPendingInput);
        autoGrowFreeInput();
        saveState();
      }
      addSystemMessage(T('webview.gm.canceled'));
    }
    window.gmPendingInput = undefined;
  } else if (msg.type === 'playerInputBusy') {
    // A duplicate gameplay message must not unlock the accepted request.
    // A competing non-gameplay mutation rejection clears this attempt's row.
    if (msg.owner?.actionKind !== 'gameplay_request') {
      hideGmLoading(true);
    }
  } else if (msg.type === 'relayModeStatus') {
    window.antigravityRelayMode = msg.antigravityRelayMode;
    updateRelayToggleButton(window.antigravityRelayMode);
    const sBtn = document.getElementById('send-btn');
    if (sBtn) {
      sBtn.textContent = window.antigravityRelayMode ? T('webview.relay.button.prepare') : T('webview.button.send');
    }
    
    // Role clarification / suppression
    let relayBanner = document.getElementById('relay-mode-banner');
    if (window.antigravityRelayMode) {
      document.body.classList.add('relay-mode-active');
      if (!relayBanner) {
        relayBanner = document.createElement('div');
        relayBanner.id = 'relay-mode-banner';

        // Always-visible header: active-label + explicit collapse/expand
        // control. This is what a persisted collapsed banner renders as, so
        // it is never a blank/near-invisible region (HUMAN-SMOKE-RELAY-BANNER-RECOVERY-001).
        const bannerHeader = document.createElement('div');
        bannerHeader.id = 'relay-banner-header';

        const bannerHeaderLabel = document.createElement('span');
        bannerHeaderLabel.id = 'relay-banner-header-label';
        bannerHeader.appendChild(bannerHeaderLabel);

        const bannerToggleBtn = document.createElement('button');
        bannerToggleBtn.type = 'button';
        bannerToggleBtn.id = 'relay-banner-toggle-btn';
        bannerToggleBtn.setAttribute('aria-controls', 'relay-mode-banner-content');
        bannerToggleBtn.addEventListener('click', () => {
          toggleRelayBannerCollapsed();
        });
        bannerToggleBtn.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
            e.preventDefault();
            toggleRelayBannerCollapsed();
          }
        });
        bannerHeader.appendChild(bannerToggleBtn);

        relayBanner.appendChild(bannerHeader);

        const bannerContent = document.createElement('div');
        bannerContent.id = 'relay-mode-banner-content';

        const bannerText = document.createElement('div');
        bannerText.textContent = T('webview.relay.banner.active');
        const bannerStatus = document.createElement('div');
        bannerStatus.setAttribute('data-relay-status', 'true');
        bannerStatus.className = 'relay-mode-status';

        bannerContent.appendChild(bannerText);
        bannerContent.appendChild(bannerStatus);
        relayBanner.appendChild(bannerContent);

        const bannerSash = document.createElement('div');
        bannerSash.id = 'relay-banner-sash';
        bannerSash.addEventListener('mousedown', (e) => {
          isResizingBanner = true;
          bannerStartY = e.clientY;
          const content = document.getElementById('relay-mode-banner-content');
          bannerStartHeight = relayBannerCollapsedInDom(content) ? 0 : content.getBoundingClientRect().height;
          bannerSash.classList.add('dragging');
          document.body.style.cursor = 'row-resize';
          document.body.style.userSelect = 'none';
        });

        // Retained as a secondary shortcut alongside the explicit header
        // control (double-click is no longer the only discoverable recovery
        // path -- HUMAN-SMOKE-RELAY-BANNER-RECOVERY-001).
        bannerSash.addEventListener('dblclick', () => {
          const content = document.getElementById('relay-mode-banner-content');
          if (content) {
            setRelayBannerExpanded(content, null);
            localStorage.removeItem(RELAY_BANNER_STORAGE_KEY);
            relayBannerLastExpandedHeight = null;
            updateRelayBannerI18n();
          }
        });

        relayBanner.appendChild(bannerSash);

        document.body.insertBefore(relayBanner, document.body.firstChild);

        applyRelayBannerPreference(bannerContent);
        updateRelayBannerI18n();
      }
    } else {
      document.body.classList.remove('relay-mode-active');
      if (relayBanner) {
        relayBanner.remove();
      }
    }
    if (!window.antigravityRelayMode) {
      const loading = document.getElementById('gm-loading');
      if (loading && loading.classList && loading.classList.contains('relay-waiting')) {
        hideGmLoading(true);
      }
      if (typeof setRelayUiState === 'function') {
        setRelayUiState('idle');
      }
    } else if (typeof setRelayUiState === 'function') {
      setRelayUiState(relayUiState === 'pending' ? 'pending' : 'idle');
    }

    const controlsToHide = [
      'img-btn', 'mic-btn', 'undo-btn', 'regen-btn',
      'qr-undo', 'qr-retry', 'experience-profile-btn', 'parlor-settings-btn'
    ];
    controlsToHide.forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.style.display = window.antigravityRelayMode ? 'none' : '';
      }
    });

  } else if (msg.type === 'relayWaitingStateStart') {
    if (typeof showRelayWaitingState === 'function') {
      showRelayWaitingState();
    }
  } else if (msg.type === 'relayWaitingStateDone') {
    if (typeof hideGmLoading === 'function') {
      hideGmLoading(true);
    }
    if (typeof setRelayUiState === 'function') {
      setRelayUiState('idle');
    }
  } else if (msg.type === 'relayWaitingStateError') {
    if (typeof showRelayWaitingError === 'function') {
      showRelayWaitingError(msg.reason);
    } else {
      hideGmLoading(false);
    }
  } else if (msg.type === 'oocMessage') {
    const oocTab = document.querySelector('#status-tabs .tab-btn[data-target="pane-ooc"]');
    if (oocTab && oocTab.classList.contains('hidden')) {
      oocTab.classList.remove('hidden');
      window.LoreRelayShell?.sync();
    }
    const oocLog = document.getElementById('ooc-log');
    if (oocLog) {
      const emptyEl = oocLog.querySelector('.empty-text');
      if (emptyEl) emptyEl.style.display = 'none';
      const div = document.createElement('div');
      div.className = 'ooc-entry';
      div.style.marginBottom = '8px';
      div.style.paddingBottom = '8px';
      div.style.borderBottom = '1px solid var(--vscode-panel-border)';
      div.textContent = msg.text;
      oocLog.appendChild(div);
      oocLog.scrollTop = oocLog.scrollHeight;
    }
  } else if (msg.type === 'characterList') {
    parlorHasCharacter = Array.isArray(msg.characters) && msg.characters.length > 0;
    const parlorHubBtn = document.getElementById('start-hub-parlor-btn');
    const inWorldHubBtn = document.getElementById('start-hub-inworld-btn');
    if (parlorHubBtn) {
      parlorHubBtn.disabled = !parlorHasCharacter;
      parlorHubBtn.classList.toggle('start-hub-btn-disabled', !parlorHasCharacter);
    }
    if (inWorldHubBtn) {
      inWorldHubBtn.disabled = !parlorHasCharacter;
      inWorldHubBtn.classList.toggle('start-hub-btn-disabled', !parlorHasCharacter);
    }
    updateCharacterList(msg.characters, msg.activeCharacterId, msg.partyIds);
  } else if (msg.type === 'summaryUpdated') {
    if (msg.summary !== undefined) {
      document.getElementById('story-summary').value = msg.summary || '';
    }
    resetSummarizeButton();
  } else if (msg.type === 'sagaArchived') {
    resetArchiveButton();
    hideArchiveSuggest();
  } else if (msg.type === 'archiveSuggest') {
    showArchiveSuggest(msg.count, msg.threshold, msg.tier);
  } else if (msg.type === 'checkpointList') {
    checkpointMetas = msg.checkpoints || [];
    rewindTargets = msg.rewindTargets || [];
    renderCheckpointUi();
  } else if (msg.type === 'updateEntry') {
    applyEntryPatch(msg.entry);
  } else if (msg.type === 'entryEdited') {
    const msgDiv = document.getElementById(`msg-${msg.id}`);
    if (msgDiv) {
      const bodyEl = msgDiv.querySelector('.msg-body');
      if (bodyEl) {
        bodyEl.textContent = msg.content;
        if (msgDiv.classList.contains('gm')) { bodyEl.innerHTML = markSpokenLines(bodyEl.innerHTML); }
      }
    }
    const entry = messageHistory.find((m) => m.id === msg.id);
    if (entry) { applyEntryEdit(entry, msg.content); }
    saveState();
  } else if (msg.type === 'entryExcludeToggled') {
    const msgDiv = document.getElementById(`msg-${msg.id}`);
    if (msgDiv) {
      msgDiv.classList.toggle('excluded', !!msg.excluded);
      const excludeBtn = msgDiv.querySelector('.msg-action-btn[data-action="exclude"]');
      if (excludeBtn) { excludeBtn.classList.toggle('active', !!msg.excluded); }
    }
    const entry = messageHistory.find((m) => m.id === msg.id);
    if (entry) { entry.excludedFromPrompt = !!msg.excluded; }
    saveState();
  } else if (msg.type === 'vlmAnalysisComplete') {
    if (typeof msg.imagePath === 'string' && typeof msg.description === 'string') {
      const idx = findGalleryIndexByImagePath(msg.imagePath);
      if (idx >= 0) {
        galleryImages[idx] = { ...galleryImages[idx], description: msg.description };
        renderGallery();
        saveState();
      }
    }
  } else if (msg.type === 'vlmAnalysisFailed') {
    if (typeof msg.imagePath === 'string') {
      const idx = findGalleryIndexByImagePath(msg.imagePath);
      if (idx >= 0) {
        renderGallery();
      }
    }
  } else if (msg.type === 'imageGenConfig') {
    applyImageGenConfigForm(msg.config || {}, msg);
  } else if (msg.type === 'imageGenModelSuggestions') {
    renderImageGenSuggestions(msg);
  } else if (msg.type === 'remotePlayStatus') {
    updateRemotePlayButton(msg.status);
  } else if (msg.type === 'playerInputReused') {
    if (dropReusedPlayerInput(msg.entryId, msg.reuseId)) saveState();
  } else if (msg.type === 'remoteInput') {
    if (typeof msg.text === 'string' && msg.text.trim()) {
      const content = msg.text.trim();
      const decision = decideUnansweredPlayerInput(messageHistory, { content });
      if (decision.append) {
        const entry = {
          id: `user-remote-${Date.now()}`,
          role: 'user',
          content,
          sender: T('webview.sender.player')
        };
        messageHistory.push(entry);
        renderMessage(entry);
        scrollToBottom();
        saveState();
      }
    }
  } else if (msg.type === 'experienceProfile') {
    parlorHasCharacter = !!msg.hasCharacter;
    applyExperienceProfile(msg.profile || 'campaign');
    const parlorHubBtn = document.getElementById('start-hub-parlor-btn');
    const inWorldHubBtn = document.getElementById('start-hub-inworld-btn');
    if (parlorHubBtn) {
      parlorHubBtn.disabled = !parlorHasCharacter;
      parlorHubBtn.classList.toggle('start-hub-btn-disabled', !parlorHasCharacter);
    }
    if (inWorldHubBtn) {
      inWorldHubBtn.disabled = !parlorHasCharacter;
      inWorldHubBtn.classList.toggle('start-hub-btn-disabled', !parlorHasCharacter);
    }
  } else if (msg.type === 'parlorSessionUpdate') {
    applyExperienceProfile(msg.profile || 'parlor');
    applyParlorSession(msg);
  } else if (msg.type === 'worldGenesisUserPresets') {
    window.worldGenesisExperience.updatePresets(msg.presets);
    setWorldGenesisStatus('webview.worldGenesis.presetSaved');
  } else if (msg.type === 'worldGenesisSetup') {
    applyWorldGenesisSetupMessage(msg);
  } else if (msg.type === 'worldGenesisPreview') {
    applyWorldGenesisInput(msg.input);
    worldGenesisPreviewSummary = msg.summary || null;
    worldGenesisPreviewAccepted = !!worldGenesisPreviewSummary;
    setWorldGenesisApplying(false);
    renderWorldGenesisPreview(worldGenesisPreviewSummary);
    setWorldGenesisStatus('webview.worldGenesis.previewReady');
  } else if (msg.type === 'worldGenesisError') {
    setWorldGenesisApplying(false);
    invalidateWorldGenesisPreview();
    const key = `webview.worldGenesis.error.${msg.reason || 'unknown'}`;
    const translated = T(key);
    setWorldGenesisStatus(translated === key ? 'webview.worldGenesis.error.unknown' : key);
  } else if (msg.type === 'worldGenesisApplyStart') {
    setWorldGenesisApplying(true);
    setWorldGenesisStatus('webview.worldGenesis.applying');
  } else if (msg.type === 'worldGenesisApplyEnd') {
    setWorldGenesisApplying(false);
    if (msg.status === 'applied') {
      worldGenesisPreviewAccepted = false;
      const apply = document.getElementById('world-genesis-apply-btn');
      if (apply) apply.disabled = true;
      setWorldGenesisStatus('webview.worldGenesis.applied', { worldName: msg.worldName || '' });
      document.getElementById('world-genesis-next-actions')?.classList.remove('hidden');
    } else if (msg.status === 'canceled') {
      setWorldGenesisStatus('webview.worldGenesis.canceled');
    } else {
      setWorldGenesisStatus('webview.worldGenesis.error.applyFailed');
    }
  } else if (msg.type === 'localeBundle') {
    i18nStrings = msg.strings || {};
    currentLocale = msg.locale || 'en';
    const sel = localeSelect();
    if (sel && sel.value !== currentLocale) {
      sel.value = currentLocale;
    }
    applyI18n();
    if (currentCharacters.length > 0 || activeCharId) {
      updateCharacterList(currentCharacters, activeCharId, currentPartyIds);
    }
    // Re-render dynamic UI that depends on translations
    renderAllMessages();
    renderGallery();
    renderCheckpointUi();
    if (typeof updateEffectsTierButton === 'function') { updateEffectsTierButton(); }
    // Relay toggle/send-btn text is set programmatically (not data-i18n) so it
    // survives a locale switch mid-session instead of staying in the old language.
    updateRelayToggleButton(window.antigravityRelayMode);
    const sBtnLocale = document.getElementById('send-btn');
    if (sBtnLocale) {
      sBtnLocale.textContent = window.antigravityRelayMode ? T('webview.relay.button.prepare') : T('webview.button.send');
    }
    updateRelayBannerI18n();
    renderWorldGenesisPresetOptions();
    updateWorldGenesisPresetDescription();
    renderWorldGenesisPreview(worldGenesisPreviewSummary);
    if (!welcomeShown && messageHistory.length === 0) {
      welcomeShown = true;
    }
    updateStartHubVisibility();
  }
});

// ===== Resizer (wide mode only; clamp shared with LoreRelayResponsive) =====
function clampStatusPaneWidth(value) {
  const vw = (typeof window !== 'undefined' && Number.isFinite(window.innerWidth)) ? window.innerWidth : 1200;
  if (window.LoreRelayResponsive && typeof window.LoreRelayResponsive.clampSidebarWidth === 'function') {
    return window.LoreRelayResponsive.clampSidebarWidth(value, vw);
  }
  const width = Number(value);
  if (!Number.isFinite(width) || width <= 0) return 320;
  const max = Math.min(Math.floor(vw * 0.42), 800);
  return Math.max(280, Math.min(max, Math.round(width)));
}

window.addEventListener('DOMContentLoaded', () => {
  const resizer = document.getElementById('resizer');
  const statusArea = document.getElementById('status-area');
  if (!resizer || !statusArea) return;

  const savedWidth = localStorage.getItem('lorerelay.statusWidth');
  if (savedWidth !== null) {
    statusArea.style.setProperty('--status-width', `${clampStatusPaneWidth(savedWidth)}px`);
  }

  let isResizing = false;
  let startX = 0;
  let startWidth = 0;

  resizer.addEventListener('mousedown', (e) => {
    // Drawer modes disable the resizer; do not begin a drag or persist width.
    if (window.LoreRelayResponsive && typeof window.LoreRelayResponsive.isResizerEnabled === 'function'
      && !window.LoreRelayResponsive.isResizerEnabled()) {
      return;
    }
    isResizing = true;
    startX = e.clientX;
    startWidth = statusArea.getBoundingClientRect().width;
    resizer.classList.add('dragging');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  });

  window.addEventListener('mousemove', (e) => {
    if (isResizing) {
      if (window.LoreRelayResponsive && typeof window.LoreRelayResponsive.isResizerEnabled === 'function'
        && !window.LoreRelayResponsive.isResizerEnabled()) {
        return;
      }
      const diff = startX - e.clientX;
      let newWidth = startWidth + diff;
      newWidth = clampStatusPaneWidth(newWidth);
      statusArea.style.setProperty('--status-width', `${newWidth}px`);
    }

    if (isResizingBanner) {
      const content = document.getElementById('relay-mode-banner-content');
      if (content) {
        const diff = e.clientY - bannerStartY;
        let newHeight = bannerStartHeight + diff;

        const maxH = relayBannerViewportMax();
        if (newHeight > maxH) newHeight = maxH;

        const wasCollapsed = relayBannerCollapsedInDom(content);
        if (newHeight < RELAY_BANNER_COLLAPSE_THRESHOLD) {
          // Dragging below the threshold still collapses the banner, but it
          // immediately shows the explicit recovery strip rather than a
          // near-invisible sliver (HUMAN-SMOKE-RELAY-BANNER-RECOVERY-001).
          if (!wasCollapsed) { rememberRelayBannerHeightIfValid(content); }
          setRelayBannerCollapsed(content);
        } else {
          setRelayBannerExpanded(content, newHeight);
        }
        if (wasCollapsed !== relayBannerCollapsedInDom(content)) {
          updateRelayBannerI18n();
        }
      }
    }
  });

  window.addEventListener('mouseup', () => {
    if (isResizing) {
      isResizing = false;
      resizer.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      // Only persist while wide mode remains active (drawer drag must not write).
      if (!window.LoreRelayResponsive || window.LoreRelayResponsive.isResizerEnabled()) {
        if (window.LoreRelayResponsive && typeof window.LoreRelayResponsive.persistWidthFromElement === 'function') {
          window.LoreRelayResponsive.persistWidthFromElement();
        } else {
          const finalWidth = clampStatusPaneWidth(statusArea.getBoundingClientRect().width);
          localStorage.setItem('lorerelay.statusWidth', finalWidth);
        }
      }
    }

    if (isResizingBanner) {
      isResizingBanner = false;
      const sash = document.getElementById('relay-banner-sash');
      if (sash) sash.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';

      const content = document.getElementById('relay-mode-banner-content');
      if (content) {
        persistRelayBannerHeight(content);
        updateRelayBannerI18n();
      }
    }
  });
});
