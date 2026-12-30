/* global T, vscode */
// The way to play: chosen where an adventure begins, and changed in the settings. The host keeps it with the rules of the adventure.
(() => {
    const el = id => document.getElementById(id), L = key => T(['webview', 'playStyle', key].join('.'));
    const STYLES = ['techniques', 'stats', 'story'], STATS = ['power', 'speed', 'guard', 'heart'], ORDINARY = 3, MAX = 5, TOTAL = 12, FREE_MAX = 10;
    const S = (key, args) => T(['webview', 'stats', key].join('.'), args), ordinary = () => Object.fromEntries(STATS.map(k => [k, ORDINARY]));
    const choosers = ['start-style', 'quickstart-style'].map(el).filter(Boolean);
    let style = STYLES[0], touched = false, stats = ordinary(), statsSet = false, limitsOff = false;
    const words = (tag, key) => { const e = document.createElement(tag); e.textContent = L(key); e.dataset.i18n = `webview.playStyle.${key}`; return e; };
    /** The four stats with a button on either side. `change` gets the new ones; `off` says why they stay as they are, if they do. */
    function statRows(box, values, change, off) {
        const make = (tag, text, name) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (name) e.className = name; return e; };
        const left = TOTAL - STATS.reduce((n, k) => n + values[k], 0), focus = document.activeElement?.dataset?.stat, rows = STATS.map((k) => {
            const row = make('div', undefined, 'stat-row'), name = make('span', undefined, 'stat-name');
            name.append(make('b', S(k)), make('small', S(k + 'Desc')));
            const step = (by, sign, key, stop) => {
                const b = make('button', sign, 'stat-step'); b.type = 'button'; b.dataset.stat = box.id + k + by; b.disabled = Boolean(off) || stop; b.setAttribute('aria-label', S(key, { name: S(k) }));
                b.addEventListener('click', () => change({ ...values, [k]: values[k] + by })); return b;
            };
            const now = make('output', String(values[k]));
            row.append(name, step(-1, '−', 'lower', values[k] <= 1), now, step(1, '＋', 'raise', values[k] >= (limitsOff ? FREE_MAX : MAX) || !limitsOff && left <= 0));
            return row;
        });
        const note = make('small', off || (limitsOff ? S('free', { max: FREE_MAX }) : left > 0 ? S('left', { n: left }) : S('none')), 'stat-note'); note.setAttribute('role', 'status');
        box.replaceChildren(...rows, note);
        const again = focus && [...box.querySelectorAll('button')].find(b => b.dataset.stat === focus);
        // At the end of the way the other button of the pair takes over, so the keyboard does not lose its place.
        if (again) (again.disabled ? [...again.parentElement.querySelectorAll('button')].find(b => !b.disabled) : again)?.focus();
    }
    const statBoxes = [];
    const show = () => {
        for (const input of choosers.flatMap(box => [...box.querySelectorAll('input')])) input.checked = input.value === style;
        for (const box of statBoxes) { box.hidden = style !== 'stats'; if (!box.hidden) statRows(box, stats, (next) => { stats = next; statsSet = touched = true; show(); }); }
    };
    for (const box of choosers) {
        box.append(words('legend', 'title'), ...STYLES.map(value => {
            const label = document.createElement('label'), input = document.createElement('input');
            input.type = 'radio'; input.name = box.id; input.value = value;
            input.addEventListener('change', () => { style = value; touched = true; show(); });
            label.append(input, words('b', value), words('small', `${value}Desc`));
            return label;
        }));
        const own = document.createElement('div'); own.id = box.id + '-stats'; own.className = 'stat-box'; box.append(own); statBoxes.push(own);
    }
    show();
    const reset = () => { style = STYLES[0]; touched = false; stats = ordinary(); statsSet = false; show(); };
    window.LoreRelayPlayStyle = {
        chosen: () => style, reset,
        stats: () => style === 'stats' ? { ...stats } : undefined,
        /** An adventure begins with what is chosen here. `shown`: the choice was on screen, so it counts for a new adventure even if left as it was.
         *  Stats nobody set are not sent: a story under way keeps its own. */
        begin(shown) { vscode.postMessage({ type: 'newAdventurePlayStyle', style, shown: shown === true, touched, ...(style === 'stats' && statsSet ? { stats: { ...stats } } : {}) }); reset(); },
    };

    // ── The stats of this adventure, beside its techniques ──
    const own = el('hero-stats');
    let saved, saving, played, inFight = false, heldFor = '';
    function drawOwn() {
        if (!own) return;
        own.hidden = !saved || played !== 'stats';
        if (own.hidden) return;
        const title = document.createElement('h3'), about = document.createElement('p'), box = document.createElement('div');
        title.textContent = S('title'); about.textContent = S('about'); about.className = 'inline-help'; box.className = 'stat-box'; box.id = 'hero-stats-box';
        const old = own.querySelector('.stat-box');
        if (!old) own.replaceChildren(title, about, box); else { own.querySelector('h3').textContent = title.textContent; own.querySelector('p').textContent = about.textContent; }
        statRows(old || box, saved, (next) => {
            if (window.replyWaitBlocks?.()) return;
            saved = next; heldFor = ''; drawOwn();
            clearTimeout(saving);
            // Several presses in a row are saved once.
            saving = setTimeout(() => {
                saving = undefined;
                vscode.postMessage(window.replyWaitBlocks?.() ? { type: 'getGameRules' } : { type: 'updateGameRules', rules: { heroStats: { base: saved } } });
            }, 250);
        }, inFight ? S('inFight') : heldFor);
    }
    window.addEventListener('message', ({ data }) => {
        if (data?.type === 'gameRules' && data.rules) {
            played = data.rules.playStyle;
            const lifted = data.rules.techniqueLimitsOff === true;
            if (lifted !== limitsOff) { limitsOff = lifted; if (!lifted && (STATS.some(k => stats[k] > MAX) || STATS.reduce((n, k) => n + stats[k], 0) > TOTAL)) { stats = ordinary(); statsSet = false; } show(); }
            if (data.playStyle?.stats && !saving) saved = data.playStyle.stats;
            drawOwn();
        }
        if (data?.type === 'techniquesView') {
            const fight = Boolean(data.fight);
            if (fight !== inFight) { inFight = fight; heldFor = ''; drawOwn(); }
            // The limits are lifted beside the techniques; what the stats come to follows.
            if (saved && data.limitsOff !== undefined && data.limitsOff !== limitsOff) vscode.postMessage({ type: 'getGameRules' });
        }
        if (data?.type === 'heroStatsRefused') { heldFor = data.reason; clearTimeout(saving); saving = undefined; window.showNarrativeStatus?.(data.reason); drawOwn(); }
        if (data?.type === 'localeBundle') setTimeout(() => { show(); drawOwn(); }, 0);
    });

    // ── The settings ──
    const select = el('gr-play-style'), now = el('gr-play-style-now'), refused = el('gr-play-style-refused');
    if (!select) return;
    const before = select.querySelector('option[value="unset"]');
    let rules;
    function explain() {
        const key = !rules || rules.playStyle === 'story' ? 'storyKeeps' : select.value === 'unset' ? 'asBeforeDesc' : rules.playStyle !== 'unset' && rules.enableStoryCombat ? 'battleScreen' : rules.playStyle === 'stats' ? 'statsWhere' : '';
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
