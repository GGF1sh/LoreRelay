/* global T, vscode, activateStatusPane, messageHistory, experienceProfile, isInputLocked */
// The four places beside the story, the look, and the actions for the newest reply.
// Panes keep their own ids and renderers; this file only decides which of them are in view.
(() => {
  const GROUPS = {
    now: ['pane-status'],
    people: ['pane-people', 'pane-character', 'pane-party'],
    map: ['pane-world', 'pane-powers', 'pane-vehicles'],
    memory: ['pane-memory', 'pane-ooc'],
    // For people who make adventures: no rail button, opened from the settings page.
    maker: ['pane-lorebook', 'pane-inspector', 'pane-director'],
  };
  const LOOKS = { night: 'lookNight', book: 'lookBook' };
  const root = document.documentElement;
  const el = id => document.getElementById(id);
  const label = (key, vars) => T(['webview', 'shell', key].join('.'), vars);
  const tabs = () => Array.from(document.querySelectorAll('#status-tabs .tab-btn'));
  const allowed = tab => !tab.classList.contains('profile-parlor-hidden') && !tab.classList.contains('hidden');
  const groupOf = pane => Object.keys(GROUPS).find(name => GROUPS[name].includes(pane)) || 'now';
  const paneShown = () => el('status-area')?.dataset.activePane || document.querySelector('#status-area .tab-pane.active')?.id || 'pane-status';
  const isWide = () => window.LoreRelayResponsive?.getMode() === 'wide';
  const lastPane = {};
  let look = LOOKS[document.body.dataset.look] ? document.body.dataset.look : 'night';
  // Kept only for the wide layout. A drawer over the story always starts closed.
  const saved = root.dataset.side;
  let wideOpen = Boolean(GROUPS[saved]);
  let widePane = GROUPS[saved]?.[0] || '';
  let wasWide = false;
  let ready = false;
  let noteOpen = false;
  // The four buttons are explained once, until the player answers or uses one of them.
  let guided = root.dataset.guided === '1';

  const isOpen = () => (isWide() ? wideOpen : Boolean(window.LoreRelayResponsive?.isDrawerOpen()));
  const save = () => vscode.postMessage({ type: 'setUiShell', look, side: wideOpen ? groupOf(widePane) : '', guided });

  const usablePanes = group => GROUPS[group].filter(pane => tabs().some(tab => tab.dataset.target === pane && allowed(tab)));

  // Where the keyboard goes when the part it was in is no longer shown.
  function focusPlace(pane) {
    const single = el('status-tabs')?.classList.contains('single');
    const tab = single ? null : tabs().find(item => item.dataset.target === pane);
    (tab || document.querySelector(`#shell-rail [data-group="${groupOf(pane)}"]`) || el('header-secondary-toggle'))?.focus();
  }

  function sync() {
    const pane = paneShown();
    const tab = tabs().find(item => item.dataset.target === pane);
    // A tab that just became unusable must not stay open, and its rail button follows.
    if (tab && !allowed(tab)) {
      const fallback = usablePanes(groupOf(pane))[0] || tabs().find(item => allowed(item))?.dataset.target;
      if (fallback && fallback !== pane) {
        const held = isOpen() && (document.activeElement === tab || el(pane)?.contains(document.activeElement));
        activateStatusPane(fallback);
        if (held) focusPlace(fallback);
        return;
      }
    }
    // Other start-up code syncs before the page is ready; what it shows then is nobody's choice.
    if (ready) {
      const back = isWide() && !wasWide;
      wasWide = isWide();
      if (wasWide && wideOpen) {
        // Whatever a drawer showed meanwhile, the wide layout gets its own pane back.
        if (back && paneShown() !== widePane && tabs().some(tab => tab.dataset.target === widePane && allowed(tab))) {
          activateStatusPane(widePane); // syncs again
          return;
        }
        widePane = paneShown();
      }
    }
    const group = groupOf(pane);
    const open = isOpen();
    lastPane[group] = pane;
    root.dataset.side = open ? group : '';
    const usable = {};
    const shown = [];
    for (const tab of tabs()) {
      const own = groupOf(tab.dataset.target);
      if (allowed(tab)) usable[own] = true;
      tab.classList.toggle('group-hidden', own !== group);
      if (own === group && allowed(tab)) shown.push(tab);
    }
    el('status-tabs')?.classList.toggle('single', shown.length < 2);
    const tools = el('presentation-tool-tabs');
    if (tools) {
      tools.hidden = !shown.some(tab => tools.contains(tab));
      if (shown.some(tab => tools.contains(tab) && tab.dataset.target === pane)) tools.open = true;
    }
    const leaveMaker = el('shell-side-close');
    if (leaveMaker) leaveMaker.hidden = !(open && group === 'maker');
    const title = el('shell-side-title');
    if (title) title.textContent = label(group);
    for (const button of document.querySelectorAll('#shell-rail [data-group]')) {
      const held = document.activeElement === button;
      button.hidden = !usable[button.dataset.group];
      if (held && button.hidden) focusPlace(pane);
      button.setAttribute('aria-expanded', open && button.dataset.group === group ? 'true' : 'false');
    }
    const guide = el('shell-guide');
    if (guide) guide.hidden = guided;
    for (const row of document.querySelectorAll('#shell-guide [data-guide]')) row.hidden = !usable[row.dataset.guide];
    document.body.dataset.look = look;
    const other = look === 'night' ? 'book' : 'night';
    const button = el('shell-look-btn');
    if (button) button.title = label('switchLook', { look: label(LOOKS[other]) });
    const select = el('shell-look-select');
    if (select) select.value = look;
  }

  function open(group) {
    const usable = usablePanes(group);
    if (!usable.length) return;
    const wanted = usable.includes(lastPane[group]) ? lastPane[group] : usable[0];
    if (paneShown() !== wanted || group !== 'now') activateStatusPane(wanted);
    reveal();
  }

  function reveal() {
    if (isWide()) {
      wideOpen = true;
      sync();
      save();
    } else {
      window.LoreRelayResponsive?.openDrawer();
      sync();
    }
  }

  function close() {
    if (isWide()) {
      wideOpen = false;
      sync();
      save();
    } else {
      window.LoreRelayResponsive?.closeDrawer();
      sync();
    }
  }

  function endGuide() {
    if (guided) return;
    const held = el('shell-guide')?.contains(document.activeElement);
    guided = true;
    sync();
    save();
    if (held) el('free-input')?.focus();
  }

  function setLook(value) {
    look = LOOKS[value] ? value : 'night';
    sync();
    save();
  }

  function syncPlace() {
    const read = id => {
      const text = (el(id)?.textContent || '').trim();
      return /^-*$/.test(text) ? '' : text;
    };
    // A character chat has no place or time of its own; the adventure's would mislead.
    const parlor = experienceProfile === 'parlor';
    const where = (parlor ? newestReply()?.sender || T('webview.parlor.modeLabel') : read('status-location')) || 'LoreRelay';
    const when = parlor ? '' : read('status-time');
    if (el('shell-where') && el('shell-where').textContent !== where) el('shell-where').textContent = where;
    if (el('shell-when') && el('shell-when').textContent !== when) el('shell-when').textContent = when;
  }

  const newestReply = () => [...messageHistory].reverse().find(entry => entry && entry.role === 'gm' && entry.id);
  function syncStory() {
    const actions = el('turn-actions');
    if (actions) actions.hidden = !newestReply();
    syncNote();
    syncPlace();
  }

  // The note stays in sight for as long as it will go out with the next message.
  function syncNote() {
    const row = el('authors-note-row');
    if (row) row.hidden = !noteOpen && !el('authors-note-input')?.value.trim();
  }
  function showNote() {
    noteOpen = true;
    syncNote();
    el('authors-note-input')?.focus();
  }

  window.LoreRelayShell = {
    sync, reveal, showNote,
    railButton: () => document.querySelector(`#shell-rail [data-group="${groupOf(paneShown())}"]`) || el('header-secondary-toggle'),
    followPresentation: preset => {
      if (preset === 'management' && !isOpen()) reveal();
      if (preset === 'cinematic' && isOpen()) close();
    },
  };

  window.addEventListener('DOMContentLoaded', () => {
    ready = true;
    sync();
    syncPlace();
    syncStory();

    el('shell-rail')?.addEventListener('click', event => {
      const button = event.target instanceof Element ? event.target.closest('[data-group]') : null;
      if (!button) return;
      endGuide();
      if (button.getAttribute('aria-expanded') === 'true') close();
      else open(button.dataset.group);
    });
    el('shell-place')?.addEventListener('click', () => open(document.querySelector('#shell-rail [data-group]:not([hidden])')?.dataset.group || 'now'));
    el('shell-guide-close')?.addEventListener('click', endGuide);
    el('shell-guide')?.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      endGuide();
    });
    el('shell-look-btn')?.addEventListener('click', () => setLook(look === 'night' ? 'book' : 'night'));
    el('shell-look-select')?.addEventListener('change', event => setLook(event.target.value));
    el('turn-fork')?.addEventListener('click', () => { if (isInputLocked()) return; const entry = newestReply(); if (entry) window.startWorldLine?.(entry.id); });
    el('turn-keep')?.addEventListener('click', () => { const entry = newestReply(); if (entry) window.keepAsKeepsake?.(entry.id); });
    el('note-open-btn')?.addEventListener('click', showNote);
    el('authors-note-input')?.addEventListener('blur', () => { noteOpen = false; syncNote(); });
    // Dice and calculator sit in a small tray directly above the input.
    const tray = el('dice-tray');
    const closeTray = () => {
      tray.hidden = true;
      document.querySelector('#presentation-action-tools > summary')?.focus();
    };
    el('dice-open-btn')?.addEventListener('click', () => {
      if (!tray) return;
      tray.hidden = false;
      el('dice-custom-btn')?.focus();
    });
    el('dice-tray-close')?.addEventListener('click', closeTray);
    tray?.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeTray();
    });
    el('shell-side-close')?.addEventListener('click', () => { close(); el('header-secondary-toggle')?.focus(); });
    // Menus close once something in them has been chosen, or when the player goes elsewhere.
    document.addEventListener('click', event => {
      const menu = el('presentation-action-tools');
      if (!menu?.open || !(event.target instanceof Element)) return;
      if (!menu.contains(event.target) || event.target.closest('button')) menu.open = false;
    });

    const watch = (id, run) => { if (el(id)) new MutationObserver(run).observe(el(id), { childList: true, characterData: true, subtree: true }); };
    watch('status-location', syncPlace);
    watch('status-time', syncPlace);
    const log = el('chat-log');
    if (log) {
      new MutationObserver(syncStory).observe(log, { childList: true });
      // Opening a panel narrows the text and makes it longer; stay on the newest line if we were on it.
      let atEnd = true;
      log.addEventListener('scroll', () => { atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40; }, { passive: true });
      new ResizeObserver(() => { if (atEnd) log.scrollTop = log.scrollHeight; }).observe(log);
    }
    // Labels made here follow the language like the rest of the page.
    new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['lang'] });
  });
})();
