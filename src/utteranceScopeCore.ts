export const UTTERANCE_SCOPES = ['public', 'thought', 'whisper', 'covert', 'direction'] as const;
export type UtteranceScope = typeof UTTERANCE_SCOPES[number];

export interface UtteranceEnvelope {
    text: string;
    speakerId: string;
    scope: UtteranceScope;
    targetId?: string;
    participantIds: string[];
    adventureGeneration: string;
    branchGeneration: string;
}

export type WhisperTargetRefusal = 'whisper_target_required' | 'whisper_target_unknown' | 'whisper_target_ambiguous';

export type FrozenUtterance =
    | { ok: true; envelope: UtteranceEnvelope }
    | { ok: false; code: 'empty' | WhisperTargetRefusal };

export interface WhisperTargetCandidate {
    id: string;
    name?: string;
}

const textOf = (value: unknown, max = 4000): string => typeof value === 'string' ? value.trim().slice(0, max) : '';

export function normalizeUtteranceScope(value: unknown): UtteranceScope {
    return UTTERANCE_SCOPES.includes(value as UtteranceScope) ? value as UtteranceScope : 'public';
}

/**
 * A whisper addressee must be one known character or NPC.
 * An exact id wins. Otherwise one display name wins. Unknown and ambiguous names are refused.
 */
export function resolveWhisperTarget(raw: unknown, candidates: readonly WhisperTargetCandidate[]): { ok: true; targetId: string } | { ok: false; code: WhisperTargetRefusal } {
    const query = textOf(raw, 120);
    if (!query) return { ok: false, code: 'whisper_target_required' };
    const roster = candidates.filter(candidate => textOf(candidate.id, 120));
    const idHits = [...new Set(roster.filter(candidate => candidate.id === query).map(candidate => candidate.id))];
    if (idHits.length === 1) return { ok: true, targetId: idHits[0] };
    const named = roster.filter(candidate => textOf(candidate.name, 120));
    const exact = [...new Set(named.filter(candidate => textOf(candidate.name, 120) === query).map(candidate => candidate.id))];
    if (exact.length === 1) return { ok: true, targetId: exact[0] };
    if (exact.length > 1) return { ok: false, code: 'whisper_target_ambiguous' };
    const folded = query.toLocaleLowerCase();
    const foldedHits = [...new Set(named.filter(candidate => textOf(candidate.name, 120).toLocaleLowerCase() === folded).map(candidate => candidate.id))];
    if (foldedHits.length === 1) return { ok: true, targetId: foldedHits[0] };
    if (foldedHits.length > 1) return { ok: false, code: 'whisper_target_ambiguous' };
    return { ok: false, code: 'whisper_target_unknown' };
}

/** Legacy input is public. A whisper with no addressee is refused, not rewritten as speech. */
export function freezeUtterance(input: {
    text: unknown;
    speakerId?: unknown;
    scope?: unknown;
    targetId?: unknown;
    participantIds?: unknown;
    adventureGeneration?: unknown;
    branchGeneration?: unknown;
    /** When present, a whisper target must resolve inside this roster. */
    whisperTargets?: readonly WhisperTargetCandidate[];
}): FrozenUtterance {
    const text = textOf(input.text);
    if (!text) return { ok: false, code: 'empty' };
    const scope = normalizeUtteranceScope(input.scope);
    const rawTarget = textOf(input.targetId, 120);
    if (scope === 'whisper' && !rawTarget) return { ok: false, code: 'whisper_target_required' };
    let targetId = rawTarget;
    if (scope === 'whisper' && input.whisperTargets) {
        const resolved = resolveWhisperTarget(rawTarget, input.whisperTargets);
        if (!resolved.ok) return resolved;
        targetId = resolved.targetId;
    }
    const participantIds = Array.isArray(input.participantIds)
        ? [...new Set(input.participantIds.map(id => textOf(id, 120)).filter(Boolean))].slice(0, 64)
        : [];
    return {
        ok: true,
        envelope: {
            text,
            speakerId: textOf(input.speakerId, 120) || 'player',
            scope,
            ...(scope === 'whisper' ? { targetId } : {}),
            participantIds,
            adventureGeneration: textOf(input.adventureGeneration, 120),
            branchGeneration: textOf(input.branchGeneration, 120),
        },
    };
}

/** A later send, provider change, or model field cannot downgrade the frozen scope. */
export function resendUtterance(frozen: UtteranceEnvelope, _next?: { scope?: unknown; targetId?: unknown; text?: unknown }): UtteranceEnvelope {
    return {
        text: frozen.text,
        speakerId: frozen.speakerId,
        scope: frozen.scope,
        ...(frozen.targetId ? { targetId: frozen.targetId } : {}),
        participantIds: [...frozen.participantIds],
        adventureGeneration: frozen.adventureGeneration,
        branchGeneration: frozen.branchGeneration,
    };
}

export function hostUtterance(host: UtteranceEnvelope, _model?: Record<string, unknown> | null): UtteranceEnvelope {
    return resendUtterance(host);
}

export function publicUtteranceContent(envelope: UtteranceEnvelope, presentation: string): string {
    if (envelope.scope === 'public') return presentation;
    return `[${envelope.scope}${envelope.targetId ? `:${envelope.targetId}` : ''}]`;
}

/** Thought, direction, covert, and a whisper to anyone else skip companion calls. */
export function companionDispatchPlan(envelope: UtteranceEnvelope, companionIds: readonly string[]): { skip: boolean; audienceIds: string[] } {
    if (envelope.scope === 'thought' || envelope.scope === 'covert' || envelope.scope === 'direction') {
        return { skip: true, audienceIds: [] };
    }
    if (envelope.scope === 'whisper') {
        return envelope.targetId && companionIds.includes(envelope.targetId)
            ? { skip: false, audienceIds: [envelope.targetId] }
            : { skip: true, audienceIds: [] };
    }
    return { skip: false, audienceIds: [...companionIds] };
}

export function gmActionFromUtterance(input: {
    playerAction: string;
    envelope: UtteranceEnvelope;
    authorsNote?: string;
    companionAction?: string;
}): string {
    const note = (input.authorsNote || '').trim();
    if (input.envelope.scope === 'direction') {
        const combined = [note, input.envelope.text].filter(Boolean).join('\n');
        return `[Author's Note: ${combined}]\n`;
    }
    let body = input.playerAction;
    if (input.envelope.scope === 'public') {
        body = input.companionAction ?? input.playerAction;
    } else {
        body = `[${input.envelope.scope}${input.envelope.targetId ? `:${input.envelope.targetId}` : ''}]\n${input.envelope.text}`;
        const marker = '\n\n(AI Companions React):\n';
        const at = (input.companionAction || '').indexOf(marker);
        if (at >= 0) body += input.companionAction!.slice(at);
    }
    return note ? `[Author's Note: ${note}]\n${body}` : body;
}
