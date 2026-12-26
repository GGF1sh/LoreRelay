// The adventure so far (1.95), laid out by day and place from what is already recorded. No AI, nothing goes to the GM.
// It is the player's own screen: their whispers show with a lock, facts only the GM knows never do. No vscode/fs.
import { activeNarrativeRecords, narrativeEntries, projectProtagonistView, type NarrativeRecord } from './narrativeMemoryCore';
import { evidenceText } from './narrativeKnowledgeCore';
import { looseText, reconcileNarrativeInitiative, type InitiativeContext } from './narrativeInitiativeCore';
import { openExchanges, reconcileNarrativeWorld } from './narrativeWorldCore';
import { reconcileNarrativeKeepsakes } from './narrativeKeepsakesCore';
import { fightEnd, reconcileNarrativeFight, type FightEnd } from './talkFightCore';
import { isMeeting } from './narrativePeopleCore';

export type RecapKind = 'meeting' | 'promise' | 'memory' | 'contact' | 'rumor' | 'change' | 'keepsake' | 'fight';
export interface RecapRow {
    kind: RecapKind;
    /** The message to open. */
    entryId: string;
    texts: string[];
    people: string[];
    /** Who they are, in the same order. Absent when only the name is known. */
    ids?: string[];
    status?: NarrativeRecord['status'] | FightEnd;
    private?: true;
    gone?: true;
}
export interface RecapSection {
    /** Absent when the adventure counts no days. Never guessed. */
    day?: number;
    /** Empty on the road or when unknown. */
    area: string;
    entryId?: string;
    rows: RecapRow[];
}
export interface RecapOptions {
    npcNames?: Record<string, string>;
    history?: InitiativeContext['history'];
    /** Where a reply took place, for the time before days were counted. */
    locationOf?: ReadonlyMap<string, string>;
}

const ORDER: RecapKind[] = ['meeting', 'contact', 'rumor', 'change', 'memory', 'promise', 'keepsake', 'fight'];

export function buildRecap(state: Record<string, any>, options: RecapOptions = {}): RecapSection[] {
    const entries = narrativeEntries(state), at = new Map(entries.map((e, i) => [e.id, i]));
    const names = options.npcNames ?? {};
    const all = projectProtagonistView(state, { npcNames: names }).records;
    const records = all.filter(r => r.approval === 'accepted' && !r.needsIdentity);
    const live = activeNarrativeRecords({ format: 1, records: all });
    const byId = new Map(all.map(r => [r.id, r]));
    const root = (r: NarrativeRecord): NarrativeRecord => {
        let first = r;
        for (let i = 0; i < 100 && first.targetId && byId.has(first.targetId); i += 1) first = byId.get(first.targetId)!;
        return first;
    };
    const rows: RecapRow[] = [];

    for (const now of live) {
        const first = root(now);
        if (now.kind === 'promise') {
            rows.push({ kind: 'promise', entryId: first.sourceId, texts: [now.content], people: [now.person.name], ids: [now.person.id], status: 'open' });
            if (now.status !== 'open') rows.push({ kind: 'promise', entryId: now.anchorId, texts: [now.content], people: [now.person.name], ids: [now.person.id], status: now.status });
        } else if (now.kind === 'memory') {
            const same = rows.find(r => r.kind === 'memory' && r.entryId === first.sourceId);
            if (same) {
                if (!same.texts.includes(now.content)) same.texts.push(now.content);
                if (!same.ids!.includes(now.person.id)) { same.people.push(now.person.name); same.ids!.push(now.person.id); }
            } else rows.push({ kind: 'memory', entryId: first.sourceId, texts: [now.content], people: [now.person.name], ids: [now.person.id] });
        }
    }
    // Someone the player noted by hand may be a place, so a meeting needs the GM's word or a registered person.
    const met = new Map<string, NarrativeRecord>();
    for (const r of records) {
        if (!isMeeting(r)) continue;
        const known = met.get(r.person.name);
        if (!known || at.get(r.sourceId)! < at.get(known.sourceId)!) met.set(r.person.name, r);
    }
    for (const [name, r] of met) rows.push({ kind: 'meeting', entryId: r.sourceId, texts: [], people: [name], ids: [r.person.id] });
    for (const e of reconcileNarrativeInitiative(state.narrativeInitiative, entries).events) {
        if (e.kind === 'talk') continue;
        const person = e.personId ? names[e.personId.replace(/^npc:/, '')] ?? all.find(r => r.person.id === e.personId)?.person.name : undefined;
        rows.push({ kind: e.kind, entryId: e.turnId, texts: [e.quote], people: person ? [person] : [], ids: person ? [e.personId!] : [] });
    }
    for (const k of reconcileNarrativeKeepsakes(state.narrativeKeepsakes, entries).items) {
        if (k.state === 'kept') rows.push({ kind: 'keepsake', entryId: k.turnId, texts: [k.name], people: k.from ? [k.from] : [], ...(k.gone ? { gone: true as const } : {}) });
    }
    for (const f of reconcileNarrativeFight(state.narrativeFight, entries).fights) {
        const end = fightEnd(f), last = f.turns[f.turns.length - 1];
        if (end) rows.push({ kind: 'fight', entryId: last?.turnId ?? f.leftAt ?? f.turnId, texts: [f.foes.map(x => x.name).join('・')], people: [], status: end });
    }

    const isOpen = openExchanges(state, options.history);
    const byEntry = new Map<number, RecapRow[]>();
    for (const row of rows) {
        const i = at.get(row.entryId);
        if (i === undefined) continue;
        if (!isOpen(row.entryId)) row.private = true;
        byEntry.set(i, [...(byEntry.get(i) ?? []), row]);
    }

    const marks = new Map(reconcileNarrativeWorld(state.narrativeWorld, entries).marks.map(m => [m.turnId, m]));
    const sections: RecapSection[] = [];
    let day: number | undefined, area = '', waiting: RecapRow[] = [];
    const put = (found: RecapRow[], entryId: string, arrived: boolean): void => {
        const last = sections[sections.length - 1];
        if (last && last.day === day && looseText(last.area) === looseText(area)) last.rows.push(...found);
        else if (found.length > 0 || (arrived && area && looseText(last?.area ?? '') !== looseText(area)))
            sections.push({ ...(day === undefined ? {} : { day }), area, entryId, rows: found });
    };
    entries.forEach((entry, i) => {
        const found = byEntry.get(i) ?? [];
        // The day and the place are known after the reply, and the line it answers belongs with it.
        if (entry.role !== 'gm') { waiting.push(...found); return; }
        const mark = marks.get(entry.id);
        if (mark) { day = mark.day; area = mark.area; }
        else if (day === undefined) area = options.locationOf?.get(entry.id) ?? area;
        put([...waiting, ...found].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)), entry.id, Boolean(mark));
        waiting = [];
    });
    if (waiting.length > 0) put(waiting, waiting[0].entryId, false);
    return sections;
}

export interface TalkLine { id: string; role: string; sender: string; text: string; image?: string; private?: true }
export interface TalkPage { id: string; lines: TalkLine[]; previous?: string; next?: string }
type Message = Parameters<typeof evidenceText>[0] & { sender?: string; image?: string };

/** One exchange to read again: the player's line and the reply, with the way to its neighbours. */
export function readExchange(messages: readonly Message[], entryId: string): TalkPage | undefined {
    const talk = messages.filter(m => m.role === 'user' || m.role === 'gm');
    const pages: Message[][] = [];
    for (const m of talk) {
        const open = pages[pages.length - 1];
        if (open && open[open.length - 1].role === 'user' && m.role === 'gm') open.push(m);
        else pages.push([m]);
    }
    const at = pages.findIndex(p => p.some(m => m.id === entryId));
    if (at < 0) return undefined;
    const asked = pages[at].find(m => m.role === 'user');
    const hidden = ['whisper', 'thought', 'covert'].includes(String(asked?.utterance?.scope ?? ''));
    return { id: entryId, lines: pages[at].map(m => ({ id: m.id, role: m.role, sender: m.sender ?? '', text: evidenceText(m),
        ...(m.image ? { image: m.image } : {}), ...(hidden ? { private: true as const } : {}) })),
        ...(at > 0 ? { previous: pages[at - 1][0].id } : {}), ...(at < pages.length - 1 ? { next: pages[at + 1][0].id } : {}) };
}
