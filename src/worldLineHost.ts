// World lines (1.97), the side that touches the open game: when a turn is kept, how a line is left and entered, and what
// the screen gets to see. The screen only ever names a line or a message; files and paths stay here.
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { getWorkspacePath } from './workspacePaths';
import { checkPendingTurnResultFile, clearTurnResultRawHashAuthorityForEpochChange, forgetStoryInMemory, getGameEntryHistory, offerStrayReply, safeImageUri, sendCurrentState } from './gameStateSync';
import { clearCheckpointLedgerCaches } from './checkpointSnapshot';
import { clearWorldForgeCache } from './worldForge';
import { rebuildMemoryIndex } from './memoryService';
import { parseNpcRegistry } from './npcRegistry';
import { isValidCharacterId } from './characterId';
import { isValidEntryId } from './entryId';
import { findLastGmEntry, loadCheckpointFile } from './checkpoint';
import { handleRestoreCheckpoint, handleRestoreToTurn, isNarrativeOnly, sendCheckpointList } from './checkpointHandlers';
import { resetGmBridgeSessions } from './gmBridgeRunner';
import { recoverWaterNavigation } from './waterNavigationStore';
import { clearAcceptedTurnRestoreRepairLatchForRepair, clearCanonicalAcceptedTurnWitness, ensureAcceptedTurnWriterLease,
    getAcceptedTurnRestoreRepairLatchOutcome, keepAcceptedTurnTimelineEpoch, listQuarantinedTurnResults, loadExistingAcceptedTurnScope,
    quarantineRetainedTurnResult, renewAcceptedTurnTimelineEpochForRepair, requireAcceptedTurnRestoreRepair, runAcceptedTurnSingleFlight, runAcceptedTurnTimelineRestoreTransaction, wasTurnResultAccepted } from './acceptedTurnReplayGuard';
import { acquireModCanonicalAuthorization, areModCanonicalWritesAllowed, getVerifiedActiveModLock, isModActivationGateRefreshing, isModCanonicalAuthorizationCurrent,
    type ModCanonicalAuthorization } from './mods/modActivationGateHost';
import { initiativeParty } from './narrativeInitiativeCore';
import { readExchange } from './narrativeRecapCore';
import { buildWorldMap, commonMessages, compareLines, type LineStory } from './worldLineMapCore';
import { readGitTimeline } from './worldLineGitImport';
import { addLine, bindPrompt, changeTo, changingSince, clearReturnPoint, currentLineId, findTurn, finishPending, firstWords, forgetLeaving, holdReplies, importTurn, isWorldLineId, lastReply, lineText, loadIndex, MAX_LINE_NAME, MAX_LINE_NOTE, messagesOf,
    nameFrom, noteLeaving, readLeaving, readPending, readTurn, recordNow, removeLine, repliesHeld, saveIndex, storyLeft, turnFiles, turnReader, WorldLineError, type Leaving, type Message, type Recorded,
    type WorldLine, type WorldLineIndex, type WorldTurn } from './worldLineStoreCore';
import { t } from './i18n';
import type { DeterministicWorkspaceMutationGate } from './deterministicWorkspaceMutationGate';

const DRAWN = 12;
const MAX_FORK_NAMES = 200;
const LATCH_MARK = 'world line change';

export interface WorldLineDeps { gate: DeterministicWorkspaceMutationGate; post(message: Record<string, unknown>): void; log(line: string): void }
let deps: WorldLineDeps | undefined;
export function initWorldLines(value: WorldLineDeps): void { deps = value; }

const label = (key: string, args?: Record<string, string | number>): string => t(['webview', 'worldLines', key].join('.'), args);
/** Refused before anything was changed. The key tells the player why. */
class Refused extends Error {}
const refuse = (key: string): never => { throw new Refused(label('error.' + key)); };
const explain = (e: unknown): string => e instanceof Refused ? e.message : e instanceof WorldLineError ? label('error.' + e.code) : label('error.failed');
const campaignOf = (ws: string): string => loadExistingAcceptedTurnScope(ws)?.campaignInstanceId ?? '';
const modOf = (a: ModCanonicalAuthorization): string | undefined => a.mode === 'modded' ? a.lock.aggregateHash : undefined;
const nameOf = (line: WorldLine): string => line.name || label(line.origin ? 'origin' : line.unnamed ? 'new' : 'unnamed');

/**
 * Whether the story may be written, without asking for a new authorization. A new one makes every other one stale, such as
 * that of a trade the player is just being asked to confirm.
 */
async function writable(ws: string): Promise<boolean> {
    for (let i = 0; i < 100 && isModActivationGateRefreshing(ws); i += 1) await new Promise(resolve => setTimeout(resolve, 50));
    return areModCanonicalWritesAllowed(ws);
}

/** One window writes an adventure. The others wait until it is closed. */
const owns = (ws: string): boolean => ensureAcceptedTurnWriterLease(ws, 'world-lines') === undefined;

// ── Keeping turns ──
let told = '';
/** After a reply has joined the log, whichever way it came. Waits for its files to be complete. */
export function recordReply(): Promise<void> {
    const ws = getWorkspacePath();
    if (!ws) return Promise.resolve();
    return runAcceptedTurnSingleFlight(async () => {
        try {
            if (!await writable(ws) || getWorkspacePath() !== ws || getAcceptedTurnRestoreRepairLatchOutcome(ws)) return;
            recordNow(ws, campaignOf(ws), { onlyNewReply: true, mod: getVerifiedActiveModLock(ws)?.aggregateHash, claim: () => owns(ws) });
            told = '';
        } catch (error) {
            const text = `[LoreRelay] World lines: this turn was not kept (${error instanceof Error ? error.message : String(error)})`;
            if (text !== told) deps?.log(text);
            told = text;
        }
    });
}

async function authorizationFor(ws: string): Promise<ModCanonicalAuthorization> {
    const authorization = await acquireModCanonicalAuthorization(ws);
    if (!authorization || !isModCanonicalAuthorizationCurrent(authorization)) return refuse('safeMode');
    return authorization;
}
/** Alone: no reply is awaited and nothing else is being changed. */
async function exclusively<T>(ws: string, run: () => Promise<T>): Promise<T> {
    const result = await deps!.gate.run(ws, { actionKind: 'timeline_restore', requestId: `world-line-${randomUUID()}` }, run);
    if (result.status === 'completed') return result.value;
    if (result.status === 'failed') throw result.error;
    return refuse('busy');
}
const record = (ws: string, authorization: ModCanonicalAuthorization): Recorded => {
    if (getAcceptedTurnRestoreRepairLatchOutcome(ws)) return refuse('repair');
    if (!owns(ws)) return refuse('busy');
    return recordNow(ws, campaignOf(ws), { verify: true, mod: modOf(authorization) }) ?? refuse('noReply');
};

// ── Going to another line ──
/** Keeps the present, then puts the other line in its place. Only call inside exclusively(). */
async function go(ws: string, authorization: ModCanonicalAuthorization, target: WorldTurn, line: string, toFill = false): Promise<void> {
    if (target.mod !== modOf(authorization)) return refuse('mods');
    // Read in full once before the replay epoch turns, so that the usual reasons to refuse leave no trace.
    turnFiles(ws, target);
    const prior = loadExistingAcceptedTurnScope(ws);
    const result = await runAcceptedTurnTimelineRestoreTransaction(ws, 'world-line-change', () => {
        try {
            if (getWorkspacePath() !== ws || !isModCanonicalAuthorizationCurrent(authorization)) refuse('failed');
            // A reply may have arrived by itself since.
            const now = record(ws, authorization);
            bindPrompt(ws, now.line.id);
            // The last reply of the other story is no proof for the new replay epoch.
            changeTo(ws, now.turn, target, line, () => clearCanonicalAcceptedTurnWitness(ws), toFill);
        } catch (error) {
            // Until it is finished at the next start no reply may be accepted.
            if (unfinished(ws)) throw marked(error);
            // The old story is there as before, and goes on in its own epoch.
            try { if (prior) keepAcceptedTurnTimelineEpoch(ws, prior); } catch (e) { throw marked(e); }
            return error;
        }
        forgetFiles();
        return undefined;
    });
    if ('kind' in result) { deps?.log(`[LoreRelay] World lines: ${result.reason ?? ''}`); return refuse(unfinished(ws) || isMarked(ws) ? 'pending' : 'failed'); }
    if (result.value !== undefined) throw result.value;
    await showStory(ws);
}
/** Other files are in place: nothing in memory is right any more. */
function forgetFiles(): void {
    clearTurnResultRawHashAuthorityForEpochChange();
    forgetStoryInMemory();
    clearCheckpointLedgerCaches();
    clearWorldForgeCache();
}
/** The change is done by now, so a screen that cannot be told is no reason to call it failed. */
async function showStory(ws: string): Promise<void> {
    // A GM session that is continued, and the open screen, would go on with the other story.
    resetGmBridgeSessions();
    // The GM never gets a memory from the index that the story does not hold. The search on the screen reads it as it is.
    if (fs.existsSync(path.join(ws, 'memories', 'index.json'))) void rebuildMemoryIndex().catch(() => undefined);
    try { await sendCurrentState(0, true); sendCheckpointList(); }
    catch (error) { deps?.log(`[LoreRelay] World lines: ${error instanceof Error ? error.message : String(error)}`); }
}
function unfinished(ws: string): boolean {
    try { return readPending(ws) !== undefined; } catch { return true; }
}
/** What complete() can put right by itself. */
const marked = (error: unknown): Error => new Error(`${LATCH_MARK}: ${error instanceof Error ? error.message : String(error)}`);
const isMarked = (ws: string): boolean => getAcceptedTurnRestoreRepairLatchOutcome(ws)?.reason?.includes(LATCH_MARK) === true;

/**
 * Finishes a change that was cut off. The mark that stops every reply is set first and goes last, so wherever this is cut
 * off itself, it is simply done once more.
 */
async function complete(ws: string): Promise<void> {
    await authorizationFor(ws);
    await exclusively(ws, () => runAcceptedTurnSingleFlight(async () => {
        if (!owns(ws)) refuse('busy');
        if (!isMarked(ws)) requireAcceptedTurnRestoreRepair(ws, LATCH_MARK);
        quarantineRetainedTurnResult(ws, 'world-line-change');
        renewAcceptedTurnTimelineEpochForRepair(ws);
        finishPending(ws);
        clearCanonicalAcceptedTurnWitness(ws);
        forgetFiles();
        clearAcceptedTurnRestoreRepairLatchForRepair(ws);
    }));
}
/** Before the game is read. False when that was not possible. */
export async function finishWorldLineChange(): Promise<boolean> {
    const ws = getWorkspacePath();
    // A change that is going on in this very window looks after itself.
    if (!ws || repliesHeld(ws)) return true;
    const cut = unfinished(ws) || isMarked(ws), leaving = readLeaving(ws);
    // The note alone may be that of another window which is just changing the story.
    if (!cut && (!leaving || !settled(ws) || !owns(ws))) return true;
    try {
        const change = readPending(ws);
        await keepingReplies(ws, async () => { if (cut) await complete(ws); }, leaving ?? { at: changingSince(ws), line: change?.drop ? change.line : change ? currentLineId(ws) : '' });
        resetGmBridgeSessions();
        return true;
    } catch (error) {
        deps?.log(`[LoreRelay] World lines: an unfinished change could not be completed (${error instanceof Error ? error.message : String(error)})`);
        void vscode.window.showErrorMessage(label('error.pending'));
        return false;
    }
}

// ── A reply that comes just then ──
/**
 * A GM outside may write a reply while the story is being changed. It was meant for the story that is left: when that one
 * stays after all, the reply is handed in again. In another story only the player can let it in.
 * resumed: what was being left when the game was closed in the middle.
 */
async function keepingReplies<T>(ws: string, run: () => Promise<T>, resumed?: Leaving): Promise<T> {
    // One change at a time: a second one would take the reply for its own.
    if (repliesHeld(ws)) refuse('busy');
    // While a change is still to be finished, the story that was left first counts.
    const leaving = resumed ?? (settled(ws) ? undefined : readLeaving(ws)) ?? noteLeaving(ws);
    holdReplies(ws, true);
    try { return await run(); }
    finally {
        try { await handInReply(ws, leaving, resumed !== undefined); }
        catch (e) { deps?.log(`[LoreRelay] World lines: a waiting reply stays set aside (${e instanceof Error ? e.message : String(e)})`); }
        finally { holdReplies(ws, false); }
    }
}
/** With a change that is still to be finished no reply may be accepted at all. */
const settled = (ws: string): boolean => !unfinished(ws) && !getAcceptedTurnRestoreRepairLatchOutcome(ws);
async function handInReply(ws: string, leaving: Leaving, atStart: boolean): Promise<void> {
    if (!settled(ws)) return;
    const root = path.join(ws, 'turn_result.json');
    const { stays, waiting } = await runAcceptedTurnSingleFlight(async () => {
        const index = loadIndex(ws), stays = index?.current === (leaving.line ?? index?.lines[0]?.id);
        if (!stays) {
            storyLeft(ws);
            if (fs.existsSync(root) && !wasTurnResultAccepted(ws, root)) quarantineRetainedTurnResult(ws, 'world-line-change');
        }
        // What was accepted long ago is set aside too.
        const waiting = listQuarantinedTurnResults(ws, leaving.at).filter(f => !path.basename(f).includes('.other-world-line.') && !wasTurnResultAccepted(ws, f)).pop();
        if (stays && waiting && !fs.existsSync(root)) fs.renameSync(waiting, root);
        return { stays, waiting };
    });
    forgetLeaving(ws);
    holdReplies(ws, false);
    if (!stays) { if (waiting) void offerStrayReply(ws, waiting).catch(e => deps?.log(`[LoreRelay] World lines: ${e instanceof Error ? e.message : String(e)}`)); }
    // At the start the story is not read yet. The file is looked at after that.
    else if (!atStart && fs.existsSync(root) && !wasTurnResultAccepted(ws, root)) await checkPendingTurnResultFile();
}

const lineOf = (index: WorldLineIndex, id: unknown): WorldLine => index.lines.find(l => l.id === id) ?? refuse('gone');
/** A line that was made for a change that did not happen. */
function takeBack(ws: string, id: string): void {
    const index = loadIndex(ws);
    if (!index || index.current === id) return;
    saveIndex(ws, { ...index, lines: index.lines.filter(l => l.id !== id) });
}
/** A new line that begins at a turn, and goes there. toFill: its story is still to be put in place by fill(). */
async function begin(ws: string, authorization: ModCanonicalAuthorization, now: Recorded, from: WorldLine, turn: WorldTurn, forkEntry: string | undefined, toFill = false): Promise<void> {
    const index = loadIndex(ws) ?? now.index;
    const line = addLine(index, from, { tip: turn.id, campaign: now.line.campaign, unnamed: true, ...(forkEntry ? { forkEntry } : {}) });
    saveIndex(ws, index);
    try { await go(ws, authorization, turn, line.id, toFill); }
    catch (error) { if (!unfinished(ws)) takeBack(ws, line.id); throw error; }
}

/** False when the story could not be put in place; then the one that was left is there again. */
async function fill(ws: string, run: () => Promise<boolean | undefined>): Promise<boolean> {
    let done = false;
    try {
        done = await run() === true;
        // Until now a reply was only held back. It is not for the story that begins here.
        if (done) await runAcceptedTurnSingleFlight(async () => { quarantineRetainedTurnResult(ws, 'world-line-change'); clearReturnPoint(ws); });
    } catch (error) { done = false; deps?.log(`[LoreRelay] World lines: ${error instanceof Error ? error.message : String(error)}`); }
    if (done) { await recordReply(); return true; }
    requireAcceptedTurnRestoreRepair(ws, LATCH_MARK);
    try { await complete(ws); }
    catch (error) { deps?.log(`[LoreRelay] World lines: ${error instanceof Error ? error.message : String(error)}`); return refuse('pending'); }
    await showStory(ws);
    return false;
}

/** A line that was left before a word was said in it is no story. */
function dropEmpty(ws: string, left: Recorded): void {
    const { line } = left, messages = messagesOf(left.files);
    if (line.unnamed && !line.note && line.forkEntry && messages[messages.length - 1]?.id === line.forkEntry
        && !loadIndex(ws)?.lines.some(l => l.parent === line.id)) takeBack(ws, line.id);
}

async function fork(ws: string, entryId: string, lineId: unknown): Promise<void> {
    const authorization = await authorizationFor(ws);
    const rebuild = await exclusively(ws, async () => {
        recoverWaterNavigation(ws);
        const now = await runAcceptedTurnSingleFlight(async () => record(ws, authorization));
        const from = lineId === undefined ? now.line : lineOf(now.index, lineId), here = from.id === now.line.id;
        const messages = here ? messagesOf(now.files) : messagesOf(turnReader(ws, readTurn(ws, from.tip ?? '')));
        const at = messages.findIndex(m => m.id === entryId), reply = at < 0 ? undefined : lastReply(messages.slice(0, at + 1));
        if (!reply) return refuse('noReply');
        const isEnd = messages[messages.length - 1] === reply;
        const found = findTurn(ws, from.tip, reply) ?? (isEnd ? from.tip : undefined);
        if (found) { await begin(ws, authorization, now, from, readTurn(ws, found), reply.id); if (!here) dropEmpty(ws, now); return undefined; }
        // Turns from before world lines. The words alone can be taken back, a simulated world cannot.
        if (!here || !isNarrativeOnly(ws) || !getGameEntryHistory().some(e => e.id === reply.id)) return refuse('unrecorded');
        await begin(ws, authorization, now, from, now.turn, reply.id, true);
        return reply.id;
    });
    if (rebuild && !await fill(ws, () => handleRestoreToTurn(rebuild))) refuse('failed');
    sayStarted();
}
function sayStarted(): void {
    const open = label('open');
    void vscode.window.showInformationMessage(label('started'), open).then((picked) => { if (picked === open) deps?.post({ type: 'worldLinesOpen' }); });
}

async function switchTo(ws: string, lineId: unknown): Promise<void> {
    const authorization = await authorizationFor(ws);
    const name = await exclusively(ws, async () => {
        recoverWaterNavigation(ws);
        const now = await runAcceptedTurnSingleFlight(async () => record(ws, authorization));
        const line = lineOf(now.index, lineId);
        if (line.id === now.line.id) return '';
        if (line.campaign !== now.line.campaign || !line.tip) return refuse('gone');
        await go(ws, authorization, readTurn(ws, line.tip), line.id);
        dropEmpty(ws, now);
        return nameOf(line);
    });
    if (name) void vscode.window.showInformationMessage(label('moved', { name }));
}

/** The line a checkpoint was saved in, when that is not the one being played. */
export function checkpointFromOtherLine(checkpointId: string): boolean {
    const ws = getWorkspacePath();
    try {
        const id = ws ? loadCheckpointFile(ws, checkpointId)?.meta.worldLine : undefined, index = id ? loadIndex(ws!) : undefined;
        return Boolean(index && index.current !== id && index.lines.some(l => l.id === id));
    } catch { return false; }
}
/** A checkpoint of another line begins a new one, so the present story is not written over. */
export async function restoreCheckpointInItsLine(checkpointId: string): Promise<boolean | undefined> {
    const ws = getWorkspacePath();
    if (!ws || !deps) return handleRestoreCheckpoint(checkpointId);
    // In its own line it takes the story back, and a reply to what is taken back goes with it.
    if (!checkpointFromOtherLine(checkpointId)) return restoreCheckpoint(ws, checkpointId, false);
    try { return await keepingReplies(ws, () => restoreCheckpoint(ws, checkpointId, true)); }
    catch (error) { void vscode.window.showErrorMessage(explain(error)); return false; }
}
async function restoreCheckpoint(ws: string, checkpointId: string, other: boolean): Promise<boolean | undefined> {
    let begun = false;
    try {
        const authorization = await authorizationFor(ws), cp = loadCheckpointFile(ws, checkpointId);
        begun = await exclusively(ws, async () => {
            const now = await runAcceptedTurnSingleFlight(async () => record(ws, authorization));
            if (!other || !cp) return false;
            const from = lineOf(now.index, cp.meta.worldLine), reply = findLastGmEntry(cp.history) as Message | undefined;
            // The checkpoint does not hold chapters and the party. They come from the moment it was saved, or the end of its line.
            const base = readTurn(ws, (reply && findTurn(ws, from.tip, reply)) ?? from.tip ?? '');
            await begin(ws, authorization, now, from, base, reply?.id, true);
            return true;
        });
    } catch (error) {
        // In its own line a checkpoint is restored as ever. Without a kept present another line is not left.
        if (other) { void vscode.window.showErrorMessage(explain(error)); return false; }
        deps?.log(`[LoreRelay] World lines: the present was not kept before the checkpoint (${error instanceof Error ? error.message : String(error)})`);
    }
    if (!begun) {
        const restored = await handleRestoreCheckpoint(checkpointId);
        if (restored) await recordReply();
        return restored;
    }
    try {
        if (!await fill(ws, () => handleRestoreCheckpoint(checkpointId))) return false;
    } catch (error) { void vscode.window.showErrorMessage(explain(error)); return false; }
    sayStarted();
    return true;
}

// ── What the screen sees ──
type Reader = { get(name: string): Buffer | undefined };
const diskReader = (ws: string): Reader => ({ get: (name) => { try { return fs.readFileSync(path.join(ws, name)); } catch { return undefined; } } });

/** A line with its own names, party and chapters. */
function storyOf(line: WorldLine, reader: Reader): LineStory {
    const json = (name: string): any => { try { return JSON.parse(reader.get(name)?.toString('utf8') ?? 'null'); } catch { return null; } };
    const state = json('game_state.json') ?? {}, log = json('game_history.json'), history = Array.isArray(log) ? log : [];
    const messages = messagesOf(reader) as any[];
    const registry = parseNpcRegistry(json('npc_registry.json') ?? {}), party = json('characters/party.json');
    const members = (Array.isArray(party) ? party.filter((id): id is string => typeof id === 'string' && isValidCharacterId(id)) : [])
        .map(id => ({ id, char: json(`characters/${id}.json`) ?? undefined }));
    const people = initiativeParty(members, reader.get('characters/active_character.txt')?.toString('utf8').trim() || undefined);
    const known = new Set(messages.map(m => m.id)), chapters: LineStory['chapters'] = [];
    for (const raw of json('sagas/index.json')?.chapters ?? []) {
        const chapter = json(`sagas/${path.basename(String(raw))}.json`), ids = Array.isArray(chapter?.sourceTurnIds) ? chapter.sourceTurnIds.map(String) : [];
        if (ids.length > 0 && ids.every((id: string) => known.has(id))) chapters.push({ title: String(chapter.title ?? ''), entryId: ids[ids.length - 1] });
    }
    return { id: line.id, parent: line.parent, state, messages, history, chapters, ctx: {
        npcNames: Object.fromEntries(Object.entries(registry.npcs).map(([id, n]) => [id, n.name])), ...people,
        playerNames: (people.playerIds ?? []).map(id => members.find(m => m.id === id)?.char?.name).filter((n): n is string => typeof n === 'string' && n !== ''), log: history } };
}
const kept = new Map<string, LineStory>();
function load(ws: string, index: WorldLineIndex, line: WorldLine): LineStory {
    if (line.id === index.current) return storyOf(line, diskReader(ws));
    const key = [ws, line.id, line.tip].join('\n');
    let story = kept.get(key);
    if (!story) {
        story = storyOf(line, turnReader(ws, readTurn(ws, line.tip ?? '')));
        if (kept.size > 2 * DRAWN) kept.clear();
        kept.set(key, story);
    }
    return story;
}

function view(ws: string, index: WorldLineIndex): Record<string, unknown> {
    const current = lineOf(index, index.current), lines = index.lines.filter(l => l.campaign === current.campaign);
    const recent = lines.filter(l => !l.hidden || l === current).sort((a, b) => Number(b === current) - Number(a === current) || b.playedAt.localeCompare(a.playedAt)).slice(0, DRAWN);
    const broken = new Set<string>(), stories: LineStory[] = [];
    for (const l of lines.filter(l => recent.includes(l))) { try { stories.push(load(ws, index, l)); } catch { broken.add(l.id); } }
    const map = buildWorldMap(stories);
    return {
        type: 'worldLinesView',
        lines: lines.map(l => ({ id: l.id, name: nameOf(l), ownName: l.name, note: l.note, current: l === current, hidden: l.hidden === true, broken: broken.has(l.id), playedAt: l.playedAt, ...(map.lines.find(m => m.id === l.id) ?? {}) })),
        forks: map.forks.map(f => ({ ...f, name: index.forks?.[`${f.turn}:${f.entryId}`] ?? '' })),
    };
}
/** Before the first look: the present is kept, and what Git Timeline had is taken over, once. */
async function prepare(ws: string): Promise<WorldLineIndex> {
    const index = loadIndex(ws);
    if (index?.git) return index;
    const authorization = await authorizationFor(ws);
    return exclusively(ws, async () => {
        const now = await runAcceptedTurnSingleFlight(async () => record(ws, authorization));
        const found = await readGitTimeline(ws, now.files);
        const list = loadIndex(ws) ?? now.index, here = lineOf(list, list.current);
        if (found?.stories.length) {
            const main = found.stories.find(s => s.main), first = messagesOf((main?.files ?? now.files));
            if (main) delete here.origin;
            for (const story of [...found.stories].sort((a, b) => Number(b.main) - Number(a.main))) {
                const messages = messagesOf(story.files), turn = importTurn(ws, story.files, modOf(authorization));
                const line = addLine(list, undefined, { tip: turn.id, campaign: here.campaign, ...(story === main ? { origin: true } : {}) });
                const last = messages[messages.length - 1];
                if (typeof last?.timestamp === 'string') line.playedAt = last.timestamp;
                if (story !== main) line.name = nameBehind(first, messages);
            }
            if (main) {
                if (!here.name) here.name = nameBehind(first, messagesOf(now.files));
                // The first story stands first.
                list.lines.sort((a, b) => Number(b.origin === true) - Number(a.origin === true));
            }
        }
        list.git = new Date().toISOString();
        saveIndex(ws, list);
        return list;
    });
}
function nameBehind(first: readonly Message[], own: readonly Message[]): string {
    const words = firstWords(own.slice(commonMessages(first, own)), undefined);
    return words ? nameFrom(words) : '';
}

const ACTIONS = ['view', 'read', 'compare', 'fork', 'switch', 'name', 'forkName', 'hide', 'show', 'remove'];
export async function handleWorldLines(message: Record<string, any>): Promise<void> {
    const ws = getWorkspacePath();
    if (!ws || !deps || !ACTIONS.includes(message.action) || !fs.existsSync(path.join(ws, 'game_state.json'))) return;
    const { post } = deps, action = message.action as string;
    const show = (): void => { const index = loadIndex(ws); if (index && getWorkspacePath() === ws) post(view(ws, index)); };
    try {
        if ((message.line !== undefined && !isWorldLineId(message.line)) || (message.entryId !== undefined && !isValidEntryId(message.entryId))) return;
        if (action === 'view') {
            let index: WorldLineIndex;
            // While a reply is awaited the map can still be looked at.
            try { index = await prepare(ws); } catch (error) { const old = loadIndex(ws); if (!old) throw error; index = old; }
            if (getWorkspacePath() === ws) post(view(ws, index));
            return;
        }
        if (action === 'read' || action === 'compare') {
            const index = loadIndex(ws) ?? refuse('gone');
            const story = (id: unknown): LineStory => load(ws, index, lineOf(index, id));
            if (action === 'compare') {
                if (!isWorldLineId(message.other)) return;
                post({ type: 'worldLinesCompared', a: message.line, b: message.other, ...compareLines(story(message.line), story(message.other)) });
                return;
            }
            const line = lineOf(index, message.line), { messages } = load(ws, index, line);
            const page = readExchange(messages as any, message.entryId) ?? { id: message.entryId, lines: [] };
            for (const l of page.lines) { const uri = l.image ? safeImageUri(l.image) : undefined; if (uri) l.image = uri; else delete l.image; }
            const reply = messages.find(m => m.id === [...page.lines].reverse().find(l => l.role === 'gm')?.id) as Message | undefined;
            const here = line.id === index.current, canFork = Boolean(reply) && (reply === messages[messages.length - 1] || Boolean(findTurn(ws, line.tip, reply!)) || (here && isNarrativeOnly(ws)));
            post({ type: 'worldLineTalk', line: line.id, ...page, reply: reply?.id, canFork });
            return;
        }
        if (action === 'fork') { if (message.entryId) { await keepingReplies(ws, () => fork(ws, message.entryId, message.line)); post({ type: 'worldLineStarted' }); } }
        else if (action === 'switch') await keepingReplies(ws, () => switchTo(ws, message.line));
        else {
            if (!await writable(ws)) refuse('safeMode');
            if (action === 'remove') {
                const button = label('removeForGood'), name = nameOf(lineOf(loadIndex(ws) ?? refuse('gone'), message.line));
                if (await vscode.window.showWarningMessage(label('confirmRemove', { name }), { modal: true }, button) !== button) return;
            }
            await exclusively(ws, () => runAcceptedTurnSingleFlight(async () => {
                if (!owns(ws)) refuse('busy');
                const index = loadIndex(ws) ?? refuse('gone');
                if (action === 'forkName') {
                    const turn = Number(message.turn), key = `${turn}:${message.entryId}`, names = { ...index.forks }, name = lineText(message.name, MAX_LINE_NAME);
                    if (!message.entryId || !Number.isInteger(turn) || turn < 1) return;
                    if (name) names[key] = name; else delete names[key];
                    if (Object.keys(names).length > MAX_FORK_NAMES) refuse('limit');
                    index.forks = names;
                } else {
                    const line = lineOf(index, message.line);
                    if (action === 'remove') { removeLine(ws, line.id); return; }
                    if (action === 'hide') { if (line.id === index.current) refuse('current'); line.hidden = true; }
                    if (action === 'show') delete line.hidden;
                    if (action === 'name') {
                        const name = lineText(message.name, MAX_LINE_NAME);
                        if (name !== line.name) { line.name = name; if (name) delete line.unnamed; }
                        line.note = lineText(message.note, MAX_LINE_NOTE);
                    }
                }
                saveIndex(ws, index);
            }));
        }
        show();
    } catch (error) {
        if (!(error instanceof Refused)) deps.log(`[LoreRelay] World lines: ${error instanceof Error ? error.message : String(error)}`);
        post({ type: 'worldLinesError', error: explain(error) });
        // The button beside a message has no window to show it in.
        if (message.from === 'log') void vscode.window.showErrorMessage(explain(error));
    }
}
