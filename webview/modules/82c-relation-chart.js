/* global T, vscode */
// The relationship chart (1.96): who the protagonist knows and what ties them. Drawn as SVG; every name goes in as text.
(() => {
    const W = 1000, H = 700, CX = W / 2, CY = 330, R = 25, TONES = ['family', 'warm', 'rival', 'work'];
    const { node, button, lock, openDialog, rowText, icon } = window.adventureUi;
    let view = { people: [], ties: [], me: '' }, picked = '', editing = '', timer;
    const L = (key, args) => T(['webview', 'chart', key].join('.'), args);
    const send = (action, extra = {}) => vscode.postMessage({ type: 'relationChart', action, ...extra });
    const svg = (tag, attrs, text) => {
        const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
        if (text !== undefined) e.textContent = text;
        return e;
    };
    const chars = (text) => Array.from(text);
    const cut = (text, max) => (chars(text).length > max ? chars(text).slice(0, max - 1).join('') + '…' : text);
    const width = (text, size) => chars(text).reduce((n, c) => n + (c.codePointAt(0) < 0x2000 ? 0.6 : 1.05), 0) * size;
    const personOf = (id) => view.people.find(p => p.id === id);
    const nameOf = (id) => (id === 'player' ? view.me || L('me') : personOf(id)?.name || L('unnamed'));
    const tieWith = (id) => view.ties.find(t => t.a === 'player' && t.b === id);
    /** What stands on the line. The records' own word is used only when nobody put it into words. */
    const words = (tie, person) => tie?.tie || (tie?.removed || !person?.bond ? '' : L('bond.' + person.bond));

    // ── Places ──
    /** Fixed by the order of meeting: one ring, or two when there are many. */
    function places(ids) {
        const at = new Map([['player', { x: CX, y: CY }]]), inner = ids.length <= 10 ? 0 : Math.min(8, Math.floor(ids.length / 3));
        const ring = (list, rx, ry, turn) => list.forEach((id, i) => {
            const angle = -Math.PI / 2 + turn + i * 2 * Math.PI / list.length;
            at.set(id, { x: CX + rx * Math.cos(angle), y: CY + ry * Math.sin(angle) });
        });
        ring(ids.slice(0, inner), 215, 150, Math.PI / (ids.length - inner));
        ring(ids.slice(inner), inner ? 435 : ids.length > 6 ? 340 : 240, inner ? 285 : ids.length > 6 ? 235 : 180, 0);
        return at;
    }
    /** A line between two others bends around the protagonist in the middle. */
    function curve(a, b) {
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, off = Math.hypot(mx - CX, my - CY), length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const centre = [a, b].some(p => p.x === CX && p.y === CY), bend = centre || off > 110 ? 0 : (110 - off) * 2;
        let nx = -(b.y - a.y) / length, ny = (b.x - a.x) / length;
        if (nx * (mx - CX) + ny * (my - CY) < 0) { nx = -nx; ny = -ny; }
        const q = { x: mx + nx * bend, y: my + ny * bend };
        return { d: `M${a.x} ${a.y} Q${q.x} ${q.y} ${b.x} ${b.y}`, point: t => ({ x: (1 - t) ** 2 * a.x + 2 * t * (1 - t) * q.x + t * t * b.x, y: (1 - t) ** 2 * a.y + 2 * t * (1 - t) * q.y + t * t * b.y }) };
    }
    const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    /** A free place for the words along their line, or beside it when they matter now. Without one they are left to the person's details. */
    function placeWords(line, text, taken, beside) {
        const w = width(text, 13) + 16;
        for (const [dx, dy] of beside ? [[0, 0], [0, -30], [0, 30], [w / 2 + 14, 0], [-w / 2 - 14, 0], [0, -56], [0, 56]] : [[0, 0]]) for (const t of [0.5, 0.42, 0.58, 0.35, 0.65, 0.28, 0.72]) {
            const p = line.point(t), box = { x: p.x - w / 2 + dx, y: p.y - 12 + dy, w, h: 24 };
            if (box.x > 2 && box.x + w < W - 2 && !taken.some(o => overlap(box, o))) return box;
        }
        return undefined;
    }

    function draw(root) {
        const people = view.people.filter(p => p.drawn && !p.hidden), at = places(people.map(p => p.id));
        const picture = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-picture', role: 'group', 'aria-label': L('title') });
        const back = svg('g', {}), marks = svg('g', {}), front = svg('g', {}), clips = svg('defs', {}), taken = [];
        picture.append(clips, back, marks, front);
        const person = (id, p) => {
            const spot = at.get(id), r = p ? R : 31, name = cut(nameOf(id), 9), badge = !p ? '' : [['🤝', p.counts.promise], ['🔒', p.counts.secret], ['🎁', p.counts.gift], ['✉️', p.counts.contact]]
                .filter(([, n]) => n > 0).map(([i, n]) => i + n).join(' ');
            const g = svg('g', { class: 'chart-person' + (p && !p.met ? ' heard' : '') + (id === picked ? ' picked' : '') + (p ? '' : ' me') });
            g.append(svg('circle', { cx: spot.x, cy: spot.y, r }));
            if (p?.portrait) {
                const clip = 'chart-face-' + people.indexOf(p), shape = svg('clipPath', { id: clip });
                shape.append(svg('circle', { cx: spot.x, cy: spot.y, r: r - 2 })); clips.append(shape);
                g.append(svg('image', { href: p.portrait, x: spot.x - r, y: spot.y - r, width: 2 * r, height: 2 * r, preserveAspectRatio: 'xMidYMin slice', 'clip-path': `url(#${clip})` }));
            } else g.append(svg('text', { x: spot.x, y: spot.y + 8, class: 'chart-letter' }, p && !p.met ? '?' : chars(nameOf(id))[0]));
            g.append(svg('text', { x: spot.x, y: spot.y + r + 18, class: 'chart-name' }, name));
            if (badge) g.append(svg('text', { x: spot.x, y: spot.y - r - 7, class: 'chart-badge' }, badge));
            const w = Math.max(2 * r, width(name, 15), width(badge, 12)) + 6;
            taken.push({ x: spot.x - w / 2, y: spot.y - r - (badge ? 20 : 2), w, h: 2 * r + 26 + (badge ? 18 : 0) });
            if (!p) { g.setAttribute('aria-hidden', 'true'); return g; }
            const label = [nameOf(id), L(p.party ? 'party' : p.met ? 'met' : 'heard'), words(tieWith(id), p)].filter(Boolean).join(' · ');
            g.append(svg('title', {}, label));
            for (const [k, v] of Object.entries({ tabindex: 0, role: 'button', 'aria-label': label, 'aria-pressed': id === picked, 'data-person': id })) g.setAttribute(k, v);
            const pick = () => { picked = picked === id ? '' : id; editing = ''; redraw(id); };
            g.addEventListener('click', pick);
            g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
            return g;
        };
        front.append(person('player'), ...people.map(p => person(p.id, p)));

        const lines = people.map(p => ({ a: 'player', b: p.id, tie: tieWith(p.id), text: words(tieWith(p.id), p), count: p.rows.length, show: p.met || Boolean(tieWith(p.id)?.tie) }))
            .concat(view.ties.filter(t => t.a !== 'player').map(t => ({ a: t.a, b: t.b, tie: t, text: t.tie, count: t.told.length, show: !t.removed })))
            .filter(l => l.show && at.has(l.a) && at.has(l.b));
        const mine = l => l.a === picked || l.b === picked;
        for (const l of lines.sort((a, b) => Number(mine(b)) - Number(mine(a)) || Number(Boolean(b.tie)) - Number(Boolean(a.tie)))) {
            const line = curve(at.get(l.a), at.get(l.b)), faded = picked && !mine(l), kind = (l.tie?.tone ? ' tone-' + l.tie.tone : '') + (faded ? ' faded' : '');
            back.append(svg('path', { d: line.d, class: 'chart-line' + kind, 'stroke-width': 1.5 + Math.min(3, l.count / 3) }));
            if (!l.text || faded) continue;
            const text = cut((l.tie?.private ? '🔒' : '') + l.text, 14), box = placeWords(line, text, taken, picked);
            if (!box) continue;
            taken.push(box);
            const g = svg('g', { class: 'chart-words' + kind });
            g.append(svg('rect', { x: box.x, y: box.y, width: box.w, height: box.h, rx: 12 }), svg('text', { x: box.x + box.w / 2, y: box.y + 17 }, text));
            marks.append(g);
        }
        // Few people fill the picture too.
        const left = Math.min(...taken.map(b => b.x), CX - 300), right = Math.max(...taken.map(b => b.x + b.w), CX + 300);
        const top = Math.min(...taken.map(b => b.y)), bottom = Math.max(...taken.map(b => b.y + b.h));
        picture.setAttribute('viewBox', [left - 10, top - 10, right - left + 20, bottom - top + 20].map(Math.round).join(' '));
        root.append(picture);
    }

    // ── The person picked ──
    function tieForm(a, b, tie, done) {
        const form = node('form', undefined, 'keepsake-form chart-form'), text = node('input'), tone = node('select');
        text.maxLength = 40; text.value = tie?.tie || '';
        tone.append(...['', ...TONES].map((k) => { const o = node('option', L('tone.' + (k || 'none'))); o.value = k; return o; })); tone.value = tie?.tone || '';
        const field = (key, input) => { const label = node('label', L(key)); label.append(input); return label; };
        let other;
        if (!b) {
            other = node('select');
            for (const p of view.people) if (p.id !== a && !p.hidden) { const o = node('option', nameOf(p.id)); o.value = p.id; other.append(o); }
            form.append(field('other', other));
        }
        const save = node('button', T('webview.keepsakes.save'), 'small-btn primary'); save.type = 'submit';
        const bar = node('div', undefined, 'keepsake-actions'); bar.append(save);
        if (tie && !tie.removed && (tie.tie || tie.tone)) bar.append(button(L('removeWords'), () => { done(); send('untie', { a, b }); }));
        if (tie?.changed) bar.append(button(L(tie.told.length ? 'useStory' : 'clear'), () => { done(); send('retie', { a, b }); }));
        bar.append(button(L('cancel'), () => { done(); redraw(); }));
        form.append(field('words', text), field('colour', tone), bar);
        form.onsubmit = (e) => { e.preventDefault(); done(); send('tie', { a, b: b || other.value, tie: text.value, tone: tone.value }); };
        return form;
    }
    function tieBlock(title, a, b, tie, shown) {
        const box = node('div', undefined, 'chart-tie' + (tie?.tone ? ' tone-' + tie.tone : '')), head = node('p'), id = a + '\n' + b;
        head.append(node('strong', title + ' '), node('span', shown || L('noWords')), tie?.private ? lock(tie) : '');
        box.append(head);
        if (editing === id) { box.append(tieForm(a, b, tie, () => { editing = ''; })); return box; }
        const told = (t, key) => { const e = button(L(key, { text: t.tie }), () => window.openAdventureTalk(t.entryId), 'recap-row'); e.append(lock(t)); return e; };
        (tie?.told || []).forEach((t, i) => {
            if (i > 0) box.append(told(t, 'was'));
            else box.append(t.tie === shown ? button(T('webview.keepsakes.read'), () => window.openAdventureTalk(t.entryId), 'recap-row') : told(t, 'story'));
        });
        box.append(button(L('edit'), () => { editing = id; redraw(); }));
        return box;
    }
    function details(root) {
        const p = personOf(picked);
        if (!p) { root.append(node('p', L(view.people.length ? 'pick' : 'none')), node('p', L('legend'), 'empty-text')); return; }
        const first = p.rows.find(r => r.kind === 'meeting');
        root.append(node('h4', nameOf(p.id)), node('p', [L(p.party ? 'party' : p.met ? 'met' : 'heard'), first?.day === undefined ? '' : L('since', { day: first.day })].filter(Boolean).join(' · '), 'empty-text'));
        const tie = tieWith(p.id);
        root.append(tieBlock(L('withYou'), 'player', p.id, tie, words(tie, p)));
        for (const t of view.ties) {
            if (t.a === 'player' || (t.a !== p.id && t.b !== p.id)) continue;
            const other = t.a === p.id ? t.b : t.a;
            if (!personOf(other)?.hidden) root.append(tieBlock(nameOf(other), t.a, t.b, t, t.tie));
        }
        if (editing === 'new') root.append(tieForm(p.id, '', undefined, () => { editing = ''; }));
        else if (view.people.some(o => o.id !== p.id && !o.hidden)) root.append(button(L('addTie'), () => { editing = 'new'; redraw(); }));
        const group = (key, rows) => {
            if (!rows.length) return;
            const list = node('ul', undefined, 'chart-rows');
            for (const row of rows) {
                const text = row.kind === 'secret' ? row.text : rowText({ ...row, people: [nameOf(p.id)], texts: [row.text] });
                const item = node('li'), b = button((row.kind === 'secret' ? '💬' : icon[row.kind]) + ' ' + (row.day === undefined ? '' : T('webview.keepsakes.day', { day: row.day }) + ' ') + text, () => window.openAdventureTalk(row.entryId), 'recap-row');
                b.append(lock(row)); item.append(b); list.append(item);
            }
            root.append(node('h5', L(key)), list);
        };
        const kinds = { promises: ['promise'], secrets: ['secret'], gifts: ['keepsake'] }, known = Object.values(kinds).flat();
        for (const [key, of] of Object.entries(kinds)) group(key, p.rows.filter(r => of.includes(r.kind)));
        group('events', p.rows.filter(r => !known.includes(r.kind)));
        root.append(button(L(p.hidden ? 'show' : 'hide'), () => { if (!p.hidden) picked = ''; send(p.hidden ? 'show' : 'hide', { id: p.id }); }));
    }
    function nameList(root) {
        const names = (people) => {
            const list = node('div', undefined, 'keepsake-actions');
            list.append(...people.map((p) => { const b = button(nameOf(p.id) + (p.met ? '' : ' ?'), () => { picked = p.id; editing = ''; redraw(); }); b.setAttribute('aria-pressed', p.id === picked); return b; }));
            return list;
        };
        const shown = view.people.filter(p => p.drawn && !p.hidden), rest = view.people.filter(p => !p.drawn && !p.hidden), hidden = view.people.filter(p => p.hidden);
        if (shown.length) root.append(node('h5', L('people')), names(shown));
        if (rest.length) root.append(node('h5', L('notDrawn')), names(rest));
        if (hidden.length) root.append(node('h5', L('hiddenPeople')), names(hidden));
    }

    function redraw(focusId) {
        const dialog = document.getElementById('relation-chart');
        if (!dialog?.open) return;
        const old = dialog.querySelector('.chart-body'), side = dialog.querySelector('.chart-details');
        const focused = focusId || (old?.contains(document.activeElement) ? document.activeElement.dataset?.person : ''), kept = side?.dataset.person === picked ? side.scrollTop : 0;
        const body = node('div', undefined, 'chart-body'), left = node('div', undefined, 'chart-left'), right = node('div', undefined, 'chart-details');
        right.dataset.person = picked;
        draw(left); nameList(left); details(right); body.append(left, right);
        old.replaceWith(body); right.scrollTop = kept;
        if (focused) [...body.querySelectorAll('[data-person]')].find(e => e.tagName === 'g' && e.dataset.person === focused)?.focus();
        else if (editing) right.querySelector('form input, form select')?.focus();
    }
    function open(id) {
        picked = id && personOf(id) ? id : ''; editing = '';
        const dialog = openDialog('relation-chart', '👥 ' + L('title'));
        dialog.classList.add('chart-dialog');
        const status = node('p'); status.setAttribute('role', 'status'); status.id = 'chart-status';
        dialog.append(status, node('div', undefined, 'chart-body'));
        redraw(); send('view');
    }
    function panel() {
        const root = document.getElementById('people-panel');
        if (!root) return;
        root.setAttribute('aria-label', L('people'));
        const people = view.people.filter(p => !p.hidden), list = node('div', undefined, 'person-list');
        list.append(...people.slice(0, 12).map((p) => {
            const row = button('', () => open(p.id), 'person-row'), tie = tieWith(p.id), said = words(tie, p), about = node('span', undefined, 'person-about');
            const face = node('span', chars(nameOf(p.id))[0], 'person-face'); face.setAttribute('aria-hidden', 'true');
            const line = node('small', said || L(p.party ? 'party' : p.met ? 'met' : 'heard'));
            if (said && tie?.private) line.append(lock(tie));
            about.append(node('strong', nameOf(p.id)), line); row.append(face, about);
            return row;
        }));
        root.replaceChildren();
        if (!view.people.length) { root.append(node('p', L('none'), 'empty-text')); return; }
        root.append(list, button(L('open'), () => open(), 'small-btn primary'));
    }
    const say = (text) => { for (const id of ['people-status', 'chart-status']) { const e = document.getElementById(id); if (e) e.textContent = text; } };
    const wanted = () => document.getElementById('pane-people')?.classList.contains('active') || document.getElementById('relation-chart')?.open;
    window.loadRelationChart = () => send('view');
    window.addEventListener('message', (e) => {
        const msg = e.data || {};
        if (msg.type === 'chartView') {
            view = msg; say(''); panel();
            if (picked && !personOf(picked)) { picked = ''; editing = ''; }
            // A reply that arrives while something is being written does not take it away.
            if (!editing) redraw();
        }
        if (msg.type === 'chartError') { say(msg.error); window.showNarrativeStatus?.(msg.error); redraw(); }
        if (msg.type === 'gameStateUpdate') { clearTimeout(timer); timer = setTimeout(() => { if (wanted()) send('view'); }, 200); }
        // The words are put in place by a listener that may come after this one.
        if (msg.type === 'localeBundle') setTimeout(() => { panel(); if (!editing) redraw(); }, 0);
    });
})();
