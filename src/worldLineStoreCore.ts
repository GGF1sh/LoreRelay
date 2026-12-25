// World lines (1.97): every reply is kept as a moment of its story, so another choice can be tried and the first story is
// still there. Contents are stored once under their hash and never rewritten. fs, no vscode.
import * as fs from 'fs';
import * as path from 'path';
import { createHash, randomUUID } from 'crypto';
import { gunzipSync, gzipSync } from 'zlib';
import { renameWithRetrySync } from './campaignCombatAtomicWriteCore';
import { evidenceText } from './narrativeKnowledgeCore';

export const WORLD_LINES_DIR = '.text-adventure/worldlines';
const MESSAGES_PER_BLOCK = 32;
const LINES_PER_BLOCK = 64;
const MAX_FILE_BYTES = 128 * 1024 * 1024;
const MAX_TURNS = 200_000;
const TMP = '.worldline.tmp';
export const MAX_LINE_NAME = 40;
export const MAX_LINE_NOTE = 200;
const AUTO_NAME = 20;

/** What makes up a moment of the story. Everything else in the folder is shared by all lines. */
export const STORY_PATHS = [
    'game_state.json', 'game_history.json', 'party.json', 'characters', '.text-adventure/profile_memo_journal.json', 'dice_ledger.json',
    'world_forge.json', 'state_journal.ndjson', 'sagas',
    'world_state.json', 'npc_registry.json', 'vehicle_state.json', 'settlement_state.json', 'settlement_layout.json', 'discoveries.json', 'campaign_resources.json',
] as const;

/** The hash of the whole content, or how to put it together again from blocks that later turns share. */
export type StoredFile = string | { whole: string; rest: string; key: string; blocks: string[] } | { whole: string; lines: string[] };
export interface WorldTurn {
    id: string;
    parent?: string;
    savedAt: string;
    /** The last reply in it, and what it said: after an undo the next reply can get the same ID again. */
    entryId?: string;
    replyHash?: string;
    /** The last message. Not the reply when the player had already written on. */
    last?: string;
    /** The MOD set it was played with. Another set may read the save differently. */
    mod?: string;
    files: Record<string, StoredFile>;
}
export interface WorldLine {
    id: string;
    /** Empty = the screen says what it is. */
    name: string;
    note: string;
    tip?: string;
    /** The line it was started from, and the reply after which it goes its own way. */
    parent?: string;
    forkEntry?: string;
    /** The next ordinary words of the player become its name. */
    unnamed?: true;
    origin?: true;
    hidden?: true;
    campaign: string;
    createdAt: string;
    playedAt: string;
}
export interface WorldLineIndex {
    version: 1;
    current: string;
    lines: WorldLine[];
    /** The player's own names for places where the story parts, by reply. */
    forks?: Record<string, string>;
    /** Git Timeline was taken over once. */
    git?: string;
}
export interface PendingSwitch { from: string; to: string; line: string; /** A line that goes with it. */ drop?: string }
export type Message = { id: string; role: string; content: string; editedAt?: string; utterance?: { scope?: string; text?: string } } & Record<string, any>;
export type StoryFiles = Map<string, Buffer>;

export type WorldLineProblem = 'damaged' | 'missing' | 'unreadable' | 'pending' | 'moving';
export class WorldLineError extends Error {
    constructor(readonly code: WorldLineProblem, detail: string) { super(`${code}: ${detail}`); }
}

const dir = (ws: string, ...rest: string[]): string => path.join(ws, ...WORLD_LINES_DIR.split('/'), ...rest);
const hashOf = (data: Buffer | string): string => createHash('sha256').update(data).digest('hex').slice(0, 32);
const newId = (prefix: string): string => `${prefix}_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`;
const ID = /^[a-z]_[a-z0-9]{1,16}_[a-f0-9]{8}$/;
const HASH = /^[a-f0-9]{32}$/;
export const isWorldLineId = (id: unknown): id is string => typeof id === 'string' && ID.test(id);
export const lineText = (v: unknown, max: number): string => typeof v === 'string'
    ? Array.from(v.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim()).slice(0, max).join('') : '';

function writeAtomic(file: string, data: Buffer | string): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + TMP, data);
    renameWithRetrySync(file + TMP, file);
}

// ── Contents ──
function put(ws: string, data: Buffer | string): string {
    const hash = hashOf(data), file = dir(ws, 'objects', hash + '.gz');
    if (!fs.existsSync(file)) writeAtomic(file, gzipSync(data));
    return hash;
}
function get(ws: string, hash: string): Buffer {
    if (!HASH.test(hash)) throw new WorldLineError('damaged', 'content name');
    const file = dir(ws, 'objects', hash + '.gz');
    let data: Buffer;
    try { data = gunzipSync(fs.readFileSync(file), { maxOutputLength: MAX_FILE_BYTES }); }
    catch (e) { throw new WorldLineError((e as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'damaged', hash); }
    if (hashOf(data) !== hash) throw new WorldLineError('damaged', hash);
    return data;
}

const blocksOf = <T>(items: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
const splitLines = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** Messages and the journal only grow, so they go into blocks. A file that would not come back byte for byte is kept whole. */
function store(ws: string, name: string, data: Buffer): StoredFile {
    const text = data.toString('utf8');
    if (name.endsWith('.ndjson')) {
        const lines = splitLines(text);
        if (lines.length > LINES_PER_BLOCK && Buffer.from(lines.join('')).equals(data)) {
            return { whole: hashOf(data), lines: blocksOf(lines, LINES_PER_BLOCK).map(b => put(ws, b.join(''))) };
        }
    }
    if (name === 'game_state.json' || name === 'game_history.json') {
        try {
            const value = JSON.parse(text), key = Array.isArray(value) ? '' : 'entries', items = key ? value[key] : value;
            if (Array.isArray(items) && Buffer.from(JSON.stringify(value, null, 2)).equals(data)) {
                return { whole: hashOf(data), rest: put(ws, key ? JSON.stringify({ ...value, [key]: [] }) : '[]'), key,
                    blocks: blocksOf(items, MESSAGES_PER_BLOCK).map(b => put(ws, JSON.stringify(b))) };
            }
        } catch { /* Not a file of ours to take apart. */ }
    }
    return put(ws, data);
}
function restore(ws: string, file: StoredFile): Buffer {
    if (typeof file === 'string') return get(ws, file);
    let data: Buffer;
    if ('lines' in file) data = Buffer.concat(file.lines.map(h => get(ws, h)));
    else {
        const items = file.blocks.flatMap(h => JSON.parse(get(ws, h).toString('utf8')));
        const rest = JSON.parse(get(ws, file.rest).toString('utf8'));
        data = Buffer.from(JSON.stringify(file.key ? { ...rest, [file.key]: items } : items, null, 2));
    }
    if (hashOf(data) !== file.whole) throw new WorldLineError('damaged', file.whole);
    return data;
}
const hashesIn = (file: StoredFile): string[] => typeof file === 'string' ? [file] : 'lines' in file ? file.lines : [file.rest, ...file.blocks];
const wholeOf = (file: StoredFile): string => typeof file === 'string' ? file : file.whole;

// ── The story files in the folder ──
/** A name from a record is only ever used when it is one this module could have written. */
export function isStoryFile(name: string): boolean {
    const parts = name.split('/');
    if (name.length > 400 || /[\\:*?"<>|\u0000-\u001f]/.test(name) || parts.some(p => p === '' || /^\.+$/.test(p) || /[. ]$/.test(p))) return false;
    return !name.endsWith('.tmp') && STORY_PATHS.some(p => name === p || (!path.posix.extname(p) && name.startsWith(p + '/')));
}
function listStoryFiles(ws: string): string[] {
    const found: string[] = [];
    const visit = (name: string): void => {
        let stat: fs.Stats;
        try { stat = fs.lstatSync(path.join(ws, name)); }
        catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return; throw e; }
        // A link leads to something outside this story. It stays as it is, for every line.
        if (stat.isSymbolicLink()) return;
        if (stat.isDirectory()) { for (const child of fs.readdirSync(path.join(ws, name))) visit(`${name}/${child}`); return; }
        if (!stat.isFile() || !isStoryFile(name)) return;
        if (stat.size > MAX_FILE_BYTES) throw new WorldLineError('unreadable', name);
        found.push(name);
    };
    for (const p of STORY_PATHS) visit(p);
    return found;
}
const stamp = (ws: string, names: readonly string[]): string => names.map((n) => { const s = fs.statSync(path.join(ws, n)); return `${n}|${s.size}|${s.mtimeMs}`; }).join('\n');

/** All of them as they were at one moment. Another program, such as the chapter script, may be writing. */
export function readStoryFiles(ws: string): StoryFiles {
    for (let i = 0; i < 4; i += 1) {
        try {
            const names = listStoryFiles(ws), before = stamp(ws, names);
            const files = new Map(names.map(n => [n, fs.readFileSync(path.join(ws, n))]));
            const again = listStoryFiles(ws);
            if (again.length === names.length && stamp(ws, again) === before) return files;
        } catch (e) {
            if (e instanceof WorldLineError) throw e;
            if (i === 3) throw new WorldLineError('unreadable', (e as Error).message);
        }
    }
    throw new WorldLineError('moving', 'the story files keep changing');
}

export function messagesOf(files: { get(name: string): Buffer | undefined }): Message[] {
    const read = (name: string, key?: string): Message[] => {
        try {
            const value = JSON.parse(files.get(name)?.toString('utf8') ?? 'null'), items = key ? value?.[key] : value;
            return Array.isArray(items) ? items.filter(e => e && typeof e.id === 'string' && typeof e.content === 'string') : [];
        } catch { return []; }
    };
    // The save holds all messages, those of finished chapters too. Older saves held only the last ones, and the log the rest.
    const own = read('game_state.json', 'entries'), log = read('game_history.json'), ids = new Set(own.map(e => e.id));
    const at = own.length > 0 ? log.findIndex(e => e.id === own[0].id) : -1;
    return [...(at < 0 ? log : log.slice(0, at)).filter(e => !ids.has(e.id)), ...own];
}
const replyHash = (e: Message): string => hashOf(e.content);
export const lastReply = (messages: readonly Message[]): Message | undefined => [...messages].reverse().find(e => e.role === 'gm');

// ── Index and turns ──
function parseIndex(raw: any): WorldLineIndex | undefined {
    if (!raw || raw.version !== 1 || !Array.isArray(raw.lines)) return undefined;
    const lines: WorldLine[] = raw.lines.filter((l: any) => l && isWorldLineId(l.id) && (l.tip === undefined || isWorldLineId(l.tip))).map((l: any) => ({
        id: l.id, name: lineText(l.name, MAX_LINE_NAME), note: lineText(l.note, MAX_LINE_NOTE), ...(l.tip ? { tip: l.tip } : {}),
        ...(isWorldLineId(l.parent) ? { parent: l.parent } : {}), ...(typeof l.forkEntry === 'string' ? { forkEntry: l.forkEntry } : {}),
        ...(l.unnamed === true ? { unnamed: true } : {}), ...(l.origin === true ? { origin: true } : {}), ...(l.hidden === true ? { hidden: true } : {}),
        campaign: String(l.campaign ?? ''), createdAt: String(l.createdAt ?? ''), playedAt: String(l.playedAt ?? ''),
    }));
    if (lines.length !== raw.lines.length || !lines.some(l => l.id === raw.current)) return undefined;
    const forks = raw.forks && typeof raw.forks === 'object' && !Array.isArray(raw.forks)
        ? Object.fromEntries(Object.entries(raw.forks).map(([k, v]) => [k, lineText(v, MAX_LINE_NAME)]).filter(([, v]) => v)) : undefined;
    return { version: 1, current: raw.current, lines, ...(forks ? { forks } : {}), ...(typeof raw.git === 'string' ? { git: raw.git } : {}) };
}
/** Undefined when nothing was ever recorded. A list that cannot be read is never replaced by a new one. */
export function loadIndex(ws: string): WorldLineIndex | undefined {
    const file = dir(ws, 'index.json');
    let seen = false;
    for (const f of [file, file + '.bak']) {
        let text: string;
        try { text = fs.readFileSync(f, 'utf8'); }
        catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue; throw new WorldLineError('unreadable', 'index'); }
        seen = true;
        try { const index = parseIndex(JSON.parse(text)); if (index) return index; } catch { /* Try the copy. */ }
    }
    if (seen) throw new WorldLineError('damaged', 'index');
    return undefined;
}
export function saveIndex(ws: string, index: WorldLineIndex): void {
    const file = dir(ws, 'index.json');
    try {
        // The copy must be a good one: never a damaged file over it.
        const old = fs.readFileSync(file, 'utf8');
        if (parseIndex(JSON.parse(old))) writeAtomic(file + '.bak', old);
    } catch { /* The first one, or it was damaged and the copy is being used. */ }
    writeAtomic(file, JSON.stringify(index, null, 2));
}

export function readTurn(ws: string, id: string): WorldTurn {
    if (!isWorldLineId(id)) throw new WorldLineError('damaged', 'turn name');
    let raw: any;
    try { raw = JSON.parse(fs.readFileSync(dir(ws, 'turns', id + '.json'), 'utf8')); }
    catch (e) { throw new WorldLineError((e as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'damaged', id); }
    const hashes = (v: unknown): boolean => Array.isArray(v) && v.every(h => typeof h === 'string' && HASH.test(h));
    const good = (f: any): boolean => typeof f === 'string' ? HASH.test(f)
        : Boolean(f) && HASH.test(f.whole) && (hashes(f.lines) || (hashes(f.blocks) && HASH.test(f.rest) && (f.key === '' || f.key === 'entries')));
    if (raw?.id !== id || !raw.files || typeof raw.files !== 'object' || !Object.entries(raw.files).every(([n, f]) => isStoryFile(n) && good(f)) || !('game_state.json' in raw.files)) {
        throw new WorldLineError('damaged', id);
    }
    return raw;
}
export function turnFiles(ws: string, turn: WorldTurn): StoryFiles {
    return new Map(Object.entries(turn.files).map(([name, file]) => [name, restore(ws, file)]));
}
/** One file of a turn, for the map and the comparison. */
export const turnReader = (ws: string, turn: WorldTurn): { get(name: string): Buffer | undefined; names: string[] } =>
    ({ get: name => name in turn.files ? restore(ws, turn.files[name]) : undefined, names: Object.keys(turn.files) });

function writeTurn(ws: string, files: StoryFiles, parent: string | undefined, mod: string | undefined): WorldTurn {
    const messages = messagesOf(files), reply = lastReply(messages), last = messages[messages.length - 1];
    const turn: WorldTurn = { id: newId('t'), ...(parent ? { parent } : {}), savedAt: new Date().toISOString(),
        ...(reply ? { entryId: reply.id, replyHash: replyHash(reply) } : {}), ...(last ? { last: last.id } : {}), ...(mod ? { mod } : {}),
        files: Object.fromEntries([...files].map(([name, data]) => [name, store(ws, name, data)])) };
    writeAtomic(dir(ws, 'turns', turn.id + '.json'), JSON.stringify(turn));
    return turn;
}

/** The player's first ordinary words after a reply. A whisper or a thought is no name for a story. */
export function firstWords(messages: readonly Message[], forkEntry: string | undefined): Message | undefined {
    const from = forkEntry === undefined ? 0 : messages.findIndex(e => e.id === forkEntry) + 1;
    if (forkEntry !== undefined && from === 0) return undefined;
    return messages.slice(from).find(e => e.role === 'user' && (e.utterance?.scope ?? 'public') === 'public' && nameFrom(e) !== '');
}
export const nameFrom = (e: Message): string => lineText(evidenceText(e as any).replace(/^\s*\d{1,2}[.)．、]\s*/, ''), AUTO_NAME);

const sameMessage = (a: Message, b: Message): boolean => a.id === b.id && a.content === b.content;

/** The line being played. Makes the first one, or another when a different adventure was begun in this folder. */
function currentLine(ws: string, index: WorldLineIndex | undefined, files: StoryFiles, campaign: string): { index: WorldLineIndex; line: WorldLine } {
    const begin = (lines: WorldLine[]): { index: WorldLineIndex; line: WorldLine } => {
        const now = new Date().toISOString(), line: WorldLine = { id: newId('w'), name: '', note: '', origin: true, campaign, createdAt: now, playedAt: now };
        return { index: { ...(index ?? {}), version: 1, current: line.id, lines: [...lines, line] }, line };
    };
    if (!index) return begin([]);
    const line = index.lines.find(l => l.id === index.current)!;
    if (line.campaign === campaign) return { index, line };
    // The mark of the campaign is not part of the save. A folder that was copied without it still tells the same story.
    let known: Message[] = [];
    try { if (line.tip) known = messagesOf(turnReader(ws, readTurn(ws, line.tip))); } catch { /* Then it cannot be told apart. */ }
    const now = messagesOf(files);
    if (known.length > 0 && now.length > 0 && !now.some(e => known.some(k => sameMessage(k, e)))) return begin(index.lines);
    const old = line.campaign;
    for (const l of index.lines) if (l.campaign === old) l.campaign = campaign;
    return { index, line };
}

export interface Recorded { index: WorldLineIndex; line: WorldLine; turn: WorldTurn; files: StoryFiles }
/** Keeps the story as it is now as the end of its line. Nothing new is written when nothing changed. */
export function recordNow(ws: string, campaign: string, options: { onlyNewReply?: boolean; verify?: boolean; mod?: string; claim?: () => boolean } = {}): Recorded | undefined {
    if (readPending(ws)) throw new WorldLineError('pending', 'a change of lines was not finished');
    const files = readStoryFiles(ws);
    if (!files.has('game_state.json')) return undefined;
    const messages = messagesOf(files), reply = lastReply(messages);
    if (options.onlyNewReply && !reply) return undefined;
    const { index, line } = currentLine(ws, loadIndex(ws), files, campaign);
    let tip: WorldTurn | undefined;
    try { if (line.tip) tip = readTurn(ws, line.tip); } catch { /* The damaged turn stays where it is; the story goes on from here. */ }
    if (options.onlyNewReply && tip && tip.entryId === reply!.id && tip.replyHash === replyHash(reply!)) return { index, line, turn: tip, files };
    // Another window plays this adventure and keeps it. What is seen here may be half of what it is writing.
    if (options.claim && !options.claim()) return undefined;

    let turn = tip && holds(tip, files) && tip.mod === options.mod ? tip : writeTurn(ws, files, line.tip, options.mod);
    if (options.verify) {
        // Read back what was written. Contents that turn out damaged are written anew, once.
        try { checkSame(turnFiles(ws, turn), files); }
        catch {
            for (const hash of Object.values(turn.files).flatMap(hashesIn)) { try { get(ws, hash); } catch { fs.rmSync(dir(ws, 'objects', hash + '.gz'), { force: true }); } }
            turn = writeTurn(ws, files, line.tip, options.mod);
            checkSame(turnFiles(ws, turn), files);
        }
    }
    line.tip = turn.id;
    if (line.unnamed) {
        const words = firstWords(messages, line.forkEntry);
        if (words) { line.name = nameFrom(words); delete line.unnamed; }
    }
    if (reply) line.playedAt = turn.savedAt;
    saveIndex(ws, index);
    return { index, line, turn, files };
}
const holds = (turn: WorldTurn, files: StoryFiles): boolean => Object.keys(turn.files).length === files.size
    && [...files].every(([name, data]) => name in turn.files && wholeOf(turn.files[name]) === hashOf(data));
function checkSame(a: StoryFiles, b: StoryFiles): void {
    if (a.size !== b.size || [...b].some(([n, d]) => !a.get(n)?.equals(d))) throw new WorldLineError('damaged', 'read back');
}

type Head = Pick<WorldTurn, 'parent' | 'last' | 'replyHash'>;
/** Turns never change, so their heads are read once. */
const heads = new Map<string, Head>();
function headOf(ws: string, id: string): Head | undefined {
    const key = ws + '\n' + id;
    if (!heads.has(key)) {
        try { const { parent, last, replyHash } = readTurn(ws, id); heads.set(key, { parent, last, replyHash }); } catch { return undefined; }
    }
    return heads.get(key);
}
/** The moment right after a reply, on the way that led to a turn. An edited reply is found by its ID alone. */
export function findTurn(ws: string, tip: string | undefined, reply: Message): string | undefined {
    const hash = replyHash(reply);
    let sameId: string | undefined;
    for (let id = tip, i = 0; id && i < MAX_TURNS; i += 1) {
        const turn = headOf(ws, id);
        if (!turn) break;
        if (turn.last === reply.id) {
            if (turn.replyHash === hash) return id;
            sameId ??= id;
        }
        id = turn.parent;
    }
    return reply.editedAt ? sameId : undefined;
}

export function addLine(index: WorldLineIndex, from: WorldLine | undefined, values: Partial<WorldLine> & { tip: string; campaign: string }): WorldLine {
    const now = new Date().toISOString();
    const line: WorldLine = { id: newId('w'), name: '', note: '', ...(from ? { parent: from.id } : {}), createdAt: now, playedAt: now, ...values };
    index.lines.push(line);
    return line;
}
/** Takes files from elsewhere, such as Git Timeline, as the end of a line. */
export const importTurn = (ws: string, files: StoryFiles, mod?: string): WorldTurn => writeTurn(ws, files, undefined, mod);

// ── Changing lines ──
export function readPending(ws: string): PendingSwitch | undefined {
    let text: string;
    try { text = fs.readFileSync(dir(ws, 'pending.json'), 'utf8'); }
    catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw new WorldLineError('unreadable', 'pending'); }
    try {
        const p = JSON.parse(text);
        if (isWorldLineId(p.from) && isWorldLineId(p.to) && isWorldLineId(p.line)) return { from: p.from, to: p.to, line: p.line, ...(isWorldLineId(p.drop) ? { drop: p.drop } : {}) };
    } catch { /* below */ }
    throw new WorldLineError('damaged', 'pending');
}

/** Puts the files of a turn in place. Only files that the turn being left holds are taken away. */
function putInPlace(ws: string, files: StoryFiles, leaving: readonly string[]): void {
    const linked = (name: string): boolean => name.split('/').some((_, i, all) => {
        try { return fs.lstatSync(path.join(ws, ...all.slice(0, i + 1))).isSymbolicLink(); } catch { return false; }
    });
    const names = [...new Set([...leaving, ...files.keys()])];
    if (names.some(n => !isStoryFile(n) || linked(n))) throw new WorldLineError('unreadable', 'a story file is a link');
    for (const name of names) if (!files.has(name)) fs.rmSync(path.join(ws, name), { force: true });
    // The save itself comes last.
    for (const name of [...files.keys()].sort((a, b) => Number(a === 'game_state.json') - Number(b === 'game_state.json'))) {
        const file = path.join(ws, name), data = files.get(name)!;
        let same = false;
        try { same = fs.readFileSync(file).equals(data); } catch { /* Not there yet. */ }
        if (!same) writeAtomic(file, data);
    }
}
function finish(ws: string, line: string, options: { drop?: string; ready?: () => void; toFill?: boolean } = {}): void {
    const index = loadIndex(ws);
    if (!index?.lines.some(l => l.id === line)) throw new WorldLineError('damaged', 'index');
    index.current = line;
    if (options.drop && options.drop !== line) index.lines = index.lines.filter(l => l.id !== options.drop);
    saveIndex(ws, index);
    options.ready?.();
    if (!options.toFill) fs.rmSync(dir(ws, 'pending.json'), { force: true });
}

/**
 * Leaves the turn just recorded for another. Both are read in full before the first file is touched. When a file cannot
 * be written, the old story is put back; when even that fails, pending.json stays and the change is finished at the next start.
 * ready() makes the new files fit for play; it belongs to the change, and when it fails so does the change.
 * toFill: the line was just begun and will be filled by other means. Until clearReturnPoint() being cut off leads back to
 * the turn that was left, and the line is dropped.
 */
export function changeTo(ws: string, leaving: WorldTurn, target: WorldTurn, line: string, ready?: () => void, toFill = false): void {
    const files = turnFiles(ws, target), back = turnFiles(ws, leaving), old = loadIndex(ws)?.current;
    const pending: PendingSwitch = toFill && old ? { from: leaving.id, to: leaving.id, line: old, drop: line } : { from: leaving.id, to: target.id, line };
    writeAtomic(dir(ws, 'pending.json'), JSON.stringify(pending));
    try {
        putInPlace(ws, files, Object.keys(leaving.files));
        finish(ws, line, { ready, toFill });
    } catch (error) {
        putInPlace(ws, back, Object.keys(target.files));
        if (old) finish(ws, old);
        throw error;
    }
}
/** Finishes a change that was cut off. True when there was one. Doing it twice gives the same result. */
export function finishPending(ws: string, ready?: () => void): boolean {
    const pending = readPending(ws);
    if (!pending) return false;
    const leaving = readTurn(ws, pending.from);
    let files: StoryFiles, line = pending.line, from = leaving;
    let target: WorldTurn | undefined;
    try { target = readTurn(ws, pending.to); files = turnFiles(ws, target); }
    catch (error) {
        // The target went bad meanwhile: the story that was being left is still whole.
        const back = loadIndex(ws)?.lines.find(l => l.id !== pending.line && l.tip === leaving.id);
        if (!back) throw error;
        files = turnFiles(ws, leaving); line = back.id;
        // What the target alone has may already be there.
        if (target) from = target;
    }
    // A story that was being filled may have got files that neither turn knows.
    putInPlace(ws, files, [...Object.keys(from.files), ...(pending.drop ? listStoryFiles(ws) : [])]);
    finish(ws, line, { ready, ...(line === pending.line ? { drop: pending.drop } : {}) });
    return true;
}
/** No reply may be let in while this is so. */
export function isBeingChanged(ws: string): boolean { return held.has(ws) || fs.existsSync(dir(ws, 'pending.json')); }
const held = new Set<string>();
export function repliesHeld(ws: string): boolean { return held.has(ws); }
export function holdReplies(ws: string, hold: boolean): void { if (hold) held.add(ws); else held.delete(ws); }
/** The line has been filled. */
export function clearReturnPoint(ws: string): void { fs.rmSync(dir(ws, 'pending.json'), { force: true }); }

// ── The story that is being left ──
// A reply that comes meanwhile was meant for it. Still there at the next start: nobody has looked for such a reply yet.
export interface Leaving { at: number; line?: string }
const leavingFile = (ws: string): string => dir(ws, 'leaving.json');
export function noteLeaving(ws: string): Leaving {
    const leaving = { at: Date.now(), line: currentLineId(ws) };
    try { writeAtomic(leavingFile(ws), JSON.stringify(leaving)); } catch (e) { console.warn('[LoreRelay] World lines:', e); }
    return leaving;
}
export function readLeaving(ws: string): Leaving | undefined {
    try {
        const { at, line } = JSON.parse(fs.readFileSync(leavingFile(ws), 'utf8'));
        return typeof at === 'number' ? { at, line: isWorldLineId(line) ? line : undefined } : undefined;
    } catch { return undefined; }
}
/** Without the note, from a version that did not write it: a little before the change itself began. */
export function changingSince(ws: string): number { try { return fs.statSync(dir(ws, 'pending.json')).mtimeMs - 10_000; } catch { return Date.now(); } }
export function forgetLeaving(ws: string): void { fs.rmSync(leavingFile(ws), { force: true }); }

// ── A prompt that was copied for a GM outside ──
// Nobody waits for its reply, and the reply does not say which story it is for. So the line it was copied in is remembered.
const promptFile = (ws: string): string => dir(ws, 'prompt.json');
/** True when the chat it goes to may still know a story that was left or taken back since. */
export function notePrompt(ws: string): boolean {
    try {
        writeAtomic(promptFile(ws), '{}');
        const behind = readBehind(ws);
        writeAtomic(chatFile(ws), '{}');
        return behind;
    } catch (e) { console.warn('[LoreRelay] World lines:', e); return false; }
}
const chatFile = (ws: string): string => dir(ws, 'chat.json');
function readBehind(ws: string): boolean { try { return JSON.parse(fs.readFileSync(chatFile(ws), 'utf8'))?.behind === true; } catch { return false; } }
/** The chat outside is not told. It still knows what was said there. */
export function storyLeft(ws: string): void {
    try { if (fs.existsSync(chatFile(ws))) writeAtomic(chatFile(ws), JSON.stringify({ behind: true })); } catch (e) { console.warn('[LoreRelay] World lines:', e); }
}
/** It was answered, or another request took its place. */
export function forgetPrompt(ws: string): void { try { fs.rmSync(promptFile(ws), { force: true }); } catch (e) { console.warn('[LoreRelay] World lines:', e); } }
const promptLine = (ws: string): unknown => { try { return JSON.parse(fs.readFileSync(promptFile(ws), 'utf8'))?.line ?? ''; } catch { return undefined; } };
/** Before a line is left. */
export function bindPrompt(ws: string, line: string): void { if (promptLine(ws) === '') writeAtomic(promptFile(ws), JSON.stringify({ line })); }
export function currentLineId(ws: string): string | undefined { try { return loadIndex(ws)?.current; } catch { return undefined; } }
/** The reply that is coming in now was asked for in another line. */
export function isStrayReply(ws: string): boolean {
    const line = promptLine(ws), now = currentLineId(ws);
    return isWorldLineId(line) && now !== undefined && now !== line;
}

/** Takes a hidden line away for good, with every turn and content that no other line needs. */
export function removeLine(ws: string, id: string): WorldLineIndex {
    const index = loadIndex(ws), line = index?.lines.find(l => l.id === id);
    if (!index || !line || index.current === id || !line.hidden || readPending(ws)) throw new WorldLineError('damaged', 'line');
    const turns = new Map<string, WorldTurn>(), broken = { value: false };
    const reach = (tip: string | undefined): void => {
        for (let t = tip; t && !turns.has(t);) {
            try { const turn = readTurn(ws, t); turns.set(t, turn); t = turn.parent; }
            // Without the way back nobody can say what is still needed. Then only the entry in the list goes.
            catch { broken.value = true; return; }
        }
    };
    index.lines = index.lines.filter(l => l.id !== id).map(l => l.parent === id ? { ...l, ...(line.parent ? { parent: line.parent } : { parent: undefined }) } : l);
    for (const l of index.lines) reach(l.tip);
    saveIndex(ws, index);
    if (broken.value) return index;
    const needed = new Set([...turns.values()].flatMap(t => Object.values(t.files).flatMap(hashesIn)));
    const sweep = (folder: string, pattern: RegExp, keep: (name: string) => boolean): void => {
        for (const f of fs.readdirSync(dir(ws, folder))) { const m = pattern.exec(f); if (m && !keep(m[1])) fs.rmSync(dir(ws, folder, f), { force: true }); }
    };
    try {
        sweep('turns', /^(t_[a-z0-9]+_[a-f0-9]{8})\.json$/, id => turns.has(id));
        sweep('objects', /^([a-f0-9]{32})\.gz$/, hash => needed.has(hash));
    } catch (e) { console.error('[LoreRelay] Contents of a removed world line are left over:', e); }
    return index;
}
