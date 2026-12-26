import { loadGameRules } from './gameRules';
import { loadNpcRegistry } from './npcRegistry';
import { peopleContext } from './narrativePeopleHost';
import type { FightContext } from './talkFightCore';

/** Rules and people as they are now. Read when the GM is asked and again, before anything changes, when the reply is stored. */
export function fightContext(): FightContext {
    const rules = loadGameRules();
    // The battle screen takes over the fights of the story when it is on.
    if (rules.talkFights !== true || rules.enableStoryCombat) return { on: false, limitsOff: rules.techniqueLimitsOff === true };
    const { companions, npcNames } = peopleContext();
    return { on: true, limitsOff: rules.techniqueLimitsOff === true, companions, npcNames,
        npcLocations: Object.fromEntries(Object.entries(loadNpcRegistry().npcs).map(([id, n]) => [id, n.locationId])) };
}
