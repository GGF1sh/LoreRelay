// ===== Game State の適用 =====
let lastGameStateSyncSeq = 0;

function shouldApplyGameStateUpdate(msg) {
  if (msg?.syncSeq === undefined || msg.syncSeq === null) {
    return true;
  }
  const seq = Number(msg.syncSeq);
  if (!Number.isFinite(seq)) {
    return true;
  }
  if (seq < lastGameStateSyncSeq) {
    return false;
  }
  if (seq > lastGameStateSyncSeq) {
    lastGameStateSyncSeq = seq;
  }
  return true;
}

function utteranceIdentityOf(value) {
  const utterance = value && typeof value === 'object' ? value : undefined;
  const scope = utterance && typeof utterance.scope === 'string' && utterance.scope ? utterance.scope : 'public';
  const target = scope === 'whisper' && utterance && typeof utterance.targetId === 'string' ? utterance.targetId : '';
  const text = utterance && typeof utterance.text === 'string' ? utterance.text : '';
  return { scope, target, text };
}

function playerEntryContent(value) {
  return value && typeof value.content === 'string' ? value.content : '';
}

function isNonAnswerStatusEntry(value) {
  const role = value && value.role;
  return role === 'system' || role === 'error';
}

function sameUnansweredPlayerInput(entry, incoming) {
  const next = typeof incoming?.content === 'string' ? incoming.content : '';
  if (playerEntryContent(entry) !== next) return false;
  const left = utteranceIdentityOf(entry && entry.utterance);
  const right = utteranceIdentityOf(incoming && incoming.utterance);
  return left.scope === right.scope && left.target === right.target && left.text === right.text;
}

/** Same rule as src/playerInputEntryCore.ts. System and error rows are not answers. */
function decideUnansweredPlayerInput(entries, incoming) {
  const list = Array.isArray(entries) ? entries : [];
  for (let i = list.length - 1; i >= 0; i--) {
    const entry = list[i];
    if (isNonAnswerStatusEntry(entry)) continue;
    if (!entry || entry.role !== 'user' || !sameUnansweredPlayerInput(entry, incoming)) {
      return { append: true };
    }
    const id = entry.id;
    return typeof id === 'string' && id ? { append: false, reuseId: id } : { append: false };
  }
  return { append: true };
}

function samePlayerCopy(localEntry, hostEntry) {
  if (sameUnansweredPlayerInput(localEntry, hostEntry)) return true;
  const localU = utteranceIdentityOf(localEntry && localEntry.utterance);
  const hostU = utteranceIdentityOf(hostEntry && hostEntry.utterance);
  if (localU.scope === 'public' || hostU.scope === 'public') return false;
  if (localU.scope !== hostU.scope || localU.target !== hostU.target || localU.text !== hostU.text) return false;
  if (!localU.text) return false;
  const localContent = playerEntryContent(localEntry);
  return localContent === localU.text || playerEntryContent(hostEntry) === hostU.text;
}

/** Saved repeats of one player line that share a bubble with a later copy. */
const mergedPlayerEntryIds = new Set();

/** Point an optimistic bubble at the host id so a different id does not draw a second copy. */
function adoptUnansweredPlayerCopy(hostEntry, hostIds) {
  if (!hostEntry || hostEntry.role !== 'user' || typeof hostEntry.id !== 'string' || !hostEntry.id) return false;
  let matches = [];
  let between = false;
  for (let i = messageHistory.length - 1; i >= 0; i--) {
    const entry = messageHistory[i];
    if (isNonAnswerStatusEntry(entry)) continue;
    if (!entry || entry.role !== 'user') break;
    if (entry.id === hostEntry.id) return false;
    if (samePlayerCopy(entry, hostEntry)) {
      // Another line came after this one, so the same words further down are a later line of their own.
      if (between) matches = [];
      between = false;
      matches.push(i);
    } else {
      if (hostIds && hostIds.has(entry.id)) break;
      between = true;
    }
  }
  if (matches.length === 0) return false;
  const keepIndex = matches[matches.length - 1];
  const keep = messageHistory[keepIndex];
  const oldId = keep.id;
  keep.id = hostEntry.id;
  // Saved by the host too, but shown as one bubble. Without this it would come back at the end of the chat.
  if (hostIds && oldId !== hostEntry.id && hostIds.has(oldId)) mergedPlayerEntryIds.add(oldId);
  if (oldId && oldId !== hostEntry.id && document.getElementById) {
    const el = document.getElementById(`msg-${oldId}`);
    if (el) el.id = `msg-${hostEntry.id}`;
  }
  const removeIndexes = matches.filter((index) => index !== keepIndex).sort((a, b) => b - a);
  for (const index of removeIndexes) {
    const removed = messageHistory[index];
    messageHistory.splice(index, 1);
    if (hostIds && removed && hostIds.has(removed.id)) mergedPlayerEntryIds.add(removed.id);
    if (removed && removed.id && removed.id !== hostEntry.id && document.getElementById) {
      const el = document.getElementById(`msg-${removed.id}`);
      if (el && el.remove) el.remove();
    }
  }
  return true;
}

/** The host kept an earlier unanswered entry. Remove the extra optimistic bubble. */
function dropReusedPlayerInput(entryId, reuseId) {
  if (typeof entryId !== 'string' || typeof reuseId !== 'string' || entryId === reuseId) return false;
  const index = messageHistory.findIndex((entry) => entry.id === entryId && entry.role === 'user');
  if (index < 0) return false;
  const el = document.getElementById(`msg-${entryId}`);
  if (messageHistory.some((entry) => entry.id === reuseId)) {
    messageHistory.splice(index, 1);
    if (el) el.remove();
  } else {
    messageHistory[index].id = reuseId;
    if (el) el.id = `msg-${reuseId}`;
  }
  return true;
}

function pushOptimisticPlayerEntry(content, utterance) {
  const incoming = utterance ? { content, utterance } : { content };
  const decision = decideUnansweredPlayerInput(messageHistory, incoming);
  if (!decision.append) return decision.reuseId || `user-${Date.now()}`;
  const id = `user-${Date.now()}`;
  const entry = { id, role: 'user', content, sender: T('webview.sender.player') };
  if (utterance && utterance.scope && utterance.scope !== 'public') entry.utterance = utterance;
  messageHistory.push(entry);
  renderMessage(entry);
  return id;
}

function applyEntryPatch(patch) {
  if (!patch?.id) return;
  const idx = messageHistory.findIndex(m => m.id === patch.id);
  if (idx < 0) return;
  const prev = messageHistory[idx];
  const next = { ...prev, ...patch };
  messageHistory[idx] = next;
  const el = document.getElementById(`msg-${patch.id}`);
  if (el) {
    el.remove();
    renderMessage(next);
  }
  if (next.image) {
    addImageToGallery(next.image, {
      rawPath: next.rawImagePath,
      prompt: next.imagePrompt,
      locationId: next.locationId,
      worldTurn: next.worldTurn,
    });
  }
  saveState();
}

function applyGameState(state, fullHistory) {
  if (!state) return;

  // ログエントリの追加
  if (state.entries && Array.isArray(state.entries)) {
    if (fullHistory) {
      // パネル再表示時: 全履歴を新しい WebviewURI で置き換え
      messageHistory = [];
      chatLog.innerHTML = '';
      seenHiddenDiceIds.clear();
      mergedPlayerEntryIds.clear();
    }
    const hostIds = new Set(state.entries.map(e => e && e.id));
    const existingIds = new Set(messageHistory.map(m => m.id));
    let lastAddedEntry = null;
    for (const entry of state.entries) {
      if (entry && mergedPlayerEntryIds.has(entry.id)) continue;
      if (!existingIds.has(entry.id)) {
        if (entry && entry.role === 'user' && adoptUnansweredPlayerCopy(entry, hostIds)) {
          existingIds.add(entry.id);
        } else {
          messageHistory.push(entry);
          renderMessage(entry);
          if (entry.role === 'gm') {
            lastAddedEntry = entry;
          }
        }
      } else {
        const idx = messageHistory.findIndex(m => m.id === entry.id);
        if (idx >= 0) {
          const prev = messageHistory[idx];
          const imageChanged = entry.image && entry.image !== prev.image;
          const promptChanged = entry.imagePrompt !== undefined && entry.imagePrompt !== prev.imagePrompt;
          if (imageChanged || promptChanged) {
            applyEntryPatch({
              id: entry.id,
              ...(imageChanged ? { image: entry.image } : {}),
              ...(promptChanged ? { imagePrompt: entry.imagePrompt } : {})
            });
          }
        }
      }
    }
    if (lastAddedEntry && !fullHistory) {
      speakEntryText(lastAddedEntry);
    }
  }

  // Taking back the very first turn leaves nothing to draw, so no message has done this yet.
  if (fullHistory && messageHistory.length === 0 && typeof updateStartHubVisibility === 'function') updateStartHubVisibility();

  // ステータスの更新
  updateStatus(state.status);

  // 選択肢の更新
  if (state.options && Array.isArray(state.options)) {
    renderOptions(state.options);
  }

  // 画像の更新
  if (state.latestImage) {
    addImageToGallery(state.latestImage, {
      rawPath: state.latestImageRawPath,
      description: state.latestImageDescription,
    });
  }

  // テーマの更新
  if (state.theme) {
    setTheme(state.theme);
    document.querySelectorAll('.theme-btn').forEach(b => b.classList.remove('active'));
    const btn = document.querySelector(`.theme-btn[data-theme="${state.theme}"]`);
    if (btn) btn.classList.add('active');
  }

  // Full history is a replacement, including absent optional presentation fields.
  // Partial updates must retain fields that were not supplied.
  if (state.summary !== undefined || fullHistory) {
    document.getElementById('story-summary').value = state.summary ?? '';
  }

  if (state.background) {
    setSceneBackground(state.background);
  } else if (fullHistory && bgLayer) {
    bgLayer.style.backgroundImage = '';
    bgLayer.className = `theme-${currentTheme}`;
  }

  if (state.sprite || fullHistory) {
    setSceneSprite(state.sprite);
  }

  if (state.gameOver) {
    setGameOverOverlay(state.gameOver);
  } else {
    setGameOverOverlay({ active: false });
  }

  // BGM の更新（GM が bgm=トラックID か mood=ムード名を指定）
  if (state.bgm) {
    playBgmById(state.bgm);
  } else if (state.mood) {
    playBgmByMood(state.mood);
  }

  // 効果音(SE)の再生（GM が sfx=ID または [ID,...] を指定）
  if (state.sfx) {
    const ids = Array.isArray(state.sfx) ? state.sfx : [state.sfx];
    ids.forEach(id => playSfx(id));
  }

  // 隠しダイス通知（GM が hiddenDice に振ったダイスを記録）
  if (Array.isArray(state.hiddenDice)) {
    state.hiddenDice.forEach(entry => {
      const entryId = entry.id || `hd-${entry.notation}-${entry.purpose || ''}`;
      if (!seenHiddenDiceIds.has(entryId)) {
        seenHiddenDiceIds.add(entryId);
        const label = entry.notation || '?d?';
        const purposeText = entry.purpose ? `（${entry.purpose}）` : '';
        addSystemMessage(T('webview.dice.hiddenRoll', { notation: label }) + purposeText);
        playSfx('dice');
      }
    });
  }

  // GM からのダイス要求（diceRequest）→ 自動ロール + 音で成否確認
  if (state.diceRequest) {
    const req = state.diceRequest;
    const reqId = req.id || `${req.notation}|${req.purpose || ''}`;
    if (reqId !== lastDiceRequestId) {
      lastDiceRequestId = reqId;
      handleDiceRequest(req);
    }
  }

  // 状態を保存
  saveState();

  // 自動スクロール
  scrollToBottom();
}

// ===== メッセージ描画 =====
/** Repair over-escaped GM paragraphs for display only; copy/history keep the original text. */
function isPrivateUtteranceEntry(entry) {
  return !!(entry && entry.utterance && entry.utterance.scope && entry.utterance.scope !== 'public' && typeof entry.utterance.text === 'string');
}

/** The words of a private line live on its envelope. content stays the public label. */
function applyEntryEdit(entry, content) {
  if (isPrivateUtteranceEntry(entry)) entry.utterance.text = content;
  else entry.content = content;
}

function getMessageDisplayContent(entry) {
  if (isPrivateUtteranceEntry(entry)) {
    return entry.utterance.text;
  }
  const content = entry.content;
  if (entry.role !== 'gm' || typeof content !== 'string') return content;
  // Ambiguous code/path-bearing messages stay verbatim rather than guessing which escapes are prose.
  if (/`|~{3,}|(?:^|\n)(?: {4}|\t)|[a-zA-Z]:\\|\\\\/.test(content)) return content;
  // A single literal backslash-n may be intentional. Only repair repeated paragraph separators.
  return content.replace(/(?:\\n){2,}/g, breaks => '\n'.repeat(breaks.length / 2));
}

/** Spoken lines get their own colour. Works on escaped text and changes no characters. */
function markSpokenLines(html) {
  return html.replace(/「(?:[^「」]|「[^「」]*」)*」|“[^“”\n]*”|"[^"\n]+"/g, line => `<span class="spoken">${line}</span>`);
}

/** The narrator and the only player need no name above every line; companions and guests do. */
function isPlainSender(entry) {
  const name = entry.sender || '';
  return !name || ['Game Master', 'GM', 'Player', 'You', T('webview.sender.gm'), T('webview.sender.player')].includes(name);
}

function renderMessage(entry) {
  const div = document.createElement('div');
  div.className = `msg ${entry.role || 'gm'}`;
  if (entry.excludedFromPrompt) { div.classList.add('excluded'); }
  div.id = `msg-${entry.id}`;

  // キャラ名の色分け
  const senderColor = getCharacterColor(entry.sender || (entry.role === 'user' ? 'Player' : 'Game Master'));

  const defaultSender = entry.role === 'user' ? T('webview.sender.player') : T('webview.sender.gm');
  let html = `<div class="msg-sender${isPlainSender(entry) ? ' plain' : ''}" style="color: ${senderColor}">${escapeHtml(entry.sender || defaultSender)}</div>`;

  let bodyHtml = escapeHtml(getMessageDisplayContent(entry));
  if (bodyHtml.includes('```mermaid')) {
    bodyHtml = bodyHtml.replace(/```mermaid\n([\s\S]*?)```/g, (match, p1) => {
      return `<div class="mermaid">${p1}</div>`;
    });
    // Trigger mermaid run after DOM update
    setTimeout(() => {
      if (window.mermaid) {
        window.mermaid.run({ querySelector: '.mermaid' }).catch(e => console.error('Mermaid render error:', e));
      }
    }, 100);
  } else if (entry.role === 'gm') {
    bodyHtml = markSpokenLines(bodyHtml);
  }
  if (isPrivateUtteranceEntry(entry)) {
    html += `<div class="msg-scope">${escapeHtml(T(`webview.utterance.${entry.utterance.scope}`))}</div>`;
  }

  html += `<div class="msg-body">${bodyHtml}</div>`;

  div.innerHTML = html;

  // ===== メッセージアクションバー =====
  if (entry.role !== 'system') {
    const actionsBar = document.createElement('div');
    actionsBar.className = 'msg-actions';

    // 📄 コピー
    const copyBtn = document.createElement('button');
    copyBtn.className = 'msg-action-btn';
    copyBtn.title = T('webview.msg.copy') || 'Copy';
    copyBtn.textContent = '📄';
    copyBtn.onclick = () => {
      navigator.clipboard?.writeText(entry.content).catch(() => {});
      copyBtn.textContent = '✅';
      setTimeout(() => { copyBtn.textContent = '📄'; }, 1200);
    };
    actionsBar.appendChild(copyBtn);

    // 📢 読み上げ (TTS)
    const speakBtn = document.createElement('button');
    speakBtn.className = 'msg-action-btn';
    speakBtn.title = T('webview.msg.speak') || 'Speak';
    speakBtn.textContent = '📢';
    speakBtn.onclick = () => speakEntryText(entry);
    actionsBar.appendChild(speakBtn);

    // 🎨 画像生成
    const genImgBtn = document.createElement('button');
    genImgBtn.className = 'msg-action-btn';
    genImgBtn.title = window.visualComposer?.label() || 'Illustrate this scene';
    genImgBtn.textContent = '🎨 ' + genImgBtn.title;
    genImgBtn.onclick = () => {
      window.visualComposer.open(entry.id);
    };
    if (entry.role === 'gm') actionsBar.appendChild(genImgBtn);

    const memoryBtn = document.createElement('button');
    memoryBtn.className = 'msg-action-btn';
    memoryBtn.textContent = T('webview.narrative.entryMenu');
    memoryBtn.onclick = () => window.narrativeMemoryEntry?.(entry.id);
    actionsBar.appendChild(memoryBtn);

    const keepBtn = document.createElement('button');
    keepBtn.className = 'msg-action-btn';
    keepBtn.title = T('webview.keepsakes.add');
    keepBtn.textContent = '🎐';
    keepBtn.onclick = () => window.keepAsKeepsake?.(entry.id);
    actionsBar.appendChild(keepBtn);

    // 🚩 チェックポイント
    const cpBtn = document.createElement('button');
    cpBtn.className = 'msg-action-btn';
    cpBtn.title = T('webview.msg.checkpoint') || 'Save Checkpoint';
    cpBtn.textContent = '🚩';
    cpBtn.onclick = () => vscode.postMessage({ type: 'saveCheckpoint', label: `Turn-${entry.id}` });
    actionsBar.appendChild(cpBtn);

    // 👁️ プロンプト除外トグル
    const excludeBtn = document.createElement('button');
    excludeBtn.className = 'msg-action-btn' + (entry.excludedFromPrompt ? ' active' : '');
    excludeBtn.dataset.action = 'exclude';
    excludeBtn.title = T('webview.msg.exclude') || 'Toggle prompt exclusion';
    excludeBtn.textContent = '👁️';
    excludeBtn.onclick = () => { if (!window.replyWaitBlocks?.()) vscode.postMessage({ type: 'toggleExcludeEntry', id: entry.id }); };
    actionsBar.appendChild(excludeBtn);

    // 🔱 巻き戻し（このターンまで戻る・簡易版）
    const branchBtn = document.createElement('button');
    branchBtn.className = 'msg-action-btn';
    branchBtn.title = T('webview.msg.rewind') || 'Rewind to this turn';
    branchBtn.textContent = '🔱';
    branchBtn.onclick = () => {
      // Confirmation happens extension-side (native modal); webview confirm()
      // is silently blocked by the VS Code webview iframe sandbox.
      vscode.postMessage({ type: 'branchFromEntry', entryId: entry.id });
    };
    actionsBar.appendChild(branchBtn);

    // ⎇ ここから別の話を始める（今の話は世界線として残る）
    const worldLineBtn = document.createElement('button');
    worldLineBtn.className = 'msg-action-btn';
    worldLineBtn.title = T('webview.worldLines.fork');
    worldLineBtn.textContent = '⎇';
    worldLineBtn.onclick = () => window.startWorldLine(entry.id);
    actionsBar.appendChild(worldLineBtn);

    // ✏️ 編集
    const editBtn = document.createElement('button');
    editBtn.className = 'msg-action-btn';
    editBtn.dataset.action = 'edit';
    editBtn.title = T('webview.msg.edit') || 'Edit';
    editBtn.textContent = '✏️';
    editBtn.onclick = () => startInlineEdit(div, entry, editBtn);
    actionsBar.appendChild(editBtn);

    div.appendChild(actionsBar);
  }

  // 画像があれば表示 (セキュリティのためcreateElementを使用)
  if (entry.image) {
    const imgContainer = document.createElement('div');
    imgContainer.className = 'scene-img-container';
    
    const imgEl = document.createElement('img');
    imgEl.className = 'scene-img';
    imgEl.src = entry.image;
    imgEl.alt = 'Scene';
    imgEl.dataset.msgId = entry.id;
    imgContainer.appendChild(imgEl);

    // プロンプト編集・再生成UI
    const promptEditor = document.createElement('div');
    promptEditor.className = 'image-prompt-editor';

    const label = document.createElement('div');
    label.className = 'prompt-label';
    label.textContent = T('webview.image.promptLabel');
    promptEditor.appendChild(label);

    const textarea = document.createElement('textarea');
    textarea.className = 'prompt-textarea';
    textarea.placeholder = T('webview.image.promptPlaceholder');
    textarea.value = entry.imagePrompt || '';
    promptEditor.appendChild(textarea);

    const editorActions = document.createElement('div');
    editorActions.className = 'image-editor-actions';

    // 🗯️ 画像にツッコむ: 本文と画像が食い違っている時、定型文を入力欄に差し込んでGMに指摘できるようにする
    const flagBtn = document.createElement('button');
    flagBtn.className = 'regen-img-btn image-flag-btn';
    flagBtn.innerHTML = `🗯️ ${T('webview.image.flagMismatchBtn')}`;
    flagBtn.title = T('webview.image.flagMismatchTitle');
    flagBtn.onclick = () => {
      if (freeInput) {
        freeInput.value = T('webview.image.flagMismatchTemplate');
        autoGrowFreeInput();
        freeInput.focus();
        if (typeof freeInput.setSelectionRange === 'function') {
          const end = freeInput.value.length;
          freeInput.setSelectionRange(end, end);
        }
      }
    };
    editorActions.appendChild(flagBtn);

    const regenBtn = document.createElement('button');
    regenBtn.className = 'regen-img-btn';
    regenBtn.innerHTML = `🔄 ${T('webview.image.regenerateBtn')}`;
    regenBtn.onclick = () => {
      vscode.postMessage({
        type: 'generateImage',
        prompt: textarea.value.trim(),
        mode: 'illustrious', // TODO: 汎用化できるならする
        entryId: entry.id
      });
      addSystemMessage(T('webview.image.requested') || 'Requested image generation...');
    };
    editorActions.appendChild(regenBtn);

    promptEditor.appendChild(editorActions);
    imgContainer.appendChild(promptEditor);

    div.appendChild(imgContainer);
  } else if (entry.imageBlocked) {
    const ph = document.createElement('div');
    ph.className = 'scene-img-placeholder';
    ph.textContent = T('webview.image.blocked');
    div.appendChild(ph);
  }

  chatLog.appendChild(div);
  window.visualComposer?.renderPresentation();
  updateStartHubVisibility();
}

function renderAllMessages() {
  chatLog.innerHTML = '';
  for (const m of messageHistory) {
    renderMessage(m);
  }
}

function addSystemMessage(text) {
  const entry = { id: `sys-${Date.now()}`, role: 'system', content: text, sender: T('webview.sender.system') };
  messageHistory.push(entry);
  renderMessage(entry);
  saveState();
}

// ===== ステータス更新 =====
let lastNarrativeFunds;
let lastNarrativeLocation;

function shownStatusText(text) {
  const value = String(text ?? '').trim();
  return value && !/^[-—]+$/.test(value) ? value : '';
}

function renderStatusLocation(worldView) {
  const id = worldView?.enabled === true ? worldView.currentLocationId : undefined;
  const pins = Array.isArray(worldView?.locationPinCatalog) ? worldView.locationPinCatalog : [];
  const pin = id ? pins.find(item => item.locationId === id) : undefined;
  const location = shownStatusText(id ? (pin?.locationName || id) : lastNarrativeLocation);
  const value = document.getElementById('status-location');
  const row = document.getElementById('status-row-location');
  if (value) value.textContent = location;
  if (row) row.style.display = location ? '' : 'none';
  const seeTown = document.getElementById('status-see-town');
  if (seeTown) {
    // While another town is being looked at, the button still leads back to this one.
    const looking = worldView?.settlementDisplayContext?.mode === 'preview';
    seeTown.classList.toggle('hidden', !(location && id && worldView.townView && (looking ? pin?.locationType === 'settlement' : worldView.townView.source)));
  }
}



function renderStatusFunds(commerce, commerceEnabled) {
  const funds = shownStatusText(commerceEnabled && Number.isFinite(commerce?.credits)
    ? `${commerce.credits} credits` : lastNarrativeFunds);
  const value = document.getElementById('status-funds');
  const row = document.getElementById('status-row-funds');
  if (value) value.textContent = funds;
  if (row) row.style.display = funds ? '' : 'none';
}

function updateStatus(status) {
  lastNarrativeFunds = status?.funds;
  lastNarrativeLocation = status?.location;
  const worldView = typeof _worldViewMsg !== 'undefined' ? _worldViewMsg : null;
  renderStatusLocation(worldView);
  renderStatusFunds(worldView?.playerCommerce, worldView?.enabled !== false && worldView?.enableCommerce === true);
  const statusContent = document.getElementById('status-content');
  if (!status) {
    if (statusContent) statusContent.style.display = 'none';
    return;
  }
  if (statusContent) statusContent.style.display = '';

  // Time
  const timeRow = document.getElementById('status-row-time');
  const timeText = shownStatusText(status.time);
  document.getElementById('status-time').textContent = timeText;
  if (timeText) {
    if (timeRow) timeRow.style.display = '';
  } else {
    if (timeRow) timeRow.style.display = 'none';
  }

  // Dynamic Resources (HP, MP, Sanity, Shields, etc.)
  const dynamicContainer = document.getElementById('dynamic-resources-container');
  if (dynamicContainer) {
    dynamicContainer.innerHTML = '';
    
    // Default icons/colors mapping
    const resourceMeta = {
      hp: { icon: '❤️', label: 'HP', class: 'hp' },
      mp: { icon: '🔷', label: 'MP', class: 'mp' },
      sanity: { icon: '🧠', label: 'Sanity', class: 'sanity' },
      stamina: { icon: '⚡', label: 'Stamina', class: 'stamina' },
      shield: { icon: '🛡️', label: 'Shield', class: 'shield' }
    };

    let renderedCount = 0;
    for (const [key, value] of Object.entries(status)) {
      if (value && typeof value === 'object' && 'current' in value && 'max' in value) {
        // キー名のバリデーション（安全な英数字のみ）
        if (!/^[a-zA-Z0-9_-]+$/.test(key)) {
          console.warn(`[game-state] Ignored dynamic resource with suspicious key: ${key}`);
          continue;
        }

        // 描画上限チェック
        if (++renderedCount > 10) {
          console.warn(`[game-state] Dynamic resource count exceeded limit (max 10). Omitted: ${key}`);
          break;
        }

        const current = Number(value.current) || 0;
        const max = Number(value.max) || 1;
        const pct = Math.max(0, Math.min(100, (current / max) * 100));
        
        const meta = resourceMeta[key.toLowerCase()] || { 
          icon: '📊', 
          label: key.toUpperCase(), 
          class: 'generic-resource' 
        };

        const block = document.createElement('div');
        block.className = 'status-block';
        block.id = `status-block-${key}`;
        
        block.innerHTML = `
          <div class="status-row">
            <span class="status-label">${meta.icon} ${escapeHtml(meta.label)}</span>
          </div>
          <div class="resource-bar-container">
            <div id="status-${key}-bar" class="resource-bar-fill ${meta.class}" style="width: ${pct}%;"></div>
            <div id="status-${key}-text" class="resource-text">${current} / ${max}</div>
          </div>
        `;
        dynamicContainer.appendChild(block);
        
      } else if (typeof value === 'number' && key !== 'funds') {
        // affection や reputation のような単一の数値 (0-100を想定) の場合
        if (!/^[a-zA-Z0-9_-]+$/.test(key)) continue;
        if (++renderedCount > 15) break;

        const current = Math.max(0, Math.min(100, Number(value)));
        const meta = resourceMeta[key.toLowerCase()] || { 
          icon: '💖', 
          label: key.charAt(0).toUpperCase() + key.slice(1), 
          class: 'affection' 
        };

        const block = document.createElement('div');
        block.className = 'status-block';
        block.id = `status-block-${key}`;
        
        block.innerHTML = `
          <div class="status-row">
            <span class="status-label">${meta.icon} ${escapeHtml(meta.label)}</span>
          </div>
          <div class="resource-bar-container">
            <div id="status-${key}-bar" class="resource-bar-fill ${meta.class}" style="width: ${current}%;"></div>
            <div id="status-${key}-text" class="resource-text">${current} / 100</div>
          </div>
        `;
        dynamicContainer.appendChild(block);
      }
    }
    dynamicContainer.style.display = dynamicContainer.childElementCount ? '' : 'none';
  }

  // リスト（タグ）の更新ヘルパー
  const renderList = (elementId, items) => {
    const container = document.getElementById(elementId);
    const block = container?.closest('.status-block');
    if (!container) return [];
    container.innerHTML = '';
    const list = Array.isArray(items) ? items.filter(item => shownStatusText(item)) : [];
    if (!list.length) {
      if (block) block.style.display = 'none';
      return list;
    }
    if (block) block.style.display = '';
    list.forEach(item => {
      const span = document.createElement('span');
      span.className = 'tag-item';
      span.textContent = item;
      container.appendChild(span);
    });
    return list;
  };

  // 後方互換: 旧形式の文字列 condition も配列として扱う
  const condBlock = document.getElementById('status-block-condition');
  if (status.hasOwnProperty('condition') && status.condition !== null && status.condition !== undefined) {
    const conditions = Array.isArray(status.condition)
      ? status.condition
      : (status.condition ? [String(status.condition)] : []);
    renderList('status-condition-list', conditions);
  } else if (condBlock) {
    condBlock.style.display = 'none';
  }

  // Inventory
  const invBlock = document.getElementById('status-block-inventory');
  if (status.inventory && Array.isArray(status.inventory)) {
    renderList('status-inventory-list', status.inventory);
  } else if (invBlock) {
    invBlock.style.display = 'none';
  }

  // Skills
  const skillBlock = document.getElementById('status-block-skills');
  if (status.skills && Array.isArray(status.skills)) {
    renderList('status-skills-list', status.skills);
  } else if (skillBlock) {
    skillBlock.style.display = 'none';
  }
}

function isInputLocked() {
  return gameOverActive || !!document.getElementById('gm-loading');
}

function setInputLocked(locked) {
  const els = [freeInput, sendBtn, imgBtn, micBtn, undoBtn, document.getElementById('regen-btn')];
  els.forEach((el) => { if (el) el.disabled = locked; });
  document.querySelectorAll('.option-btn').forEach((btn) => { btn.disabled = locked; });
  document.querySelectorAll('.qr-btn').forEach((btn) => { btn.disabled = locked; });
}

function setGameOverOverlay(gameOver) {
  const overlay = document.getElementById('game-over-overlay');
  const titleEl = document.getElementById('game-over-title');
  const msgEl = document.getElementById('game-over-message');
  if (!overlay || !titleEl || !msgEl) return;
  gameOverActive = !!(gameOver && gameOver.active);
  if (!gameOverActive) {
    overlay.classList.add('hidden');
    setInputLocked(false);
    // Every update of the page comes through here, also the one right after sending.
    if (isInputLocked()) setTurnControlsLocked(true);
    return;
  }
  const victory = !!gameOver.victory;
  titleEl.textContent = victory ? T('webview.gameOver.victory') : T('webview.gameOver.defeat');
  msgEl.textContent = gameOver.message || titleEl.textContent;
  const card = overlay.querySelector('.game-over-card');
  if (card) {
    card.classList.toggle('victory', victory);
    card.classList.toggle('defeat', !victory);
  }
  overlay.classList.remove('hidden');
  setInputLocked(true);
  window.speechSynthesis?.cancel();
}

// ===== 選択肢ボタン =====
let lastOptions = [];
function renderOptions(options) {
  lastOptions = options;
  optionsBar.innerHTML = '';
  if (isInputLocked()) return;
  options.forEach((opt, i) => {
    const btn = document.createElement('button');
    btn.className = 'option-btn';
    const displayText = `${i + 1}. ${opt}`;
    btn.textContent = displayText;
    btn.addEventListener('click', () => {
      if (isInputLocked() || btn.disabled) return;
      window.speechSynthesis?.cancel();

      // A technique pressed before goes with the choice.
      const text = window.withTechnique ? window.withTechnique(opt, 'public') : opt;
      const entryId = pushOptimisticPlayerEntry(text === opt ? displayText : text);
      // Share this id with the extension so the persisted entry it later sends back
      // in gameStateUpdate matches this optimistic one instead of rendering a duplicate.
      window.gmLastSend = {
        type: 'selectOption',
        text,
        optionIndex: i,
        authorsNote: getAuthorsNote(),
        utteranceScope: 'public',
        entryId
      };
      vscode.postMessage({ type: 'selectOption', ...window.gmLastSend });
      clearAuthorsNote();
      optionsBar.innerHTML = '';
      scrollToBottom();
      saveState();
      // Lock immediately, client-side -- don't wait for the extension's
      // 'gmStart' round trip, or a fast second click before it arrives can resend.
      showGmLoading();
    });
    optionsBar.appendChild(btn);
  });
}

/** A turn that did not come back leaves the same choices open. */
function restoreOptions() {
  if (!optionsBar.children.length && lastOptions.length) renderOptions(lastOptions);
}

// ===== ギャラリー =====
/**
 * Add or update a gallery entry.
 * @param {string} src - WebviewURI of the image (used as unique key)
 * @param {{ rawPath?: string, prompt?: string, locationId?: string, worldTurn?: number, description?: string }} [meta]
 */
function addImageToGallery(src, meta) {
  const idx = galleryImages.findIndex(e =>
    e.src === src ||
    (meta?.rawPath && e.rawPath && imagePathsLooselyMatch(e.rawPath, meta.rawPath))
  );
  if (idx >= 0) {
    // Merge new metadata into existing entry (never overwrite description with undefined)
    const existing = galleryImages[idx];
    if (meta) {
      galleryImages[idx] = {
        ...existing,
        ...(meta.rawPath !== undefined && { rawPath: meta.rawPath }),
        ...(meta.prompt !== undefined && { prompt: meta.prompt }),
        ...(meta.locationId !== undefined && { locationId: meta.locationId }),
        ...(meta.worldTurn !== undefined && { worldTurn: meta.worldTurn }),
        ...(meta.description !== undefined && { description: meta.description }),
      };
    }
    renderGallery();
    return;
  }
  galleryImages.push({
    src,
    rawPath: meta?.rawPath,
    prompt: meta?.prompt,
    locationId: meta?.locationId,
    worldTurn: meta?.worldTurn,
    description: meta?.description,
  });
  renderGallery();
}

function renderGallery() {
  const gallery = document.getElementById('gallery');
  if (!gallery) return;
  gallery.innerHTML = '';

  for (const entry of galleryImages) {
    const item = document.createElement('div');
    item.className = 'gallery-item';

    // Thumbnail
    const thumb = document.createElement('img');
    thumb.className = 'gallery-thumb';
    thumb.src = entry.src;
    if (entry.description) {
      thumb.title = entry.description;
    }
    thumb.addEventListener('click', () => {
      const msgWithImg = messageHistory.find(m => m.image === entry.src);
      if (msgWithImg) {
        const el = document.getElementById(`msg-${msgWithImg.id}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    item.appendChild(thumb);

    // Metadata badges (overlaid on top of image)
    const badgeRow = document.createElement('div');
    badgeRow.className = 'gallery-badge-row';
    if (entry.locationId) {
      const locBadge = document.createElement('span');
      locBadge.className = 'gallery-badge gallery-location';
      locBadge.textContent = '📍 ' + entry.locationId;
      badgeRow.appendChild(locBadge);
    }
    if (entry.worldTurn !== undefined) {
      const turnBadge = document.createElement('span');
      turnBadge.className = 'gallery-badge gallery-turn';
      turnBadge.textContent = 'T' + entry.worldTurn;
      badgeRow.appendChild(turnBadge);
    }
    if (entry.description) {
      const analyzedBadge = document.createElement('span');
      analyzedBadge.className = 'gallery-badge gallery-analyzed';
      analyzedBadge.textContent = '👁 Analyzed';
      badgeRow.appendChild(analyzedBadge);
    }
    if (badgeRow.childElementCount > 0) {
      item.appendChild(badgeRow);
    }

    // Action row: "Analyze" button or analyzed indicator
    if (entry.rawPath) {
      const actionRow = document.createElement('div');
      actionRow.className = 'gallery-action-row';

      const btn = document.createElement('button');
      btn.className = 'gallery-analyze-btn' + (entry.description ? ' analyzed' : '');
      btn.textContent = entry.description ? '👁 Analyzed' : '👁 Analyze';
      if (!entry.description) {
        btn.addEventListener('click', () => {
          btn.disabled = true;
          btn.textContent = '⏳ Analyzing…';
          btn.dataset.analyzingPath = entry.rawPath;
          vscode.postMessage({ type: 'requestVlmAnalysis', imagePath: entry.rawPath });
        });
      }
      actionRow.appendChild(btn);
      item.appendChild(actionRow);
    }

    gallery.appendChild(item);
  }
  window.visualComposer?.renderPresentation();
}

// ===== テーマ切り替え =====
function setSceneBackground(uri) {
  if (!bgLayer || !uri) return;
  bgLayer.style.backgroundImage = `url("${uri}")`;
  bgLayer.className = 'has-scene-bg';
}

function setSceneSprite(sprite) {
  if (!spriteLayer) return;
  spriteLayer.classList.remove('visible', 'pos-left', 'pos-right', 'pos-center');
  spriteLayer.innerHTML = '';
  
  let imgPath = '';
  if (typeof sprite === 'string') {
    imgPath = sprite;
  } else if (sprite && sprite.name) {
    const char = window.currentCharacters?.find(c => c.name === sprite.name);
    if (char) {
      if (sprite.expression && char.expressions && char.expressions[sprite.expression]) {
        imgPath = char.expressions[sprite.expression];
      } else {
        imgPath = char.portrait || sprite.image || '';
      }
    } else {
      imgPath = sprite.image || '';
    }
  } else {
    imgPath = sprite?.image || '';
  }

  if (!imgPath) return;
  const img = document.createElement('img');
  img.src = imgPath;
  img.alt = (typeof sprite === 'object' && sprite?.name) ? sprite.name : 'Character';
  spriteLayer.appendChild(img);
  const pos = (typeof sprite === 'object' && sprite?.position) ? sprite.position : 'center';
  if (pos === 'left') spriteLayer.classList.add('pos-left');
  else if (pos === 'right') spriteLayer.classList.add('pos-right');
  else spriteLayer.classList.add('pos-center');
  spriteLayer.classList.add('visible');
}

function setTheme(theme) {
  currentTheme = theme;
  if (!bgLayer.style.backgroundImage) {
    bgLayer.className = `theme-${theme}`;
  }
  // UIアクセント配色（97-visual-refresh.css の data-ui-theme パレット）は
  // 背景画像の有無に関係なく常に切り替える
  document.body.setAttribute('data-ui-theme', theme);
  // ボタンのアクティブ状態を更新
  document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.theme === theme);
  });
  saveState();
}

document.querySelectorAll('.theme-btn').forEach(btn => {
  btn.addEventListener('click', () => setTheme(btn.dataset.theme));
});
