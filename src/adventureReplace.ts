import * as fs from 'fs';
import * as path from 'path';
import { ensureAcceptedTurnWriterLease, getAcceptedTurnLedgerPath, getAcceptedTurnRestoreRepairLatchOutcome, getAcceptedTurnScopePath, rebindAcceptedTurnCampaignInstance, runAcceptedTurnSingleFlight } from './acceptedTurnReplayGuard';
import { clearCampaignKitCache } from './campaignKit';
import { clearDiscoveryLedgerCache } from './discoveryLedger';
import { clearExperienceCache } from './experience';
import { clearGameRulesCache } from './gameRules';
import { forgetStoryInMemory, getGameEntryHistory, getSeenEntryIds, saveHistoryToDisk, setGameEntryHistoryWithSeenIds } from './gameStateSync';
import { areModCanonicalWritesAllowed } from './mods/modActivationGateHost';
import { clearNpcRegistryCache } from './npcRegistry';
import { commitGameState } from './stateManager';
import type { GameEntry } from './types/GameState';
import { recoverWaterNavigation } from './waterNavigationStore';
import { clearWorldForgeCache } from './worldForge';
import { captureRollback } from './worldGenesisRollback';
import { clearWorldStateCache } from './worldState';
import { isGameStateWriteCircuitOpen } from './workspaceStateQueue';

/** What every new adventure replaces, whatever else it brings. */
/** The record of every turn, which the GM's recap and the pacing are drawn from. */
const JOURNAL = 'state_journal.ndjson';
const STORY_FILES = ['game_history.json', 'game_state.json', 'game_state.invalid.latest.json', 'turn_result.json', JOURNAL];

export type ReplaceProblem = { kind: 'reply' | 'voyage' | 'mods' | 'paused' | 'window' } | { kind: 'copy' | 'file'; file: string };
export type ReplaceResult = { ok: true } | { ok: false; problem: ReplaceProblem; /** Where the old files are, when they could not be put back. */ rescue?: string };

export interface NewAdventure {
    /** Names the folder of the copy under .text-adventure. */
    source: string;
    gameState: Record<string, unknown>;
    /** Every other file it writes, moves or removes, relative to the workspace. */
    files: string[];
    /** Writes it, without a pause. `at` names the file being written; `story` saves the story, its history and its turn count. Throws when something could not be saved. */
    write(at: (file: string) => void, story: () => void): void;
}

let turnRunning: () => boolean = () => false;
/** Tells whether a turn is on its way. Its reply belongs to the old story and must not arrive in the new one. */
export function initAdventureReplace(deps: { turnRunning: () => boolean }): void { turnRunning = deps.turnRunning; }

/** What would refuse a new adventure, asked before anything is written. A voyage whose save broke off is put right here, as on opening the adventure. */
export function replaceProblem(workspace: string): ReplaceProblem | undefined {
    if (turnRunning()) return { kind: 'reply' };
    if (!areModCanonicalWritesAllowed(workspace)) return { kind: 'mods' };
    if (isGameStateWriteCircuitOpen() || getAcceptedTurnRestoreRepairLatchOutcome(workspace)) return { kind: 'paused' };
    if (ensureAcceptedTurnWriterLease(workspace, 'new-adventure')) return { kind: 'window' };
    try { recoverWaterNavigation(workspace); } catch (error) { console.error('[adventureReplace] voyage:', error); return { kind: 'voyage' }; }
    return undefined;
}

/** All of the new adventure, or none of it. Never while a reply is being taken in. */
export function replaceAdventure(workspace: string, next: NewAdventure): Promise<ReplaceResult> {
    return runAcceptedTurnSingleFlight(async () => replaceNow(workspace, next));
}

/** Runs without a pause, so nothing reads a half-written adventure. */
function replaceNow(workspace: string, next: NewAdventure): ReplaceResult {
    const refused = replaceProblem(workspace);
    if (refused) return { ok: false, problem: refused };

    const rescue = path.join(workspace, '.text-adventure', next.source, `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`);
    const history = getGameEntryHistory(), seen = new Set(getSeenEntryIds());
    const entries = (next.gameState.entries as GameEntry[]) || [];
    const turns = [getAcceptedTurnScopePath(workspace), getAcceptedTurnLedgerPath(workspace)].map(name => path.relative(workspace, name));
    const files = [...new Set([...STORY_FILES, ...next.files, ...turns])];
    let putBack: () => void;
    try { putBack = captureRollback(workspace, files, next.source, rescue); }
    catch (error) {
        console.error('[adventureReplace] copy:', error);
        dropRescue(rescue);
        return { ok: false, problem: { kind: 'copy', file: rescue } };
    }

    let file = '';
    const at = (name: string) => { file = name; };
    try {
        next.write(at, () => {
            at('game_history.json');
            setGameEntryHistoryWithSeenIds(entries);
            if (!saveHistoryToDisk()) throw new Error('not saved');
            at('game_state.json');
            // A new adventure: nothing of the one it replaces may be merged into it.
            const committed = commitGameState(next.gameState, { createBackup: true, mergeProfile: 'replace', navigationPublication: 'campaign-reset', runtimeAcceptedTurnWitnessMode: 'clear' });
            if (!committed.ok) throw new Error(committed.reason.join('; '));
            // The turns of the old story are no part of the new one.
            at(JOURNAL);
            const journal = path.join(workspace, JOURNAL);
            if (fs.existsSync(journal)) fs.renameSync(journal, `${journal}.bak`);
            // Its turns are counted from one again; under the old count the first reply would be taken for a second answer to an old turn.
            at('accepted_turn_scope.json');
            rebindAcceptedTurnCampaignInstance(workspace);
        });
    } catch (error) {
        console.error(`[adventureReplace] ${file}:`, error);
        let restored = true;
        try { putBack(); } catch (restoreError) { restored = false; console.error('[adventureReplace] put back:', restoreError); }
        clearCaches();
        dropUnfinished(workspace, files);
        // A new story that could not be taken away must not be added to the old one's history.
        setGameEntryHistoryWithSeenIds(history, restored ? seen : [...seen, ...entries.map(entry => entry.id).filter((id): id is string => typeof id === 'string')]);
        if (restored) dropRescue(rescue);
        return { ok: false, problem: { kind: 'file', file }, ...(restored ? {} : { rescue }) };
    }
    clearCaches();
    forgetStoryInMemory();
    dropRescue(rescue);
    return { ok: true };
}

function clearCaches(): void {
    clearGameRulesCache();
    clearExperienceCache();
    clearWorldForgeCache();
    clearWorldStateCache();
    clearNpcRegistryCache();
    clearCampaignKitCache();
    clearDiscoveryLedgerCache();
}

/** What a write that broke off left beside the file. */
function dropUnfinished(workspace: string, files: string[]): void {
    for (const file of files) {
        const folder = path.dirname(path.join(workspace, file)), start = `${path.basename(file)}.${process.pid}.`;
        try {
            for (const name of fs.readdirSync(folder)) if (name.startsWith(start) && name.endsWith('.tmp')) fs.unlinkSync(path.join(folder, name));
        } catch { /* only clutter */ }
    }
}

function dropRescue(folder: string): void {
    try { fs.rmSync(folder, { recursive: true, force: true }); fs.rmdirSync(path.dirname(folder)); } catch { /* another copy is still kept there */ }
}
