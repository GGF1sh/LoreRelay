/* global T, vscode, freeInput, sendFreeInput, isInputLocked, resetUtteranceForm, autoGrowFreeInput */
// Techniques the player makes, and the fight under the last reply (2.2). Everything shown here is put in as text, never as markup.
(() => {
    const ACTS = ['harm', 'stop', 'weaken', 'guard', 'heal', 'move'], REACHES = ['one', 'group', 'self', 'ally'];
    const SIZES = ['small', 'medium', 'large', 'ultimate'], KINDS = ['body', 'arcane', 'machine', 'mind', 'venom'];
    const { node, button, openDialog } = window.adventureUi;
    let view = { items: [], offers: [], people: [], ended: [] }, timer, editor;
    const L = (key, args) => T(['webview', 'techniques', key].join('.'), args);
    const send = (action, extra = {}) => vscode.postMessage({ type: 'techniques', action, ...extra });
    // ── The fight ──
    function forceText(item) {
        const f = item.force, parts = [];
        if (item.acts.includes('harm')) parts.push(f.fell ? L('fells') : L('harmOf', { n: f.power }));
        parts.push(...item.acts.filter(a => a !== 'harm').map(a => L('acts.' + a)));
        parts.push(f.targets < 0 ? L('everyone') : L('reaches.' + item.reach));
        parts.push(f.rest < 0 ? L('onceAFight') : f.rest === 0 ? L('noRest') : L('restOf', { n: f.rest }));
        if (f.sure) parts.push(L('sure'));
        return parts.join(' · ');
    }
    // Moves are named by their number; `picked` is a run of them to be told as a scene.
    const SCENE_MOVES = 6, SHORT = 80;
    let picked, aim, took, wish;
    const closed = () => isInputLocked() || sending !== '';
    let sending = '', focus, live, undoing = false;
    /** Draws anew without moving the log or the keyboard from where they are. */
    function hold(draw) {
        const a = document.activeElement, logs = () => [...document.querySelectorAll('.fight-log')], was = new Map(logs().map(e => [e.dataset.fight, [e.children.length, e.scrollTop]]));
        if (a?.dataset?.fightKey) focus = a.dataset.fightKey; else if (a && a !== document.body) focus = undefined;
        draw();
        for (const e of logs()) { const [n, top] = was.get(e.dataset.fight) ?? []; e.scrollTop = n === e.children.length ? top : e.scrollHeight; }
        // Buttons are off while a move is on its way: the place is kept until they are back.
        const e = focus && [...document.querySelectorAll('[data-fight-key]')].find(x => x.dataset.fightKey === focus && !x.disabled);
        if (e) { focus = undefined; e.focus({ preventScroll: true }); }
    }
    /** Tells a screen reader of the last move; the log is drawn anew and would stay silent. */
    function announce(m) {
        if (!m && !undoing) return;
        if (!live) { live = node('div', undefined, 'fight-live'); live.setAttribute('role', 'status'); document.body.append(live); }
        live.textContent = undoing ? L('back') : moveText(m);
    }
    const say = (text) => window.showNarrativeStatus?.(text);
    /** Only one GM call runs at a time. The words stay in the field. */
    window.sceneWaits = () => { if (view.scene) say(L('sceneBusy')); return Boolean(view.scene); };
    function moveText(m) {
        const who = m.who || L('you'), parts = [m.technique ? L('moves.technique', { who, name: m.technique }) : L('moves.' + (m.act || 'none'), { who }), L('grades.' + m.grade)];
        const felt = names => { for (const x of m.felt ?? []) if (names.includes(x.slice(0, -1))) parts.push(L('felt.' + x.slice(0, -1) + (x.endsWith('+') ? 'Up' : 'Down'))); };
        felt(['speed', 'heart']);
        if (m.words) parts.splice(1, 0, L('moves.words', { words: m.words }));
        if (m.help) parts.push(L(m.help.landed ? 'moves.helped' : 'moves.helpMissed', { names: m.help.names.join('・') }));
        for (const f of m.foes) {
            if (f.harmed) parts.push(f.look === 'down' ? L('moves.fell', { name: f.name }) : f.heads ? L('moves.heads', { name: f.name, n: f.heads }) : L('moves.harmed', { name: f.name, look: L('looks.' + f.look) }));
            if (f.held) parts.push(L('moves.held', { name: f.name })); else if (f.slowed) parts.push(L('moves.slowed', { name: f.name }));
        }
        felt(['power', 'mind']);
        if (m.hit !== undefined) parts.push(L('moves.hit', { name: m.hit || L('you') }));
        felt(['guard']);
        return parts.join('');
    }
    function pick(fight, n) {
        const p = picked?.fight === fight ? picked : undefined;
        if (p && p.from === n && p.to === n) picked = undefined;
        else if (p && p.from === p.to && Math.abs(p.from - n) < SCENE_MOVES) picked = { fight, from: Math.min(p.from, n), to: Math.max(p.from, n) };
        else picked = { fight, from: n, to: n };
        redraw();
    }
    const range = (s) => s.from === s.to ? L('one', { n: s.from }) : L('several', { from: s.from, to: s.to });
    /** The moves so far, and the button that asks for a scene of those picked. */
    function record(id, moves) {
        const list = node('div', undefined, 'fight-log'); list.dataset.fight = id;
        for (const m of moves) {
            const row = button('', () => pick(id, m.n), 'fight-move'), on = picked?.fight === id && m.n >= picked.from && m.n <= picked.to;
            row.append(node('span', String(m.n), 'fight-number'), node('span', moveText(m)));
            if (m.told || !m.quick) row.append(node('span', L('told'), 'technique-tag'));
            row.setAttribute('aria-pressed', String(on)); row.dataset.fightKey = id + ' ' + m.n;
            row.disabled = view.noScenes === true;
            list.append(row);
        }
        const ask = node('div', undefined, 'fight-more'), mine = picked?.fight === id;
        if (view.scene?.fight === id) ask.append(node('small', L('sceneWait', { moves: range(view.scene) })), button(L('sceneStop'), () => send('stopScene')));
        else if (view.noScenes) ask.append(node('small', L('sceneNoGm')));
        else if (moves.length) {
            const tell = button(mine ? L('describe', { moves: range(picked) }) : L('describeNone'), () => {
                if (closed() || window.sceneWaits()) return;
                const text = freeInput.value.trim(); took = wish = text.length <= 300 ? text : '';
                sending = 'describe'; send('describe', { fight: id, from: picked.from, to: picked.to, wish: took });
            }, 'small-btn primary');
            tell.dataset.fightKey = id + ' tell'; tell.disabled = !mine || Boolean(view.scene) || closed();
            ask.append(tell, node('small', L(mine ? 'describeHint' : 'pickHint')));
        }
        return [list, ask];
    }
    function move(action, extra) {
        if (closed()) return;
        const f = view.fight, text = freeInput.value.trim();
        took = extra && text.length <= SHORT ? text : '';
        sending = 'move'; undoing = action === 'back';
        send(action, { fight: f.id, round: f.round, ...(extra ? { move: { ...extra, ...(aim === undefined ? {} : { aim }), words: took } } : {}) });
        drawFight();
    }
    const drawFight = () => hold(drawBar);
    function drawBar() {
        const root = document.getElementById('fight-bar'), f = view.fight;
        if (!root) return;
        root.hidden = !f;
        // What the GM offered before these moves no longer fits.
        document.body.classList.toggle('fight-moved', Boolean(f?.back));
        if (!f) { root.replaceChildren(); return; }
        const chip = (name, look, more, e = node('span')) => { e.className = 'fight-chip'; e.dataset.look = look; e.append(node('b', name), ' ' + [L('looks.' + look), more].filter(Boolean).join(' · ')); return e; };
        const sides = node('div', undefined, 'fight-sides'), up = f.foes.flatMap((x, i) => x.look === 'down' ? [] : [i]);
        if (!up.includes(aim)) aim = undefined;
        sides.append(...f.foes.map((x, i) => {
            const more = [x.heads ? L('heads', { n: x.heads }) : '', x.held ? L('held') : ''].filter(Boolean).join(' · ');
            if (f.over || up.length < 2 || !up.includes(i)) return chip(x.name, x.look, more);
            const e = chip(x.name, x.look, more, button('', () => { aim = i; drawFight(); }));
            e.dataset.fightKey = 'foe ' + i; e.setAttribute('aria-pressed', String((aim ?? up[0]) === i)); e.title = L('aim');
            return e;
        }), node('span', '／'), chip(L('you'), f.hero), ...f.allies.map(a => chip(a.name, a.look)));
        const [list, ask] = record(f.id, f.moves), row = node('div', undefined, 'fight-techniques'), more = node('div', undefined, 'fight-more');
        const act = (text, run, off, title) => { const e = button(text, run); e.dataset.fightKey = text; e.disabled = Boolean(off) || closed(); if (title) e.title = title; return e; };
        if (f.over) {
            more.append(node('b', L('ends.' + f.over, { foes: f.foes.map(x => x.name).join('・') })), node('small', L('goOnHint')));
            const on = act(L('goOn'), () => {
                if (closed() || window.sceneWaits()) return;
                if (!freeInput.value.trim()) { resetUtteranceForm(); freeInput.value = L('goOnWords'); }
                sendFreeInput();
            }, view.scene); on.className = 'small-btn primary';
            more.append(on);
        } else {
            for (const b of f.buttons) {
                const e = act((b.by ? b.by + ': ' : '') + b.name + (b.left ? ' (' + (b.left < 0 ? L('spent') : L('left', { n: b.left })) + ')' : ''), () => move('move', { technique: b.id, by: b.who }), b.left, b.look);
                e.className = 'small-btn fight-technique'; e.dataset.fightKey = b.id + ' ' + b.who; row.append(e);
            }
            for (const a of ['harm', 'hinder', 'talk', 'flee']) row.append(act(L('quick.' + a), () => move('move', { act: a }), a === 'talk' && !f.talk, a === 'talk' && !f.talk ? L('noTalk') : ''));
            more.append(node('small', L(f.buttons.length ? 'hint' : 'hintNone')), ...(f.absent?.length ? [node('small', L('absent', { names: f.absent.join('・') }))] : []), act(L('playOut'), () => move('playOut')), act(L('leave'), () => send('leave')));
        }
        if (f.back) more.append(act(L('back'), () => move('back')));
        root.replaceChildren(sides, list, ask, row, more, ...(view.gmCannot ? [node('p', L('gmCannot'), 'fight-cannot')] : []));
    }
    function drawEnds() {
        const log = document.getElementById('chat-log'), low = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
        const open = new Set([...document.querySelectorAll('#chat-log .fight-record')].filter(e => e.open).map(e => e.dataset.fight));
        document.querySelectorAll('#chat-log .fight-end, #chat-log .fight-record, #chat-log .fight-scene').forEach(e => e.remove());
        for (const x of view.scenes ?? []) document.getElementById('msg-' + x.turnId)?.prepend(node('div', L('sceneOf', { moves: range(x) }), 'fight-scene'));
        for (const f of view.records ?? []) {
            const box = node('details', undefined, 'fight-record'); box.dataset.fight = f.id; box.open = open.has(f.id);
            box.append(node('summary', L('record', { foes: f.foes.join('・') })), ...record(f.id, f.moves));
            document.getElementById('msg-' + f.turnId)?.append(box);
        }
        for (const f of view.ended) document.getElementById('msg-' + f.turnId)?.append(node('div', f.faded ? L('faded', { foes: f.foes.join('・') }) : L('ends.' + f.end, { foes: f.foes.join('・') }) + ' ' + L('rounds', { n: f.rounds }), 'fight-end'));
        if (low) log.scrollTop = log.scrollHeight;
    }
    function drawOffers() {
        document.querySelectorAll('#chat-log .technique-offer').forEach(e => e.remove());
        for (const o of view.offers) {
            const box = node('div', undefined, 'keepsake-offer technique-offer');
            box.append(node('span', '✨ ' + L('offer', { who: o.who || L('you'), name: o.name })), button(L('learn'), () => openEditor({ name: o.name, look: o.look, origin: o.from ? L('taughtBy', { name: o.from }) : '' }, { offerId: o.id, who: o.who }), 'small-btn primary'),
                button(L('decline'), () => send('decline', { id: o.id })));
            document.getElementById('msg-' + o.turnId)?.append(box);
        }
    }

    // ── The list ──
    const known = (item) => item.by.some(p => p.id === 'player');
    function drawList() {
        const root = document.getElementById('techniques');
        if (!root) return;
        const card = (item) => {
            const box = node('article', undefined, 'technique-card');
            const head = node('div', undefined, 'technique-head');
            head.append(node('b', item.name), item.only ? node('span', L('onlyFor', { name: item.by[0].name || L('you') }), 'technique-tag') : '', item.free ? node('span', L('lifted'), 'technique-tag') : '');
            box.append(head, node('small', L('sizes.' + item.size) + ' · ' + forceText(item)), item.look ? node('p', item.look) : '', item.origin ? node('small', L('originOf', { text: item.origin })) : '');
            if (item.free && !view.limitsOff) box.append(node('small', L('liftedButOff')));
            const people = node('div', undefined, 'keepsake-actions');
            for (const p of item.by) {
                const away = item.away?.includes(p.id), name = p.name || L('you');
                people.append(button(L(away ? 'readyOf' : 'restOfPerson', { name }), () => send(away ? 'ready' : 'rest', { id: item.id, person: p })));
                if (item.by.length > 1 && p.id !== 'player') people.append(button(L('forgetOf', { name }), () => send('forget', { id: item.id, person: p })));
            }
            const free = item.only ? [] : [{ id: 'player', name: '' }, ...view.people].filter(p => !item.by.some(b => b.id === p.id));
            if (free.length) people.append(picker(L('teach'), free.map(p => [p.id, p.name || L('you')]), id => send('teach', { id: item.id, person: free.find(p => p.id === id) })));
            people.append(button(L('edit'), () => openEditor(item, { id: item.id })), button(L('remove'), () => {
                const ask = openDialog('technique-remove', L('removeAsk', { name: item.name }));
                ask.append(button(L('remove'), () => { ask.close(); send('remove', { id: item.id }); }, 'small-btn primary'));
            }));
            box.append(people);
            return box;
        };
        const title = node('h3', L('title')), limits = node('label', undefined, 'technique-limits'), box = node('input');
        box.type = 'checkbox'; box.checked = view.limitsOff === true; box.id = 'technique-limits-off'; box.onchange = () => send('limits', { off: box.checked });
        limits.append(box, node('span', L('limitsOff')), node('small', L('limitsOffDesc')));
        const status = node('p', '', 'technique-status'); status.id = 'technique-status'; status.setAttribute('role', 'status');
        root.replaceChildren(title, view.on ? view.gmCannot ? node('p', L('gmCannot'), 'inline-help') : '' : node('p', L(view.off || 'fightsOff'), 'inline-help'), node('p', L('about'), 'inline-help'), button(L('make'), () => openEditor({}, {}), 'small-btn primary'), limits, status);
        const mine = view.items.filter(known), others = view.items.filter(i => !known(i));
        if (!view.items.length) root.append(node('p', L('empty'), 'empty-text'));
        root.append(...mine.map(card));
        if (others.length) root.append(node('h4', L('othersOnly')), ...others.map(card));
    }
    function picker(name, options, change) {
        const e = node('select'); e.setAttribute('aria-label', name);
        for (const [value, text] of [['', name], ...options]) { const o = node('option', text); o.value = value; e.append(o); }
        e.onchange = () => { if (e.value) change(e.value); };
        return e;
    }

    // ── Making one ──
    function openEditor(parts, { id, offerId, who }) {
        const dialog = openDialog('technique-editor', L(id ? 'edit' : 'make')), form = node('form', undefined, 'keepsake-form'), f = {};
        const field = (key, input) => { const l = node('label', L(key)); l.append(input); form.append(l); f[key] = input; return input; };
        const choice = (all, group, value) => { const e = node('select'); for (const v of all) { const o = node('option', L(group + '.' + v)); o.value = v; e.append(o); } e.value = value; return e; };
        const number = (max) => { const e = node('input'); e.type = 'number'; e.min = '0'; e.max = String(max); e.placeholder = L('bySize'); return e; };
        const check = (text) => { const l = node('label', undefined, 'technique-check'), e = node('input'); e.type = 'checkbox'; l.append(e, node('span', text)); return [l, e]; };
        const say = node('p', '', 'technique-status'); say.setAttribute('role', 'status');
        if (!id) {
            const idea = node('textarea'); idea.maxLength = 600; idea.placeholder = L('ideaHint');
            const ask = button(L('draft'), () => { if (!idea.value.trim()) { say.textContent = L('ideaRequired'); return; } ask.disabled = true; say.textContent = L('drafting'); send('draft', { idea: idea.value }); });
            const l = node('label', L('idea')); l.append(idea); form.append(l, ask); f.ask = ask;
        }
        form.append(say);
        field('name', node('input')).maxLength = 24; f.name.required = true;
        field('look', node('textarea')).maxLength = 120; field('origin', node('input')).maxLength = 80;
        const acts = node('fieldset'); acts.append(node('legend', L(view.limitsOff ? 'actsAny' : 'actsTwo'))); f.acts = {};
        for (const a of ACTS) { const [l, e] = check(L('acts.' + a)); acts.append(l); f.acts[a] = e; e.onchange = () => { if (!view.limitsOff && ACTS.filter(x => f.acts[x].checked).length > 2) e.checked = false; }; }
        form.append(acts);
        field('reach', choice(REACHES, 'reaches', 'one')); field('size', choice(SIZES, 'sizesLong', 'small')); field('kind', choice(KINDS, 'kinds', 'body'));
        if (view.limitsOff) {
            const box = node('fieldset'); box.append(node('legend', L('lifted')));
            const own = form.append.bind(form), into = (key, input) => { const l = node('label', L(key)); l.append(input); box.append(l); return input; };
            f.harm = into('freeHarm', number(99)); f.rest = into('freeRest', number(99));
            for (const [key, text] of [['fell', 'freeFell'], ['everyone', 'freeEveryone'], ['sure', 'freeSure']]) { const [l, e] = check(L(text)); box.append(l); f[key] = e; }
            own(box);
        }
        const owners = [['player', L('you')], ...view.people.map(p => [p.id, p.name])];
        const owner = field('owner', node('select')); for (const [v, text] of owners) { const o = node('option', text); o.value = v; owner.append(o); }
        const [onlyLabel, only] = check(L('only')); form.append(onlyLabel);
        const fill = (p) => {
            f.name.value = p.name ?? ''; f.look.value = p.look ?? ''; f.origin.value = p.origin ?? f.origin.value;
            for (const a of ACTS) f.acts[a].checked = (p.acts ?? ['harm']).includes(a);
            f.reach.value = p.reach ?? 'one'; f.size.value = p.size ?? 'small'; f.kind.value = p.kind ?? 'body';
            if (f.harm) { f.harm.value = typeof p.free?.harm === 'number' ? p.free.harm : ''; f.rest.value = p.free?.rest ?? ''; f.fell.checked = p.free?.harm === 'fell'; f.everyone.checked = p.free?.everyone === true; f.sure.checked = p.free?.sure === true; }
        };
        fill(parts);
        owner.value = parts.by?.[0]?.id ?? view.people.find(p => p.name === who)?.id ?? 'player'; only.checked = parts.only === true;
        const save = node('button', L(id ? 'save' : 'learn'), 'small-btn primary'); save.type = 'submit'; form.append(save);
        form.onsubmit = (e) => {
            e.preventDefault();
            const free = f.harm ? { ...(f.fell.checked ? { harm: 'fell' } : f.harm.value !== '' ? { harm: Number(f.harm.value) } : {}), ...(f.rest.value !== '' ? { rest: Number(f.rest.value) } : {}),
                ...(f.everyone.checked ? { everyone: true } : {}), ...(f.sure.checked ? { sure: true } : {}) } : undefined;
            const person = [{ id: 'player', name: '' }, ...view.people, ...(parts.by ?? [])].find(p => p.id === owner.value);
            send('save', { ...(id ? { id } : {}), ...(offerId ? { offerId } : {}), only: only.checked, owner: person,
                parts: { name: f.name.value, look: f.look.value, origin: f.origin.value, acts: ACTS.filter(a => f.acts[a].checked), reach: f.reach.value, size: f.size.value, kind: f.kind.value, ...(free ? { free } : {}) } });
        };
        dialog.append(form);
        editor = { dialog, fill, say, ask: f.ask };
    }

    const redraw = () => hold(() => { drawBar(); drawEnds(); drawOffers(); drawList(); });
    window.addEventListener('message', (e) => {
        const msg = e.data || {};
        if (msg.type === 'techniquesView') {
            // Other views may cross the answer to a press, so only the answer itself counts.
            const f = view.fight, begun = sending === 'describe' && msg.scene, moved = sending === 'move' && msg.done === true;
            // What went along leaves the field, unless it was changed meanwhile.
            if ((begun || moved) && took && freeInput.value.trim() === took) { freeInput.value = ''; autoGrowFreeInput(); }
            if (begun) picked = undefined;
            if (begun || sending === 'move' && msg.done !== undefined || f?.id !== msg.fight?.id) sending = '';
            if (moved) announce(msg.fight?.moves.at(-1));
            if (f?.id !== msg.fight?.id) aim = undefined;
            if (picked && ![msg.fight, ...(msg.records ?? [])].some(x => x?.id === picked.fight && x.moves.some(m => m.n === picked.to))) picked = undefined;
            view = msg; redraw();
            if (msg.saved && editor?.dialog.open) editor.dialog.close();
            if (msg.notice) { const s = document.getElementById('technique-status'); if (s) s.textContent = msg.notice; window.showNarrativeStatus?.(msg.notice); }
        }
        if (msg.type === 'techniqueDraft' && editor?.dialog.open) { editor.fill(msg.parts); editor.say.textContent = L('drafted'); if (editor.ask) editor.ask.disabled = false; }
        if (msg.type === 'techniquesError') {
            if (msg.action !== 'describe' || sending === 'describe') sending = '';
            // A scene that did not come gives its wish back.
            if (msg.action === 'describe' && wish && !freeInput.value) { freeInput.value = wish; autoGrowFreeInput(); }
            if (msg.action === 'describe') wish = '';
            if (editor?.dialog.open) { editor.say.textContent = msg.error; if (editor.ask) editor.ask.disabled = false; }
            else { const s = document.getElementById('technique-status'); if (s) s.textContent = msg.error; window.showNarrativeStatus?.(msg.error); }
            if (msg.action === 'limits') drawList();
        }
        if (msg.type === 'gameStateUpdate' || msg.type === 'gameRules' || msg.type === 'gmStatus') { clearTimeout(timer); timer = setTimeout(() => send('view'), 150); }
        if (['gmStart', 'grokStart', 'gmEnd', 'grokEnd'].includes(msg.type)) setTimeout(redraw, 0);
        if (msg.type === 'localeBundle') setTimeout(redraw, 0);
    });
    window.addEventListener('DOMContentLoaded', () => send('view'));
})();
