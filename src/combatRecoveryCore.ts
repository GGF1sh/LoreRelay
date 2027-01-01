/**
 * Getting one's strength back in the field (docs/RTS_BATTLE_DESIGN.md §6.15): a little
 * from each blow struck, slowly while out of the fighting, and a lump when an enemy
 * officer falls or a part of a big enemy breaks. Carried by a leader; rest and spoils
 * reach the whole squad. Provisional (仮): whether battles should have it is undecided.
 *
 * Pure.
 */

export interface Recovery {
    /** Share of the damage it deals by its own hand that comes back to it. */
    leech: number;
    /** No foe this near, and no wound, counts as out of the fighting. */
    quietReach: number;
    /** The same for the people of its squad, so that the rear ranks of a formation can catch their breath. */
    squadQuietReach: number;
    /** Seconds out of the fighting before rest begins to tell. */
    restAfterSeconds: number;
    /** Share of full health back for each whole second of rest after that. */
    restPerSecond: number;
    /** Share of full health back for each officer felled or part broken. */
    spoils: number;
}

export function validateRecovery(raw: unknown, unit: string): void {
    if (raw === undefined) return;
    const recovery = raw as Recovery;
    const fits = (value: unknown, max: number) => typeof value === 'number' && value >= 0 && value <= max;
    if (!recovery || typeof recovery !== 'object' || !fits(recovery.leech, 1) || !fits(recovery.quietReach, 1e4) || !fits(recovery.squadQuietReach, 1e4)
        || !fits(recovery.restAfterSeconds, 600) || !fits(recovery.restPerSecond, 1) || !fits(recovery.spoils, 1)) {
        throw new Error(`INVALID_RECOVERY: ${unit}`);
    }
}

/** Whole points, so that health stays a whole number. Anything that heals at all heals 1. */
export const pointsBack = (amount: number): number => (amount > 0 ? Math.max(1, Math.round(amount)) : 0);

/** Does a second of rest complete on this tick? `ticks` is how long it has been quiet. */
export function restTells(recovery: Recovery, ticks: number, seconds: number): boolean {
    const perSecond = Math.max(1, Math.round(1 / seconds));
    const over = ticks - Math.round(recovery.restAfterSeconds / seconds);
    return over > 0 && over % perSecond === 0;
}
