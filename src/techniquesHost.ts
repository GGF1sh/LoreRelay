import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { getGmProvider, getWorkspacePath } from './workspacePaths';
import { commitGameState } from './stateManager';
import { readStateRevision } from './workspaceStateQueueCore';
import { loadGameRules, saveGameRules } from './gameRules';
import { getGameEntryHistory, sendCurrentState } from './gameStateSync';
import { getAcceptedTurnRestoreRepairLatchOutcome } from './acceptedTurnReplayGuard';
import { isFightScene, narrativeEntries } from './narrativeMemoryCore';
import { knownPeople, type PersonRef } from './narrativePeopleCore';
import { peopleContext } from './narrativePeopleHost';
import { fightContext, fightsReachGm } from './talkFightHost';
import { askGmOnce, canAskGmOnce, LANGUAGE_NAMES } from './gmOneShot';
import { cancelGmConnection } from './gmConnectionHost';
import { takeGmFailure } from './gmStatus';
import { getConfiguredLocale, t } from './i18n';
import { applyTechniqueAction, HERO, readTechniqueDraft, reconcileNarrativeTechniques, techniqueDraftPrompt, techniqueForce, techniquesOf, type Technique, type TechniqueAction } from './techniquesCore';
import { ALLY_STAMINA, canTakeBack, fightAbsent, fightAtHand, fightEnd, fightHelpers, fightNow, foeLook, headsLeft, heroLook, leaveFight, lookOf, moveFacts, movesAfter, openFight, placeScene, playOut, quickMove, readScene,
    reconcileNarrativeFight, restLeft, sceneMoves, scenePrompt, takeBackMove, talkChance, untoldTurns, type TalkFight } from './talkFightCore';
import type { DeterministicWorkspaceMutationGate } from './deterministicWorkspaceMutationGate';

const label = (key: string): string => t(['webview', 'techniques', key].join('.'));
const ACTIONS = ['save', 'remove', 'decline', 'rest', 'ready', 'teach', 'forget', 'leave', 'limits', 'move', 'playOut', 'back'];

function read(workspace: string): Record<string, any> {
    return JSON.parse(fs.readFileSync(path.join(workspace, 'game_state.json'), 'utf8'));
}

/** The save, with the conversation from the log where the save holds none. */
function readStory(workspace: string): Record<string, any> {
    const state = read(workspace);
    return narrativeEntries(state).length > 0 ? state : { ...state, entries: getGameEntryHistory() };
}

const spoken = (story: Record<string, any>) => narrativeEntries(story).filter(e => e.role === 'gm' || e.role === 'user');
/** The player's last words got no reply, or none yet. */
const unanswered = (story: Record<string, any>): boolean => spoken(story).pop()?.role === 'user';

/** A scene being written. It changes nothing until it is there, so moves go on meanwhile; only one GM call runs at a time. */
interface RunningScene { workspace: string; fight: string; from: number; to: number; stopped?: true }
let scene: RunningScene | undefined;
export const sceneRunning = (): boolean => scene !== undefined;

/** A fight is shown at the text field: it goes on, or the story has not taken up its end yet. */
export function fightAtHandNow(): boolean {
    const workspace = getWorkspacePath();
    if (!workspace || !fightContext().on || !fs.existsSync(path.join(workspace, 'game_state.json'))) return false;
    const story = readStory(workspace);
    return fightAtHand(reconcileNarrativeFight(story.narrativeFight, narrativeEntries(story))) !== undefined;
}

/** Techniques, who could learn them, and the fight as it stands. */
export function techniquesView(workspace: string): Record<string, unknown> {
    const state = read(workspace), entries = narrativeEntries(state), ctx = fightContext(), limitsOff = ctx.limitsOff === true;
    const doc = reconcileNarrativeTechniques(state.narrativeTechniques, entries), fights = reconcileNarrativeFight(state.narrativeFight, entries).fights;
    const people = knownPeople(state, peopleContext()).filter(p => p.met && p.name).map(p => ({ id: p.id, name: p.name }));
    const fight = ctx.on ? fightAtHand({ version: 1, fights }) : undefined, over = fight && fightEnd(fight), now = fight && fightNow(fight);
    const button = (item: Technique, by: PersonRef) => ({ id: item.id, name: item.name, by: by.id === HERO.id ? '' : by.name, who: by.id, look: item.look, left: restLeft(now!, item, by.id) });
    const movesOf = (f: TalkFight) => f.turns.flatMap((x) => { const m = moveFacts(f, x); return m ? [{ ...m, told: f.scenes?.some(s => m.n >= s.from && m.n <= s.to) === true }] : []; });
    return {
        type: 'techniquesView', on: ctx.on, ...(ctx.on ? {} : { off: { story: 'storyOnly', techniques: 'battleScreen', stats: 'battleScreen', unset: 'fightsOff' }[loadGameRules().playStyle ?? 'unset'] }), limitsOff, ...(fightsReachGm(getGmProvider(), vscode.workspace.getConfiguration('textAdventure').get<boolean>('antigravityRelay.enabled', false)) ? {} : { gmCannot: true }), people, offers: doc.offers.filter(o => !o.declined),
        items: doc.items.map((i) => {
            const force = techniqueForce(i, fight ? fight.limitsOff === true : limitsOff);
            // Infinity does not survive a message.
            return { ...i, force: { ...force, rest: Number.isFinite(force.rest) ? force.rest : -1, targets: Number.isFinite(force.targets) ? force.targets : -1 } };
        }),
        ...(fight && now ? { fight: {
            id: fight.id, round: now.round, hero: heroLook(now), ...(over ? { over } : {}), moves: movesOf(fight), back: canTakeBack(fight), ...(over ? {} : { absent: fightAbsent(state, doc.items, ctx, fight).map(p => p.name).slice(0, 6) }), talk: talkChance(fight, now) !== undefined,
            foes: fight.foes.map((f, i) => ({ name: f.name, look: foeLook(fight, now, i), heads: headsLeft(f, now.foes[i]), held: now.held.includes(i) && now.foes[i] > 0 })),
            allies: Object.entries(now.allies).map(([id, left]) => ({ name: people.find(p => p.id === id)?.name ?? '', look: lookOf(left, ALLY_STAMINA) })).filter(a => a.name),
            buttons: over ? [] : [...techniquesOf(doc, HERO.id).map(i => button(i, HERO)),
                ...doc.items.flatMap(i => fightHelpers(state, '', i.by, ctx, fight).filter(p => !i.away?.includes(p.id) && now.allies[p.id] !== 0).map(p => button(i, p)))],
        } } : {}),
        ...(canAskGmOnce() ? {} : { noScenes: true }), ...(scene?.workspace === workspace ? { scene: { fight: scene.fight, from: scene.from, to: scene.to } } : {}),
        scenes: fights.flatMap(f => f.scenes ?? []).map(({ turnId, from, to }) => ({ turnId, from, to })),
        records: fights.filter(f => f !== fight && f.turns.some(x => x.quick)).slice(-3).map(f => ({ id: f.id, turnId: f.turnId, foes: f.foes.map(x => x.name), moves: movesOf(f) })).filter(f => f.moves.length > 0),
        ended: fights.filter(f => f !== fight).flatMap((f) => { const end = fightEnd(f), last = f.turns[f.turns.length - 1]; return end ? [{ turnId: last?.turnId ?? (f.faded && f.leftAt || f.turnId), end, ...(f.faded ? { faded: true } : {}), foes: f.foes.map(x => x.name), rounds: last?.after.round ?? 0 }] : []; }).slice(-10),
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
        if (message.action === 'stopScene') { stopScene(); post(techniquesView(workspace)); return; }
        if (message.action === 'describe') { await describeMoves(workspace, message, gate, post, authorize, turnRunning); return; }
        if (!ACTIONS.includes(message.action)) return;
        if (!await authorize() || getWorkspacePath() !== workspace) throw new Error(label('failed'));
        let reserved = false, done = true;
        const result = await gate.run(workspace, { actionKind: 'techniques', requestId: randomUUID() }, () => {
            if (getWorkspacePath() !== workspace || getAcceptedTurnRestoreRepairLatchOutcome(workspace)) throw new Error(label('failed'));
            if (message.action === 'limits') {
                if (!saveGameRules({ techniqueLimitsOff: message.off === true })) throw new Error(label('failed'));
                return;
            }
            const state = read(workspace);
            if (['move', 'playOut', 'back'].includes(message.action)) {
                const story = readStory(workspace), at = fightAtHand(reconcileNarrativeFight(story.narrativeFight, narrativeEntries(story)));
                // Pressed twice, or on a page that has not caught up: the first press counts.
                if (!at || at.id !== message.fight || fightNow(at).round !== message.round) { done = false; return; }
                // A reply may still come for it, by way of a chat elsewhere, and it tells the turn as the fight stood when it was asked.
                if (unanswered(story)) throw new Error(label('unanswered'));
                if (scene?.fight === at.id && message.action === 'back' && fightNow(at).round <= scene.to) throw new Error(label('moveInScene'));
                const next = message.action === 'back' ? takeBackMove(story) : message.action === 'playOut' ? playOut(story, fightContext()) : quickMove(story, message.move ?? {}, fightContext());
                if ('error' in next) throw new Error(label(next.error));
                if (!commitGameState({ ...state, narrativeFight: next.doc }, { baseRevision: readStateRevision(state), mode: 'strict' }).ok) throw new Error(label('failed'));
                return;
            }
            if (message.action === 'leave') {
                if (unanswered(readStory(workspace))) throw new Error(label('unanswered'));
                const fight = leaveFight(readStory(workspace));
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
        if (getWorkspacePath() === workspace) post({ ...techniquesView(workspace), ...(['move', 'playOut', 'back'].includes(message.action) ? { done } : {}), ...(message.action === 'save' ? { saved: true } : {}), ...(reserved ? { notice: label('reserved') } : {}) });
    } catch (error) {
        post({ type: 'techniquesError', action: message.action, error: error instanceof Error ? error.message : String(error) });
        // Show how the fight really stands.
        if (['move', 'playOut', 'back', 'describe'].includes(message.action)) try { post(techniquesView(workspace)); } catch { /* The reason is told already. */ }
    }
}

/** Nothing of it is kept, even if the words still arrive. */
export function stopScene(): void {
    if (!scene) return;
    scene.stopped = true; scene = undefined;
    cancelGmConnection();
}

type Post = (m: Record<string, unknown>) => void;
interface SceneAsk { fight?: unknown; from?: unknown; to?: unknown; wish?: unknown; /** The scene to write anew. */ turnId?: string }
async function describeMoves(workspace: string, ask: SceneAsk, gate: DeterministicWorkspaceMutationGate, post: Post, authorize: () => Promise<boolean>, turnRunning: () => boolean): Promise<void> {
    if (scene || turnRunning()) throw new Error(label('busy'));
    if (!canAskGmOnce()) throw new Error(label('sceneNoGm'));
    const story = readStory(workspace), moves = sceneMoves(story, ask.fight, ask.from, ask.to), wish = typeof ask.wish === 'string' ? ask.wish.trim().slice(0, 300) : '';
    if ('error' in moves) throw new Error(label(moves.error));
    // Put after words that got no answer, a scene would pass for the answer, and the words would be there twice when sent again.
    if (unanswered(story)) throw new Error(label('unanswered'));
    const own: RunningScene = { workspace, fight: moves.fight.id, from: moves.from, to: moves.to };
    scene = own;
    try {
        if (!await authorize()) throw new Error(label('failed'));
        post(techniquesView(workspace));
        // Written anew, it is not led by its first version.
        const known = ask.turnId ? { ...story, entries: story.entries.filter((e: any) => e?.id !== ask.turnId) } : story;
        const reply = await askGmOnce(scenePrompt(known, moves.fight, moves.from, moves.to, wish, LANGUAGE_NAMES[getConfiguredLocale()]), '');
        if (reply === undefined || own.stopped) takeGmFailure();
        if (own.stopped) return;
        const text = reply === undefined ? undefined : readScene(reply);
        if (!text) throw new Error(label('sceneFailed'));
        const turnId = ask.turnId ?? 'scene-' + randomUUID();
        // Moves are made meanwhile, each in an instant: wait for one instead of losing the scene.
        for (let tries = 0; ; tries++) {
            const result = await gate.run(workspace, { actionKind: 'techniques', requestId: randomUUID() }, () => {
                if (own.stopped) return;
                if (getWorkspacePath() !== workspace || getAcceptedTurnRestoreRepairLatchOutcome(workspace)) throw new Error(label('failed'));
                const now = readStory(workspace), next = placeScene(now, { fight: own.fight, from: own.from, to: own.to, wish, seal: moves.seal, turnId, text });
                if (!next) throw new Error(label('sceneGone'));
                if (!commitGameState(next, { baseRevision: readStateRevision(now), mode: 'strict' }).ok) throw new Error(label('failed'));
            });
            if (result.status === 'completed') break;
            if (result.status === 'failed' || tries >= 50) throw result.status === 'failed' && result.error instanceof Error ? result.error : new Error(label('failed'));
            await new Promise(resolve => setTimeout(resolve, 100));
        }
    } finally { if (scene === own) scene = undefined; }
    if (getWorkspacePath() === workspace && !own.stopped) post(techniquesView(workspace));
}

/** "Write it again" for a scene changes its words alone. True when that, or the reason against it, was all there was to do. */
export async function rewriteLastScene(gate: DeterministicWorkspaceMutationGate, post: Post, authorize: () => Promise<boolean>, turnRunning: () => boolean): Promise<boolean> {
    const workspace = getWorkspacePath();
    if (!workspace || !fs.existsSync(path.join(workspace, 'game_state.json'))) return false;
    try {
        const story = readStory(workspace), entries = narrativeEntries(story), last = spoken(story).pop();
        if (scene) throw new Error(label('sceneBusy'));
        if (last?.role !== 'gm') {
            // Going back over the unanswered words would take a scene or the moves along, and leave the reply they follow.
            const reply = spoken(story).filter(e => e.role === 'gm').pop();
            if (reply && (isFightScene(reply.id) || movesAfter(story, reply.id))) throw new Error(label('unanswered'));
            return false;
        }
        if (!isFightScene(last.id)) {
            // The moves that follow the reply would go with it.
            if (movesAfter(story, last.id)) throw new Error(label('movesAfter'));
            return false;
        }
        const fight = reconcileNarrativeFight(story.narrativeFight, entries).fights.find(f => f.scenes?.some(s => s.turnId === last.id)), old = fight?.scenes?.find(s => s.turnId === last.id);
        if (!fight || !old) throw new Error(label('sceneGone'));
        await describeMoves(workspace, { fight: fight.id, from: old.from, to: old.to, wish: old.wish, turnId: last.id }, gate, post, authorize, turnRunning);
        // The page redraws a message it knows only with the whole conversation.
        await sendCurrentState(0, true);
    } catch (error) {
        post({ type: 'techniquesError', action: 'rewrite', error: error instanceof Error ? error.message : String(error) });
        try { post(techniquesView(workspace)); } catch { /* The reason is told already. */ }
    }
    return true;
}
