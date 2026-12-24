import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { getWorkspacePath } from './workspacePaths';
import { commitGameState } from './stateManager';
import { readStateRevision } from './workspaceStateQueueCore';
import { loadNpcRegistry } from './npcRegistry';
import { loadCharacterById } from './characterManager';
import { getGameEntryHistory, safeImageUri } from './gameStateSync';
import { getAcceptedTurnRestoreRepairLatchOutcome } from './acceptedTurnReplayGuard';
import { buildChart } from './narrativeChartCore';
import { applyTieAction, type TieAction } from './narrativeTiesCore';
import { peopleContext } from './narrativePeopleHost';
import { t } from './i18n';
import type { DeterministicWorkspaceMutationGate } from './deterministicWorkspaceMutationGate';

const label = (key: string): string => t(['webview', 'chart', key].join('.'));
const ACTIONS = ['tie', 'untie', 'retie', 'hide', 'show'];

function read(workspace: string): Record<string, any> {
    return JSON.parse(fs.readFileSync(path.join(workspace, 'game_state.json'), 'utf8'));
}

export function chartView(workspace: string): Record<string, unknown> {
    const ctx = peopleContext(), chart = buildChart(read(workspace), ctx, { history: getGameEntryHistory() }), npcs = loadNpcRegistry().npcs;
    return { type: 'chartView', me: ctx.playerNames?.[0] ?? '', ties: chart.ties, people: chart.people.map((p) => {
        // A face is only known after meeting.
        const file = !p.met ? undefined : p.id.startsWith('npc:') ? npcs[p.id.slice(4)]?.portraitImagePath : p.party ? loadCharacterById(p.id)?.portrait : undefined;
        const uri = file ? safeImageUri(file) : undefined;
        return { ...p, ...(uri ? { portrait: uri } : {}) };
    }) };
}

export async function handleChart(message: Record<string, any>, gate: DeterministicWorkspaceMutationGate,
    post: (m: Record<string, unknown>) => void, authorize: () => Promise<boolean>): Promise<void> {
    const workspace = getWorkspacePath();
    if (!workspace || !fs.existsSync(path.join(workspace, 'game_state.json'))) return;
    try {
        if (message.action === 'view') { post(chartView(workspace)); return; }
        if (!ACTIONS.includes(message.action)) return;
        if (!await authorize() || getWorkspacePath() !== workspace) throw new Error(label('failed'));
        const result = await gate.run(workspace, { actionKind: 'relationChart', requestId: randomUUID() }, () => {
            if (getWorkspacePath() !== workspace || getAcceptedTurnRestoreRepairLatchOutcome(workspace)) throw new Error(label('failed'));
            const state = read(workspace), ctx = peopleContext();
            const next = applyTieAction(state, message as unknown as TieAction, buildChart(state, ctx, { history: getGameEntryHistory() }).people, ctx);
            if ('error' in next) throw new Error(label(next.error));
            if (!commitGameState({ ...state, narrativeTies: next.doc }, { baseRevision: readStateRevision(state), mode: 'strict' }).ok) throw new Error(label('failed'));
        });
        if (result.status !== 'completed') throw new Error(result.status === 'failed' && result.error instanceof Error ? result.error.message : label('busy'));
        if (getWorkspacePath() === workspace) post(chartView(workspace));
    } catch (error) {
        post({ type: 'chartError', error: error instanceof Error ? error.message : String(error) });
    }
}
