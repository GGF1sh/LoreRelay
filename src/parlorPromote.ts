import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { t, getConfiguredLocale } from './i18n';
import type { GameRules } from './gameRules';
import { getActiveCharacterProfile, getCharacters } from './characterManager';
import { cardCharName, expandCardText, playerWord } from './characterCardCore';
import { getGameStatePath, getWorkspacePath, writeJsonAtomic } from './workspacePaths';
import { loadParlorSession } from './parlorSession';
import { getCharacterParlorSessionFilename } from './parlorSessionCore';
import { loadPlayerPersona } from './persona';
import {
    decideParlorPromotePath,
    resolveParlorCampaignTransition,
    runParlorPromoteCore,
    type ParlorCampaignTransitionView,
    type ParlorPromoteIntent,
} from './parlorPromoteCore';
import { loadExperienceConfig, saveExperienceConfig } from './experience';
import { replaceAdventure, replaceProblem, type ReplaceProblem } from './adventureReplace';
import { saveGameRules } from './gameRules';
import { resetGmBridgeSessions } from './gmBridgeRunner';
import { validateGameState } from './validateGameState';
import { demoteToParlorMode, sendExperienceProfileToWebview } from './parlorBridge';
import { getGameEntryHistory } from './gameStateSync';

export interface PromoteParlorResult {
    ok: boolean;
    error?: string;
}

export interface PromoteParlorOptions {
    /** Webview/command intent. Default auto preserves QuickPick frozen choice. */
    intent?: ParlorPromoteIntent;
}

/** Says why, and what became of the adventure that is there. */
function refusePromotion(problem: ReplaceProblem, rescue?: string): PromoteParlorResult {
    const reason = t(`extension.parlorPromote.why.${problem.kind}`, 'file' in problem ? { file: problem.file } : {});
    // In a box of its own: a passing notice cuts off the part about the adventure that is there.
    void vscode.window.showErrorMessage(rescue
        ? t('extension.error.parlorPromoteNotRestored', { reason, folder: rescue })
        : t('extension.error.parlorPromoteFailed', { reason }), { modal: true });
    return { ok: false, error: problem.kind };
}

async function confirmOverwriteCampaign(): Promise<boolean> {
    const statePath = getGameStatePath();
    if (!statePath || !fs.existsSync(statePath)) {
        return true;
    }
    const choice = await vscode.window.showWarningMessage(
        t('extension.warning.parlorPromoteOverwrite'),
        { modal: true },
        t('extension.confirm.overwrite'),
        t('extension.confirm.cancel')
    );
    return choice === t('extension.confirm.overwrite');
}

function readCampaignTransitionState(characterId?: string): {
    hasGameState: boolean;
    hasFrozenCampaign: boolean;
    parlorMessageCount: number;
    transition: ParlorCampaignTransitionView;
} {
    const experience = loadExperienceConfig();
    const statePath = getGameStatePath();
    const hasGameState = Boolean(statePath && fs.existsSync(statePath));
    const hasFrozenCampaign = Boolean(experience.campaign?.frozenAt && hasGameState);
    let parlorMessageCount = 0;
    if (characterId) {
        const session = loadParlorSession(characterId);
        parlorMessageCount = session?.messages?.length ?? 0;
    }
    const transition = resolveParlorCampaignTransition({
        hasGameState,
        hasFrozenCampaign,
        parlorMessageCount,
    });
    return { hasGameState, hasFrozenCampaign, parlorMessageCount, transition };
}

/** Resume a frozen Campaign without rewriting scenario/game_state/game_rules. */
export function resumeFrozenCampaign(): PromoteParlorResult {
    const experience = loadExperienceConfig();
    const statePath = getGameStatePath();
    const hasGameState = Boolean(statePath && fs.existsSync(statePath));
    const hasFrozenCampaign = Boolean(experience.campaign?.frozenAt && hasGameState);
    if (!hasFrozenCampaign) {
        return { ok: false, error: 'no_frozen' };
    }
    saveExperienceConfig({ profile: 'campaign', campaign: { frozenAt: null } });
    sendExperienceProfileToWebview();
    vscode.window.showInformationMessage(t('extension.info.parlorPromoteResumed'));
    return { ok: true };
}

export async function promoteParlorToCampaign(
    options?: PromoteParlorOptions
): Promise<PromoteParlorResult> {
    const ws = getWorkspacePath();
    const character = getActiveCharacterProfile();
    const { hasGameState, hasFrozenCampaign, parlorMessageCount } = readCampaignTransitionState(
        character?.id
    );
    const decision = decideParlorPromotePath({
        hasWorkspace: Boolean(ws),
        hasCharacter: Boolean(character),
        hasGameState,
        hasFrozenCampaign,
        parlorMessageCount,
        intent: options?.intent,
    });

    if (decision.action === 'reject_no_workspace') {
        vscode.window.showWarningMessage(t('extension.error.workspaceRequired'));
        return { ok: false, error: 'no_workspace' };
    }
    if (decision.action === 'reject_no_character') {
        vscode.window.showWarningMessage(t('extension.error.parlorNeedsCharacter'));
        return { ok: false, error: 'no_character' };
    }
    if (decision.action === 'reject_no_frozen') {
        vscode.window.showWarningMessage(t('extension.error.parlorPromoteNoFrozen'));
        return { ok: false, error: 'no_frozen' };
    }
    if (decision.action === 'reject_empty_session') {
        vscode.window.showWarningMessage(t('extension.error.parlorPromoteEmpty'));
        return { ok: false, error: 'empty_session' };
    }
    if (decision.action === 'resume') {
        return resumeFrozenCampaign();
    }

    let proceedFresh = decision.action === 'fresh';
    if (decision.action === 'offer_frozen_choice') {
        const picks: Array<{ label: string; id: 'resume' | 'fresh' }> = [
            { label: t('extension.parlorPromote.resumeFrozen'), id: 'resume' },
        ];
        if (decision.allowFresh) {
            picks.push({ label: t('extension.parlorPromote.freshPromote'), id: 'fresh' });
        }
        const resumePick = await vscode.window.showQuickPick(picks, {
            title: t('extension.parlorPromote.frozenTitle'),
        });
        if (!resumePick) {
            return { ok: false, error: 'cancelled' };
        }
        if (resumePick.id === 'resume') {
            return resumeFrozenCampaign();
        }
        proceedFresh = true;
    }

    if (!proceedFresh || !ws || !character) {
        return { ok: false, error: 'cancelled' };
    }

    // Fresh creation always re-validates a non-empty session (messages required).
    const session = loadParlorSession(character.id);
    if (!session || session.messages.length === 0) {
        vscode.window.showWarningMessage(t('extension.error.parlorPromoteEmpty'));
        return { ok: false, error: 'empty_session' };
    }

    // Before the questions, so that nobody answers them for nothing.
    const refused = replaceProblem(ws);
    if (refused) {
        return refusePromotion(refused);
    }

    const defaultTitle = `${character.name} — Campaign`;
    const title = await vscode.window.showInputBox({
        title: t('extension.parlorPromote.title'),
        prompt: t('extension.parlorPromote.titlePrompt'),
        value: defaultTitle,
        validateInput: (v) => (v.trim() ? undefined : t('extension.error.inputEmpty')),
    });
    if (!title?.trim()) {
        return { ok: false, error: 'cancelled' };
    }

    const historyPick = await vscode.window.showQuickPick(
        [
            { label: t('extension.parlorPromote.historyInclude'), id: 'include' as const },
            { label: t('extension.parlorPromote.historySummaryOnly'), id: 'summary' as const },
        ],
        { title: t('extension.parlorPromote.historyTitle') }
    );
    if (!historyPick) {
        return { ok: false, error: 'cancelled' };
    }

    const stylePick = await vscode.window.showQuickPick(
        [
            { label: t('webview.playStyle.techniques'), description: t('extension.parlorPromote.withoutHp'), detail: t('webview.playStyle.techniquesDesc'), playStyle: 'techniques' as const, rpg: false },
            { label: t('webview.playStyle.techniques'), description: t('extension.parlorPromote.withHp'), detail: t('webview.playStyle.techniquesDesc'), playStyle: 'techniques' as const, rpg: true },
            { label: t('webview.playStyle.stats'), description: t('extension.parlorPromote.withoutHp'), detail: `${t('webview.playStyle.statsDesc')} ${t('webview.stats.later')}`, playStyle: 'stats' as const, rpg: false },
            { label: t('webview.playStyle.story'), detail: t('webview.playStyle.storyDesc'), playStyle: 'story' as const, rpg: false },
        ],
        { title: t('webview.playStyle.title') }
    );
    if (!stylePick) {
        return { ok: false, error: 'cancelled' };
    }

    const forgePick = await vscode.window.showQuickPick(
        [
            { label: t('extension.parlorPromote.forgeOff'), id: false as const },
            { label: t('extension.parlorPromote.forgeOn'), id: true as const },
        ],
        { title: t('extension.parlorPromote.forgeTitle') }
    );
    if (!forgePick) {
        return { ok: false, error: 'cancelled' };
    }

    if (!(await confirmOverwriteCampaign())) {
        return { ok: false, error: 'cancelled' };
    }

    const locale = getConfiguredLocale();
    const persona = loadPlayerPersona();
    const names = { char: cardCharName(character), user: persona.name || playerWord(locale) };
    const output = runParlorPromoteCore({
        session,
        character: {
            id: character.id,
            name: character.name,
            description: expandCardText(character.description, names),
            personality: expandCardText(character.personality, names),
            scenario: expandCardText(character.stSource?.scenario, names) || undefined,
        },
        persona,
        options: {
            campaignTitle: title.trim(),
            includeRecentHistory: historyPick.id === 'include',
            enableRpgMechanics: stylePick.rpg,
            playStyle: stylePick.playStyle,
            enableWorldForge: forgePick.id,
            locale,
        },
    });

    const validationErrors = validateGameState(output.gameState);
    if (validationErrors.length > 0) {
        console.error('[LoreRelay] Parlor promote validation:', validationErrors.slice(0, 5).join('; '));
    }

    const saved = await replaceAdventure(ws, {
        source: 'parlor-promote',
        gameState: output.gameState,
        files: ['game_rules.json', 'scenario.json', 'experience.json'],
        write: (at, story) => {
            at('game_rules.json');
            if (!saveGameRules(output.gameRules as Partial<GameRules>)) throw new Error('not saved');
            story();
            at('scenario.json');
            writeJsonAtomic(path.join(ws, 'scenario.json'), output.scenario, true);
            // Last, because it is what turns the screen to the adventure.
            at('experience.json');
            saveExperienceConfig({
                profile: 'campaign',
                campaign: { frozenAt: null },
                lastParlorSnapshot: {
                    promotedAt: new Date().toISOString(),
                    parlorSessionPath: getCharacterParlorSessionFilename(character.id),
                    characterId: character.id,
                },
            });
        },
    });
    if (!saved.ok) {
        return refusePromotion(saved.problem, saved.rescue);
    }
    resetGmBridgeSessions();

    sendExperienceProfileToWebview();
    vscode.window.showInformationMessage(t('extension.info.parlorPromoteDone', { title: title.trim() }));
    return { ok: true };
}

export async function demoteCampaignToParlorWithPrompt(): Promise<boolean> {
    let importHistory = false;
    const entries = getGameEntryHistory();
    if (entries.length > 0) {
        const pick = await vscode.window.showQuickPick(
            [
                { label: t('extension.parlorDemote.importYes'), id: true as const },
                { label: t('extension.parlorDemote.importNo'), id: false as const },
            ],
            { title: t('extension.parlorDemote.importTitle') }
        );
        if (!pick) {
            return false;
        }
        importHistory = pick.id;
    }
    const characterId = await pickParlorCharacterForDemote();
    if (!characterId) {
        vscode.window.showWarningMessage(t('extension.error.parlorNeedsCharacter'));
        return false;
    }
    return demoteToParlorMode(characterId, importHistory);
}

export async function pickParlorCharacterForDemote(): Promise<string | undefined> {
    const chars = getCharacters();
    if (chars.length === 0) {
        return undefined;
    }
    if (chars.length === 1) {
        return chars[0].id;
    }
    const picked = await vscode.window.showQuickPick(
        chars.map((c) => ({ label: c.name, description: c.id, id: c.id })),
        { title: t('extension.parlorDemote.pickCharacter') }
    );
    return picked?.id;
}
