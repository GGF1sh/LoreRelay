import * as fs from 'fs';
import { getConfiguredLocale } from './i18n';
import { statsInPlay } from './heroStatsCore';
import { loadRulesInPlay } from './gameRules';
import { loadNpcRegistry } from './npcRegistry';
import { peopleContext } from './narrativePeopleHost';
import { narrativeEntries } from './narrativeMemoryCore';
import { getGameStatePath, getWorkspacePath } from './workspacePaths';
import type { GmProvider } from './archivePrompt';
import type { FightContext } from './talkFightCore';

/** Rules and people as they are now. */
export function fightContext(): FightContext {
    const rules = loadRulesInPlay();
    // The battle screen takes over the fights of the story when it is on.
    if (rules.talkFights !== true || rules.enableStoryCombat) return { on: false, limitsOff: rules.techniqueLimitsOff === true };
    const { companions, npcNames } = peopleContext();
    return { on: true, limitsOff: rules.techniqueLimitsOff === true, ...(rules.playStyle === 'stats' ? { stats: statsInPlay(rules.heroStats, rules.techniqueLimitsOff === true) } : {}), japanese: getConfiguredLocale() === 'ja', companions, npcNames,
        npcLocations: Object.fromEntries(Object.entries(loadNpcRegistry().npcs).map(([id, n]) => [id, n.locationId])) };
}

type State = Record<string, any>;
const lastSpoken = (state: State): string | undefined => narrativeEntries(state).filter(e => e.role === 'user' || e.role === 'gm').pop()?.id;
let asked: { workspace: string | undefined; id: string | undefined; message: unknown; ctx: FightContext } | undefined;

/** Keeps the message and the rules the GM is told of. Both can be changed while the reply is written. Reads the saved file, as the
 *  prompt does: the copy kept for the page gets a new message only later. */
export function noteFightAsked(): void {
    const file = getGameStatePath();
    let state: State = {};
    try { state = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) ?? {} : {}; }
    catch { /* Unreadable: nothing to hold on to, and the reply is stored as things are then. */ }
    const id = lastSpoken(state);
    asked = { workspace: getWorkspacePath(), id, message: structuredClone((Array.isArray(state.entries) ? state.entries : []).find((e: any) => e?.id === id)), ctx: fightContext() };
}
/** The state and the rules a reply is stored under: as the GM was told, or as they are now if this turn was not asked from here. */
export function fightAsAsked<T extends State>(state: T): { state: T; ctx: FightContext } {
    if (!asked || asked.workspace !== getWorkspacePath() || asked.id !== lastSpoken(state)) return { state, ctx: fightContext() };
    const { id, message, ctx } = asked;
    return { state: message ? { ...state, entries: state.entries.map((e: any) => e?.id === id ? message : e) } : state, ctx };
}

const NOT_TOLD: readonly GmProvider[] = ['ollama', 'koboldcpp', 'openrouter', 'command', 'clipboard'];
/** These GMs get the player's words alone, so no fight begins and none is decided for them. The relay carries the whole prompt. */
export const fightsReachGm = (provider: GmProvider, relay: boolean): boolean => relay || !NOT_TOLD.includes(provider);
