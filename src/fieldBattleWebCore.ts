/** What the battlefield page may use of the combat core. Bundled for the browser by scripts/build_field_battle.js. */
export { bridgeDefenceSpec } from './combatBridgeDefenceScene';
export { fortressDefenceSpec } from './combatFortressScene';
export { createCombatState, createCombatStepContext, stepCombat, combatTerminalOutcome, resolveCombat, towerHolders } from './gambitCombatCore';
export { clearShot } from './combatBattlefieldCore';
export { directionAt, toWorld } from './combatWeaponsCore';
export { musouSpec } from './combatMusouScene';
export { captainSpec, CAPTAIN_SQUAD_SIZE } from './combatCaptainScene';
export { SQUAD_TUNING } from './combatSquadCore';
export { partySpec, PARTY_DEFAULT, PARTY_PLANS, PARTY_ROLES, PARTY_SKILLS } from './combatPartyScene';
export { TACTIC_TARGETS, tacticFields, tacticFits, tacticsProblem } from './combatTacticsCore';
export { tankSpec } from './combatTankScene';
