import * as fs from 'fs';
import * as path from 'path';

/**
 * The GM rewrites one note per character (dynamic_profiles.json). The note has no history of its own,
 * so an undone turn, including a whispered secret, would stay in it and be told to the GM again.
 * This journal keeps what each accepted turn replaced, so a rewind can put it back.
 */
interface ProfileMemoChange { entryId: string; characterId: string; before: string | null; after: string }
interface TimelineEntry { id?: unknown; role?: unknown; content?: unknown }

const MAX_CHANGES = 400;
const profilesPath = (ws: string) => path.join(ws, 'characters', 'dynamic_profiles.json');
const journalPath = (ws: string) => path.join(ws, '.text-adventure', 'runtime', 'profile_memo_journal.json');

function readJson(file: string): unknown {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return undefined; }
}

function writeJson(file: string, value: unknown): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(value, null, 2), 'utf8');
    fs.renameSync(temporary, file);
}

function readProfiles(ws: string): Map<string, string> {
    const raw = readJson(profilesPath(ws));
    return new Map(raw && typeof raw === 'object' && !Array.isArray(raw)
        ? Object.entries(raw).filter((pair): pair is [string, string] => typeof pair[1] === 'string') : []);
}

function readJournal(ws: string): ProfileMemoChange[] {
    const raw = readJson(journalPath(ws));
    return Array.isArray(raw) ? raw.filter((item): item is ProfileMemoChange => !!item && typeof item === 'object'
        && typeof item.entryId === 'string' && typeof item.characterId === 'string' && typeof item.after === 'string'
        && (item.before === null || typeof item.before === 'string')) : [];
}

/** Call before the notes are written. `updates` maps a character ID to its new note. */
export function recordProfileMemoChanges(ws: string, entryId: string, updates: Record<string, string>): void {
    const profiles = readProfiles(ws);
    const journal = readJournal(ws);
    let changed = false;
    for (const [characterId, after] of Object.entries(updates)) {
        const before = profiles.get(characterId) ?? null;
        if (before === after) continue;
        const known = journal.find(item => item.entryId === entryId && item.characterId === characterId);
        if (known) known.after = after;
        else journal.push({ entryId, characterId, before, after });
        changed = true;
    }
    if (changed) writeJson(journalPath(ws), journal.slice(-MAX_CHANGES));
}

/**
 * Put back the notes of turns that left the timeline. Turn IDs are reused after an undo, so a turn
 * survives only when its ID and its text are both unchanged. A note edited since then is left alone.
 */
export function rollbackProfileMemos(ws: string, before: readonly TimelineEntry[], after: readonly TimelineEntry[]): void {
    const journal = readJournal(ws);
    if (!journal.length) return;
    const previous = new Map(before.map(entry => [entry.id, entry.content]));
    const surviving = new Set(after.filter(entry => entry.role === 'gm' && previous.get(entry.id) === entry.content).map(entry => entry.id));
    const profiles = readProfiles(ws);
    const kept: ProfileMemoChange[] = [];
    let restored = false;
    for (const change of [...journal].reverse()) {
        if (surviving.has(change.entryId)) { kept.unshift(change); continue; }
        if (profiles.get(change.characterId) !== change.after) continue;
        if (change.before === null) profiles.delete(change.characterId);
        else profiles.set(change.characterId, change.before);
        restored = true;
    }
    if (restored) writeJson(profilesPath(ws), Object.fromEntries(profiles));
    if (kept.length !== journal.length) writeJson(journalPath(ws), kept);
}
