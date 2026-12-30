import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { clearGameRulesCache, loadGameRules, saveGameRules } from './gameRules';
import { newAdventureRules } from './gameRulesCore';
import { spawnSync } from 'child_process';
import { getConfiguredLocale, t } from './i18n';
import { getWorkspacePath, writeJsonAtomic } from './workspacePaths';
import { sendCurrentState, setGameEntryHistoryWithSeenIds, saveHistoryToDisk } from './gameStateSync';
import { sendBgmManifest, sendSfxManifest } from './mediaManifest';
import { resolvePythonCommand } from './skillScriptRunner';
import { commitGameState } from './stateManager';
import { replaceAdventure, replaceProblem, type ReplaceProblem } from './adventureReplace';
import { CHECKPOINT_MUTABLE_LEDGER_FILES } from './checkpointSnapshot';
import { resetGmBridgeSessions } from './gmBridgeRunner';
import {
    parseScenarioDirectorTemplate,
    pushScenarioDirectorToWebview,
    seedDirectorFromTemplate,
    validateScenarioDirectorBlock
} from './scenarioDirector';
import {
    applyScenarioLocaleOverlay,
    BUNDLED_SAMPLE_IDS,
    FORGE_NAMES_FILE,
    localizeSampleForge,
    OPTIONAL_PACK_FILES,
    resolveBundledSampleDir,
} from './scenarioPackCore';
import { isDebugScenarioPack } from './debugScenarioCore';
import { seedDebugScenarioWorldFromForge } from './debugScenarioRunnerCore';
import { isValidCharacterId } from './characterId';
import { addToParty, getActiveCharacterId, getCharacters, getPartyIds, saveCharacter, sendCharacterList, setActiveCharacter } from './characterManager';
import {
    parseProtagonistDraft,
    protagonistDraftToProfile,
    resolveUniqueCharacterId,
} from './protagonistBootstrapCore';
import {
    acquireModCanonicalAuthorization,
    getActiveModContributions,
    getModPresentationText,
    isModCanonicalAuthorizationCurrent,
} from './mods/modActivationGateHost';
import { runAcceptedTurnTimelineRestoreTransaction } from './acceptedTurnReplayGuard';

export { BUNDLED_SAMPLE_IDS, resolveBundledSampleDir } from './scenarioPackCore';

function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : undefined;
}

function localizeScenarioData(scenario: Record<string, unknown>): Record<string, unknown> {
    return applyScenarioLocaleOverlay(scenario, getConfiguredLocale());
}

function normalizeOpeningStatus(raw: unknown): Record<string, unknown> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return {};
    }
    const status = { ...(raw as Record<string, unknown>) };
    for (const field of ['condition', 'inventory', 'skills'] as const) {
        if (typeof status[field] === 'string' && status[field].trim()) {
            status[field] = [status[field].trim()];
        }
    }
    return status;
}

/** The player character a scenario brings: one that is here already, or a new one. Nothing if the player has another. */
function planStarter(scenario: Record<string, unknown>): { id: string; profile?: ReturnType<typeof protagonistDraftToProfile> } | undefined {
    const setup = asRecord(scenario.setup);
    const rawStarter = asRecord(setup?.playerCharacter);
    const draft = rawStarter && parseProtagonistDraft(rawStarter);
    if (!rawStarter || !draft) {
        return undefined;
    }

    const preferredId = typeof rawStarter.id === 'string' && isValidCharacterId(rawStarter.id.trim())
        ? rawStarter.id.trim()
        : undefined;
    const existing = getCharacters();
    const usablePlayerCharacters = existing.filter((character) =>
        character.controlledBy === 'player'
        && typeof character.name === 'string'
        && character.name.trim().length > 0
    );
    const reusablePlayer = usablePlayerCharacters.find((character) =>
        (preferredId && character.id === preferredId)
        || (
            typeof character.name === 'string'
            && character.name.trim().toLowerCase() === draft.name.trim().toLowerCase()
        )
    );
    if (reusablePlayer) {
        return { id: reusablePlayer.id };
    }
    if (usablePlayerCharacters.length > 0) {
        return undefined;
    }

    const takenIds = existing.map((character) => character.id);
    const id = preferredId && !takenIds.includes(preferredId)
        ? preferredId
        : resolveUniqueCharacterId(draft.name, takenIds);
    return { id, profile: protagonistDraftToProfile(draft, id) };
}

/** Saving a character only logs what went wrong, so each step is looked at afterwards. */
function writeStarter(starter: NonNullable<ReturnType<typeof planStarter>>, at: (file: string) => void): void {
    const saved = (ok: boolean) => { if (!ok) { throw new Error('not saved'); } };
    if (starter.profile) {
        at(`characters/${starter.id}.json`);
        saveCharacter(starter.profile);
        saved(getCharacters().some((character) => character.id === starter.id));
    }
    at('characters/active_character.txt');
    setActiveCharacter(starter.id);
    saved(getActiveCharacterId() === starter.id);
    at('characters/party.json');
    addToParty(starter.id);
    saved(getPartyIds().includes(starter.id));
}

function resolvePackageScenarioScript(): string | undefined {
    const candidates = [
        path.join(__dirname, '..', 'scripts', 'package_scenario.py'),
        path.join('C:', 'AI', 'text-adventure-vsce', 'scripts', 'package_scenario.py')
    ];
    for (const p of candidates) {
        if (fs.existsSync(p)) {
            return p;
        }
    }
    return undefined;
}

function validateScenarioData(scenario: Record<string, unknown>): string[] {
    const errors: string[] = [];
    if (scenario.format !== 'text-adventure-scenario/1.0') {
        errors.push('format must be text-adventure-scenario/1.0');
    }
    const meta = scenario.meta as Record<string, unknown> | undefined;
    if (!meta?.title) {
        errors.push('meta.title is required');
    }
    const opening = scenario.opening as Record<string, unknown> | undefined;
    if (!opening?.narrative) {
        errors.push('opening.narrative is required');
    }
    if (scenario.director !== undefined) {
        errors.push(...validateScenarioDirectorBlock(scenario.director));
    }
    return errors;
}

/** Optional, scenario-authored initial caravan state. This is deliberately
 * data-only: it does not calculate prices, travel, food, or world time. */
function normalizeOpeningCommerce(raw: unknown): Record<string, unknown> | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return undefined; }
    const source = raw as Record<string, unknown>;
    if (typeof source.credits !== 'number' || !Number.isFinite(source.credits)) { return undefined; }
    const cargo = Array.isArray(source.cargo)
        ? source.cargo
            .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object' && !Array.isArray(entry))
            .filter((entry) => typeof entry.commodityId === 'string' && typeof entry.qty === 'number' && Number.isFinite(entry.qty))
            .slice(0, 24)
            .map((entry) => ({ commodityId: entry.commodityId, qty: Math.max(0, Math.floor(entry.qty as number)) }))
        : [];
    return {
        credits: Math.max(0, Math.floor(source.credits)),
        cargo,
        transportId: typeof source.transportId === 'string' && source.transportId ? source.transportId : 'wagon',
        food: typeof source.food === 'number' && Number.isFinite(source.food) ? Math.max(0, Math.floor(source.food)) : 30,
        playerRole: typeof source.playerRole === 'string' && source.playerRole ? source.playerRole : 'merchant',
    };
}

function normalizeOpeningWorld(raw: unknown): Record<string, unknown> | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return undefined; }
    const source = raw as Record<string, unknown>;
    if (typeof source.currentLocationId !== 'string' || !source.currentLocationId) { return undefined; }
    // A scenario may explicitly publish its starting route without claiming visits.
    const discoveredRegionIds = Array.isArray(source.discoveredRegionIds)
        ? [...new Set(source.discoveredRegionIds.filter((id): id is string =>
            typeof id === 'string' && id.trim().length > 0).map(id => id.trim()))]
        : undefined;
    return { currentLocationId: source.currentLocationId,
        ...(discoveredRegionIds ? { discoveredRegionIds } : {}) };
}

/** Every file in a folder of the pack, relative to it. */
function filesIn(folder: string, base = ''): string[] {
    if (!fs.existsSync(folder)) {
        return [];
    }
    return fs.readdirSync(folder).flatMap(element => fs.lstatSync(path.join(folder, element)).isDirectory()
        ? filesIn(path.join(folder, element), path.join(base, element))
        : [path.join(base, element)]);
}

/** Says why, and what became of the adventure that is there. */
function refuseScenario(problem: ReplaceProblem, rescue?: string): false {
    const reason = t(`extension.parlorPromote.why.${problem.kind}`, 'file' in problem ? { file: problem.file } : {});
    void vscode.window.showErrorMessage(rescue
        ? t('extension.error.scenarioNotRestored', { reason, folder: rescue })
        : t('extension.error.scenarioNotLoaded', { reason }), { modal: true });
    return false;
}

/** Asked before the question about the adventure that is there. An empty folder is left untouched. */
function adventureCanBeReplaced(wsPath: string): boolean {
    const problem = fs.existsSync(path.join(wsPath, 'game_state.json')) ? replaceProblem(wsPath) : undefined;
    return problem ? refuseScenario(problem) : true;
}

async function confirmScenarioReset(wsPath: string): Promise<boolean> {
    const statePath = path.join(wsPath, 'game_state.json');
    let hasProgress = false;
    if (fs.existsSync(statePath)) {
        try {
            const raw = JSON.parse(fs.readFileSync(statePath, 'utf-8')) as Record<string, unknown>;
            const entries = raw.entries;
            hasProgress = Array.isArray(entries) && entries.length > 0;
        } catch {
            hasProgress = true;
        }
    }
    if (!hasProgress) {
        return true;
    }
    const yes = t('extension.scenario.resetYes') || 'Yes';
    const resetConfirm = await vscode.window.showWarningMessage(
        t('extension.scenario.resetConfirm') || 'Loading a new scenario pack will reset your current game progress and history. Do you want to proceed?',
        { modal: true },
        yes,
        t('extension.scenario.resetNo') || 'No'
    );
    return resetConfirm === yes;
}

/** Load scenario.json (+ optional world/media files) from a pack directory into the workspace. */
export async function loadScenarioPackFromDir(dir: string, opts?: { firstSessionHint?: boolean }): Promise<boolean> {
    if (!vscode.workspace.isTrusted) { return false; }
    const wsPath = getWorkspacePath();
    if (!wsPath) {
        vscode.window.showWarningMessage(t('extension.error.workspaceRequired'));
        return false;
    }
    // A declared MOD must never enter the legacy recursive folder-copy importer.
    if (isDeclaredModFolder(dir)) {
        vscode.window.showErrorMessage('LoreRelay: select a locked MOD scenario instead of importing its package folder.');
        return false;
    }
    const modAuthorization = await acquireModCanonicalAuthorization(wsPath);
    if (!modAuthorization || !isModCanonicalAuthorizationCurrent(modAuthorization)) {
        vscode.window.showErrorMessage('LoreRelay: Safe Mode blocks scenario activation until the MOD lock is repaired.');
        return false;
    }

    const scenarioPath = path.join(dir, 'scenario.json');
    if (!fs.existsSync(scenarioPath)) {
        vscode.window.showErrorMessage(t('extension.error.scenarioMissing'));
        return false;
    }

    let scenario: Record<string, unknown>;
    try {
        scenario = JSON.parse(fs.readFileSync(scenarioPath, 'utf-8')) as Record<string, unknown>;
    } catch (e) {
        vscode.window.showErrorMessage(t('extension.error.scenarioReadFailed', { error: String(e) }));
        return false;
    }

    const localizedScenario = localizeScenarioData(scenario);
    const opening = (localizedScenario.opening || {}) as Record<string, unknown>;
    const setup = (localizedScenario.setup || {}) as Record<string, unknown>;
    const meta = (localizedScenario.meta || {}) as Record<string, unknown>;
    const openingStatus = normalizeOpeningStatus(opening.status);

    const modContext = modAuthorization.mode === 'modded'
        ? { ...modAuthorization.modContext }
        : undefined;
    const openingEntry = {
        id: 'scenario-opening',
        role: 'gm' as const,
        sender: 'Game Master',
        content: typeof opening.narrative === 'string' && opening.narrative
            ? opening.narrative
            : t('extension.scenario.openingFallback', {
                title: String(meta.title || t('extension.scenario.defaultTitle'))
            }),
        ...(modContext ? { modContext } : {}),
    };
    const state: Record<string, unknown> = {
        entries: [openingEntry],
        status: openingStatus,
        options: Array.isArray(opening.options) ? opening.options : [],
        theme: setup.theme || 'fantasy',
        summary: typeof opening.summary === 'string' ? opening.summary.slice(0, 20000) : '',
    };
    const openingCommerce = normalizeOpeningCommerce(opening.commerce);
    if (openingCommerce) { state.commerce = openingCommerce; }
    const openingWorld = normalizeOpeningWorld(opening.world);
    if (openingWorld) { state.world = openingWorld; }
    if (opening.bgm) { state.bgm = opening.bgm; }
    if (opening.sfx) { state.sfx = opening.sfx; }

    const directorTemplate = parseScenarioDirectorTemplate(
        localizedScenario.director as Record<string, unknown> | undefined,
        meta
    );
    if (directorTemplate) {
        state.director = seedDirectorFromTemplate(directorTemplate);
    }

    if (isDebugScenarioPack(meta)) {
        const forgePath = path.join(dir, 'world_forge.json');
        if (fs.existsSync(forgePath)) {
            try {
                const forgeRaw = JSON.parse(fs.readFileSync(forgePath, 'utf-8'));
                Object.assign(state, seedDebugScenarioWorldFromForge(state, forgeRaw));
            } catch { /* ignore */ }
        }
    }

    // The whole pack is read before anything here is touched.
    const own = path.resolve(dir) === path.resolve(wsPath);
    const packFiles: { name: string; bytes: Buffer }[] = [];
    const assets: { name: string; from: string }[] = [];
    const notes: string[] = [];
    let starter: ReturnType<typeof planStarter>;
    try {
        for (const name of OPTIONAL_PACK_FILES) {
            const src = path.join(dir, name);
            if (fs.existsSync(src)) { packFiles.push({ name, bytes: fs.readFileSync(src) }); }
        }
        const forge = packFiles.find(file => file.name === 'world_forge.json');
        const forgeNames = path.join(dir, FORGE_NAMES_FILE);
        if (forge && fs.existsSync(forgeNames)) {
            forge.bytes = Buffer.from(JSON.stringify(localizeSampleForge(
                JSON.parse(forge.bytes.toString('utf-8')), JSON.parse(fs.readFileSync(forgeNames, 'utf-8')), getConfiguredLocale()), null, 2));
        }
        for (const kind of ['bgm', 'sfx']) {
            const manifest = path.join(dir, `${kind}.json`);
            if (fs.existsSync(manifest)) {
                assets.push({ name: path.join('scenario_assets', `${kind}.json`), from: manifest });
                notes.push(t(kind === 'bgm' ? 'extension.scenario.notesBgm' : 'extension.scenario.notesSe'));
            }
            assets.push(...filesIn(path.join(dir, kind)).map(name => ({ name: path.join('scenario_assets', kind, name), from: path.join(dir, kind, name) })));
        }
        starter = planStarter(localizedScenario);
    } catch (e) {
        vscode.window.showErrorMessage(t('extension.error.scenarioReadFailed', { error: String(e) }));
        return false;
    }
    const brings = (name: string) => packFiles.some(file => file.name === name);
    // A world of its own: the old one's records, kit and map picture are no part of it. Without one, the world that is here stays, with everything in it.
    const past = !own && brings('world_forge.json')
        ? [...CHECKPOINT_MUTABLE_LEDGER_FILES, 'campaign_kit.json', 'world_map.layout.png', 'world_map.png'].filter(name => !brings(name))
        : [];
    const stillAllowed = () => {
        if (!isModCanonicalAuthorizationCurrent(modAuthorization)) { throw new Error('MOD activation authorization changed during scenario activation'); }
    };

    const saved = await replaceAdventure(wsPath, {
        source: 'scenario-load',
        gameState: state,
        files: [
            'scenario.json', 'game_rules.json', ...packFiles.map(file => file.name), ...past, ...assets.map(asset => asset.name),
            ...(starter ? [`characters/${starter.id}.json`, 'characters/active_character.txt', 'characters/party.json'] : []),
        ],
        write: (at, story) => {
            at('mod-lock.json');
            stillAllowed();
            story();
            if (starter) { writeStarter(starter, at); }
            if (!own) {
                // Keep the workspace-local scenario copy aligned with the active locale,
                // otherwise bundled demos reopen with mixed-language context.
                at('scenario.json');
                writeJsonAtomic(path.join(wsPath, 'scenario.json'), localizedScenario);
            }
            for (const { name, bytes } of packFiles) {
                at(name);
                if (!own || name === 'world_forge.json') { fs.writeFileSync(path.join(wsPath, name), bytes); }
            }
            for (const name of past) {
                at(name);
                if (fs.existsSync(path.join(wsPath, name))) { fs.renameSync(path.join(wsPath, name), path.join(wsPath, `${name}.bak`)); }
            }
            // The folder may still hold the rules of the adventure before. A pack with rules of its own says how it is played; a sample is a new adventure.
            at('game_rules.json');
            clearGameRulesCache();
            if ((!brings('game_rules.json') || (opts?.firstSessionHint && loadGameRules().playStyle === 'unset'))
                // The old world's kit would come back by its name; without one, a kit goes by the new world.
                && !saveGameRules({ ...newAdventureRules('techniques'), ...(past.includes('campaign_kit.json') ? { campaignKitId: '' } : {}) })) {
                throw new Error('not saved');
            }
            for (const { name, from } of assets) {
                at(name);
                fs.mkdirSync(path.dirname(path.join(wsPath, name)), { recursive: true });
                fs.copyFileSync(from, path.join(wsPath, name));
            }
            at('mod-lock.json');
            stillAllowed();
        },
    });
    if (!saved.ok) {
        sendCharacterList();
        return refuseScenario(saved.problem, saved.rescue);
    }
    resetGmBridgeSessions();

    // Settings, not part of the adventure: the scenario is loaded even if one cannot be written.
    const config = vscode.workspace.getConfiguration('textAdventure');
    for (const kind of ['bgm', 'sfx']) {
        const manifest = path.join('scenario_assets', `${kind}.json`);
        if (!assets.some(asset => asset.name === manifest)) { continue; }
        try { await config.update(`${kind}.manifestPath`, path.join(wsPath, manifest), vscode.ConfigurationTarget.Workspace); }
        catch (e) { vscode.window.showWarningMessage(t('extension.error.scenarioWriteFailed', { error: String(e) })); }
    }

    await vscode.commands.executeCommand('textadventure.openGame');
    await sendCurrentState(0, true);
    // Starter creation can happen before the panel exists, so re-send once the game view is open.
    sendCharacterList();
    sendBgmManifest();
    sendSfxManifest();
    pushScenarioDirectorToWebview();

    const extra = notes.length
        ? t('extension.info.scenarioExtra', { notes: notes.join(' / ') })
        : '';
    const title = String(meta.title || t('extension.scenario.defaultTitle'));
    const msgKey = opts?.firstSessionHint
        ? 'extension.info.firstSessionDemoLoaded'
        : 'extension.info.scenarioLoaded';
    vscode.window.showInformationMessage(t(msgKey, { title, extra }));
    return true;
}

/** Load a bundled sample scenario (Start Hub demo, no folder picker). */
export async function loadBundledSampleScenario(sampleId: string): Promise<void> {
    if (!vscode.workspace.isTrusted) {
        vscode.window.showWarningMessage(t('extension.error.untrustedWorkspace'));
        return;
    }

    const wsPath = getWorkspacePath();
    if (!wsPath) {
        vscode.window.showWarningMessage(t('extension.error.workspaceRequired'));
        return;
    }

    const dir = resolveBundledSampleDir(sampleId);
    if (!dir) {
        vscode.window.showErrorMessage(t('extension.error.bundledSampleMissing', { id: sampleId }));
        return;
    }

    if (!adventureCanBeReplaced(wsPath) || !(await confirmScenarioReset(wsPath))) {
        return;
    }

    await loadScenarioPackFromDir(dir, { firstSessionHint: true });
}

/** シナリオパック（scenario.json を含むフォルダ）を読み込み、開始シーンをUIに表示する。 */
export async function loadScenarioPack(): Promise<void> {
    if (!vscode.workspace.isTrusted) {
        vscode.window.showWarningMessage(t('extension.error.untrustedWorkspace'));
        return;
    }

    const wsPath = getWorkspacePath();
    if (!wsPath) {
        vscode.window.showWarningMessage(t('extension.error.workspaceRequired'));
        return;
    }

    const registry = getActiveModContributions(wsPath);
    if (registry?.scenarios.length) {
        const selected = await vscode.window.showQuickPick([
            { label: t('extension.scenario.openLabel'), scenarioId: '' },
            ...registry.scenarios.map(entry => ({
                label: getModPresentationText(wsPath, entry.id, 'name', getConfiguredLocale()) ?? entry.value.meta.title,
                description: entry.id,
                detail: getModPresentationText(wsPath, entry.id, 'description', getConfiguredLocale()),
                scenarioId: entry.id,
            })),
        ], { title: t('extension.scenario.openTitle') });
        if (!selected) return;
        if (selected.scenarioId) {
            await loadActiveModScenario(selected.scenarioId, registry.lockFingerprint);
            return;
        }
    }

    if (!adventureCanBeReplaced(wsPath) || !(await confirmScenarioReset(wsPath))) {
        return;
    }

    const picked = await vscode.window.showOpenDialog({
        canSelectFolders: true,
        canSelectFiles: false,
        canSelectMany: false,
        title: t('extension.scenario.openTitle'),
        openLabel: t('extension.scenario.openLabel')
    });
    if (!picked || picked.length === 0) { return; }

    await loadScenarioPackFromDir(picked[0].fsPath);
}

function isDeclaredModFolder(directory: string): boolean {
    try {
        let current = fs.realpathSync(directory);
        for (let depth = 0; depth < 64; depth++) {
            if (fs.existsSync(path.join(current, 'lorerelay.mod.json'))) return true;
            const parent = path.dirname(current);
            if (parent === current) return false;
            current = parent;
        }
    } catch { /* fail closed for uninspectable roots */ }
    return true;
}

function isPristineModCampaign(workspaceRoot: string, transactionStarted = false): boolean {
    // Conservative new-campaign contract: no prior state, history, ledgers or character files.
    // Never interpret malformed/empty existing campaign files as permission to replace them.
    try {
        if (fs.readdirSync(workspaceRoot).some(name => !['.text-adventure', '.vscode'].includes(name))) return false;
        const campaignDir = path.join(workspaceRoot, '.text-adventure');
        return fs.readdirSync(campaignDir).every(name => ['mod-profile.json', 'mod-lock.json', 'mods'].includes(name)
            || (transactionStarted && name === 'runtime'));
    } catch {
        return false;
    }
}

/** Only an explicit selection in a new, locked campaign can initialize MOD scenario state. */
export async function loadActiveModScenario(id: string, expectedLockFingerprint: string): Promise<boolean> {
    const ws = getWorkspacePath();
    if (!ws || !vscode.workspace.isTrusted) return false;
    const authorization = await acquireModCanonicalAuthorization(ws);
    const registry = getActiveModContributions(ws);
    const selected = registry?.scenarios.find(entry => entry.id === id);
    if (!authorization || authorization.mode !== 'modded' || !selected
        || registry?.lockFingerprint !== expectedLockFingerprint || !isModCanonicalAuthorizationCurrent(authorization)
        || !isPristineModCampaign(ws)) {
        vscode.window.showErrorMessage('LoreRelay: MOD scenarios require a new empty campaign and the unchanged active lock.');
        return false;
    }
    const scenario = selected.value;
    const openingEntry = {
        id: 'scenario-opening', role: 'gm' as const, sender: 'Game Master',
        content: scenario.opening.narrative, modContext: { ...authorization.modContext },
    };
    const result = await runAcceptedTurnTimelineRestoreTransaction(ws, 'mod-scenario-new-campaign', () => {
        if (!isPristineModCampaign(ws, true) || !isModCanonicalAuthorizationCurrent(authorization)) throw new Error('MOD scenario authorization changed');
        const commit = commitGameState({
            entries: [openingEntry], status: {}, options: scenario.opening.options ?? [],
            theme: scenario.setup?.theme ?? 'fantasy', summary: scenario.opening.summary ?? '',
        }, { mergeProfile: 'replace', navigationPublication: 'campaign-reset', runtimeAcceptedTurnWitnessMode: 'clear' });
        if (!commit.ok) throw new Error('MOD scenario state commit rejected');
        if (!isModCanonicalAuthorizationCurrent(authorization)) throw new Error('MOD scenario history authorization changed');
        setGameEntryHistoryWithSeenIds([openingEntry]);
        if (!saveHistoryToDisk()) throw new Error('MOD scenario history write rejected');
        resetGmBridgeSessions();
    });
    if (!('ok' in result) || !result.ok) {
        vscode.window.showErrorMessage('LoreRelay: MOD scenario initialization failed; campaign repair is required.');
        return false;
    }
    await vscode.commands.executeCommand('textadventure.openGame');
    await sendCurrentState(0, true);
    return true;
}

export async function validateScenarioPack(): Promise<void> {
    if (!vscode.workspace.isTrusted) {
        vscode.window.showWarningMessage(t('extension.error.untrustedWorkspace'));
        return;
    }

    const picked = await vscode.window.showOpenDialog({
        canSelectFolders: true,
        canSelectFiles: false,
        canSelectMany: false,
        title: t('extension.scenario.validateTitle'),
        openLabel: t('extension.scenario.validateLabel')
    });
    if (!picked?.length) {
        return;
    }
    const dir = picked[0].fsPath;
    const scenarioPath = path.join(dir, 'scenario.json');
    if (!fs.existsSync(scenarioPath)) {
        vscode.window.showErrorMessage(t('extension.error.scenarioMissing'));
        return;
    }
    try {
        const scenario = JSON.parse(fs.readFileSync(scenarioPath, 'utf-8')) as Record<string, unknown>;
        const errors = validateScenarioData(scenario);
        const workshopPath = path.join(dir, 'workshop.json');
        const hasWorkshop = fs.existsSync(workshopPath);
        if (errors.length) {
            vscode.window.showWarningMessage(t('extension.warning.scenarioInvalid', { errors: errors.join('; ') }));
            return;
        }
        const title = (scenario.meta as Record<string, unknown>)?.title || dir;
        vscode.window.showInformationMessage(
            t('extension.info.scenarioValid', { title: String(title), workshop: hasWorkshop ? 'yes' : 'no' })
        );
    } catch (e) {
        vscode.window.showErrorMessage(t('extension.error.scenarioReadFailed', { error: String(e) }));
    }
}

export async function exportScenarioPack(): Promise<void> {
    if (!vscode.workspace.isTrusted) {
        vscode.window.showWarningMessage(t('extension.error.untrustedWorkspace'));
        return;
    }

    const picked = await vscode.window.showOpenDialog({
        canSelectFolders: true,
        canSelectFiles: false,
        canSelectMany: false,
        title: t('extension.scenario.exportTitle'),
        openLabel: t('extension.scenario.exportLabel')
    });
    if (!picked?.length) {
        return;
    }
    const dir = picked[0].fsPath;
    const scenarioPath = path.join(dir, 'scenario.json');
    if (!fs.existsSync(scenarioPath)) {
        vscode.window.showErrorMessage(t('extension.error.scenarioMissing'));
        return;
    }
    try {
        const scenario = JSON.parse(fs.readFileSync(scenarioPath, 'utf-8')) as Record<string, unknown>;
        const errors = validateScenarioData(scenario);
        if (errors.length) {
            vscode.window.showWarningMessage(t('extension.warning.scenarioInvalid', { errors: errors.join('; ') }));
            return;
        }
    } catch (e) {
        vscode.window.showErrorMessage(t('extension.error.scenarioReadFailed', { error: String(e) }));
        return;
    }

    const defaultName = `${path.basename(dir)}.zip`;
    const outPick = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(path.join(dir, defaultName)),
        filters: { 'ZIP': ['zip'] },
        title: t('extension.scenario.exportSaveTitle')
    });
    if (!outPick) {
        return;
    }

    const script = resolvePackageScenarioScript();
    if (!script) {
        vscode.window.showErrorMessage(t('extension.error.packageScriptNotFound'));
        return;
    }
    const python = resolvePythonCommand();
    const result = spawnSync(python, [script, '--dir', dir, '--out', outPick.fsPath], {
        cwd: dir,
        encoding: 'utf-8'
    });
    if (result.status !== 0) {
        vscode.window.showErrorMessage(t('extension.error.scenarioExportFailed', {
            error: (result.stderr || result.stdout || '').trim() || String(result.status)
        }));
        return;
    }
    const title = (JSON.parse(fs.readFileSync(scenarioPath, 'utf-8')) as Record<string, unknown>).meta as Record<string, unknown>;
    vscode.window.showInformationMessage(
        t('extension.info.scenarioExported', { title: String(title?.title || path.basename(dir)), path: outPick.fsPath })
    );
}
