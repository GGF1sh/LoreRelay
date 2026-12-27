import * as fs from 'fs';
import * as path from 'path';
import { ensureAcceptedTurnWriterLease, getAcceptedTurnLedgerPath, getAcceptedTurnRestoreRepairLatchOutcome, getAcceptedTurnScopePath, rebindAcceptedTurnCampaignInstance, runAcceptedTurnSingleFlight } from './acceptedTurnReplayGuard';
import { clearExperienceCache, saveExperienceConfig } from './experience';
import type { ExperienceConfig } from './experienceCore';
import { clearGameRulesCache, saveGameRules, type GameRules } from './gameRules';
import { getGameEntryHistory, getSeenEntryIds, saveHistoryToDisk, setGameEntryHistoryWithSeenIds } from './gameStateSync';
import { areModCanonicalWritesAllowed } from './mods/modActivationGateHost';
import { commitGameState } from './stateManager';
import type { GameEntry } from './types/GameState';
import { recoverWaterNavigation } from './waterNavigationStore';
import { captureRollback } from './worldGenesisRollback';
import { writeJsonAtomic } from './workspacePaths';
import { isGameStateWriteCircuitOpen } from './workspaceStateQueue';

/** Everything that making a Parlor talk into an adventure writes. The talk itself is never among it. */
const FILES = ['game_rules.json', 'game_history.json', 'game_state.json', 'scenario.json', 'experience.json', 'game_state.invalid.latest.json', 'turn_result.json'];

export interface PromotedAdventure {
    gameState: Record<string, unknown>;
    gameRules: Partial<GameRules>;
    scenario: Record<string, unknown>;
    experience: Partial<ExperienceConfig>;
}

export type PromoteProblem = { kind: 'voyage' | 'mods' | 'paused' | 'window' } | { kind: 'copy' | 'file'; file: string };
export type PromoteSaveResult = { ok: true } | { ok: false; problem: PromoteProblem; /** Where the old files are, when they could not be put back. */ rescue?: string };

/** What would refuse the new story, asked before anything is written. A voyage whose save broke off is put right here, as on opening the adventure. */
export function promoteProblem(workspace: string): PromoteProblem | undefined {
    if (!areModCanonicalWritesAllowed(workspace)) return { kind: 'mods' };
    if (isGameStateWriteCircuitOpen() || getAcceptedTurnRestoreRepairLatchOutcome(workspace)) return { kind: 'paused' };
    if (ensureAcceptedTurnWriterLease(workspace, 'parlor-promotion')) return { kind: 'window' };
    try { recoverWaterNavigation(workspace); } catch (error) { console.error('[parlorPromote] voyage:', error); return { kind: 'voyage' }; }
    return undefined;
}

/** All of the new adventure, or none of it. Never while a reply is being taken in. */
export function savePromotedAdventure(workspace: string, next: PromotedAdventure): Promise<PromoteSaveResult> {
    return runAcceptedTurnSingleFlight(async () => saveAll(workspace, next));
}

/** Runs without a pause, so nothing reads a half-written adventure. */
function saveAll(workspace: string, next: PromotedAdventure): PromoteSaveResult {
    const refused = promoteProblem(workspace);
    if (refused) return { ok: false, problem: refused };

    const rescue = path.join(workspace, '.text-adventure', 'parlor-promote', `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`);
    const history = getGameEntryHistory(), seen = new Set(getSeenEntryIds());
    let putBack: () => void;
    const turns = [getAcceptedTurnScopePath(workspace), getAcceptedTurnLedgerPath(workspace)].map(name => path.relative(workspace, name));
    try { putBack = captureRollback(workspace, [...FILES, ...turns], 'Parlor promotion', rescue); }
    catch (error) {
        console.error('[parlorPromote] copy:', error);
        dropRescue(rescue);
        return { ok: false, problem: { kind: 'copy', file: rescue } };
    }

    let file = FILES[0];
    try {
        if (!saveGameRules(next.gameRules)) throw new Error('not saved');
        file = 'game_history.json';
        setGameEntryHistoryWithSeenIds((next.gameState.entries as GameEntry[]) || []);
        if (!saveHistoryToDisk()) throw new Error('not saved');
        file = 'game_state.json';
        // A new adventure: nothing of the one it replaces may be merged into it.
        const committed = commitGameState(next.gameState, { createBackup: true, mergeProfile: 'replace', navigationPublication: 'campaign-reset', runtimeAcceptedTurnWitnessMode: 'clear' });
        if (!committed.ok) throw new Error(committed.reason.join('; '));
        file = 'scenario.json';
        writeJsonAtomic(path.join(workspace, file), next.scenario, true);
        // Its turns are counted from one again; under the old count the first reply would be taken for a second answer to an old turn.
        file = 'accepted_turn_scope.json';
        rebindAcceptedTurnCampaignInstance(workspace);
        // Last, because it is what turns the screen to the adventure.
        file = 'experience.json';
        saveExperienceConfig(next.experience);
    } catch (error) {
        console.error(`[parlorPromote] ${file}:`, error);
        setGameEntryHistoryWithSeenIds(history, seen);
        let restored = true;
        try { putBack(); } catch (restoreError) { restored = false; console.error('[parlorPromote] put back:', restoreError); }
        clearGameRulesCache();
        clearExperienceCache();
        dropUnfinished(workspace);
        // A new story that could not be taken away must not be added to the old one's history.
        if (!restored) setGameEntryHistoryWithSeenIds(history, [...seen, ...((next.gameState.entries as GameEntry[]) || []).map(entry => entry.id).filter((id): id is string => typeof id === 'string')]);
        if (restored) dropRescue(rescue);
        return { ok: false, problem: { kind: 'file', file }, ...(restored ? {} : { rescue }) };
    }
    dropRescue(rescue);
    return { ok: true };
}

/** What a write that broke off left beside the file. */
function dropUnfinished(workspace: string): void {
    try {
        for (const name of fs.readdirSync(workspace)) {
            if (FILES.some(file => name.startsWith(`${file}.${process.pid}.`)) && name.endsWith('.tmp')) fs.unlinkSync(path.join(workspace, name));
        }
    } catch { /* only clutter */ }
}

function dropRescue(folder: string): void {
    try { fs.rmSync(folder, { recursive: true, force: true }); fs.rmdirSync(path.dirname(folder)); } catch { /* another copy is still kept there */ }
}
