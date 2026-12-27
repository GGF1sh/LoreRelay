// "Say it in one line": the world, the hero and the opening are made from one sentence.
(function initQuickstart() {
  const dialog = document.getElementById('quickstart-modal');
  if (!dialog) return;
  const el = id => document.getElementById(id);
  const prompt = el('quickstart-prompt');
  const start = el('quickstart-start-btn');
  const loading = el('quickstart-loading');
  const error = el('quickstart-error');
  const examples = el('quickstart-examples');

  function busy(on) {
    loading.hidden = !on;
    start.disabled = on;
    prompt.readOnly = on;
    el('quickstart-style').disabled = on;
  }

  // The same genres as the start screen, as sentences to change.
  function drawExamples() {
    examples.replaceChildren(...['beginnerFantasy', 'postApocalypse', 'cyberpunk', 'urbanFantasy'].map(key => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'start-hub-preset-chip';
      chip.textContent = T(['webview', 'startHub', `preset${key[0].toUpperCase()}${key.slice(1)}`].join('.'));
      chip.addEventListener('click', () => {
        if (prompt.readOnly) return;
        prompt.value = T(['webview', 'startPreset', key].join('.'));
        error.textContent = '';
        prompt.focus();
      });
      return chip;
    }));
  }

  function openQuickstart() {
    drawExamples();
    error.textContent = '';
    if (!dialog.open) dialog.showModal();
    prompt.focus();
  }

  window.LoreRelay = window.LoreRelay || {};
  window.LoreRelay.openQuickstart = openQuickstart;

  // Closing while the GM is writing only hides the window; the result still arrives.
  el('quickstart-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  prompt.addEventListener('input', () => { error.textContent = ''; });

  start.addEventListener('click', () => {
    const text = prompt.value.trim();
    if (!text) {
      error.textContent = T('webview.quickstart.empty');
      prompt.focus();
      return;
    }
    error.textContent = '';
    busy(true);
    vscode.postMessage({ type: 'runQuickstart', prompt: text, overwrite: el('quickstart-overwrite-cb').checked, playStyle: window.LoreRelayPlayStyle.chosen(), stats: window.LoreRelayPlayStyle.stats() });
  });

  window.addEventListener('message', ({ data }) => {
    if (data?.type !== 'quickstartEnd') return;
    busy(false);
    if (data.success) {
      prompt.value = '';
      el('quickstart-overwrite-cb').checked = false;
      window.LoreRelayPlayStyle.reset();
      dialog.close();
      resumeCurrentSession();
    } else if (!data.canceled) {
      const kind = data.failure?.kind || 'unknown';
      error.textContent = `${T('webview.quickstart.failed')} ${T(['webview', 'start', 'fail', kind].join('.'), { name: 'GM' })}`;
      if (!dialog.open) dialog.showModal();
    }
  });
})();
