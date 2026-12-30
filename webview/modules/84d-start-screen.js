/* global T, vscode, messageHistory, chatLog, freeInput, sendFreeInput, showGmLoading, scrollToBottom, saveState, optionsBar, isInputLocked */
// The start screen, the line about the GM, and the notice inside the story when a turn did not come back.
(() => {
  const el = id => document.getElementById(id);
  const say = (key, vars) => T(['webview', 'start', key].join('.'), vars);
  const hub = el('start-hub');
  if (!hub) return;
  let status = null;
  let failure = null;
  let restored = false;
  let wasOpen = false;
  let heroName = '';
  // The newest reply, and the end of the story, when the failure was reported.
  let seen;
  let storyEnd = '';

  // ----- Views -----
  function show(view, focus = true) {
    hub.dataset.view = view;
    for (const part of hub.querySelectorAll('.start-view')) part.hidden = part.dataset.view !== view;
    hub.scrollTop = 0;
    if (focus) hub.querySelector(`.start-view[data-view="${view}"] :is(h1, h2)`)?.focus();
  }
  for (const button of hub.querySelectorAll('[data-start-view]')) {
    button.addEventListener('click', () => show(button.dataset.startView));
  }
  hub.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || hub.classList.contains('world-genesis-open')) return;
    if (hub.dataset.view !== 'home') show(hub.dataset.view === 'genre' ? 'new' : 'home');
    else if (messageHistory.length) el('start-hub-resume-btn')?.click();
  });
  el('start-hub-first-btn')?.addEventListener('click', () => el('start-hub-demo-btn')?.click());
  el('start-hub-resume-btn')?.addEventListener('click', () => freeInput?.focus());

  const lastReply = () => messageHistory.filter(entry => entry.role === 'gm').at(-1);
  /** The last thing the story said, short enough for one glance. */
  function lastLine() {
    const line = String(lastReply()?.content || '').split('\n').map(text => text.replace(/[*_#>`]/g, '').trim()).filter(Boolean).at(-1) || '';
    return line.length > 120 ? `${line.slice(0, 119)}…` : line;
  }
  function sync(open, hasStory) {
    if (open) {
      // A hero without a story yet comes before the sample.
      const ready = !hasStory && Boolean(heroName);
      el('start-hub-ready').hidden = !ready;
      el('start-hub-ready-name').textContent = heroName;
      el('start-hub-first').hidden = hasStory || ready;
      // The first sample already has its own button above.
      el('start-hub-samples-name').textContent = say(hasStory || ready ? 'samples' : 'moreSamples');
      const place = el('shell-where')?.textContent || '';
      const count = messageHistory.filter(entry => entry.role === 'gm').length;
      el('start-hub-resume-where').textContent = [place === 'LoreRelay' ? '' : place, count ? say('replies', { count }) : ''].filter(Boolean).join(' · ');
      el('start-hub-resume-line').textContent = lastLine();
      if (!wasOpen) {
        show('home', hasStory);
        if (hasStory) el('start-hub-resume-btn').focus();
      }
    }
    wasOpen = open;
  }

  // ----- Which AI is the GM -----
  const nameOf = value => {
    const name = say(`gm.name.${value.provider}`);
    return value.model ? `${name} (${value.model})` : name;
  };
  function gmSentence() {
    if (!status.folder) return say('gm.folder');
    return say(`gm.${status.state}`, { name: nameOf(status) });
  }
  function drawGm() {
    if (!status) return;
    el('start-gm').dataset.state = status.folder ? status.state : 'unset';
    el('start-gm-text').textContent = gmSentence();
    const button = el('start-gm-btn');
    button.textContent = say(!status.folder ? 'gm.chooseFolder' : status.state === 'unset' ? 'gm.choose' : 'gm.change');
    button.dataset.host = status.folder ? 'gm' : 'folder';
    const help = el('settings-gm-btn-help');
    if (help) help.textContent = gmSentence();
  }
  const ask = target => vscode.postMessage({ type: 'openSettingsTarget', target });
  el('start-gm-btn')?.addEventListener('click', event => ask(event.currentTarget.dataset.host));

  // ----- A turn that did not come back -----
  function clearFailure() {
    failure = null;
    el('turn-failed')?.remove();
  }
  /** Another story, or an earlier point of this one: what failed must not be sent there. */
  function forget() {
    clearFailure();
    window.gmLastSend = undefined;
  }
  const endOfStory = () => JSON.stringify(messageHistory.slice(-2).map(entry => [entry.role, entry.content]));
  function resend() {
    if (isInputLocked()) return;
    const last = window.gmLastSend;
    // The words are back in the box, perhaps corrected by now: send what is written there.
    if (restored && freeInput.value.trim()) { sendFreeInput(); return; }
    if (!last) return;
    optionsBar.innerHTML = '';
    vscode.postMessage(last);
    showGmLoading();
  }
  function button(key, run, main) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = main ? 'start-main' : 'start-plain';
    node.textContent = say(key);
    node.addEventListener('click', run);
    return node;
  }
  function drawFailure() {
    el('turn-failed')?.remove();
    if (!failure) return;
    const box = document.createElement('div');
    box.id = 'turn-failed';
    box.setAttribute('role', 'alert');
    const line = (text, className) => {
      const node = document.createElement('p');
      node.textContent = text;
      if (className) node.className = className;
      box.appendChild(node);
    };
    line(say(failure.kind === 'saved' ? 'fail.savedTitle' : 'fail.title'), 'turn-failed-title');
    line(say(`fail.${failure.kind}`, { name: status ? nameOf(status) : 'GM' }));
    if (failure.detail) line(failure.detail, 'turn-failed-detail');
    const buttons = document.createElement('div');
    buttons.className = 'start-buttons';
    // The words belong to the adventure before: no button sends them into the one that is open now.
    const again = !['saved', 'moved'].includes(failure.kind) && (restored || window.gmLastSend);
    const fix = failure.kind === 'folder' ? 'folder' : ['saved', 'busy', 'blocked', 'moved'].includes(failure.kind) ? '' : 'gm';
    const fixFirst = ['unset', 'login', 'limit', 'start', 'model', 'folder'].includes(failure.kind);
    const parts = [];
    if (again) parts.push(button('fail.again', resend, !fixFirst));
    if (fix) parts.push(button(fix === 'folder' ? 'gm.chooseFolder' : failure.kind === 'unset' ? 'gm.choose' : 'fail.fix', () => ask(fix), fixFirst));
    if (fixFirst) parts.reverse();
    for (const part of parts) buttons.appendChild(part);
    if (parts.length) box.appendChild(buttons);
    chatLog.appendChild(box);
  }
  function failed(reason) {
    seen = lastReply()?.id;
    storyEnd = endOfStory();
    const known = ['unset', 'login', 'limit', 'start', 'model', 'timeout', 'reply', 'saved', 'busy', 'folder', 'blocked', 'moved'];
    failure = { kind: known.includes(reason?.kind) ? reason.kind : 'unknown', detail: reason?.detail || '' };
    restored = Boolean(window.gmPendingInput) && freeInput?.value === window.gmPendingInput.text;
    drawFailure();
    scrollToBottom();
  }

  window.addEventListener('message', ({ data }) => {
    if (data?.type === 'gmStatus') {
      status = data.status;
      drawGm();
      if (failure) drawFailure();
    }
    if (data?.type === 'localeBundle') setTimeout(() => {
      drawGm();
      if (failure) drawFailure();
      if (wasOpen) sync(true, messageHistory.length > 0);
    }, 0);
    // A redrawn log starts empty; the notice belongs to its end until the next try.
    if (data?.type === 'gameStateUpdate' || data?.type === 'parlorSessionUpdate') setTimeout(() => {
      if (!failure) return;
      const whole = data.fullHistory || data.type === 'parlorSessionUpdate';
      if (whole ? endOfStory() !== storyEnd : failure.kind !== 'saved' && lastReply()?.id !== seen) forget();
      else if (!el('turn-failed')) drawFailure();
    }, 0);
  });
  window.LoreRelayStart = {
    show, sync, clearFailure, forget,
    failed,
    /** Made or loaded while this screen is open: go back to where the adventure can begin. */
    hero(characters, activeId) {
      const list = Array.isArray(characters) ? characters : [];
      const hero = list.find(item => item.id === activeId) || list.find(item => item.controlledBy === 'player');
      const added = !heroName && Boolean(hero?.name);
      heroName = hero?.name || '';
      if (!wasOpen) return;
      const empty = messageHistory.length === 0;
      sync(true, !empty);
      if (added && empty && hub.dataset.view === 'new') show('home');
    },
    cards: has => { el('start-hub-need-card').hidden = has; },
  };
  show('home', false);
  vscode.postMessage({ type: 'getGmStatus' });
})();
