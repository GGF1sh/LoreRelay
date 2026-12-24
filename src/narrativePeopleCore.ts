// Who the protagonist knows: people met, travelling along, or at least named in what the player has read.
// Everyone else in the registry stays unmentioned, down to their number. No vscode/fs.
import { mentionsName, narrativeEntries, projectProtagonistView, type NarrativeRecord } from './narrativeMemoryCore';
import { evidenceText, knownPersonId, reconcileNarrativeKnowledge } from './narrativeKnowledgeCore';
import { looseText, reconcileNarrativeInitiative } from './narrativeInitiativeCore';

type State = Record<string, any>;
export interface PeopleContext {
    /** Registry ID to name. */
    npcNames?: Record<string, string>;
    /** Party ID to name, without the characters the human plays. */
    companions?: Record<string, string>;
    playerIds?: readonly string[];
    playerNames?: readonly string[];
    /** The message log, for saves that no longer hold every message. */
    log?: unknown;
}
export interface PersonRef { id: string; name: string }
/** The name is as the player has read it, and empty for someone met whose name has not come up. */
export interface KnownPerson extends PersonRef {
    /** False for someone only heard of. */
    met: boolean;
    party?: true;
    /** The first message that tells of them. */
    entryId?: string;
}

/** Someone the GM's records show the protagonist has dealt with. A name noted by hand may be a place. */
export function isMeeting(r: NarrativeRecord): boolean {
    return r.approval === 'accepted' && !r.needsIdentity && r.kind !== 'correction' && r.person.id !== 'player'
        && (r.origin === 'gm' || Boolean(r.person.npcId));
}

const KANJI = /[\u3400-\u9fff々]/;
const HONORIFIC = /^(?:様|殿|君|氏|嬢|卿|公|翁|姫|姫様|王|王様|女王|王子|王女|夫人|先生|先輩|後輩|師匠|隊長|船長|団長|店長|社長|博士|教授|陛下|殿下|閣下|姉|兄|弟|妹|親子|兄弟|姉妹|兄妹|姉弟|夫妻|夫婦|本人|自身|一人|以外|同士|曰|達|家)(?![\u3400-\u9fff々])/;
/** As mentionsName, but in Japanese text 佐藤商店 and ミナ商店 do not speak of 佐藤 and ミナ. Chinese puts no such mark after a name. */
export function speaksOf(text: string, name: string, all: readonly string[] = []): boolean {
    if (!mentionsName(text, name, all)) return false;
    if (!/[ぁ-ん]/.test(text)) return true;
    for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
        const rest = text.slice(at + name.length, at + name.length + 4);
        if (!KANJI.test(rest[0] ?? '') || HONORIFIC.test(rest)) return true;
    }
    return false;
}

const nameParts = (name: string): string[] => name.split(/[\s・·･=＝]+/).filter(p => p.length >= 2);
const PLAYER = /^(?:player|protagonist|the protagonist|you|主人公|プレイヤー|あなた|主角|玩家)$/i;

/** One ID per person, whichever way a record names them. People outside the registry and the party go by their name. */
export function personResolver(ctx: PeopleContext): (ref: { id?: string; name?: string }) => PersonRef | undefined {
    const npcNames = ctx.npcNames ?? {}, companions = ctx.companions ?? {};
    const named: PersonRef[] = [...Object.entries(companions).map(([id, name]) => ({ id, name })),
        ...Object.entries(npcNames).map(([id, name]) => ({ id: 'npc:' + id, name }))];
    const byId = new Map(named.map(p => [p.id, p]));
    const players = new Set((ctx.playerNames ?? []).flatMap(n => [n, ...nameParts(n)]).map(looseText).filter(Boolean));
    const byName = (name: string): PersonRef | undefined => {
        const loose = looseText(name);
        const whole = named.filter(p => looseText(p.name) === loose);
        if (whole.length > 0) return whole.length === 1 || whole[0].id in companions ? whole[0] : undefined;
        const part = named.filter(p => nameParts(p.name).some(n => looseText(n) === loose));
        return part.length === 1 ? part[0] : undefined;
    };
    return ({ id = '', name = '' }) => {
        if (id === 'player' || (ctx.playerIds ?? []).includes(id) || PLAYER.test(name.trim())) return { id: 'player', name: '' };
        const known = byId.get(knownPersonId(id, npcNames, companions));
        if (known) return known;
        const loose = looseText(name);
        if (!loose) return undefined;
        const found = byName(name);
        if (found) return found;
        return players.has(loose) ? { id: 'player', name: '' } : { id: 'name:' + loose, name: name.trim() };
    };
}

/** People the protagonist knows of, in the order they came up. A registered name the player has never read stays empty. */
export function knownPeople(state: State, ctx: PeopleContext): KnownPerson[] {
    const own = narrativeEntries(state), ids = new Set(own.map(e => e.id));
    const entries = [...narrativeEntries({ entries: ctx.log }).filter(e => !ids.has(e.id)), ...own].filter(e => (e.role === 'gm' || e.role === 'user') && e.excludedFromPrompt !== true);
    const at = new Map(entries.map((e, i) => [e.id, i])), texts = entries.map(evidenceText);
    const resolve = personResolver(ctx), npcNames = ctx.npcNames ?? {}, companions = ctx.companions ?? {};
    const all = [...Object.values(npcNames), ...Object.values(companions)];
    const firstNamed = (name: string): number => name ? texts.findIndex(t => speaksOf(t, name, all)) : -1;
    const found = new Map<string, { name: string; met: boolean; at: number }>();
    const add = (ref: PersonRef | undefined, met: boolean, index: number): void => {
        if (!ref || ref.id === 'player' || index < 0) return;
        const before = found.get(ref.id);
        found.set(ref.id, { name: ref.name, met: met || before?.met === true, at: Math.min(index, before?.at ?? index) });
    };

    const shown = new Map<string, string>();
    for (const [id, name] of Object.entries(npcNames)) {
        const whole = firstNamed(name);
        const parts = whole >= 0 ? [] : nameParts(name).filter(p => p !== name).map(p => ({ p, i: firstNamed(p) })).filter(x => x.i >= 0);
        shown.set('npc:' + id, whole >= 0 ? name : parts[0]?.p ?? '');
        add({ id: 'npc:' + id, name }, false, whole >= 0 ? whole : parts[0]?.i ?? -1);
    }
    for (const r of projectProtagonistView(state, { npcNames }).records) {
        if (isMeeting(r)) add(resolve({ id: r.person.id, name: r.person.name }), true, at.get(r.sourceId) ?? -1);
    }
    for (const u of reconcileNarrativeKnowledge(state.narrativeKnowledge, entries).utterances) {
        if (u.scope === 'whisper') for (const id of [u.speakerId, u.targetId ?? '']) add(id ? resolve({ id }) : undefined, true, at.get(u.entryId) ?? -1);
        // The player named whom they whisper to.
        const target = u.scope === 'whisper' && u.targetId ? resolve({ id: u.targetId }) : undefined;
        if (target && shown.get(target.id) === '') shown.set(target.id, target.name);
    }
    for (const e of reconcileNarrativeInitiative(state.narrativeInitiative, entries).events) {
        if (e.kind === 'contact' && e.personId) add(resolve({ id: e.personId }), true, at.get(e.turnId) ?? -1);
    }
    for (const [id, name] of Object.entries(companions)) add({ id, name }, true, Math.max(0, firstNamed(name)));
    // Of two people with one name, someone never met cannot be told from the other.
    const twin = (id: string, p: { name: string; met: boolean }): boolean => !p.met && [...found].some(([other, o]) => other !== id && o.name === p.name && (o.met || other < id));
    return [...found].filter(([id, p]) => !twin(id, p)).sort((a, b) => a[1].at - b[1].at).map(([id, p]) => ({
        id, name: shown.has(id) ? shown.get(id)! : p.name, met: p.met, ...(id in companions ? { party: true as const } : {}),
        ...(entries[p.at] ? { entryId: entries[p.at].id } : {}),
    }));
}

/** The same text with registered names cut down to what the player has read of them. */
export function withKnownNames(text: string, ids: readonly string[], known: ReadonlyMap<string, KnownPerson>, npcNames: Record<string, string>): string {
    return ids.reduce((t, id) => {
        const name = known.get(id)?.name, whole = npcNames[id];
        return name && whole && name !== whole ? t.split(whole).join(name) : t;
    }, text);
}

/** Registry IDs the player may see, with the name as they have read it. */
export function knownNpcs(state: State, ctx: PeopleContext): Map<string, KnownPerson> {
    return new Map(knownPeople(state, ctx).filter(p => p.id.startsWith('npc:') && p.name).map(p => [p.id.slice(4), p]));
}
