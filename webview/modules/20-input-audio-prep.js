// ===== 自由入力 =====
sendBtn.addEventListener('click', sendFreeInput);
freeInput.addEventListener('keydown', (e) => {
  // Ctrl/Cmd+Enter sends; plain Enter (and Shift+Enter) inserts a newline instead --
  // avoids accidentally sending on a plain Enter meant to start a new line.
  // The Send button next to the field still sends on a single click either way.
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    sendFreeInput();
  }
});
freeInput.addEventListener('input', autoGrowFreeInput);

const undoBtn = document.getElementById('undo-btn');
if (undoBtn) {
  undoBtn.addEventListener('click', () => {
    window.speechSynthesis?.cancel();
    vscode.postMessage({ type: 'undoLastTurn' });
  });
}

const regenBtn = document.getElementById('regen-btn');
if (regenBtn) {
  regenBtn.addEventListener('click', () => {
    if (isInputLocked()) return;
    window.speechSynthesis?.cancel();
    vscode.postMessage({ type: 'regenerateLastTurn' });
  });
}

const checkpointSaveBtn = document.getElementById('checkpoint-save-btn');
if (checkpointSaveBtn) {
  checkpointSaveBtn.addEventListener('click', () => {
    // Label input happens extension-side (native input box); webview prompt()
    // is silently blocked by the VS Code webview iframe sandbox.
    vscode.postMessage({ type: 'saveCheckpoint' });
  });
}

const rewindBtn = document.getElementById('rewind-btn');
const rewindSelect = document.getElementById('rewind-select');
if (rewindBtn && rewindSelect) {
  rewindBtn.addEventListener('click', () => {
    const entryId = rewindSelect.value;
    if (!entryId) return;
    window.speechSynthesis?.cancel();
    // Confirmation happens extension-side (native modal); webview confirm()
    // is silently blocked by the VS Code webview iframe sandbox.
    vscode.postMessage({ type: 'restoreToTurn', entryId });
  });
}

function renderCheckpointUi() {
  const list = document.getElementById('checkpoint-list');
  const empty = document.getElementById('checkpoint-empty');
  const select = document.getElementById('rewind-select');
  if (!list || !empty || !select) return;

  list.innerHTML = '';
  if (checkpointMetas.length === 0) {
    empty.style.display = 'block';
  } else {
    empty.style.display = 'none';
    for (const cp of checkpointMetas) {
      const li = document.createElement('li');
      li.className = 'checkpoint-item';
      const label = document.createElement('span');
      label.className = 'checkpoint-label';
      label.textContent = `${cp.label} — ${cp.turnLabel}`;
      const restoreBtn = document.createElement('button');
      restoreBtn.textContent = T('webview.checkpoint.restore');
      restoreBtn.addEventListener('click', () => {
        vscode.postMessage({ type: 'restoreCheckpoint', checkpointId: cp.id });
      });
      const delBtn = document.createElement('button');
      delBtn.textContent = T('webview.checkpoint.delete');
      delBtn.className = 'checkpoint-delete';
      delBtn.addEventListener('click', () => {
        vscode.postMessage({ type: 'deleteCheckpoint', checkpointId: cp.id });
      });
      li.appendChild(label);
      li.appendChild(restoreBtn);
      li.appendChild(delBtn);
      list.appendChild(li);
    }
  }

  const current = select.value;
  select.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = T('webview.checkpoint.rewind');
  select.appendChild(placeholder);
  for (const t of rewindTargets) {
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = t.label;
    select.appendChild(opt);
  }
  if (current && [...select.options].some((o) => o.value === current)) {
    select.value = current;
  }
}

// ===== 音声入力 (STT) — DREAMIO 参考 =====
const micBtn = document.getElementById('mic-btn');
let speechRecognition = null;
let isListening = false;

function getSpeechRecognitionCtor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function getSttLocale() {
  const map = {
    ja: 'ja-JP',
    en: 'en-US',
    'zh-CN': 'zh-CN',
    'zh-TW': 'zh-TW'
  };
  return map[currentLocale] || 'en-US';
}

function stopListening() {
  if (speechRecognition && isListening) {
    try { speechRecognition.stop(); } catch { /* ignore */ }
  }
  isListening = false;
  if (micBtn) {
    micBtn.classList.remove('listening');
    micBtn.title = T('webview.stt.title');
  }
}

function startListening() {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    addSystemMessage(T('webview.stt.unsupported'));
    return;
  }
  if (isListening) {
    stopListening();
    return;
  }

  window.speechSynthesis?.cancel();
  speechRecognition = new Ctor();
  speechRecognition.lang = getSttLocale();
  speechRecognition.interimResults = true;
  speechRecognition.continuous = false;
  speechRecognition.maxAlternatives = 1;

  speechRecognition.onstart = () => {
    isListening = true;
    if (micBtn) {
      micBtn.classList.add('listening');
      micBtn.title = T('webview.stt.listening');
    }
    if (freeInput) {
      freeInput.placeholder = T('webview.stt.listening');
    }
  };

  speechRecognition.onresult = (event) => {
    let transcript = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
    }
    if (freeInput) {
      freeInput.value = transcript.trim();
      autoGrowFreeInput();
    }
    const last = event.results[event.results.length - 1];
    if (last?.isFinal && transcript.trim()) {
      stopListening();
      sendFreeInput();
    }
  };

  speechRecognition.onerror = (event) => {
    stopListening();
    if (event.error !== 'aborted' && event.error !== 'no-speech') {
      addSystemMessage(`${T('webview.stt.error')}: ${event.error}`);
    }
  };

  speechRecognition.onend = () => {
    isListening = false;
    if (micBtn) {
      micBtn.classList.remove('listening');
      micBtn.title = T('webview.stt.title');
    }
    if (freeInput) {
      freeInput.placeholder = T('webview.input.placeholder');
    }
  };

  try {
    speechRecognition.start();
  } catch {
    stopListening();
    addSystemMessage(T('webview.stt.unsupported'));
  }
}

if (micBtn) {
  micBtn.addEventListener('click', startListening);
}

function getAuthorsNote() {
  const el = document.getElementById('authors-note-input');
  return el ? el.value.trim() : '';
}

function utteranceForOptimisticEntry(text, form) {
  const scope = form && form.utteranceScope ? form.utteranceScope : 'public';
  if (!scope || scope === 'public') return undefined;
  const utterance = {
    text,
    speakerId: 'player',
    scope,
    participantIds: [],
    adventureGeneration: '',
    branchGeneration: '',
  };
  if (scope === 'whisper' && form.utteranceTarget) utterance.targetId = String(form.utteranceTarget);
  return utterance;
}

function readUtteranceForm() {
  const scopeEl = document.getElementById('utterance-scope');
  const targetEl = document.getElementById('utterance-target');
  const scope = scopeEl && scopeEl.value ? scopeEl.value : 'public';
  return { utteranceScope: scope, utteranceTarget: targetEl ? targetEl.value.trim() : '' };
}

function resetUtteranceForm() {
  const scopeEl = document.getElementById('utterance-scope');
  const targetEl = document.getElementById('utterance-target');
  if (scopeEl) scopeEl.value = 'public';
  if (targetEl) {
    targetEl.value = '';
    targetEl.hidden = true;
  }
}

function restoreUtteranceForm(pending) {
  if (!pending) return;
  const scopeEl = document.getElementById('utterance-scope');
  const targetEl = document.getElementById('utterance-target');
  if (scopeEl && pending.utteranceScope) scopeEl.value = pending.utteranceScope;
  if (targetEl) {
    targetEl.value = pending.utteranceTarget || '';
    targetEl.hidden = scopeEl?.value !== 'whisper';
  }
}

function syncUtteranceTarget() {
  const scopeEl = document.getElementById('utterance-scope');
  const targetEl = document.getElementById('utterance-target');
  if (!targetEl) return;
  targetEl.hidden = !scopeEl || scopeEl.value !== 'whisper';
}

const utteranceScopeEl = document.getElementById('utterance-scope');
if (utteranceScopeEl) utteranceScopeEl.addEventListener('change', syncUtteranceTarget);

function clearAuthorsNote() {
  const el = document.getElementById('authors-note-input');
  if (el) el.value = '';
}

function sendFreeInput() {
  if (isInputLocked() || sendBtn.disabled || window.sceneWaits?.()) return;
  stopListening();
  const utterance = readUtteranceForm();
  const text = freeInput.value.trim();
  if (!text) return;
  if (utterance.utteranceScope === 'whisper' && !utterance.utteranceTarget) {
    addSystemMessage(T('webview.utterance.whisperNeedsTarget'));
    return;
  }
  // Words typed under the start screen begin an adventure too.
  if (messageHistory.length === 0 && experienceProfile === 'campaign') window.LoreRelayPlayStyle?.begin();
  window.speechSynthesis?.cancel();
  window.gmPendingInput = { text: freeInput.value, authorsNote: getAuthorsNote(), ...utterance };
  const spoken = utteranceForOptimisticEntry(text, utterance);
  // Reuse the unanswered bubble's id so a failed send does not draw a second copy.
  const entryId = pushOptimisticPlayerEntry(text, spoken);
  window.gmLastSend = { type: 'freeInput', text, authorsNote: getAuthorsNote(), entryId, ...utterance };
  vscode.postMessage({ type: 'freeInput', ...window.gmLastSend });
  clearAuthorsNote();
  resetUtteranceForm();
  freeInput.value = '';
  autoGrowFreeInput();
  scrollToBottom();
  saveState();
  // Lock immediately, client-side -- don't wait for the extension's 'gmStart'
  // round trip, or a fast second Enter/click before it arrives can resend.
  showGmLoading();
}

// ===== ユーティリティ =====
function scrollToBottom() {
  requestAnimationFrame(() => {
    chatLog.scrollTop = chatLog.scrollHeight;
  });
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// キャラ名ごとの色を自動割り当て
const characterColors = {};
const colorPalette = [
  '#7cb3ff', // GM blue
  '#a8d8a8', // Player green
  '#ff9ebc', // NPC pink
  '#ffd700', // gold
  '#c8a8ff', // lavender
  '#ff8c42', // orange
  '#42f5e3', // cyan
  '#f5e642', // yellow
];
let colorIndex = 2; // 0=GM, 1=Player already assigned

function getCharacterColor(name) {
  if (name === 'Game Master' || name === 'GM' || name === T('webview.sender.gm')) return colorPalette[0];
  if (name === 'Player' || name === T('webview.sender.player')) return colorPalette[1];
  if (name === 'System' || name === T('webview.sender.system')) return '#ffd700';
  if (!characterColors[name]) {
    characterColors[name] = colorPalette[colorIndex % colorPalette.length];
    colorIndex++;
  }
  return characterColors[name];
}

function saveState() {
  const draftText = freeInput ? freeInput.value : '';
  const noteEl = document.getElementById('authors-note-input');
  const authorsNoteText = noteEl ? noteEl.value : '';
  const utterance = readUtteranceForm();
  const storySummary = document.getElementById('story-summary')?.value || '';
  vscode.setState({ messageHistory, galleryImages, currentTheme, ttsEnabled, ttsSpeed, ttsVolume, draftText, authorsNoteText, utteranceScope: utterance.utteranceScope, utteranceTarget: utterance.utteranceTarget, storySummary });
}

// ===== 画像生成ローディング =====
function showImageLoading() {
  if (document.getElementById('img-loading')) return;
  const div = document.createElement('div');
  div.id = 'img-loading';
  div.className = 'msg system';
  const sender = document.createElement('div');
  sender.className = 'msg-sender';
  sender.style.color = '#ffd700';
  sender.textContent = T('webview.sender.system');
  const body = document.createElement('div');
  body.className = 'msg-body';
  body.textContent = T('webview.image.loading');
  div.appendChild(sender);
  div.appendChild(body);
  chatLog.appendChild(div);
  scrollToBottom();
}

function hideImageLoading(success) {
  const el = document.getElementById('img-loading');
  if (el) el.remove();
  if (success === false) {
    addSystemMessage(T('webview.image.failed'));
  }
}

// ===== GM ターン待ちローディング =====
let gmLoadingTimer = null;
const ANTIGRAVITY_RELAY_TRIGGER_COMMAND = '/text-adventure-gm process pending LoreRelay request';
let relayUiState = 'idle';

/** The text field stays open so the next line can be written meanwhile; sending checks isInputLocked(). */
function setTurnControlsLocked(locked) {
  freeInput.disabled = gameOverActive || (locked && relayUiState === 'pending');
  sendBtn.disabled = locked;
  document.querySelectorAll('.option-btn').forEach(b => { b.disabled = locked; });
  const qrUndoBtn = document.getElementById('qr-undo');
  if (qrUndoBtn) qrUndoBtn.disabled = locked;
  const qrRetryBtn = document.getElementById('qr-retry');
  if (qrRetryBtn) qrRetryBtn.disabled = locked;
  const forkBtn = document.getElementById('turn-fork');
  if (forkBtn) forkBtn.disabled = locked;
  const profileBtn = document.getElementById('experience-profile-btn');
  if (profileBtn) profileBtn.disabled = locked;
  const parlorSettingsBtn = document.getElementById('parlor-settings-btn');
  if (parlorSettingsBtn) parlorSettingsBtn.disabled = locked;
}

function setRelayUiState(state) {
  relayUiState = ['idle', 'pending', 'accepted', 'error'].includes(state) ? state : 'idle';
  if (document.body && typeof document.body.setAttribute === 'function') {
    document.body.setAttribute('data-relay-state', relayUiState);
  }
  const relayEnabled = !!window.antigravityRelayMode;
  const sBtn = document.getElementById('send-btn');
  if (sBtn) {
    if (!relayEnabled) {
      sBtn.textContent = T('webview.button.send');
    } else if (relayUiState === 'pending') {
      sBtn.textContent = T('webview.relay.state.pending');
    } else if (relayUiState === 'error') {
      sBtn.textContent = T('webview.relay.state.error');
    } else {
      sBtn.textContent = T('webview.relay.button.prepare');
    }
  }
  const banner = document.getElementById('relay-mode-banner');
  if (banner) {
    let status = banner.querySelector ? banner.querySelector('[data-relay-status]') : null;
    if (!status && typeof document.createElement === 'function') {
      status = document.createElement('div');
      status.setAttribute('data-relay-status', 'true');
      status.className = 'relay-mode-status';
      banner.appendChild(status);
    }
    if (status) {
      status.textContent = relayEnabled
        ? T(`webview.relay.state.${relayUiState}`)
        : T('webview.relay.toggle.off');
    }
  }
}

function showGmLoading() {
  window.LoreRelayStart?.clearFailure();
  if (document.getElementById('gm-loading')) { return; }
  const div = document.createElement('div');
  div.id = 'gm-loading';
  div.className = 'msg gm';
  const sender = document.createElement('div');
  sender.className = 'msg-sender';
  sender.style.color = '#7cb3ff';
  sender.textContent = T('webview.sender.gm');
  const body = document.createElement('div');
  body.className = 'msg-body';
  const label = document.createElement('span');
  label.textContent = T('webview.gm.loading');
  const dots = document.createElement('span');
  dots.className = 'gm-typing-dots';
  for (let i = 0; i < 3; i++) { dots.appendChild(document.createElement('span')); }
  const elapsedEl = document.createElement('span');
  elapsedEl.className = 'gm-loading-elapsed';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'gm-loading-cancel glass-btn';
  cancelBtn.textContent = T('webview.gm.cancel');
  cancelBtn.addEventListener('click', () => {
    if (cancelBtn.disabled) return;
    cancelBtn.disabled = true;
    cancelBtn.textContent = T('webview.gm.canceling');
    vscode.postMessage({ type: 'cancelGmTurn' });
  });
  body.appendChild(label);
  body.appendChild(dots);
  body.appendChild(elapsedEl);
  body.appendChild(cancelBtn);
  div.appendChild(sender);
  div.appendChild(body);
  chatLog.appendChild(div);
  scrollToBottom();
  // 経過秒カウンタ（3秒を超えたら表示、長考時の生存感）
  const startedAt = Date.now();
  if (gmLoadingTimer) { clearInterval(gmLoadingTimer); }
  gmLoadingTimer = setInterval(() => {
    const sec = Math.floor((Date.now() - startedAt) / 1000);
    if (sec >= 60) {
      label.textContent = T('webview.gm.loadingLong');
    } else if (sec >= 15) {
      label.textContent = T('webview.gm.loadingWorld');
    }
    if (sec >= 3) { elapsedEl.textContent = `${sec}s`; }
  }, 1000);
  // 入力をロック（二重送信防止）
  setTurnControlsLocked(true);
}

function showRelayWaitingState() {
  let div = document.getElementById('gm-loading');
  if (!div) {
    div = document.createElement('div');
    div.id = 'gm-loading';
    chatLog.appendChild(div);
  }
  if (gmLoadingTimer) { clearInterval(gmLoadingTimer); gmLoadingTimer = null; }
  div.id = 'gm-loading';
  div.className = 'msg gm relay-waiting';
  div.innerHTML = '';
  const sender = document.createElement('div');
  sender.className = 'msg-sender';
  sender.style.color = 'var(--vscode-charts-yellow, #ffcc00)';
  sender.textContent = typeof T === 'function' && T('webview.relay.sender.name') ? T('webview.relay.sender.name') : 'Relay Mode';
  const body = document.createElement('div');
  body.className = 'msg-body';
  const label = document.createElement('span');
  label.textContent = typeof T === 'function' && T('webview.relay.waiting.label') ? T('webview.relay.waiting.label') : 'Waiting for Antigravity... Send the short trigger on the right.';
  const trigger = document.createElement('code');
  trigger.className = 'relay-trigger-command';
  trigger.textContent = ANTIGRAVITY_RELAY_TRIGGER_COMMAND;
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'glass-btn relay-trigger-copy-btn';
  copyBtn.textContent = T('webview.relay.copyTrigger');
  copyBtn.addEventListener('click', () => {
    navigator.clipboard?.writeText(ANTIGRAVITY_RELAY_TRIGGER_COMMAND).then(() => {
      copyBtn.textContent = T('webview.relay.copyTriggerCopied');
      setTimeout(() => { copyBtn.textContent = T('webview.relay.copyTrigger'); }, 1400);
    }).catch(() => {});
  });
  body.appendChild(label);
  body.appendChild(document.createElement('br'));
  body.appendChild(trigger);
  body.appendChild(document.createElement('br'));
  body.appendChild(copyBtn);
  div.appendChild(sender);
  div.appendChild(body);
  scrollToBottom();

  setRelayUiState('pending');
  setTurnControlsLocked(true);
}

function hideGmLoading(success, failure) {
  const el = document.getElementById('gm-loading');
  if (el) { el.remove(); }
  if (gmLoadingTimer) { clearInterval(gmLoadingTimer); gmLoadingTimer = null; }
  setTurnControlsLocked(isInputLocked());
  if (success !== false && window.antigravityRelayMode) {
    setRelayUiState('idle');
  }
  if (success === false) {
    // A turn that was accepted and only failed to save must not be typed again.
    const again = failure?.kind !== 'saved';
    if (again && window.gmPendingInput && freeInput && !freeInput.value) {
      freeInput.value = window.gmPendingInput.text;
      const note = document.getElementById('authors-note-input');
      if (note && !note.value) note.value = window.gmPendingInput.authorsNote || '';
      restoreUtteranceForm(window.gmPendingInput);
      autoGrowFreeInput();
      saveState();
    }
    if (again && typeof restoreOptions === 'function') restoreOptions();
    if (window.LoreRelayStart) window.LoreRelayStart.failed(failure);
    else addSystemMessage(T('webview.gm.failed'));
  } else {
    window.gmLastSend = undefined;
  }
}

function showRelayWaitingError(reason) {
  hideGmLoading(true);
  setRelayUiState('error');
  const detail = typeof reason === 'string' && reason.trim() ? reason.trim() : '';
  const prefix = typeof T === 'function' ? T('webview.relay.error.prefix') : 'Antigravity Relay could not import the result.';
  addSystemMessage(detail ? `${prefix} ${detail}` : prefix);
}
