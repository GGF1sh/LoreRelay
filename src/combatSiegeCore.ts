/**
 * The siege gauge: a crowd of small fry does not strike blow by blow. It presses in, a
 * gauge on its victim fills the faster the more of them are close, and only a full
 * gauge hurts, once. (docs/RTS_BATTLE_DESIGN.md §6.11)
 *
 * Pure. Everything the picture shows and the gambits read is the one number kept here.
 */

export interface SiegeGauge {
    /** A foe counts when the gap between body edges is at most this. */
    reach: number;
    /** Seconds one foe alone needs to fill it; five need a fifth of that. */
    loneSeconds: number;
    /** Seconds from full to empty with nobody near. */
    drainSeconds: number;
    /** Taken off for each pressing foe that falls nearby. */
    relief: number;
    /** Dealt when full. The gauge then starts over. */
    damage: number;
}

export function validateSiegeGauge(raw: unknown, unit: string): void {
    if (raw === undefined) return;
    const gauge = raw as SiegeGauge;
    const fits = (value: unknown, min: number, max: number) => typeof value === 'number' && value >= min && value <= max;
    if (!gauge || typeof gauge !== 'object' || !fits(gauge.reach, 0, 1e3) || !fits(gauge.loneSeconds, 0.05, 600)
        || !fits(gauge.drainSeconds, 0.05, 600) || !fits(gauge.relief, 0, 1) || !fits(gauge.damage, 1, 1e6)) {
        throw new Error(`INVALID_SIEGE_GAUGE: ${unit}`);
    }
}

/** One tick. `filled` is where the gauge stood, 0 to 1; at 1 the blow falls and it starts over. */
export function stepSiege(gauge: SiegeGauge, filled: number, pressing: number, fallen: number, seconds: number): { filled: number; strikes: boolean } {
    const change = pressing > 0 ? (pressing * seconds) / gauge.loneSeconds : -seconds / gauge.drainSeconds;
    const now = Math.fround(Math.max(0, filled + change - fallen * gauge.relief));
    return now >= 1 ? { filled: 0, strikes: true } : { filled: now, strikes: false };
}
