/** SillyTavern cards and World Info in the terms of this game. Pure: no vscode, fs, time or randomness. */

import type { LorebookEntry } from './lorebookMatcher';
import type { CharacterBook, CharacterProfile } from './types/Character';
import { isRegexKey, normalizeCharacterBook } from './tavernCardImporterCore';

/** Who `{{char}}` and `{{user}}` stand for. */
export interface CardNames {
    char: string;
    user: string;
}

type CardOwner = Pick<CharacterProfile, 'id' | 'name' | 'stSource'>;

/** V3 cards may name the character differently inside the texts. */
export function cardCharName(character: Pick<CharacterProfile, 'name' | 'stSource'>): string {
    const nickname = character.stSource?.nickname;
    return typeof nickname === 'string' && nickname.trim() ? nickname.trim() : character.name;
}

/** Put the names in place of the macros card authors use. Macros this game cannot answer stay as written. */
export function expandCardText(text: unknown, names: CardNames): string {
    if (typeof text !== 'string') { return ''; }
    return text
        .replace(/\{\{\s*\/\/[^{}]*\}\}/g, '')
        .replace(/\n*\{\{\s*trim\s*\}\}\n*/gi, '')
        .replace(/\{\{\s*(?:original|noop)\s*\}\}/gi, '')
        .replace(/\{\{\s*newline\s*\}\}/gi, '\n')
        // One fixed choice, so that the same card always reads the same.
        .replace(/\{\{\s*(?:random|pick)\s*::?([^{}]*)\}\}/gi, (_all, list: string) =>
            (list.includes('::') ? list.split('::') : list.split(','))[0].trim())
        .replace(/\{\{\s*char\s*\}\}|<(?:bot|char)>/gi, () => names.char)
        .replace(/\{\{\s*user\s*\}\}|<user>/gi, () => names.user);
}

/** Words for `{{user}}` in a prompt when no name is known. "You" would mean the AI that reads it. */
export function playerWord(locale: string): string {
    return locale === 'ja' ? 'プレイヤー' : locale.startsWith('zh') ? '玩家' : 'the player';
}

/** On the hero's own card `{{user}}` is whoever the hero talks with. */
export function otherPersonWord(locale: string): string {
    return locale === 'ja' ? '相手' : locale.startsWith('zh') ? '对方' : 'the other person';
}

export function cardMentionsUser(text: unknown): boolean {
    return typeof text === 'string' && /\{\{\s*user\s*\}\}|<user>/i.test(text);
}

/** The World Info inside a card. It belongs to that character and is read from the profile itself. */
export function cardBookEntries(character: CardOwner, names: CardNames): LorebookEntry[] {
    const book = character.stSource?.character_book;
    if (!book || typeof book !== 'object' || Array.isArray(book)) { return []; }
    return normalizeCharacterBook(book as CharacterBook).map((entry, index) => {
        const keys = (entry.keys ?? []).map((key) => expandCardText(key, names));
        return {
            id: `card:${character.id}:${index}`,
            comment: entry.comment || keys[0] || character.name,
            keys,
            secondary_keys: (entry.secondary_keys ?? []).map((key) => expandCardText(key, names)),
            content: expandCardText(entry.content, names),
            enabled: entry.enabled,
            insertion_order: entry.insertion_order,
            ...(entry.use_regex ? { use_regex: true } : {}),
            ...(entry.constant ? { pinned: true } : {}),
        };
    }).filter((entry) => entry.enabled !== false && Boolean(entry.content?.trim()));
}

const CARD_TEXTS = ['description', 'personality', 'scenario', 'first_mes', 'mes_example', 'system_prompt'] as const;
/** Names used by older tools (Pygmalion, TavernAI) for the same things. */
const OLD_NAMES: Record<string, string> = {
    char_name: 'name',
    char_persona: 'description',
    world_scenario: 'scenario',
    char_greeting: 'first_mes',
    example_dialogue: 'mes_example',
};

/** The fields of a card of any version, or nothing when the file is not a character card. */
export function readCardData(raw: unknown): { data: Record<string, unknown>; version: 'v1' | 'v2' | 'v3' } | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return undefined; }
    const card = raw as Record<string, unknown>;
    const nested = card.data && typeof card.data === 'object' && !Array.isArray(card.data)
        ? card.data as Record<string, unknown>
        : undefined;
    const data: Record<string, unknown> = { ...(nested ?? card) };
    for (const [from, to] of Object.entries(OLD_NAMES)) {
        if (typeof data[to] !== 'string' && typeof data[from] === 'string') { data[to] = data[from]; }
    }
    if (typeof data.name !== 'string' || !data.name.trim()) { return undefined; }
    if (!CARD_TEXTS.some((key) => typeof data[key] === 'string')) { return undefined; }
    return { data, version: card.spec === 'chara_card_v3' ? 'v3' : nested || card.spec === 'chara_card_v2' ? 'v2' : 'v1' };
}

const MAX_WORLD_ENTRIES = 2000;

function words(raw: unknown): string[] {
    const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
    return list.map((item) => String(item).trim().slice(0, 200)).filter(Boolean).slice(0, 50);
}

/** World Info as SillyTavern exports it, a book taken from a card, or a whole card with a book in it. */
export function convertWorldInfo(raw: unknown): LorebookEntry[] {
    if (!raw || typeof raw !== 'object') { return []; }
    const file = raw as Record<string, unknown>;
    const source = file.entries ? file : readCardData(raw)?.data.character_book as Record<string, unknown> | undefined;
    const list = source?.entries && typeof source.entries === 'object' ? Object.values(source.entries) : [];
    return list.slice(0, MAX_WORLD_ENTRIES).flatMap((item): LorebookEntry[] => {
        if (!item || typeof item !== 'object') { return []; }
        const entry = item as Record<string, unknown>;
        const content = typeof entry.content === 'string' ? entry.content.trim() : '';
        if (!content) { return []; }
        const keys = words(entry.keys ?? entry.key);
        const secondary = entry.selective === false ? [] : words(entry.secondary_keys ?? entry.keysecondary);
        const pinned = entry.constant === true || entry.pinned === true;
        const order = [entry.insertion_order, entry.order, entry.priority].find((n) => typeof n === 'number') as number | undefined;
        const label = [entry.comment, entry.name].find((text) => typeof text === 'string' && text.trim()) as string | undefined;
        return [{
            comment: (label?.trim() || keys[0] || content).slice(0, 80),
            keys,
            ...(secondary.length ? { secondary_keys: secondary } : {}),
            content,
            // Without a word to wait for, an entry could never be used and would block saving the list.
            enabled: entry.disable !== true && entry.enabled !== false && (pinned || keys.length > 0),
            insertion_order: order ?? 100,
            priority: order ?? 100,
            ...(entry.use_regex === true || keys.some(isRegexKey) ? { use_regex: true } : {}),
            ...(pinned ? { pinned: true } : {}),
        }];
    });
}

/** Add entries to a lorebook. What is there stays as it is, and the same entry is not added twice. */
export function addWorldInfo(existing: readonly LorebookEntry[], incoming: readonly LorebookEntry[]): { entries: LorebookEntry[]; added: number } {
    const ids = new Set(existing.map((entry) => String(entry?.id ?? '')));
    const same = (entry: LorebookEntry): string => JSON.stringify([String(entry?.content ?? '').trim(), entry?.keys ?? []]);
    const known = new Set(existing.map(same));
    const entries = [...existing];
    let number = 0;
    for (const entry of incoming) {
        if (known.has(same(entry))) { continue; }
        known.add(same(entry));
        do { number++; } while (ids.has(`st-${number}`));
        entries.push({ ...entry, id: `st-${number}` });
    }
    return { entries, added: entries.length - existing.length };
}

/** A card other programs can read. What the editor does not show (book, greetings) comes from the saved profile. */
export function buildCard(edited: Record<string, unknown>, saved?: Record<string, unknown>): Record<string, unknown> {
    const v3 = edited.exportFormat === 'st-v3';
    const text = (key: string, from = key): string => typeof edited[from] === 'string' ? edited[from] as string : '';
    const book = saved?.character_book;
    return {
        spec: v3 ? 'chara_card_v3' : 'chara_card_v2',
        spec_version: v3 ? '3.0' : '2.0',
        data: {
            name: text('name'),
            description: text('description'),
            personality: text('personality'),
            scenario: text('scenario'),
            first_mes: text('first_mes'),
            mes_example: text('mes_example'),
            creator_notes: text('creator_notes'),
            system_prompt: text('system_prompt'),
            post_history_instructions: text('post_history_instructions'),
            alternate_greetings: Array.isArray(saved?.alternate_greetings) ? saved?.alternate_greetings : [],
            tags: Array.isArray(edited.tags) ? edited.tags : [],
            creator: text('creator'),
            character_version: text('character_version', 'char_version'),
            extensions: saved?.extensions && typeof saved.extensions === 'object' ? saved.extensions : {},
            ...(book && typeof book === 'object' ? { character_book: book } : {}),
            ...(v3 ? { group_only_greetings: Array.isArray(saved?.group_only_greetings) ? saved?.group_only_greetings : [] } : {}),
        },
    };
}
