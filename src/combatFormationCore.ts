/**
 * Formations a squad keeps around its leader (docs/RTS_BATTLE_DESIGN.md §6.16):
 * a ring with the leader in the middle, a wedge with the leader at the point, and a
 * horseshoe, closed towards the enemy, with the leader sheltered inside. Seats are
 * numbered from the front back, so whoever holds a low number does the fighting; a
 * worn front-ranker changes seats with a fresh one from behind.
 *
 * Pure; every number is provisional (仮決め).
 */

export const FORMATIONS = ['ring', 'wedge', 'horseshoe'] as const;
export type Formation = typeof FORMATIONS[number];

export const FORMATION_TUNING = {
    /** Gap between neighbours. */
    spacing: 20,
    /** How far people leave their seat to fight; tighter than a loose squad's, or there is no shape. */
    leash: { ring: 30, wedge: 40, horseshoe: 30 } as Readonly<Record<Formation, number>>,
    /** A ring that stands its ground covers every back: the share of a blow that gets through. Nothing while the leader walks. */
    ringGuard: 0.65,
    ringSetTicks: 15,
    /** A horseshoe is a wall to the front only. */
    horseshoeGuard: 0.65,
    /** A wedge is all attack: how much harder a charge lands and throws, and how much harder its strikers hit. */
    wedgeImpact: 1.5,
    wedgeBlow: 1.1,
    /** and how much harder it is hit from the sides and behind. */
    wedgeOpen: 1.35,
    /** Archers, and a leader who shoots, are steadier behind the horseshoe: how much harder they hit. */
    shelteredShot: 1.3,
    /** This near one's place counts as being in it. */
    inPlace: 34,
    /** How fast the whole turns towards the enemy, and from how far it does. */
    turnDegrees: 150,
    faceReach: 230,
    /** Health at which someone breaks off, out of a charge too, and falls back; whoever takes over must be this much better off. */
    wornBelow: 0.5,
    fresherBy: 0.2,
    /** The relief must come from at least this much farther back. */
    depth: 14,
    /** One change at a time, this far apart. */
    reliefSeconds: 0.3,
    /** How often neighbours may trade seats, and what it must save them. */
    tradeTicks: 6,
    tradeGain: 14,
    /** Sent to the rear, they keep to their seat until this much health is back. */
    restedAt: 0.75,
    restLeash: 8,
} as const;

export interface FormationState {
    shape: Formation;
    /** Unit vector the front faces. */
    x: number;
    y: number;
    /** Tick of the last relief. */
    relievedAt?: number;
}

type Point = { x: number; y: number };

/** Seats in the leader's frame, x ahead and y to the right, front ones first. `direction` is a caller's table of (ahead, right). */
export function formationSeats(shape: Formation, count: number, direction: (degrees: number) => Point): Point[] {
    const gap = FORMATION_TUNING.spacing;
    const seats: Point[] = [];
    const at = (degrees: number, radius: number) => { const way = direction(degrees); return { x: Math.fround(way.x * radius), y: Math.fround(way.y * radius) }; };
    /** 0, 1, -1, 2, -2 … */
    const outward = (index: number) => (index % 2 ? (index + 1) / 2 : -index / 2);
    if (shape === 'wedge') {
        for (let row = 1; seats.length < count; row++) {
            for (let i = 0; i <= row && seats.length < count; i++) seats.push({ x: -row * gap * 0.85, y: (i - row / 2) * gap * 1.15 });
        }
        return seats;
    }
    const inside = Math.min(6, Math.round(count / 3));
    const outside = count - inside;
    if (shape === 'ring') {
        const radius = Math.max(gap * 2.1, (outside * gap) / 6.2831853);
        for (let i = 0; i < outside; i++) seats.push(at(outward(i) * (360 / outside), radius));
        for (let i = 0; i < inside; i++) seats.push(at(180 + outward(i) * (360 / inside), gap * 0.95));
        return seats;
    }
    const step = Math.min(24, 210 / Math.max(1, outside - 1));
    const radius = Math.max(gap * 2, gap / 0.0174533 / Math.max(step, 1));
    for (let i = 0; i < outside; i++) seats.push(at(outward(i) * step, radius));
    for (let i = 0; i < inside; i++) seats.push({ x: -gap * (0.9 + 0.95 * Math.floor(i / 3)), y: outward(i % 3) * gap });
    return seats;
}

export interface Seated { name: string; seat: number; /** 0 to 1. */ health: number; /** Fights hand to hand. */ striker: boolean; resting?: boolean; }

/** Strikers in front, archers and healers behind; otherwise in the order given. */
export function seatAll(people: readonly Seated[]): Map<string, number> {
    const order = [...people.filter(p => p.striker), ...people.filter(p => !p.striker)];
    return new Map(order.map((person, seat) => [person.name, seat]));
}

/** Closes the gaps left by the fallen: a hole is filled by the rearmost striker behind it, or by whoever is rearmost. */
export function closeRanks(people: readonly Seated[]): Map<string, number> {
    const seats = new Map(people.map(p => [p.name, p.seat]));
    const taken = new Set(seats.values());
    for (let hole = 0; hole < people.length; hole++) {
        if (taken.has(hole)) continue;
        const behind = people.filter(p => (seats.get(p.name) as number) > hole).sort((a, b) => Number(b.striker) - Number(a.striker) || (seats.get(b.name) as number) - (seats.get(a.name) as number));
        if (!behind.length) break;
        taken.delete(seats.get(behind[0].name) as number);
        seats.set(behind[0].name, hole);
        taken.add(hole);
    }
    return seats;
}

/** One round of trades between two of a kind who are, together, nearer to each other's seats. `away` is how far someone is from a seat. */
export function tradeSeats(people: readonly Seated[], away: (person: Seated, seat: number) => number): Map<string, number> {
    const seats = new Map(people.map(p => [p.name, p.seat]));
    for (let i = 0; i < people.length; i++) for (let j = 0; j < i; j++) {
        const [a, b] = [people[i], people[j]];
        if (a.striker !== b.striker || !!a.resting !== !!b.resting) continue;
        const [seatA, seatB] = [seats.get(a.name) as number, seats.get(b.name) as number];
        if (away(a, seatA) + away(b, seatB) - away(a, seatB) - away(b, seatA) <= FORMATION_TUNING.tradeGain) continue;
        seats.set(a.name, seatB);
        seats.set(b.name, seatA);
    }
    return seats;
}

/** Who should change places now: the most worn at the front with the freshest far enough behind. */
export function relief(people: readonly Seated[], seats: readonly Point[]): readonly [string, string] | null {
    const strikers = people.filter(p => p.striker && seats[p.seat]);
    const worn = strikers.filter(p => p.health < FORMATION_TUNING.wornBelow).sort((a, b) => a.health - b.health || a.seat - b.seat);
    for (const tired of worn) {
        const fresh = strikers.filter(p => p.health >= tired.health + FORMATION_TUNING.fresherBy && seats[p.seat].x <= seats[tired.seat].x - FORMATION_TUNING.depth)
            .sort((a, b) => b.health - a.health || a.seat - b.seat);
        if (fresh.length) return [tired.name, fresh[0].name];
    }
    return null;
}
