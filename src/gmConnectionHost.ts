import { beginReplyWait, endReplyWait } from './replyWait';
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { randomUUID, createHash } from 'crypto';
import { CodexGmClient } from './codexGmClient';
import { AntigravityGmClient } from './antigravityGmClient';
import { GrokGmClient, type GrokGmEffort } from './grokGmClient';
import { DeepSeekGmClient } from './deepSeekGmClient';
import { ClaudeGmClient } from './claudeGmClient';
import { GmCandidateGate, formatGmConnectionError, type GmConnectionWitness, type GmConnectionAdapter, type ConnectedGmProvider } from './gmConnectionCore';
import { t } from './i18n';
import { gmFailureKind } from './gmStatusCore';
import { forgetGmTurn, noteGmFailure } from './gmStatus';
import { loadExistingAcceptedTurnScope, loadAcceptedTurnLedger } from './acceptedTurnReplayGuard';
import { activeEpochLedgerHead } from './acceptedTurnReplayGuardCore';
import { getWorkspacePath } from './workspacePaths';
import { onExperienceProfileChanged } from './experience';
import { CHECKPOINT_MUTABLE_LEDGER_FILES } from './checkpointSnapshot';
import type { DeterministicWorkspaceMutationGate, DeterministicWorkspaceMutationLease } from './deterministicWorkspaceMutationGate';
import type { TurnResult } from './types/TurnResult';

let context: vscode.ExtensionContext | undefined;
let mutationGate: DeterministicWorkspaceMutationGate | undefined;
let getGameplayLease: (() => DeterministicWorkspaceMutationLease | undefined) | undefined;
let activeClient: GmConnectionAdapter | undefined;
let cancellationGeneration = 0;
const hostSession = randomUUID();
const profileKey = 'gmConnection.v2.codex';
const claudeProfileKey = 'gmConnection.v2.claude';
const antigravityProfileKey = 'gmConnection.v2.antigravity';
const grokProfileKey = 'gmConnection.v2.grok';
const deepSeekProfileKey = 'gmConnection.v2.deepseek';
const deepSeekSecretKey = 'lorerelay.deepseek.apiKey';
function connectionProfileKey(provider: ConnectedGmProvider): string {
    if (provider === 'deepseek-api') return deepSeekProfileKey;
    if (provider === 'grok-acp') return grokProfileKey;
    return provider === 'codex-app-server' ? profileKey : provider === 'antigravity-cli' ? antigravityProfileKey : claudeProfileKey;
}
interface Profile { executable: string; model: string; maxTokens?: number }

export function initializeGmConnectionHost(value: vscode.ExtensionContext, gate: DeterministicWorkspaceMutationGate,
    gameplayLease?: () => DeterministicWorkspaceMutationLease | undefined): void {
    context = value; mutationGate = gate;
    getGameplayLease = gameplayLease;
    value.subscriptions.push({ dispose: cancelGmConnection },
        onExperienceProfileChanged(cancelGmConnection),
        vscode.workspace.onDidChangeWorkspaceFolders(settingsChanged),
        vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration('textAdventure.workspaceFolder') || event.affectsConfiguration('textAdventure.gmBridge.provider')) settingsChanged();
        }));
}

/** The reply being waited for, and the adventure it was asked for. A set-up in progress is not one. */
let asked: { workspace: string | undefined; moved?: true } | undefined;

/** The settings of VS Code can be changed at any time. A reply on its way was asked with the ones before and is kept; the new ones
 *  serve the next. Only another adventure must not get it. */
function settingsChanged(): void {
    if (asked && asked.workspace === getWorkspacePath()) return;
    if (asked) asked.moved = true;
    cancelGmConnection();
}

export function cancelGmConnection(): void {
    cancellationGeneration++;
    // The reply is refused from here on, so nothing has to wait for a GM that is slow to stop.
    endReplyWait();
    activeClient?.dispose(); activeClient = undefined; asked = undefined;
}

export function isGmConnectionBusy(): boolean { return activeClient !== undefined; }

let setups = 0;
/** Counts finished set-ups, so a caller can tell one from a dialog that was closed. */
export const gmSetups = (): number => setups;
export const gmSettingTarget = (): vscode.ConfigurationTarget =>
    (vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);

/** The last step of every way to set up a GM: from here on this one answers, and it has not yet. */
export async function finishGmSetup(provider: string): Promise<void> {
    forgetGmTurn();
    await vscode.workspace.getConfiguration('textAdventure').update('gmBridge.provider', provider, gmSettingTarget());
    setups += 1;
}

/** The model saved for this folder, or undefined when this GM was never set up here. */
export function savedGmModel(provider: ConnectedGmProvider): string | undefined {
    return context?.workspaceState.get<Profile>(connectionProfileKey(provider))?.model;
}

export async function runConnectedGmChat(prompt: string, provider: ConnectedGmProvider = 'codex-app-server'): Promise<{ ok: boolean; text: string; model?: string; isCurrent?: () => boolean }> {
    if (!context || activeClient) { noteGmFailure('busy'); return { ok: false, text: '' }; }
    const profile = context.workspaceState.get<Profile>(connectionProfileKey(provider));
    if (!profile) { noteGmFailure('unset'); return { ok: false, text: '' }; }
    const generation = cancellationGeneration;
    const workspace = getWorkspacePath();
    const isCurrent = () => generation === cancellationGeneration && workspace === getWorkspacePath();
    const own: typeof asked = asked = { workspace };
    let client: GmConnectionAdapter | undefined;
    try {
        client = makeClient(profile, provider); activeClient = client;
        if (await client.initialize() !== 'ready') { throw new Error(provider === 'deepseek-api' ? 'deepseek_key_required' : provider === 'grok-acp' ? 'grok_login_required' : provider === 'codex-app-server' ? 'codex_login_required' : provider === 'antigravity-cli' ? 'antigravity_login_required' : 'claude_login_required'); }
        const text = await client.generate(prompt, () => {});
        if (!isCurrent()) { if (own.moved) noteGmFailure('moved'); return { ok: false, text: '' }; }
        return { ok: true, text, model: profile.model, isCurrent };
    } catch (error) {
        if (own.moved) noteGmFailure('moved');
        else if (generation === cancellationGeneration) noteGmFailure(gmFailureKind(error));
        return { ok: false, text: '' };
    } finally { client?.dispose(); if (activeClient === client) activeClient = undefined; if (asked === own) asked = undefined; }
}

function connectionDirectories(provider: ConnectedGmProvider) {
    if (!context) { throw new Error('GM connection Host is unavailable'); }
    const root = path.join(context.globalStorageUri.fsPath, provider === 'deepseek-api' ? 'gm-deepseek-v2' : provider === 'grok-acp' ? 'gm-grok-v2' : provider === 'codex-app-server' ? 'gm-codex-v2' : provider === 'antigravity-cli' ? 'gm-antigravity-v2' : 'gm-claude-v2');
    const profileDirectory = path.join(root, 'profile');
    const workingDirectory = path.join(root, 'work');
    fs.mkdirSync(profileDirectory, { recursive: true });
    fs.mkdirSync(workingDirectory, { recursive: true });
    return { profileDirectory, workingDirectory };
}

function grokEffort(): GrokGmEffort {
    const value = vscode.workspace.getConfiguration('textAdventure').get<string>('gmBridge.grokEffort', 'medium');
    return value === 'low' || value === 'high' ? value : 'medium';
}

function makeClient(profile: Profile, provider: ConnectedGmProvider): GmConnectionAdapter {
    const options = { ...profile, ...connectionDirectories(provider) };
    if (provider === 'deepseek-api') {
        if (!context) throw new Error('deepseek_key_required');
        return new DeepSeekGmClient({ ...options, maxTokens: profile.maxTokens ?? 4096,
            script: path.join(context.extensionPath, 'antigravity-skill', 'text-adventure-gm', 'scripts', 'deepseek_gm.py'),
            getApiKey: async () => (await context?.secrets.get(deepSeekSecretKey)) ?? '',
            onUsage: usage => {
                const text = usage ? t('gm.connect.deepseek.usage', { input: usage.input, output: usage.output, min: usage.estimatedUsdMin.toFixed(6), max: usage.estimatedUsdMax.toFixed(6), date: usage.priceDate })
                    : t('gm.connect.deepseek.usageUnknown');
                vscode.window.setStatusBarMessage(text, 30_000);
            } });
    }
    if (provider === 'grok-acp') return new GrokGmClient({ ...options, effort: grokEffort() });
    return provider === 'codex-app-server' ? new CodexGmClient(options)
        : provider === 'antigravity-cli' ? new AntigravityGmClient(options) : new ClaudeGmClient(options);
}

export async function configureCodexGm(): Promise<void> {
    if (!context || isGmConnectionBusy()) { return; }
    const generation = cancellationGeneration;
    const workspace = getWorkspacePath();
    const consent = await vscode.window.showWarningMessage(
        t('gm.connect.codex.consent'),
        { modal: true }, t('gm.connect.proceed'));
    if (!consent) { return; }
    const previous = context.workspaceState.get<Profile>(profileKey);
    const profile = { executable: previous?.executable ?? 'codex', model: previous?.model ?? 'gpt-5.6-terra' };
    if (isGmConnectionBusy() || generation !== cancellationGeneration || workspace !== getWorkspacePath()) { return; }
    let client: CodexGmClient | undefined;
    const startedAt = Date.now();
    // Only fixed lifecycle labels and duration; never authentication URLs, codes or account data.
    const diagnostic = (stage: string) => console.info(`[LoreRelay Codex login] ${stage}; elapsedMs=${Date.now() - startedAt}`);
    try {
        client = new CodexGmClient({ ...profile, ...connectionDirectories('codex-app-server') }); activeClient = client;
        let status = await client.initialize();
        if (status === 'login_required') {
            const method = await vscode.window.showQuickPick([
                { label: t('gm.connect.codex.device'), detail: t('gm.connect.codex.deviceDetail'), mode: 'device' },
                { label: t('gm.connect.codex.browser'), detail: t('gm.connect.codex.browserDetail'), mode: 'browser' },
            ], { title: t('gm.connect.codex.loginTitle') });
            if (!method || generation !== cancellationGeneration || workspace !== getWorkspacePath()) { diagnostic('cancelled_before_login'); return; }
            let loginId: string;
            let authUrl: string;
            if (method.mode === 'device') {
                const login = await client.startDeviceLogin();
                loginId = login.loginId; authUrl = login.verificationUrl;
                diagnostic('device_started');
                const proceed = await vscode.window.showInformationMessage(
                    t('gm.connect.codex.code', { code: login.userCode }),
                    { modal: true }, t('gm.connect.codex.copy'));
                if (!proceed || generation !== cancellationGeneration || workspace !== getWorkspacePath()) { diagnostic('cancelled_before_browser'); return; }
                await vscode.env.clipboard.writeText(login.userCode);
            } else {
                const login = await client.startLogin();
                loginId = login.loginId; authUrl = login.authUrl;
                diagnostic('browser_callback_started');
            }
            if (generation !== cancellationGeneration || workspace !== getWorkspacePath()) { diagnostic('cancelled_before_browser'); return; }
            if (!await vscode.env.openExternal(vscode.Uri.parse(authUrl))) { throw new Error('codex_login_browser_failed'); }
            const loginClient = client;
            await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification,
                title: t('gm.connect.codex.waiting'), cancellable: true }, async (_, token) => {
                const cancellation = token.onCancellationRequested(() => { diagnostic('cancelled_by_user'); loginClient.dispose(); });
                if (token.isCancellationRequested) loginClient.dispose();
                try { await loginClient.waitForLogin(loginId); }
                finally { cancellation.dispose(); }
            });
            status = await client.checkAuthentication();
        }
        if (status !== 'ready') { throw new Error('codex_login_required'); }
        if (generation !== cancellationGeneration || workspace !== getWorkspacePath()) { return; }
        diagnostic('authentication_confirmed');
        let models: Array<{ model: string; displayName: string }> = [];
        let catalogFailed = false;
        try { models = await client.listModels(); } catch { catalogFailed = true; }
        if (generation !== cancellationGeneration || workspace !== getWorkspacePath()) { return; }
        const choices = models.map(item => ({ label: item.displayName, model: item.model,
            description: item.model, detail: item.model === previous?.model ? t('gm.connect.current') : t('gm.connect.codex.catalog') }));
        choices.sort((a, b) => Number(b.model === previous?.model) - Number(a.model === previous?.model));
        choices.push({ label: t('gm.connect.manualModel'), model: '', description: '',
            detail: catalogFailed ? t('gm.connect.codex.noCatalog') : t('gm.connect.notListed') });
        const choice = await vscode.window.showQuickPick(choices, { title: t('gm.connect.codex.pick'),
            placeHolder: t('gm.connect.pickHint'), matchOnDescription: true });
        if (!choice || generation !== cancellationGeneration || workspace !== getWorkspacePath()) { return; }
        const model = choice.model || await vscode.window.showInputBox({ title: t('gm.connect.codex.modelId'), value: profile.model,
            validateInput: value => /^[a-zA-Z0-9_.-]{1,100}$/.test(value) ? undefined : t('gm.connect.enterModelId') });
        if (!model || generation !== cancellationGeneration || workspace !== getWorkspacePath()) { return; }
        profile.model = model;
        await context.workspaceState.update(profileKey, profile);
        await finishGmSetup('codex-app-server');
        void vscode.window.showInformationMessage(t('gm.connect.codex.done'));
    } catch (error) {
        diagnostic(error instanceof Error && error.message === 'codex_login_timeout' ? 'timed_out'
            : error instanceof Error && error.message === 'codex_connection_closed' ? 'connection_closed' : 'failed');
        void vscode.window.showErrorMessage(t('gm.connect.failed', { name: t('gm.connect.name.codex'), reason: formatGmConnectionError(error, t) }));
    } finally { client?.dispose(); if (activeClient === client) activeClient = undefined; }
}

export async function configureDeepSeekGm(): Promise<void> {
    if (!context || isGmConnectionBusy()) return;
    const generation = cancellationGeneration, workspace = getWorkspacePath();
    const consent = await vscode.window.showWarningMessage(
        t('gm.connect.deepseek.consent'),
        { modal: true }, t('gm.connect.deepseek.proceed'));
    if (!consent) return;
    const previous = context.workspaceState.get<Profile>(deepSeekProfileKey);
    const model = await vscode.window.showQuickPick(['deepseek-v4-flash', 'deepseek-v4-pro'], { title: t('gm.connect.deepseek.pick') });
    if (!model) return;
    const limit = await vscode.window.showInputBox({ title: t('gm.connect.deepseek.limit'), value: String(previous?.maxTokens ?? 4096),
        validateInput: value => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 32768 ? undefined : t('gm.connect.deepseek.limitRange') });
    if (!limit) return;
    const key = await vscode.window.showInputBox({ title: t('gm.connect.deepseek.key'), password: true, ignoreFocusOut: true,
        prompt: t('gm.connect.deepseek.keyHint') });
    if (key === undefined || isGmConnectionBusy() || generation !== cancellationGeneration || workspace !== getWorkspacePath()) return;
    const apiKey = key.trim() || await context.secrets.get(deepSeekSecretKey) || '';
    if (isGmConnectionBusy() || generation !== cancellationGeneration || workspace !== getWorkspacePath()) return;
    if (!apiKey) { void vscode.window.showErrorMessage(t('gm.connect.deepseek.keyNeeded')); return; }
    const profile = { executable: vscode.workspace.getConfiguration('textAdventure').get<string>('gmBridge.python', 'python'),
        model, maxTokens: Number(limit) };
    const client = new DeepSeekGmClient({ ...profile, ...connectionDirectories('deepseek-api'),
        script: path.join(context.extensionPath, 'antigravity-skill', 'text-adventure-gm', 'scripts', 'deepseek_gm.py'), getApiKey: async () => apiKey });
    activeClient = client;
    try {
        const status = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification,
            title: t('gm.connect.deepseek.checking', { model, limit }), cancellable: true }, async (_, token) => {
            const cancellation = token.onCancellationRequested(() => client.dispose());
            try { return await client.initialize(); } finally { cancellation.dispose(); }
        });
        if (status !== 'ready') throw new Error('deepseek_key_required');
        if (generation !== cancellationGeneration || workspace !== getWorkspacePath()) return;
        await context.secrets.store(deepSeekSecretKey, apiKey);
        await context.workspaceState.update(deepSeekProfileKey, profile);
        await finishGmSetup('deepseek-api');
        void vscode.window.showInformationMessage(t('gm.connect.deepseek.done', { model, limit }));
    } catch (error) { void vscode.window.showErrorMessage(t('gm.connect.failed', { name: 'DeepSeek GM', reason: formatGmConnectionError(error, t) })); }
    finally { client.dispose(); if (activeClient === client) activeClient = undefined; }
}

export async function configureGrokGm(): Promise<void> {
    if (!context || isGmConnectionBusy()) return;
    const generation = cancellationGeneration, workspace = getWorkspacePath();
    const consent = await vscode.window.showWarningMessage(
        t('gm.connect.grok.consent'),
        { modal: true }, t('gm.connect.asGm'));
    if (!consent || isGmConnectionBusy() || generation !== cancellationGeneration || workspace !== getWorkspacePath()) return;
    const previous = context.workspaceState.get<Profile>(grokProfileKey);
    const profile = { executable: previous?.executable ?? 'grok', model: previous?.model ?? '' };
    let client = new GrokGmClient({ ...profile, ...connectionDirectories('grok-acp') });
    let terminal: vscode.Terminal | undefined;
    const owner: GmConnectionAdapter = { initialize: () => client.initialize(), generate: (prompt, draft) => client.generate(prompt, draft),
        dispose: () => { client.dispose(); terminal?.dispose(); } };
    activeClient = owner;
    try {
        let models: Array<{ model: string; displayName: string }> = [];
        try { models = await client.listModels(); } catch { /* explicit manual fallback */ }
        if (generation !== cancellationGeneration || workspace !== getWorkspacePath()) return;
        const choices = models.map(item => ({ label: item.displayName, model: item.model,
            description: item.model === previous?.model ? t('gm.connect.current') : t('gm.connect.grok.candidate') }));
        choices.sort((a, b) => Number(b.model === previous?.model) - Number(a.model === previous?.model));
        choices.push({ label: t('gm.connect.manualModel'), model: '', description: models.length ? t('gm.connect.notListed') : t('gm.connect.noList') });
        const choice = await vscode.window.showQuickPick(choices, { title: t('gm.connect.grok.pick'),
            placeHolder: t('gm.connect.pickHint'), matchOnDescription: true });
        if (!choice || generation !== cancellationGeneration || workspace !== getWorkspacePath()) return;
        const model = choice.model || await vscode.window.showInputBox({ title: t('gm.connect.grok.modelId'), value: profile.model,
            prompt: t('gm.connect.grok.modelIdHint'),
            validateInput: value => /^[a-zA-Z0-9_.-]{1,100}$/.test(value) ? undefined : t('gm.connect.exactModelId') });
        if (!model || generation !== cancellationGeneration || workspace !== getWorkspacePath()) return;
        const current = grokEffort();
        const efforts: Array<{ label: string; effort: GrokGmEffort; description: string }> = [
            { label: t('gm.connect.grok.medium'), effort: 'medium', description: t('gm.connect.grok.mediumNote') },
            { label: t('gm.connect.grok.low'), effort: 'low', description: t('gm.connect.grok.lowNote') },
            { label: t('gm.connect.grok.high'), effort: 'high', description: t('gm.connect.grok.highNote') }];
        efforts.sort((a, b) => Number(b.effort === current) - Number(a.effort === current));
        const effort = await vscode.window.showQuickPick(efforts, { title: t('gm.connect.grok.effort'),
            placeHolder: t('gm.connect.grok.effortHint') });
        if (!effort || generation !== cancellationGeneration || workspace !== getWorkspacePath()) return;
        profile.model = model;
        client.dispose();
        client = new GrokGmClient({ ...profile, effort: effort.effort, ...connectionDirectories('grok-acp') });
        let status = await client.initialize();
        if (status === 'login_required') {
            const launch = client.loginLaunch();
            client.dispose();
            terminal = vscode.window.createTerminal({ name: t('gm.connect.grok.terminal'), shellPath: launch.executable,
                shellArgs: launch.args, cwd: launch.cwd, env: launch.env, strictEnv: true });
            terminal.show();
            while (status !== 'ready') {
                const check = await vscode.window.showInformationMessage(
                    t('gm.connect.grok.loginGuide'), t('gm.connect.grok.check'));
                if (!check || generation !== cancellationGeneration || workspace !== getWorkspacePath()) return;
                client = new GrokGmClient({ ...profile, effort: effort.effort, ...connectionDirectories('grok-acp') });
                status = await client.initialize();
                if (status !== 'ready') client.dispose();
            }
        }
        if (generation !== cancellationGeneration || workspace !== getWorkspacePath()) return;
        await context.workspaceState.update(grokProfileKey, profile);
        await vscode.workspace.getConfiguration('textAdventure').update('gmBridge.grokEffort', effort.effort, gmSettingTarget());
        await finishGmSetup('grok-acp');
        void vscode.window.showInformationMessage(t('gm.connect.grok.done'));
    } catch (error) {
        void vscode.window.showErrorMessage(t('gm.connect.failed', { name: 'Grok GM', reason: formatGmConnectionError(error, t) }));
    } finally { owner.dispose(); if (activeClient === owner) activeClient = undefined; }
}

export async function configureAntigravityGm(): Promise<void> {
    if (!context || isGmConnectionBusy()) return;
    const consent = await vscode.window.showWarningMessage(
        t('gm.connect.antigravity.consent'),
        { modal: true }, t('gm.connect.asGm'));
    if (!consent) return;
    const previous = context.workspaceState.get<Profile>(antigravityProfileKey);
    const model = await vscode.window.showInputBox({ title: t('gm.connect.antigravity.modelId'), value: previous?.model ?? '',
        validateInput: value => /^[a-zA-Z0-9_.-]{1,100}$/.test(value) ? undefined : t('gm.connect.exactModelId') });
    if (!model || isGmConnectionBusy()) return;
    const profile = { executable: previous?.executable ?? 'agy', model };
    const generation = cancellationGeneration, workspace = getWorkspacePath();
    const client = new AntigravityGmClient({ ...profile, ...connectionDirectories('antigravity-cli') });
    activeClient = client;
    const inputCancellation = new vscode.CancellationTokenSource();
    try {
        if (await client.initialize() === 'login_required') {
            await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification,
                title: t('gm.connect.antigravity.waiting'), cancellable: true }, async (_, token) => {
                const cancellation = token.onCancellationRequested(() => { inputCancellation.cancel(); client.dispose(); });
                try {
                    await client.login(async url => {
                        if (!await vscode.env.openExternal(vscode.Uri.parse(url))) throw new Error('antigravity_browser_failed');
                        return vscode.window.showInputBox({ title: t('gm.connect.antigravity.code'),
                            prompt: t('gm.connect.antigravity.codeHint'),
                            password: true, ignoreFocusOut: true }, inputCancellation.token);
                    });
                } finally { cancellation.dispose(); }
            });
        }
        if (generation !== cancellationGeneration || workspace !== getWorkspacePath()) return;
        await context.workspaceState.update(antigravityProfileKey, profile);
        await finishGmSetup('antigravity-cli');
        void vscode.window.showInformationMessage(t('gm.connect.antigravity.done'));
    } catch (error) {
        void vscode.window.showErrorMessage(t('gm.connect.failed', { name: 'Antigravity GM', reason: formatGmConnectionError(error, t) }));
    } finally {
        inputCancellation.cancel(); inputCancellation.dispose(); client.dispose();
        if (activeClient === client) activeClient = undefined;
    }
}

export async function configureClaudeGm(): Promise<void> {
    if (!context || isGmConnectionBusy()) return;
    const consent = await vscode.window.showWarningMessage(
        t('gm.connect.claude.consent'),
        { modal: true }, t('gm.connect.proceed'));
    if (!consent) return;
    const previous = context.workspaceState.get<Profile>(claudeProfileKey);
    const model = await vscode.window.showInputBox({ title: t('gm.connect.claude.modelId'), value: previous?.model ?? '',
        validateInput: value => /^claude-[a-zA-Z0-9_.-]{1,100}$/.test(value) ? undefined : t('gm.connect.claude.fullId') });
    if (!model || isGmConnectionBusy()) return;
    const profile = { executable: previous?.executable ?? 'claude', model };
    const generation = cancellationGeneration, workspace = getWorkspacePath();
    const client = new ClaudeGmClient({ ...profile, ...connectionDirectories('claude-code-subscription') });
    activeClient = client;
    try {
        if (await client.initialize() === 'login_required') {
            await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification,
                title: t('gm.connect.claude.waiting'), cancellable: true }, async (_, token) => {
                const cancellation = token.onCancellationRequested(() => client.dispose());
                try { await client.login(); } finally { cancellation.dispose(); }
            });
        }
        if (generation !== cancellationGeneration || workspace !== getWorkspacePath()) return;
        await context.workspaceState.update(claudeProfileKey, profile);
        await finishGmSetup('claude-code-subscription');
        void vscode.window.showInformationMessage(t('gm.connect.claude.done', { version: client.clientVersion ?? '' }));
    } catch (error) {
        void vscode.window.showErrorMessage(t('gm.connect.failed', { name: t('gm.connect.name.claude'), reason: formatGmConnectionError(error, t) }));
    } finally { client.dispose(); if (activeClient === client) activeClient = undefined; }
}

function captureWitness(workspace: string, requestId: string): GmConnectionWitness {
    const scope = loadExistingAcceptedTurnScope(workspace);
    if (!scope) { throw new Error('GM timeline scope is missing'); }
    const ledger = loadAcceptedTurnLedger(workspace, scope.campaignInstanceId);
    return { workspace, campaignInstanceId: scope.campaignInstanceId, timelineEpochId: scope.timelineEpochId,
        parentIdentityHash: activeEpochLedgerHead(ledger.records, scope)?.identityHash ?? null, hostSession, requestId };
}

export async function runConnectedGmCandidate(prompt: string, normalize: (reply: string) => TurnResult,
    onDraft: (text: string) => void, afterAccepted?: () => void, provider: ConnectedGmProvider = 'codex-app-server'): Promise<boolean> {
    if (!context || !mutationGate || activeClient) { throw new Error('GM connection is busy or unavailable'); }
    const profile = context.workspaceState.get<Profile>(connectionProfileKey(provider));
    const workspace = getWorkspacePath();
    if (!profile || !workspace) { throw new Error('Configure GM in AI connections first'); }
    const requestId = randomUUID();
    const generation = cancellationGeneration;
    const witness = captureWitness(workspace, requestId);
    const parentLease = getGameplayLease?.();
    if (parentLease && parentLease.workspaceKey !== workspace) { throw new Error('GM gameplay lease scope mismatch'); }
    const gate = new GmCandidateGate(witness);
    const stateHash = () => {
        const hash = createHash('sha256');
        for (const file of ['game_state.json', ...CHECKPOINT_MUTABLE_LEDGER_FILES, 'game_rules.json', 'world_forge.json']) {
            const target = path.join(workspace, file);
            hash.update(file + '\0');
            if (fs.existsSync(target)) {
                hash.update('present\0').update(createHash('sha256').update(fs.readFileSync(target)).digest());
            } else { hash.update('absent\0'); }
        }
        return hash.digest('hex');
    };
    const initialHash = stateHash();
    const endWait = beginReplyWait();
    const own: typeof asked = asked = { workspace };
    let client: GmConnectionAdapter | undefined;
    try {
        client = makeClient(profile, provider); activeClient = client;
        if (await client.initialize() !== 'ready') { throw new Error(provider === 'deepseek-api' ? 'deepseek_key_required' : provider === 'grok-acp' ? 'grok_login_required' : provider === 'codex-app-server' ? 'codex_login_required' : provider === 'antigravity-cli' ? 'antigravity_login_required' : 'claude_login_required'); }
        const reply = await client.generate(prompt, onDraft);
        const candidate = normalize(reply);
        const isCurrent = () => generation === cancellationGeneration && workspace === getWorkspacePath()
            && (!parentLease || getGameplayLease?.() === parentLease)
            && stateHash() === initialHash && gate.inspect(captureWitness(workspace, requestId), candidate) === 'ready';
        const commit = async () => {
            const { submitGmTurnCandidate } = await import('./gameStateSync');
            const outcome = await submitGmTurnCandidate(workspace, candidate, isCurrent);
            if (outcome.kind === 'newlyAccepted' && afterAccepted) {
                try { afterAccepted(); }
                catch { throw new Error('GM turn accepted; profile persistence incomplete. Do not replay.'); }
            }
            return outcome;
        };
        // Normal player input already owns the existing gameplay lease. Reacquiring it
        // would reject every reply as busy. A standalone dispatch still acquires the gate.
        const result = parentLease
            ? { status: 'completed' as const, value: await commit() }
            : await mutationGate.run(workspace, { actionKind: 'gm_candidate', requestId }, commit);
        if (result.status !== 'completed') { throw new Error(result.status === 'busy' ? 'WORLD_MUTATION_IN_PROGRESS' : 'GM result requires inspection'); }
        if (result.value.kind !== 'newlyAccepted') { throw new Error(result.value.reason ?? result.value.kind); }
        if (result.value.persistence === 'partial') { throw new Error('GM turn accepted; partial persistence requires inspection. Do not replay.'); }
        return true;
    } catch (error) {
        // What was accepted is told as such, wherever the page looks now.
        if (own.moved && !(error instanceof Error && error.message.startsWith('GM turn accepted'))) throw new Error('gm_folder_changed');
        throw error;
    } finally { gate.cancel(); client?.dispose(); if (activeClient === client) activeClient = undefined; if (asked === own) asked = undefined; endWait(); }
}
