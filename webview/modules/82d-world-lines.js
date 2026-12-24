/* global T, vscode */
// World lines (1.97): the stories that part from one another, drawn from left to right, and two of them side by side. Every name goes in as text.
(() => {
    const STEP = 96, GAP = 44, LANE = 132, TOP = 74, LEFT = 60, CARD = 206, CARD_H = 84, FAR = 5;
    const COLOURS = 6, ICON = { arrival: '📍', chapter: '📖' };
    const { node, button, lock, openDialog, rowText, icon } = window.adventureUi;
    let view = { lines: [], forks: [] }, picked = null, talk = null, compared = null, editing = '', seenWidth = 0, timer;
    const L = (key, args) => T(['webview', 'worldLines', key].join('.'), args);
    const send = (action, extra = {}) => vscode.postMessage({ type: 'worldLines', action, ...extra });
    const svg = (tag, attrs, text) => {
        const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
        if (text !== undefined) e.textContent = text;
        return e;
    };
    const chars = (text) => Array.from(text), cut = (text, max) => (chars(text).length > max ? chars(text).slice(0, max - 1).join('') + '…' : text);
    const lineOf = (id) => view.lines.find(l => l.id === id), currentLine = () => view.lines.find(l => l.current);
    const drawn = () => view.lines.filter(l => l.now), listed = () => view.lines.filter(l => !l.now && !l.hidden), hidden = () => view.lines.filter(l => l.hidden && !l.current);
    const nowText = (now) => [now.day === undefined ? '' : T('webview.keepsakes.day', { day: now.day }), now.area, L('turns', { count: now.turns })].filter(Boolean).join(' · ');
    const colour = (line) => (line.current ? ' now' : ' line-' + drawn().indexOf(line) % COLOURS);
    const forkAt = (turn, entryId) => view.forks.find(f => f.turn === turn && f.entryId === entryId);
    const markText = (m) => (m.kind === 'arrival' || m.kind === 'chapter' ? m.text : m.kind === 'meeting' ? T('webview.keepsakes.met', { name: m.text })
        : m.kind === 'promise' ? m.text + (m.status ? ' — ' + L('status.' + m.status) : '') : rowText({ kind: m.kind, texts: [m.text], people: [], status: m.status, gone: m.gone }));
    const markIcon = (m) => ICON[m.kind] || icon[m.kind];

    // ── The map ──
    /** Turns where nothing happened are drawn close together. The same turn stands at the same place in every line. */
    function columns(lines) {
        const turns = [...new Set(lines.flatMap(l => [l.from ? l.start : 1, l.end, ...l.points.map(p => p.turn)]).filter(n => n > 0))].sort((a, b) => a - b), at = new Map();
        let x = LEFT;
        turns.forEach((turn, i) => { if (i) x += STEP + (turn - turns[i - 1] > FAR ? GAP : 0); at.set(turn, x); });
        return { turns, at, end: x + 70 };
    }
    function act(g, label, attrs, fn) {
        for (const [k, v] of Object.entries({ tabindex: 0, role: 'button', 'aria-label': label, ...attrs })) g.setAttribute(k, v);
        g.append(svg('title', {}, label));
        g.addEventListener('click', fn);
        g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } });
        return g;
    }
    function draw(root) {
        const lines = drawn(), { turns, at, end } = columns(lines), laneOf = new Map(lines.map((l, i) => [l.id, TOP + i * LANE]));
        const width = end + CARD + 16, height = TOP + (lines.length - 1) * LANE + 78;
        const picture = svg('svg', { viewBox: `0 0 ${width} ${height}`, width, height, class: 'lines-picture', role: 'group', 'aria-label': L('title') });
        const back = svg('g', {}), front = svg('g', {});
        picture.append(back, front);
        for (const line of [...lines].sort((a, b) => Number(a.current) - Number(b.current))) {
            const y = laneOf.get(line.id), tone = colour(line), start = line.from ? at.get(line.start) : at.get(1) ?? LEFT, last = Math.max(at.get(line.end) ?? start, line.from ? start + 88 : start);
            const from = line.from ? laneOf.get(line.from) : y;
            back.append(svg('path', { d: line.from ? `M${start} ${from}C${start + 10} ${from + 70} ${start + 4} ${y} ${start + 64} ${y}H${last}` : `M${start} ${y}H${last}`, class: 'lines-way' + tone }),
                svg('path', { d: `M${last} ${y}H${end}`, class: 'lines-way rest' + tone }));
            // How many turns lie between two places that are far apart.
            const own = turns.filter(t => t >= (line.from ? line.start : 1) && t <= line.end && (t === line.end || t === line.start || t === 1 || line.points.some(p => p.turn === t) || lines.some(o => o.from === line.id && o.start === t)));
            own.forEach((t, i) => { if (i && t - own[i - 1] > FAR) front.append(svg('text', { x: (at.get(own[i - 1]) + at.get(t)) / 2, y: y - 9, class: 'lines-gap' }, L('gap', { count: t - own[i - 1] - 1 }))); });
        }
        for (const line of lines) {
            const y = laneOf.get(line.id), tone = colour(line);
            const places = new Map(line.points.map(p => [p.turn, { ...p }]));
            for (const f of view.forks) {
                // A fork stands on the line that others leave there.
                if (lines.some(o => o.from === line.id && o.start === f.turn)) places.set(f.turn, { ...(places.get(f.turn) || { turn: f.turn, marks: [] }), entryId: f.entryId, fork: f });
            }
            // Lines leave a fork downwards, so its words stand above. The others take the free side.
            const row = [...places.values()].sort((a, b) => a.turn - b.turn);
            row.forEach((p, i) => { p.above = Boolean(p.fork) || (i > 0 && !row[i - 1].above && !row[i + 1]?.fork); });
            row.forEach((p, i) => {
                const x = at.get(p.turn), above = p.above, main = p.marks[0];
                const near = (step) => { let j = i + step; while (row[j] && row[j].above !== above) j += step; return row[j] ? Math.abs(at.get(row[j].turn) - x) : 999; };
                const room = Math.max(5, Math.min(12, Math.floor((Math.min(near(-1), near(1)) - 8) / 13)));
                const words = p.fork ? p.fork.name || p.fork.text : main.text, rest = p.marks.length - (p.fork ? 0 : 1);
                const full = [L('turn', { turn: p.turn }), p.fork ? L('forkPoint') + ' ' + words : '', ...p.marks.map(m => markText(m) + (m.private ? ' 🔒' : ''))].filter(Boolean).join('\n');
                const chosen = picked?.entryId === p.entryId && picked.line === line.id;
                const g = act(svg('g', { class: 'lines-place' + tone + (p.fork ? ' fork' : '') + (chosen ? ' picked' : '') }), full, { 'aria-pressed': chosen, 'data-key': line.id + p.entryId }, () => choose(line.id, p));
                const icons = p.marks.slice(0, 3).map(markIcon).join('') + (p.marks.some(m => m.private) ? '🔒' : '');
                g.append(svg('rect', { x: x - 46, y: above ? y - 50 : y - 14, width: 92, height: 64, class: 'lines-hit' }), svg('circle', { cx: x, cy: y, r: p.fork ? 11 : 8 }));
                if (icons) g.append(svg('text', { x, y: above ? y - 36 : y + 30, class: 'lines-icons' }, icons + (rest > 0 && !p.fork ? ' +' + rest : '')));
                g.append(svg('text', { x, y: above ? y - 18 : y + (icons ? 48 : 30), class: 'lines-words' }, cut(words, room)));
                front.append(g);
            });
            const chosen = picked?.line === line.id && !picked.entryId;
            const card = act(svg('g', { class: 'lines-card' + tone + (chosen ? ' picked' : '') }), [line.name, nowText(line.now), line.current ? L('here') : ''].filter(Boolean).join('\n'),
                { 'aria-pressed': chosen, 'data-key': line.id }, () => pickLine(line.id));
            card.append(svg('rect', { x: end, y: y - CARD_H / 2, width: CARD, height: CARD_H, rx: 10 }), svg('text', { x: end + 14, y: y - 15, class: 'lines-name' }, cut(line.name, 12)),
                svg('text', { x: end + 14, y: y + 7 }, cut(nowText(line.now), 17)), svg('text', { x: end + 14, y: y + 29, class: 'lines-state' }, line.current ? '● ' + L('here') : line.note ? '📝 ' + cut(line.note, 13) : played(line)));
            front.append(card);
        }
        const box = node('div', undefined, 'lines-map');
        box.append(picture); root.append(box);
    }
    const played = (line) => { const d = new Date(line.playedAt); return Number.isNaN(d.getTime()) ? '' : L('played', { date: d.toLocaleDateString() }); };

    // ── What is picked ──
    function pickLine(id) { picked = { line: id }; talk = null; compared = null; editing = ''; redraw(id); }
    function choose(line, point) { picked = { line, entryId: point.entryId, turn: point.turn }; talk = null; compared = null; editing = ''; send('read', { line, entryId: point.entryId }); redraw(line + point.entryId); }
    function read(line, entryId) { talk = null; picked = { line, entryId }; send('read', { line, entryId }); redraw(); }
    const actions = (...items) => { const bar = node('div', undefined, 'keepsake-actions'); bar.append(...items.filter(Boolean)); return bar; };
    function form(fields, done) {
        const f = node('form', undefined, 'keepsake-form'), inputs = {};
        for (const [key, max, value, tag] of fields) {
            const label = node('label', L(key)), input = node(tag || 'input');
            input.maxLength = max; input.value = value; label.append(input); f.append(label); inputs[key] = input;
        }
        const save = node('button', T('webview.keepsakes.save'), 'small-btn primary'); save.type = 'submit';
        f.append(actions(save, button(L('cancel'), () => { editing = ''; redraw(); })));
        f.onsubmit = (e) => { e.preventDefault(); editing = ''; done(Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value]))); };
        return f;
    }
    function lineDetails(root, line) {
        root.append(node('h4', line.name), node('p', [line.now ? nowText(line.now) : '', played(line)].filter(Boolean).join(' · '), 'empty-text'));
        if (line.note) root.append(node('p', line.note, 'lines-note'));
        if (line.broken) root.append(node('p', L('error.damaged')));
        const others = drawn().filter(l => l.id !== line.id);
        root.append(actions(
            line.current ? node('strong', '● ' + L('here')) : !line.broken && !line.hidden && button(L('switch'), () => { say(L('moving')); send('switch', { line: line.id }); }, 'small-btn primary'),
            button(L('edit'), () => { editing = 'line'; redraw(); }),
            !line.current && button(L(line.hidden ? 'show' : 'hide'), () => { picked = null; send(line.hidden ? 'show' : 'hide', { line: line.id }); }),
            !line.current && line.hidden && button(L('remove'), () => send('remove', { line: line.id }))));
        if (editing === 'line') root.append(form([['name', 40, line.ownName], ['note', 200, line.note, 'textarea']], v => send('name', { line: line.id, ...v })));
        if (line.now && others.length) {
            root.append(node('h5', L('compareWith')), actions(...others.map(o => button(o.name, () => {
                compared = { waiting: true }; send('compare', { line: line.id, other: o.id }); redraw();
            }))));
        }
        const points = line.points || [];
        if (points.length) {
            const list = node('ul', undefined, 'chart-rows');
            for (const p of points) for (const m of p.marks) {
                const item = node('li'), b = button(markIcon(m) + ' ' + markText(m), () => choose(line.id, p), 'recap-row');
                b.append(lock(m)); item.append(b); list.append(item);
            }
            root.append(node('h5', L('points')), list);
        }
    }
    function talkDetails(root, line) {
        root.append(button('‹ ' + line.name, () => pickLine(line.id)));
        const fork = picked.turn && forkAt(picked.turn, picked.entryId);
        if (fork) {
            root.append(node('h4', '⎇ ' + (fork.name || L('forkPoint'))));
            if (editing === 'fork') root.append(form([['name', 40, fork.name]], v => send('forkName', { entryId: fork.entryId, turn: fork.turn, ...v })));
            else root.append(button(L('nameFork'), () => { editing = 'fork'; redraw(); }));
        }
        if (!talk) { root.append(node('p', L('loading'), 'empty-text')); return; }
        const body = node('div', undefined, 'talk-lines');
        if (!talk.lines.length) body.append(node('p', T('webview.keepsakes.noTalk')));
        for (const l of talk.lines) {
            const row = node('article', undefined, 'talk-line ' + (l.role === 'user' ? 'user' : 'gm')), who = node('strong', T(l.role === 'user' ? 'webview.sender.player' : 'webview.sender.gm') + ' ');
            who.append(lock(l)); row.append(who, node('p', l.text));
            if (l.image) { const img = node('img'); img.src = l.image; img.alt = ''; row.append(img); }
            body.append(row);
        }
        const step = (key, id) => { const b = button(T(['webview', 'keepsakes', key].join('.')), () => read(line.id, id)); b.disabled = !id; return b; };
        root.append(body, actions(step('previous', talk.previous), step('next', talk.next)));
        if (talk.canFork) root.append(button('⎇ ' + L('fork'), () => { say(L('moving')); send('fork', { line: line.id, entryId: talk.reply }); }, 'small-btn primary'));
        else if (talk.reply) root.append(node('p', L('error.unrecorded'), 'empty-text'));
    }
    function compareDetails(root) {
        if (compared.waiting) { root.append(node('p', L('loading'), 'empty-text')); return; }
        const pair = [lineOf(compared.a), lineOf(compared.b)];
        if (!pair[0] || !pair[1]) return;
        root.append(button('‹ ' + pair[0].name, () => pickLine(pair[0].id)), node('h4', L('compare')));
        const table = node('table', undefined, 'lines-compare'), head = node('tr'), top = node('thead'), rows = node('tbody');
        for (const l of pair) { const th = node('th', l.name, 'lines-tone' + colour(l)); th.scope = 'col'; head.append(th); }
        top.append(head); table.append(top, rows);
        const cell = (items, line, more) => {
            const td = node('td');
            if (!items.length) td.append(node('span', L('nothing'), 'empty-text'));
            for (const i of items) {
                const text = [i.kind ? icon[i.kind] : '', i.text, i.status ? '— ' + L('status.' + i.status) : '', i.gone ? '— ' + L('lost') : ''].filter(Boolean).join(' ');
                const e = i.entryId ? button(text, () => { compared = null; read(line.id, i.entryId); }, 'recap-row') : node('p', text);
                e.append(lock(i)); td.append(e);
            }
            if (more) td.append(node('p', L('more', { count: more }), 'empty-text'));
            return td;
        };
        const row = (title, a, b) => { const t = node('tr'), th = node('th', title), r = node('tr'); th.colSpan = 2; th.scope = 'rowgroup'; t.append(th); r.append(a, b); rows.append(t, r); };
        for (const r of compared.rows) row(L('row.' + r.key), cell(r.a, pair[0], r.more?.[0]), cell(r.b, pair[1], r.more?.[1]));
        if (!compared.rows.length) root.append(node('p', L('same')));
        row(L('row.now'), node('td', nowText(compared.now[0])), node('td', nowText(compared.now[1])));
        if (compared.fork) root.append(node('p', L('partedAt', { turn: compared.fork.turn, text: compared.fork.text }), 'empty-text'));
        else root.append(node('p', L('neverOne'), 'empty-text'));
        root.append(table);
    }
    function details(root) {
        const line = picked && lineOf(picked.line);
        if (compared) compareDetails(root);
        else if (line && picked.entryId) talkDetails(root, line);
        else if (line) lineDetails(root, line);
        else root.append(node('p', L('hint')), node('p', L('howTo'), 'empty-text'));
    }
    function lists(root) {
        const names = (title, lines) => { if (lines.length) root.append(node('h5', title), actions(...lines.map((l) => { const b = button((l.current ? '● ' : '') + l.name, () => pickLine(l.id)); b.setAttribute('aria-pressed', picked?.line === l.id); return b; }))); };
        names(L('all'), drawn());
        names(L('notDrawn'), listed());
        names(L('hidden'), hidden());
    }

    const dialogOf = () => { const d = document.getElementById('world-lines'); return d?.open ? d : null; };
    function redraw(focusKey) {
        const dialog = dialogOf();
        if (!dialog) return;
        const old = dialog.querySelector('.chart-body'), side = dialog.querySelector('.chart-details'), key = JSON.stringify([picked, Boolean(compared)]);
        const focused = focusKey || (old.contains(document.activeElement) ? document.activeElement.dataset?.key : ''), top = side?.dataset.for === key ? side.scrollTop : 0, oldMap = old.querySelector('.lines-map');
        const x = oldMap?.scrollLeft, y = oldMap?.scrollTop;
        const body = node('div', undefined, 'chart-body lines-body'), left = node('div', undefined, 'chart-left'), right = node('div', undefined, 'chart-details');
        right.dataset.for = key;
        if (drawn().length) draw(left);
        lists(left); details(right); body.append(left, right); old.replaceWith(body);
        right.scrollTop = top;
        const map = left.querySelector('.lines-map');
        // The end of the stories is where one looks first. After that the place is kept.
        if (map) { map.scrollLeft = seenWidth ? x ?? 0 : map.scrollWidth; map.scrollTop = y ?? 0; if (drawn().length) seenWidth = map.scrollWidth; }
        if (editing) right.querySelector('form input')?.focus();
        else if (focused) [...body.querySelectorAll('[data-key]')].find(e => e.dataset.key === focused)?.focus({ preventScroll: true });
    }
    function open() {
        picked = null; talk = null; compared = null; editing = ''; seenWidth = 0;
        const dialog = openDialog('world-lines', '⎇ ' + L('title'));
        dialog.classList.add('chart-dialog');
        const status = node('p'); status.setAttribute('role', 'status'); status.id = 'world-lines-status';
        dialog.append(status, node('div', undefined, 'chart-body'));
        redraw(); send('view');
    }
    function panel() {
        const root = document.getElementById('world-lines-panel');
        if (!root) return;
        const now = currentLine(), others = view.lines.filter(l => !l.hidden).length - 1;
        root.replaceChildren(node('h3', '⎇ ' + L('title')));
        root.append(node('p', now && others > 0 ? L('summary', { name: now.name, count: others }) : L('howTo'), now && others > 0 ? undefined : 'empty-text'), button(L('open'), open, 'small-btn primary'));
    }
    const say = (text) => { for (const id of ['world-lines-status', 'keepsake-status']) { const e = document.getElementById(id); if (e) e.textContent = text; } };
    const wanted = () => document.getElementById('pane-memory')?.classList.contains('active') || dialogOf();
    window.loadWorldLines = () => send('view');
    window.startWorldLine = (entryId) => send('fork', { entryId, from: 'log' });
    window.addEventListener('message', (e) => {
        const msg = e.data || {};
        if (msg.type === 'worldLinesView') {
            view = msg; say(''); panel();
            if (picked && !lineOf(picked.line)) picked = null;
            if (!editing) redraw();
        }
        if (msg.type === 'worldLineTalk' && picked?.line === msg.line && picked.entryId === msg.id) { talk = msg; if (!editing) redraw(); }
        if (msg.type === 'worldLinesCompared') { compared = msg; redraw(); }
        if (msg.type === 'worldLinesOpen') open();
        // The next words are the first of the new story.
        if (msg.type === 'worldLineStarted') { dialogOf()?.close(); document.getElementById('free-input')?.focus(); }
        if (msg.type === 'worldLinesError') { if (compared?.waiting) compared = null; say(msg.error); redraw(); }
        if (msg.type === 'gameStateUpdate') { clearTimeout(timer); timer = setTimeout(() => { if (wanted()) send('view'); }, 250); }
        if (msg.type === 'localeBundle') setTimeout(() => { panel(); if (!editing) redraw(); }, 0);
    });
})();
