import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { getGmProvider, getWorkspacePath } from './workspacePaths';
import { commitGameState } from './stateManager';
import { readStateRevision } from './workspaceStateQueueCore';
import { saveGameRules } from './gameRules';
import { getGameEntryHistory } from './gameStateSync';
import { getAcceptedTurnRestoreRepairLatchOutcome } from './acceptedTurnReplayGuard';
import { narrativeEntries } from './narrativeMemoryCore';
import { knownPeople, type PersonRef } from './narrativePeopleCore';
import { peopleContext } from './narrativePeopleHost';
import { fightContext, fightsReachGm } from './talkFightHost';
import { askGmOnce, LANGUAGE_NAMES } from './gmOneShot';
import { takeGmFailure } from './gmStatus';
import { getConfiguredLocale, t } from './i18n';
import { applyTechniqueAction, HERO, readTechniqueDraft, reconcileNarrativeTechniques, techniqueDraftPrompt, techniqueForce, techniquesOf, type Technique, type TechniqueAction } from './techniquesCore';
import { ALLY_STAMINA, fightEnd, fightHelpers, fightNow, foeLook, headsLeft, heroLook, leaveFight, lookOf, openFight, reconcileNarrativeFight, restLeft } from './talkFightCore';
import type { DeterministicWorkspaceMutationGate } from './deterministicWorkspaceMutationGate';

const label = (key: string): string => t(['webview', 'techniques', key].join('.'));
const ACTIONS = ['save', 'remove', 'decline', 'rest', 'ready', 'teach', 'forget', 'leave', 'limits'];

function read(workspace: string): Record<string, any> {
    return JSON.parse(fs.readFileSync(path.join(workspace, 'game_state.json'), 'utf8'));
}

/** Techniques, who could learn them, and the fight as it stands. */
export function techniquesView(workspace: string): Record<string, unknown> {
    const state = read(workspace), entries = narrativeEntries(state), ctx = fightContext(), limitsOff = ctx.limitsOff === true;
    const doc = reconcileNarrativeTechniques(state.narrativeTechniques, entries), fights = reconcileNarrativeFight(state.narrativeFight, entries).fights;
    const people = knownPeople(state, peopleContext()).filter(p => p.met && p.name).map(p => ({ id: p.id, name: p.name }));
    const fight = ctx.on ? openFight({ version: 1, fights }) : undefined, now = fight && fightNow(fight);
    const button = (item: Technique, by: PersonRef) => ({ id: item.id, name: item.name, by: by.id === HERO.id ? '' : by.name, look: item.look, left: restLeft(now!, item, by.id) });
    return {
        type: 'techniquesView', on: ctx.on, limitsOff, ...(fightsReachGm(getGmProvider(), vscode.workspace.getConfiguration('textAdventure').get<boolean>('antigravityRelay.enabled', false)) ? {} : { gmCannot: true }), people, offers: doc.offers.filter(o => !o.declined),
        items: doc.items.map((i) => {
            const force = techniqueForce(i, fight ? fight.limitsOff === true : limitsOff);
            // Infinity does not survive a message.
            return { ...i, force: { ...force, rest: Number.isFinite(force.rest) ? force.rest : -1, targets: Number.isFinite(force.targets) ? force.targets : -1 } };
        }),
        ...(fight && now ? { fight: {
            id: fight.id, round: now.round, hero: heroLook(now),
            foes: fight.foes.map((f, i) => ({ name: f.name, look: foeLook(fight, now, i), heads: headsLeft(f, now.foes[i]), held: now.held.includes(i) && now.foes[i] > 0 })),
            allies: Object.entries(now.allies).map(([id, left]) => ({ name: people.find(p => p.id === id)?.name ?? '', look: lookOf(left, ALLY_STAMINA) })).filter(a => a.name),
            buttons: [...techniquesOf(doc, HERO.id).map(i => button(i, HERO)),
                ...doc.items.flatMap(i => fightHelpers(state, '', i.by, ctx).filter(p => !i.away?.includes(p.id) && now.allies[p.id] !== 0).map(p => button(i, p)))],
        } } : {}),
        ended: fights.flatMap((f) => { const end = fightEnd(f), last = f.turns[f.turns.length - 1]; return end ? [{ turnId: last?.turnId ?? f.turnId, end, foes: f.foes.map(x => x.name), rounds: last?.after.round ?? 0 }] : []; }).slice(-10),
    };
}

export async function handleTechniques(message: Record<string, any>, gate: DeterministicWorkspaceMutationGate,
    post: (m: Record<string, unknown>) => void, authorize: () => Promise<boolean>, turnRunning: () => boolean): Promise<void> {
    const workspace = getWorkspacePath();
    if (!workspace || !fs.existsSync(path.join(workspace, 'game_state.json'))) return;
    try {
        if (message.action === 'view') { post(techniquesView(workspace)); return; }
        if (message.action === 'draft') {
            if (typeof message.idea !== 'string' || !message.idea.trim()) throw new Error(label('ideaRequired'));
            if (turnRunning()) throw new Error(label('busy'));
            if (!await authorize()) throw new Error(label('failed'));
            const limitsOff = fightContext().limitsOff === true;
            const reply = await askGmOnce(techniqueDraftPrompt(message.idea, LANGUAGE_NAMES[getConfiguredLocale()], limitsOff), '');
            // Said here; it must not come up again at the end of the next turn.
            if (reply === undefined) { const failure = takeGmFailure(); throw new Error(label(failure?.kind === 'cannot' || failure?.kind === 'unset' ? 'draftNoGm' : 'draftFailed')); }
            const parts = readTechniqueDraft(reply, limitsOff);
            if (!parts) throw new Error(label('draftFailed'));
            if (getWorkspacePath() === workspace) post({ type: 'techniqueDraft', parts });
            return;
        }
        if (!ACTIONS.includes(message.action)) return;
        if (!await authorize() || getWorkspacePath() !== workspace) throw new Error(label('failed'));
        let reserved = false;
        const result = await gate.run(workspace, { actionKind: 'techniques', requestId: randomUUID() }, () => {
            if (getWorkspacePath() !== workspace || getAcceptedTurnRestoreRepairLatchOutcome(workspace)) throw new Error(label('failed'));
            if (message.action === 'limits') {
                if (!saveGameRules({ techniqueLimitsOff: message.off === true })) throw new Error(label('failed'));
                return;
            }
            const state = read(workspace);
            if (message.action === 'leave') {
                const fight = leaveFight({ ...state, entries: narrativeEntries(state).length > 0 ? state.entries : getGameEntryHistory() });
                if (fight && !commitGameState({ ...state, narrativeFight: fight }, { baseRevision: readStateRevision(state), mode: 'strict' }).ok) throw new Error(label('failed'));
                return;
            }
            // What a person can do does not change while blows are exchanged.
            if (openFight(reconcileNarrativeFight(state.narrativeFight, narrativeEntries(state)))) throw new Error(label('inFight'));
            const request = { ...message, ...(message.action === 'save' && !message.id ? { id: 'tq_' + randomUUID().replace(/-/g, '') } : {}) } as unknown as TechniqueAction;
            const next = applyTechniqueAction(state, request, fightContext().limitsOff === true);
            if ('error' in next) throw new Error(label(next.error));
            if (!commitGameState({ ...state, narrativeTechniques: next.doc }, { baseRevision: readStateRevision(state), mode: 'strict' }).ok) throw new Error(label('failed'));
            reserved = next.reserved === true;
        });
        if (result.status !== 'completed') throw new Error(result.status === 'failed' && result.error instanceof Error ? result.error.message : label('busy'));
        if (getWorkspacePath() === workspace) post({ ...techniquesView(workspace), ...(message.action === 'save' ? { saved: true } : {}), ...(reserved ? { notice: label('reserved') } : {}) });
    } catch (error) {
        post({ type: 'techniquesError', action: message.action, error: error instanceof Error ? error.message : String(error) });
    }
}
