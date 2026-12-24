import * as fs from 'fs';
import { getActiveCharacterId, getPartyMemberIds, loadCharacterById, tryGetCharactersDirReadOnly } from './characterManager';
import { loadNpcRegistry } from './npcRegistry';
import { initiativeParty } from './narrativeInitiativeCore';
import { getGameEntryHistory } from './gameStateSync';
import type { PeopleContext } from './narrativePeopleCore';

/** Names and party as they are now, for telling who a record speaks of. */
export function peopleContext(): PeopleContext {
    // Looking must not create the folder: an adventure without one can still take a reply back.
    const cast = fs.existsSync(tryGetCharactersDirReadOnly() ?? '');
    const members = cast ? getPartyMemberIds().map(id => ({ id, char: loadCharacterById(id) })) : [], active = cast ? getActiveCharacterId() : undefined;
    const party = initiativeParty(members, active);
    const playerNames = (party.playerIds ?? []).map(id => members.find(m => m.id === id)?.char?.name).filter((n): n is string => Boolean(n));
    return { npcNames: Object.fromEntries(Object.entries(loadNpcRegistry().npcs).map(([id, n]) => [id, n.name])), ...party, playerNames, log: getGameEntryHistory() };
}
