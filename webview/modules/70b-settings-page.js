/* global vscode, activateStatusPane, requestImageGenForm */
// The settings page. The controls keep their ids and handlers; this file only shows, hides and searches their rows.
// A hidden row keeps its controls and their values: the game rules are saved by reading every one of them.
(() => {
    const el = id => document.getElementById(id);
    const page = el('settings-page');
    if (!page) return;
    const toggle = el('header-secondary-toggle'), search = el('settings-search'), main = page.querySelector('.set-main');
    const all = selector => Array.from(page.querySelectorAll(selector));
    let category = 'story';
    // What the folded parts looked like before a search opened them.
    let folds = null;
    let wasParlor = false;

    const parlor = () => document.body.classList.contains('profile-parlor');
    const gone = node => node.classList.contains('hidden') || node.style.display === 'none';
    /** Whether the row exists for this adventure at all. */
    function available(row) {
        if (row.dataset.parlor === (parlor() ? 'hide' : 'only')) return false;
        // The way to play decides these; what was set for them is kept.
        const style = document.body.dataset.playStyle || 'unset';
        if (row.dataset.style === 'numbers' && style === 'story' || row.dataset.style === 'single' && style !== 'unset') return false;
        const watched = row.dataset.watch && el(row.dataset.watch);
        return !watched || !gone(watched);
    }
    const parentRow = row => (row.dataset.parent && el(row.dataset.parent)?.closest('.set-row')) || null;
    /** A row under a setting that is off is folded away. */
    const unfolded = row => !row.dataset.parent || (el(row.dataset.parent)?.checked === true && unfolded(parentRow(row)));

    const plain = text => String(text || '').normalize('NFKC').toLowerCase();
    const wordsOf = row => plain([
        row.querySelector('.set-text')?.textContent,
        ...Array.from(row.querySelectorAll('option, .gr-event-list label, .theme-btn'), node => node.textContent),
        row.dataset.alias,
    ].join('\n'));

    function render() {
        const query = plain(search.value).trim();
        const rows = all('.set-row');
        const usable = new Set(rows.filter(available));
        const shown = new Set();
        for (const row of usable) {
            if (!query) { if (unfolded(row)) shown.add(row); continue; }
            // A found child brings its parent along, so that it can be switched on.
            if (wordsOf(row).includes(query)) for (let found = row; found; found = parentRow(found)) shown.add(found);
        }
        for (const row of rows) row.hidden = !shown.has(row);

        const holds = node => rows.some(row => node.contains(row) && shown.has(row));
        const sections = all('.set-main > section');
        const stocked = new Set(sections.filter(section => rows.some(row => section.contains(row) && usable.has(row) && unfolded(row))).map(s => s.dataset.cat));
        if (!stocked.has(category)) category = sections.find(s => stocked.has(s.dataset.cat))?.dataset.cat || category;
        for (const section of sections) section.hidden = query ? !holds(section) : section.dataset.cat !== category;
        for (const button of all('.set-cats [data-cat]')) {
            button.hidden = !stocked.has(button.dataset.cat);
            button.setAttribute('aria-current', !query && button.dataset.cat === category ? 'true' : 'false');
        }

        const details = all('.set-more');
        if (query) {
            folds ??= new Map(details.map(part => [part, part.open]));
            for (const part of details) part.open = holds(part);
        } else if (folds) {
            for (const [part, open] of folds) part.open = open;
            folds = null;
        }
        for (const part of details) part.hidden = !holds(part);
        el('settings-none').hidden = !query || shown.size > 0;
    }

    function open(wanted) {
        if (wanted) { category = wanted; search.value = ''; }
        if (!page.open) {
            page.showModal();
            // The picture form is filled from the file each time, so that saving it never writes blanks.
            wasParlor = parlor();
            if (!wasParlor) requestImageGenForm();
        }
        toggle?.setAttribute('aria-expanded', 'true');
        render();
    }
    function close() {
        if (page.open) page.close();
        toggle?.setAttribute('aria-expanded', 'false');
    }
    function leave() {
        close();
        toggle?.focus();
    }

    toggle?.addEventListener('click', () => open());
    el('settings-close')?.addEventListener('click', leave);
    // Escape: first empties the search box, then closes the page.
    search.addEventListener('keydown', event => {
        // While an input method is composing, Escape belongs to it.
        if (event.key !== 'Escape' || event.isComposing || !search.value) return;
        event.preventDefault();
        search.value = '';
        render();
    });
    page.addEventListener('cancel', () => setTimeout(() => toggle?.focus(), 0));
    page.addEventListener('close', () => {
        toggle?.setAttribute('aria-expanded', 'false');
        search.value = '';
    });
    search.addEventListener('input', () => { render(); main.scrollTop = 0; });
    for (const button of all('.set-cats [data-cat]')) {
        button.addEventListener('click', () => {
            category = button.dataset.cat;
            search.value = '';
            render();
            main.scrollTop = 0;
        });
    }
    page.addEventListener('change', () => render());

    // These open something the page would cover, so the page goes first.
    for (const id of ['mod-manager-btn', 'remote-play-btn', 'parlor-settings-btn', 'quickstart-btn', 'start-hub-home-btn', 'experience-profile-btn']) {
        el(id)?.addEventListener('click', close, true);
    }
    el('quickstart-btn')?.addEventListener('click', () => window.LoreRelay?.openQuickstart?.());
    for (const button of all('[data-open-pane]')) {
        button.addEventListener('click', () => {
            close();
            activateStatusPane(button.dataset.openPane, true);
            const tab = document.querySelector(`#status-tabs:not(.single) .tab-btn[data-target="${button.dataset.openPane}"]`);
            (tab || el('shell-side-close'))?.focus();
        });
    }
    for (const button of all('[data-host]')) {
        button.addEventListener('click', () => vscode.postMessage({ type: 'openSettingsTarget', target: button.dataset.host }));
    }

    // Availability and words change from outside the page: profile, language, relay mode, loaded rules.
    const watcher = new MutationObserver(() => {
        if (!page.open) return;
        // Leaving a character chat brings the picture settings back, not yet filled.
        if (wasParlor && !parlor()) requestImageGenForm();
        wasParlor = parlor();
        render();
    });
    watcher.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    for (const id of new Set(all('.set-row[data-watch]').map(row => row.dataset.watch))) {
        if (el(id)) watcher.observe(el(id), { attributes: true, attributeFilter: ['class', 'style'] });
    }
    window.addEventListener('message', event => {
        if (['gameRules', 'localeBundle'].includes(event.data?.type)) setTimeout(() => { if (page.open) render(); }, 0);
    });

    window.LoreRelaySettings = { open, close };
})();
