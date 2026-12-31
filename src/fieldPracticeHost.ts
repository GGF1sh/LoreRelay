/**
 * The practice battlefield (docs/RTS_STORY_DESIGN.md, stage 1): a panel of its
 * own that plays the field battles by themselves. It listens to nothing the page
 * says and never looks at the workspace, so no adventure can change by it.
 */
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { renderFieldPage } from './fieldPracticeCore';

let practicePanel: vscode.WebviewPanel | undefined;

export function openFieldPractice(extensionPath: string): void {
    if (practicePanel) {
        practicePanel.reveal();
        return;
    }
    const pageDir = path.join(extensionPath, 'webview', 'field-battle');
    const coreDir = path.join(extensionPath, 'out', 'webview');
    const template = fs.readFileSync(path.join(pageDir, 'index.html'), 'utf-8');
    const title = '練習場';
    const panel = vscode.window.createWebviewPanel('loreRelayFieldPractice', title, vscode.ViewColumn.One, {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.file(pageDir), vscode.Uri.file(coreDir)],
    });
    practicePanel = panel;
    panel.onDidDispose(() => { practicePanel = undefined; });

    // The version in the address keeps an old copy from being shown after an update.
    const uri = (file: string): string => panel.webview.asWebviewUri(vscode.Uri.file(file).with({
        query: `v=${Math.floor(fs.statSync(file).mtimeMs).toString(36)}`,
    })).toString();
    panel.webview.html = renderFieldPage(template, {
        title,
        styleUri: uri(path.join(pageDir, 'field-battle.css')),
        scriptUri: uri(path.join(pageDir, 'field-battle.js')),
        partyUri: uri(path.join(pageDir, 'field-party.js')),
        coreUri: uri(path.join(coreDir, 'field-core.js')),
        cspSource: panel.webview.cspSource,
        nonce: randomBytes(16).toString('hex'),
    });
}
