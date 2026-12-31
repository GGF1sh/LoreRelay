/**
 * Squads: people who follow a leader about and can be sent in a charge
 * (docs/RTS_BATTLE_DESIGN.md §6.13). Only read when the battle has a `field`.
 *
 * A follower has a post that walks with its leader, so between orders it fights by
 * its own gambits around that post. Two things keep it from being left behind: once
 * too far off it drops the fight and runs back, faster than its leader walks, and a
 * charge ends by itself with everyone returning.
 *
 * Pure; every number is provisional (仮決め).
 */

export const SQUAD_TUNING = {
    /** Gap between neighbouring places in the squad. */
    spacing: 21,
    /** How far a follower strays from its place to fight. */
    leash: 52,
    /** Farther than this from its place it stops fighting and runs back, until this near again. */
    strayedAt: 72,
    rejoinedAt: 22,
    /** Running back: this much faster than the quicker of itself and its leader. */
    catchUp: 1.35,
    /** How far a leader's call reaches people who are in nobody's squad. */
    callReach: 110,
    /** A charge: how fast, how far from its end people fight, and how long until they return. */
    rushSpeed: 1.9,
    rushLeash: 95,
    rushSeconds: 7,
    /** Whoever reaches farther than this shoots rather than strikes. */
    archerReach: 60,
    /** While the leader walks on, an archer farther than this from its place follows rather than stands to shoot, */
    archerLag: 12,
    /** and shoots at all only if it is no farther than this, and no enemy archer has it in reach. */
    archerParting: 45,
    /** Between shots it steps back from a blade this near. */
    archerShy: 30,
    /** The leader counts as walking for this long after its last step. */
    walkingTicks: 8,
    /** The first foe met after running this far is hit with the weight of the run. */
    impactAfter: 45,
    /** Runners make for a foe who is this near rather than for their own place. */
    impactSeek: 55,
    impactGap: 9,
    impactDamage: 26,
    impactKnockback: 16,
} as const;

/** What makes a post a place in a squad. Replaced, never mutated in place. */
export interface SquadPlace {
    leader: string;
    /** Place in the squad, from the innermost ring outwards. */
    slot: number;
    /** Running back to the squad. */
    strayed?: true;
    /** Relieved from the front: keeps to its place until it has recovered. */
    resting?: true;
    rush?: { x: number; y: number; since: number; /** Still running, and how far so far; absent once it has met someone or arrived. */ run?: number };
}

/** Where a place lies from the leader: rings of 6, 12, 18… The same on every machine: directions come from a caller's table. */
export function squadOffset(slot: number, direction: (degrees: number) => { x: number; y: number }): { x: number; y: number } {
    let ring = 1;
    let first = 0;
    while (slot >= first + ring * 6) { first += ring * 6; ring++; }
    const way = direction(((slot - first) * 360) / (ring * 6) + (ring % 2 ? 30 : 0));
    return { x: Math.fround(way.x * ring * SQUAD_TUNING.spacing), y: Math.fround(way.y * ring * SQUAD_TUNING.spacing) };
}

/** The lowest place nobody holds. */
export function freeSlot(taken: ReadonlySet<number>): number {
    let slot = 0;
    while (taken.has(slot)) slot++;
    return slot;
}
