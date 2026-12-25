import * as vscode from 'vscode';
import { configureAntigravityGm, configureClaudeGm, configureCodexGm, configureDeepSeekGm, configureGrokGm, savedGmModel } from './gmConnectionHost';
import { gmStatus, isConnectedGm, type GmStatus } from './gmStatusCore';
import { lastGmTurn } from './gmStatus';
import { getGmProvider, getWorkspacePath } from './workspacePaths';
import { t } from './i18n';

const settings = () => vscode.workspace.getConfiguration('textAdventure');

function picked(key: string): boolean {
    const value = settings().inspect?.(key);
    return [value?.workspaceFolderValue, value?.workspaceValue, value?.globalValue].some(item => item !== undefined);
}

export function currentGmStatus(): GmStatus {
    const provider = getGmProvider();
    const model = isConnectedGm(provider) ? savedGmModel(provider) : undefined;
    return gmStatus({
        provider, model, saved: model !== undefined,
        chosen: picked('gmBridge.provider') || picked('grokBridge.enabled'),
        relay: settings().get<boolean>('antigravityRelay.enabled', false),
        folder: Boolean(getWorkspacePath()),
        last: lastGmTurn(),
    });
}

const target = () => (vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
const useProvider = (id: string) => async () => { await settings().update('gmBridge.provider', id, target()); };
const SETUP: Record<string, () => Promise<void>> = {
    'grok-acp': configureGrokGm,
    'claude-code-subscription': configureClaudeGm,
    'codex-app-server': configureCodexGm,
    'antigravity-cli': configureAntigravityGm,
    'deepseek-api': configureDeepSeekGm,
    'vscode-lm': useProvider('vscode-lm'),
    clipboard: useProvider('clipboard'),
};

/** Only the ways to get a GM. Advisers and spectators stay under "AI connections". */
export async function chooseGm(): Promise<void> {
    const current = currentGmStatus();
    const text = (id: string, part: string) => t(['extension', 'gmChoose', id, part].join('.'));
    const items = Object.keys(SETUP).map(id => ({
        id, label: text(id, 'name'), detail: text(id, 'detail'),
        description: current.state !== 'unset' && current.provider === id ? t('extension.gmChoose.current') : '',
    }));
    items.push({ id: 'other', label: text('other', 'name'), detail: text('other', 'detail'), description: '' });
    const choice = await vscode.window.showQuickPick(items, { title: t('extension.gmChoose.title'), placeHolder: t('extension.gmChoose.hint') });
    if (!choice) { return; }
    if (choice.id === 'other') {
        await vscode.commands.executeCommand('workbench.action.openSettings', 'textAdventure.gmBridge');
        return;
    }
    await SETUP[choice.id]();
    // Whoever chose a GM here wants its replies, not a request to carry to Antigravity by hand.
    if (current.provider === 'relay' && getGmProvider() === choice.id && currentUsable(choice.id)) {
        await settings().update('antigravityRelay.enabled', false, target());
    }
}

const currentUsable = (id: string) => !isConnectedGm(id) || savedGmModel(id) !== undefined;
