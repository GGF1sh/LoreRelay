/**
 * Morale of the two sides (docs/RTS_BATTLE_DESIGN.md §6.13): felling an officer
 * heartens one side and dismays the other. One number, from -1 (the allies waver)
 * to 1 (the enemy does). Pure; the numbers are provisional (仮決め).
 */

export const MORALE_TUNING = {
    /** A side in full rout strikes with this share of its strength. */
    routedStrength: 0.55,
    /** A side in full cry strikes this much more often. */
    heartenedHaste: 0.4,
} as const;

/** `weight` is how much the fallen officer meant, from 0 to 1. */
export function shiftMorale(morale: number, fallenTeam: number, weight: number): number {
    return Math.fround(Math.min(1, Math.max(-1, morale + (fallenTeam === 0 ? -weight : weight))));
}

const spirits = (morale: number, team: number): number => (team === 0 ? morale : -morale);

/** Share of a blow that lands, 1 unless the side wavers. */
export function strengthUnder(morale: number, team: number): number {
    return 1 + Math.min(0, spirits(morale, team)) * (1 - MORALE_TUNING.routedStrength);
}

/** How fast cooldowns run, 1 unless the side is heartened. */
export function hasteUnder(morale: number, team: number): number {
    return 1 + Math.max(0, spirits(morale, team)) * MORALE_TUNING.heartenedHaste;
}
