// Pure tavern card parsing utilities — no vscode or fs imports; Node-testable.

import { inflateSync } from 'zlib';

export type { CharacterBookEntry } from './types/Character';
import type { CharacterBook, CharacterBookEntry } from './types/Character';

// ---------------------------------------------------------------------------
// PNG text chunks
// ---------------------------------------------------------------------------

const PNG_SIGNATURE_HEX = '89504e470d0a1a0a';
/** The V3 card is the complete one when a file has both. */
const CHARA_KEYWORDS = ['ccv3', 'chara'];
const MAX_CARD_TEXT_BYTES = 32 * 1024 * 1024;

/** The keyword and text of a tEXt, zTXt or iTXt chunk. */
function readTextChunk(type: string, data: Buffer): { keyword: string; text: string } | undefined {
    const end = data.indexOf(0);
    if (end === -1) { return undefined; }
    const keyword = data.toString('latin1', 0, end);
    const inflate = (from: number): Buffer => inflateSync(data.subarray(from), { maxOutputLength: MAX_CARD_TEXT_BYTES });
    if (type === 'tEXt') { return { keyword, text: data.toString('latin1', end + 1) }; }
    if (type === 'zTXt') { return { keyword, text: inflate(end + 2).toString('latin1') }; }
    // iTXt: compression flag, compression method, language \0, translated keyword \0, text
    const language = data.indexOf(0, end + 3);
    const translated = language === -1 ? -1 : data.indexOf(0, language + 1);
    if (translated === -1) { return undefined; }
    const text = data[end + 1] === 1 ? inflate(translated + 1) : data.subarray(translated + 1);
    return { keyword, text: text.toString('utf8') };
}

/** Card JSON as text. Most tools write it in Base64, a few write it plainly. */
function decodeCardText(text: string): string | undefined {
    const json = text.trimStart().startsWith('{') ? text : Buffer.from(text, 'base64').toString('utf8');
    try {
        JSON.parse(json);
        return json;
    } catch {
        return undefined;
    }
}

/** The character JSON inside a PNG card ('ccv3' for V3, 'chara' for V1/V2), or null. */
export function extractJsonFromPng(buffer: Buffer): string | null {
    if (buffer.length < 8 || buffer.subarray(0, 8).toString('hex') !== PNG_SIGNATURE_HEX) {
        return null;
    }
    const found = new Map<string, string>();
    for (let offset = 8; offset + 12 <= buffer.length;) {
        const end = offset + 8 + buffer.readUInt32BE(offset);
        const type = buffer.toString('latin1', offset + 4, offset + 8);
        if (end + 4 > buffer.length) { break; }
        if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
            try {
                const chunk = readTextChunk(type, buffer.subarray(offset + 8, end));
                if (chunk && CHARA_KEYWORDS.includes(chunk.keyword) && !found.has(chunk.keyword)) {
                    const json = decodeCardText(chunk.text);
                    if (json) { found.set(chunk.keyword, json); }
                }
            } catch {
                // A damaged chunk: another one may still hold the card.
            }
        }
        offset = end + 4;
    }
    return found.get('ccv3') ?? found.get('chara') ?? null;
}

// ---------------------------------------------------------------------------
// Character book normalization
// ---------------------------------------------------------------------------

export const MAX_LOREBOOK_ENTRIES = 200;
export const MAX_LOREBOOK_CONTENT_LEN = 4000;
export const MAX_LOREBOOK_KEY_LEN = 200;
export const MAX_KEYS_PER_ENTRY = 20;

/** SillyTavern writes regular expressions as `/pattern/flags` among ordinary keys. */
export function isRegexKey(key: string): boolean {
    return /^\/.+\/[gimsuy]*$/s.test(key);
}

/**
 * Normalize character_book entries from ST V2 format to a flat LorebookEntry array.
 * ST stores entries as either an array or an object keyed by numeric string.
 * Caps at MAX_LOREBOOK_ENTRIES; truncates oversized content/keys.
 */
export function normalizeCharacterBook(book: CharacterBook): CharacterBookEntry[] {
    const raw = Array.isArray(book.entries)
        ? book.entries
        : Object.values(book.entries ?? {});

    return (raw as unknown[])
        .slice(0, MAX_LOREBOOK_ENTRIES)
        .filter((e): e is Record<string, unknown> => typeof e === 'object' && e !== null)
        .map((e, idx): CharacterBookEntry => ({
            id: typeof e.id === 'number' || typeof e.id === 'string' ? e.id : idx,
            keys: Array.isArray(e.keys)
                ? (e.keys as unknown[])
                    .filter((k): k is string => typeof k === 'string')
                    .slice(0, MAX_KEYS_PER_ENTRY)
                    .map((k) => k.slice(0, MAX_LOREBOOK_KEY_LEN))
                : [],
            secondary_keys: Array.isArray(e.secondary_keys) && e.selective !== false
                ? (e.secondary_keys as unknown[])
                    .filter((k): k is string => typeof k === 'string')
                    .slice(0, MAX_KEYS_PER_ENTRY)
                    .map((k) => k.slice(0, MAX_LOREBOOK_KEY_LEN))
                : [],
            content: typeof e.content === 'string' ? e.content.slice(0, MAX_LOREBOOK_CONTENT_LEN) : '',
            enabled: e.enabled !== false,
            insertion_order: typeof e.insertion_order === 'number' ? e.insertion_order : 100,
            ...(typeof e.priority === 'number' ? { priority: e.priority } : {}),
            ...(typeof e.comment === 'string' && e.comment ? { comment: e.comment.slice(0, 200) } : {}),
            ...(e.use_regex === true || (Array.isArray(e.keys) && e.keys.some((k) => isRegexKey(String(k))))
                ? { use_regex: true } : {}),
            ...(e.constant === true ? { constant: true } : {}),
            ...(e.extensions && typeof e.extensions === 'object'
                ? { extensions: e.extensions as Record<string, unknown> }
                : {}),
        }));
}
