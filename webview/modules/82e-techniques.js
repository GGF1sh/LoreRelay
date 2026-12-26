/* global T, vscode, freeInput, sendFreeInput, isInputLocked, resetUtteranceForm */
// Techniques the player makes, and the fight under the last reply (2.2). Everything shown here is put in as text, never as markup.
(() => {
    const ACTS = ['harm', 'stop', 'weaken', 'guard', 'heal', 'move'], REACHES = ['one', 'group', 'self', 'ally'];
    const SIZES = ['small', 'medium', 'large', 'ultimate'], KINDS = ['body', 'arcane', 'machine', 'mind', 'venom'];
    const { node, button, openDialog } = window.adventureUi;
    let view = { items: [], offers: [], people: [], ended: [] }, chosen = '', lit = '', timer, editor;
    const L = (key, args) => T(['webview', 'techniques', key].join('.'), args);
    const send = (action, extra = {}) => vscode.postMessage({ type: 'techniques', action, ...extra });
    const loose = (text) => text.replace(/[\s「」『』"“”'‘’]/g, '');
    const SCRIPTS = [/[ァ-ヺー]/, /[A-Za-z0-9\u00C0-\u024F]/], KANJI = /[\u3400-\u9fff々]/;
    /** The same rule as saysTechnique in techniquesCore.ts, so the button lit is the one used. */
    function says(words, name) {
        const chars = [...loose(name)].map(c => c.replace(/[\\^$.*+?()[\]{}|/]/, '\\$&'));
        if (!chars.length) return false;
        const scripts = document.documentElement.lang === 'ja' || /[ぁ-ん]/.test(words) ? [...SCRIPTS, KANJI] : SCRIPTS;
        const joined = (a = '', b = '') => scripts.some(s => s.test(a) && s.test(b));
        return [...words.matchAll(new RegExp(chars.join('[\\s「」『』"“”\'‘’]*'), 'gu'))].some((m) => {
            const before = words[m.index - 1], after = words[m.index + m[0].length];
            return chars.length === 1 ? /[「『"“'‘]/.test(before ?? '') && /[」』"”'’]/.test(after ?? '') : !joined(before, m[0][0]) && !joined(m[0][m[0].length - 1], after);
        });
    }
    const markOf = (b) => (b.by ? b.by + ': ' : '') + b.name;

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
    /** A technique whose button was pressed goes out as 〔name〕 in front of the player's own words. One only named in them does not: the host reads who uses it. */
    window.withTechnique = (text, scope) => {
        const b = view.fight?.buttons.find(x => markOf(x) === chosen);
        return b && b.left === 0 && (scope === 'public' || scope === 'covert') && !/^〔/.test(text) ? `〔${markOf(b)}〕${text ? ' ' + text : ''}` : text;
    };
    function named() {
        const found = (view.fight?.buttons ?? []).filter(b => b.left === 0 && says(freeInput.value, b.name));
        const longest = (key) => (a, b) => b[key].length - a[key].length, name = found.sort(longest('name'))[0]?.name;
        // Whoever is named with it uses it, レン太郎 before the レン in it; else the protagonist.
        const text = loose(freeInput.value), who = found.filter(b => b.name === name && text.includes(loose(b.by))).sort(longest('by'))[0];
        return who ? markOf(who) : '';
    }
    function drawFight() {
        const root = document.getElementById('fight-bar'), f = view.fight;
        if (!root) return;
        root.hidden = !f;
        if (!f) { root.replaceChildren(); return; }
        const chip = (name, look, more = '') => { const e = node('span', undefined, 'fight-chip'); e.dataset.look = look; e.append(node('b', name), ' ' + [L('looks.' + look), more].filter(Boolean).join(' · ')); return e; };
        const sides = node('div', undefined, 'fight-sides');
        sides.append(...f.foes.map(x => chip(x.name, x.look, [x.heads ? L('heads', { n: x.heads }) : '', x.held ? L('held') : ''].filter(Boolean).join(' · '))), node('span', '／'), chip(L('you'), f.hero), ...f.allies.map(a => chip(a.name, a.look)));
        const row = node('div', undefined, 'fight-techniques');
        for (const b of f.buttons) {
            const mark = markOf(b), e = button(mark + (b.left ? ' (' + (b.left < 0 ? L('spent') : L('left', { n: b.left })) + ')' : ''), () => {
                chosen = chosen === mark ? '' : mark; lit = ''; drawFight(); freeInput.focus();
            }, 'small-btn fight-technique');
            e.disabled = b.left !== 0; e.title = b.look; e.setAttribute('aria-pressed', String((chosen || lit) === mark));
            row.append(e);
        }
        const more = node('div', undefined, 'fight-more');
        more.append(node('small', f.buttons.length ? L('hint') : L('hintNone')),
            button(L('skip'), () => { if (isInputLocked()) return; chosen = ''; resetUtteranceForm(); const words = freeInput.value.trim(); freeInput.value = `〔⏩ ${L('skip')}〕${words ? ' ' + words : ''}`; sendFreeInput(); }),
            button(L('leave'), () => send('leave')));
        root.replaceChildren(sides, row, more, ...(view.gmCannot ? [node('p', L('gmCannot'), 'fight-cannot')] : []));
    }
    function drawEnds() {
        const log = document.getElementById('chat-log'), low = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
        document.querySelectorAll('#chat-log .fight-end').forEach(e => e.remove());
        for (const f of view.ended) document.getElementById('msg-' + f.turnId)?.append(node('div', L('ends.' + f.end, { foes: f.foes.join('・') }) + ' ' + L('rounds', { n: f.rounds }), 'fight-end'));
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
        root.replaceChildren(title, view.on ? view.gmCannot ? node('p', L('gmCannot'), 'inline-help') : '' : node('p', L('fightsOff'), 'inline-help'), node('p', L('about'), 'inline-help'), button(L('make'), () => openEditor({}, {}), 'small-btn primary'), limits, status);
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

    freeInput.addEventListener('input', () => {
        if (!view.fight) return;
        // Naming a technique uses it, so the button shows it. Naming another one lets go of the button pressed before.
        const found = named(), own = mark => view.fight.buttons.find(b => markOf(b) === mark)?.name;
        if (found === lit) return;
        if (found && chosen && own(found) !== own(chosen)) chosen = '';
        lit = found; drawFight();
    });
    const redraw = () => { drawFight(); drawEnds(); drawOffers(); drawList(); };
    window.addEventListener('message', (e) => {
        const msg = e.data || {};
        if (msg.type === 'techniquesView') {
            if (view.fight?.id !== msg.fight?.id || view.fight?.round !== msg.fight?.round) chosen = lit = '';
            view = msg; redraw();
            if (msg.saved && editor?.dialog.open) editor.dialog.close();
            if (msg.notice) { const s = document.getElementById('technique-status'); if (s) s.textContent = msg.notice; window.showNarrativeStatus?.(msg.notice); }
        }
        if (msg.type === 'techniqueDraft' && editor?.dialog.open) { editor.fill(msg.parts); editor.say.textContent = L('drafted'); if (editor.ask) editor.ask.disabled = false; }
        if (msg.type === 'techniquesError') {
            if (editor?.dialog.open) { editor.say.textContent = msg.error; if (editor.ask) editor.ask.disabled = false; }
            else { const s = document.getElementById('technique-status'); if (s) s.textContent = msg.error; window.showNarrativeStatus?.(msg.error); }
            if (msg.action === 'limits') drawList();
        }
        if (msg.type === 'gameStateUpdate' || msg.type === 'gameRules' || msg.type === 'gmStatus') { clearTimeout(timer); timer = setTimeout(() => send('view'), 150); }
        if (msg.type === 'localeBundle') setTimeout(redraw, 0);
    });
    window.addEventListener('DOMContentLoaded', () => send('view'));
})();
