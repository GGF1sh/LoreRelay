import { handleWaterNavigation } from './waterNavigationHost';
import { asChosenPlayStyle, newAdventureRules, shownPlayStyle } from './gameRulesCore';
import { statsInPlay } from './heroStatsCore';
import { beginWithPlayStyle, heroStatsHeld, heroStatsToSave, playStyleHeld, type PlayStyleChoice } from './playStyleHost';
import { losesTheReply, onReplyWait, replyWaiting, whenReplyIsIn } from './replyWait';
import { clearVehicleStateCache } from './vehicleState';
import * as vscode from 'vscode';
import { handleKeepsakes } from './narrativeKeepsakesHost';
import { handleTechniques, rewriteLastScene, sceneRunning, stopScene } from './techniquesHost';
import { noteFightAsked } from './talkFightHost';
import { handleChart } from './narrativeChartHost';
import { handleNarrativeMemory } from './narrativeMemoryHost';
import { handleWorldMapAsset } from './cartographyAssetHost';
import { handleWorldMapModels } from './imageGenRunner';
import { loadImageGenConfig } from './imageGenConfig';
import { WORLD_GENESIS_FEATURES, worldGenesisRules } from './worldGenesisExperienceCore';
import { worldGenesisOverview } from './worldGenesisSetupCore';
import * as fs from 'fs';
import * as path from 'path';
import { renderWebviewHtml } from './webviewHtmlCore';

import { randomBytes } from 'crypto';
import { processDiceMacros } from './diceRoller';
import { loadGameRules, saveGameRules, clearGameRulesCache, type GameRules } from './gameRules';
import { initializeBrowserAdventure } from './browserAdventure';
import { setEventExcluded } from './gameRulesCore';
import { worldPacingPreset } from './worldPacingCore';
import { isValidDomainEventId } from './domainCore';
import { isValidGuildEventId } from './guildCore';
import { isValidPetitionId } from './domainAudienceCore';
import { clearCampaignKitCache } from './campaignKit';
import { clearDiscoveryLedgerCache } from './discoveryLedger';
import {
    initI18n,
    t,
    getConfiguredLocale,
    getWebviewStrings,
    normalizeLocale
} from './i18n';
import { handleWebviewMessage, type WebviewHandlerDeps, type WebviewMessage } from './webviewHandlers';
import { visualComposerHandle } from './visualComposerHost';
import { handleStructureArt } from './structureArtHost';
import { AbilityDefinition, AbilityFixtureDocument, StatusDefinition } from './combatAbilityTypes';
import { CustomAbilityLibrary, duplicateBuiltinAbility, emptyCustomAbilityLibrary, exportCustomAbilityLibrary, importCustomAbilityLibrary, removeCustomAbility, saveCustomAbility, validateWorkshopAbility, workshopShot } from './combatAbilityWorkshopCore';
import { loadCustomAbilityLibrary, writeCustomAbilityLibrary } from './combatAbilityWorkshopStore';
import { CombatLabDocument, CombatLabPlayback, CombatLabRun, compareCombatLabRuns, createCombatLabPlayback, emptyCombatLabDocument, exportCombatLabDocument, importCombatLabDocument, initialCombatLabScenarios, isValidScenario, refreshBuiltInCombatLabScenarios, runCombatLab, swapCombatLabSides } from './combatLabCore';
import { openFieldPractice } from './fieldPracticeHost';
import { loadCombatLabDocument, writeCombatLabDocument } from './combatLabStore';
import { CombatCommandPlaytestHost } from './combatCommandPlaytestHost';
import { CampaignCombatSessionCoordinator } from './campaignCombatSessionCoordinator';
import { registerStoryCombatStarter } from './combatEncounterTurnOps';
import { applyAllPendingCombatOutcomes } from './campaignCombatApplyHost';
import { buildRulesProfileApplication } from './rulesProfileApplyCore';
import { resolveRulesProfile } from './rulesProfileCore';
import { importTavernCard } from './tavernCardImporter';
import { addWorldInfoFile, loadLorebookForUi, saveLorebookFromUi } from './lorebookLoader';
import { buildCard } from './characterCardCore';
import { getEventManagementCatalog, getSuggestedExclusions } from './eventManagementCore';
import { initScenarioDirector, pushScenarioDirectorToWebview } from './scenarioDirector';
import {
    initPartyDirector,
    pushPartyDirectorToWebview,
    savePartyDirectorFromUi
} from './partyDirector';
import {
    clearWorldSettlementFocus,
    initWorldView,
    pushWorldViewToWebview,
    setPreferredSettlementLayer,
    setWorldSettlementFocus,
} from './worldView';
import { initAutoLocationImageRunner } from './autoLocationImageRunner';
import {
    executeBulkWorldSimulation,
    executeWorldSimulationAdvance,
    getBulkWorldSimMaxSteps,
    isBulkWorldSimDebugEnabled,
} from './worldSimBulkRunner';
import { runObserverWorldTick } from './worldObservatoryTick';
import { isActiveDebugScenario } from './debugScenarioRunner';
import {
    buildDebugTraceUpdateMessage,
    clearDebugTraceLiveRun,
    ensureDebugTraceLiveRun,
    setDebugTraceHostUpdateListener,
} from './debugTraceHostCore';
import { initVlmQueue } from './vlmQueue';
import { generateAndSaveWorldForge, worldForgeFileExists, getDefaultGeneratorInput } from './worldForgeGenerator';
import { bootstrapNpcRegistryFromForge, isWorldForgeEnabled, loadWorldForge, loadWorldForgeDocument, clearWorldForgeCache } from './worldForge';
import { captureWorldGenesisRollback } from './worldGenesisRollback';
import { clearNpcRegistryCache, loadNpcRegistry } from './npcRegistry';
import {
    applyWorldGenesisPreview,
    buildWorldGenesisPrefill,
    createWorldGenesisSeed,
    getPublishedWorldGenesisPresets,
    normalizeWorldGenesisInput,
    previewWorldGenesis,
    type WorldGenesisDraft,
    type WorldGenesisPreviewSession,
} from './worldGenesisSetupCore';
import { resolveCommerceForge } from './livingWorldBridge';
import { resetWorldStateFromForge, clearWorldStateCache } from './worldState';
import { buildLocationImagePrompt } from './locationImageBuilder';
import { loadWorldState, isWorldStateEnabled } from './worldState';
import { buildChronicleForWorkspace } from './chronicleLoader';
import {
    getMemoryStatus,
    rebuildMemoryIndex,
    searchMemoryPreview,
    setMemoryBackend
} from './memoryService';
import { interceptPlayerAction } from './companionAgent';
import {
    companionDispatchPlan,
    freezeUtterance,
    gmActionFromUtterance,
    publicUtteranceContent,
    resendUtterance,
    type UtteranceEnvelope,
    type WhisperTargetCandidate,
} from './utteranceScopeCore';
import { tryExecuteDebugScenarioCommand } from './debugScenarioRunner';
import { initOocSidekick, generateOocCommentary } from './oocSidekick';
import { commitTurn, latestGmTurnId, waitForSavedTurn } from './gitManager';
import { checkpointFromOtherLine, finishWorldLineChange, handleWorldLines, initWorldLines, recordReply, restoreCheckpointInItsLine } from './worldLineHost';
import {
    disposeGameStateWatcher,
    initGameStateSync,
    sendCurrentState,
    startGameStateWatcher,
    getGameEntryHistory,
    getCachedGameState,
    checkPendingTurnResultFile,
} from './gameStateSync';
import { ensureAcceptedTurnScope, loadExistingAcceptedTurnScope } from './acceptedTurnReplayGuard';
import { initializeGmConnectionHost } from './gmConnectionHost';
import { clearGmFailure, gmFailureWaiting, initializeGmStatus, noteGmFailure, takeGmFailure, turnEnd, turnsEnded } from './gmStatus';
import { chooseGm, currentGmStatus } from './gmChooser';
import { initTurnResultFallback } from './turnResultFallback';
import { isValidEntryId } from './entryId';
import { decideUnansweredPlayerInput } from './playerInputEntryCore';
import { isValidEventId } from './worldEventLogCore';
import {
    clampWorldGenCount,
    normalizeWorldForgeSeed,
    normalizeWorldForgeTheme
} from './webviewHandlersCore';
import { resolveAllowedImagePath } from './mediaPaths';
import {
    getWorkspacePath,
    getGameStatePath,
    getHistoryPath,
    getGmProvider,
    writeJsonAtomic
} from './workspacePaths';
import {
    initGmBridgeRunner,
    invokeGmBridge,
    fallbackToClipboard,
    cancelGmBridgeRun,
    consumeGmBridgeCancellationRequest,
    killGmBridgeProcesses,
    resetGmBridgeSessions,
    getGmBridgeOutputChannel,
    isGmBridgeBusy
} from './gmBridgeRunner';
import { initAdventureReplace } from './adventureReplace';
import { isParlorMode, isInWorldMode, getExperienceProfile, onExperienceProfileChanged } from './experience';
import { createUiPresentationStore, normalizeUiShell } from './uiPresentationCore';
import {
    initParlorBridge,
    handleParlorPlayerInput,
    handleInWorldPlayerInput,
    startParlorMode,
    startInWorldMode,
    switchToCampaignMode,
    sendParlorSessionToWebview,
    sendInWorldSessionToWebview,
    sendExperienceProfileToWebview,
    sendParlorSettingsToWebview,
    handleSetParlorConnectionProfile,
    handleSaveParlorPersona,
    handleSelectParlorPersonaPreset,
    handleSaveNewParlorPersonaPreset,
    handleUpdateParlorPersonaPreset,
    handleCreateParlorPersonaFromCharacter,
    handleImportParlorPersonaJson,
    handleSetParlorBackground,
    switchParlorCharacter,
    importParlorCharacter,
} from './parlorBridge';
import { promoteParlorToCampaign, demoteCampaignToParlorWithPrompt } from './parlorPromote';
import {
    initTtsBridgeRunner,
    handleRequestNpcTts,
    pushTtsCapabilitiesToWebview,
    testLocalTtsBridge,
    killActiveTtsProcess,
} from './ttsBridgeRunner';
import {
    initRemotePlayServer,
    startRemotePlayServer,
    stopRemotePlayServer,
    rotateRemotePlayToken,
    getRemotePlayStatus,
    disposeRemotePlayServer
} from './remotePlayServer';
import {
    runSkillScript,
    killActiveScriptProcess,
    getMemoryBackendSetting
} from './skillScriptRunner';
import {
    loadScenarioPack,
    loadBundledSampleScenario,
    validateScenarioPack,
    exportScenarioPack
} from './scenarioPack';
import {
    initImageGenRunner,
    getSkillDir,
    runImageGeneration,
    runListImageModels,
    sendImageGenConfig,
    handleUpdateImageGenConfig,
    handleSelectImageGenTemplate,
    handleRequestImageGenModelSuggestions,
    handleApplyImageGenModelSuggestion,
    killImageGenerationProcess,
    enqueueImageGeneration,
    getResolvedImageMode
} from './imageGenRunner';
import {
    initCartographyRunner,
    runCartographyGeneration,
    runCartographyLayoutGeneration,
    killCartographyProcess,
    isCartographyGenerationBusy,
    resolveWorldMapImagePath,
    resolveWorldMapLayoutPath,
} from './cartographyRunner';
import { listWorldMapStylePicks, type WorldMapExternalDestination, type WorldMapStylePick } from './mediaProfileCore';
import { buildExternalCartographyPrompt } from './cartographyLayoutCore';
import { resolveValidatedForgePath } from './cartographyPathCore';
import {
    initProtagonistBootstrap,
    resetProtagonistBootstrapFlag,
    startProtagonistBootstrapWatcher,
} from './protagonistBootstrap';
import {
    initMediaManifest,
    sendBgmManifest,
    sendSfxManifest,
    startMediaManifestWatchers
} from './mediaManifest';
import {
    initMediaAgent,
    clearMediaAgentState
} from './mediaAgent';
import {
    initCharacterManager,
    getCharactersDir,
    sendCharacterList,
    saveCharacter,
    setActiveCharacter,
    deleteCharacter,
    uploadPortrait,
    generatePortrait,
    generateExpression,
    addToParty,
    removeFromParty,
    killPortraitProcess,
    killExpressionProcess,
    getCharacters,
    getPartyMemberIds,
    loadCharacterById
} from './characterManager';
import { adaptCharacterToWorld } from './characterWorldAdapter';
import { exportSagaToHtml } from './exportHtml';
import { exportReplayToWorkspace, openReplayExport } from './replayExport';
import { buildAntigravityRelayPayload } from './gmPromptBuilderCore';
import {
    ANTIGRAVITY_RELAY_EXPECTED_OUTPUT,
    buildAntigravityRelayRequest,
    buildAntigravityRelayRequestId,
    getAntigravityRelayRequestPath,
} from './antigravityRelayBridgeCore';
import { clearPendingAntigravityRelayRequest } from './antigravityRelayBridgeHost';
import { routeGameplayInput } from './gameplayInputRouteCore';
import {
    initGmPromptBuilder,
    buildGmPromptBreakdown,
    buildGrokPrompt,
    processProfileUpdates,
    maybeSuggestArchive,
    resetChronicleSessionPending
} from './gmPromptBuilder';
import { CURRENT_SCHEMA_VERSION } from './migrateGameState';
import { commitGameState } from './stateManager';
import { singleFlight } from './singleFlight';
import { readStateRevision } from './workspaceStateQueueCore';
import { flushScheduledCommercePersist } from './livingWorldCommercePersist';
import {
    initCheckpointHandlers,
    handleEditEntry,
    handleToggleExcludeEntry,
    updateSummary,
    archiveSaga,
    summarizeHistory,
    sendCheckpointList,
    handleUndoLastTurn,
    handleRestoreToTurn,
    handleSaveCheckpoint,
    handleDeleteCheckpoint,
    handleRegenerateLastTurn
} from './checkpointHandlers';
import { checkForUpdates } from './updateManager';
import { registerCoreCommands } from './extension/commands';
import { runWorkspaceSanityCheckCommand } from './worldIntentSanityRunner';
import {
    runPreviewGmTurnTransactionPlanCommand,
    runRetryFailedTransactionsCommand,
    initStateOrchestratorPlanRunner,
} from './stateOrchestratorPlanRunner';
import { runPreviewWorkspaceMigrationsCommand } from './ledgerMigrationRunner';
import { runApplyVehicleStateMigrationCommand } from './ledgerMigrationWritebackRunner';
import { runRestoreVehicleStateMigrationBackupCommand } from './ledgerMigrationRestoreRunner';
import { runUpgradeVehicleStateForGameplaySpineCommand } from './gameplaySpineVehicleStateUpgradeRunner';
import { runGameplaySpineVehicleRepairCommand } from './gameplaySpineVehicleRepairRunner';
import { injectPngMetadata, removePngText } from './utils/pngMetadata';
import { createCommerceActionWebviewAdapter } from './commerceActionWebview';
import { startLiveExtensionQa } from './liveExtensionQaHost';
import { registerActionRecorder } from './actionRecorderHost';
import { registerPlayerAgent } from './playerAgentHost';
import {
    createDeterministicWorkspaceMutationGate,
    type DeterministicWorkspaceMutationLease,
} from './deterministicWorkspaceMutationGate';
import {
    acquireModCanonicalAuthorization,
    areModCanonicalWritesAllowed,
    clearModActivationGateRuntime,
    evaluateModActivationGate,
    getModActivationGateResult,
    isModCanonicalAuthorizationCurrent,
} from './mods/modActivationGateHost';

import { attachModAssetBroker, registerModAssetBroker } from './mods/modAssetBroker';
import { createModManagerHost, type ModManagerHost } from './mods/modManagerHost';

let panel: vscode.WebviewPanel | undefined;
let worldGenesisPreviewSession: WorldGenesisPreviewSession | undefined;
let worldGenesisApplyInProgress = false;
let quickstartRunning = false;
let activeGameplayRequestCount = 0;
let activeGameplayMutationLease: DeterministicWorkspaceMutationLease | undefined;
let combatWorkshopStatuses: StatusDefinition[] = [];
let combatWorkshopBuiltins: AbilityDefinition[] = [];
let combatWorkshopLibrary: CustomAbilityLibrary | undefined;
let extensionInstallationPath = '';
let combatLabDocument: CombatLabDocument | undefined;
let combatLabPlayback: CombatLabPlayback | undefined;
let combatLabRecentRuns: CombatLabRun[] = [];
/** Single host-owned Combat Command Playtest session + scheduler + multi-subscriber fan-out. */
const combatCommandPlaytestHost = new CombatCommandPlaytestHost();
const COMBAT_COMMAND_PLAYTEST_MAIN_SUBSCRIBER = 'main-webview';
/** Dedicated, independently resizable Battle View panel — a second subscriber to the same host session. */
let battleViewPanel: vscode.WebviewPanel | undefined;
const COMBAT_COMMAND_PLAYTEST_BATTLE_VIEW_SUBSCRIBER = 'battle-view';
/** Campaign combat coordinator (Architecture B). Created on activate. */
let campaignCombatCoordinator: CampaignCombatSessionCoordinator | undefined;
let bgmWatcher: vscode.FileSystemWatcher | undefined;
let sfxWatcher: vscode.FileSystemWatcher | undefined;
let extensionContext: vscode.ExtensionContext | undefined;
let uiPresentation: ReturnType<typeof createUiPresentationStore> | undefined;
const UI_SHELL_KEY = 'uiShell.v1';
let modManagerHost: ModManagerHost | undefined;
let openRouterSettingsWarningShown = false;
const deterministicWorkspaceMutationGate = createDeterministicWorkspaceMutationGate();
const commerceActionWebview = createCommerceActionWebviewAdapter(
    deterministicWorkspaceMutationGate,
    message => { panel?.webview.postMessage(message); },
    () => { pushWorldViewToWebview(getCurrentLocationIdForWorldView()); },
);
const retainedRelayGameplayLeases = new Map<string, {
    requestId: string;
    lease: DeterministicWorkspaceMutationLease;
}>();

const OPENROUTER_SECRET_KEY = 'lorerelay.openrouter.apiKey';
const TTS_EXTERNAL_SECRET_KEY = 'lorerelay.tts.external.apiKey';
const MAX_PLAYER_INPUT_LENGTH = 2000;

async function requireModCanonicalMutationAllowed(showError = true): Promise<boolean> {
    const workspaceRoot = getWorkspacePath();
    if (!workspaceRoot) return true;
    if (!getModActivationGateResult(workspaceRoot)) {
        await modManagerHost?.recoverCurrentWorkspace();
        const extensionVersion = typeof extensionContext?.extension.packageJSON.version === 'string'
            ? extensionContext.extension.packageJSON.version
            : '';
        await evaluateModActivationGate({
            workspaceRoot,
            ...(extensionContext ? { globalStorageRoot: extensionContext.globalStorageUri.fsPath } : {}),
            currentLoreRelayVersion: extensionVersion,
            adultSessionAllowed: (modManagerHost?.adultSessionApprovals(workspaceRoot).length ?? 0) > 0,
            adultSessionApprovals: modManagerHost?.adultSessionApprovals(workspaceRoot) ?? [],
        });
    }
    const authorization = await acquireModCanonicalAuthorization(workspaceRoot);
    const allowed = authorization !== undefined && isModCanonicalAuthorizationCurrent(authorization);
    if (!allowed && showError) {
        void vscode.window.showErrorMessage('LoreRelay: Safe Mode blocks provider requests and canonical mutations until the MOD lock is repaired.');
    }
    return allowed;
}

function sendReplyWait(): void {
    panel?.webview.postMessage({ type: 'replyWait', waiting: replyWaiting() });
}

/** For a command that rewrites the saved story: turned down with the reason while a GM writes. */
function refusedWhileWriting(): boolean {
    if (!replyWaiting()) return false;
    void vscode.window.showWarningMessage(t('webview.replyWait.blocked'));
    return true;
}

/** The page may have shown the change already, or wait for an answer to it: put back what is saved. */
function refuseWhileWriting(type: string): void {
    refusedWhileWriting();
    sendReplyWait();
    if (type === 'genesisApplyProfile') void panel?.webview.postMessage({ type: 'genesisProfileApplied', ok: false });
    else if (type === 'applyWorldGenesis') void panel?.webview.postMessage({ type: 'worldGenesisError', reason: 'reply-in-progress' });
    else if (type === 'updateGameRules' || type === 'excludeEvent') sendGameRules();
    else if (['editEntry', 'toggleExcludeEntry', 'updateSummary'].includes(type)) void sendUiState(0, true);
    else pushWorldViewToWebview(getCurrentLocationIdForWorldView());
}

async function dispatchGateCheckedWebviewMessage(message: WebviewMessage): Promise<void> {
    if (losesTheReply(message.type)) { refuseWhileWriting(message.type); return; }
    if (message.type === 'narrativeMemory') {
        await handleNarrativeMemory(message, deterministicWorkspaceMutationGate, value => { void panel?.webview.postMessage(value); }, requireModCanonicalMutationAllowed);
        return;
    }
    if (message.type === 'keepsakes') {
        await handleKeepsakes(message, deterministicWorkspaceMutationGate, value => { void panel?.webview.postMessage(value); }, requireModCanonicalMutationAllowed);
        return;
    }
    if (message.type === 'techniques') {
        await handleTechniques(message, deterministicWorkspaceMutationGate, value => { void panel?.webview.postMessage(value); }, requireModCanonicalMutationAllowed,
            () => quickstartRunning || activeGameplayRequestCount > 0);
        return;
    }
    if (message.type === 'relationChart') {
        await handleChart(message, deterministicWorkspaceMutationGate, value => { void panel?.webview.postMessage(value); }, requireModCanonicalMutationAllowed);
        return;
    }
    if (message.type === 'worldLines') {
        await handleWorldLines(message);
        return;
    }
    if (message.type === 'waterNavigation') {
        const workspace = getWorkspacePath();
        if (workspace && panel && await requireModCanonicalMutationAllowed()) {
            const result = await deterministicWorkspaceMutationGate.run(workspace, { actionKind: 'waterNavigation', requestId: String(message.quoteId || 'preview') }, () =>
                handleWaterNavigation(workspace, message, value => { void panel?.webview.postMessage(value); }));
            if (result.status === 'completed' && result.value) {
                clearVehicleStateCache();
                await sendCurrentState();
            } else if (result.status !== 'completed') void panel.webview.postMessage({ type: 'waterNavigationResult', ok: false, error: t('extension.busy.water') });
        }
        return;
    }
    if (message.type === 'structureArt') {
        const workspace = getWorkspacePath();
        if (workspace && panel && await requireModCanonicalMutationAllowed()) {
            pushWorldViewToWebview(getCurrentLocationIdForWorldView());
            await handleStructureArt(message, workspace, panel);
        }
        return;
    }
    if (message.type === 'worldMapAsset') {
        const workspace = getWorkspacePath();
        if (workspace && await requireModCanonicalMutationAllowed()) {
            await handleWorldMapAsset(message, { workspace, forge: () => loadWorldForge() || undefined,
                post: value => { void panel?.webview.postMessage(value); },
                refresh: () => pushWorldViewToWebview(getCurrentLocationIdForWorldView()) });
        }
        return;
    }
    if (message.type === 'worldMapModels') {
        if (await requireModCanonicalMutationAllowed()) await handleWorldMapModels(message);
        return;
    }
    if (message.type === 'worldGenesisPresetSave') { await saveWorldGenesisUserPreset(message); return; }
    if (message.type === 'visualComposer') { await visualComposerHandle(message, panel); return; }
    if (message.type === 'getUiPresentation') { uiPresentation?.send(); return; }
    if (message.type === 'getGmStatus') { sendGmStatus(); sendReplyWait(); return; }
    if (message.type === 'openSettingsTarget') {
        // A few fixed destinations; the page never names a command.
        const target = (message as { target?: unknown }).target;
        if (target === 'aiConnection') { void vscode.commands.executeCommand('textadventure.openAiConnection').then(sendGmStatus); }
        else if (target === 'gm') { if (!refusedWhileWriting()) void chooseGm().then(sendGmStatus); }
        else if (target === 'folder') { void vscode.commands.executeCommand('vscode.openFolder'); }
        else if (target === 'vscode') { void vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${extensionContext?.extension.id}`); }
        return;
    }
    if (message.type === 'setUiShell') {
        await extensionContext?.globalState.update(UI_SHELL_KEY, normalizeUiShell(message));
        return;
    }
    if (message.type === 'setUiPresentation') {
        try { await uiPresentation?.set(message); } catch { uiPresentation?.send(); }
        return;
    }
    if (modManagerHost?.handles(message.type) && await modManagerHost.handleMessage(message)) return;
    await handleWebviewMessage(message, createWebviewHandlerDeps());
}

function getPanel(): vscode.WebviewPanel | undefined {
    return panel;
}

export function activate(context: vscode.ExtensionContext) {
    registerActionRecorder(context);
    initializeGmStatus(context.workspaceState);
    onReplyWait(sendReplyWait);
    initializeGmConnectionHost(context, deterministicWorkspaceMutationGate, () => activeGameplayMutationLease);
    registerPlayerAgent(context, deterministicWorkspaceMutationGate);
    extensionInstallationPath = context.extensionPath;
    extensionContext = context;
    uiPresentation = createUiPresentationStore({
        read: key => context.workspaceState.get(key),
        write: (key, value) => context.workspaceState.update(key, value),
        scope: () => ({ key: `uiPresentation.v1:${getWorkspacePath() || ''}:${getExperienceProfile()}`,
            profile: getExperienceProfile() }),
        post: value => { void panel?.webview.postMessage(value); },
    });
    context.subscriptions.push(onExperienceProfileChanged(() => uiPresentation?.send()));
    modManagerHost = createModManagerHost({
        context,
        getPanel,
        getWorkspacePath,
        currentLoreRelayVersion: () => typeof context.extension.packageJSON.version === 'string'
            ? context.extension.packageJSON.version
            : '',
        mutationGate: deterministicWorkspaceMutationGate,
    });
    context.subscriptions.push({ dispose: () => deterministicWorkspaceMutationGate.dispose() });
    context.subscriptions.push({ dispose: () => clearModActivationGateRuntime() });
    context.subscriptions.push(registerModAssetBroker());
    clearGameRulesCache();
    initI18n(context.extensionPath);

    initImageGenRunner({ getPanel, extensionPath: context.extensionPath, subscriptions: context.subscriptions });
    initCartographyRunner({ getPanel, extensionPath: context.extensionPath, subscriptions: context.subscriptions });
    initMediaAgent({ getPanel, subscriptions: context.subscriptions });
    initMediaManifest({ getPanel });
    initCharacterManager({
        getPanel,
        onPartyChanged: pushPartyDirectorToWebview,
        subscriptions: context.subscriptions,
    });
    initGmPromptBuilder({
        getPanel: () => panel,
        onArchiveNow: archiveSaga
    });
    resetChronicleSessionPending();
    initOocSidekick(() => panel);
    initAdventureReplace({ turnRunning: () => activeGameplayRequestCount > 0 });
    initCheckpointHandlers({ getPanel, isGameOverActive, mutationGate: deterministicWorkspaceMutationGate });
    initWorldLines({ gate: deterministicWorkspaceMutationGate, post: value => { void panel?.webview.postMessage(value); },
        log: line => getGmBridgeOutputChannel().appendLine(line) });
    initGmBridgeRunner({
        getPanel,
        buildGrokPrompt,
        getOpenRouterApiKey,
        subscriptions: context.subscriptions
    });
    initParlorBridge({ getPanel });
    initTurnResultFallback(checkPendingTurnResultFile);

    initTtsBridgeRunner({
        getPanel,
        getTtsApiKey,
        subscriptions: context.subscriptions,
    });

    initRemotePlayServer({
        extensionPath: context.extensionPath,
        getPanel,
        onPlayerInput: handlePlayerInput,
        isGameOverActive,
        isGmBusy: () => isGmBridgeBusy() || sceneRunning(),
        subscriptions: context.subscriptions
    });

    initProtagonistBootstrap(context);
    const protagonistBootstrapWatcher = startProtagonistBootstrapWatcher();
    if (protagonistBootstrapWatcher) {
        context.subscriptions.push(protagonistBootstrapWatcher);
    }

    initGameStateSync({
        getPanel,
        getGameStatePath,
        getWorkspacePath,
        getSkillDir,
        getHistoryPath,
        processProfileUpdates,
        maybeSuggestArchive,
        appendGmBridgeLog: (line) => getGmBridgeOutputChannel().appendLine(line),
        onHistoryGrown: () => { void recordReply(); },
        onRelayRequestSettled: (requestId) => releaseRetainedRelayGameplayLease(requestId),
    });
    initScenarioDirector({ getPanel: () => panel });
    initPartyDirector({ getPanel: () => panel });
    initWorldView({ getPanel: () => panel });
    initAutoLocationImageRunner({ getPanel: () => panel });
    initVlmQueue({ getPanel: () => panel });
    initStateOrchestratorPlanRunner({ getPanel: () => panel });

    // Startup and the user can ask at the same time. Two panels would handle every message twice.
    const openGameCmd = vscode.commands.registerCommand('textadventure.openGame', singleFlight(async () => {
        if (panel) {
            panel.reveal(vscode.ViewColumn.One);
            return;
        }

        const workspaceRoot = getWorkspacePath();
        if (workspaceRoot) {
            await modManagerHost?.recoverCurrentWorkspace();
            const extensionVersion = typeof context.extension.packageJSON.version === 'string'
                ? context.extension.packageJSON.version
                : '';
            const activation = await evaluateModActivationGate({
                workspaceRoot,
                globalStorageRoot: context.globalStorageUri.fsPath,
                currentLoreRelayVersion: extensionVersion,
                adultSessionAllowed: (modManagerHost?.adultSessionApprovals(workspaceRoot).length ?? 0) > 0,
                adultSessionApprovals: modManagerHost?.adultSessionApprovals(workspaceRoot) ?? [],
            });
            if (activation.decision.mode === 'safe-required') {
                const codes = activation.decision.blockers.map(item => item.code).join(', ');
                vscode.window.showWarningMessage(`LoreRelay: MOD Safe Mode is active; provider requests and canonical writes remain blocked (${codes}). Open MOD Manager for diagnostics.`);
            }
        }

        // Before the story is read: a change of world lines that was cut off left files of two stories.
        await finishWorldLineChange();
        const skillDir = getSkillDir();
        const resourceRoots = [
            vscode.Uri.file(path.join(context.extensionPath, 'webview')),
            vscode.Uri.file(path.join(context.extensionPath, 'media')),
            ...(vscode.workspace.workspaceFolders?.map(f => f.uri) || [])
        ];
        if (skillDir) {
            resourceRoots.push(vscode.Uri.file(skillDir));
        }

        panel = vscode.window.createWebviewPanel(
            'textAdventureGame',
            t('webview.panel.title'),
            vscode.ViewColumn.One,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: resourceRoots
            }
        );

        if (workspaceRoot) attachModAssetBroker(panel, workspaceRoot, () => {
            sendBgmManifest(); sendSfxManifest(); sendParlorSettingsToWebview();
        });

        const webviewPath = path.join(context.extensionPath, 'webview');
        const htmlPath = path.join(webviewPath, 'index.html');

        let html = await fs.promises.readFile(htmlPath, 'utf-8');

        // Webview の Chromium が古い JS/CSS をディスクキャッシュし、
        // Reload Window でも反映されない問題を防ぐ。
        const webviewAssetUri = (fileName: string): string => {
            const filePath = path.join(webviewPath, fileName);
            const assetVersion = (() => {
                try {
                    return Math.floor(fs.statSync(filePath).mtimeMs).toString(36);
                } catch {
                    return Date.now().toString(36);
                }
            })();
            return panel!.webview.asWebviewUri(
                vscode.Uri.file(filePath).with({ query: `v=${assetVersion}` })
            ).toString();
        };

        const styleUri = webviewAssetUri('style.css');
        const scriptUri = webviewAssetUri('script.js');
        const mermaidUri = webviewAssetUri(path.join('vendor', 'mermaid.min.js'));
        const threeUri = webviewAssetUri(path.join('vendor', 'three.min.js'));
        const genesisAssetBaseUri = panel.webview.asWebviewUri(vscode.Uri.file(webviewPath)).toString();
        const nonce = getNonce();

        const shell = normalizeUiShell(extensionContext?.globalState.get(UI_SHELL_KEY));
        html = renderWebviewHtml(html, {
            styleUri,
            scriptUri,
            mermaidUri,
            threeUri,
            genesisAssetBaseUri,
            cspSource: panel.webview.cspSource,
            nonce,
            shellLook: shell.look,
            shellSide: shell.side,
            shellGuided: shell.guided ? '1' : '',
        });

        panel.webview.html = html;

        // Host-owned playtest: re-subscribe on every panel open/restore without restarting the battle.
        combatCommandPlaytestHost.subscribe(COMBAT_COMMAND_PLAYTEST_MAIN_SUBSCRIBER, message => {
            panel?.webview.postMessage(message);
        });

        setDebugTraceHostUpdateListener(() => sendDebugTraceUpdate());
        startWatchingGameState();
        void recordReply();
        sendLocaleBundle();
        sendDebugCapabilities();
        sendExperienceProfileToWebview();
        sendRelayModeStatus();

        panel.webview.onDidReceiveMessage(
            (message) => dispatchGateCheckedWebviewMessage(message as WebviewMessage),
            undefined,
            context.subscriptions
        );

        panel.onDidDispose(() => {
            // Closing one subscriber must not destroy the host session.
            combatCommandPlaytestHost.unsubscribe(COMBAT_COMMAND_PLAYTEST_MAIN_SUBSCRIBER);
            setDebugTraceHostUpdateListener(undefined);
            panel = undefined;
            worldGenesisPreviewSession = undefined;
            commerceActionWebview.dispose();
            disposeGameStateWatcher();
            if (bgmWatcher) {
                bgmWatcher.dispose();
                bgmWatcher = undefined;
            }
            if (sfxWatcher) {
                sfxWatcher.dispose();
                sfxWatcher = undefined;
            }
            killGmBridgeProcesses();
            resetGmBridgeSessions();
            killImageGenerationProcess();
            killCartographyProcess();
            clearMediaAgentState();
            disposeRemotePlayServer();
            killActiveScriptProcess();
            killPortraitProcess();
            killExpressionProcess();
        });
    }));

    registerCoreCommands(context, importStLorebook, requireModCanonicalMutationAllowed);

    const setOpenRouterKeyCmd = vscode.commands.registerCommand('textadventure.setOpenRouterApiKey', () => {
        void setOpenRouterApiKey(context);
    });

    const clearOpenRouterKeyCmd = vscode.commands.registerCommand('textadventure.clearOpenRouterApiKey', () => {
        void clearOpenRouterApiKey(context);
    });

    const setTtsApiKeyCmd = vscode.commands.registerCommand('textadventure.setTtsApiKey', () => {
        void setTtsApiKey(context);
    });

    const clearTtsApiKeyCmd = vscode.commands.registerCommand('textadventure.clearTtsApiKey', () => {
        void clearTtsApiKey(context);
    });

    const testLocalTtsCmd = vscode.commands.registerCommand('textadventure.testLocalTts', () => {
        void testLocalTtsBridge();
    });

    const startRemotePlayCmd = vscode.commands.registerCommand('textadventure.startRemotePlay', () => {
        void requireModCanonicalMutationAllowed().then(allowed => {
            if (allowed) void toggleRemotePlay(true);
        });
    });

    const stopRemotePlayCmd = vscode.commands.registerCommand('textadventure.stopRemotePlay', () => {
        void toggleRemotePlay(false);
    });

    const rotateRemotePlayTokenCmd = vscode.commands.registerCommand('textadventure.rotateRemotePlayToken', () => {
        void handleRotateRemotePlayToken();
    });

    const generateWorldMapLayoutCmd = vscode.commands.registerCommand('textadventure.generateWorldMapLayout', async () => {
        if (await requireModCanonicalMutationAllowed()) await handleGenerateWorldMapLayout();
    });

    const generateWorldMapImageCmd = vscode.commands.registerCommand('textadventure.generateWorldMapImage', async () => {
        if (await requireModCanonicalMutationAllowed()) await handleGenerateWorldMapImage();
    });

    const listLmModelsCmd = vscode.commands.registerCommand('textadventure.listLmModels', async () => {
        const models = await vscode.lm.selectChatModels({});
        if (!models.length) {
            vscode.window.showWarningMessage(t('extension.lm.none'));
            return;
        }
        const lines = models.map(m => `${m.vendor}/${m.family} — ${m.name} (id: ${m.id})`);
        const channel = vscode.window.createOutputChannel('LoreRelay: LM Models');
        channel.clear();
        channel.appendLine(t('extension.lm.header'));
        lines.forEach(l => channel.appendLine(l));
        channel.show(true);
        vscode.window.showInformationMessage(t('extension.lm.found', { count: models.length }));
    });

    const resetProtagonistBootstrapCmd = vscode.commands.registerCommand(
        'textadventure.resetProtagonistBootstrap',
        () => { void requireModCanonicalMutationAllowed().then(allowed => { if (allowed) return resetProtagonistBootstrapFlag(); }); }
    );

    const exportReplayCmd = vscode.commands.registerCommand('textadventure.exportReplay', () => {
        void handleExportReplay({});
    });

    const promoteParlorCmd = vscode.commands.registerCommand('textadventure.promoteParlorToCampaign', () => {
        void requireModCanonicalMutationAllowed().then(async allowed => {
            if (!allowed || refusedWhileWriting()) return undefined;
            return promoteParlorToCampaign();
        }).then((result) => {
            if (!result) return;
            if (result.ok) {
                sendGameRules();
                void sendUiState(0, true);
            }
        });
    });

    const runWorkspaceSanityCheckCmd = vscode.commands.registerCommand(
        'textadventure.runWorkspaceSanityCheck',
        () => { void runWorkspaceSanityCheckCommand(); }
    );

    const previewWorkspaceMigrationsCmd = vscode.commands.registerCommand(
        'textadventure.previewWorkspaceMigrations',
        () => { void runPreviewWorkspaceMigrationsCommand(); }
    );

    const previewGmTurnTransactionPlanCmd = vscode.commands.registerCommand(
        'textadventure.previewGmTurnTransactionPlan',
        () => { void runPreviewGmTurnTransactionPlanCommand(); }
    );

    const retryFailedTransactionsCmd = vscode.commands.registerCommand(
        'textadventure.retryFailedTransactions',
        () => { void requireModCanonicalMutationAllowed().then(allowed => { if (allowed && !refusedWhileWriting()) return runRetryFailedTransactionsCommand(); }); }
    );

    const applyVehicleStateMigrationCmd = vscode.commands.registerCommand(
        'textadventure.applyVehicleStateMigration',
        () => { void requireModCanonicalMutationAllowed().then(allowed => { if (allowed && !refusedWhileWriting()) return runApplyVehicleStateMigrationCommand(); }); }
    );

    const restoreVehicleStateMigrationBackupCmd = vscode.commands.registerCommand(
        'textadventure.restoreVehicleStateMigrationBackup',
        () => { void requireModCanonicalMutationAllowed().then(allowed => { if (allowed && !refusedWhileWriting()) return runRestoreVehicleStateMigrationBackupCommand(); }); }
    );

    const upgradeVehicleStateForGameplaySpineCmd = vscode.commands.registerCommand(
        'textadventure.upgradeVehicleStateForGameplaySpine',
        () => { void requireModCanonicalMutationAllowed().then(allowed => { if (allowed && !refusedWhileWriting()) return runUpgradeVehicleStateForGameplaySpineCommand(); }); }
    );

    const gameplaySpineRepairVehicleCmd = vscode.commands.registerCommand(
        'textadventure.gameplaySpineRepairVehicle',
        () => { void requireModCanonicalMutationAllowed().then(allowed => { if (allowed && !refusedWhileWriting()) return runGameplaySpineVehicleRepairCommand(); }); }
    );

    const generateWorldForgeCmd = vscode.commands.registerCommand('textadventure.generateWorldForge', async () => {
        if (!(await requireModCanonicalMutationAllowed()) || refusedWhileWriting()) return;
        const defaults = getDefaultGeneratorInput();
        const seed = await vscode.window.showInputBox({
            prompt: 'World seed (letters, digits, hyphens, underscores — determines the generated world)',
            placeHolder: 'e.g. lost-catacombs',
            validateInput: (v) => {
                const normalized = normalizeWorldForgeSeed(v);
                if (!normalized) { return 'Seed cannot be empty'; }
                if (!isValidEventId(normalized)) { return 'Seed must use letters, digits, hyphens, or underscores only'; }
                return undefined;
            }
        });
        if (!seed) { return; }
        const normalizedSeed = normalizeWorldForgeSeed(seed);
        if (!isValidEventId(normalizedSeed)) { return; }
        const themeInput = await vscode.window.showQuickPick(
            ['dungeon-crawler', 'dark-fantasy', 'cyberpunk', 'default'],
            { placeHolder: 'Choose world theme' }
        );
        if (!themeInput) { return; }
        await handleGenerateWorldForge(
            normalizedSeed,
            normalizeWorldForgeTheme(themeInput),
            defaults.regionCount,
            defaults.factionCount,
            defaults.npcCount
        );
    });

    const openFieldPracticeCmd = vscode.commands.registerCommand('textadventure.openFieldPractice', () => openFieldPractice(context.extensionPath));
    const openBattleViewCmd = vscode.commands.registerCommand('textadventure.openBattleView', async () => {
        if (await requireModCanonicalMutationAllowed()) openBattleView(context);
    });

    campaignCombatCoordinator = new CampaignCombatSessionCoordinator(
        combatCommandPlaytestHost,
        () => getWorkspacePath(),
        context.extensionPath,
        () => openBattleView(context),
    );
    // Lets the post-commit boundary in statePatch start a story-declared
    // encounter without importing the extension entry point.
    registerStoryCombatStarter(request => {
        const ws = getWorkspacePath();
        if (ws && !areModCanonicalWritesAllowed(ws)) return { ok: false, error: 'MOD_SAFE_MODE_REQUIRED' };
        return campaignCombatCoordinator?.startFromRequest(request)
            ?? { ok: false, error: 'NO_COMBAT_COORDINATOR' };
    });
    combatCommandPlaytestHost.setSessionObserver(() => {
        void requireModCanonicalMutationAllowed(false).then(allowed => {
            if (!allowed) return;
            campaignCombatCoordinator?.observeHostSession();
            // V1-B: exactly-once apply when a campaign session reaches durable PENDING
            const st = campaignCombatCoordinator?.getState();
            if (st?.lifecycle === 'receipt_pending') {
                const ws = getWorkspacePath();
                // A battle can end by itself while a GM writes. Its outcome is on disk already and is applied once, however often this runs.
                if (ws) whenReplyIsIn(() => {
                    try {
                        applyAllPendingCombatOutcomes(ws);
                    } catch (e) {
                        console.error('[campaignCombat] apply pending failed', e);
                    }
                });
            }
        });
    });

    const startCampaignCombatDebugCmd = vscode.commands.registerCommand(
        'textadventure.startCampaignCombatDebug',
        async () => {
            if (!(await requireModCanonicalMutationAllowed())) return;
            const result = campaignCombatCoordinator?.startDebug({ mode: 'command', autoRun: true });
            if (!result?.ok) {
                void vscode.window.showErrorMessage(
                    `Campaign combat failed: ${result?.error || 'UNKNOWN'}${result?.detail ? ` (${result.detail})` : ''}`,
                );
                return;
            }
            void vscode.window.showInformationMessage(
                `Campaign combat started (${result.combatSessionId?.slice(0, 8)}…). ` +
                `Terminal outcome writes PENDING then auto-applies once to game_state ` +
                `(combatBattleHistory + optional player HP) with an APPLIED marker.`,
            );
        },
    );

    const abortCampaignCombatCmd = vscode.commands.registerCommand(
        'textadventure.abortCampaignCombat',
        () => {
            const result = campaignCombatCoordinator?.abort('user_abort');
            if (!result?.ok) {
                void vscode.window.showWarningMessage(`Abort: ${result?.error || 'failed'}`);
                return;
            }
            void vscode.window.showInformationMessage('Campaign combat aborted (non-apply closure).');
        },
    );

    const applyPendingCombatOutcomesCmd = vscode.commands.registerCommand(
        'textadventure.applyPendingCombatOutcomes',
        async () => {
            if (refusedWhileWriting()) return;
            const ws = getWorkspacePath();
            if (!ws) {
                void vscode.window.showWarningMessage('Open a workspace to apply combat outcomes.');
                return;
            }
            if (!(await requireModCanonicalMutationAllowed())) return;
            const results = applyAllPendingCombatOutcomes(ws);
            const applied = results.filter(r => r.ok && r.status === 'applied').length;
            const already = results.filter(r => r.ok && r.status === 'already_applied').length;
            const failed = results.filter(r => !r.ok).length;
            void vscode.window.showInformationMessage(
                `Combat outcomes: applied=${applied}, already=${already}, failed=${failed}`,
            );
        },
    );

    context.subscriptions.push(
        openGameCmd,
        openBattleViewCmd,
        openFieldPracticeCmd,
        startCampaignCombatDebugCmd,
        abortCampaignCombatCmd,
        applyPendingCombatOutcomesCmd,
        setOpenRouterKeyCmd,
        clearOpenRouterKeyCmd,
        setTtsApiKeyCmd,
        clearTtsApiKeyCmd,
        testLocalTtsCmd,
        startRemotePlayCmd,
        stopRemotePlayCmd,
        rotateRemotePlayTokenCmd,
        listLmModelsCmd,
        generateWorldForgeCmd,
        generateWorldMapLayoutCmd,
        generateWorldMapImageCmd,
        resetProtagonistBootstrapCmd,
        exportReplayCmd,
        promoteParlorCmd,
        runWorkspaceSanityCheckCmd,
        previewGmTurnTransactionPlanCmd,
        retryFailedTransactionsCmd,
        previewWorkspaceMigrationsCmd,
        applyVehicleStateMigrationCmd,
        restoreVehicleStateMigrationBackupCmd,
        upgradeVehicleStateForGameplaySpineCmd,
        gameplaySpineRepairVehicleCmd
    );

    context.subscriptions.push(
        vscode.workspace.onDidChangeWorkspaceFolders(sendGmStatus),
        vscode.workspace.onDidChangeConfiguration((e) => {
            if (e.affectsConfiguration('textAdventure.locale')) {
                sendLocaleBundle();
            }
            if (e.affectsConfiguration('textAdventure.antigravityRelay.enabled')) {
                const enabled = vscode.workspace.getConfiguration('textAdventure').get<boolean>('antigravityRelay.enabled', false);
                if (!enabled) {
                    clearRelayRequestForCurrentWorkspace('relay-mode-off');
                }
                sendRelayModeStatus();
            }
            if (['gmBridge.provider', 'gmBridge.command', 'grokBridge.enabled', 'antigravityRelay.enabled', 'workspaceFolder'].some(key => e.affectsConfiguration(`textAdventure.${key}`))) {
                sendGmStatus();
            }
            if (e.affectsConfiguration('textAdventure.debug.combatDevTools')) {
                // Re-broadcast so the QA lane shows/hides the authoring tools
                // immediately instead of waiting for the panel to be reopened.
                sendDebugCapabilities();
            }
        })
    );

    context.subscriptions.push(vscode.workspace.onDidGrantWorkspaceTrust(() => {
        void initializeBrowserAdventure(context);
    }));
    void initializeBrowserAdventure(context);

    // Auto check updates once a day (silent)
    const lastCheck = context.globalState.get<number>('lorerelay.lastUpdateCheck', 0);
    const now = Date.now();
    const checkInterval = 24 * 60 * 60 * 1000; // 24 hours
    if (context.extensionMode === vscode.ExtensionMode.Production && now - lastCheck > checkInterval) {
        // NOTE: lastUpdateCheck is saved *inside* checkForUpdates on success,
        // so a network failure will retry on the next VS Code startup.
        void checkForUpdates(true, context);
    }
    const qaCompletion = startLiveExtensionQa(context, deterministicWorkspaceMutationGate, async () => {
        panel?.dispose();
        await vscode.commands.executeCommand('textadventure.openGame');
    }, () => panel, modManagerHost!);
    return qaCompletion ? { qaCompletion } : undefined;
}

function getNonce(): string {
    return randomBytes(16).toString('hex');
}

function sendRelayModeStatus(): void {
    const config = vscode.workspace.getConfiguration('textAdventure');
    panel?.webview.postMessage({
        type: 'relayModeStatus',
        antigravityRelayMode: config.get<boolean>('antigravityRelay.enabled', false)
    });
}

function clearRelayRequestForCurrentWorkspace(reason: 'relay-mode-off' | 'scenario-load' | 'session-transition'): void {
    const workspacePath = getWorkspacePath();
    clearPendingAntigravityRelayRequest(workspacePath, reason);
    releaseRetainedRelayGameplayLease(undefined, workspacePath);
}

function retainRelayGameplayLease(
    workspaceKey: string,
    requestId: string,
    lease: DeterministicWorkspaceMutationLease
): void {
    const previous = retainedRelayGameplayLeases.get(workspaceKey);
    if (previous && previous.requestId !== requestId) {
        previous.lease.release();
    }
    retainedRelayGameplayLeases.set(workspaceKey, { requestId, lease });
}

function releaseRetainedRelayGameplayLease(requestId?: string, workspaceKey?: string): boolean {
    for (const [key, retained] of retainedRelayGameplayLeases) {
        if ((workspaceKey === undefined || key === workspaceKey)
            && (requestId === undefined || retained.requestId === requestId)) {
            retainedRelayGameplayLeases.delete(key);
            return retained.lease.release();
        }
    }
    return false;
}

async function handleSetAntigravityRelayMode(enabled: boolean): Promise<void> {
    const config = vscode.workspace.getConfiguration('textAdventure');
    const target = vscode.workspace.workspaceFolders?.length
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
    await config.update('antigravityRelay.enabled', enabled, target);
    if (!enabled) {
        clearRelayRequestForCurrentWorkspace('relay-mode-off');
    } else if (!getWorkspacePath()) {
        vscode.window.showWarningMessage(t('extension.error.workspaceRequired'));
    }
    sendRelayModeStatus();
}

function sendRemotePlayStatus(): void {
    if (!panel) {
        return;
    }
    panel.webview.postMessage({ type: 'remotePlayStatus', status: getRemotePlayStatus() });
}

async function handleRotateRemotePlayToken(): Promise<void> {
    const status = getRemotePlayStatus();
    if (!status.running) {
        vscode.window.showWarningMessage(t('extension.error.remotePlayNotRunning'));
        return;
    }
    try {
        rotateRemotePlayToken();
        sendRemotePlayStatus();
        const primaryUrl = getRemotePlayStatus().urls[0];
        if (primaryUrl) {
            const picked = await vscode.window.showInformationMessage(
                t('extension.info.remotePlayTokenRotated'),
                t('extension.remotePlay.copyUrl'),
                t('extension.remotePlay.openBrowser')
            );
            if (picked === t('extension.remotePlay.copyUrl')) {
                await vscode.env.clipboard.writeText(primaryUrl);
                vscode.window.showInformationMessage(t('extension.info.remotePlayUrlCopied'));
            } else if (picked === t('extension.remotePlay.openBrowser')) {
                await vscode.env.openExternal(vscode.Uri.parse(primaryUrl));
            }
        }
        void sendCurrentState(0, true);
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        vscode.window.showErrorMessage(t('extension.error.remotePlayFailed', { message }));
    }
}

async function toggleRemotePlay(start?: boolean): Promise<void> {
    const running = getRemotePlayStatus().running;
    const shouldStart = start === undefined ? !running : start;

    try {
        if (shouldStart) {
            if (!panel) {
                await vscode.commands.executeCommand('textadventure.openGame');
            }
            const status = await startRemotePlayServer();
            sendRemotePlayStatus();
            const primaryUrl = status.urls[0] || `http://127.0.0.1:${status.port}/?token=${status.token}`;
            const picked = await vscode.window.showInformationMessage(
                t('extension.info.remotePlayStarted'),
                t('extension.remotePlay.copyUrl'),
                t('extension.remotePlay.openBrowser')
            );
            if (picked === t('extension.remotePlay.copyUrl')) {
                await vscode.env.clipboard.writeText(primaryUrl);
                vscode.window.showInformationMessage(t('extension.info.remotePlayUrlCopied'));
            } else if (picked === t('extension.remotePlay.openBrowser')) {
                await vscode.env.openExternal(vscode.Uri.parse(primaryUrl));
            }
            void sendCurrentState(0, true);
        } else if (running) {
            stopRemotePlayServer();
            sendRemotePlayStatus();
            vscode.window.showInformationMessage(t('extension.info.remotePlayStopped'));
        }
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        vscode.window.showErrorMessage(t('extension.error.remotePlayFailed', { message }));
    }
}

/** Talking needs somebody to talk with: without any card yet, ask for one and go on with it. */
async function startWithCard(start: (characterId?: string) => Promise<boolean>, characterId?: string): Promise<boolean> {
    if (characterId || getCharacters().length) { return start(characterId); }
    const imported = await importTavernCard({ activate: false });
    return imported ? start(imported) : false;
}

function sendGmStatus(): void {
    panel?.webview.postMessage({ type: 'gmStatus', status: currentGmStatus() });
}

function sendLocaleBundle(): void {
    if (!panel) {
        return;
    }
    const locale = getConfiguredLocale();
    panel.title = t('webview.panel.title', undefined, locale);
    panel.webview.postMessage({
        type: 'localeBundle',
        locale,
        strings: getWebviewStrings(locale)
    });
}

async function handleLocaleChange(rawLocale: unknown): Promise<void> {
    if (typeof rawLocale !== 'string') {
        return;
    }
    const locale = normalizeLocale(rawLocale);
    const config = vscode.workspace.getConfiguration('textAdventure');
    const target = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
    await config.update('locale', locale, target);
    sendLocaleBundle();
}

export async function getOpenRouterApiKey(): Promise<string> {
    const secret = (await extensionContext?.secrets.get(OPENROUTER_SECRET_KEY))?.trim();
    if (secret) {
        return secret;
    }

    const config = vscode.workspace.getConfiguration('textAdventure');
    const legacy = config.get<string>('gmBridge.openRouter.apiKey', '').trim();
    if (legacy && extensionContext) {
        await extensionContext.secrets.store(OPENROUTER_SECRET_KEY, legacy);
        
        // Remove key from global and workspace settings
        await config.update('gmBridge.openRouter.apiKey', undefined, vscode.ConfigurationTarget.Global);
        await config.update('gmBridge.openRouter.apiKey', undefined, vscode.ConfigurationTarget.Workspace);
        
        vscode.window.showInformationMessage(t('extension.info.openRouterKeyMigrated'));
        return legacy;
    }
    return '';
}

async function setOpenRouterApiKey(context: vscode.ExtensionContext): Promise<void> {
    const key = await vscode.window.showInputBox({
        prompt: t('extension.openRouter.keyPrompt'),
        placeHolder: t('extension.openRouter.keyPlaceholder'),
        password: true,
        ignoreFocusOut: true
    });
    if (key === undefined) {
        return;
    }

    const trimmed = key.trim();
    if (!trimmed) {
        vscode.window.showWarningMessage(t('extension.warning.openRouterEmptyKey'));
        return;
    }

    await context.secrets.store(OPENROUTER_SECRET_KEY, trimmed);
    vscode.window.showInformationMessage(t('extension.info.openRouterKeySaved'));
}

async function clearOpenRouterApiKey(context: vscode.ExtensionContext): Promise<void> {
    await context.secrets.delete(OPENROUTER_SECRET_KEY);
    vscode.window.showInformationMessage(t('extension.info.openRouterKeyCleared'));
}

export async function getTtsApiKey(): Promise<string> {
    return (await extensionContext?.secrets.get(TTS_EXTERNAL_SECRET_KEY))?.trim() || '';
}

async function setTtsApiKey(context: vscode.ExtensionContext): Promise<void> {
    const key = await vscode.window.showInputBox({
        prompt: t('extension.tts.keyPrompt'),
        placeHolder: t('extension.tts.keyPlaceholder'),
        password: true,
        ignoreFocusOut: true,
    });
    if (key === undefined) { return; }
    const trimmed = key.trim();
    if (!trimmed) {
        vscode.window.showWarningMessage(t('extension.warning.ttsEmptyKey'));
        return;
    }
    await context.secrets.store(TTS_EXTERNAL_SECRET_KEY, trimmed);
    vscode.window.showInformationMessage(t('extension.info.ttsKeySaved'));
}

async function clearTtsApiKey(context: vscode.ExtensionContext): Promise<void> {
    await context.secrets.delete(TTS_EXTERNAL_SECRET_KEY);
    vscode.window.showInformationMessage(t('extension.info.ttsKeyCleared'));
}




function formatPlayerActionWithNote(playerAction: string, authorsNote?: string): string {
    const note = (authorsNote || '').trim();
    if (!note) {
        return playerAction;
    }
    return `[Author's Note: ${note}]\n${playerAction}`;
}

function currentBranchGeneration(): string {
    const workspacePath = getWorkspacePath();
    if (!workspacePath) return '';
    try {
        return loadExistingAcceptedTurnScope(workspacePath)?.timelineEpochId ?? '';
    } catch {
        return '';
    }
}

function whisperTargetCandidates(): WhisperTargetCandidate[] {
    const candidates: WhisperTargetCandidate[] = [];
    const seen = new Set<string>();
    const push = (id: string, name?: string) => {
        const trimmed = id.trim();
        if (!trimmed || seen.has(trimmed)) return;
        seen.add(trimmed);
        const label = name?.trim();
        candidates.push(label ? { id: trimmed, name: label } : { id: trimmed });
    };
    for (const id of getPartyMemberIds()) push(id, loadCharacterById(id)?.name);
    for (const [id, npc] of Object.entries(loadNpcRegistry().npcs)) push(`npc:${id}`, npc?.name);
    return candidates;
}

/**
 * プレイヤーの発言を game_state.json に即座に追記する（GM実行前）。
 * 以前は空ワークスペースの最初のターンだけ(ファイル新規作成時のみ)実行していたため、
 * 2ターン目以降のプレイヤー発言はどこにも永続化されず、Webview のローカル state
 * (vscode.setState)にしか残らない = ウィンドウ再読み込みで消える不具合になっていた。
 * Persist-Before-Narrate の原則通り、GM の応答を待たず必ずここで書き込む。
 *
 * entryId が渡された場合はそれをそのまま使う — Webview が楽観的表示に使った ID と
 * 一致させることで、後で gameStateUpdate が返ってきた際に applyGameState() の
 * 既存ID重複チェックに引っかかり、同じ発言が二重に描画されるのを防ぐ。
 */
function persistPlayerInputEntry(playerAction: string, entryId?: string, utterance?: UtteranceEnvelope): void {
    const statePath = getGameStatePath();
    if (!statePath) {
        return;
    }

    let state: Record<string, unknown>;
    if (fs.existsSync(statePath)) {
        try {
            state = JSON.parse(fs.readFileSync(statePath, 'utf-8')) as Record<string, unknown>;
        } catch (e) {
            console.error('Failed to read game_state.json before persisting player input', e);
            return;
        }
    } else {
        state = { schemaVersion: CURRENT_SCHEMA_VERSION, entries: [], options: [], status: {} };
    }

    const baseRevision = readStateRevision(state);
    const entries = Array.isArray(state.entries) ? state.entries : [];
    const decision = decideUnansweredPlayerInput(entries, {
        content: playerAction,
        utterance: utterance
            ? { scope: utterance.scope, targetId: utterance.targetId, text: utterance.text }
            : undefined,
    });
    if (!decision.append) {
        // The webview may know a whisper target only by name, so the host decides and drops the extra bubble.
        if (decision.reuseId && entryId && entryId !== decision.reuseId) {
            panel?.webview.postMessage({ type: 'playerInputReused', entryId, reuseId: decision.reuseId });
        }
        return;
    }
    const nextEntries = [...entries];
    nextEntries.push({
        id: (entryId && isValidEntryId(entryId)) ? entryId : `user-${Date.now()}`,
        role: 'user',
        sender: 'Player',
        content: playerAction,
        ...(utterance ? { utterance } : {}),
    });
    state.entries = nextEntries;

    commitGameState(state, {
        baseRevision,
        mergeProfile: 'entries-only',
    });
}

function isGameOverActive(): boolean {
    const statePath = getGameStatePath();
    if (!statePath || !fs.existsSync(statePath)) {
        return false;
    }
    try {
        const current = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
        return Boolean(current?.gameOver?.active);
    } catch {
        return false;
    }
}

let endsBeforeActiveTurn = 0;

async function handlePlayerInput(
    text: unknown,
    authorsNote?: string,
    entryId?: string,
    source?: { kind: 'quick_option'; optionIndex: number },
    presentationText?: string,
    utterance?: { scope?: unknown; targetId?: unknown }
): Promise<void> {
    if (typeof text !== 'string') {
        vscode.window.showErrorMessage(t('extension.error.invalidInput'));
        return;
    }

    let trimmed = text.trim();
    if (!trimmed) {
        vscode.window.showErrorMessage(t('extension.error.inputEmpty'));
        return;
    }

    if (trimmed.length > MAX_PLAYER_INPUT_LENGTH) {
        vscode.window.showErrorMessage(t('extension.error.inputTooLong', { max: String(MAX_PLAYER_INPUT_LENGTH) }));
        return;
    }

    if (sceneRunning()) {
        panel?.webview.postMessage({ type: 'gmEnd', success: false, failure: { kind: 'busy' } });
        return;
    }
    const workspaceKey = getWorkspacePath() ?? '__no_workspace__';
    const playerRequestId = entryId && isValidEntryId(entryId)
        ? entryId
        : `player-${Date.now()}-${randomBytes(6).toString('hex')}`;
    const acquired = deterministicWorkspaceMutationGate.acquire(
        workspaceKey,
        { actionKind: 'gameplay_request', requestId: playerRequestId }
    );
    if (acquired.status === 'busy') {
        panel?.webview.postMessage({
            type: 'playerInputBusy',
            code: acquired.code,
            requestId: playerRequestId,
            owner: acquired.owner,
        });
        // A canceled turn that is still stopping has told its end already: these are new words, and they wait.
        if (activeGameplayRequestCount > 0 && turnsEnded() !== endsBeforeActiveTurn) {
            panel?.webview.postMessage({ type: 'gmEnd', success: false, failure: { kind: 'busy' } });
        }
        return;
    }

    let retainedForRelay = false;
    clearGmFailure();
    const ended = turnsEnded();
    endsBeforeActiveTurn = ended;
    activeGameplayRequestCount += 1;
    activeGameplayMutationLease = acquired.lease;
    try {
        const result = await handleAcceptedPlayerInput(trimmed, authorsNote, entryId, source, presentationText, utterance);
        if (result?.relayRequestId) {
            retainRelayGameplayLease(workspaceKey, result.relayRequestId, acquired.lease);
            retainedForRelay = true;
        } else if (turnsEnded() === ended) {
            // Copied for a chat elsewhere, or stopped on the way: the page is still waiting.
            panel?.webview.postMessage({ type: 'gmEnd', ...turnEnd(!gmFailureWaiting()) });
        }
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        vscode.window.showErrorMessage(`LoreRelay: ${reason}`);
        noteGmFailure(getWorkspacePath() ? 'unknown' : 'folder', reason);
        panel?.webview.postMessage({ type: 'gmEnd', ...turnEnd(false) });
    } finally {
        // Dispatch normally consumes cancellation before deciding whether to
        // fall back. This is the final guard for pre-dispatch/debug exits.
        consumeGmBridgeCancellationRequest();
        activeGameplayRequestCount = Math.max(0, activeGameplayRequestCount - 1);
        if (activeGameplayMutationLease === acquired.lease) { activeGameplayMutationLease = undefined; }
        if (!retainedForRelay) {
            acquired.lease.release();
        }
    }
}

async function handleAcceptedPlayerInput(
    initialText: string,
    authorsNote?: string,
    entryId?: string,
    source?: { kind: 'quick_option'; optionIndex: number },
    presentationText?: string,
    utterance?: { scope?: unknown; targetId?: unknown }
): Promise<{ relayRequestId?: string } | undefined> {
    let trimmed = initialText;

    // This guard deliberately precedes Parlor/InWorld/provider branches.
    if (!(await requireModCanonicalMutationAllowed())) {
        noteGmFailure('blocked');
        return;
    }

    if (isParlorMode()) {
        await handleParlorPlayerInput(trimmed);
        return;
    }
    if (isInWorldMode()) {
        await handleInWorldPlayerInput(trimmed);
        return;
    }

    const diceResult = processDiceMacros(trimmed);
    trimmed = diceResult.text;
    if (!trimmed) {
        vscode.window.showErrorMessage(t('extension.error.inputEmpty'));
        noteGmFailure('blocked');
        return;
    }

    if (isGameOverActive()) {
        vscode.window.showWarningMessage(t('extension.warning.gameOverLocked'));
        noteGmFailure('blocked');
        return;
    }

    let processedAuthorsNote: string | undefined = undefined;
    if (authorsNote) {
        const trimmedNote = authorsNote.trim();
        if (trimmedNote.length > 500) {
            vscode.window.showWarningMessage(t('extension.warning.authorsNoteTooLong', { max: '500' }));
        } else if (trimmedNote.length > 0) {
            processedAuthorsNote = trimmedNote;
        }
    }

    const state = getCachedGameState();
    const availableOptions = Array.isArray(state?.options) ? state.options as string[] : [];
    const persistedPlayerText = source?.kind === 'quick_option'
        && availableOptions[source.optionIndex] === trimmed
        ? `${source.optionIndex + 1}. ${trimmed}`
        : trimmed;
    const visiblePlayerText = presentationText?.trim() || persistedPlayerText;
    const frozenUtterance = freezeUtterance({
        text: trimmed,
        scope: utterance?.scope,
        targetId: utterance?.targetId,
        speakerId: 'player',
        participantIds: getPartyMemberIds(),
        adventureGeneration: String(readStateRevision((state ?? undefined) as Record<string, unknown> | undefined)),
        branchGeneration: currentBranchGeneration(),
        whisperTargets: whisperTargetCandidates(),
    });
    if (!frozenUtterance.ok) {
        if (frozenUtterance.code !== 'empty') {
            const warningKey = frozenUtterance.code === 'whisper_target_ambiguous'
                ? 'extension.warning.whisperTargetAmbiguous'
                : frozenUtterance.code === 'whisper_target_unknown'
                    ? 'extension.warning.whisperTargetUnknown'
                    : 'extension.warning.whisperNeedsTarget';
            vscode.window.showWarningMessage(t(warningKey));
            panel?.webview.postMessage({
                type: 'utteranceRejected',
                text: trimmed,
                authorsNote: processedAuthorsNote ?? '',
                utteranceScope: 'whisper',
                utteranceTarget: typeof utterance?.targetId === 'string' ? utterance.targetId : '',
            });
        }
        return;
    }
    const utteranceEnvelope = frozenUtterance.envelope;
    const persistedContent = utteranceEnvelope.scope === 'public'
        ? visiblePlayerText
        : publicUtteranceContent(utteranceEnvelope, visiblePlayerText);
    persistPlayerInputEntry(persistedContent, entryId, utteranceEnvelope.scope === 'public' ? undefined : utteranceEnvelope);
    const config = vscode.workspace.getConfiguration('textAdventure');
    const relayMode = config.get<boolean>('antigravityRelay.enabled', false);
    const route = await routeGameplayInput(
        { playerAction: trimmed, presentationOptions: availableOptions, relayEnabled: relayMode },
        {
            tryDebugFastPath: (playerAction, presentationOptions) =>
                tryExecuteDebugScenarioCommand(playerAction, presentationOptions),
            dispatchRelay: async (playerAction) => {
                const workspacePath = getWorkspacePath();
                if (!workspacePath) {
                    throw new Error(t('extension.error.workspaceRequired'));
                }
                const relayAction = utteranceEnvelope.scope === 'public'
                    ? playerAction
                    : gmActionFromUtterance({
                        playerAction,
                        envelope: resendUtterance(utteranceEnvelope, { scope: 'public' }),
                        authorsNote: processedAuthorsNote,
                    });
                const breakdown = buildGmPromptBreakdown(relayAction);
                noteFightAsked();
                const history = getGameEntryHistory();
                const createdAt = new Date().toISOString();
                const turnIndex = history.filter(e => e.role === 'gm').length + 1;
                const workspaceIdentity = path.resolve(workspacePath);
                try {
                    ensureAcceptedTurnScope(workspacePath);
                } catch (e) {
                    const reason = e instanceof Error ? e.message : String(e);
                    getGmBridgeOutputChannel().appendLine(`[Antigravity Relay] Failed to initialize accepted-turn scope: ${reason}`);
                    throw new Error(`LoreRelay Antigravity Relay could not start: ${reason}`);
                }
                const requestId = buildAntigravityRelayRequestId({
                    workspacePath,
                    playerAction: relayAction,
                    createdAt,
                    turnIndex,
                });
                const payload = buildAntigravityRelayPayload(relayAction, breakdown, availableOptions, {
                    requestId,
                    createdAt,
                    targetOutput: ANTIGRAVITY_RELAY_EXPECTED_OUTPUT,
                    workspacePath,
                    workspaceIdentity,
                });
                const request = buildAntigravityRelayRequest({
                    requestId,
                    createdAt,
                    workspacePath,
                    workspaceIdentity,
                    playerAction: relayAction,
                    minimalContext: { promptContext: breakdown },
                    availableOptions,
                });
                writeJsonAtomic(getAntigravityRelayRequestPath(workspacePath), request);
                await vscode.env.clipboard.writeText(JSON.stringify(payload, null, 2));
                vscode.window.showInformationMessage(t('webview.relay.banner.active'));
                panel?.webview.postMessage({ type: 'relayWaitingStateStart' });
                return requestId;
            },
            dispatchGm: async (playerAction) => {
                if (consumeGmBridgeCancellationRequest()) {
                    return;
                }
                let actionForGm = playerAction;
                if (typeof utteranceEnvelope === 'undefined' || utteranceEnvelope.scope === 'public') {
                    actionForGm = await interceptPlayerAction(playerAction);
                    actionForGm = formatPlayerActionWithNote(actionForGm, processedAuthorsNote);
                } else {
                    const plan = companionDispatchPlan(utteranceEnvelope, getPartyMemberIds());
                    if (!plan.skip) {
                        actionForGm = await interceptPlayerAction(playerAction, { audienceIds: plan.audienceIds });
                    }
                    actionForGm = gmActionFromUtterance({
                        playerAction,
                        envelope: resendUtterance(utteranceEnvelope, { scope: 'public' }),
                        authorsNote: processedAuthorsNote,
                        companionAction: actionForGm,
                    });
                }
                if (consumeGmBridgeCancellationRequest()) {
                    return;
                }
                const provider = getGmProvider();
                if (provider === 'clipboard') {
                    await fallbackToClipboard(actionForGm, provider);
                    return;
                }

                const turnBefore = latestGmTurnId();
                const ok = await invokeGmBridge(actionForGm, diceResult.ledger);
                sendGmStatus();
                if (!ok) {
                    if (consumeGmBridgeCancellationRequest()) {
                        return;
                    }
                    await fallbackToClipboard(actionForGm, provider);
                    return;
                }
                const commitInterval = config.get<number>('gitAutoCommitInterval') ?? 0;
                const turn = commitInterval > 0 ? await waitForSavedTurn(turnBefore) : undefined;
                if (turn && turn.index % commitInterval === 0) {
                    await commitTurn(turn.index, turn.id);
                }
                generateOocCommentary().catch(console.error);
            },
        }
    );
    if (route.kind === 'relay') {
        return { relayRequestId: route.value };
    }
    if (route.kind === 'debug_fast_path') {
        panel?.webview.postMessage({ type: 'gmEnd', ...turnEnd(true) });
    }
}

async function handleRequestForceSpeak(): Promise<void> {
    const chars = getCharacters();
    if (chars.length === 0) {
        vscode.window.showWarningMessage('No characters available to speak.');
        return;
    }
    const names = chars.map(c => c.name).filter(Boolean);
    const picked = await vscode.window.showQuickPick(names, {
        placeHolder: 'Select a character to force them to speak next'
    });
    if (picked) {
        await handlePlayerInput(`System: Force ${picked} to speak next.`, undefined);
    }
}

async function handleRequestMermaid(target: string): Promise<void> {
    const promptMap: Record<string, string> = {
        questFlow: 'System: Render the current main quest and sub-quests flow using a Mermaid flowchart (e.g. `graph TD`). Include states like active, completed, or failed.',
        relations: 'System: Render the relationship graph of the protagonist and known NPCs using a Mermaid graph (e.g. `graph LR`). Include edge labels for relationship types.'
    };
    const req = promptMap[target] || `System: Render ${target} using Mermaid.js syntax.`;
    await handlePlayerInput(req, undefined);
}

async function handleExportHtml(): Promise<void> {
    const uri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file('saga_archive.html'),
        filters: { 'HTML Files': ['html'] }
    });
    if (uri) {
        await exportSagaToHtml(uri);
    }
}

async function handleExportReplay(raw: unknown): Promise<void> {
    const msg = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const format = msg.format === 'html' ? 'html' : 'markdown';
    const result = await exportReplayToWorkspace({
        format,
        includeImages: msg.includeImages !== false,
        includeGm: msg.includeGm !== false,
        includeDice: msg.includeDice === true,
        title: typeof msg.title === 'string' ? msg.title : undefined
    });
    if (panel) {
        panel.webview.postMessage({ type: 'replayExportResult', ...result });
    }
    if (result.ok && result.path) {
        const open = await vscode.window.showInformationMessage(
            result.message ?? t('extension.info.replayExported', { path: result.path }),
            t('extension.button.replayOpen')
        );
        if (open === t('extension.button.replayOpen')) {
            await openReplayExport(result.path);
        }
    } else if (!result.ok && result.message) {
        vscode.window.showWarningMessage(result.message);
    }
}

async function sendChronicle(): Promise<void> {
    if (!panel) {
        return;
    }
    const ws = getWorkspacePath();
    if (!ws) {
        panel.webview.postMessage({ type: 'chronicleData', chapters: [] });
        return;
    }
    const chapters = buildChronicleForWorkspace(ws);
    panel.webview.postMessage({ type: 'chronicleData', chapters });
}

function startWatchingGameState() {
    const statePath = getGameStatePath();
    if (!statePath) { return; }

    startGameStateWatcher();

    if (bgmWatcher) { bgmWatcher.dispose(); }
    if (sfxWatcher) { sfxWatcher.dispose(); }
    const watchers = startMediaManifestWatchers();
    bgmWatcher = watchers.bgmWatcher;
    sfxWatcher = watchers.sfxWatcher;
}



async function importStLorebook() {
    const ws = getWorkspacePath();
    if (!ws) {
        vscode.window.showWarningMessage(t('extension.error.workspaceRequired'));
        return;
    }
    const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: { 'JSON': ['json'] },
        title: t('extension.st.importLorebookTitle')
    });
    if (!picked?.length) {
        return;
    }
    try {
        const { found, added, newIds } = addWorldInfoFile(picked[0].fsPath);
        if (found === 0) {
            vscode.window.showWarningMessage(t('extension.st.importLorebookEmpty'));
            return;
        }
        sendLorebookList(newIds);
        vscode.window.showInformationMessage(t('extension.st.importLorebookDone', { count: String(added) }));
    } catch (error) {
        console.error('[LoreRelay] World Info import failed:', error);
        vscode.window.showErrorMessage(t('extension.st.importLorebookFailed'));
    }
}

function sendLorebookList(addedIds?: string[]): void {
    if (!panel) {
        return;
    }
    const data = loadLorebookForUi();
    panel.webview.postMessage({
        type: 'lorebookList',
        sourceFile: data.sourceFile,
        writeFile: data.writeFile,
        entries: data.entries,
        addedIds
    });
}

function sendMemoryStatus(): void {
    if (!panel) {
        return;
    }
    panel.webview.postMessage({ type: 'memoryStatus', status: getMemoryStatus() });
}

function sendScenarioDirector(): void {
    pushScenarioDirectorToWebview();
}

function sendPartyDirector(): void {
    pushPartyDirectorToWebview();
}

function sendWorldView(): void {
    pushWorldViewToWebview(getCurrentLocationIdForWorldView());
}

function handleSetSettlementViewLayer(layerId: unknown): void {
    if (typeof layerId === 'string') {
        setPreferredSettlementLayer(layerId);
    }
    pushWorldViewToWebview(getCurrentLocationIdForWorldView());
}

function handleSetWorldSettlementFocus(locationId: unknown): void {
    setWorldSettlementFocus(locationId);
}

function handleClearWorldSettlementFocus(): void {
    clearWorldSettlementFocus();
}

/** World Observatory: advance the world one tick without a player turn (watch/advance mode). */
function handleObserverWorldTick(mode: 'watch' | 'advance'): void {
    runObserverWorldTick(mode);
    pushWorldViewToWebview(getCurrentLocationIdForWorldView());
}


async function handleGenerateWorldForge(
    seed: string,
    theme: string,
    regionCount: number,
    factionCount: number,
    npcCount: number
): Promise<void> {
    const safeSeed = normalizeWorldForgeSeed(seed);
    const safeTheme = normalizeWorldForgeTheme(theme);
    if (!safeSeed || !isValidEventId(safeSeed)) {
        vscode.window.showWarningMessage('World Forge: Valid seed is required.');
        return;
    }
    const safeRegionCount = clampWorldGenCount(regionCount, 3, 12, 5);
    const safeFactionCount = clampWorldGenCount(factionCount, 2, 6, 3);
    const safeNpcCount = clampWorldGenCount(npcCount, 2, 20, 6);

    const isOverwrite = worldForgeFileExists();
    if (isOverwrite) {
        const answer = await vscode.window.showWarningMessage(
            'world_forge.json already exists. Overwrite it? (A .bak backup will be created.)',
            { modal: true },
            'Overwrite',
            'Cancel'
        );
        if (answer !== 'Overwrite') { return; }
    }

    panel?.webview.postMessage({ type: 'worldGenStart' });

    const result = await generateAndSaveWorldForge(
        {
            worldSeed: safeSeed,
            theme: safeTheme,
            regionCount: safeRegionCount,
            factionCount: safeFactionCount,
            npcCount: safeNpcCount
        },
        { createBackup: true }
    );

    if (!result.success) {
        panel?.webview.postMessage({ type: 'worldGenEnd', success: false });
        vscode.window.showErrorMessage(`World Forge generation failed: ${result.error ?? 'unknown error'}`);
        return;
    }

    if (result.warnings.length > 0) {
        console.warn('[generateWorldForge] warnings:', result.warnings);
    }

    const forge = loadWorldForge();
    if (forge) {
        bootstrapNpcRegistryFromForge(forge, { createBackup: true, overwrite: isOverwrite });
        resetWorldStateFromForge(forge, isOverwrite);
        saveGameRules({ enableWorldForge: true, enableNpcRegistry: true });
        sendGameRules();
    }

    panel?.webview.postMessage({ type: 'worldGenEnd', success: true });
    pushWorldViewToWebview();

    vscode.window.showInformationMessage(
        `World "${forge?.meta.worldName ?? safeSeed}" generated! (${forge?.geography.regions.length ?? 0} regions, ${forge?.factions.length ?? 0} factions, ${forge?.initialNpcs.length ?? 0} NPCs)`
    );
}

function createFreshWorldGenesisSeed(): string {
    return createWorldGenesisSeed(Date.now(), randomBytes(6).toString('hex'));
}

let worldGenesisPresetSaving = false;
async function saveWorldGenesisUserPreset(raw: Record<string, unknown>): Promise<void> {
    if (!extensionContext || worldGenesisPresetSaving) return;
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 80) : '';
    const normalized = normalizeWorldGenesisInput({ ...raw, seed: 'user-preset' }, getDefaultGeneratorInput());
    if (!name || !normalized.ok) { panel?.webview.postMessage({ type: 'worldGenesisError', reason: 'invalid-settings' }); return; }
    worldGenesisPresetSaving = true;
    try {
        const saved = extensionContext.globalState.get<Array<{ name: string; draft: WorldGenesisDraft }>>('worldGenesis.userPresets.v1', []);
        const presets = saved.filter(p => p && typeof p.name === 'string' && p.name !== name);
        if (presets.length >= 20) { panel?.webview.postMessage({ type: 'worldGenesisError', reason: 'preset-limit' }); return; }
        const input = normalized.input;
        presets.push({ name, draft: { presetId: input.presetId, presetVersion: input.presetVersion, regionCount: input.regionCount, factionCount: input.factionCount, npcCount: input.npcCount, connectionDensity: input.connectionDensity, experience: input.experience } });
        await extensionContext.globalState.update('worldGenesis.userPresets.v1', presets);
        panel?.webview.postMessage({ type: 'worldGenesisUserPresets', presets, saved: true });
    } catch {
        panel?.webview.postMessage({ type: 'worldGenesisError', reason: 'preset-save-failed' });
    } finally { worldGenesisPresetSaving = false; }
}

function sendWorldGenesisSetup(): void {
    if (!panel) { return; }
    worldGenesisPreviewSession = undefined;
    const prefill = buildWorldGenesisPrefill(
        loadWorldForge(),
        getDefaultGeneratorInput(),
        createFreshWorldGenesisSeed()
    );
    if (!prefill.experience) prefill.experience = {
        version: 1,
        locale: getConfiguredLocale(),
        features: Object.fromEntries(WORLD_GENESIS_FEATURES.map(key => [key, ['commerce', 'reputation', 'encounters', 'relationships'].includes(key)])) as NonNullable<typeof prefill.experience>['features'],
    };
    panel.webview.postMessage({
        type: 'worldGenesisSetup',
        userPresets: extensionContext?.globalState.get('worldGenesis.userPresets.v1', []) || [],
        currentOverview: loadWorldForge() ? { worldName: loadWorldForge()!.meta.worldName, ...worldGenesisOverview(loadWorldForge()!) } : undefined,
        presets: getPublishedWorldGenesisPresets().map(preset => ({
            presetId: preset.presetId,
            presetVersion: preset.presetVersion,
            labelKey: `webview.worldGenesis.preset.${preset.presetId}.label`,
            descriptionKey: `webview.worldGenesis.preset.${preset.presetId}.description`,
            fallbackLabel: preset.label,
        })),
        prefill,
    });
}

async function handlePreviewWorldGenesis(raw: Record<string, unknown>, reroll: boolean): Promise<void> {
    if (!panel) { return; }
    if (worldGenesisApplyInProgress) {
        panel.webview.postMessage({ type: 'worldGenesisError', reason: 'apply-in-progress' });
        return;
    }
    const draft: WorldGenesisDraft = reroll
        ? { ...raw, seed: createFreshWorldGenesisSeed() }
        : raw;
    const normalized = normalizeWorldGenesisInput(draft, getDefaultGeneratorInput());
    if (!normalized.ok) {
        worldGenesisPreviewSession = undefined;
        panel.webview.postMessage({ type: 'worldGenesisError', reason: normalized.reason });
        return;
    }
    try {
        worldGenesisPreviewSession = previewWorldGenesis(normalized.input);
        panel.webview.postMessage({
            type: 'worldGenesisPreview',
            input: {
                presetId: normalized.input.presetId,
                presetVersion: normalized.input.presetVersion,
                seed: normalized.input.worldSeed,
                regionCount: normalized.input.regionCount,
                factionCount: normalized.input.factionCount,
                npcCount: normalized.input.npcCount,
                connectionDensity: normalized.input.connectionDensity,
                experience: normalized.input.experience,
            },
            summary: worldGenesisPreviewSession.summary,
        });
    } catch (error) {
        console.error('[worldGenesis] preview failed', error);
        worldGenesisPreviewSession = undefined;
        panel.webview.postMessage({ type: 'worldGenesisError', reason: 'preview-failed' });
    }
}

async function handleApplyWorldGenesis(raw: Record<string, unknown>): Promise<void> {
    if (!panel) { return; }
    if (worldGenesisApplyInProgress) {
        panel.webview.postMessage({ type: 'worldGenesisError', reason: 'apply-in-progress' });
        return;
    }
    const normalized = normalizeWorldGenesisInput(raw, getDefaultGeneratorInput());
    if (!normalized.ok) {
        panel.webview.postMessage({ type: 'worldGenesisError', reason: normalized.reason });
        return;
    }

    const playStyle = asChosenPlayStyle(raw.playStyle);
    if (playStyleHeld(playStyle, battleRunning())) {
        refusePlayStyle();
        panel.webview.postMessage({ type: 'worldGenesisError', reason: 'fight-in-progress' });
        return;
    }

    let rollback: (() => void) | undefined;
    const restore = () => {
        try { rollback?.(); }
        finally {
            clearWorldForgeCache(); clearNpcRegistryCache(); clearWorldStateCache(); clearGameRulesCache();
        }
        rollback = undefined;
    };
    worldGenesisApplyInProgress = true;
    panel.webview.postMessage({ type: 'worldGenesisApplyStart' });
    try {
        const result = await applyWorldGenesisPreview(
            normalized.input,
            worldGenesisPreviewSession,
            {
                hasExistingCampaign: () => {
                    const gameStatePath = getGameStatePath();
                    const workspacePath = getWorkspacePath();
                    const worldStatePath = workspacePath ? path.join(workspacePath, 'world_state.json') : undefined;
                    return worldForgeFileExists()
                        || Boolean(gameStatePath && fs.existsSync(gameStatePath))
                        || Boolean(worldStatePath && fs.existsSync(worldStatePath));
                },
                confirmOverwrite: async () => {
                    const confirmLabel = t('extension.worldGenesis.overwriteConfirmAction');
                    const answer = await vscode.window.showWarningMessage(
                        t('extension.worldGenesis.overwriteConfirm'),
                        { modal: true },
                        confirmLabel
                    );
                    return answer === confirmLabel;
                },
                save: (input, expectedCanonicalContent) => {
                    const workspace = getWorkspacePath();
                    if (!workspace) throw new Error('No workspace open');
                    rollback = captureWorldGenesisRollback(workspace);
                    return generateAndSaveWorldForge(input, { createBackup: true, expectedCanonicalContent });
                },
                loadSavedForge: () => loadWorldForge(),
                onApplied: async (forge, isOverwrite) => {
                    bootstrapNpcRegistryFromForge(forge, { createBackup: true, overwrite: isOverwrite });
                    resetWorldStateFromForge(forge, isOverwrite);
                    if (!saveGameRules({ ...worldGenesisRules(normalized.input.experience), ...newAdventureRules(playStyle, raw.stats) })) throw new Error('World rules could not be saved');
                },
            }
        );

        if (result.status === 'canceled') {
            panel.webview.postMessage({ type: 'worldGenesisApplyEnd', status: 'canceled' });
            return;
        }
        if (result.status === 'failed') {
            restore();
            console.error('[worldGenesis] apply failed:', result.error);
            panel.webview.postMessage({ type: 'worldGenesisApplyEnd', status: 'failed', reason: result.error });
            vscode.window.showErrorMessage(t('extension.worldGenesis.applyFailed'));
            return;
        }

        rollback = undefined; // All four stores committed; UI refresh cannot undo adoption.
        sendGameRules();
        await sendUiState(0, true);
        pushWorldViewToWebview();
        if (result.warnings.length > 0) {
            console.warn('[worldGenesis] generation warnings:', result.warnings);
        }
        worldGenesisPreviewSession = undefined;
        panel.webview.postMessage({
            type: 'worldGenesisApplyEnd',
            status: 'applied',
            worldName: result.forge.meta.worldName,
        });
        vscode.window.showInformationMessage(t('extension.worldGenesis.applied', {
            worldName: result.forge.meta.worldName,
            regionCount: result.forge.geography.regions.length,
            factionCount: result.forge.factions.length,
            npcCount: result.forge.initialNpcs.length,
        }));
    } catch (error) {
        try { restore(); } catch (restoreError) {
            console.error('[worldGenesis] rollback failed', restoreError);
            vscode.window.showErrorMessage(String(restoreError));
        }
        console.error('[worldGenesis] apply failed', error);
        panel?.webview.postMessage({ type: 'worldGenesisApplyEnd', status: 'failed' });
        vscode.window.showErrorMessage(t('extension.worldGenesis.applyFailed'));
    } finally {
        worldGenesisApplyInProgress = false;
    }
}

function requireWorldForgePath(): string | undefined {
    if (!isWorldForgeEnabled()) {
        vscode.window.showErrorMessage('World Forge not enabled or missing world_forge.json.');
        return undefined;
    }
    const wsPath = getWorkspacePath();
    const forgePath = wsPath ? resolveValidatedForgePath(wsPath) : undefined;
    if (!forgePath) {
        vscode.window.showErrorMessage('world_forge.json not found in workspace root.');
        return undefined;
    }
    return forgePath;
}

async function handleGenerateWorldMapLayout(): Promise<void> {
    const forgePath = requireWorldForgePath();
    if (!forgePath) {
        return;
    }
    if (isCartographyGenerationBusy()) {
        vscode.window.showWarningMessage('World map generation is already running.');
        return;
    }
    const ok = await runCartographyLayoutGeneration(forgePath);
    if (ok) {
        pushWorldViewToWebview(getCurrentLocationIdForWorldView());
        const layoutPath = resolveWorldMapLayoutPath();
        const reveal = t('extension.worldMap.revealFile');
        const choice = await vscode.window.showInformationMessage(
            t('extension.info.worldMapLayoutSaved', { path: layoutPath || 'world_map.layout.png' }),
            reveal
        );
        if (choice === reveal && layoutPath) {
            void vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(layoutPath));
        }
    }
}

async function pickWorldMapStyle(): Promise<WorldMapStylePick | undefined> {
    const styles = listWorldMapStylePicks();
    const workspace = getWorkspacePath();
    const selected = workspace ? loadImageGenConfig(workspace) : undefined;
    if (selected?.checkpoint && ['map-sdxl-canny', 'map-sdxl-direct'].includes(selected.cartographyTemplateId)) {
        styles.unshift({ id: 'configured-map-model', label: t('extension.worldMap.configuredModel'), description: selected.checkpoint,
            detail: selected.cartographyTemplateId, path: 'comfy',
            profileId: selected.cartographyTemplateId === 'map-sdxl-direct' ? 'm1-cartography-sdxl-direct-guard' : 'm1-cartography-sdxl-canny-guard',
            promptMode: selected.mode as WorldMapStylePick['promptMode'] });
    }
    const picked = await vscode.window.showQuickPick(
        styles.map((style) => ({
            label: style.label,
            description: style.description,
            detail: style.detail,
            style,
        })),
        {
            title: t('extension.worldMap.pickProfileTitle'),
            placeHolder: t('extension.worldMap.pickProfilePlaceholder'),
            ignoreFocusOut: true,
        }
    );
    return picked?.style;
}

async function exportCartographyPromptForExternal(
    forgePath: string,
    destination: WorldMapExternalDestination
): Promise<void> {
    const forge = loadWorldForge();
    if (!forge) {
        vscode.window.showErrorMessage('World Forge not enabled or missing world_forge.json.');
        return;
    }
    let layoutPath = resolveWorldMapLayoutPath();
    if (!layoutPath || !fs.existsSync(layoutPath)) {
        const laidOut = await runCartographyLayoutGeneration(forgePath);
        if (!laidOut) {
            return;
        }
        layoutPath = resolveWorldMapLayoutPath();
    }
    if (!layoutPath || !fs.existsSync(layoutPath)) {
        vscode.window.showErrorMessage(t('extension.error.worldMapLayoutFailed'));
        return;
    }
    const prompt = buildExternalCartographyPrompt(forge, destination);
    const workspace = getWorkspacePath();
    if (workspace) {
        fs.writeFileSync(path.join(workspace, 'world_map.prompt.txt'), `${prompt}\n`, 'utf8');
    }
    await vscode.env.clipboard.writeText(prompt);
    pushWorldViewToWebview(getCurrentLocationIdForWorldView());
    const reveal = t('extension.worldMap.revealFile');
    const openImage = t('extension.worldMap.openLayoutImage');
    const importImage = t('extension.worldMap.importImage');
    const choice = await vscode.window.showInformationMessage(
        t('extension.info.worldMapExternalCopied', { destination, path: layoutPath }),
        reveal,
        openImage,
        importImage
    );
    if (choice === reveal) {
        void vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(layoutPath));
    } else if (choice === openImage) {
        void vscode.commands.executeCommand('vscode.open', vscode.Uri.file(layoutPath));
    } else if (choice === importImage) {
        await dispatchGateCheckedWebviewMessage({ type: 'worldMapAsset', action: 'import' });
    }
}

async function handleGenerateWorldMapImage(): Promise<void> {
    const forgePath = requireWorldForgePath();
    if (!forgePath) {
        return;
    }
    if (isCartographyGenerationBusy()) {
        vscode.window.showWarningMessage('World map generation is already running.');
        return;
    }
    const style = await pickWorldMapStyle();
    if (!style) {
        return;
    }
    if (style.path === 'external' && style.destination) {
        await exportCartographyPromptForExternal(forgePath, style.destination);
        return;
    }
    if (!style.profileId || !style.promptMode) {
        return;
    }
    const ok = await runCartographyGeneration(forgePath, style.profileId, style.promptMode);
    if (ok) {
        pushWorldViewToWebview(getCurrentLocationIdForWorldView());
        const imagePath = resolveWorldMapImagePath();
        vscode.window.showInformationMessage(
            t('extension.info.worldMapImageSaved', { path: imagePath || 'world_map.png' })
        );
    } else {
        vscode.window.showErrorMessage('World map generation failed. See LoreRelay: Cartography output.');
    }
}

async function handleGenerateLocationImage(locationId: string): Promise<void> {
    const trimmed = locationId.trim();
    if (!trimmed || !isValidEventId(trimmed)) {
        vscode.window.showWarningMessage('World Forge: Valid location ID is required.');
        return;
    }
    const forge = loadWorldForge();
    if (!forge) {
        vscode.window.showErrorMessage('World Forge not enabled or missing world_forge.json.');
        return;
    }
    const worldState = isWorldStateEnabled() ? loadWorldState() : undefined;
    const prompt = buildLocationImagePrompt(forge, trimmed, worldState);
    if (!prompt) {
        vscode.window.showErrorMessage(`Could not build image prompt for location: ${trimmed}`);
        return;
    }
    panel?.webview.postMessage({ type: 'locationImageGenStart', locationId: trimmed });
    const mode = getResolvedImageMode();
    const queued = enqueueImageGeneration(prompt, mode, `loc:${trimmed}`);
    if (queued) {
        vscode.window.showInformationMessage(`Queued image generation for ${trimmed}.`);
    } else {
        panel?.webview.postMessage({ type: 'locationImageGenEnd', success: false, locationId: trimmed });
        vscode.window.showWarningMessage('Image generation already queued or busy.');
    }
}

async function handleSavePartyDirector(raw: unknown): Promise<void> {
    const result = savePartyDirectorFromUi(raw);
    if (!panel) {
        return;
    }
    if (result.ok) {
        panel.webview.postMessage({ type: 'partyDirectorSaved', path: result.path });
        vscode.window.showInformationMessage(
            t('extension.info.partyDirectorSaved', { path: result.path || 'party_director.json' })
        );
    } else {
        vscode.window.showErrorMessage(
            t('extension.error.partyDirectorSaveFailed', { detail: result.error || 'unknown' })
        );
    }
}

async function handleCopyRemotePlayUrl(url: unknown, role?: unknown): Promise<void> {
    const text = typeof url === 'string' ? url.trim() : '';
    if (!text) {
        return;
    }
    await vscode.env.clipboard.writeText(text);
    const key = role === 'spectator'
        ? 'extension.info.remotePlaySpectatorUrlCopied'
        : 'extension.info.remotePlayUrlCopied';
    vscode.window.showInformationMessage(t(key));
}

async function handleSearchMemory(hint: unknown): Promise<void> {
    const text = typeof hint === 'string' ? hint.trim() : '';
    const matches = searchMemoryPreview(text, 10);
    panel?.webview.postMessage({ type: 'memorySearchResult', matches, hint: text });
}

async function handleSetMemoryBackend(backend: unknown): Promise<void> {
    try {
        await setMemoryBackend(String(backend || 'auto'));
        sendMemoryStatus();
        vscode.window.showInformationMessage(t('extension.info.memoryBackendSet', { backend: String(backend) }));
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        vscode.window.showErrorMessage(t('extension.error.memoryBackendFailed', { message }));
    }
}

async function handleRebuildMemoryIndex(): Promise<void> {
    try {
        await rebuildMemoryIndex();
        sendMemoryStatus();
        vscode.window.showInformationMessage(t('extension.info.memoryRebuilt'));
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        vscode.window.showErrorMessage(t('extension.error.memoryRebuildFailed', { message }));
    }
}

async function handleSaveLorebook(rawEntries: unknown): Promise<void> {
    const entries = Array.isArray(rawEntries) ? rawEntries : [];
    const result = saveLorebookFromUi(entries);
    if (!result.ok) {
        const detail = (result.errors || []).join('; ');
        vscode.window.showErrorMessage(t('extension.error.lorebookSaveFailed', { detail }));
        panel?.webview.postMessage({ type: 'lorebookSaveResult', ok: false, errors: result.errors || [] });
        return;
    }
    void runSkillScript('memory_bank.py', ['--rebuild', '--backend', getMemoryBackendSetting()]);
    sendLorebookList();
    panel?.webview.postMessage({ type: 'lorebookSaveResult', ok: true, path: result.path });
    vscode.window.showInformationMessage(t('extension.info.lorebookSaved', { path: result.path || 'lorebook.json' }));
}

function sendGameRules(): void {
    if (!panel) return;
    const rules = loadGameRules();
    const eventCatalog = getEventManagementCatalog();
    panel.webview.postMessage({ type: 'gameRules', rules, eventCatalog,
        playStyle: { shown: shownPlayStyle(rules), before: shownPlayStyle({ ...rules, playStyle: 'unset' }), stats: statsInPlay(rules.heroStats, rules.techniqueLimitsOff === true) },
        pacingPresets: Object.fromEntries((['stable', 'changing', 'demanding'] as const).map(id => [id, worldPacingPreset(id)])) });
}

function isDebugTraceVisible(): boolean {
    const wsPath = getWorkspacePath();
    const debugScenarioActive = wsPath ? isActiveDebugScenario(wsPath) : false;
    return isBulkWorldSimDebugEnabled() || debugScenarioActive;
}

/**
 * Combat authoring tools (Combat Lab, Ability Workshop, Combat Loadout) are
 * developer sandboxes, not gameplay. They stay out of the player's Adventure
 * Status pane unless explicitly opted in, and are independent of the debug
 * trace/scenario visibility above.
 */
function isCombatDevToolsEnabled(): boolean {
    return vscode.workspace.getConfiguration('textAdventure.debug').get<boolean>('combatDevTools') === true;
}

function sendDebugTraceUpdate(): void {
    if (!panel || !isDebugTraceVisible()) {
        return;
    }
    panel.webview.postMessage(buildDebugTraceUpdateMessage());
}

function syncDebugTraceLiveRun(): void {
    const wsPath = getWorkspacePath();
    const debugScenarioActive = wsPath ? isActiveDebugScenario(wsPath) : false;
    if (!debugScenarioActive) {
        clearDebugTraceLiveRun();
        return;
    }
    const state = loadWorldState();
    ensureDebugTraceLiveRun(state?.worldTurn ?? 0);
}

function sendDebugCapabilities(): void {
    if (!panel) { return; }
    syncDebugTraceLiveRun();
    const wsPath = getWorkspacePath();
    const debugScenarioActive = wsPath ? isActiveDebugScenario(wsPath) : false;
    const rules = loadGameRules();
    const showDebugConsole = isDebugTraceVisible();
    const forge = loadWorldForge();
    const rawDoc = loadWorldForgeDocument();
    const commerce = forge && rawDoc ? resolveCommerceForge(forge, rawDoc) : undefined;
    const marketLocations = forge && commerce
        ? commerce.markets.map((m) => {
            const loc = forge.geography.locations.find((l) => l.id === m.locationId);
            return { id: m.locationId, name: loc?.name ?? m.locationId };
        })
        : [];
    const marketCommodities = commerce
        ? commerce.commodities.map((c) => ({ id: c.id, name: c.name }))
        : [];
    panel.webview.postMessage({
        type: 'debugCapabilities',
        bulkWorldSim: showDebugConsole,
        bulkWorldSimMaxSteps: getBulkWorldSimMaxSteps(),
        debugScenarioActive,
        showDebugConsole,
        combatDevTools: isCombatDevToolsEnabled(),
        enableCommerce: rules.enableCommerce === true,
        livingWorldMarketDebug: showDebugConsole && rules.enableCommerce === true && marketLocations.length > 0,
        marketLocations,
        marketCommodities,
    });
    sendDebugTraceUpdate();
}

const battleRunning = (): boolean => campaignCombatCoordinator?.getState().lifecycle === 'running';

function refusePlayStyle(): void {
    const reason = t('webview.playStyle.inFight');
    panel?.webview.postMessage({ type: 'playStyleRefused', reason });
    void vscode.window.showWarningMessage(reason);
}

function refuseHeroStats(): void {
    const reason = t('webview.stats.inFight');
    panel?.webview.postMessage({ type: 'heroStatsRefused', reason });
    void vscode.window.showWarningMessage(reason);
}

function handleNewAdventurePlayStyle(style: unknown, choice: PlayStyleChoice): void {
    if (!beginWithPlayStyle(asChosenPlayStyle(style), choice, battleRunning())) refusePlayStyle();
    sendGameRules();
}

async function handleUpdateGameRules(raw: unknown): Promise<void> {
    if (!raw || typeof raw !== 'object') return;
    const { playStyle, heroStats, ...others } = raw as Partial<GameRules>;
    const held = playStyle !== undefined && playStyleHeld(playStyle, battleRunning()), statsHeld = heroStats !== undefined && heroStatsHeld(heroStats);
    saveGameRules({ ...others, ...(playStyle === undefined || held ? {} : { playStyle }), ...(heroStats === undefined || statsHeld ? {} : { heroStats: heroStatsToSave(heroStats) }) });
    if (held) refusePlayStyle();
    if (statsHeld) refuseHeroStats();
    clearCampaignKitCache();
    clearDiscoveryLedgerCache();
    sendGameRules();
}

async function handleSetEventExcluded(eventId: string, excluded: boolean): Promise<void> {
    if (typeof eventId !== 'string' || typeof excluded !== 'boolean') return;
    
    const parts = eventId.split(':');
    if (parts.length !== 2) return;
    const [ns, id] = parts;
    
    let valid = false;
    if (ns === 'domain') {
        valid = id !== 'domain_quiet_month' && isValidDomainEventId(id);
    } else if (ns === 'guild') {
        valid = id !== 'guild_quiet_week' && isValidGuildEventId(id);
    } else if (ns === 'audience') {
        valid = isValidPetitionId(id);
    }
    
    if (!valid) return;

    const rules = loadGameRules();
    const updated = setEventExcluded(rules, eventId, excluded);
    saveGameRules(updated);
    clearCampaignKitCache();
    clearDiscoveryLedgerCache();
    sendGameRules();
}

async function handleGenesisApplyProfile(raw: unknown): Promise<void> {
    const presentationKey = uiPresentation?.key();
    const message = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const answers = message.answers && typeof message.answers === 'object'
        ? message.answers as Record<string, unknown>
        : undefined;
    const application = buildRulesProfileApplication(loadGameRules(), answers);

    const genre = answers && typeof answers.genre === 'string' ? answers.genre : '';
    const freeformNotes = typeof message.freeformNotes === 'string' ? message.freeformNotes : '';

    let suggestedExclusionCount = 0;
    if (genre) {
        const suggestedExclusions = await getSuggestedExclusions(genre, freeformNotes);
        if (suggestedExclusions.length > 0) {
            application.mergedRules.excludedEventIds = suggestedExclusions;
            suggestedExclusionCount = suggestedExclusions.length;
            if (!application.changedKeys.includes('excludedEventIds')) {
                application.changedKeys.push('excludedEventIds');
            }
        }
    }

    const ok = saveGameRules(application.mergedRules);
    if (ok) {
        if (answers && typeof answers.imageGenerationWanted === 'boolean') {
            await vscode.workspace.getConfiguration('textAdventure').update(
                'mediaAgent.autoImage',
                answers.imageGenerationWanted,
                vscode.ConfigurationTarget.Workspace
            );
        }
        clearCampaignKitCache();
        clearDiscoveryLedgerCache();
        sendGameRules();
        if (presentationKey) {
            try { await uiPresentation?.initialize(presentationKey, answers, message.uiPresentation); }
            catch { /* presentation persistence cannot change the game-rule outcome */ }
        }
        panel?.webview.postMessage({
            type: 'genesisProfileApplied',
            ok: true,
            profileId: application.profile.profileId,
            summary: application.profile.summary,
            warnings: application.profile.warnings,
            changedKeys: application.changedKeys,
            suggestedExclusionCount,
        });
        vscode.window.setStatusBarMessage(`Genesis profile applied: ${application.profile.profileId}`, 3500);
        return;
    }

    panel?.webview.postMessage({
        type: 'genesisProfileApplied',
        ok: false,
        profileId: application.profile.profileId,
        summary: application.profile.summary,
        warnings: application.profile.warnings,
        changedKeys: [],
        error: 'save_failed',
    });
    vscode.window.showErrorMessage('Genesis profile could not be saved to game_rules.json.');
}

async function handleGenesisGenerateImage(raw: unknown): Promise<void> {
    const message = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const profile = resolveRulesProfile({
        genre: message.genre,
        imageGenerationWanted: true,
    });
    const prompt = profile.comfyUiStylePrompt.slice(0, 4000);
    if (!prompt) { return; }
    await runImageGeneration(prompt, 'illustrious', 'genesis');
}

async function exportCharacterCard(payload: any): Promise<void> {
    const defaultName = (payload.char_name || 'Character').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'Character';
    const uri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(`${defaultName}.png`),
        filters: { 'PNG Images': ['png'] },
        title: t('extension.st.exportTitle')
    });
    if (!uri) return;

    try {
        const saved = typeof payload.id === 'string' ? loadCharacterById(payload.id) : undefined;
        let pngBuffer: Buffer;
        const match = typeof payload.portrait === 'string'
            ? /^data:image\/png;base64,([a-zA-Z0-9+/=\r\n]+)$/.exec(payload.portrait)
            : null;
        if (match) {
            const base64Data = match[1].replace(/\s+/g, '');
            if (base64Data.length > 12 * 1024 * 1024) {
                vscode.window.showErrorMessage('Portrait PNG is too large for character card export.');
                return;
            }
            pngBuffer = Buffer.from(base64Data, 'base64');
            if (pngBuffer.length <= 0 || pngBuffer.length > 8 * 1024 * 1024) {
                vscode.window.showErrorMessage('Portrait PNG is too large for character card export.');
                return;
            }
        } else {
            // An imported or saved portrait is a file in the characters folder.
            const portrait = saved?.portrait;
            const dir = getCharactersDir();
            if (!portrait || !dir || path.extname(portrait).toLowerCase() !== '.png'
                || path.dirname(path.resolve(portrait)) !== path.resolve(dir) || !fs.existsSync(portrait)) {
                vscode.window.showErrorMessage(t('extension.st.exportNeedsPng'));
                return;
            }
            pngBuffer = fs.readFileSync(portrait);
        }

        const base64Card = (exportFormat: string): string => Buffer.from(
            JSON.stringify(buildCard({ ...payload, exportFormat }, saved?.stSource)), 'utf-8'
        ).toString('base64');
        // Programs that do not know V3 read the V2 card beside it.
        let finalPngBuffer = injectPngMetadata(removePngText(pngBuffer, ['chara', 'ccv3']), 'chara', base64Card('st-v2'));
        if (payload.exportFormat === 'st-v3') {
            finalPngBuffer = injectPngMetadata(finalPngBuffer, 'ccv3', base64Card('st-v3'));
        }

        await vscode.workspace.fs.writeFile(uri, new Uint8Array(finalPngBuffer));
        vscode.window.showInformationMessage(t('extension.st.exportDone', { path: uri.fsPath }));
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        vscode.window.showErrorMessage(`Failed to export character: ${message}`);
    }
}

function getCurrentLocationIdForWorldView(): string | undefined {
    const world = getCachedGameState()?.world as Record<string, unknown> | undefined;
    const id = typeof world?.currentLocationId === 'string' ? world.currentLocationId : undefined;
    return id && isValidEntryId(id) ? id : undefined;
}

async function sendUiState(retryCount = 0, fullHistory = false): Promise<void> {
    sendExperienceProfileToWebview();
    if (isParlorMode()) {
        sendParlorSessionToWebview();
        sendParlorSettingsToWebview();
        return;
    }
    if (isInWorldMode()) {
        sendInWorldSessionToWebview();
        sendParlorSettingsToWebview();
        return;
    }
    await sendCurrentState(retryCount, fullHistory);
}

/** Webview postMessage ルーターへ渡すハンドラ束ね。 */
function workshopAbilityFromJson(value: unknown): AbilityDefinition | undefined {
    if (typeof value !== 'string') return undefined;
    try { return JSON.parse(value) as AbilityDefinition; } catch { return undefined; }
}

function ensureCombatWorkshopFixture(): void {
    if (combatWorkshopBuiltins.length > 0 || !extensionInstallationPath) return;
    try {
        const fixturePath = path.join(extensionInstallationPath, 'resources', 'combat-abilities', 'v1-reference-abilities.json');
        const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as AbilityFixtureDocument;
        if (fixture.schemaVersion === 'combat-ability-v1' && Array.isArray(fixture.statuses) && Array.isArray(fixture.abilities)) {
            combatWorkshopStatuses = structuredClone(fixture.statuses);
            combatWorkshopBuiltins = structuredClone(fixture.abilities);
        }
    } catch {
        // The workshop remains usable for standalone JSON abilities when a
        // development build has not yet copied its fixture resource.
    }
}

function combatWorkshopBuiltinIds(): string[] { return combatWorkshopBuiltins.map(ability => ability.id); }

function currentCombatWorkshopLibrary(): CustomAbilityLibrary {
    ensureCombatWorkshopFixture();
    if (!combatWorkshopLibrary) combatWorkshopLibrary = loadCustomAbilityLibrary(getWorkspacePath(), combatWorkshopStatuses).library;
    return combatWorkshopLibrary;
}

function sendCombatAbilityWorkshop(): void {
    ensureCombatWorkshopFixture();
    const loaded = loadCustomAbilityLibrary(getWorkspacePath(), combatWorkshopStatuses, combatWorkshopBuiltinIds());
    combatWorkshopLibrary = loaded.library;
    panel?.webview.postMessage({ type: 'combatAbilityWorkshopCatalog', catalog: { builtin: combatWorkshopBuiltins, custom: combatWorkshopLibrary.abilities, error: loaded.error } });
}

function handleValidateCombatAbilityWorkshopDraft(json: unknown): void {
    const ability = workshopAbilityFromJson(json);
    const validation = ability ? validateWorkshopAbility(ability, combatWorkshopStatuses) : { valid: false, errors: [{ code: 'INVALID_JSON', message: 'Ability JSON could not be parsed.', path: '$' }], warnings: [] };
    panel?.webview.postMessage({ type: 'combatAbilityWorkshopValidation', validation });
}

function handleDuplicateCombatAbilityWorkshopBuiltin(json: unknown): void {
    ensureCombatWorkshopFixture();
    const selected = workshopAbilityFromJson(json);
    const builtin = selected && combatWorkshopBuiltins.find(ability => ability.id === selected.id);
    if (!builtin) { vscode.window.showWarningMessage('Ability Workshop: select a built-in ability to duplicate it.'); return; }
    const used = new Set([...combatWorkshopBuiltinIds(), ...currentCombatWorkshopLibrary().abilities.map(ability => ability.id)]);
    let suffix = 1;
    let id = `${builtin.id}_custom`;
    while (used.has(id)) id = `${builtin.id}_custom_${suffix++}`;
    const copy = duplicateBuiltinAbility(builtin, id);
    panel?.webview.postMessage({ type: 'combatAbilityWorkshopExport', json: JSON.stringify(copy, null, 2) });
    handleValidateCombatAbilityWorkshopDraft(JSON.stringify(copy));
}

function writeCombatWorkshopLibrary(library: CustomAbilityLibrary): boolean {
    const workspacePath = getWorkspacePath();
    if (!workspacePath) { vscode.window.showWarningMessage('Ability Workshop: open a workspace before saving custom abilities.'); return false; }
    try { writeCustomAbilityLibrary(workspacePath, library, combatWorkshopStatuses, combatWorkshopBuiltinIds()); combatWorkshopLibrary = library; return true; }
    catch (error) { vscode.window.showErrorMessage(`Ability Workshop: ${error instanceof Error ? error.message : 'save failed'}`); return false; }
}

function handleSaveCombatAbilityWorkshopDraft(json: unknown): void {
    const ability = workshopAbilityFromJson(json);
    if (!ability) { handleValidateCombatAbilityWorkshopDraft(json); return; }
    try {
        const current = currentCombatWorkshopLibrary();
        const validated = saveCustomAbility(emptyCustomAbilityLibrary(), ability, combatWorkshopStatuses, combatWorkshopBuiltinIds()).abilities[0];
        const next = current.abilities.some(item => item.id === ability.id)
            ? { ...current, abilities: [...current.abilities.filter(item => item.id !== ability.id), validated] }
            : saveCustomAbility(current, ability, combatWorkshopStatuses, combatWorkshopBuiltinIds());
        if (writeCombatWorkshopLibrary(next)) sendCombatAbilityWorkshop();
    } catch (error) { vscode.window.showErrorMessage(`Ability Workshop: ${error instanceof Error ? error.message : 'invalid ability'}`); handleValidateCombatAbilityWorkshopDraft(json); }
}

function handleDeleteCombatAbilityWorkshopDraft(json: unknown): void {
    const ability = workshopAbilityFromJson(json);
    if (ability && writeCombatWorkshopLibrary(removeCustomAbility(currentCombatWorkshopLibrary(), ability.id))) sendCombatAbilityWorkshop();
}
function handleResetCombatAbilityWorkshop(): void { if (writeCombatWorkshopLibrary(emptyCustomAbilityLibrary())) sendCombatAbilityWorkshop(); }
function handleExportCombatAbilityWorkshop(): void { const json = exportCustomAbilityLibrary(currentCombatWorkshopLibrary()); void vscode.env.clipboard.writeText(json); panel?.webview.postMessage({ type: 'combatAbilityWorkshopExport', json }); }
async function handleImportCombatAbilityWorkshop(): Promise<void> {
    const imported = importCustomAbilityLibrary(await vscode.env.clipboard.readText(), currentCombatWorkshopLibrary(), combatWorkshopStatuses, combatWorkshopBuiltinIds());
    if (imported.error) { vscode.window.showErrorMessage(`Ability Workshop import: ${imported.error}`); return; }
    if (writeCombatWorkshopLibrary(imported.library)) sendCombatAbilityWorkshop();
}
function handleTestCombatAbilityWorkshopShot(json: unknown): void {
    const ability = workshopAbilityFromJson(json);
    if (!ability || !validateWorkshopAbility(ability, combatWorkshopStatuses).valid) { handleValidateCombatAbilityWorkshopDraft(json); return; }
    const shot = workshopShot(ability, { id: 'workshop-attacker', hp: 100, maxHp: 100, attack: 10, defense: 0 }, { id: 'workshop-target', hp: 100, maxHp: 100, attack: 1, defense: 0 }, combatWorkshopStatuses);
    panel?.webview.postMessage({ type: 'combatAbilityWorkshopShot', shot: { ...shot.resolution, deterministic: shot.deterministic } });
}

function currentCombatLabDocument(): CombatLabDocument {
    if (!combatLabDocument) {
        const loaded = loadCombatLabDocument(getWorkspacePath());
        // Always refresh built-in ids so de-stack / balance-preserving layout
        // repairs apply even when combat-lab.v1.json was saved under an older build.
        const base = loaded.document.scenarios.length
            ? loaded.document
            : { ...loaded.document, scenarios: initialCombatLabScenarios(), selectedScenarioId: 'standard_5v5' };
        combatLabDocument = refreshBuiltInCombatLabScenarios(base);
    }
    return combatLabDocument;
}
function combatLabCatalog() {
    ensureCombatWorkshopFixture();
    return { abilities: [...combatWorkshopBuiltins, ...currentCombatWorkshopLibrary().abilities], statuses: combatWorkshopStatuses };
}
/**
 * Fan a Combat-related message out to every open Combat surface (main panel and
 * the dedicated Battle View). When Battle View is closed this is behaviorally
 * identical to the old single-panel post — posting to `undefined` is a no-op.
 */
function postToCombatPanels(message: unknown): void {
    panel?.webview.postMessage(message);
    battleViewPanel?.webview.postMessage(message);
}
function sendCombatLab(): void { postToCombatPanels({ type: 'combatLabState', state: { document: currentCombatLabDocument(), playback: combatLabPlayback ? { cursor: combatLabPlayback.cursor, speed: combatLabPlayback.speed, paused: combatLabPlayback.paused } : undefined } }); sendCombatCommandPlaytest(); }
/**
 * Drop the host playtest session and stop its scheduler.
 * Used when the Combat Lab document changes (apply/clone/import) so automatic
 * playback cannot keep advancing a battle built from the previous scenario.
 */
function clearCombatCommandPlaytestSession(): void {
    combatCommandPlaytestHost.clear();
}
function selectedCombatLabScenario(value: unknown) { const document = currentCombatLabDocument(); const id = typeof value === 'string' ? value : document.selectedScenarioId; return document.scenarios.find(scenario => scenario.id === id); }
function handleRunCombatLab(scenarioId: unknown, swap = false): void {
    const scenario = selectedCombatLabScenario(scenarioId); if (!scenario) { vscode.window.showWarningMessage('Combat Lab: select a scenario first.'); return; }
    try { const run = runCombatLab(swap ? swapCombatLabSides(scenario) : scenario, combatLabCatalog()); combatLabPlayback = createCombatLabPlayback(run); combatLabRecentRuns = [...combatLabRecentRuns.slice(-1), run]; panel?.webview.postMessage({ type: 'combatLabResult', run }); sendCombatLab(); }
    catch (error) { vscode.window.showErrorMessage(`Combat Lab: ${error instanceof Error ? error.message : 'run failed'}`); }
}
function handleCompareCombatLabRuns(): void { if (combatLabRecentRuns.length < 2) { vscode.window.showWarningMessage('Combat Lab: run two scenarios to compare them.'); return; } panel?.webview.postMessage({ type: 'combatLabComparison', comparison: compareCombatLabRuns(combatLabRecentRuns[0], combatLabRecentRuns[1]) }); }
function handleApplyCombatLabScenario(json: unknown): void {
    if (typeof json !== 'string') return;
    try {
        const scenario = JSON.parse(json);
        if (!isValidScenario(scenario)) throw new Error('INVALID_COMBAT_LAB_SCENARIO');
        const document = currentCombatLabDocument();
        combatLabDocument = { ...document, scenarios: [...document.scenarios.filter(item => item.id !== scenario.id), scenario], selectedScenarioId: scenario.id };
        clearCombatCommandPlaytestSession();
        sendCombatLab();
    }
    catch (error) { vscode.window.showErrorMessage(`Combat Lab: ${error instanceof Error ? error.message : 'invalid scenario'}`); }
}
function handleCloneCombatLabScenario(scenarioId: unknown): void {
    const scenario = selectedCombatLabScenario(scenarioId);
    if (!scenario) return;
    const document = currentCombatLabDocument();
    let n = 1;
    let id = `${scenario.id}_custom`;
    while (document.scenarios.some(item => item.id === id)) id = `${scenario.id}_custom_${n++}`;
    combatLabDocument = { ...document, scenarios: [...document.scenarios, { ...structuredClone(scenario), id, name: `${scenario.name} Copy` }], selectedScenarioId: id };
    clearCombatCommandPlaytestSession();
    sendCombatLab();
}
function handleSaveCombatLab(): void { const workspace = getWorkspacePath(); if (!workspace) { vscode.window.showWarningMessage('Combat Lab: open a workspace before saving.'); return; } try { writeCombatLabDocument(workspace, currentCombatLabDocument()); vscode.window.setStatusBarMessage('Combat Lab settings saved.', 3000); } catch (error) { vscode.window.showErrorMessage(`Combat Lab: ${error instanceof Error ? error.message : 'save failed'}`); } }
function handleExportCombatLab(): void { const json = exportCombatLabDocument(currentCombatLabDocument()); void vscode.env.clipboard.writeText(json); panel?.webview.postMessage({ type: 'combatLabExport', json }); }
async function handleImportCombatLab(): Promise<void> {
    const imported = importCombatLabDocument(await vscode.env.clipboard.readText(), currentCombatLabDocument());
    if (imported.error) { vscode.window.showErrorMessage(`Combat Lab import: ${imported.error}`); return; }
    combatLabDocument = imported.document;
    clearCombatCommandPlaytestSession();
    sendCombatLab();
}
function handleAdvanceCombatLabPlayback(ticks: unknown): void { if (!combatLabPlayback) return; const count = typeof ticks === 'number' ? ticks : Number(ticks); combatLabPlayback = { ...combatLabPlayback, cursor: Math.min(combatLabPlayback.run.timeline.length, combatLabPlayback.cursor + Math.max(0, Math.trunc(count)) * combatLabPlayback.speed), paused: false }; sendCombatLab(); }
function handlePauseCombatLabPlayback(): void { if (combatLabPlayback) { combatLabPlayback = { ...combatLabPlayback, paused: !combatLabPlayback.paused }; sendCombatLab(); } }
function handleSetCombatLabSpeed(speed: unknown): void { if (!combatLabPlayback) return; const value = Number(speed); if (value === 1 || value === 2 || value === 4) { combatLabPlayback = { ...combatLabPlayback, speed: value }; sendCombatLab(); } }
function sendCombatCommandPlaytest(): void {
    const snapshot = combatCommandPlaytestHost.snapshot();
    if (snapshot) {
        // Fan-out goes through host subscribers; also push to every live Combat panel.
        postToCombatPanels({ type: 'combatCommandPlaytestState', state: snapshot });
    }
}
function sendCombatCommandPlaytestError(error: string, detail?: string, operation?: string, scenarioId?: string, startId?: string): void {
    // Route through the host subscriber map so every observer gets the same error.
    // The main panel is already a subscriber — do not also postMessage here (no doubles).
    combatCommandPlaytestHost.notifyError(error, detail, operation, scenarioId, startId);
}
function handleStartCombatCommandPlaytest(scenarioId: unknown, mode: unknown, startId?: unknown, autoRun?: unknown): void {
    const targetScenarioId = typeof scenarioId === 'string' ? scenarioId : undefined;
    const targetStartId = typeof startId === 'string' && startId.trim().length > 0 && startId.length <= 128 ? startId.trim() : undefined;
    if (!targetStartId) {
        // Invalid start envelope must not clear an active session (forged/empty startId).
        sendCombatCommandPlaytestError('INVALID_START_ID', 'startId must be a non-empty string <= 128 chars', 'start', targetScenarioId, targetStartId);
        return;
    }
    const scenario = selectedCombatLabScenario(scenarioId);
    if (!scenario) {
        combatCommandPlaytestHost.clear();
        sendCombatCommandPlaytestError('INVALID_COMBAT_LAB_SCENARIO', undefined, 'start', targetScenarioId, targetStartId);
        return;
    }
    const created = combatCommandPlaytestHost.start(
        scenario,
        combatLabCatalog(),
        mode,
        targetStartId,
        { autoRun: autoRun === true },
    );
    if (!created.ok) {
        sendCombatCommandPlaytestError(created.error, created.detail, 'start', targetScenarioId, targetStartId);
    }
}
function handleIssueCombatCommand(raw: unknown): void {
    const startId = raw && typeof raw === 'object' ? (raw as { startId?: unknown }).startId : undefined;
    const issued = combatCommandPlaytestHost.issue(raw, startId);
    if (!issued.ok) {
        sendCombatCommandPlaytestError(
            issued.error,
            issued.detail,
            'issue',
            combatCommandPlaytestHost.currentSession?.scenarioId,
            typeof startId === 'string' ? startId : combatCommandPlaytestHost.currentSession?.startId,
        );
    }
    campaignCombatCoordinator?.observeHostSession();
}
function handleStepCombatCommandPlaytest(ticks: unknown, startId?: unknown): void {
    const stepped = combatCommandPlaytestHost.step(ticks, startId);
    if (!stepped.ok) {
        sendCombatCommandPlaytestError(
            stepped.error,
            stepped.detail,
            'step',
            combatCommandPlaytestHost.currentSession?.scenarioId,
            typeof startId === 'string' ? startId : combatCommandPlaytestHost.currentSession?.startId,
        );
    }
    campaignCombatCoordinator?.observeHostSession();
}
function handleSetCombatCommandPlaytestRunning(running: unknown, startId?: unknown): void {
    const result = combatCommandPlaytestHost.setRunning(running, startId);
    if (!result.ok) {
        sendCombatCommandPlaytestError(
            result.error,
            result.detail,
            'run',
            combatCommandPlaytestHost.currentSession?.scenarioId,
            typeof startId === 'string' ? startId : combatCommandPlaytestHost.currentSession?.startId,
        );
    }
    campaignCombatCoordinator?.observeHostSession();
}

/** Static UI strings the Battle View webview renders. Localized host-side, injected once at panel creation. */
const BATTLE_VIEW_I18N_KEYS = [
    'battleView.panel.title', 'battleView.group.session', 'battleView.group.orders',
    'battleView.group.mode', 'battleView.group.view', 'battleView.scenario',
    'battleView.start', 'battleView.run', 'battleView.pause', 'battleView.step',
    'battleView.attackMove', 'battleView.attackMoveActive', 'battleView.stop', 'battleView.resume',
    'battleView.modeCommand', 'battleView.modeSpectator', 'battleView.fit', 'battleView.zoomIn',
    'battleView.zoomOut', 'battleView.zoomReset', 'battleView.selected', 'battleView.none',
    'battleView.tick', 'battleView.mode', 'battleView.outcome', 'battleView.queued',
    'battleView.hintSelect', 'battleView.errSelectAllies', 'battleView.errStartFirst',
    'battleView.spectatorNote', 'battleView.empty', 'battleView.hp', 'battleView.order',
    'battleView.allies', 'battleView.enemies', 'battleView.result', 'battleView.feed',
    'battleView.col.dmg', 'battleView.col.taken', 'battleView.col.heal', 'battleView.col.kills',
    'battleView.close', 'battleView.dock', 'battleView.dodge', 'battleView.down',
    'battleView.range', 'battleView.statusApplied', 'battleView.statusRemoved', 'battleView.statusExpired',
] as const;
function battleViewI18nBundle(): Record<string, string> {
    const bundle: Record<string, string> = {};
    for (const key of BATTLE_VIEW_I18N_KEYS) {
        bundle[key] = t(key);
    }
    return bundle;
}
function handleOpenBattleView(): void {
    if (extensionContext) {
        openBattleView(extensionContext);
    }
}
/**
 * Open (or reveal) the dedicated Battle View panel. It subscribes to the single
 * CombatCommandPlaytestHost as a distinct peer, adopts whatever session already
 * exists, and never starts or clears a session merely by opening or closing.
 */
function openBattleView(context: vscode.ExtensionContext): void {
    if (battleViewPanel) {
        battleViewPanel.reveal();
        return;
    }
    const webviewPath = path.join(context.extensionPath, 'webview');
    const battleViewDir = path.join(webviewPath, 'battle-view');

    battleViewPanel = vscode.window.createWebviewPanel(
        'loreRelayBattleView',
        t('battleView.panel.title'),
        vscode.ViewColumn.Beside,
        {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: [vscode.Uri.file(webviewPath)],
        }
    );

    const assetUri = (fileName: string): string => {
        const filePath = path.join(battleViewDir, fileName);
        const assetVersion = (() => {
            try {
                return Math.floor(fs.statSync(filePath).mtimeMs).toString(36);
            } catch {
                return Date.now().toString(36);
            }
        })();
        return battleViewPanel!.webview.asWebviewUri(
            vscode.Uri.file(filePath).with({ query: `v=${assetVersion}` })
        ).toString();
    };

    const template = fs.readFileSync(path.join(battleViewDir, 'index.html'), 'utf-8');
    const nonce = getNonce();
    const replacements: Array<[string, string]> = [
        ['{{title}}', t('battleView.panel.title')],
        ['{{styleUri}}', assetUri('battle-view.css')],
        ['{{scriptUri}}', assetUri('battle-view.js')],
        ['{{cspSource}}', battleViewPanel.webview.cspSource],
        ['{{nonce}}', nonce],
        ['{{i18nJson}}', JSON.stringify(battleViewI18nBundle())],
    ];
    let html = template;
    for (const [placeholder, value] of replacements) {
        html = html.split(placeholder).join(value);
    }
    battleViewPanel.webview.html = html;

    // Peer subscriber: adopt the current session without restarting it.
    combatCommandPlaytestHost.subscribe(COMBAT_COMMAND_PLAYTEST_BATTLE_VIEW_SUBSCRIBER, message => {
        battleViewPanel?.webview.postMessage(message);
    });

    battleViewPanel.webview.onDidReceiveMessage(
        (message) => dispatchGateCheckedWebviewMessage(message as WebviewMessage),
        undefined,
        context.subscriptions
    );

    battleViewPanel.onDidDispose(() => {
        // Closing Battle View must not end the host session — just drop this subscriber.
        combatCommandPlaytestHost.unsubscribe(COMBAT_COMMAND_PLAYTEST_BATTLE_VIEW_SUBSCRIBER);
        battleViewPanel = undefined;
    });
}

function createWebviewHandlerDeps(): WebviewHandlerDeps {
    return {
        authorizeCanonicalMutation: requireModCanonicalMutationAllowed,
        handleBlockedMessage: (type: string) => {
            const end = { success: false, failure: { kind: 'blocked' } };
            if (type === 'freeInput' || type === 'selectOption') { panel?.webview.postMessage({ type: 'gmEnd', ...end }); }
            if (type === 'runQuickstart') { panel?.webview.postMessage({ type: 'quickstartEnd', ...end }); }
        },
        handlePlayerInput,
        cancelGmTurn: () => {
            stopScene();
            cancelGmBridgeRun(activeGameplayRequestCount > 0);
        },
        runImageGeneration,
        handleLocaleChange,
        sendLocaleBundle,
        sendCurrentState: sendUiState,
        handleStartParlor: async (characterId?: string) => {
            clearRelayRequestForCurrentWorkspace('session-transition');
            const ok = await startWithCard(startParlorMode, characterId);
            if (ok) {
                await sendUiState(0, true);
            }
        },
        handleStartInWorld: async (characterId?: string) => {
            clearRelayRequestForCurrentWorkspace('session-transition');
            const ok = await startWithCard(startInWorldMode, characterId);
            if (ok) {
                await sendUiState(0, true);
                pushWorldViewToWebview(getCurrentLocationIdForWorldView());
            }
        },
        handleSwitchParlorCharacter: async (characterId: string) => {
            await switchParlorCharacter(characterId);
        },
        handleImportParlorCharacter: async () => {
            await importParlorCharacter(() => importTavernCard({ activate: false }));
        },
        handleSwitchExperienceProfile: async (profile: unknown) => {
            if (profile === 'campaign') {
                if (isInWorldMode()) {
                    clearRelayRequestForCurrentWorkspace('session-transition');
                    await switchToCampaignMode();
                    await sendUiState(0, true);
                    return;
                }
                clearRelayRequestForCurrentWorkspace('session-transition');
                const result = await promoteParlorToCampaign();
                if (result.ok) {
                    sendGameRules();
                    await sendUiState(0, true);
                }
            } else if (profile === 'parlor') {
                clearRelayRequestForCurrentWorkspace('session-transition');
                const ok = await demoteCampaignToParlorWithPrompt();
                if (ok) {
                    await sendUiState(0, true);
                }
            } else if (profile === 'inworld') {
                clearRelayRequestForCurrentWorkspace('session-transition');
                const ok = await startInWorldMode();
                if (ok) {
                    await sendUiState(0, true);
                    pushWorldViewToWebview(getCurrentLocationIdForWorldView());
                }
            }
        },
        handlePromoteParlor: async (intent) => {
            clearRelayRequestForCurrentWorkspace('session-transition');
            const result = await promoteParlorToCampaign({ intent: intent || 'auto' });
            if (result.ok) {
                sendGameRules();
                await sendUiState(0, true);
            }
        },
        handlePreviewGmTurnTransactionPlan: async () => {
            await runPreviewGmTurnTransactionPlanCommand();
        },
        handleRetryFailedTransactions: async () => {
            await runRetryFailedTransactionsCommand();
        },
        sendParlorSettingsToWebview,
        handleSetParlorConnectionProfile,
        handleSaveParlorPersona,
        handleSelectParlorPersonaPreset,
        handleSaveNewParlorPersonaPreset,
        handleUpdateParlorPersonaPreset,
        handleCreateParlorPersonaFromCharacter,
        handleImportParlorPersonaJson,
        handleSetParlorBackground,
        sendBgmManifest,
        sendSfxManifest,
        sendCharacterList,
        sendCheckpointList,
        sendLorebookList,
        handleSaveLorebook,
        handleSearchMemory,
        handleSetMemoryBackend,
        handleRebuildMemoryIndex,
        sendMemoryStatus,
        sendScenarioDirector,
        sendPartyDirector,
        sendWorldView,
        handleSetSettlementViewLayer,
        handleSetWorldSettlementFocus,
        handleClearWorldSettlementFocus,
        handleObserverWorldTick,
        handleGenerateWorldForge,
        sendWorldGenesisSetup,
        handlePreviewWorldGenesis,
        handleApplyWorldGenesis,
        handleGenerateWorldMapLayout,
        handleGenerateWorldMapImage,
        handleGenerateLocationImage,
        handleSavePartyDirector,
        handleCopyRemotePlayUrl,
        saveCharacter,
        setActiveCharacter,
        deleteCharacter,
        uploadPortrait,
        generatePortrait,
        generateExpression,
        adaptCharacterToWorld: async (character) => {
            const forge = loadWorldForge();
            let theme = forge?.meta?.theme;
            if (!theme) {
                const statePath = getGameStatePath();
                if (statePath && fs.existsSync(statePath)) {
                    try {
                        const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
                        if (typeof state.theme === 'string' && state.theme) { theme = state.theme; }
                    } catch { /* ignore */ }
                }
            }
            if (!theme) {
                vscode.window.showWarningMessage('No world theme found yet. Set up the world first, then adapt the character.');
                return;
            }
            const draft = await adaptCharacterToWorld(character, theme);
            if (!draft) {
                vscode.window.showErrorMessage('Failed to generate a world-adapted character draft.');
                return;
            }
            panel?.webview.postMessage({ type: 'characterWorldAdaptationDraft', draft });
        },
        importTavernCard,
        addToParty,
        removeFromParty,
        summarizeHistory,
        archiveSaga,
        handleUndoLastTurn,
        handleRestoreToTurn,
        handleSaveCheckpoint: async label => { await handleSaveCheckpoint(label); },
        handleRestoreCheckpoint: async id => { await restoreCheckpointInItsLine(id); },
        checkpointFromOtherLine,
        handleDeleteCheckpoint,
        handleRegenerateLastTurn: async () => {
            if (!await rewriteLastScene(deterministicWorkspaceMutationGate, value => { void panel?.webview.postMessage(value); }, requireModCanonicalMutationAllowed,
                () => quickstartRunning || activeGameplayRequestCount > 0)) await handleRegenerateLastTurn();
        },
        updateSummary,
        handleEditEntry,
        handleToggleExcludeEntry,
        loadScenarioPack: async () => {
            clearRelayRequestForCurrentWorkspace('scenario-load');
            await loadScenarioPack();
        },
        loadBundledSampleScenario: async (sampleId: string) => {
            clearRelayRequestForCurrentWorkspace('scenario-load');
            await loadBundledSampleScenario(sampleId);
        },
        sendImageGenConfig,
        handleUpdateImageGenConfig,
        handleSelectImageGenTemplate,
        handleRequestImageGenModelSuggestions,
        handleApplyImageGenModelSuggestion,
        sendGameRules,
        sendDebugCapabilities,
        handleUpdateGameRules,
        handleNewAdventurePlayStyle,
        handleSetEventExcluded,
        toggleRemotePlay,
        sendRemotePlayStatus,
        handleSetAntigravityRelayMode,
        sendCombatAbilityWorkshop,
        handleValidateCombatAbilityWorkshopDraft,
        handleDuplicateCombatAbilityWorkshopBuiltin,
        handleSaveCombatAbilityWorkshopDraft,
        handleDeleteCombatAbilityWorkshopDraft,
        handleResetCombatAbilityWorkshop,
        handleExportCombatAbilityWorkshop,
        handleImportCombatAbilityWorkshop,
        handleTestCombatAbilityWorkshopShot,
        sendCombatLab,
        handleRunCombatLab,
        handleCompareCombatLabRuns,
        handleApplyCombatLabScenario,
        handleCloneCombatLabScenario,
        handleSaveCombatLab,
        handleExportCombatLab,
        handleImportCombatLab,
        handleAdvanceCombatLabPlayback,
        handlePauseCombatLabPlayback,
        handleSetCombatLabSpeed,
        handleStartCombatCommandPlaytest,
        handleIssueCombatCommand,
        handleStepCombatCommandPlaytest,
        handleSetCombatCommandPlaytestRunning,
        handleOpenBattleView,
        sendChronicle,
        handleRequestForceSpeak,
        handleExportHtml,
        handleExportReplay,
        handleRequestMermaid,
        exportCharacterCard,
        handleRequestVlmAnalysis: async (imagePath: string) => {
            if (!resolveAllowedImagePath(imagePath)) {
                vscode.window.showWarningMessage('VLM: Image path is not allowed or missing.');
                return;
            }
            const { enqueueVlmAnalysis, buildVlmMetaFromGameState } = await import('./vlmQueue');
            await enqueueVlmAnalysis(imagePath, buildVlmMetaFromGameState());
        },
        handleRequestNpcPortraitLink: async (npcId: string) => {
            if (!isValidEntryId(npcId)) { return; }
            const { loadVisualMemory } = await import('./visualMemory');
            const mem = loadVisualMemory();
            const entries = Object.values(mem.entries)
                .filter((e) => resolveAllowedImagePath(e.imagePath))
                .sort((a, b) => b.analyzedAt.localeCompare(a.analyzedAt))
                .slice(0, 40);
            if (entries.length === 0) {
                vscode.window.showWarningMessage('No analyzed images in visual memory. Analyze an image first via the Gallery.');
                return;
            }
            const items = entries.map((e) => ({
                label: path.basename(e.imagePath),
                description: e.locationId ? `@${e.locationId}` : '',
                detail: e.description?.slice(0, 80),
                imagePath: e.imagePath,
            }));
            const picked = await vscode.window.showQuickPick(items, {
                placeHolder: `Select portrait image for NPC "${npcId}"`,
                matchOnDescription: true,
                matchOnDetail: true,
            });
            if (!picked) { return; }
            const { setNpcPortrait } = await import('./npcRegistry');
            const ok = setNpcPortrait(npcId, picked.imagePath);
            if (ok) {
                vscode.window.setStatusBarMessage(`Portrait set for ${npcId}`, 3000);
                pushWorldViewToWebview(getCurrentLocationIdForWorldView());
            } else {
                vscode.window.showWarningMessage(`NPC "${npcId}" not found or image path rejected.`);
            }
        },
        handleSetNpcPortrait: async (npcId: string, imagePath: string) => {
            const { setNpcPortrait } = await import('./npcRegistry');
            const ok = setNpcPortrait(npcId, imagePath);
            if (ok) {
                vscode.window.setStatusBarMessage(`Portrait set for ${npcId}`, 3000);
                pushWorldViewToWebview(getCurrentLocationIdForWorldView());
            } else {
                vscode.window.showWarningMessage(`NPC "${npcId}" not found or image path rejected.`);
            }
        },
        handleRunQuickstart: async (prompt: string, overwrite: boolean, playStyle: unknown, heroStats: unknown) => {
            const { runQuickstart } = await import('./quickstartRunner');
            clearGmFailure();
            let result: { success: boolean; error?: string } = { success: false };
            try {
                // The adventure must not change under a turn that is on its way.
                if (quickstartRunning || activeGameplayRequestCount > 0) {
                    noteGmFailure('busy');
                    return;
                }
                quickstartRunning = true;
                try {
                    const run = (replace: boolean) => runQuickstart(prompt, replace, {
                        playStyle: asChosenPlayStyle(playStyle), heroStats,
                        hold: workspace => {
                            const held = deterministicWorkspaceMutationGate.acquire(workspace, { actionKind: 'quickstart', requestId: `quickstart-${Date.now()}` });
                            return held.status === 'acquired' ? () => { held.lease.release(); } : undefined;
                        },
                        beforeReplace: () => clearRelayRequestForCurrentWorkspace('scenario-load'),
                    });
                    result = await run(overwrite);
                    if (result.error === 'ALREADY_EXISTS') {
                        const yes = t('extension.quickstart.replace');
                        const answer = await vscode.window.showWarningMessage(t('extension.quickstart.exists'), { modal: true }, yes);
                        result = answer === yes ? await run(true) : { success: false, error: 'CANCELED' };
                    }
                } finally { quickstartRunning = false; }
                if (result.success) {
                    sendGameRules();
                    await sendCurrentState(1, true);
                    pushScenarioDirectorToWebview();
                    pushWorldViewToWebview();
                }
            } catch (error) {
                result = { success: false, error: error instanceof Error ? error.message : String(error) };
            } finally {
                const failure = result.success ? undefined : takeGmFailure();
                if (!result.success && result.error !== 'CANCELED' && !failure) {
                    vscode.window.showErrorMessage(t('extension.quickstart.failed', { message: result.error ?? '' }));
                }
                panel?.webview.postMessage({ type: 'quickstartEnd', success: result.success, canceled: result.error === 'CANCELED', failure });
            }
        },
        handleGenesisApplyProfile,
        handleGenesisGenerateImage,
        handleAcceptQuest: async (questId: string) => {
            const { loadWorldState, saveWorldState } = await import('./worldState');
            const state = loadWorldState();
            if (state && state.questHooks) {
                const q = state.questHooks.find(h => h.id === questId);
                if (q && q.status === 'available') {
                    q.status = 'active';
                    saveWorldState(state);
                    pushWorldViewToWebview();
                }
            }
        },
        handleAcceptCampaignJob: async (boardEntryId: string) => {
            const { acceptCampaignJobBoardEntry } = await import('./campaignJobAccept');
            const gameState = getCachedGameState() as { world?: { currentLocationId?: string } } | undefined;
            const currentLocationId = typeof gameState?.world?.currentLocationId === 'string'
                ? gameState.world.currentLocationId
                : undefined;
            if (acceptCampaignJobBoardEntry(boardEntryId, currentLocationId)) {
                pushWorldViewToWebview();
            }
        },
        handleRequestNpcTts: async (raw: unknown) => {
            await handleRequestNpcTts(raw);
        },
        pushTtsCapabilities: () => {
            pushTtsCapabilitiesToWebview();
        },
        insertChatDraft: (text: string) => {
            const draft = text.trim().slice(0, 20_000);
            if (!draft) { return; }
            panel?.webview.postMessage({ type: 'insertChatDraft', text: draft });
        },
        handleBulkAdvanceWorldSim: async (steps: number) => {
            const wsPath = getWorkspacePath();
            const inDebugScenario = wsPath ? isActiveDebugScenario(wsPath) : false;
            const maxSteps = getBulkWorldSimMaxSteps();
            const clamped = Math.max(1, Math.min(maxSteps, Math.floor(steps)));
            const confirmLabel = t('extension.confirm.bulkWorldSimConfirm');
            const ok = await vscode.window.showWarningMessage(
                t('extension.confirm.bulkWorldSim', { steps: String(clamped) }),
                { modal: true },
                confirmLabel
            );
            if (ok !== confirmLabel) { return; }

            const result = inDebugScenario
                ? executeWorldSimulationAdvance(clamped, maxSteps)
                : await executeBulkWorldSimulation(clamped);
            if (!result.ok) {
                const key =
                    result.reason === 'DISABLED' ? 'extension.warn.bulkWorldSimDisabled'
                        : result.reason === 'SIM_OFF' ? 'extension.warn.bulkWorldSimSimOff'
                            : result.reason === 'NO_FORGE' ? 'extension.warn.bulkWorldSimNoForge'
                                : 'extension.warn.bulkWorldSimInvalidSteps';
                vscode.window.showWarningMessage(t(key));
                panel?.webview.postMessage({ type: 'bulkWorldSimResult', ok: false, reason: result.reason });
                return;
            }

            const s = result.summary;
            pushWorldViewToWebview(getCurrentLocationIdForWorldView());
            vscode.window.showInformationMessage(
                t('extension.info.bulkWorldSimDone', {
                    start: String(s.startWorldTurn),
                    end: String(s.endWorldTurn),
                    events: String(s.totalEventsEmitted),
                })
            );
            panel?.webview.postMessage({ type: 'bulkWorldSimResult', ok: true, summary: s });
            sendDebugTraceUpdate();
        },
        handleLivingWorldMarketDebug: async (raw: unknown) => {
            const doc = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
            const locationId = typeof doc.locationId === 'string' ? doc.locationId : '';
            const commodityId = typeof doc.commodityId === 'string' ? doc.commodityId : '';
            const multiplier = typeof doc.multiplier === 'number' ? doc.multiplier : Number(doc.multiplier);
            if (!locationId || !commodityId || !Number.isFinite(multiplier) || multiplier <= 0) {
                panel?.webview.postMessage({
                    type: 'livingWorldMarketDebugResult',
                    ok: false,
                    reason: 'INVALID',
                });
                return;
            }
            const { applyLivingWorldMarketDebugOps } = await import('./livingWorldMarketDebug');
            const result = applyLivingWorldMarketDebugOps([{
                locationId,
                commodityId,
                multiplier,
            }]);
            if (!result.ok) {
                panel?.webview.postMessage({
                    type: 'livingWorldMarketDebugResult',
                    ok: false,
                    reason: result.reason,
                });
                return;
            }
            pushWorldViewToWebview(getCurrentLocationIdForWorldView());
            panel?.webview.postMessage({
                type: 'livingWorldMarketDebugResult',
                ok: true,
                applied: result.applied,
            });
        },
        // Retired transport: market-card buttons now open the confirmed Action Hub.
        // Old Webviews receive a safe rejection, never an unguarded canonical write.
        handleLivingWorldDirectTrade: async () => {
            panel?.webview.postMessage({ type: 'livingWorldDirectTradeResult', ok: false,
                reason: 'CONFIRMATION_REQUIRED', message: t('extension.trade.confirmFirst') });
        },
        handleShopkeeperTradePreview: raw => commerceActionWebview.preview('commerce:trade', raw),
        handleShopkeeperDirectTrade: raw => commerceActionWebview.execute('commerce:trade', raw),
        handleMarketTravelPreview: raw => commerceActionWebview.preview('commerce:travel', raw),
        handleMarketTravelCommit: raw => commerceActionWebview.execute('commerce:travel', raw),
        handleEndDayPreview: raw => commerceActionWebview.preview('commerce:end_day', raw),
        handleEndDayCommit: raw => commerceActionWebview.execute('commerce:end_day', raw),
        handleLivingWorldSetPlayerRole: async (raw: unknown) => {
            const doc = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
            const role = typeof doc.role === 'string' ? doc.role : '';
            if (!role) {
                panel?.webview.postMessage({
                    type: 'livingWorldSetPlayerRoleResult',
                    ok: false,
                    reason: 'INVALID_ROLE',
                });
                return;
            }
            const { setLivingWorldPlayerRole } = await import('./livingWorldCommerceUi');
            const result = setLivingWorldPlayerRole(role as import('./livingWorldTypes').PlayerRole);
            if (!result.ok) {
                panel?.webview.postMessage({
                    type: 'livingWorldSetPlayerRoleResult',
                    ok: false,
                    reason: result.reason,
                });
                return;
            }
            pushWorldViewToWebview(getCurrentLocationIdForWorldView());
            panel?.webview.postMessage({
                type: 'livingWorldSetPlayerRoleResult',
                ok: true,
            });
        },
    };
}

export function deactivate() {
    combatCommandPlaytestHost.dispose();
    panel = undefined;
    worldGenesisPreviewSession = undefined;
    battleViewPanel = undefined;
    flushScheduledCommercePersist();
    disposeGameStateWatcher();
    if (bgmWatcher) {
        bgmWatcher.dispose();
        bgmWatcher = undefined;
    }
    if (sfxWatcher) {
        sfxWatcher.dispose();
        sfxWatcher = undefined;
    }
    killGmBridgeProcesses();
    resetGmBridgeSessions();
    killImageGenerationProcess();
    killCartographyProcess();
    clearMediaAgentState();
    disposeRemotePlayServer();
    killActiveScriptProcess();
    killActiveTtsProcess();
    killPortraitProcess();
    killExpressionProcess();
}
