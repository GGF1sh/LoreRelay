import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import * as vscode from 'vscode';
import { getWorkspacePath } from './workspacePaths';
import { commitGameState } from './stateManager';
import { readStateRevision } from './workspaceStateQueueCore';
import { loadNpcRegistry } from './npcRegistry';
import { getGameEntryHistory, safeImageUri } from './gameStateSync';
import { archivedMessages } from './memoryBank';
import { getAcceptedTurnRestoreRepairLatchOutcome } from './acceptedTurnReplayGuard';
import { narrativeEntries } from './narrativeMemoryCore';
import { evidenceText } from './narrativeKnowledgeCore';
import { applyKeepsakeAction, hasTwin, keepsakeIcon, reconcileNarrativeKeepsakes, SHELF_SIZE, type KeepsakeAction } from './narrativeKeepsakesCore';
import { buildRecap, readExchange } from './narrativeRecapCore';
import { reconcileNarrativeWorld } from './narrativeWorldCore';
import { t } from './i18n';
import type { GameEntry } from './types/GameState';
import type { DeterministicWorkspaceMutationGate } from './deterministicWorkspaceMutationGate';

const label = (key: string): string => t(['webview', 'keepsakes', key].join('.'));
const ACTIONS = ['keep', 'decline', 'shelve', 'unshelve', 'earlier', 'later', 'gone', 'back', 'edit', 'add', 'shelfName'];

function read(workspace: string): Record<string, any> {
    return JSON.parse(fs.readFileSync(path.join(workspace, 'game_state.json'), 'utf8'));
}

/** Everything ever said that is still on disk, oldest first: chapters' source logs, the save, then the message log. */
function conversation(workspace: string, state: Record<string, any>): (GameEntry & { status?: { location?: unknown } })[] {
    const found = new Map<string, GameEntry>();
    for (const entry of [...archivedMessages(workspace), ...narrativeEntries(state), ...getGameEntryHistory()] as GameEntry[]) {
        if (entry && typeof entry.id === 'string' && typeof entry.content === 'string') found.set(entry.id, { ...found.get(entry.id), ...entry });
    }
    return [...found.values()];
}

/** The shelf and what waits for an answer. Light enough to send after every reply. */
export function keepsakesView(workspace: string): Record<string, unknown> {
    const state = read(workspace), entries = narrativeEntries(state);
    const doc = reconcileNarrativeKeepsakes(state.narrativeKeepsakes, entries);
    const images = new Map<string, string | undefined>([...entries as GameEntry[], ...getGameEntryHistory()].map(e => [e.id, e.image]));
    const marks = reconcileNarrativeWorld(state.narrativeWorld, entries).marks, at = new Map(entries.map((e, i) => [e.id, i]));
    return {
        type: 'keepsakesView',
        shelfName: doc.shelfName ?? '',
        shelfSize: SHELF_SIZE,
        items: doc.items.filter(i => i.state !== 'declined').map((i) => {
            const image = images.get(i.turnId), mark = marks.filter(m => at.get(m.turnId)! <= at.get(i.turnId)!).pop();
            const uri = image ? safeImageUri(image) : undefined;
            return { id: i.id, name: i.name, from: i.from ?? '', note: i.note ?? '', icon: keepsakeIcon(i), ownIcon: i.icon ?? '', state: i.state, shelf: i.shelf, gone: i.gone === true,
                turnId: i.turnId, private: i.private === true, twin: i.state === 'offered' && hasTwin(doc, i), ...(uri ? { image: uri } : {}), ...(mark ? { day: mark.day, area: mark.area } : {}) };
        }),
    };
}

function recapView(workspace: string): Record<string, unknown> {
    const state = read(workspace), log = conversation(workspace, state);
    const locationOf = new Map(log.filter(e => typeof e.status?.location === 'string').map(e => [e.id, (e.status!.location as string).trim()]));
    const npcNames = Object.fromEntries(Object.entries(loadNpcRegistry().npcs).map(([id, n]) => [id, n.name]));
    return { type: 'recapView', sections: buildRecap(state, { npcNames, history: getGameEntryHistory(), locationOf }) };
}

export async function handleKeepsakes(message: Record<string, any>, gate: DeterministicWorkspaceMutationGate,
    post: (m: Record<string, unknown>) => void, authorize: () => Promise<boolean>): Promise<void> {
    const workspace = getWorkspacePath();
    if (!workspace || !fs.existsSync(path.join(workspace, 'game_state.json'))) return;
    try {
        if (message.action === 'view') { post(keepsakesView(workspace)); return; }
        if (message.action === 'recap') { post(recapView(workspace)); return; }
        if (message.action === 'read') {
            const id = String(message.entryId ?? ''), page = readExchange(conversation(workspace, read(workspace)), id);
            for (const line of page?.lines ?? []) {
                const uri = line.image ? safeImageUri(line.image) : undefined;
                if (uri) line.image = uri; else delete line.image;
            }
            post({ type: 'talkPage', ...(page ?? { id, lines: [] }) });
            return;
        }
        if (!ACTIONS.includes(message.action)) return;
        let request = message as unknown as KeepsakeAction;
        if (request.action === 'add') {
            const entryId = request.entryId, source = narrativeEntries(read(workspace)).find(e => e.id === entryId);
            if (!source) throw new Error(label('missing'));
            const name = await vscode.window.showInputBox({ title: label('add'), prompt: label('addPrompt'), placeHolder: evidenceText(source).replace(/\s+/g, ' ').slice(0, 80),
                validateInput: v => v.trim() && v.trim().length <= 60 ? undefined : label('nameRequired') });
            if (!name?.trim()) return;
            request = { action: 'add', id: 'ks_' + randomUUID().replace(/-/g, ''), entryId, name };
        }
        if (!await authorize() || getWorkspacePath() !== workspace) throw new Error(label('failed'));
        // The action names one object, so it is applied to the save as it is now rather than refused when a reply has arrived meanwhile.
        const result = await gate.run(workspace, { actionKind: 'keepsakes', requestId: randomUUID() }, () => {
            if (getWorkspacePath() !== workspace || getAcceptedTurnRestoreRepairLatchOutcome(workspace)) throw new Error(label('failed'));
            const state = read(workspace), next = applyKeepsakeAction(state, request, getGameEntryHistory());
            if ('error' in next) throw new Error(label(next.error));
            if (!commitGameState({ ...state, narrativeKeepsakes: next.doc }, { baseRevision: readStateRevision(state), mode: 'strict' }).ok) throw new Error(label('failed'));
        });
        if (result.status !== 'completed') throw new Error(result.status === 'failed' && result.error instanceof Error ? result.error.message : label('busy'));
        if (getWorkspacePath() === workspace) post(keepsakesView(workspace));
    } catch (error) {
        post({ type: 'keepsakesError', error: error instanceof Error ? error.message : String(error) });
    }
}
