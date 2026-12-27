/* global T, vscode */
// The way to play: chosen where an adventure begins, and changed in the settings. The host keeps it with the rules of the adventure.
(() => {
    const el = id => document.getElementById(id), L = key => T(['webview', 'playStyle', key].join('.'));
    const STYLES = ['techniques', 'story'];
    const choosers = ['start-style', 'quickstart-style'].map(el).filter(Boolean);
    let style = STYLES[0], touched = false;
    const words = (tag, key) => { const e = document.createElement(tag); e.textContent = L(key); e.dataset.i18n = `webview.playStyle.${key}`; return e; };
    const show = () => { for (const input of choosers.flatMap(box => [...box.querySelectorAll('input')])) input.checked = input.value === style; };
    for (const box of choosers) {
        box.append(words('legend', 'title'), ...STYLES.map(value => {
            const label = document.createElement('label'), input = document.createElement('input');
            input.type = 'radio'; input.name = box.id; input.value = value;
            input.addEventListener('change', () => { style = value; touched = true; show(); });
            label.append(input, words('b', value), words('small', `${value}Desc`));
            return label;
        }));
    }
    show();
    const reset = () => { style = STYLES[0]; touched = false; show(); };
    window.LoreRelayPlayStyle = {
        chosen: () => style, reset,
        /** An adventure begins with what is chosen here. `shown`: the choice was on screen, so it counts for a new adventure even if left as it was. */
        begin(shown) { vscode.postMessage({ type: 'newAdventurePlayStyle', style, shown: shown === true, touched }); reset(); },
    };

    // ── The settings ──
    const select = el('gr-play-style'), now = el('gr-play-style-now'), refused = el('gr-play-style-refused');
    if (!select) return;
    const before = select.querySelector('option[value="unset"]');
    let rules;
    function explain() {
        const key = !rules || rules.playStyle === 'story' ? 'storyKeeps' : select.value === 'unset' ? 'asBeforeDesc' : rules.playStyle === 'techniques' && rules.enableStoryCombat ? 'battleScreen' : '';
        now.textContent = rules && key ? L(key) : '';
    }
    select.addEventListener('change', () => {
        refused.textContent = '';
        if (!rules || window.replyWaitBlocks?.()) { vscode.postMessage({ type: 'getGameRules' }); return; }
        vscode.postMessage({ type: 'updateGameRules', rules: { playStyle: select.value } });
    });
    el('settings-page')?.addEventListener('close', () => { refused.textContent = ''; });
    window.addEventListener('message', ({ data }) => {
        if (data?.type === 'gameRules' && data.rules) {
            rules = data.rules;
            document.body.dataset.playStyle = rules.playStyle || 'unset';
            const shown = data.playStyle?.shown || rules.playStyle || 'unset';
            // Only an adventure whose single settings fit neither way can go back to them.
            before.hidden = before.disabled = shown !== 'unset' && data.playStyle?.before !== 'unset';
            select.value = shown;
            explain();
        }
        if (data?.type === 'playStyleRefused') { refused.textContent = data.reason; window.showNarrativeStatus?.(data.reason); }
        if (data?.type === 'localeBundle') setTimeout(explain, 0);
    });
})();
