import * as vscode from 'vscode';
import { isFightScene, narrativeEntries, reconcileNarrativeMemory } from './narrativeMemoryCore';
import { reconcileNarrativeKnowledge } from './narrativeKnowledgeCore';
import { reconcileNarrativeInitiative } from './narrativeInitiativeCore';
import { reconcileNarrativeWorld } from './narrativeWorldCore';
import { reconcileNarrativeKeepsakes } from './narrativeKeepsakesCore';
import { reconcileNarrativeTies } from './narrativeTiesCore';
import { reconcileNarrativeTechniques } from './techniquesCore';
import { reconcileNarrativeFight, rewindFight } from './talkFightCore';
import { archivedEntryTest } from './memoryBank';
import { forgetArchivedProfileMemos, rollbackProfileMemos } from './profileMemoJournal';
import { gmActionFromUtterance, resendUtterance, type UtteranceEnvelope } from './utteranceScopeCore';
import * as fs from 'fs';
import * as path from 'path';
import type { GameEntry } from './types/GameState';
import {
    buildStateFromGmEntry,
    toStateEntry,
    deleteCheckpointFile,
    entriesBeforeHistory,
    findLastGmEntry,
    listCheckpointMetas,
    listRewindTargets,
    loadCheckpointFile,
    saveCheckpointFile,
    type CheckpointMeta,
    truncateHistoryOneTurn,
    truncateHistoryToGmEntry
} from './checkpoint';
import { attachCombatBattleHistoryToSnapshot } from './checkpointCombatCore';
import type { CombatBattleHistoryEntry } from './campaignCombatApplyCore';
import { t } from './i18n';
import { getArchiveRemindStep, getArchiveThreshold } from './archivePrompt';
import { isValidEntryId } from './entryId';
import { getWorkspacePath, getGameStatePath, getGmProvider, writeJsonAtomic } from './workspacePaths';
import { storyLeft } from './worldLineStoreCore';
import { migrateGameState } from './migrateGameState';
import { sanitizeGameStateForPersist } from './gameStateSanitize';
import {
    clearTurnResultRawHashAuthorityForEpochChange,
    getGameEntryHistory,
    replaceHistoryFromDisk,
    saveHistoryToDisk,
    sendCurrentState,
    setGameEntryHistoryWithSeenIds
} from './gameStateSync';
import { invokeGmBridge, fallbackToClipboard, resetGmBridgeSessions } from './gmBridgeRunner';
import { runSkillScript } from './skillScriptRunner';
import { computeAndSetArchiveMilestone } from './gmPromptBuilder';
import { commitGameState } from './stateManager';
import { recoverWaterNavigation } from './waterNavigationStore';
import {
    runAcceptedTurnTimelineRestoreTransaction,
} from './acceptedTurnReplayGuard';
import { assessModCheckpointRestore } from './mods/modActivationGateCore';
import {
    acquireModCanonicalAuthorization,
    getModActivationGateResult,
    isModCanonicalAuthorizationCurrent,
    type ModCanonicalAuthorization,
} from './mods/modActivationGateHost';
import type { ModOpenDecision } from './mods/modSafeModeCore';
import { CHECKPOINT_MUTABLE_LEDGER_FILES, restoreCheckpointStateSnapshot } from './checkpointSnapshot';
import type { DeterministicWorkspaceMutationGate } from './deterministicWorkspaceMutationGate';

const UNMODDED_OPEN_DECISION: ModOpenDecision = {
    mode: 'unmodded',
    contributionsActive: false,
    canonicalWritesAllowed: true,
    providerRequestsAllowed: true,
    blockers: [],
    warnings: [],
};

export interface CheckpointHandlerDeps {
    getPanel: () => vscode.WebviewPanel | undefined;
    isGameOverActive: () => boolean;
    mutationGate?: DeterministicWorkspaceMutationGate;
}

let deps: CheckpointHandlerDeps | undefined;

export function initCheckpointHandlers(handlerDeps: CheckpointHandlerDeps): void {
    deps = handlerDeps;
}

function requireDeps(): CheckpointHandlerDeps {
    if (!deps) {
        throw new Error('initCheckpointHandlers must be called before using checkpoint handlers');
    }
    return deps;
}

function readGameStateFromDisk(statePath: string): Record<string, unknown> | null {
    try {
        const raw = JSON.parse(fs.readFileSync(statePath, 'utf-8')) as unknown;
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
            return null;
        }
        const { state } = migrateGameState(raw);
        return state as Record<string, unknown>;
    } catch {
        return null;
    }
}

function writeGameStateToDisk(
    statePath: string,
    state: Record<string, unknown>,
    clearRuntimeWitness = false
): boolean {
    return commitGameState(state, {
        mergeProfile: 'replace',
        ...(clearRuntimeWitness ? { runtimeAcceptedTurnWitnessMode: 'clear' as const, navigationPublication: 'timeline-restore' as const } : {}),
    }).ok;
}

async function runTimelineRestore(
    ws: string,
    reason: string,
    restoreMutation: () => Promise<boolean | 'notes-restored'> | boolean,
    existingAuthorization?: ModCanonicalAuthorization,
): Promise<boolean> {
    const authorization = existingAuthorization ?? await acquireModCanonicalAuthorization(ws);
    if (!authorization || !isModCanonicalAuthorizationCurrent(authorization)) {
        vscode.window.showErrorMessage('LoreRelay: Safe Mode blocks timeline mutation until the MOD lock is repaired.');
        return false;
    }
    const executeRestore = () => {
        recoverWaterNavigation(ws);
        return runAcceptedTurnTimelineRestoreTransaction(ws, reason, async () => {
            clearTurnResultRawHashAuthorityForEpochChange();
            if (!isModCanonicalAuthorizationCurrent(authorization)) {
                throw new Error('MOD activation authorization changed before timeline restore');
            }
            const before = [...getGameEntryHistory()];
            const ok = await restoreMutation();
            if (!ok) {
                throw new Error('restore mutation did not complete');
            }
            try {
                // A checkpoint that holds the notes has already put them back exactly.
                if (ok !== 'notes-restored') rollbackProfileMemos(ws, before, getGameEntryHistory());
            } catch (error) {
                // The timeline itself is already restored. Say so instead of failing it halfway.
                console.error('Character notes were not rolled back:', error);
                vscode.window.showWarningMessage(t('extension.warning.profileMemoRollbackFailed'));
            }
            // Asking the same chat for another reply is fine.
            if (reason !== 'regenerate-last-turn') storyLeft(ws);
            return true;
        });
    };
    const mutationGate = requireDeps().mutationGate;
    const guarded = mutationGate
        ? await mutationGate.run(
            ws,
            { actionKind: 'timeline_restore', requestId: `${reason}-${Date.now()}` },
            executeRestore,
        )
        : { status: 'completed' as const, value: await executeRestore() };
    if (guarded.status === 'busy') {
        vscode.window.showErrorMessage('LoreRelay: another canonical world mutation is in progress. Retry the timeline operation after it completes.');
        return false;
    }
    if (guarded.status === 'failed') {
        vscode.window.showErrorMessage(`LoreRelay: timeline restore failed: ${guarded.error instanceof Error ? guarded.error.message : String(guarded.error)}`);
        return false;
    }
    const result = guarded.value;
    if ('kind' in result) {
        vscode.window.showErrorMessage(`LoreRelay: ${result.reason ?? 'Replay timeline restore preparation failed.'}`);
        return false;
    }
    return true;
}

export async function handleEditEntry(id: string, content: string): Promise<void> {
    const panel = requireDeps().getPanel();
    const safeCon = content.trim().slice(0, 20000);
    if (!safeCon) { return; }
    const statePath = getGameStatePath();
    if (!statePath || !fs.existsSync(statePath)) { return; }
    const editedAt = new Date().toISOString();
    try {
        const state = readGameStateFromDisk(statePath);
        if (!state) { return; }
        let changed = false;
        // A whisper, thought, covert act or direction keeps its words on the envelope. content stays the public label.
        const applyEdit = (target: GameEntry) => {
            const utterance = target.utterance;
            if (utterance && utterance.scope !== 'public') utterance.text = safeCon;
            else {
                target.content = safeCon;
                if (utterance) utterance.text = safeCon;
            }
        };
        const entry = (state.entries as GameEntry[] | undefined)?.find((e) => e.id === id);
        if (entry) {
            applyEdit(entry);
            (entry as GameEntry & { editedAt?: string }).editedAt = editedAt;
            writeGameStateToDisk(statePath, state);
            changed = true;
        }
        const hist = getGameEntryHistory().find((e) => e.id === id);
        if (hist) {
            applyEdit(hist);
            (hist as GameEntry & { editedAt?: string }).editedAt = editedAt;
            saveHistoryToDisk();
            changed = true;
        }
        if (!changed) {
            sendCurrentState(0, true);
            return;
        }
        panel?.webview.postMessage({ type: 'entryEdited', id, content: safeCon });
    } catch (e) {
        console.error('Error editing entry:', e);
    }
}

export async function handleToggleExcludeEntry(id: string): Promise<void> {
    const panel = requireDeps().getPanel();
    const statePath = getGameStatePath();
    if (!statePath || !fs.existsSync(statePath)) { return; }
    try {
        const state = readGameStateFromDisk(statePath);
        const entry = state ? (state.entries as GameEntry[] | undefined)?.find((e) => e.id === id) : undefined;
        const hist = getGameEntryHistory().find((e) => e.id === id);
        if (!entry && !hist) {
            sendCurrentState(0, true);
            return;
        }
        const excluded = !Boolean(entry?.excludedFromPrompt ?? hist?.excludedFromPrompt);
        if (entry && state) {
            entry.excludedFromPrompt = excluded;
            writeGameStateToDisk(statePath, state);
        }
        if (hist) {
            (hist as GameEntry & { excludedFromPrompt?: boolean }).excludedFromPrompt = excluded;
            saveHistoryToDisk();
        }
        panel?.webview.postMessage({ type: 'entryExcludeToggled', id, excluded });
    } catch (e) {
        console.error('Error toggling exclude:', e);
    }
}

export function updateSummary(summary: unknown): void {
    if (typeof summary !== 'string') {
        return;
    }
    const safeSummary = summary.trim().slice(0, 20000);
    const statePath = getGameStatePath();
    if (statePath && fs.existsSync(statePath)) {
        try {
            const state = readGameStateFromDisk(statePath);
            if (!state) { return; }
            state.summary = safeSummary;
            writeGameStateToDisk(statePath, state);
        } catch (e) {
            console.error('Error updating summary:', e);
        }
    }
}

export async function archiveSaga(): Promise<void> {
    const panel = requireDeps().getPanel();
    const provider = getGmProvider();
    if (provider === 'clipboard' || provider === 'command') {
        vscode.window.showWarningMessage(t('extension.error.archiveUnavailable'));
        panel?.webview.postMessage({ type: 'sagaArchived' });
        return;
    }

    const code = await runSkillScript('archive_saga.py', ['--provider', provider]);
    if (code === 0) {
        replaceHistoryFromDisk();
        const ws = getWorkspacePath();
        try {
            if (ws) forgetArchivedProfileMemos(ws, getGameEntryHistory());
        } catch (error) {
            console.error('Archived character note history was not trimmed:', error);
        }
        const config = vscode.workspace.getConfiguration('textAdventure');
        const orModel = config.get<string>('gmBridge.openRouter.model', '');
        const threshold = getArchiveThreshold(provider, orModel);
        const remindStep = getArchiveRemindStep();
        computeAndSetArchiveMilestone(getGameEntryHistory().length, threshold, remindStep);
        vscode.window.showInformationMessage(t('extension.info.sagaDone'));
        panel?.webview.postMessage({ type: 'sagaArchived' });
    } else {
        vscode.window.showErrorMessage(t('extension.error.sagaFailed'));
        panel?.webview.postMessage({ type: 'sagaArchived' });
    }
}

export async function summarizeHistory(): Promise<void> {
    const panel = requireDeps().getPanel();
    const provider = getGmProvider();
    if (provider === 'clipboard' || provider === 'command') {
        vscode.window.showWarningMessage(t('extension.error.summarizeUnavailable'));
        panel?.webview.postMessage({ type: 'summaryUpdated' });
        return;
    }

    const code = await runSkillScript('summarize_gm.py', ['--provider', provider]);

    if (code === 0) {
        vscode.window.showInformationMessage(t('extension.info.summaryDone'));
        panel?.webview.postMessage({ type: 'summaryUpdated' });
    } else {
        vscode.window.showErrorMessage(t('extension.error.summaryFailed'));
        panel?.webview.postMessage({ type: 'summaryUpdated' });
    }
}

async function writeRestoredGameState(
    prevGmEntry: (GameEntry & Record<string, unknown>) | undefined,
    successMessage: string,
    options?: {
        combatBattleHistory?: CombatBattleHistoryEntry[];
        /** Back to a message, not only one message back. */
        rewind?: boolean;
    },
): Promise<boolean> {
    const statePath = getGameStatePath();
    if (!statePath) {
        return false;
    }
    const base = prevGmEntry ? buildStateFromGmEntry(prevGmEntry) : {
        entries: [],
        status: {},
        options: [],
        theme: 'fantasy'
    };
    // A history entry is a narrative snapshot, not a complete simulation save.
    // Keep current canonical roots rather than deleting commerce/world/director
    // (or inventing their past values from narration). Complete rollback uses a
    // 1.3 checkpoint's enumerated stateSnapshot in handleRestoreCheckpoint.
    const current = readGameStateFromDisk(statePath);
    if (!current) return false;
    const newState: Record<string, unknown> = { ...current };
    // Clear absent narrative fields too: a removed turn's summary/image must not
    // survive merely because the target entry predates that field.
    for (const key of ['entries', 'status', 'options', 'theme', 'bgm', 'mood', 'sfx',
        'latestImage', 'latestImageDescription', 'background', 'sprite', 'summary', 'gameOver']) {
        delete newState[key];
    }
    Object.assign(newState, attachCombatBattleHistoryToSnapshot(base, options?.combatBattleHistory));
    // Memories, promises and knowledge point at their source messages. Keep every surviving message, not only the last reply.
    const older = entriesBeforeHistory((Array.isArray(current.entries) ? current.entries : []) as GameEntry[], getGameEntryHistory(),
        () => archivedEntryTest(path.dirname(statePath)));
    const surviving = [...older, ...getGameEntryHistory()];
    if (surviving.length > 0) {
        newState.entries = surviving.filter(e => e.role === 'gm' || e.role === 'user').map(toStateEntry);
    }
    if (current.narrativeMemory) newState.narrativeMemory = reconcileNarrativeMemory(current.narrativeMemory, surviving);
    if (current.narrativeKnowledge) newState.narrativeKnowledge = reconcileNarrativeKnowledge(current.narrativeKnowledge, surviving);
    if (current.narrativeInitiative) newState.narrativeInitiative = reconcileNarrativeInitiative(current.narrativeInitiative, surviving);
    if (current.narrativeWorld) newState.narrativeWorld = reconcileNarrativeWorld(current.narrativeWorld, surviving);
    if (current.narrativeKeepsakes) newState.narrativeKeepsakes = reconcileNarrativeKeepsakes(current.narrativeKeepsakes, surviving);
    if (current.narrativeTies) newState.narrativeTies = reconcileNarrativeTies(current.narrativeTies, surviving);
    if (current.narrativeTechniques) newState.narrativeTechniques = reconcileNarrativeTechniques(current.narrativeTechniques, surviving);
    if (current.narrativeFight) newState.narrativeFight = options?.rewind ? rewindFight(current.narrativeFight, narrativeEntries({ entries: surviving })) : reconcileNarrativeFight(current.narrativeFight, surviving);
    if (Array.isArray(options?.combatBattleHistory) && options.combatBattleHistory.length === 0) {
        delete newState.combatBattleHistory;
    }
    try {
        if (!writeGameStateToDisk(statePath, newState as unknown as Record<string, unknown>, true)) return false;
        replaceHistoryFromDisk();
        sendCurrentState(0, true);
        sendCheckpointList();
        vscode.window.showInformationMessage(`${successMessage} ${t('extension.info.narrativeRestoreScope')}`);
        return true;
    } catch (e) {
        vscode.window.showErrorMessage(t('extension.error.undoFailed', { error: String(e) }));
        return false;
    }
}

export function sendCheckpointList(): void {
    const panel = requireDeps().getPanel();
    const ws = getWorkspacePath();
    if (!panel || !ws) {
        return;
    }
    panel.webview.postMessage({
        type: 'checkpointList',
        checkpoints: listCheckpointMetas(ws),
        rewindTargets: listRewindTargets(getGameEntryHistory())
    });
}

export async function handleUndoLastTurn(): Promise<void> {
    const ws = getWorkspacePath();
    if (!ws) {
        vscode.window.showWarningMessage(t('extension.error.workspaceRequired'));
        return;
    }
    const history = getGameEntryHistory();
    if (history.length === 0) {
        vscode.window.showWarningMessage(t('extension.warning.noHistoryToUndo'));
        return;
    }
    await runTimelineRestore(ws, 'undo-last-turn', async () => {
        // An unanswered line is undone by itself. An answered turn includes the player's lines, or a cancelled whisper would stay.
        const kept = [...history];
        // Nobody spoke to get a scene of a fight, so it goes alone.
        const last = kept[kept.length - 1], scene = last?.role === 'gm' && isFightScene(last.id);
        if (last?.role === 'gm') kept.pop();
        while (!scene && kept[kept.length - 1]?.role === 'user') kept.pop();
        setGameEntryHistoryWithSeenIds(kept);
        if (!saveHistoryToDisk()) return false;
        resetGmBridgeSessions();
        return writeRestoredGameState(findLastGmEntry(getGameEntryHistory()), t('extension.info.undoSuccess'));
    });
}

/** False when the story was not taken back, or only in part. */
export async function handleRestoreToTurn(entryId: string): Promise<boolean> {
    const ws = getWorkspacePath();
    if (!ws) {
        vscode.window.showWarningMessage(t('extension.error.workspaceRequired'));
        return false;
    }
    if (!isValidEntryId(entryId)) {
        vscode.window.showWarningMessage(t('extension.warning.rewindNotFound'));
        return false;
    }
    const result = truncateHistoryToGmEntry(getGameEntryHistory(), entryId);
    if (!result) {
        vscode.window.showWarningMessage(t('extension.warning.rewindNotFound'));
        return false;
    }
    return runTimelineRestore(ws, 'restore-to-turn', async () => {
        setGameEntryHistoryWithSeenIds(result.history, result.seenIds);
        if (!saveHistoryToDisk()) return false;
        resetGmBridgeSessions();
        const gm = findLastGmEntry(getGameEntryHistory());
        return writeRestoredGameState(gm, t('extension.info.rewindSuccess'), { rewind: true });
    });
}

export async function handleSaveCheckpoint(label?: string): Promise<CheckpointMeta | undefined> {
    const ws = getWorkspacePath();
    if (!ws) {
        vscode.window.showWarningMessage(t('extension.error.workspaceRequired'));
        return;
    }
    const authorization = await acquireModCanonicalAuthorization(ws);
    if (!authorization || !isModCanonicalAuthorizationCurrent(authorization)) {
        vscode.window.showErrorMessage('LoreRelay: Safe Mode blocks checkpoint writes until the MOD lock is repaired.');
        return;
    }
    const history = getGameEntryHistory();
    if (history.length === 0) {
        vscode.window.showWarningMessage(t('extension.warning.noHistoryToCheckpoint'));
        return;
    }
    const save = () => saveCheckpointFile(ws, history, label, {
        ...(authorization.mode === 'modded' ? { modLockSnapshot: authorization.lock } : {}),
        modAuthorization: authorization,
    });
    const gate = requireDeps().mutationGate;
    const guarded = gate ? await gate.run(ws, { actionKind: 'checkpoint_save', requestId: `checkpoint-${Date.now()}` }, save)
        : { status: 'completed' as const, value: save() };
    const meta = guarded.status === 'completed' ? guarded.value : undefined;
    if (!meta) {
        vscode.window.showWarningMessage(t('extension.warning.noHistoryToCheckpoint'));
        return;
    }
    sendCheckpointList();
    vscode.window.showInformationMessage(t('extension.info.checkpointSaved', { label: meta.label }));
    return meta;
}

export async function handleRestoreCheckpoint(checkpointId: string): Promise<boolean | undefined> {
    const ws = getWorkspacePath();
    if (!ws) {
        vscode.window.showWarningMessage(t('extension.error.workspaceRequired'));
        return;
    }
    const authorization = await acquireModCanonicalAuthorization(ws);
    if (!authorization || !isModCanonicalAuthorizationCurrent(authorization)) {
        vscode.window.showErrorMessage('LoreRelay: Safe Mode blocks checkpoint restore until the MOD lock is repaired.');
        return;
    }
    const cp = loadCheckpointFile(ws, checkpointId);
    if (!cp?.history?.length) {
        vscode.window.showWarningMessage(t('extension.warning.checkpointNotFound'));
        return;
    }
    const runtime = getModActivationGateResult(ws);
    const restoreDecision = assessModCheckpointRestore({
        activeDecision: runtime?.decision ?? UNMODDED_OPEN_DECISION,
        activeLock: authorization.mode === 'modded' ? authorization.lock : undefined,
        checkpoint: cp,
    });
    if (!restoreDecision.allowed) {
        vscode.window.showErrorMessage(`LoreRelay: checkpoint restore blocked by MOD activation gate (${restoreDecision.code}).`);
        return;
    }
    return runTimelineRestore(ws, 'restore-checkpoint', async () => {
        const previousHistory = JSON.parse(JSON.stringify(getGameEntryHistory())) as GameEntry[];
        setGameEntryHistoryWithSeenIds(cp.history);
        if (cp.format === 'text-adventure-checkpoint/1.3' && cp.stateSnapshot) {
            resetGmBridgeSessions();
            const restored = restoreCheckpointStateSnapshot(ws, cp.stateSnapshot, cp.history, {
                authorizationCurrent: () => isModCanonicalAuthorizationCurrent(authorization),
                writeGameState: state => writeGameStateToDisk(getGameStatePath() ?? '', state, true),
            });
            if (!restored) {
                setGameEntryHistoryWithSeenIds(previousHistory);
                return false;
            }
            replaceHistoryFromDisk();
            sendCurrentState(0, true);
            sendCheckpointList();
            vscode.window.showInformationMessage(t('extension.info.checkpointRestored', { label: cp.meta.label }));
            return cp.stateSnapshot.characterNotes ? 'notes-restored' : true;
        }
        if (!saveHistoryToDisk()) return false;
        resetGmBridgeSessions();
        const gm = findLastGmEntry(getGameEntryHistory());
        return writeRestoredGameState(
            gm,
            t('extension.info.checkpointRestored', { label: cp.meta.label }),
            { combatBattleHistory: cp.combatBattleHistory },
        );
    }, authorization);
}

export async function handleDeleteCheckpoint(checkpointId: string): Promise<void> {
    const ws = getWorkspacePath();
    if (!ws) {
        return;
    }
    if (deleteCheckpointFile(ws, checkpointId)) {
        sendCheckpointList();
        vscode.window.showInformationMessage(t('extension.info.checkpointDeleted'));
    }
}

/** Opening a game creates the characters folder, so an empty one says nothing. One that cannot be read counts as in use. */
function holdsFiles(dir: string): boolean {
    try { return fs.readdirSync(dir).length > 0; }
    catch (e) { return (e as NodeJS.ErrnoException).code !== 'ENOENT'; }
}

/** The save holds the story alone, no simulation whose past nobody wrote down. */
export function isNarrativeOnly(ws: string): boolean {
    const statePath = getGameStatePath();
    const current = statePath ? readGameStateFromDisk(statePath) : null;
    const narrativeKeys = new Set(['entries', 'status', 'options', 'theme', 'bgm', 'mood', 'sfx',
        'latestImage', 'latestImageDescription', 'background', 'sprite', 'summary', 'gameOver',
        'schemaVersion', 'stateRevision', 'runtimeAcceptedTurn', 'narrativeMemory', 'narrativeKnowledge', 'narrativeInitiative', 'narrativeWorld', 'narrativeKeepsakes', 'narrativeTies', 'narrativeTechniques', 'narrativeFight']);
    return current !== null && !Object.keys(current).some(key => !narrativeKeys.has(key))
        && !CHECKPOINT_MUTABLE_LEDGER_FILES.some(file => fs.existsSync(path.join(ws, file)))
        && !['characters', 'settlements'].some(dir => holdsFiles(path.join(ws, dir)));
}

export async function handleRegenerateLastTurn(): Promise<void> {
    const { isGameOverActive } = requireDeps();
    const ws = getWorkspacePath();
    if (!ws) {
        vscode.window.showWarningMessage(t('extension.error.workspaceRequired'));
        return;
    }
    if (isGameOverActive()) {
        vscode.window.showWarningMessage(t('extension.warning.gameOverLocked'));
        return;
    }
    // History cannot roll simulation back. Replaying the old player action on
    // current assets could buy/pay/complete twice under a new acceptance epoch.
    // Until regeneration has a host-enforced narrative-only candidate contract,
    // keep it available only for saves that contain narrative state alone.
    if (!isNarrativeOnly(ws)) {
        vscode.window.showWarningMessage(t('extension.warning.regenerateRequiresCheckpoint'));
        return;
    }
    let lastUserAction: string | undefined;
    let lastUtterance: UtteranceEnvelope | undefined;
    const trimmed = truncateHistoryOneTurn([...getGameEntryHistory()]);
    for (let i = trimmed.length - 1; i >= 0; i--) {
        if (trimmed[i].role === 'user') {
            const utterance = trimmed[i].utterance;
            if (utterance?.text && utterance.scope) {
                lastUtterance = utterance;
                lastUserAction = utterance.text;
            } else {
                lastUserAction = trimmed[i].content;
            }
            break;
        }
    }
    if (!lastUserAction) {
        vscode.window.showWarningMessage(t('extension.warning.noTurnToRegenerate'));
        return;
    }
    const restored = await runTimelineRestore(ws, 'regenerate-last-turn', async () => {
        setGameEntryHistoryWithSeenIds(trimmed);
        if (!saveHistoryToDisk()) return false;
        resetGmBridgeSessions();
        const gm = findLastGmEntry(getGameEntryHistory());
        return writeRestoredGameState(gm, t('extension.info.regenerateStarted'));
    });
    if (!restored) {
        return;
    }
    const regenAction = lastUtterance
        ? gmActionFromUtterance({
            playerAction: lastUtterance.text,
            envelope: resendUtterance(lastUtterance, { scope: 'public' }),
        })
        : lastUserAction;
    // A private tag is only read at the start of a line.
    const regenPrompt = t('gm.prompt.regenerate', { action: lastUtterance ? '\n' + regenAction : regenAction });
    const provider = getGmProvider();
    if (provider === 'clipboard') {
        await fallbackToClipboard(regenPrompt, provider);
        return;
    }
    const ok = await invokeGmBridge(regenPrompt);
    if (!ok) {
        await fallbackToClipboard(regenPrompt, provider);
    }
}
