import { canonicalizeAcceptedTurnPayload, sha256Hex } from './acceptedTurnReplayGuardCore';
export type ConnectedGmProvider = 'codex-app-server' | 'claude-code-subscription' | 'antigravity-cli' | 'grok-acp' | 'deepseek-api';

/** Transport-only contract. Adapters never receive canonical paths or persistence callbacks. */
export interface GmConnectionAdapter {
    readonly clientVersion?: string;
    /** Protocol metadata only; never the model's self-description. */
    readonly reportedModel?: string;
    initialize(): Promise<'ready' | 'login_required'>;
    generate(prompt: string, onDraft: (text: string) => void): Promise<string>;
    /** Invalidates pending output immediately and ends the owned client connection. */
    dispose(): void;
}

/** Words of the recovery guidance, by failure code. The host translates; this file stays free of VS Code. */
export const GM_CONNECTION_ERROR_KEYS: Readonly<Record<string, string>> = {
    deepseek_key_required: 'gm.error.deepseek_key_required',
    deepseek_balance_required: 'gm.error.deepseek_balance_required',
    deepseek_rate_limit: 'gm.error.deepseek_rate_limit',
    deepseek_model_mismatch: 'gm.error.deepseek_model_mismatch',
    deepseek_invalid_candidate: 'gm.error.deepseek_invalid_candidate',
    deepseek_timeout: 'gm.error.deepseek_timeout',
    deepseek_start_failed: 'gm.error.deepseek_start_failed',
    grok_start_failed: 'gm.error.grok_start_failed',
    grok_login_required: 'gm.error.grok_login_required',
    grok_model_unverified: 'gm.error.grok_model_unverified',
    grok_request_timeout: 'gm.error.grok_request_timeout',
    grok_invalid_candidate: 'gm.error.grok_invalid_candidate',
    antigravity_start_failed: 'gm.error.antigravity_start_failed',
    antigravity_login_required: 'gm.error.antigravity_login_required',
    antigravity_auth_unverified: 'gm.error.antigravity_auth_unverified',
    antigravity_identity_or_tools: 'gm.error.antigravity_identity_or_tools',
    antigravity_version_unsupported: 'gm.error.antigravity_version_unsupported',
    antigravity_timeout: 'gm.error.antigravity_timeout',
    antigravity_invalid_candidate: 'gm.error.antigravity_invalid_candidate',
    claude_start_failed: 'gm.error.claude_start_failed',
    claude_version_unsupported: 'gm.error.claude_version_unsupported',
    claude_login_required: 'gm.error.claude_login_required',
    claude_subscription_auth_required: 'gm.error.claude_subscription_auth_required',
    claude_timeout: 'gm.error.claude_timeout',
    claude_usage_limit: 'gm.error.claude_usage_limit',
    claude_turn_failed: 'gm.error.claude_turn_failed',
    codex_start_failed: 'gm.error.codex_start_failed',
    codex_login_required: 'gm.error.codex_login_required',
    codex_login_timeout: 'gm.error.codex_login_timeout',
    codex_login_browser_failed: 'gm.error.codex_login_browser_failed',
    codex_subscription_auth_required: 'gm.error.codex_subscription_auth_required',
    codex_usage_limit: 'gm.error.codex_usage_limit',
    codex_context_limit: 'gm.error.codex_context_limit',
    codex_turn_timeout: 'gm.error.codex_turn_timeout',
    codex_request_timeout: 'gm.error.codex_request_timeout',
    codex_thread_or_model_mismatch: 'gm.error.codex_thread_or_model_mismatch',
    WORLD_MUTATION_IN_PROGRESS: 'gm.error.world_busy',
    'GM turn accepted; partial persistence requires inspection. Do not replay.': 'gm.error.accepted_partial',
    'GM turn accepted; profile persistence incomplete. Do not replay.': 'gm.error.accepted_profile',
};

/** User-facing recovery guidance; never forward provider payloads or internal witnesses. */
export function formatGmConnectionError(error: unknown, translate: (key: string) => string): string {
    const code = error instanceof Error ? error.message : '';
    return translate(Object.prototype.hasOwnProperty.call(GM_CONNECTION_ERROR_KEYS, code) ? GM_CONNECTION_ERROR_KEYS[code] : 'gm.error.unknown');
}

/** Host-owned identity. Never accept these fields from a model response. */
export interface GmConnectionWitness {
    workspace: string;
    campaignInstanceId: string;
    timelineEpochId: string;
    parentIdentityHash: string | null;
    hostSession: string;
    requestId: string;
}

export type GmCandidateDecision = 'ready' | 'duplicate' | 'conflict' | 'stale' | 'cancelled' | 'outcome_unknown';

/** A request is single use even when persistence throws after performing a write. */
export class GmCandidateGate {
    private cancelled = false;
    private payloadHash?: string;
    private outcome: 'pending' | 'submitted' | 'unknown' = 'pending';
    private readonly witness: string;

    constructor(witness: GmConnectionWitness) {
        this.witness = canonicalizeAcceptedTurnPayload(witness);
    }

    cancel(): void { this.cancelled = true; }

    inspect(current: GmConnectionWitness, candidate: unknown): GmCandidateDecision {
        if (this.cancelled) { return 'cancelled'; }
        if (canonicalizeAcceptedTurnPayload(current) !== this.witness) { return 'stale'; }
        const hash = sha256Hex(canonicalizeAcceptedTurnPayload(candidate));
        if (this.payloadHash !== undefined) {
            if (hash !== this.payloadHash) { return 'conflict'; }
            return this.outcome === 'submitted' ? 'duplicate' : 'outcome_unknown';
        }
        return 'ready';
    }

    /** Call only inside the existing Host mutation gate; callback must be synchronous. */
    submit(current: GmConnectionWitness, candidate: unknown, persist: () => void): GmCandidateDecision {
        const decision = this.inspect(current, candidate);
        if (decision !== 'ready') { return decision; }
        this.payloadHash = sha256Hex(canonicalizeAcceptedTurnPayload(candidate));
        this.outcome = 'unknown';
        try {
            persist();
            this.outcome = 'submitted';
            return 'ready';
        } catch {
            // Do not retry: a throwing persistence callback may already have written.
            return 'outcome_unknown';
        }
    }
}
