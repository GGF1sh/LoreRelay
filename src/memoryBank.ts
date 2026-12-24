/**
 * 軽量 Memory Bank（TF-IDF）— GM プロンプト用。
 * 日本語 RAG 強化: 文字種別トークナイザ（カタカナ語 / 漢字 n-gram / ひらがな）+ IDF 重み付け。
 */
import * as fs from 'fs';
import { correctedSourceIds } from './narrativeMemoryCore';
import * as path from 'path';

/** メモリチャンク1件（Saga / ロアブック / 動的プロフィール / 履歴など） */
export interface MemoryChunk {
    id: string;
    source: string;
    label: string;
    text: string;
    /** Live history pairing only; accepts old backend answer IDs without a second slot. */
    pairedReplyId?: string;
    /** Adjacent answered dialogue can correct this excerpt; not part of retrieval scoring. */
    followingExchange?: string;
    followingEntryId?: string;
    /** Latest visible edit in this live history pair; never sourced from an index. */
    editedAt?: string;
}

/** Upper bound on indexed chunks to keep TF-IDF scans bounded. */
export const MAX_MEMORY_BANK_CHUNKS = 2000;
/** Per-chunk char cap before indexing (prevents one giant saga from dominating RAM). */
export const MAX_MEMORY_CHUNK_CHARS = 12_000;

const MEMORY_SOURCE_PRIORITY: Record<string, number> = {
    saga: 3,
    lorebook: 3,
    dynamic_profile: 2,
    history: 1,
};

function trimMemoryChunks(chunks: MemoryChunk[]): MemoryChunk[] {
    const capped = chunks.map((ch) => ({
        ...ch,
        text: ch.text.length > MAX_MEMORY_CHUNK_CHARS
            ? ch.text.slice(0, MAX_MEMORY_CHUNK_CHARS)
            : ch.text,
        followingExchange: ch.followingExchange?.slice(0, MAX_MEMORY_CHUNK_CHARS),
    }));
    if (capped.length <= MAX_MEMORY_BANK_CHUNKS) {
        return capped;
    }
    return capped
        .sort((a, b) => (MEMORY_SOURCE_PRIORITY[b.source] ?? 0) - (MEMORY_SOURCE_PRIORITY[a.source] ?? 0))
        .slice(0, MAX_MEMORY_BANK_CHUNKS);
}

// ── ひらがなストップワード ──────────────────────────────────────
// 助詞・助動詞・接続詞など、意味を持たない単体・2文字ひらがなを除外
const HIRAGANA_STOPS = new Set([
    // 一字助詞
    'は', 'が', 'を', 'に', 'へ', 'で', 'も', 'と', 'の', 'や', 'か', 'な',
    'て', 'ば', 'し', 'ね', 'よ', 'わ', 'ぞ', 'ぜ', 'さ', 'た', 'だ',
    'い', 'う', 'え', 'お', 'あ', 'ら', 'り', 'れ', 'ろ', 'ん',
    // 2〜4字の助詞・助動詞・高頻度語
    'から', 'まで', 'より', 'など', 'けど', 'ので', 'のに', 'ても',
    'には', 'では', 'でも', 'とも', 'への', 'ます', 'です',
    'した', 'する', 'いる', 'ある', 'ない', 'いた', 'あった',
    'こと', 'もの', 'とき', 'ため', 'ところ',
    'この', 'その', 'あの', 'どの', 'これ', 'それ', 'あれ',
    'ここ', 'そこ', 'あそこ',
]);

/**
 * 日本語 RAG 強化トークナイザ（外部依存なし）。
 *
 * 戦略:
 *  - 英数字: 単語そのまま（小文字化）
 *  - カタカナ連続: 全体を1トークン（固有名詞・外来語） + バイグラム（部分一致用）
 *  - 漢字連続: バイグラム + トライグラム（複合語対応）
 *  - ひらがな連続: ストップワード除外後、2〜4文字は全体トークン + バイグラム
 */
function tokenize(text: string): string[] {
    const lower = (text || '').toLowerCase();
    const tokens: string[] = [];

    // 1. ASCII / 半角英数
    const latin = lower.match(/[a-z0-9]+/g);
    if (latin) { tokens.push(...latin); }

    // 2. カタカナ（ー含む）— 外来語・固有名詞
    //    「アリス」→ token["アリス", "アリ", "リス"]
    const kataSeqs = lower.match(/[゠-ヿ]+/g);
    if (kataSeqs) {
        for (const seq of kataSeqs) {
            tokens.push(seq); // 全体（アリス, ドラゴン等）
            for (let i = 0; i < seq.length - 1; i++) {
                tokens.push(seq.slice(i, i + 2));
            }
        }
    }

    // 3. 漢字（CJK統合漢字 + 拡張A）— バイグラム + トライグラム
    //    「竜の洞窟」→ 漢字ブロック「竜」「洞窟」を個別処理
    const kanjiSeqs = lower.match(/[一-鿿㐀-䶿]+/g);
    if (kanjiSeqs) {
        for (const seq of kanjiSeqs) {
            if (seq.length === 1) {
                tokens.push(seq);
            } else {
                // バイグラム
                for (let i = 0; i < seq.length - 1; i++) {
                    tokens.push(seq.slice(i, i + 2));
                }
                // トライグラム（3文字以上の複合語カバー）
                for (let i = 0; i < seq.length - 2; i++) {
                    tokens.push(seq.slice(i, i + 3));
                }
            }
        }
    }

    // 4. ひらがな — ストップワード除外、内容語のみ
    //    「かがやく」→ ["かがやく", "かが", "がや", "やく"]
    const hiraSeqs = lower.match(/[ぁ-ゖ゛-ゞ]+/g);
    if (hiraSeqs) {
        for (const seq of hiraSeqs) {
            if (HIRAGANA_STOPS.has(seq)) { continue; }
            if (seq.length < 2) { continue; }
            // 短い内容語（2〜4文字）は全体もトークン化
            if (seq.length <= 4) { tokens.push(seq); }
            // バイグラム
            for (let i = 0; i < seq.length - 1; i++) {
                const bi = seq.slice(i, i + 2);
                if (!HIRAGANA_STOPS.has(bi)) { tokens.push(bi); }
            }
        }
    }

    return tokens;
}

// ── TF / TF-IDF ───────────────────────────────────────────────

function tf(tokens: string[]): Map<string, number> {
    const out = new Map<string, number>();
    if (tokens.length === 0) { return out; }
    for (const t of tokens) { out.set(t, (out.get(t) || 0) + 1); }
    for (const [k, v] of out) { out.set(k, v / tokens.length); }
    return out;
}

/**
 * コーパス全体から IDF を計算する。
 * 平滑化: log((N + 1) / (df + 1)) + 1  ← sklearn デフォルトと同等
 */
function buildIdf(chunks: MemoryChunk[]): Map<string, number> {
    const N = chunks.length;
    if (N === 0) { return new Map(); }
    const df = new Map<string, number>();
    for (const chunk of chunks) {
        for (const term of new Set(tokenize(chunk.text))) {
            df.set(term, (df.get(term) || 0) + 1);
        }
    }
    const idf = new Map<string, number>();
    for (const [term, docFreq] of df) {
        idf.set(term, Math.log((N + 1) / (docFreq + 1)) + 1);
    }
    return idf;
}

function tfidfVec(tokens: string[], idf: Map<string, number>): Map<string, number> {
    const tfMap = tf(tokens);
    const result = new Map<string, number>();
    for (const [term, tfVal] of tfMap) {
        // コーパスに出現しなかった語（クエリ固有）は小さめの IDF を与える
        const idfVal = idf.get(term) ?? Math.log(2) + 1;
        result.set(term, tfVal * idfVal);
    }
    return result;
}

function cosine(a: Map<string, number>, b: Map<string, number>): number {
    if (a.size === 0 || b.size === 0) { return 0; }
    let dot = 0;
    for (const [k, av] of a) {
        const bv = b.get(k);
        if (bv) { dot += av * bv; }
    }
    let na = 0; for (const v of a.values()) { na += v * v; }
    let nb = 0; for (const v of b.values()) { nb += v * v; }
    if (na === 0 || nb === 0) { return 0; }
    return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

// ── ファイル読み込みユーティリティ ────────────────────────────

function readJsonFile<T>(filePath: string): T | undefined {
    if (!fs.existsSync(filePath)) { return undefined; }
    try {
        return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
    } catch {
        return undefined;
    }
}

interface SagaChapter { id?: string; title?: string; content?: string; sourceTurnIds?: string[]; openOnly?: boolean }

type LogEntry = Record<string, unknown> & { utterance?: { scope?: string } };
interface LiveChapter { chapter: SagaChapter; ids: Set<string>; log?: LogEntry[] }

/**
 * Chapters of the present adventure with their source logs, oldest first. When a new adventure starts in the same
 * folder, or an earlier point is restored, message IDs come up again: what was made into chapters from there on is no
 * longer part of it. An opening ("scenario-opening", "quickstart-opening") always begins an adventure. Only reads, and only from the chapters' own folder. Same rule as live_chapters in memory_common.py.
 */
function liveChapters(ws: string): LiveChapter[] {
    const index = readJsonFile<{ chapters?: string[] }>(path.join(ws, 'sagas', 'index.json'));
    let live: LiveChapter[] = [];
    const forgetFrom = (ids: ReadonlySet<string>): void => {
        const begins = [...ids].some((id) => id.endsWith('-opening'));
        const at = live.findIndex((c) => begins || [...c.ids].some((id) => ids.has(id)));
        if (at >= 0) { live = live.slice(0, at); }
    };
    for (const raw of Array.isArray(index?.chapters) ? index.chapters : []) {
        const name = `${path.basename(String(raw))}.json`;
        const chapter = readJsonFile<SagaChapter>(path.join(ws, 'sagas', name));
        if (!chapter || typeof chapter !== 'object') { continue; }
        const ids = new Set((Array.isArray(chapter.sourceTurnIds) ? chapter.sourceTurnIds : []).map(String));
        const log = readJsonFile<LogEntry[]>(path.join(ws, 'sagas', 'verbatim', name));
        forgetFrom(ids);
        live.push({ chapter, ids, ...(Array.isArray(log) ? { log: log.filter((e) => e && typeof e === 'object') } : {}) });
    }
    const history = readJsonFile<LogEntry[]>(path.join(ws, 'game_history.json'));
    forgetFrom(new Set((Array.isArray(history) ? history : []).map((e) => String(e?.id ?? '')).filter(Boolean)));
    return live;
}

const isPrivateLine = (entry: LogEntry): boolean => ['whisper', 'thought', 'covert'].includes(entry.utterance?.scope ?? '');

/**
 * GMに送ってよい章の一覧。Chapters written before 1.95 may retell a whisper or the reply to one, and a chapter is sent
 * no matter who is at the scene. Their source log tells; without it nobody can know.
 */
function listSagaChapters(ws: string): SagaChapter[] {
    // A private line was said, and it has been answered. More than one line can wait for the same reply.
    let asked = false, answered = false;
    return liveChapters(ws).filter(({ chapter, ids, log }) => {
        let secret = !log && ids.size > 0;
        if (!log) { asked = false; }
        for (const entry of log ?? []) {
            if (entry.role !== 'user' && entry.role !== 'gm') { continue; }
            if (entry.role === 'user') { asked = isPrivateLine(entry) || (asked && !answered); }
            answered = entry.role === 'gm';
            secret ||= asked;
        }
        return Boolean(chapter.content) && (chapter.openOnly === true || !secret);
    }).map((c) => c.chapter);
}

/** What was really said before it became chapters, oldest first. */
export function archivedMessages(ws: string): Record<string, unknown>[] {
    return liveChapters(ws).flatMap((c) => c.log ?? []);
}

/** Tells the messages that were moved from the log into a chapter from new ones that only took up an old ID. */
export function archivedEntryTest(ws: string): (entry: { id?: unknown; content?: unknown; editedAt?: unknown }) => boolean {
    const live = liveChapters(ws);
    const said = new Map(live.flatMap((c) => c.log ?? []).map((e) => [String(e.id), e]));
    return ({ id, content, editedAt }) => {
        const was = said.get(String(id));
        // The player can edit a message on the screen after it became part of a chapter. The source log keeps the old words.
        return was ? was.content === content || (editedAt !== undefined && editedAt !== was.editedAt) : live.some((c) => c.ids.has(String(id)));
    };
}

// ── 公開 API ──────────────────────────────────────────────────

/** Read mutable sources afresh; an index is a retrieval cache, never a history authority. */
export function loadMemoryChunks(ws: string): MemoryChunk[] {
    const indexPath = path.join(ws, 'memories', 'index.json');
    const indexed = readJsonFile<{ chunks?: MemoryChunk[] }>(indexPath);
    // Preserve custom/imported sources, but never resurrect edited, disabled or
    // undone records from a cached copy of a source owned by this workspace.
    const chunks: MemoryChunk[] = (Array.isArray(indexed?.chunks) ? indexed.chunks : []).filter(c =>
        c?.text && !['saga', 'lorebook', 'dynamic_profile', 'history'].includes(c.source));

    for (const ch of listSagaChapters(ws)) {
        chunks.push({
            id: `saga:${ch.id || 'unknown'}`,
            source: 'saga',
            label: String(ch.title || ch.id || 'saga'),
            text: String(ch.content)
        });
    }

    for (const name of ['lorebook.json', 'world_info.json']) {
        if (!fs.existsSync(path.join(ws, name))) { continue; }
        const raw = readJsonFile<{ entries?: Array<Record<string, unknown>> }>(path.join(ws, name));
        if (!Array.isArray(raw?.entries)) { break; }
        for (const e of raw.entries) {
            if (e.enabled === false) { continue; }
            const content = String(e.content || '').trim();
            if (!content) { continue; }
            chunks.push({
                id: `lore:${e.id || e.comment || 'entry'}`,
                source: 'lorebook',
                label: String(e.comment || e.id || 'lore'),
                text: content
            });
        }
        // Same primary/fallback contract as the Lorebook editor and prompt loader.
        break;
    }

    const dyn = readJsonFile<Record<string, string>>(path.join(ws, 'characters', 'dynamic_profiles.json'));
    if (dyn) {
        for (const [cid, prof] of Object.entries(dyn)) {
            const text = String(prof || '').trim();
            if (text) {
                chunks.push({
                    id: `dynamic:${cid}`,
                    source: 'dynamic_profile',
                    label: `Character ${cid}`,
                    text
                });
            }
        }
    }

    const state = readJsonFile<Record<string, unknown>>(path.join(ws, 'game_state.json')) ?? {};
    const corrected = correctedSourceIds(state);
    const hist = readJsonFile<Array<Record<string, unknown>>>(path.join(ws, 'game_history.json'))?.map(e => corrected.has(String(e.id)) ? { ...e, excludedFromPrompt: true } : e);
    if (Array.isArray(hist)) {
        // The former 30-entry window forgot a meeting after about 15 exchanges.
        // Search retained dialogue within the existing corpus bound, without
        // sending the whole history or creating NPC records from narration.
        const recent = hist.slice(-MAX_MEMORY_BANK_CHUNKS);
        for (const [index, entry] of recent.entries()) {
            if (entry.excludedFromPrompt === true) { continue; }
            const content = String(entry.content || '').trim();
            // A retrieved question without its answer loses names and promises.
            // Keep only the immediately adjacent visible GM reply in this chunk;
            // never cross another user entry, an excluded reply, or this window.
            const next = recent[index + 1];
            const reply = entry.role === 'user' && next?.role === 'gm' && next.excludedFromPrompt !== true
                ? String(next.content || '').trim()
                : '';
            if (!content || Math.max(content.length, reply.length) < 40) { continue; }
            const previous = recent[index - 1];
            // One exchange occupies one retrieval slot, not two near-duplicates.
            if (entry.role === 'gm' && previous?.role === 'user'
                && previous.excludedFromPrompt !== true && String(previous.content || '').trim()) { continue; }
            const followUser = recent[index + 2];
            const followGm = recent[index + 3];
            const followingExchange = reply && followUser?.role === 'user' && followGm?.role === 'gm'
                && followUser.excludedFromPrompt !== true && followGm.excludedFromPrompt !== true
                && String(followUser.content || '').trim() && String(followGm.content || '').trim()
                ? `[Following exchange — ${followUser.id || '?'}, ${followGm.id || '?'}; may concern another person]\n[Player statement/question]\n${followUser.content}\n[GM reply]\n${followGm.content}`
                : undefined;
            const editedAt = [entry.editedAt, ...(reply ? [next.editedAt] : [])]
                .filter((value): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value)))
                .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
            chunks.push({
                id: `history:${entry.id || 'turn'}`,
                source: 'history',
                pairedReplyId: reply && next.id ? 'history:' + next.id : undefined,
                followingExchange,
                followingEntryId: followingExchange && followUser.id ? String(followUser.id) : undefined,
                editedAt,
                label: `${entry.sender || entry.role || 'GM'} (${entry.id || '?'}, history entry ${hist.length - recent.length + index + 1}${editedAt ? `, user-edited ${editedAt}` : ''})`,
                text: reply ? `[Player statement/question]\n${content}\n[GM reply — ${next.id || '?'}]\n${reply}` : content
            });
        }
    }

    // Keep recent dialogue if the combined source budget is full. The numeric
    // history-entry label preserves chronology independently of relevance order.
    const history = chunks.filter(c => c.source === 'history');
    return trimMemoryChunks([...chunks.filter(c => c.source !== 'history'), ...history.reverse()]);
}

/** Reserve at most one slot for a relevant edit, using only current visible history. */
function selectLatestEditedHistory(chunks: MemoryChunk[]): MemoryChunk | undefined {
    let latest: MemoryChunk | undefined;
    let latestTime = -Infinity;
    for (const chunk of chunks) {
        const editedTime = chunk.source === 'history' && chunk.editedAt ? Date.parse(chunk.editedAt) : NaN;
        if (Number.isFinite(editedTime) && editedTime > latestTime) {
            latest = chunk;
            latestTime = editedTime;
        }
    }
    return latest;
}

/** Fuse live lexical retrieval with backend ranking, hydrating only current records. */
export function mergeMemoryMatches(
    current: MemoryChunk[], local: MemoryChunk[], backend: MemoryChunk[], maxResults: number
): MemoryChunk[] {
    const byId = new Map(current.map(chunk => [chunk.id, chunk]));
    for (const chunk of current) {
        if (chunk.source === 'history' && chunk.pairedReplyId) {
            byId.set(chunk.pairedReplyId, chunk);
        }
    }
    const scored = new Map<string, number>();
    // Local retrieval sees new corrections and old retained dialogue even when
    // an optional vector/Python index is stale or uses a shorter history window.
    for (const [list, weight] of [[local, 2], [backend, 1]] as const) {
        const seen = new Set<string>();
        list.forEach((chunk, rank) => {
            const live = byId.get(chunk.id);
            if (!live || seen.has(live.id)) { return; }
            seen.add(live.id);
            scored.set(live.id, (scored.get(live.id) || 0) + weight / (rank + 1));
        });
    }
    const ranked = [...scored].sort((a, b) => b[1] - a[1]).map(([id]) => byId.get(id)!);
    // Local matches establish relevance to this request. A stale backend cannot
    // nominate a removed/hidden edit or spend another slot on its old answer ID.
    const edited = selectLatestEditedHistory(local.map(chunk => byId.get(chunk.id)).filter((chunk): chunk is MemoryChunk => Boolean(chunk)));
    return (edited ? [edited, ...ranked.filter(chunk => chunk.id !== edited.id)] : ranked).slice(0, maxResults);
}

/**
 * ヒント文に関連するメモリをスコア順で返す。
 * TF-IDF コサイン類似度（IDF はコーパス全体から算出）。
 */
export function matchMemories(ws: string, hintText: string, maxResults = 3): MemoryChunk[] {
    const chunks = loadMemoryChunks(ws);
    if (chunks.length === 0) { return []; }

    const idf = buildIdf(chunks);
    const qTokens = tokenize(hintText);
    const qVec = tfidfVec(qTokens, idf);
    if (qVec.size === 0) { return []; }

    const scored = chunks
        .map((ch) => ({ ch, score: cosine(qVec, tfidfVec(tokenize(ch.text), idf)) }))
        .filter((x) => x.score > 0.005)
        .sort((a, b) => b.score - a.score);

    const ranked = scored.map(x => x.ch);
    const edited = selectLatestEditedHistory(ranked);
    return (edited ? [edited, ...ranked.filter(chunk => chunk.id !== edited.id)] : ranked).slice(0, maxResults);
}

/** GM プロンプト用 — 直近 N 章の Saga テキスト */
export function buildSagaPromptContext(ws: string, maxChapters = 2): string {
    const chapters = listSagaChapters(ws);
    if (chapters.length === 0) { return ''; }
    const recent = chapters.slice(-maxChapters);
    const parts = ['[Saga Archive — recent chapters]'];
    for (const ch of recent) {
        parts.push(`--- ${ch.title || ch.id || 'chapter'} ---`);
        parts.push(String(ch.content || '').trim());
    }
    return parts.join('\n');
}

/** A character note may hold a whispered secret. It is sent in scenes with other people too. */
export const CHARACTER_NOTE_PRIVACY = 'this character\'s own knowledge; others present do not know it unless they were told or saw it';

/** GM プロンプト用 — Memory Bank マッチ結果を整形 */
export function buildMemoryPromptContext(ws: string, hintText: string, maxResults = 3): string {
    const matches = matchMemories(ws, hintText, maxResults);
    if (matches.length === 0) { return ''; }
    const parts = ['[Memory Bank — relevant memories]'];
    for (const m of matches) {
        parts.push(`--- ${m.label} (${m.source}) ---`);
        if (m.source === 'dynamic_profile') { parts.push(`(${CHARACTER_NOTE_PRIVACY})`); }
        parts.push(m.text.trim());
    }
    return parts.join('\n');
}

/** テスト・デバッグ用: トークン列を直接返す（本番コードでは使用しない） */
export function tokenizeForDebug(text: string): string[] {
    return tokenize(text);
}
