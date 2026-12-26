/* global T, vscode */
// Kept objects, the shelf, and the adventure so far (1.95). Everything shown here is put in as text, never as markup.
(() => {
    const PAGE = 100;
    let view = { items: [], shelfName: '', shelfSize: 12 }, sections = [], shown = PAGE, newestFirst = true, person = '', kind = '', timer;
    const L = (key, args) => T(['webview', 'keepsakes', key].join('.'), args);
    const send = (action, extra = {}) => vscode.postMessage({ type: 'keepsakes', action, ...extra });
    const node = (tag, text, className) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; };
    const button = (text, fn, className = 'small-btn') => { const e = node('button', text, className); e.type = 'button'; e.onclick = fn; return e; };
    const picture = (item, className) => {
        if (!item.image) return node('span', item.icon, className + ' keepsake-icon');
        const img = node('img', undefined, className); img.src = item.image; img.alt = ''; return img;
    };
    const lock = (row) => { const e = node('span', '🔒'); e.title = L('private'); e.setAttribute('aria-label', L('private')); return row.private ? e : ''; };
    const when = (item) => [item.day === undefined ? '' : L('day', { day: item.day }), item.area || ''].filter(Boolean).join(' ');

    // ── One window for an object and for reading a conversation again ──
    function openDialog(id, title) {
        let dialog = document.getElementById(id);
        if (!dialog) { dialog = node('dialog', undefined, 'keepsake-dialog'); dialog.id = id; document.body.append(dialog); }
        const head = node('div', undefined, 'keepsake-dialog-head');
        head.append(node('h3', title), button(L('close'), () => dialog.close()));
        dialog.setAttribute('aria-label', title);
        dialog.replaceChildren(head);
        if (!dialog.open) dialog.showModal();
        return dialog;
    }
    function read(entryId) { send('read', { entryId }); }
    window.openAdventureTalk = read;
    function drawTalk(page) {
        const dialog = openDialog('talk-reader', L('talk')), body = node('div', undefined, 'talk-lines');
        if (!page.lines.length) body.append(node('p', L('noTalk')));
        for (const line of page.lines) {
            const row = node('article', undefined, 'talk-line ' + (line.role === 'user' ? 'user' : 'gm')), who = node('strong', T(line.role === 'user' ? 'webview.sender.player' : 'webview.sender.gm') + ' ');
            who.append(lock(line)); row.append(who, node('p', line.text));
            if (line.image) { const img = node('img'); img.src = line.image; img.alt = ''; row.append(img); }
            body.append(row);
        }
        const foot = node('div', undefined, 'keepsake-actions');
        const step = (key, id) => { const b = button(L(key), () => read(id)); b.disabled = !id; return b; };
        foot.append(step('previous', page.previous), step('next', page.next));
        if (page.lines.some(l => document.getElementById('msg-' + l.id))) foot.append(button(L('showInLog'), () => {
            dialog.close(); document.getElementById('msg-' + page.id)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }));
        dialog.append(body, foot); body.scrollTop = 0;
    }
    function openItem(id) {
        const item = view.items.find(i => i.id === id);
        if (!item) return;
        const dialog = openDialog('keepsake-detail', item.name);
        dialog.dataset.item = id;
        const act = (key, action) => button(L(key), () => { dialog.close(); send(action, { id }); });
        dialog.append(picture(item, 'keepsake-large'));
        const about = [item.from && L('fromWhom', { name: item.from }), when(item)].filter(Boolean).join(' · ');
        const line = node('p', about); line.prepend(lock(item)); dialog.append(line);
        if (item.gone) dialog.append(node('p', L('isGone')));
        const form = node('form', undefined, 'keepsake-form'), fields = {};
        for (const [key, max, value] of [['name', 60, item.name], ['from', 60, item.from], ['note', 300, item.note], ['icon', 16, item.ownIcon]]) {
            const label = node('label', L(key)), input = node(key === 'note' ? 'textarea' : 'input');
            input.maxLength = max; input.value = value; if (key === 'name') input.required = true; if (key === 'icon') input.placeholder = item.icon;
            label.append(input); form.append(label); fields[key] = input;
        }
        const save = node('button', L('save'), 'small-btn primary'); save.type = 'submit'; form.append(save);
        form.onsubmit = (e) => { e.preventDefault(); dialog.close(); send('edit', { id, ...Object.fromEntries(Object.entries(fields).map(([k, i]) => [k, i.value])) }); };
        const actions = node('div', undefined, 'keepsake-actions');
        actions.append(button(L('read'), () => { dialog.close(); read(item.turnId); }));
        if (item.shelf !== undefined) actions.append(act('earlier', 'earlier'), act('later', 'later'), act('unshelve', 'unshelve'));
        else if (!item.gone) actions.append(act('shelve', 'shelve'));
        actions.append(act(item.gone ? 'markBack' : 'markGone', item.gone ? 'back' : 'gone'), act('forget', 'decline'));
        dialog.append(actions, form);
    }

    function offer(item) {
        const box = node('div', undefined, 'keepsake-offer'); box.dataset.item = item.id;
        const words = node('span', item.icon + ' ' + L('offer', { name: item.name })); words.prepend(lock(item));
        box.append(words);
        if (item.twin) box.append(node('small', L('twin')));
        box.append(button(L('keep'), () => send('keep', { id: item.id }), 'small-btn primary'), button(L('decline'), () => send('decline', { id: item.id })));
        return box;
    }
    function drawOffers() {
        document.querySelectorAll('#chat-log .keepsake-offer').forEach(e => e.remove());
        for (const item of view.items) if (item.state === 'offered') document.getElementById('msg-' + item.turnId)?.append(offer(item));
    }

    function drawShelf() {
        const root = document.getElementById('keepsake-shelf');
        if (!root) return;
        const kept = view.items.filter(i => i.state === 'kept'), offered = view.items.filter(i => i.state === 'offered');
        const shelf = kept.filter(i => i.shelf !== undefined).sort((a, b) => a.shelf - b.shelf);
        const card = (item) => {
            const b = button('', () => openItem(item.id), 'keepsake-card'); b.title = [item.name, item.note].filter(Boolean).join('\n');
            b.append(picture(item, 'keepsake-picture'), node('span', item.name, 'keepsake-name'), lock(item)); return b;
        };
        const group = (title, items) => {
            const box = node('details'), list = node('div', undefined, 'keepsake-grid');
            list.append(...items.map(card)); box.append(node('summary', title + ' (' + items.length + ')'), list); return box;
        };
        const open = [...root.querySelectorAll('details')].map(d => d.open);
        const title = node('h3', (view.shelfName || L('shelf'))), name = node('input');
        name.value = view.shelfName; name.maxLength = 40; name.placeholder = L('shelfName'); name.setAttribute('aria-label', L('shelfName'));
        name.onchange = () => send('shelfName', { name: name.value });
        const board = node('div', undefined, 'keepsake-grid keepsake-board'); board.append(...shelf.map(card));
        root.replaceChildren(title);
        if (kept.length) root.append(board, name); else root.append(node('p', L('empty'), 'empty-text'));
        if (offered.length) { const box = node('div'); box.append(node('h4', L('offers')), ...offered.map(offer)); root.append(box); }
        const rest = kept.filter(i => i.shelf === undefined && !i.gone), gone = kept.filter(i => i.gone);
        if (rest.length) root.append(group(L('notShown'), rest));
        if (gone.length) root.append(group(L('goneItems'), gone));
        root.querySelectorAll('details').forEach((d, i) => { d.open = open[i] ?? false; });
    }

    const rowText = (row) => row.kind === 'meeting' ? L('met', { name: row.people[0] })
        : row.kind === 'promise' ? L('promise.' + (row.status || 'open'), { name: row.people[0], text: row.texts[0] })
            : row.kind === 'fight' ? T(['webview', 'techniques', 'ends', row.status].join('.'), { foes: row.texts[0] })
            : row.kind === 'keepsake' ? L(row.gone ? 'gotGone' : 'got', { name: row.texts[0] }) : row.texts.join(' / ');
    const ICON = { meeting: '👋', promise: '🤝', memory: '💭', contact: '✉️', rumor: '🗣️', change: '🏘️', keepsake: '🎁', fight: '⚔️' };
    function drawRecap() {
        const root = document.getElementById('adventure-recap');
        if (!root) return;
        const all = sections.flatMap(s => s.rows), people = [...new Set(all.flatMap(r => r.people))].sort();
        if (person && !people.includes(person)) person = '';
        const select = (label, none, values, value, change) => {
            const e = node('select'); e.setAttribute('aria-label', label);
            for (const [v, text] of [['', none], ...values]) { const o = node('option', text); o.value = v; e.append(o); }
            e.value = value; e.onchange = () => { change(e.value); shown = PAGE; drawRecap(); }; return e;
        };
        const bar = node('div', undefined, 'keepsake-actions');
        bar.append(select(L('person'), L('allPeople'), people.map(p => [p, p]), person, v => { person = v; }),
            select(L('kind'), L('allKinds'), Object.keys(ICON).map(k => [k, L('kinds.' + k)]), kind, v => { kind = v; }),
            button(L(newestFirst ? 'newest' : 'oldest'), () => { newestFirst = !newestFirst; shown = PAGE; drawRecap(); }));
        root.replaceChildren(node('h3', L('recap')), bar);
        const picked = sections.map(s => ({ ...s, rows: s.rows.filter(r => (!person || r.people.includes(person)) && (!kind || r.kind === kind)) }))
            .filter(s => s.rows.length || (!person && !kind && s.day !== undefined));
        if (newestFirst) picked.reverse();
        if (!picked.length) root.append(node('p', L('recapEmpty'), 'empty-text'));
        let left = shown;
        for (const s of picked) {
            if (left <= 0) break;
            const box = node('section', undefined, 'recap-section'), list = node('ul');
            box.append(node('h4', [s.day === undefined ? '' : L('day', { day: s.day }), s.area || (s.day === undefined ? L('somewhere') : L('road'))].filter(Boolean).join(' ')));
            for (const row of (newestFirst ? [...s.rows].reverse() : s.rows).slice(0, left)) {
                const item = node('li'), b = button(ICON[row.kind] + ' ' + rowText(row), () => read(row.entryId), 'recap-row');
                b.append(lock(row)); item.append(b); list.append(item);
            }
            left -= Math.max(1, s.rows.length); box.append(list); root.append(box);
        }
        if (left < 0 || picked.reduce((n, s) => n + Math.max(1, s.rows.length), 0) > shown) root.append(button(L('more'), () => { shown += PAGE; drawRecap(); }));
    }
    window.adventureUi = { node, button, lock, openDialog, rowText, icon: ICON };
    const visible = () => document.getElementById('pane-memory')?.classList.contains('active');
    window.loadAdventureRecap = () => send('recap');
    window.keepAsKeepsake = (entryId) => send('add', { entryId });
    window.addEventListener('message', (e) => {
        const msg = e.data || {};
        if (msg.type === 'keepsakesView') { view = msg; drawOffers(); drawShelf(); if (visible()) send('recap'); }
        if (msg.type === 'recapView') { sections = msg.sections || []; drawRecap(); }
        if (msg.type === 'talkPage') drawTalk(msg);
        if (msg.type === 'keepsakesError') { window.showNarrativeStatus?.(msg.error); const s = document.getElementById('keepsake-status'); if (s) s.textContent = msg.error; }
        else if (msg.type === 'keepsakesView') { const s = document.getElementById('keepsake-status'); if (s) s.textContent = ''; }
        if (msg.type === 'gameStateUpdate') { clearTimeout(timer); timer = setTimeout(() => send('view'), 150); }
        // The words are put in place by a listener that may come after this one.
        if (msg.type === 'localeBundle') setTimeout(() => { drawOffers(); drawShelf(); drawRecap(); }, 0);
    });
    window.addEventListener('DOMContentLoaded', () => send('view'));
})();
