import * as fs from 'fs';
import * as path from 'path';
import { isValidCharacterId } from './characterId';
import { writeJsonAtomicNoVscode as writeJson } from './campaignCombatAtomicWriteCore';

/**
 * The GM rewrites one note per character (dynamic_profiles.json). The note has no history of its own,
 * so an undone turn, including a whispered secret, would stay in it and be told to the GM again.
 * This journal keeps what each accepted turn replaced, so a rewind can put it back.
 */
export interface ProfileMemoChange { entryId: string; characterId: string; before: string | null; after: string }
interface TimelineEntry { id?: unknown; role?: unknown; content?: unknown; editedAt?: unknown }
/** The notes and their history as one unit, so a checkpoint can bring both back exactly. */
export interface ProfileMemoSnapshot { notes: Record<string, string>; journal: ProfileMemoChange[] }

const MAX_CHANGES = 400;
const MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024;
export const profileNotesPath = (ws: string) => path.join(ws, 'characters', 'dynamic_profiles.json');
/** Outside runtime/, which Git Timeline ignores: each branch must carry the history of its own notes. */
export const PROFILE_MEMO_JOURNAL_FILE = '.text-adventure/profile_memo_journal.json';
export const profileJournalPath = (ws: string) => path.join(ws, PROFILE_MEMO_JOURNAL_FILE);

function readJson(file: string): unknown {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return undefined; }
}

function parseNotes(raw: unknown): Map<string, string> {
    return new Map(raw && typeof raw === 'object' && !Array.isArray(raw)
        ? Object.entries(raw).filter((pair): pair is [string, string] => typeof pair[1] === 'string') : []);
}

const readProfiles = (ws: string) => parseNotes(readJson(profileNotesPath(ws)));

function parseJournal(raw: unknown): ProfileMemoChange[] {
    return Array.isArray(raw) ? raw.filter((item): item is ProfileMemoChange => !!item && typeof item === 'object'
        && typeof item.entryId === 'string' && typeof item.characterId === 'string' && typeof item.after === 'string'
        && (item.before === null || typeof item.before === 'string')).slice(-MAX_CHANGES) : [];
}

const readJournal = (ws: string) => parseJournal(readJson(profileJournalPath(ws)));

/** A missing file is empty. A file that is there but cannot be read must not be taken for an empty one. */
function readForSnapshot(file: string, empty: unknown): unknown {
    if (!fs.existsSync(file)) return empty;
    const stat = fs.lstatSync(file);
    return stat.isFile() && stat.size <= MAX_SNAPSHOT_BYTES ? readJson(file) : undefined;
}

/** Undefined when a file is damaged: the checkpoint then holds no notes, and restoring it cannot wipe them. */
export function captureProfileMemos(ws: string): ProfileMemoSnapshot | undefined {
    return parseProfileMemoSnapshot({
        notes: readForSnapshot(profileNotesPath(ws), {}),
        journal: readForSnapshot(profileJournalPath(ws), []),
    });
}

/** Undefined when the value is not a snapshot, as in checkpoints saved before notes were included. */
export function parseProfileMemoSnapshot(raw: unknown): ProfileMemoSnapshot | undefined {
    const value = raw as { notes?: unknown; journal?: unknown } | null | undefined;
    if (!value || typeof value !== 'object' || !value.notes || typeof value.notes !== 'object' || Array.isArray(value.notes)
        || !Array.isArray(value.journal)) return undefined;
    const snapshot = { notes: Object.fromEntries(parseNotes(value.notes)), journal: parseJournal(value.journal) };
    return Buffer.byteLength(JSON.stringify(snapshot), 'utf8') <= MAX_SNAPSHOT_BYTES ? snapshot : undefined;
}

/** Notes straight from a GM reply. The turn is already accepted, so a wrong shape is skipped, never an error. */
export function applyGmProfileUpdates(ws: string, entryId: string, updates: unknown): void {
    if (!Array.isArray(updates)) return;
    const notes: Record<string, string> = {};
    for (const update of updates) {
        if (isValidCharacterId(update?.characterId) && typeof update.dynamicProfile === 'string' && update.dynamicProfile.trim()) {
            notes[update.characterId] = update.dynamicProfile;
        }
    }
    if (!Object.keys(notes).length) return;
    recordProfileMemoChanges(ws, entryId, notes);
    writeJson(profileNotesPath(ws), { ...Object.fromEntries(readProfiles(ws)), ...notes });
}

/** Call before the notes are written. `updates` maps a character ID to its new note. */
export function recordProfileMemoChanges(ws: string, entryId: string, updates: Record<string, string>): void {
    const profiles = readProfiles(ws);
    const journal = readJournal(ws);
    let changed = false;
    for (const [characterId, after] of Object.entries(updates)) {
        const before = profiles.get(characterId) ?? null;
        if (before === after) continue;
        // Always a new record. An older one with this ID may belong to a turn that was refused or archived.
        journal.push({ entryId, characterId, before, after });
        changed = true;
    }
    if (changed) writeJson(profileJournalPath(ws), journal.slice(-MAX_CHANGES));
}

/**
 * Put back the notes of turns that left the timeline. Turn IDs are reused after an undo, so a turn
 * survives only when its ID and its text are both unchanged. A note edited since then is left alone.
 * A turn that was not in the timeline before (moved into a saga chapter) did not leave it now, and a
 * reply the user corrected by hand is still the same turn: when in doubt, the note stays.
 */
export function rollbackProfileMemos(ws: string, before: readonly TimelineEntry[], after: readonly TimelineEntry[]): void {
    const journal = readJournal(ws);
    if (!journal.length) return;
    const next = new Map(after.map(entry => [entry.id, entry]));
    const removed = new Set(before.filter(entry => {
        const same = next.get(entry.id);
        return entry.role === 'gm' && !(same && (same.content === entry.content || same.editedAt || entry.editedAt));
    }).map(entry => entry.id));
    const profiles = readProfiles(ws);
    const kept: ProfileMemoChange[] = [];
    let restored = false;
    for (const change of [...journal].reverse()) {
        if (!removed.has(change.entryId)) { kept.unshift(change); continue; }
        if (profiles.get(change.characterId) !== change.after) continue;
        if (change.before === null) profiles.delete(change.characterId);
        else profiles.set(change.characterId, change.before);
        restored = true;
    }
    if (restored) writeJson(profileNotesPath(ws), Object.fromEntries(profiles));
    if (kept.length !== journal.length) writeJson(profileJournalPath(ws), kept);
}

/** Turns moved into a saga chapter can no longer be undone, and their IDs may be used again. */
export function forgetArchivedProfileMemos(ws: string, history: readonly TimelineEntry[]): void {
    const journal = readJournal(ws);
    const ids = new Set(history.map(entry => entry.id));
    const kept = journal.filter(change => ids.has(change.entryId));
    if (kept.length !== journal.length) writeJson(profileJournalPath(ws), kept);
}
