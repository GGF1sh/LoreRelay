// The last few exchanges for the GM prompt, oldest first. Pure: no I/O, no vscode.

import { evidenceText, exchangeUtterance, type KnowledgeUtterance } from './narrativeKnowledgeCore';
import { isFightScene, privacyNote } from './narrativeMemoryCore';

type TalkEntry = Parameters<typeof evidenceText>[0] & { editedAt?: string };

export interface RecentTalkOptions {
    utterances: readonly KnowledgeUtterance[];
    /** Whispers nobody at the scene took part in, with their replies (absentWhisperEntryIds). */
    withheldIds: ReadonlySet<string>;
    /** Messages the player corrected elsewhere. */
    correctedIds: ReadonlySet<string>;
    /** The input being answered now. It is sent on its own. */
    currentIds: ReadonlySet<string>;
    /** Messages a continued session already holds. */
    seenIds?: ReadonlySet<string>;
    nameOf: (personId: string) => string;
    maxTurns: number;
    maxChars: number;
}

export interface RecentTalk {
    text: string;
    /** Messages sent in full. The memory search need not send them again. */
    entryIds: Set<string>;
    /** All messages sent, the shortened ones too. */
    sentIds: Set<string>;
}

const HEADER = '[Recent conversation — oldest first, up to just before the current player action]\n'
    + 'All of this has already happened. Stay consistent with it and remember what was said, but do not replay it or apply its results again. '
    + 'Current saved state takes precedence. A message marked user-edited is the player\'s own correction: prefer it to other narration, later turns included.';
const CUT = ' […] ';
/** Below this a cut message says too little to be worth its label. */
const MIN_CUT_CHARS = 120;

/** Keeps more of the end, where a reply leaves the scene. */
function cutMiddle(text: string, maxChars: number): string {
    if (text.length <= maxChars) return text;
    const room = maxChars - CUT.length, head = Math.floor(room * 0.4);
    return text.slice(0, head) + CUT + text.slice(text.length - (room - head));
}

export function buildRecentTalk(source: readonly TalkEntry[], options: RecentTalkOptions): RecentTalk {
    const nothing: RecentTalk = { text: '', entryIds: new Set(), sentIds: new Set() };
    const entries = source.filter(entry => entry && (entry.role === 'gm' || entry.role === 'user'));
    const byEntryId = new Map(options.utterances.map(u => [u.entryId, u]));
    const lastReply = entries.map(entry => entry.role).lastIndexOf('gm');
    let room = Math.floor(options.maxChars) - HEADER.length, turns = 0;
    const perMessage = Math.floor(room / 2);
    const lines: string[] = [];
    const entryIds = new Set<string>(), sentIds = new Set<string>();
    for (let i = entries.length - 1; i >= 0; i -= 1) {
        const entry = entries[i];
        const private_ = exchangeUtterance(entries, byEntryId, entry.id);
        if (options.currentIds.has(entry.id) || entry.excludedFromPrompt || options.correctedIds.has(entry.id)
            || options.withheldIds.has(entry.id) || private_?.scope === 'direction') continue;
        // A scene of a fight is no turn: the talk before it still counts.
        if (entry.role === 'gm' && !isFightScene(entry.id) && (turns += 1) > options.maxTurns) break;
        // An edit made after the session read the message is news to it.
        if (options.seenIds?.has(entry.id) && !entry.editedAt) continue;
        const said = String(evidenceText(entry) ?? '').trim();
        if (!said) continue;
        // The label stands first, so a cut never keeps a secret without saying whose it is.
        const label = `--- ${entry.role === 'gm' ? 'GM' : 'Player'}${entry.role === 'user' && i > lastReply ? '; not answered' : ''}`
            + `${entry.editedAt ? '; user-edited' : ''}${private_ ? ` (${privacyNote(private_, options.nameOf).replace(/^; /, '')})` : ''} ---`;
        const fits = Math.min(perMessage, room - label.length - 2);
        if (said.length > fits && fits < MIN_CUT_CHARS) break;
        const text = cutMiddle(said, fits);
        if (text === said) entryIds.add(entry.id);
        sentIds.add(entry.id);
        lines.unshift(`${label}\n${text}`);
        room -= label.length + text.length + 2;
    }
    return lines.length ? { text: [HEADER, ...lines].join('\n'), entryIds, sentIds } : nothing;
}
