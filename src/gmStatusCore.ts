import type { ConnectedGmProvider } from './gmConnectionCore';

/** Why a turn did not come back, in terms a player can act on. The page has one sentence for each. */
export type GmFailureKind = 'unset' | 'login' | 'limit' | 'start' | 'model' | 'timeout' | 'reply' | 'saved' | 'busy' | 'folder' | 'blocked' | 'changed' | 'moved' | 'cannot' | 'unknown';
export interface GmFailure { kind: GmFailureKind; detail?: string }

const CONNECTED: Record<ConnectedGmProvider, true> = {
    'codex-app-server': true, 'claude-code-subscription': true, 'antigravity-cli': true, 'grok-acp': true, 'deepseek-api': true,
};
export const isConnectedGm = (provider: string): provider is ConnectedGmProvider => Object.prototype.hasOwnProperty.call(CONNECTED, provider);

/** Reads the fixed codes of the GM connections. Free text from a provider is never passed on. */
export function gmFailureKind(error: unknown): GmFailureKind {
    const code = error instanceof Error ? error.message : '';
    if (/^GM turn accepted/.test(code)) { return 'saved'; }
    if (/^Configure GM/.test(code)) { return 'unset'; }
    if (/^WORLD_MUTATION_IN_PROGRESS$|connection is busy/.test(code)) { return 'busy'; }
    if (/_(usage_limit|rate_limit|balance_required)$/.test(code)) { return 'limit'; }
    if (/_(login_required|key_required|auth_required|auth_unverified)$/.test(code)) { return 'login'; }
    if (/_(model_mismatch|model_unverified|thread_or_model_mismatch)$/.test(code)) { return 'model'; }
    if (code === 'gm_folder_changed') { return 'moved'; }
    if (/_timeout$/.test(code)) { return 'timeout'; }
    if (/_(start_failed|version_unsupported|identity_or_tools)$/.test(code)) { return 'start'; }
    if (/_(invalid_candidate|turn_failed|context_limit)$|no valid JSON/.test(code)) { return 'reply'; }
    return 'unknown';
}

/** These say something about the connection itself; the others are about this one attempt. */
export function countsAgainstConnection(kind: GmFailureKind | undefined): boolean {
    return kind !== undefined && !['saved', 'busy', 'folder', 'blocked', 'changed', 'moved', 'cannot'].includes(kind);
}

export interface GmLastTurn { provider: string; ok: boolean }
export interface GmStatusInput {
    provider: string;
    /** The person picked this provider; otherwise it is only the default. */
    chosen: boolean;
    /** A connected GM has its sign-in and model saved for this folder. */
    saved: boolean;
    model?: string;
    relay: boolean;
    folder: boolean;
    last?: GmLastTurn;
}
/** `ready` only after a real reply; a saved choice that has not answered yet is `set`; `manual` never answers by itself. */
export interface GmStatus { state: 'unset' | 'set' | 'manual' | 'ready' | 'failed'; provider: string; model: string; folder: boolean }

export function gmStatus(input: GmStatusInput): GmStatus {
    const { provider, folder } = input;
    if (input.relay) { return { state: 'manual', provider: 'relay', model: '', folder }; }
    if (provider === 'clipboard') { return { state: 'manual', provider, model: '', folder }; }
    const model = isConnectedGm(provider) ? input.model ?? '' : '';
    const last = input.last?.provider === provider ? input.last : undefined;
    const usable = isConnectedGm(provider) ? input.saved : input.chosen || last?.ok === true;
    if (!usable) { return { state: 'unset', provider, model: '', folder }; }
    return { state: last ? (last.ok ? 'ready' : 'failed') : 'set', provider, model, folder };
}
