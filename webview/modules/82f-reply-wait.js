/* global T, vscode */
// While a connected GM writes, a change to the saved story would lose its reply. The host turns such changes down; here they are
// shown as out of reach, with the reason. Only the host says when the wait begins and ends.
(() => {
    let waiting = false, note = null, timer = 0;
    const el = id => document.getElementById(id);

    function show(on) {
        if (!note) {
            note = document.createElement('div');
            note.id = 'reply-wait-note';
            note.setAttribute('role', 'status');
            document.body.append(note);
        }
        note.textContent = on ? T('webview.replyWait.blocked') : '';
        note.hidden = !on;
    }

    /** True, with the reason on screen, while the story must stay as it is. */
    window.replyWaitBlocks = () => {
        if (!waiting) return false;
        show(true);
        clearTimeout(timer);
        timer = setTimeout(() => show(false), 6000);
        return true;
    };

    window.addEventListener('message', event => {
        if (event.data?.type !== 'replyWait') return;
        waiting = event.data.waiting === true;
        document.body.classList.toggle('reply-wait', waiting);
        // A focused field saves when it loses the focus. What was typed there was not saved, so show what is.
        const typed = waiting && document.activeElement?.closest?.('.set-row[data-rules]');
        for (const row of document.querySelectorAll('.set-row[data-rules]')) row.inert = waiting;
        if (typed) vscode.postMessage({ type: 'getGameRules' });
        if (el('story-summary')) el('story-summary').readOnly = waiting;
        if (el('settings-wait')) el('settings-wait').hidden = !waiting;
        if (!waiting) { clearTimeout(timer); show(false); }
    });
})();
