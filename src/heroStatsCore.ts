// The protagonist's four stats, for adventures played with "Fight with stats" (2.2). The player sets them; neither the GM nor a fight
// changes them. 3 is ordinary: with all four at 3, every fight comes out as it does without stats. No vscode/fs.

export const HERO_STATS = ['power', 'speed', 'guard', 'heart'] as const;
export type HeroStat = typeof HERO_STATS[number];
export type HeroStatValues = Record<HeroStat, number>;
/** As saved with the rules. `base` leaves room beside it for values an adventure adds of its own. */
export interface HeroStats { base: HeroStatValues }

export const ORDINARY = 3;
/** With the limits lifted there is no total. */
export const STAT_LIMITS = { max: 5, total: 12, freeMax: 10 } as const;
export const ORDINARY_STATS: Readonly<HeroStatValues> = { power: ORDINARY, speed: ORDINARY, guard: ORDINARY, heart: ORDINARY };

/** Whatever was saved, as four whole numbers from 1 to 10. */
export function readStatValues(raw: unknown): HeroStatValues {
    const src = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    return Object.fromEntries(HERO_STATS.map(k => [k, typeof src[k] === 'number' && Number.isFinite(src[k]) ? Math.max(1, Math.min(STAT_LIMITS.freeMax, Math.trunc(src[k]))) : ORDINARY])) as HeroStatValues;
}
export function readHeroStats(raw: unknown): HeroStats | undefined {
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? { base: readStatValues((raw as Record<string, unknown>).base) } : undefined;
}

/** The stats as they count now. Set beyond the limits and the limits back on, the highest give way until they fit; the saved ones stay. */
export function statsInPlay(saved: HeroStats | undefined, limitsOff: boolean): HeroStatValues {
    const values = readStatValues(saved?.base);
    if (limitsOff) return values;
    for (const k of HERO_STATS) values[k] = Math.min(STAT_LIMITS.max, values[k]);
    while (HERO_STATS.reduce((n, k) => n + values[k], 0) > STAT_LIMITS.total) values[HERO_STATS.reduce((a, b) => values[b] > values[a] ? b : a)]--;
    return values;
}

/** The page shows and sends what fits the limits. A stat it left alone keeps its saved value, as long as all four still come out as sent. */
export function keepLiftedStats(saved: HeroStats | undefined, sent: HeroStatValues): HeroStatValues {
    const before = readStatValues(saved?.base), shown = statsInPlay(saved, false);
    const kept = Object.fromEntries(HERO_STATS.map(k => [k, sent[k] === shown[k] ? before[k] : sent[k]])) as HeroStatValues, fits = statsInPlay({ base: kept }, false);
    return HERO_STATS.every(k => fits[k] === sent[k]) ? kept : sent;
}
