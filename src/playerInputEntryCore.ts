/**
 * Decide whether a player send repeats the newest unanswered user entry.
 * System and error rows are not answers. The input arrays are not modified.
 */
export interface UnansweredPlayerInput {
    content?: unknown;
    utterance?: unknown;
}

export interface UnansweredPlayerInputDecision {
    append: boolean;
    reuseId?: string;
}

interface UtteranceIdentity {
    scope: string;
    target: string;
    text: string;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}

function utteranceIdentity(value: unknown): UtteranceIdentity {
    const utterance = asRecord(value);
    const scope = typeof utterance?.scope === 'string' && utterance.scope ? utterance.scope : 'public';
    const target = scope === 'whisper' && typeof utterance?.targetId === 'string' ? utterance.targetId : '';
    const text = typeof utterance?.text === 'string' ? utterance.text : '';
    return { scope, target, text };
}

function entryContent(value: unknown): string {
    const entry = asRecord(value);
    return typeof entry?.content === 'string' ? entry.content : '';
}

function isNonAnswerStatus(value: unknown): boolean {
    const role = asRecord(value)?.role;
    return role === 'system' || role === 'error';
}

function sameUnansweredPlayerInput(entry: unknown, incoming: UnansweredPlayerInput): boolean {
    if (entryContent(entry) !== (typeof incoming.content === 'string' ? incoming.content : '')) return false;
    const left = utteranceIdentity(asRecord(entry)?.utterance);
    const right = utteranceIdentity(incoming.utterance);
    return left.scope === right.scope && left.target === right.target && left.text === right.text;
}

/** Reuse the saved id when the newest unanswered user entry is the same action. */
export function decideUnansweredPlayerInput(
    entries: readonly unknown[] | null | undefined,
    incoming: UnansweredPlayerInput
): UnansweredPlayerInputDecision {
    const list = Array.isArray(entries) ? entries : [];
    for (let i = list.length - 1; i >= 0; i--) {
        const entry = list[i];
        if (isNonAnswerStatus(entry)) continue;
        if (!entry || asRecord(entry)?.role !== 'user' || !sameUnansweredPlayerInput(entry, incoming)) {
            return { append: true };
        }
        const id = asRecord(entry)?.id;
        return typeof id === 'string' && id ? { append: false, reuseId: id } : { append: false };
    }
    return { append: true };
}
