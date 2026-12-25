import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { getGmProvider, getWorkspacePath } from './workspacePaths';
import { generateText } from './llmClient';
import { runConnectedGmChat } from './gmConnectionHost';
import { isConnectedGm } from './gmStatusCore';
import { noteGmFailure } from './gmStatus';
import { currentGmStatus } from './gmChooser';
import { readQuickstartReply, type QuickstartIdea } from './quickstartCore';
import { getConfiguredLocale, t } from './i18n';
import { generateAndSaveWorldForge, getDefaultGeneratorInput } from './worldForgeGenerator';
import { clearWorldForgeCache, loadWorldForge } from './worldForge';
import { clearWorldStateCache, resetWorldStateFromForge } from './worldState';
import { maybeBootstrapProtagonist, quickstartFieldsToDraft } from './protagonistBootstrap';
import { resetGmBridgeSessions } from './gmBridgeRunner';
import { setGameEntryHistoryWithSeenIds, saveHistoryToDisk } from './gameStateSync';
import { publishNewCampaignState } from './campaignStatePublication';
import { recoverWaterNavigation } from './waterNavigationStore';
import type { GameEntry } from './types/GameState';

const LANGUAGE = { ja: 'Japanese', en: 'English', 'zh-CN': 'Simplified Chinese', 'zh-TW': 'Traditional Chinese' };

interface QuickstartResult {
    success: boolean;
    error?: string;
}

interface QuickstartHooks {
    /** Keeps other changes to the adventure out while it is replaced; undefined when one is under way. */
    hold?: (workspace: string) => (() => void) | undefined;
    beforeReplace?: () => void;
}

/** What is in the folder now. An unreadable file counts as something that must not be lost. */
function adventureIn(ws: string): { any: boolean; mark: string } {
    const read = (name: string) => {
        try { return fs.readFileSync(path.join(ws, name), 'utf-8'); }
        catch (error) { return (error as NodeJS.ErrnoException).code === 'ENOENT' ? '' : 'unreadable'; }
    };
    const world = read('world_forge.json');
    const hero = read('character.json');
    const saved = read('game_state.json');
    let entries: unknown[] = saved ? ['unreadable'] : [];
    try { if (saved) { const list = (JSON.parse(saved) as { entries?: unknown }).entries; entries = Array.isArray(list) ? list : []; } } catch { /* keep it */ }
    return { any: Boolean(world || hero || entries.length), mark: JSON.stringify([world, hero, entries.length, entries.at(-1)]) };
}

export async function runQuickstart(userPrompt: string, overwrite: boolean, hooks: QuickstartHooks = {}): Promise<QuickstartResult> {
    const ws = getWorkspacePath();
    if (!ws) {
        noteGmFailure('folder');
        return { success: false, error: t('extension.error.workspaceRequired') };
    }

    const characterPath = path.join(ws, 'character.json');
    const scenarioPath = path.join(ws, 'scenario.json');

    const before = adventureIn(ws);
    if (!overwrite && before.any) {
        return { success: false, error: 'ALREADY_EXISTS' };
    }

    // LLM Call
    const systemPrompt = `You are a text adventure setup assistant.
The user will provide a brief idea for a world and character they want to play.
Extract and expand this into a structured JSON response with exactly these fields:
{
  "theme": "A short theme string (e.g. cyberpunk, dark fantasy, post-apocalyptic)",
  "seed": "A descriptive seed for world generation (e.g. A ruined cyberpunk city ruled by rogue AI)",
  "characterName": "A fitting name for the player character",
  "characterDescription": "A detailed description of the player character, their background, and abilities",
  "scenarioTitle": "A catchy title for the adventure",
  "scenarioObjective": "The immediate goal or starting situation for the player"
}
Write every value in ${LANGUAGE[getConfiguredLocale()]}, except "theme".
Output ONLY valid JSON. Do not include markdown formatting or extra text.`;

    const provider = getGmProvider();
    let reply: string | null;
    if (isConnectedGm(provider)) {
        const answer = await runConnectedGmChat(`${systemPrompt}\n\n${userPrompt}`, provider);
        if (!answer.ok) { return { success: false, error: 'GM' }; }
        reply = answer.text;
    } else if (provider === 'ollama' || provider === 'koboldcpp' || provider === 'openrouter') {
        reply = await generateText(systemPrompt, userPrompt, { temperature: 0.7, maxTokens: 800 });
        if (!reply) { noteGmFailure('unknown'); return { success: false, error: 'GM' }; }
    } else {
        noteGmFailure(currentGmStatus().state === 'unset' ? 'unset' : 'cannot');
        return { success: false, error: 'GM' };
    }
    const parsed = readQuickstartReply(reply);
    if (!parsed) { noteGmFailure('reply'); return { success: false, error: 'GM' }; }

    // Up to here nothing in the folder was touched. The answer took a while: is it still the same adventure?
    const release = hooks.hold ? hooks.hold(ws) : () => {};
    if (!release) { noteGmFailure('busy'); return { success: false, error: 'GM' }; }
    try {
        if (getWorkspacePath() !== ws || adventureIn(ws).mark !== before.mark) {
            noteGmFailure('changed');
            return { success: false, error: 'GM' };
        }
        hooks.beforeReplace?.();
        resetGmBridgeSessions();
        const putBack = keepFiles(ws);
        const result = await buildAdventure(ws, parsed, characterPath, scenarioPath)
            .catch((error): QuickstartResult => ({ success: false, error: String(error) }));
        if (!result.success) { putBack(); }
        return result;
    } finally { release(); }
}

/** Half a new adventure is none: as long as the story was not replaced, the files around it go back too. */
function keepFiles(ws: string): () => void {
    const read = (name: string) => {
        try { return fs.readFileSync(path.join(ws, name)); }
        catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') { return undefined; } throw error; }
    };
    const story = read('game_state.json');
    const kept = ['world_forge.json', 'character.json', 'scenario.json', 'world_state.json'].map(name => ({ name, bytes: read(name) }));
    return () => {
        const now = read('game_state.json');
        if (story ? !now?.equals(story) : now) { return; }
        for (const { name, bytes } of kept) {
            const file = path.join(ws, name);
            if (bytes) { fs.writeFileSync(file, bytes); }
            else { fs.rmSync(file, { force: true }); }
        }
        clearWorldForgeCache();
        clearWorldStateCache();
    };
}

async function buildAdventure(ws: string, parsed: QuickstartIdea, characterPath: string, scenarioPath: string): Promise<QuickstartResult> {
    // Resolve an interrupted old-world move before replacing any campaign files.
    try { recoverWaterNavigation(ws); }
    catch (error) { return { success: false, error: String(error) }; }

    // 1. Generate World Forge
    const forgeInput = {
        ...getDefaultGeneratorInput(),
        worldSeed: parsed.seed,
        theme: parsed.theme
    };
    
    const forgeResult = await generateAndSaveWorldForge(forgeInput, { createBackup: true });
    if (!forgeResult.success) {
        return { success: false, error: `World generation failed: ${forgeResult.error}` };
    }

    // 2. Generate Character
    const characterData = {
        spec: "chara_card_v2",
        spec_version: "2.0",
        data: {
            name: parsed.characterName,
            description: parsed.characterDescription,
            personality: "",
            scenario: "",
            first_mes: "",
            mes_example: "",
            creator_notes: "Generated by Quickstart",
            system_prompt: "",
            post_history_instructions: "",
            tags: ["quickstart"],
            creator: "LoreRelay",
            character_version: "1.0"
        }
    };
    fs.writeFileSync(characterPath, JSON.stringify(characterData, null, 2), 'utf-8');

    // 3. Generate Scenario
    const scenarioData = {
        meta: {
            title: parsed.scenarioTitle,
            author: "LoreRelay Quickstart"
        },
        director: {
            objective: parsed.scenarioObjective,
            guidanceMode: "sandbox"
        },
        system_prompt: `You are the Game Master for a text adventure in a ${parsed.theme} setting. The player is ${parsed.characterName}: ${parsed.characterDescription}. Guide them through the world.`,
        first_message: `${parsed.scenarioTitle}\n\n${parsed.scenarioObjective}`
    };
    fs.writeFileSync(scenarioPath, JSON.stringify(scenarioData, null, 2), 'utf-8');

    // 4. Initialize World State from Forge
    const forge = loadWorldForge();
    if (forge) {
        resetWorldStateFromForge(forge, true);
    }

    const openingEntry: GameEntry = {
        id: 'quickstart-opening',
        role: 'gm',
        sender: 'Game Master',
        content: scenarioData.first_message,
    };
    const initialState = {
        entries: [openingEntry],
        status: {},
        options: [],
        theme: parsed.theme || 'custom',
        director: {
            objective: parsed.scenarioObjective,
            guidanceMode: 'sandbox',
        },
    };
    try {
        await publishNewCampaignState(ws, initialState, () => {
            setGameEntryHistoryWithSeenIds([openingEntry]);
            if (!saveHistoryToDisk()) throw new Error('Quickstart history save failed.');
        });
    } catch (error) { return { success: false, error: String(error) }; }

    const draft = quickstartFieldsToDraft({
        characterName: parsed.characterName,
        characterDescription: parsed.characterDescription,
        scenarioObjective: parsed.scenarioObjective,
    });
    if (draft) {
        await maybeBootstrapProtagonist({
            quickstartDraft: draft,
            requireWorldForge: true,
            source: 'quickstart',
        });
    }

    return { success: true };
}
