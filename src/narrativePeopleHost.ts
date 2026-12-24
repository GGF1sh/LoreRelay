import * as fs from 'fs';
import { getActiveCharacterId, getPartyMemberIds, loadCharacterById, tryGetCharactersDirReadOnly } from './characterManager';
import { loadNpcRegistry } from './npcRegistry';
import { initiativeParty } from './narrativeInitiativeCore';
import { getGameEntryHistory } from './gameStateSync';
import type { KnownPerson, PeopleContext } from './narrativePeopleCore';

/** The registry with the names the player has read, for screens that print them. */
export function registryAsRead(registry: ReturnType<typeof loadNpcRegistry>, known: ReadonlyMap<string, KnownPerson>): ReturnType<typeof loadNpcRegistry> {
    return { ...registry, npcs: Object.fromEntries(Object.entries(registry.npcs).map(([id, n]) => [id, { ...n, name: known.get(id)?.name ?? n.name }])) };
}

/** Names and party as they are now, for telling who a record speaks of. */
export function peopleContext(): PeopleContext {
    // Looking must not create the folder: an adventure without one can still take a reply back.
    const cast = fs.existsSync(tryGetCharactersDirReadOnly() ?? '');
    const members = cast ? getPartyMemberIds().map(id => ({ id, char: loadCharacterById(id) })) : [], active = cast ? getActiveCharacterId() : undefined;
    const party = initiativeParty(members, active);
    const playerNames = (party.playerIds ?? []).map(id => members.find(m => m.id === id)?.char?.name).filter((n): n is string => Boolean(n));
    return { npcNames: Object.fromEntries(Object.entries(loadNpcRegistry().npcs).map(([id, n]) => [id, n.name])), ...party, playerNames, log: getGameEntryHistory() };
}
