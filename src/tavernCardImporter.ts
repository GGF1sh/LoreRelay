import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import {
    addToParty,
    getCharactersDir,
    getPartyMemberIds,
    loadCharacterById,
    removeFromParty,
    saveCharacter,
    setActiveCharacter,
} from './characterManager';
import { cardBookEntries, cardCharName, expandCardText, readCardData } from './characterCardCore';
import { getGameEntryHistory } from './gameStateSync';
import { resolveActiveIdAfterImport } from './parlorFirstUseCore';
import { resolvePortraitPath } from './characterId';
import type { CharacterProfile } from './types/Character';
import { t } from './i18n';
import { extractJsonFromPng } from './tavernCardImporterCore';

// Re-export for tests and extension commands
export { extractJsonFromPng } from './tavernCardImporterCore';

const MAX_TAVERN_CARD_BYTES = 16 * 1024 * 1024;

export interface ImportCardOptions {
    activate?: boolean;
    /** The card is the person the player plays, not somebody to talk with. */
    hero?: boolean;
}

function fail(key: string): undefined {
    void vscode.window.showErrorMessage(t(key));
    return undefined;
}

/** Which of the card's openings to use. Closing the list keeps the usual one. */
async function chooseGreeting(data: Record<string, unknown>, names: { char: string; user: string }): Promise<string> {
    const first = typeof data.first_mes === 'string' ? data.first_mes : '';
    const others = Array.isArray(data.alternate_greetings) ? data.alternate_greetings : [];
    const greetings = [first, ...others].filter((g): g is string => typeof g === 'string' && g.trim().length > 0);
    if (greetings.length < 2) { return greetings[0] ?? ''; }
    const choices = greetings.map((greeting, index) => {
        const line = expandCardText(greeting, names).replace(/\s+/g, ' ').trim();
        return `${index + 1}. ${line.length > 90 ? `${line.slice(0, 90)}…` : line}`;
    });
    const chosen = await vscode.window.showQuickPick(choices, {
        title: t('extension.st.selectGreeting'),
        placeHolder: t('extension.st.selectGreetingHint'),
    });
    return greetings[chosen ? Math.max(0, choices.indexOf(chosen)) : 0];
}

export async function importTavernCard(options?: ImportCardOptions): Promise<string | undefined> {
    const charDir = getCharactersDir();
    if (!charDir) { return fail('extension.error.workspaceRequired'); }

    const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        title: t('extension.st.importCharacterTitle'),
        filters: { 'SillyTavern': ['png', 'json'] }
    });
    if (!picked || picked.length === 0) {
        return;
    }

    const filePath = picked[0].fsPath;
    const isPng = path.extname(filePath).toLowerCase() === '.png';
    let rawJson: string | null;
    try {
        if (fs.statSync(filePath).size > MAX_TAVERN_CARD_BYTES) { return fail('extension.st.tooLarge'); }
        const file = fs.readFileSync(filePath);
        rawJson = isPng ? extractJsonFromPng(file) : file.toString('utf8');
    } catch (error) {
        console.error('[TavernCard] Failed to read:', error);
        return fail('extension.st.readFailed');
    }
    if (!rawJson) { return fail('extension.st.noChunkFound'); }

    let parsed: unknown;
    try {
        parsed = JSON.parse(rawJson.replace(/^\uFEFF/, ''));
    } catch {
        return fail('extension.st.parseError');
    }
    const card = readCardData(parsed);
    if (!card) { return fail('extension.st.invalidCard'); }
    const { data, version } = card;
    const name = String(data.name).trim();

    // Generate a valid LoreRelay ID
    let id = name.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 48);
    if (!id) {
        id = `char_${Date.now()}`;
    }
    if (fs.existsSync(path.join(charDir, `${id}.json`))) {
        id = `${id}_${Date.now()}`;
    }

    const profile: CharacterProfile = {
        id,
        name,
        description: typeof data.description === 'string' ? data.description : '',
        personality: typeof data.personality === 'string' ? data.personality : '',
        ...(options?.hero ? { controlledBy: 'player' as const } : {}),
        // Everything the card says is kept, its World Info too.
        stSource: { ...data, spec_version: version },
    };
    const names = { char: cardCharName(profile), user: t('extension.st.you') };
    // The hero does not greet anybody; the GM opens the story.
    if (!options?.hero) {
        profile.stSource!.first_mes = await chooseGreeting(data, names) || undefined;
    }

    // Copy portrait for PNG cards
    if (isPng) {
        const destPath = resolvePortraitPath(charDir, id, '.png');
        if (destPath) {
            try {
                fs.copyFileSync(filePath, destPath);
                profile.portrait = destPath;
            } catch (e) {
                console.error('[TavernCard] Failed to copy portrait:', e);
            }
        }
    }

    saveCharacter(profile);

    // First-use path: imported character must become the persisted active selection
    // so Parlor start / render / message submit all resolve the same id.
    const activeId = resolveActiveIdAfterImport(profile.id);
    if (activeId && options?.activate !== false) {
        setActiveCharacter(activeId);
    }
    if (options?.hero) {
        // Only people in the party are told to the GM. Before the story begins, a second card replaces the first.
        if (getGameEntryHistory().length === 0) {
            for (const member of getPartyMemberIds()) {
                if (member !== id && loadCharacterById(member)?.controlledBy === 'player') { removeFromParty(member); }
            }
        }
        addToParty(id);
    }

    const book = cardBookEntries(profile, names).length;
    void vscode.window.showInformationMessage(
        t('extension.st.importSuccess', { name }) + (book ? ` ${t('extension.st.withWorldInfo', { count: String(book) })}` : '')
    );
    return activeId;
}
