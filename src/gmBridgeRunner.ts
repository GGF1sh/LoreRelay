import * as vscode from 'vscode';
import { NARRATIVE_MEMORY_INSTRUCTION } from './narrativeMemoryCore';
import { applyGmProfileUpdates } from './profileMemoJournal';
import * as fs from 'fs';
import * as path from 'path';
import { cancelGmConnection, isGmConnectionBusy, runConnectedGmCandidate } from './gmConnectionHost';
import { formatGmConnectionError, type ConnectedGmProvider } from './gmConnectionCore';
import { gmFailureKind, type GmFailureKind } from './gmStatusCore';
import { clearGmFailure, gmFailureWaiting, noteGmFailure, recordGmTurn, turnEnd, turnsEnded } from './gmStatus';
import { spawn, ChildProcess } from 'child_process';
import { t, getConfiguredLocale } from './i18n';
import {
    formatRedactedAction,
    maskSensitiveFileInArgs,
    safeUnlinkPlayerActionFile,
    writePlayerActionFile,
    writePromptFile
} from './playerAction';
import { getWorkspacePath, getGmProvider, writeJsonAtomic } from './workspacePaths';
import { sanitizeGameStateForPersist } from './gameStateSanitize';
import { clearMediaAgentCaches } from './mediaAgent';
import {
    buildLocalGmEnv,
    resolveGmBridgeScript,
    resolvePythonCommand
} from './skillScriptRunner';
import { DiceLedgerEntry, type TurnResult } from './types/TurnResult';
import { dispatchStreamMediaHints, parseGmStreamChunk, resetMediaStreamCache } from './mediaAgent';
import { notifyRemoteGmBusy } from './remotePlayServer';
import { beginGmRun, finishGmRun } from './turnResultFallback';
import {
    acknowledgePromptReceiptAfterAccepted,
    buildProductionPromptAssembly,
    buildGrokPromptFromContext,
    getTriggeredLoreLabels,
    postPromptContextToWebview,
} from './gmPromptBuilder';
import { getCachedGameState } from './gameStateSync';
import { forgetPrompt, notePrompt } from './worldLineStoreCore';
import { enqueueVlmAnalysis, buildVlmMetaFromGameState, isVlmEnabled } from './vlmQueue';
import {
    attachTurnResultPromptReceipt,
    buildTurnResultPromptReceiptMeta,
    hashPromptReceiptText,
    withPromptReceiptDiagnostics,
    type PromptDeliveryReceipt,
    type PromptReceiptProvider,
    type TurnResultPromptReceiptMeta,
} from './promptReceiptCore';
import {
    buildVscodeLmTurnResult,
    extractVscodeLmJsonBlock,
    nextVscodeLmTurnIdFromEntries,
    stripVscodeLmJsonBlock,
    substituteDiceMarkersWithLedger,
    type VscodeLmGmJson,
} from './vscodeLmTurnResultCore';
import type { VscodeLmProfileOptions } from './connectionProfileCore';
import {
    ensureAcceptedTurnScope,
    ensureAcceptedTurnWriterLease,
    getAcceptedTurnRestoreRepairLatchOutcome,
} from './acceptedTurnReplayGuard';


let grokOutputChannel: vscode.OutputChannel | undefined;
let grokProcess: ChildProcess | undefined;
let gmProcess: ChildProcess | undefined;
let grokSessionActive = false;
/** What the Grok session was told and what it replied. Anything else is unknown to it. */
let grokSessionEntryIds: ReadonlySet<string> = new Set();
let localGmSessionActive = false;
let agenticBridgeBusy = false;
let parlorLmBusy = false;
let pendingDiceLedgerWritten = false;
let gmCancellationRequested = false;
const activeGmCancellationSources = new Set<vscode.CancellationTokenSource>();

export interface GmBridgeRunnerDeps {
    getPanel: () => vscode.WebviewPanel | undefined;
    buildGrokPrompt: (playerAction: string, isContinuation: boolean) => string;
    getOpenRouterApiKey: () => Promise<string>;
    subscriptions: vscode.Disposable[];
}

let deps: GmBridgeRunnerDeps | undefined;

export function initGmBridgeRunner(runnerDeps: GmBridgeRunnerDeps): void {
    deps = runnerDeps;
}

function requireDeps(): GmBridgeRunnerDeps {
    if (!deps) {
        throw new Error('initGmBridgeRunner must be called before using GM bridge');
    }
    return deps;
}

export function getGmBridgeOutputChannel(): vscode.OutputChannel {
    if (!grokOutputChannel) {
        grokOutputChannel = vscode.window.createOutputChannel('LoreRelay: GM Bridge');
        deps?.subscriptions.push(grokOutputChannel);
    }
    return grokOutputChannel;
}

function resolveGrokCommand(configured: string): string {
    if (configured && configured !== 'grok') {
        return configured;
    }
    const home = process.env.USERPROFILE || process.env.HOME || '';
    const defaultPath = process.platform === 'win32'
        ? path.join(home, '.grok', 'bin', 'grok.exe')
        : path.join(home, '.grok', 'bin', 'grok');
    if (fs.existsSync(defaultPath)) {
        return defaultPath;
    }
    return 'grok';
}

export function isGmBridgeBusy(): boolean {
    return Boolean(isGmConnectionBusy() || grokProcess || gmProcess || agenticBridgeBusy || parlorLmBusy || activeGmCancellationSources.size > 0);
}

export function isGmBridgeCancellationRequested(): boolean {
    return gmCancellationRequested;
}

export function isParlorBridgeBusy(): boolean {
    return parlorLmBusy || isGmConnectionBusy();
}

export function setAgenticBridgeBusy(busy: boolean): void {
    agenticBridgeBusy = busy;
}

function clearDiceLedgerIfPending(): void {
    if (!pendingDiceLedgerWritten) {
        return;
    }
    pendingDiceLedgerWritten = false;
    const workspacePath = getWorkspacePath();
    if (!workspacePath) {
        return;
    }
    const ledgerPath = path.join(workspacePath, 'dice_ledger.json');
    try {
        if (fs.existsSync(ledgerPath)) {
            fs.unlinkSync(ledgerPath);
        }
    } catch (e) {
        console.warn('[gmBridge] Failed to clear dice_ledger after GM failure', e);
    }
}

/** For the page's notice and, for people who are not looking at it, the usual VS Code message. */
function tellGmFailure(kind: GmFailureKind, detail: string): void {
    noteGmFailure(kind, detail);
    void vscode.window.showErrorMessage(detail);
}

function handleGmBridgeFailure(): void {
    clearDiceLedgerIfPending();
    notifyRemoteGmBusy(false);
    vscode.window.setStatusBarMessage('');
}

export function killGmBridgeProcesses(): void {
    cancelGmConnection();
    const wasBusy = Boolean(grokProcess || gmProcess || agenticBridgeBusy);
    if (grokProcess) {
        grokProcess.kill();
        grokProcess = undefined;
    }
    if (gmProcess) {
        gmProcess.kill();
        gmProcess = undefined;
    }
    for (const source of activeGmCancellationSources) {
        source.cancel();
    }
    agenticBridgeBusy = false;
    if (wasBusy) {
        handleGmBridgeFailure();
    }
}

function requestActiveGmCancellation(): void {
    const wasBusy = isGmBridgeBusy();
    cancelGmConnection();
    // Keep process handles registered until their close handlers run. This keeps
    // the gameplay input lease locked and prevents a canceled turn racing the next one.
    grokProcess?.kill();
    gmProcess?.kill();
    for (const source of activeGmCancellationSources) {
        source.cancel();
    }
    if (wasBusy) {
        handleGmBridgeFailure();
    }
}

export function cancelGmBridgeRun(requestPending = false): boolean {
    const wasBusy = isGmBridgeBusy();
    const accepted = wasBusy || requestPending;
    if (accepted) {
        gmCancellationRequested = true;
        requestActiveGmCancellation();
    }
    // The webview has already disabled the button and input controls. Always
    // terminate that optimistic state, even if provider dispatch has not yet
    // registered a worker (or there is no worker for clipboard mode).
    deps?.getPanel()?.webview.postMessage({ type: 'gmEnd', ...turnEnd(false), canceled: true });
    return accepted;
}

export function consumeGmBridgeCancellationRequest(): boolean {
    const canceled = gmCancellationRequested;
    gmCancellationRequested = false;
    return canceled;
}

function createTrackedCancellationSource(): vscode.CancellationTokenSource {
    const source = new vscode.CancellationTokenSource();
    activeGmCancellationSources.add(source);
    return source;
}

function disposeTrackedCancellationSource(source: vscode.CancellationTokenSource): void {
    activeGmCancellationSources.delete(source);
    source.dispose();
}

export function resetGmBridgeSessions(): void {
    grokSessionActive = false;
    grokSessionEntryIds = new Set();
    localGmSessionActive = false;
}

export interface GrokPromptRunResult {
    exitCode: number | null;
    timedOut: boolean;
    stdout: string;
}

/** Spawn Grok CLI for a single prompt file (used by Phase 9 agentic stages). */
export async function runGrokPromptFile(options: {
    cwd: string;
    promptFile: string;
    continueSession: boolean;
    timeoutMs: number;
    stageLabel: string;
    playerAction?: string;
}): Promise<GrokPromptRunResult> {
    const config = vscode.workspace.getConfiguration('textAdventure');
    const grokCmd = resolveGrokCommand(config.get<string>('grokBridge.command', 'grok') || 'grok');
    const autoApprove = config.get<boolean>('grokBridge.autoApprove', false);
    const args = ['--prompt-file', options.promptFile, '--cwd', options.cwd];
    if (autoApprove) {
        args.push('--always-approve');
    }
    if (options.continueSession) {
        args.push('--continue');
    }

    const channel = getGmBridgeOutputChannel();
    channel.appendLine(
        `\n[${options.stageLabel}] > ${grokCmd} --prompt-file <redacted-file> --cwd ${options.cwd}`
    );
    if (options.playerAction) {
        channel.appendLine(`Player action: ${formatRedactedAction(options.playerAction)}\n`);
    }

    return new Promise((resolve) => {
        let stdout = '';
        let finished = false;
        let timedOut = false;

        const timer = setTimeout(() => {
            timedOut = true;
            if (grokProcess) {
                grokProcess.kill();
            }
        }, options.timeoutMs);

        const finish = (exitCode: number | null) => {
            if (finished) { return; }
            finished = true;
            clearTimeout(timer);
            grokProcess = undefined;
            resolve({ exitCode, timedOut, stdout });
        };

        grokProcess = spawn(grokCmd, args, {
            cwd: options.cwd,
            shell: false,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: process.env,
        });

        grokProcess.stdout?.on('data', (data: Buffer) => {
            const text = data.toString();
            stdout += text;
            if (stdout.length > GM_STREAM_BUFFER_MAX) {
                stdout = stdout.slice(-GM_STREAM_BUFFER_MAX);
            }
            channel.append(text);
        });

        grokProcess.stderr?.on('data', (data: Buffer) => {
            channel.append(data.toString());
        });

        grokProcess.on('error', (err) => {
            channel.appendLine(`\n[${options.stageLabel} error: ${err.message}]`);
            finish(null);
        });

        grokProcess.on('close', (code) => {
            channel.appendLine(`\n[${options.stageLabel} exited with code ${code ?? 'unknown'}]`);
            finish(code ?? null);
        });
    });
}

/** vscode-lm agentic stage: prompt in, stdout text out (no game_state writes). */
export async function runVscodeLmAgenticStage(options: {
    prompt: string;
    stageLabel: string;
    timeoutMs: number;
    playerAction?: string;
}): Promise<GrokPromptRunResult> {
    const channel = getGmBridgeOutputChannel();
    const config = vscode.workspace.getConfiguration('textAdventure');
    const vendor = config.get<string>('gmBridge.vscodeLm.vendor', '').trim() || undefined;
    const family = config.get<string>('gmBridge.vscodeLm.family', '').trim() || undefined;
    const modelId = config.get<string>('gmBridge.vscodeLm.model', '').trim() || undefined;

    const selector: vscode.LanguageModelChatSelector = {};
    if (vendor) { selector.vendor = vendor; }
    if (family) { selector.family = family; }
    if (modelId) { selector.id = modelId; }

    const models = await vscode.lm.selectChatModels(Object.keys(selector).length ? selector : {});
    if (gmCancellationRequested) {
        return { exitCode: 1, timedOut: false, stdout: '' };
    }
    if (!models.length) {
        channel.appendLine(`[${options.stageLabel}] vscode-lm: no model available`);
        return { exitCode: 1, timedOut: false, stdout: '' };
    }
    const model = models[0];
    channel.appendLine(`\n[${options.stageLabel}] vscode-lm model=${model.name} (${model.vendor}/${model.family})`);
    if (options.playerAction) {
        channel.appendLine(`Player action: ${formatRedactedAction(options.playerAction)}\n`);
    }

    const cts = createTrackedCancellationSource();
    const timer = setTimeout(() => cts.cancel(), options.timeoutMs);
    let stdout = '';
    let timedOut = false;

    try {
        const response = await model.sendRequest(
            [vscode.LanguageModelChatMessage.User(options.prompt)],
            {},
            cts.token
        );
        for await (const chunk of response.stream) {
            if (chunk instanceof vscode.LanguageModelTextPart) {
                stdout += chunk.value;
                if (stdout.length > GM_STREAM_BUFFER_MAX) {
                    stdout = stdout.slice(-GM_STREAM_BUFFER_MAX);
                }
                channel.append(chunk.value);
            }
        }
        channel.appendLine(`\n[${options.stageLabel} vscode-lm: complete]`);
        return { exitCode: 0, timedOut: false, stdout };
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        timedOut = cts.token.isCancellationRequested;
        channel.appendLine(`\n[${options.stageLabel} vscode-lm error: ${msg}]`);
        return { exitCode: 1, timedOut, stdout };
    } finally {
        clearTimeout(timer);
        disposeTrackedCancellationSource(cts);
    }
}

/** Local LLM agentic stage via agentic_stage_gm.py (stdout only, no game_state writes). */
export async function runLocalAgenticStage(options: {
    provider: 'ollama' | 'koboldcpp' | 'openrouter';
    cwd: string;
    promptFile: string;
    timeoutMs: number;
    stageLabel: string;
    playerAction?: string;
    getOpenRouterApiKey: () => Promise<string>;
}): Promise<GrokPromptRunResult> {
    const scriptPath = resolveGmBridgeScript('agentic_stage_gm.py');
    if (!scriptPath) {
        const channel = getGmBridgeOutputChannel();
        channel.appendLine(`[${options.stageLabel}] agentic_stage_gm.py not found`);
        return { exitCode: 1, timedOut: false, stdout: '' };
    }

    const python = resolvePythonCommand();
    const config = vscode.workspace.getConfiguration('textAdventure');
    const args = [
        scriptPath,
        '--cwd', options.cwd,
        '--provider', options.provider,
        '--prompt-file', options.promptFile,
    ];

    if (options.provider === 'ollama') {
        const model = config.get<string>('gmBridge.ollama.model', '').trim();
        const url = config.get<string>('gmBridge.ollama.url', '').trim();
        if (model) { args.push('--model', model); }
        if (url) { args.push('--url', url); }
    } else if (options.provider === 'koboldcpp') {
        const url = config.get<string>('gmBridge.koboldcpp.url', '').trim();
        if (url) { args.push('--url', url); }
    }
    let openRouterApiKey = '';
    if (options.provider === 'openrouter') {
        openRouterApiKey = await options.getOpenRouterApiKey();
        if (gmCancellationRequested) {
            return { exitCode: 1, timedOut: false, stdout: '' };
        }
        const apiKey = openRouterApiKey;
        if (!apiKey) {
            return { exitCode: 1, timedOut: false, stdout: '' };
        }
        const model = config.get<string>('gmBridge.openRouter.model', '').trim();
        if (model) { args.push('--model', model); }
    }

    const channel = getGmBridgeOutputChannel();
    channel.appendLine(
        `\n[${options.stageLabel}] > ${python} ${maskSensitiveFileInArgs(args, options.promptFile).join(' ')}`
    );
    if (options.playerAction) {
        channel.appendLine(`Player action: ${formatRedactedAction(options.playerAction)}\n`);
    }

    const env = buildLocalGmEnv(options.provider);
    if (options.provider === 'openrouter') {
        env.OPENROUTER_API_KEY = openRouterApiKey;
    }

    return new Promise((resolve) => {
        let stdout = '';
        let finished = false;
        let timedOut = false;

        const timer = setTimeout(() => {
            timedOut = true;
            if (gmProcess) {
                gmProcess.kill();
            }
        }, options.timeoutMs);

        const finish = (exitCode: number | null) => {
            if (finished) { return; }
            finished = true;
            clearTimeout(timer);
            gmProcess = undefined;
            resolve({ exitCode, timedOut, stdout });
        };

        gmProcess = spawn(python, args, {
            cwd: options.cwd,
            shell: false,
            stdio: ['ignore', 'pipe', 'pipe'],
            env,
        });

        gmProcess.stdout?.on('data', (data: Buffer) => {
            const text = data.toString();
            stdout += text;
            if (stdout.length > GM_STREAM_BUFFER_MAX) {
                stdout = stdout.slice(-GM_STREAM_BUFFER_MAX);
            }
            channel.append(text);
        });
        gmProcess.stderr?.on('data', (data: Buffer) => channel.append(data.toString()));
        gmProcess.on('error', (err) => {
            channel.appendLine(`\n[${options.stageLabel} error: ${err.message}]`);
            finish(null);
        });
        gmProcess.on('close', (code) => {
            channel.appendLine(`\n[${options.stageLabel} exited with code ${code ?? 'unknown'}]`);
            finish(code ?? null);
        });
    });
}

const GM_STREAM_BUFFER_MAX = 64 * 1024;

/** Parse GM stdout for early BGM/SFX/imagePrompt and dispatch without blocking the GM process. */
function createGmStreamMediaTap(): { append(chunk: string): void; reset(): void } {
    let buffer = '';
    return {
        reset() {
            buffer = '';
            resetMediaStreamCache();
            clearMediaAgentCaches();
        },
        append(chunk: string) {
            buffer += chunk;
            if (buffer.length > GM_STREAM_BUFFER_MAX) {
                buffer = buffer.slice(-GM_STREAM_BUFFER_MAX);
            }
            const hints = parseGmStreamChunk(buffer);
            if (hints.bgm || hints.mood || hints.sfx || hints.imagePrompt) {
                dispatchStreamMediaHints(hints);
            }
        }
    };
}

function resolvePromptReceiptProvider(provider: string): PromptReceiptProvider {
    switch (provider) {
        case 'grok':
        case 'ollama':
        case 'koboldcpp':
        case 'openrouter':
        case 'command':
        case 'vscode-lm':
            return provider;
        default:
            return 'grok';
    }
}

export function createPromptAcceptedCallbackForTests(
    receipt: PromptDeliveryReceipt,
    channel: vscode.OutputChannel,
    onAccepted?: (acceptedTurn?: TurnResult) => void
): (acceptedTurn?: TurnResult) => void {
    return (acceptedTurn?: TurnResult) => {
        const ack = acknowledgePromptReceiptAfterAccepted(receipt, acceptedTurn);
        if (!ack.correlated) {
            channel.appendLine(`[PROMPT-001C] Accepted without trusted receipt correlation; ACK skipped for ${receipt.receiptId}.`);
        } else if (ack.failedTokenIds.length > 0) {
            channel.appendLine(
                `[PROMPT-001C] ACK partial failure receipt=${receipt.receiptId} failed=${ack.failedTokenIds.join(',')}`
            );
        }
        onAccepted?.(acceptedTurn);
    };
}

async function invokeGrokBridge(playerAction: string): Promise<boolean> {
    const { getPanel } = requireDeps();
    const config = vscode.workspace.getConfiguration('textAdventure');
    if (!config.get<boolean>('grokBridge.enabled', true)) {
        return false;
    }

    const cwd = getWorkspacePath();
    if (!cwd) {
        tellGmFailure('folder', t('extension.error.workspaceRequired'));
        return false;
    }

    const grokCmd = resolveGrokCommand(config.get<string>('grokBridge.command', 'grok') || 'grok');
    const autoApprove = config.get<boolean>('grokBridge.autoApprove', false);
    const isContinuation = grokSessionActive;
    const promptOptions = isContinuation ? { seenEntryIds: grokSessionEntryIds } : undefined;
    const promptAssembly = buildProductionPromptAssembly(playerAction, 'grok', promptOptions);
    const prompt = buildGrokPromptFromContext(playerAction, isContinuation, promptAssembly.promptText);
    const promptFile = writePromptFile(cwd, prompt);

    const args = ['--prompt-file', promptFile, '--cwd', cwd];
    if (autoApprove) {
        args.push('--always-approve');
    }
    if (isContinuation) {
        args.push('--continue');
    }

    const channel = getGmBridgeOutputChannel();
    channel.clear();
    channel.appendLine(`> ${grokCmd} --prompt-file <redacted-file> --cwd ${cwd}${autoApprove ? ' --always-approve' : ''}${isContinuation ? ' --continue' : ''}`);
    channel.appendLine(`Player action: ${formatRedactedAction(playerAction)}\n`);

    getPanel()?.webview.postMessage({ type: 'gmStart' });
    postPromptContextToWebview(playerAction, promptOptions);
    notifyRemoteGmBusy(true);
    vscode.window.setStatusBarMessage(t('extension.status.gmProcessing'), 0);

    const mediaTap = createGmStreamMediaTap();
    mediaTap.reset();
    const prevGmState = beginGmRun(createPromptAcceptedCallbackForTests(
        withPromptReceiptDiagnostics(promptAssembly.receipt, {
            transportPayloadHash: hashPromptReceiptText(prompt),
        }),
        channel,
        (turn) => {
            grokSessionActive = true;
            grokSessionEntryIds = new Set([...(promptOptions?.seenEntryIds ?? []), ...promptAssembly.toldEntryIds, ...(turn?.turnId ? [turn.turnId] : [])]);
        }
    ));

    return new Promise((resolve) => {
        let finished = false;
        const finishGrok = (success: boolean) => {
            if (finished) { return; }
            finished = true;
            grokProcess = undefined;
            safeUnlinkPlayerActionFile(promptFile);
            vscode.window.setStatusBarMessage('');
            notifyRemoteGmBusy(false);
            if (!gmCancellationRequested) {
                getPanel()?.webview.postMessage({ type: 'gmEnd', ...turnEnd(success) });
            }
            resolve(success);
        };

        grokProcess = spawn(grokCmd, args, {
            cwd,
            shell: false,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: process.env
        });

        grokProcess.stdout?.on('data', (data: Buffer) => {
            const text = data.toString();
            channel.append(text);
            mediaTap.append(text);
        });

        grokProcess.stderr?.on('data', (data: Buffer) => {
            channel.append(data.toString());
        });

        grokProcess.on('error', (err) => {
            channel.appendLine(`\n[Error: ${err.message}]`);
            finishGmRun(prevGmState, playerAction, false);
            handleGmBridgeFailure();
            tellGmFailure('start', t('extension.error.grokFailed', { message: err.message }));
            finishGrok(false);
        });

        grokProcess.on('close', (code) => {
            channel.appendLine(`\n[grok exited with code ${code ?? 'unknown'}]`);

            if (code === 0) {
                pendingDiceLedgerWritten = false;
                finishGmRun(prevGmState, playerAction, true);
                vscode.window.showInformationMessage(t('extension.info.grokDone'));
                finishGrok(true);
            } else {
                finishGmRun(prevGmState, playerAction, false);
                handleGmBridgeFailure();
                if (!gmCancellationRequested) {
                    tellGmFailure('unknown',
                        t('extension.warning.grokExit', { code: String(code ?? 'unknown') })
                    );
                }
                finishGrok(false);
            }
        });
    });
}

async function invokeLocalLlmBridge(
    provider: 'ollama' | 'koboldcpp' | 'openrouter',
    playerAction: string
): Promise<boolean> {
    const { getPanel, getOpenRouterApiKey } = requireDeps();
    let scriptName = 'ollama_gm.py';
    if (provider === 'koboldcpp') { scriptName = 'koboldcpp_gm.py'; }
    if (provider === 'openrouter') { scriptName = 'openrouter_gm.py'; }

    const scriptPath = resolveGmBridgeScript(scriptName);
    if (!scriptPath) {
        tellGmFailure('start',
            t('extension.error.scriptNotFound', { script: scriptName })
        );
        return false;
    }

    const cwd = getWorkspacePath();
    if (!cwd) {
        tellGmFailure('folder', t('extension.error.workspaceRequired'));
        return false;
    }

    const python = resolvePythonCommand();
    const config = vscode.workspace.getConfiguration('textAdventure');
    const actionFile = writePlayerActionFile(cwd, playerAction);
    const args = [scriptPath, '--cwd', cwd, '--action-file', actionFile, '--locale', getConfiguredLocale()];
    let openRouterApiKey = '';
    if (localGmSessionActive || grokSessionActive) {
        args.push('--continue-game');
    }

    if (provider === 'ollama') {
        const model = config.get<string>('gmBridge.ollama.model', '').trim();
        const url = config.get<string>('gmBridge.ollama.url', '').trim();
        if (model) { args.push('--model', model); }
        if (url) { args.push('--url', url); }
    } else if (provider === 'koboldcpp') {
        const url = config.get<string>('gmBridge.koboldcpp.url', '').trim();
        if (url) { args.push('--url', url); }
    } else if (provider === 'openrouter') {
        openRouterApiKey = await getOpenRouterApiKey();
        const model = config.get<string>('gmBridge.openRouter.model', '').trim();
        if (!openRouterApiKey) {
            safeUnlinkPlayerActionFile(actionFile);
            tellGmFailure('login', t('extension.error.openRouterKeyMissing'));
            return false;
        }
        if (model) { args.push('--model', model); }
    }

    const channel = getGmBridgeOutputChannel();
    channel.clear();
    channel.appendLine(`> ${python} ${maskSensitiveFileInArgs(args, actionFile).join(' ')}`);
    channel.appendLine(`Provider: ${provider}`);
    channel.appendLine(`Player action: ${formatRedactedAction(playerAction)}\n`);

    getPanel()?.webview.postMessage({ type: 'gmStart' });
    postPromptContextToWebview(playerAction);
    notifyRemoteGmBusy(true);
    vscode.window.setStatusBarMessage(t('extension.status.gmProcessing'), 0);

    const env = buildLocalGmEnv(provider);
    if (provider === 'openrouter') {
        env.OPENROUTER_API_KEY = openRouterApiKey;
    }

    const mediaTap = createGmStreamMediaTap();
    mediaTap.reset();
    const prevGmState = beginGmRun(() => { localGmSessionActive = true; });

    return new Promise((resolve) => {
        gmProcess = spawn(python, args, {
            cwd,
            shell: false,
            stdio: ['ignore', 'pipe', 'pipe'],
            env
        });

        gmProcess.stdout?.on('data', (data: Buffer) => {
            const text = data.toString();
            channel.append(text);
            mediaTap.append(text);
        });
        gmProcess.stderr?.on('data', (data: Buffer) => channel.append(data.toString()));

        let finished = false;
        const finishGm = (code: number | null) => {
            if (finished) { return; }
            finished = true;
            safeUnlinkPlayerActionFile(actionFile);
            gmProcess = undefined;
            vscode.window.setStatusBarMessage('');
            notifyRemoteGmBusy(false);
            if (!gmCancellationRequested) {
                // The reason goes out with the one gmEnd of this turn.
                if (code !== 0 && !gmFailureWaiting()) {
                    tellGmFailure('unknown',
                        t('extension.warning.localExit', { provider, code: String(code ?? 'unknown') })
                    );
                }
                getPanel()?.webview.postMessage({ type: 'gmEnd', ...turnEnd(code === 0) });
            }
            channel.appendLine(`\n[${provider} exited with code ${code ?? 'unknown'}]`);

            if (code === 0) {
                pendingDiceLedgerWritten = false;
                finishGmRun(prevGmState, playerAction, true);
                let msgKey = 'extension.info.gmDone';
                if (provider === 'ollama') { msgKey = 'extension.info.ollamaDone'; }
                if (provider === 'koboldcpp') { msgKey = 'extension.info.koboldDone'; }
                vscode.window.showInformationMessage(t(msgKey));
                resolve(true);
            } else {
                finishGmRun(prevGmState, playerAction, false);
                handleGmBridgeFailure();
                resolve(false);
            }
        };

        gmProcess.on('error', (err) => {
            channel.appendLine(`\n[Error: ${err.message}]`);
            finishGmRun(prevGmState, playerAction, false);
            handleGmBridgeFailure();
            tellGmFailure('start', t('extension.error.gmBridgeFailed', { provider, message: err.message }));
            finishGm(null);
        });

        gmProcess.on('close', (code) => finishGm(code));
    });
}

function substituteBridgeArgs(args: string[], playerAction: string, cwd: string, actionFile?: string): string[] {
    return args.map((arg) =>
        arg
            .replace(/\{actionFile\}/g, actionFile ?? '')
            .replace(/\{action\}/g, playerAction)
            .replace(/\{cwd\}/g, cwd)
    );
}

async function invokeCustomGmBridge(playerAction: string): Promise<boolean> {
    const { getPanel } = requireDeps();
    const config = vscode.workspace.getConfiguration('textAdventure');
    const executable = config.get<string>('gmBridge.command', '').trim();
    if (!executable) {
        tellGmFailure('unset', t('extension.error.gmCommandUnset'));
        return false;
    }

    const cwd = getWorkspacePath();
    if (!cwd) {
        tellGmFailure('folder', t('extension.error.workspaceRequired'));
        return false;
    }

    const argTemplate = config.get<string[]>('gmBridge.commandArgs', ['--prompt-file', '{actionFile}', '--cwd', '{cwd}', '--always-approve']);
    const usesActionFile = argTemplate.some((arg) => arg.includes('{actionFile}'));
    const actionFile = usesActionFile ? writePlayerActionFile(cwd, playerAction) : undefined;
    const args = substituteBridgeArgs(argTemplate, playerAction, cwd, actionFile);

    const channel = getGmBridgeOutputChannel();
    channel.clear();
    channel.appendLine(`> ${executable} ${maskSensitiveFileInArgs(args, actionFile ?? '').join(' ')}`);
    channel.appendLine(`Player action: ${formatRedactedAction(playerAction)}\n`);

    getPanel()?.webview.postMessage({ type: 'gmStart' });
    postPromptContextToWebview(playerAction);
    notifyRemoteGmBusy(true);
    vscode.window.setStatusBarMessage(t('extension.status.gmProcessing'), 0);

    const mediaTap = createGmStreamMediaTap();
    mediaTap.reset();
    const prevGmState = beginGmRun();

    return new Promise((resolve) => {
        let finished = false;
        const finishGm = (success: boolean) => {
            if (finished) { return; }
            finished = true;
            gmProcess = undefined;
            safeUnlinkPlayerActionFile(actionFile);
            vscode.window.setStatusBarMessage('');
            notifyRemoteGmBusy(false);
            if (!gmCancellationRequested) {
                getPanel()?.webview.postMessage({ type: 'gmEnd', ...turnEnd(success) });
            }
            resolve(success);
        };

        gmProcess = spawn(executable, args, {
            cwd,
            shell: false,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: process.env
        });

        gmProcess.stdout?.on('data', (data: Buffer) => {
            const text = data.toString();
            channel.append(text);
            mediaTap.append(text);
        });
        gmProcess.stderr?.on('data', (data: Buffer) => channel.append(data.toString()));

        gmProcess.on('error', (err) => {
            channel.appendLine(`\n[Error: ${err.message}]`);
            finishGmRun(prevGmState, playerAction, false);
            handleGmBridgeFailure();
            tellGmFailure('start', t('extension.error.gmCommandFailed', { message: err.message }));
            finishGm(false);
        });

        gmProcess.on('close', (code) => {
            channel.appendLine(`\n[exited with code ${code ?? 'unknown'}]`);
            if (code === 0) {
                pendingDiceLedgerWritten = false;
                finishGmRun(prevGmState, playerAction, true);
                vscode.window.showInformationMessage(t('extension.info.gmDone'));
                finishGm(true);
            } else {
                finishGmRun(prevGmState, playerAction, false);
                handleGmBridgeFailure();
                if (!gmCancellationRequested) {
                    tellGmFailure('unknown', t('extension.warning.gmCommandExit', { code: String(code ?? 'unknown') }));
                }
                finishGm(false);
            }
        });
    });
}

// ===== vscode-lm プロバイダ =====

const VSCODE_LM_JSON_SCHEMA = `
${NARRATIVE_MEMORY_INSTRUCTION}
JSON schema (output CHANGES only — LoreRelay merges into existing state):
{
  "entries": [{"id":"turn-N","role":"gm","sender":"Game Master","content":"(narrative)","imagePrompt":"(optional English scene prompt)"}],
  "status": {"location":"...","time":"...","hp":{"current":20,"max":20},"mp":{"current":10,"max":10},"condition":["..."],"inventory":["..."],"skills":["..."],"funds":"..."},
  "options": ["option1","option2","option3"],
  "theme": "fantasy",
  "bgm": "track_id",
  "mood": "tense",
  "sfx": "door_open",
  "profileUpdates": [{"characterId":"alice","dynamicProfile":"Updated memory..."}],
  "gameOver": {"active":true,"message":"Ending...","victory":false},
  "turn_result": {"elapsedWorldTurns":0,"tradeOps":[],"resolvedQuests":[],"reputationOps":[]}
}
theme values: fantasy / cyberpunk / scifi / postapoc / modern / eastern / horror / steampunk
turn_result contains only commands explicitly warranted by this action. Use the exact marketLocationId, commodityId and quest IDs supplied in context, never translated display names. Do not replay a previous trade or quest reward. Empty commands mean narration only; do not claim an unsubmitted purchase, delivery or reward has been applied. Keep elapsedWorldTurns=0 for ordinary conversation. Canonical current location, cargo and credits override older narration or scenario setup. If movement cannot be committed from the supplied context, direct the player to the travel UI instead of declaring arrival.`;

const VSCODE_LM_SYSTEM_PROMPTS: Record<string, string> = {
    ja: `あなたはテキストアドベンチャーのゲームマスター（GM）です。プレイヤーの行動に対してリアルな描写・NPC反応・環境変化を返してください。\n\n【乱数ルール】公平な乱数が必要な場面では {{DICE:1d20}} のようにマーカーを出力してください。システムが実際のダイスを振ります。\n\n【出力形式】\n1. 日本語のナラティブを書く\n2. 最後に \`\`\`json ブロックを1つ付ける\n3. NPCとプレイヤーの関係性が変わった場合は profileUpdates を含める\n${VSCODE_LM_JSON_SCHEMA}`,
    en: `You are a text-adventure Game Master (GM). Respond to player actions with vivid narrative, NPC reactions, and environmental changes.\n\n[Dice] When fair randomness is needed, output markers like {{DICE:1d20}} — the system rolls real dice.\n\n[Output]\n1. Write narrative in the configured language\n2. End with one \`\`\`json block\n3. If NPC relationships change, include profileUpdates\n${VSCODE_LM_JSON_SCHEMA}`,
};

function vscodeLmSystemPrompt(locale: string): string {
    return VSCODE_LM_SYSTEM_PROMPTS[locale] ?? VSCODE_LM_SYSTEM_PROMPTS['en'];
}

function vscodeLmNextTurnId(wsPath: string): string {
    const statePath = path.join(wsPath, 'game_state.json');
    if (!fs.existsSync(statePath)) { return 'turn-1'; }
    try {
        const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
        return nextVscodeLmTurnIdFromEntries(state.entries);
    } catch { /* ignore */ }
    return 'turn-1';
}

function vscodeLmLoadDiceLedger(wsPath: string): DiceLedgerEntry[] | undefined {
    const ledgerPath = path.join(wsPath, 'dice_ledger.json');
    if (!fs.existsSync(ledgerPath)) {
        return undefined;
    }
    try {
        const data = JSON.parse(fs.readFileSync(ledgerPath, 'utf-8'));
        return Array.isArray(data) ? data as DiceLedgerEntry[] : undefined;
    } catch {
        return undefined;
    }
}

/** Write turn_result.json for the extension pipeline (no direct game_state.json merge). */
function vscodeLmWriteTurnResult(
    wsPath: string,
    fullText: string,
    locale: string,
    playerAction: string,
    promptReceiptMeta?: TurnResultPromptReceiptMeta
): void {
    const statePath = path.join(wsPath, 'game_state.json');
    let prev: Record<string, unknown> = {};
    if (fs.existsSync(statePath)) {
        try { prev = JSON.parse(fs.readFileSync(statePath, 'utf-8')); } catch { /* ignore */ }
    }

    const diceSubstitution = substituteDiceMarkersWithLedger(fullText);
    const withDice = diceSubstitution.text;
    const llmJson = extractVscodeLmJsonBlock(withDice);
    const narrative = stripVscodeLmJsonBlock(withDice);
    const turnId = vscodeLmNextTurnId(wsPath);

    applyGmProfileUpdates(wsPath, turnId, llmJson?.profileUpdates);

    const hint = `${playerAction}\n${narrative}`;
    const triggeredLore = getTriggeredLoreLabels(hint);
    const playerDiceLedger = vscodeLmLoadDiceLedger(wsPath) ?? [];
    const diceLedger = [...playerDiceLedger, ...diceSubstitution.diceLedger];
    const turnResult = buildVscodeLmTurnResult({
        prev,
        llmJson,
        narrative,
        turnId,
        locale,
        playerAction,
        diceLedger: diceLedger.length > 0 ? diceLedger : undefined,
        triggeredLore,
        promptReceipt: promptReceiptMeta,
    });

    writeJsonAtomic(path.join(wsPath, 'turn_result.json'), turnResult);
}

export interface ParlorLmResult {
    ok: boolean;
    text: string;
    model?: string;
}

/** Parlor mode: plain-text vscode-lm reply — never writes turn_result.json. */
function endParlorLmSpinner(success: boolean): void {
    const { getPanel } = requireDeps();
    vscode.window.setStatusBarMessage('');
    notifyRemoteGmBusy(false);
    getPanel()?.webview.postMessage({ type: 'gmEnd', ...turnEnd(success) });
}

function buildParlorVscodeLmSelector(
    lmOptions?: VscodeLmProfileOptions
): vscode.LanguageModelChatSelector {
    const config = vscode.workspace.getConfiguration('textAdventure');
    const vendor = (lmOptions?.vendor?.trim() || config.get<string>('gmBridge.vscodeLm.vendor', '').trim()) || undefined;
    const family = (lmOptions?.family?.trim() || config.get<string>('gmBridge.vscodeLm.family', '').trim()) || undefined;
    const modelId = (lmOptions?.model?.trim() || config.get<string>('gmBridge.vscodeLm.model', '').trim()) || undefined;
    const selector: vscode.LanguageModelChatSelector = {};
    if (vendor) { selector.vendor = vendor; }
    if (family) { selector.family = family; }
    if (modelId) { selector.id = modelId; }
    return selector;
}

/** Count available vscode-lm models for Parlor preflight (no spinner, no request). */
export async function countParlorVscodeLmModels(
    lmOptions?: VscodeLmProfileOptions
): Promise<number> {
    try {
        const selector = buildParlorVscodeLmSelector(lmOptions);
        const models = await vscode.lm.selectChatModels(
            Object.keys(selector).length ? selector : {}
        );
        return Array.isArray(models) ? models.length : 0;
    } catch {
        return 0;
    }
}

export async function invokeParlorVscodeLm(
    userPrompt: string,
    lmOptions?: VscodeLmProfileOptions
): Promise<ParlorLmResult> {
    const { getPanel } = requireDeps();
    const wsPath = getWorkspacePath();
    getPanel()?.webview.postMessage({ type: 'gmStart' });
    notifyRemoteGmBusy(true);
    vscode.window.setStatusBarMessage(t('extension.status.gmProcessing'), 0);
    if (!wsPath) {
        tellGmFailure('folder', t('extension.error.workspaceRequired'));
        endParlorLmSpinner(false);
        return { ok: false, text: '' };
    }
    if (parlorLmBusy) {
        noteGmFailure('busy');
        endParlorLmSpinner(false);
        return { ok: false, text: '' };
    }

    const selector = buildParlorVscodeLmSelector(lmOptions);
    const models = await vscode.lm.selectChatModels(Object.keys(selector).length ? selector : {});
    if (consumeGmBridgeCancellationRequest()) {
        // Model discovery can yield before the request CTS exists. A cancel in
        // that window already sent the terminal webview message, so stop here
        // without starting a request or replacing it with a generic failure.
        vscode.window.setStatusBarMessage('');
        notifyRemoteGmBusy(false);
        return { ok: false, text: '' };
    }
    if (!models.length) {
        tellGmFailure('start', t('extension.error.noVscodeModel'));
        endParlorLmSpinner(false);
        return { ok: false, text: '' };
    }
    const model = models[0];

    const channel = getGmBridgeOutputChannel();
    channel.clear();
    channel.appendLine(`[parlor vscode-lm] model=${model.name} (${model.vendor}/${model.family})`);

    parlorLmBusy = true;
    const cts = createTrackedCancellationSource();
    let fullText = '';

    try {
        const response = await model.sendRequest(
            [vscode.LanguageModelChatMessage.User(userPrompt)],
            {},
            cts.token
        );
        for await (const chunk of response.stream) {
            if (chunk instanceof vscode.LanguageModelTextPart) {
                fullText += chunk.value;
                channel.append(chunk.value);
            }
        }
        channel.appendLine('\n[parlor vscode-lm: complete]');
        endParlorLmSpinner(true);
        return { ok: true, text: fullText, model: model.name };
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        channel.appendLine(`\n[parlor vscode-lm error: ${msg}]`);
        if (!gmCancellationRequested) {
            tellGmFailure('unknown', `vscode-lm error: ${msg}`);
            endParlorLmSpinner(false);
        }
        return { ok: false, text: '' };
    } finally {
        parlorLmBusy = false;
        disposeTrackedCancellationSource(cts);
        // Parlor does not return through invokeGmBridge/extension dispatch, so
        // it owns consumption of its cancellation state before the next turn.
        consumeGmBridgeCancellationRequest();
    }
}

async function invokeVscodeLmBridge(playerAction: string, isContinuation: boolean): Promise<boolean> {
    const { getPanel } = requireDeps();
    const wsPath = getWorkspacePath();
    if (!wsPath) {
        tellGmFailure('folder', t('extension.error.workspaceRequired'));
        return false;
    }

    const config = vscode.workspace.getConfiguration('textAdventure');
    const vendor = config.get<string>('gmBridge.vscodeLm.vendor', '').trim() || undefined;
    const family = config.get<string>('gmBridge.vscodeLm.family', '').trim() || undefined;
    const modelId = config.get<string>('gmBridge.vscodeLm.model', '').trim() || undefined;

    const selector: vscode.LanguageModelChatSelector = {};
    if (vendor) { selector.vendor = vendor; }
    if (family) { selector.family = family; }
    if (modelId) { selector.id = modelId; }

    const models = await vscode.lm.selectChatModels(Object.keys(selector).length ? selector : {});
    if (!models.length) {
        tellGmFailure('start', t('extension.error.noVscodeModel'));
        return false;
    }
    const model = models[0];

    const locale = getConfiguredLocale();
    const systemPrompt = vscodeLmSystemPrompt(locale);
    const promptAssembly = buildProductionPromptAssembly(playerAction, 'vscode-lm');
    const context = promptAssembly.promptText;
    const turnId = vscodeLmNextTurnId(wsPath);
    const contTailJa = '上記の行動に対して1ターン進め、JSONブロックを出力してください。';
    const startTailJa = 'テキストアドベンチャーを開始し、1ターン分のナラティブとJSONを出力してください。';
    const contTailEn = 'Advance one turn for the action above and output the JSON block.';
    const startTailEn = 'Start the text adventure — output one turn of narrative and JSON.';
    const tail = locale === 'ja' ? (isContinuation ? contTailJa : startTailJa) : (isContinuation ? contTailEn : startTailEn);

    const userPrompt = [
        systemPrompt,
        '',
        locale === 'ja' ? `【今ターンの entries[0].id】 ${turnId}` : `[Expected turn ID] ${turnId}`,
        locale === 'ja' ? `【プレイヤーの行動】\n${playerAction}` : `[Player Action]\n${playerAction}`,
        context,
        '',
        tail,
    ].join('\n');
    const receipt = withPromptReceiptDiagnostics(promptAssembly.receipt, {
        transportPayloadHash: hashPromptReceiptText(userPrompt),
    });

    const channel = getGmBridgeOutputChannel();
    channel.clear();
    channel.appendLine(`[vscode-lm] model=${model.name} (${model.vendor}/${model.family})`);
    channel.appendLine(`Player action: ${playerAction.slice(0, 80)}`);

    getPanel()?.webview.postMessage({ type: 'gmStart' });
    postPromptContextToWebview(playerAction);
    notifyRemoteGmBusy(true);
    vscode.window.setStatusBarMessage(t('extension.status.gmProcessing'), 0);

    const mediaTap = createGmStreamMediaTap();
    mediaTap.reset();
    const prevGmState = beginGmRun(createPromptAcceptedCallbackForTests(receipt, channel, () => {
        localGmSessionActive = true;
    }));
    const cts = createTrackedCancellationSource();
    let fullText = '';

    try {
        const response = await model.sendRequest(
            [vscode.LanguageModelChatMessage.User(userPrompt)],
            {},
            cts.token
        );
        for await (const chunk of response.stream) {
            if (chunk instanceof vscode.LanguageModelTextPart) {
                fullText += chunk.value;
                channel.append(chunk.value);
                mediaTap.append(chunk.value);
            }
        }
        channel.appendLine('\n[vscode-lm: complete]');

        const promptReceiptMeta = buildTurnResultPromptReceiptMeta(receipt);
        vscodeLmWriteTurnResult(wsPath, fullText, locale, playerAction, promptReceiptMeta);

        pendingDiceLedgerWritten = false;
        finishGmRun(prevGmState, playerAction, true);
        vscode.window.setStatusBarMessage('');
        notifyRemoteGmBusy(false);
        getPanel()?.webview.postMessage({ type: 'gmEnd', ...turnEnd(true) });
        vscode.window.showInformationMessage('GM (vscode-lm): Done');
        return true;

    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        channel.appendLine(`\n[Error: ${msg}]`);
        finishGmRun(prevGmState, playerAction, false);
        vscode.window.setStatusBarMessage('');
        notifyRemoteGmBusy(false);
        if (!gmCancellationRequested) {
            tellGmFailure('unknown', `vscode-lm error: ${msg}`);
            getPanel()?.webview.postMessage({ type: 'gmEnd', ...turnEnd(false) });
        }
        return false;
    } finally {
        disposeTrackedCancellationSource(cts);
    }
}

async function invokeConnectedGmBridge(playerAction: string, provider: ConnectedGmProvider): Promise<boolean> {
    const workspace = getWorkspacePath();
    if (!workspace) { return false; }
    const locale = getConfiguredLocale();
    const turnId = vscodeLmNextTurnId(workspace);
    const assembly = buildProductionPromptAssembly(playerAction, provider);
    const prompt = `${vscodeLmSystemPrompt(locale)}\n[Expected turn ID] ${turnId}\n${assembly.promptText}\n[Player action]\n${playerAction}`;
    const receipt = withPromptReceiptDiagnostics(assembly.receipt, { transportPayloadHash: hashPromptReceiptText(prompt) });
    const previous = JSON.parse(fs.readFileSync(path.join(workspace, 'game_state.json'), 'utf8'));
    let acceptedJson: VscodeLmGmJson | null = null;
    const channel = getGmBridgeOutputChannel();
    const cts = createTrackedCancellationSource();
    const before = beginGmRun(createPromptAcceptedCallbackForTests(receipt, channel, () => { localGmSessionActive = true; }));
    requireDeps().getPanel()?.webview.postMessage({ type: 'gmStart' });
    notifyRemoteGmBusy(true);
    try {
        const accepted = await runConnectedGmCandidate(prompt, text => {
            const substitution = substituteDiceMarkersWithLedger(text);
            const json = extractVscodeLmJsonBlock(substitution.text);
            if (!json) { throw new Error('GM response has no valid JSON candidate'); }
            acceptedJson = json;
            return buildVscodeLmTurnResult({ prev: previous, llmJson: json,
                narrative: stripVscodeLmJsonBlock(substitution.text), turnId, locale, playerAction,
                diceLedger: [...(vscodeLmLoadDiceLedger(workspace) ?? []), ...substitution.diceLedger],
                triggeredLore: getTriggeredLoreLabels(playerAction + '\n' + text),
                promptReceipt: buildTurnResultPromptReceiptMeta(receipt),
            });
        }, () => { vscode.window.setStatusBarMessage('GM: 応答中（未確定）'); },
        () => { applyGmProfileUpdates(workspace, turnId, (acceptedJson as VscodeLmGmJson | null)?.profileUpdates); }, provider);
        pendingDiceLedgerWritten = false;
        // A canceled turn has told its end already.
        if (accepted || !gmCancellationRequested) { requireDeps().getPanel()?.webview.postMessage({ type: 'gmEnd', ...turnEnd(accepted) }); }
        return accepted;
    } catch (error) {
        finishGmRun(before, playerAction, false);
        // Preserve evidence when the canonical commit may already have completed.
        if (!gmCancellationRequested) {
            // The story says why and what to do next; the longer advice goes to the log.
            noteGmFailure(gmFailureKind(error));
            channel.appendLine(`\n[GM: ${formatGmConnectionError(error, t)}]`);
            requireDeps().getPanel()?.webview.postMessage({ type: 'gmEnd', ...turnEnd(false) });
        }
        return false;
    } finally {
        disposeTrackedCancellationSource(cts);
        vscode.window.setStatusBarMessage('');
        notifyRemoteGmBusy(false);
    }
}

export async function invokeGmBridge(playerAction: string, diceLedger?: DiceLedgerEntry[]): Promise<boolean> {
    if (isGmBridgeBusy()) {
        vscode.window.showWarningMessage(t('extension.error.gmBusy'));
        noteGmFailure('busy');
        return false;
    }
    const provider = getGmProvider();
    clearGmFailure();
    const ended = turnsEnded();
    const ok = await runGmBridge(playerAction, diceLedger);
    if (!ok && gmCancellationRequested) { return false; }
    // Stopped before the request went out: the page is still waiting and has to hear why.
    if (!ok && provider !== 'clipboard' && turnsEnded() === ended) { requireDeps().getPanel()?.webview.postMessage({ type: 'gmEnd', ...turnEnd(false) }); }
    recordGmTurn(provider, ok);
    return ok;
}

async function runGmBridge(playerAction: string, diceLedger?: DiceLedgerEntry[]): Promise<boolean> {
    // A cancel can arrive after the webview starts loading but before a
    // provider process/token is registered. Preserve that pre-dispatch latch.
    if (gmCancellationRequested) {
        return false;
    }
    const workspacePath = getWorkspacePath();
    if (!workspacePath) {
        tellGmFailure('folder', t('extension.error.workspaceRequired'));
        return false;
    }
    forgetPrompt(workspacePath);
    const restoreLatch = getAcceptedTurnRestoreRepairLatchOutcome(workspacePath);
    if (restoreLatch) {
        tellGmFailure('blocked', `LoreRelay: ${restoreLatch.reason ?? 'Timeline restore requires repair.'}`);
        return false;
    }
    const leaseConflict = ensureAcceptedTurnWriterLease(workspacePath, 'provider-dispatch');
    if (leaseConflict) {
        tellGmFailure('blocked', `LoreRelay: ${leaseConflict.reason ?? 'Another writer is active.'}`);
        return false;
    }
    try {
        ensureAcceptedTurnScope(workspacePath);
    } catch (e) {
        tellGmFailure('blocked', `LoreRelay: Failed to initialize replay scope. ${String(e)}`);
        return false;
    }

    const provider = getGmProvider();

    pendingDiceLedgerWritten = false;
    if (diceLedger && diceLedger.length > 0) {
        writeJsonAtomic(path.join(workspacePath, 'dice_ledger.json'), diceLedger);
        pendingDiceLedgerWritten = true;
    }

    if (provider !== 'clipboard') {
        if (!vscode.workspace.isTrusted) {
            tellGmFailure('blocked', t('extension.error.untrustedWorkspace'));
            return false;
        }
    }

    const state = getCachedGameState();
    if (isVlmEnabled() && state && state.latestImage && !state.latestImageDescription) {
        // Enqueue VLM analysis — cache hit is sync (fast path), miss is async (non-blocking).
        enqueueVlmAnalysis(
            state.latestImage as string,
            buildVlmMetaFromGameState()
        ).catch((e) => console.error('Soulgaze VLM enqueue failed', e));
    }

    if (provider === 'codex-app-server' || provider === 'claude-code-subscription' || provider === 'antigravity-cli' || provider === 'grok-acp' || provider === 'deepseek-api') { return invokeConnectedGmBridge(playerAction, provider); }
    const { maybeInvokeAgenticBridge } = await import('./agenticGmRunner');
    const agentic = await maybeInvokeAgenticBridge(
        playerAction,
        diceLedger,
        requireDeps().getPanel,
        requireDeps().getOpenRouterApiKey
    );
    if (gmCancellationRequested) {
        handleGmBridgeFailure();
        return false;
    }
    if (agentic.handled) {
        if (agentic.success) {
            pendingDiceLedgerWritten = false;
            return true;
        }
        if (!agentic.fallbackToSingleStage) {
            handleGmBridgeFailure();
            return false;
        }
    }

    switch (provider) {
        case 'clipboard':
            return false;
        case 'command':
            return invokeCustomGmBridge(playerAction);
        case 'ollama':
            return invokeLocalLlmBridge('ollama', playerAction);
        case 'koboldcpp':
            return invokeLocalLlmBridge('koboldcpp', playerAction);
        case 'openrouter':
            return invokeLocalLlmBridge('openrouter', playerAction);
        case 'vscode-lm':
            return invokeVscodeLmBridge(playerAction, localGmSessionActive || grokSessionActive);
        case 'grok':
        default:
            return invokeGrokBridge(playerAction);
    }
}

export async function fallbackToClipboard(text: string, provider = getGmProvider()): Promise<void> {
    // V2 failures remain on the selected connection, even if settings changed while awaiting it.
    if (provider === 'codex-app-server' || provider === 'claude-code-subscription' || provider === 'antigravity-cli' || provider === 'grok-acp' || provider === 'deepseek-api') {
        return;
    }
    const config = vscode.workspace.getConfiguration('textAdventure');
    if (!config.get<boolean>('grokBridge.fallbackToClipboard', true)) {
        return;
    }
    await vscode.env.clipboard.writeText(text);
    const ws = getWorkspacePath();
    // Only a chat that starts anew reads the story as it is now.
    const newChat = ws ? notePrompt(ws) : false;
    vscode.window.showInformationMessage(t(newChat ? 'extension.info.clipboardNewChat' : 'extension.info.clipboard', { text }));
}

/** Parlor clipboard: plain-text contract + PARLOR_SKILL pointer (no secrets/paths dump). */
export async function fallbackToClipboardParlor(prompt: string): Promise<void> {
    const config = vscode.workspace.getConfiguration('textAdventure');
    if (!config.get<boolean>('grokBridge.fallbackToClipboard', true)) {
        return;
    }
    const wrapped = [
        '[LoreRelay Parlor Mode]',
        'Reply in plain text only. Do not write turn_result.json or game_state.json.',
        'If you are the GM agent, read TextAdventureGMSkill/PARLOR_SKILL.md in this workspace first.',
        '---',
        prompt,
    ].join('\n');
    await vscode.env.clipboard.writeText(wrapped);
    vscode.window.showInformationMessage(t('extension.info.parlorClipboard'));
}
