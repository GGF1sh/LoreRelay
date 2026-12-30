/** Webview / game_state 由来のエントリ ID を検証する。 */
export const ENTRY_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export function isValidEntryId(entryId: unknown): entryId is string {
    return typeof entryId === 'string' && ENTRY_ID_PATTERN.test(entryId);
}

/** The number after the last reply, whatever else was said since. */
export function nextVscodeLmTurnIdFromEntries(entries: unknown): string {
    if (!Array.isArray(entries)) {
        return 'turn-1';
    }
    let maxTurn = 0;
    for (const entry of entries) {
        if (!entry || typeof entry !== 'object') { continue; }
        const id = (entry as { id?: unknown }).id;
        if (typeof id !== 'string') { continue; }
        const m = /^turn-(\d+)$/.exec(id);
        if (m) {
            maxTurn = Math.max(maxTurn, parseInt(m[1], 10));
        }
    }
    return `turn-${maxTurn + 1}`;
}
