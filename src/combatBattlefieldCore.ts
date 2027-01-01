/**
 * Terrain, routes, body contact and battle goals for the continuous-space combat core.
 *
 * Stages 1b and 1c of docs/RTS_BATTLE_DESIGN.md. Everything here is opt-in: a BattleSpec
 * without `field` never reaches this module and plays out exactly as before.
 *
 * Pure: no clock, randomness, DOM, filesystem or vscode. Only + - * / and sqrt
 * are used on coordinates, rounded through Math.fround like the rest of combat.
 */

export const BATTLEFIELD_VERSION = 1 as const;

/**
 * Provisional numbers (仮決め). They change how a battle feels, not how the code
 * is built, and are kept together so that they can be tuned after playing.
 */
export const BATTLEFIELD_TUNING = {
    /** A front guard covers attackers within 60 degrees of where the unit faces (cosine). */
    frontArcCos: 0.5,
    /** A unit standing its ground is moved only by an enemy at least this many times heavier. */
    shoveMassRatio: 4,
    /** Bodies in contact can always strike: no reach is shorter than this gap between edges. */
    contactReach: 4,
    /** Attackers outside the target's front ignore engagement slots, so being surrounded hurts. */
    flankersIgnoreSlots: true,
    /** Units sent to one point stop behind the ones already there, within this many own radii. */
    crowdArrivalRadii: 6,
    /** How far a unit may stray from its post: holding it, or chasing from it. */
    postLeash: { hold: 34, chase: 190 },
    /** A unit this close to its post counts as standing on it. */
    postSlack: 3,
} as const;

export const MAX_FIELD_CELLS_PER_SIDE = 128;
export const MAX_FIELD_OBJECTS = 64;
export const MAX_FIELD_SPAWNS = 64;
/** Ten minutes at 30 ticks per second. */
export const MAX_FIELD_TIME_LIMIT_TICKS = 18_000;
const MAX_CACHED_ROUTES = 256;
const CONTACT_PASSES = 2;

/** `.` open ground, `#` solid, `~` water. Both `#` and `~` stop walking; only `#` stops shots. */
export interface BattlefieldV1 {
    version: typeof BATTLEFIELD_VERSION;
    /** Side of one square cell, in world units. */
    cell: number;
    /** Rows from north (y = 0) to south, all of equal length. */
    cells: string[];
    /**
     * Things of the allies' (team 0) that enemies can break. An object takes no room
     * by itself: draw the ground under it as `#` when it should stop walkers.
     */
    objects?: FieldObject[];
    /** Raised places that make one shooter at a time see and hit further. Either side can use them. */
    towers?: FieldTower[];
    /** Units that join later. They stay in `initialState`, whose position is where they appear. */
    spawns?: FieldSpawn[];
    /** What decides the battle, from the allies' side. Absent means `annihilate`. */
    objective?: FieldObjective;
    /** Overrides the usual limit after which the battle is a draw. */
    timeLimitTicks?: number;
}

export interface FieldObject {
    id: string;
    kind: 'gate';
    /** Centre, and half of each side. */
    x: number;
    y: number;
    hw: number;
    hh: number;
    hp: number;
}

export interface FieldTower {
    id: string;
    x: number;
    y: number;
    /** A shooter whose centre is within this of the tower stands on it. */
    r: number;
    /** What the shooter's range and damage are multiplied by, 1 to 3. */
    reach: number;
    power: number;
    /** With hp it can be broken, and then helps nobody. Absent: unbreakable. */
    hp?: number;
}

export interface FieldSpawn { atTick: number; units: string[]; }

/** In every kind the allies lose when they are all down, and nobody wins while enemies are still to come. */
export type FieldObjective =
    | { type: 'annihilate' }
    /** Lost when the object breaks, won when every enemy is down. */
    | { type: 'defend'; objectId: string }
    /** Won as soon as this enemy is down, and lost as soon as `keepId`, one of the allies, is. */
    | { type: 'slay'; unitId: string; keepId?: string }
    /** Won by still standing at this tick, or by putting every enemy down earlier. */
    | { type: 'hold'; untilTick: number };

export interface FieldPoint { x: number; y: number; }

export interface FieldBody {
    pos_x: number;
    pos_y: number;
    radius: number;
    team: number;
}

/** Ground one body size can stand on. `region` numbers areas with no way between them; -1 is not standable. */
interface Ground { region: Int32Array; }

export interface CompiledBattlefield {
    readonly cols: number;
    readonly rows: number;
    readonly cell: number;
    readonly width: number;
    readonly height: number;
    readonly blocked: Uint8Array;
    /** Cells that stop shots, or undefined when there are none. */
    readonly opaque?: Uint8Array;
    readonly objects: readonly FieldObject[];
    readonly towers: readonly FieldTower[];
    readonly spawns: readonly FieldSpawn[];
    readonly objective: FieldObjective;
    readonly timeLimitTicks?: number;
    /** Derived data only. The same query gives the same answer whether or not it is cached. */
    readonly grounds: Map<number, Ground>;
    readonly routes: Map<string, Int32Array>;
}

export class BattlefieldError extends Error {
    constructor(readonly code: string, detail: string) {
        super(`${code}: ${detail}`);
        this.name = 'BattlefieldError';
    }
}

const f = Math.fround;
const UNREACHED = 0x7fffffff;
const STRAIGHT = 10;
const DIAGONAL = 14;
const NEIGHBOURS: ReadonlyArray<readonly [number, number, number]> = [
    [0, -1, STRAIGHT], [-1, 0, STRAIGHT], [1, 0, STRAIGHT], [0, 1, STRAIGHT],
    [-1, -1, DIAGONAL], [1, -1, DIAGONAL], [-1, 1, DIAGONAL], [1, 1, DIAGONAL],
];

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 128;
const isTick = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_FIELD_TIME_LIMIT_TICKS;

function compileObjects(raw: unknown, width: number, height: number): FieldObject[] {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > MAX_FIELD_OBJECTS) throw new BattlefieldError('INVALID_FIELD_OBJECTS', 'list');
    const seen = new Set<string>();
    return raw.map((entry: unknown, index) => {
        const bad = (what: string) => new BattlefieldError('INVALID_FIELD_OBJECT', `objects[${index}] ${what}`);
        if (!isObject(entry)) throw bad('must be an object');
        const { id, kind, x, y, hw, hh, hp } = entry as unknown as FieldObject;
        if (!isId(id) || seen.has(id)) throw bad('id');
        if (kind !== 'gate') throw bad('kind');
        if (![x, y, hw, hh, hp].every(Number.isFinite) || hw <= 0 || hh <= 0 || hp <= 0) throw bad('numbers');
        if (x - hw < 0 || y - hh < 0 || x + hw > width || y + hh > height) throw bad('lies outside the field');
        seen.add(id);
        return { id, kind, x, y, hw, hh, hp };
    });
}

function compileTowers(raw: unknown, objects: readonly FieldObject[], width: number, height: number): FieldTower[] {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > MAX_FIELD_OBJECTS) throw new BattlefieldError('INVALID_FIELD_TOWERS', 'list');
    const seen = new Set<string>(objects.map(object => object.id));
    return raw.map((entry: unknown, index) => {
        const { id, x, y, r, reach, power, hp } = (isObject(entry) ? entry : {}) as unknown as FieldTower;
        const good = isId(id) && !seen.has(id) && [x, y, r].every(Number.isFinite) && r > 0
            && x >= 0 && y >= 0 && x <= width && y <= height && [reach, power].every(value => value >= 1 && value <= 3)
            && (hp === undefined || (Number.isFinite(hp) && hp > 0));
        if (!good) throw new BattlefieldError('INVALID_FIELD_TOWER', `towers[${index}]`);
        seen.add(id);
        return { id, x, y, r, reach, power, ...(hp !== undefined ? { hp } : {}) };
    });
}

function compileSpawns(raw: unknown): FieldSpawn[] {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > MAX_FIELD_SPAWNS) throw new BattlefieldError('INVALID_FIELD_SPAWNS', 'list');
    const seen = new Set<string>();
    return raw.map((entry: unknown, index) => {
        const { atTick, units } = (isObject(entry) ? entry : {}) as Partial<FieldSpawn>;
        if (!isTick(atTick) || !Array.isArray(units) || units.length === 0) throw new BattlefieldError('INVALID_FIELD_SPAWN', `spawns[${index}]`);
        for (const name of units) {
            if (!isId(name) || seen.has(name)) throw new BattlefieldError('INVALID_FIELD_SPAWN', `spawns[${index}] unit`);
            seen.add(name);
        }
        return { atTick, units: [...units] };
    });
}

function compileObjective(raw: unknown, objects: readonly FieldObject[]): FieldObjective {
    if (raw === undefined) return { type: 'annihilate' };
    const goal = (isObject(raw) ? raw : {}) as Record<string, unknown>;
    if (goal.type === 'annihilate') return { type: 'annihilate' };
    if (goal.type === 'defend' && objects.some(object => object.id === goal.objectId)) return { type: 'defend', objectId: goal.objectId as string };
    if (goal.type === 'slay' && isId(goal.unitId) && (goal.keepId === undefined || isId(goal.keepId))) {
        return { type: 'slay', unitId: goal.unitId, ...(goal.keepId === undefined ? {} : { keepId: goal.keepId as string }) };
    }
    if (goal.type === 'hold' && isTick(goal.untilTick)) return { type: 'hold', untilTick: goal.untilTick };
    throw new BattlefieldError('INVALID_FIELD_OBJECTIVE', String(goal.type));
}

/** Throws rather than falling back: a battle on the wrong ground is a different battle. */
export function compileBattlefield(raw: unknown): CompiledBattlefield {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BattlefieldError('INVALID_FIELD', 'field must be an object');
    const { version, cell, cells, objects: rawObjects, towers, spawns, objective, timeLimitTicks } = raw as Partial<BattlefieldV1>;
    if (version !== BATTLEFIELD_VERSION) throw new BattlefieldError('INVALID_FIELD_VERSION', String(version));
    if (typeof cell !== 'number' || !Number.isFinite(cell) || cell < 1 || cell > 1000) throw new BattlefieldError('INVALID_FIELD_CELL', String(cell));
    if (!Array.isArray(cells) || cells.length === 0 || cells.length > MAX_FIELD_CELLS_PER_SIDE) throw new BattlefieldError('INVALID_FIELD_SIZE', 'rows');
    const cols = typeof cells[0] === 'string' ? cells[0].length : 0;
    if (cols === 0 || cols > MAX_FIELD_CELLS_PER_SIDE) throw new BattlefieldError('INVALID_FIELD_SIZE', 'columns');
    const rows = cells.length;
    const blocked = new Uint8Array(cols * rows);
    const opaque = new Uint8Array(cols * rows);
    for (let row = 0; row < rows; row++) {
        const line = cells[row];
        if (typeof line !== 'string' || line.length !== cols) throw new BattlefieldError('INVALID_FIELD_ROW', `row ${row}`);
        for (let col = 0; col < cols; col++) {
            const code = line[col];
            if (code !== '.' && code !== '#' && code !== '~') throw new BattlefieldError('INVALID_FIELD_CODE', `row ${row}, column ${col}`);
            if (code !== '.') blocked[row * cols + col] = 1;
            if (code === '#') opaque[row * cols + col] = 1;
        }
    }
    if (timeLimitTicks !== undefined && !isTick(timeLimitTicks)) throw new BattlefieldError('INVALID_FIELD_TIME_LIMIT', String(timeLimitTicks));
    const width = cols * cell;
    const height = rows * cell;
    const objects = compileObjects(rawObjects, width, height);
    return {
        cols, rows, cell, width, height, blocked, objects,
        ...(opaque.includes(1) ? { opaque } : {}),
        towers: compileTowers(towers, objects, width, height),
        spawns: compileSpawns(spawns),
        objective: compileObjective(objective, objects),
        ...(timeLimitTicks !== undefined ? { timeLimitTicks } : {}),
        grounds: new Map(), routes: new Map(),
    };
}

function cellAt(field: CompiledBattlefield, x: number, y: number): number {
    if (!(x >= 0 && y >= 0 && x < field.width && y < field.height)) return -1;
    return Math.floor(y / field.cell) * field.cols + Math.floor(x / field.cell);
}

function centreOf(field: CompiledBattlefield, index: number): FieldPoint {
    return {
        x: ((index % field.cols) + 0.5) * field.cell,
        y: (Math.floor(index / field.cols) + 0.5) * field.cell,
    };
}

/** True when a walker can step between two neighbouring cells: no cutting across a blocked corner. */
function canStep(region: Int32Array, cols: number, from: number, dc: number, dr: number): boolean {
    if (region[from + dr * cols + dc] === -1) return false;
    return dc === 0 || dr === 0 || (region[from + dc] !== -1 && region[from + dr * cols] !== -1);
}

function forEachStep(field: CompiledBattlefield, region: Int32Array, from: number, visit: (to: number, cost: number) => void): void {
    const col = from % field.cols;
    const row = Math.floor(from / field.cols);
    for (const [dc, dr, cost] of NEIGHBOURS) {
        const c = col + dc;
        const r = row + dr;
        if (c < 0 || r < 0 || c >= field.cols || r >= field.rows) continue;
        if (canStep(region, field.cols, from, dc, dr)) visit(r * field.cols + c, cost);
    }
}

/** A cell carries a body when no blocked cell lies closer to its centre than the body's radius. */
function groundFor(field: CompiledBattlefield, radius: number): Ground {
    const known = field.grounds.get(radius);
    if (known) return known;
    const { cols, rows, cell, blocked } = field;
    const region = new Int32Array(cols * rows).fill(-1);
    const span = Math.ceil(radius / cell);
    const standable = (col: number, row: number): boolean => {
        if (blocked[row * cols + col]) return false;
        for (let dr = -span; dr <= span; dr++) {
            for (let dc = -span; dc <= span; dc++) {
                const c = col + dc;
                const r = row + dr;
                if (c < 0 || r < 0 || c >= cols || r >= rows || !blocked[r * cols + c]) continue;
                const gapX = Math.max(0, Math.abs(dc) - 0.5) * cell;
                const gapY = Math.max(0, Math.abs(dr) - 0.5) * cell;
                if (gapX * gapX + gapY * gapY < radius * radius) return false;
            }
        }
        return true;
    };
    const UNVISITED = -2;
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) if (standable(col, row)) region[row * cols + col] = UNVISITED;
    let next = 0;
    for (let start = 0; start < region.length; start++) {
        if (region[start] !== UNVISITED) continue;
        const label = next++;
        const stack = [start];
        region[start] = label;
        while (stack.length) {
            forEachStep(field, region, stack.pop() as number, to => {
                if (region[to] === UNVISITED) { region[to] = label; stack.push(to); }
            });
        }
    }
    const ground = { region };
    field.grounds.set(radius, ground);
    return ground;
}

export function canStandAt(field: CompiledBattlefield, radius: number, x: number, y: number): boolean {
    const index = cellAt(field, x, y);
    return index >= 0 && groundFor(field, radius).region[index] !== -1;
}

/**
 * Where a body should head for to get as near `point` as the ground allows. The
 * point itself when it can be walked to, otherwise the closest cell that can.
 */
export function reachablePoint(field: CompiledBattlefield, body: FieldBody, point: FieldPoint): FieldPoint {
    const { region } = groundFor(field, body.radius);
    const own = cellAt(field, body.pos_x, body.pos_y);
    const home = own >= 0 ? region[own] : -1;
    const wanted = cellAt(field, point.x, point.y);
    if (home === -1 || (wanted >= 0 && region[wanted] === home)) return point;
    let best = -1;
    let bestDistance = Infinity;
    for (let index = 0; index < region.length; index++) {
        if (region[index] !== home) continue;
        const centre = centreOf(field, index);
        const dx = centre.x - point.x;
        const dy = centre.y - point.y;
        const distance = dx * dx + dy * dy;
        if (distance < bestDistance) { bestDistance = distance; best = index; }
    }
    return best >= 0 ? centreOf(field, best) : point;
}

/** Walking cost from every cell to `goal`. One map serves everyone of that size heading there. */
function routeTo(field: CompiledBattlefield, radius: number, goal: number): Int32Array {
    const key = `${radius}|${goal}`;
    const known = field.routes.get(key);
    if (known) return known;
    const { region } = groundFor(field, radius);
    const cost = new Int32Array(region.length).fill(UNREACHED);
    // Dial's buckets: costs are small integers, so no heap (and no tie order) is needed.
    const buckets: number[][] = [[goal]];
    cost[goal] = 0;
    for (let at = 0; at < buckets.length; at++) {
        for (const from of buckets[at] || []) {
            if (cost[from] !== at) continue;
            forEachStep(field, region, from, (to, step) => {
                const total = at + step;
                if (total < cost[to]) { cost[to] = total; (buckets[total] || (buckets[total] = [])).push(to); }
            });
        }
    }
    if (field.routes.size >= MAX_CACHED_ROUTES) field.routes.delete(field.routes.keys().next().value as string);
    field.routes.set(key, cost);
    return cost;
}

/** Can a body of this size walk straight from one point to the other? */
export function clearWalk(field: CompiledBattlefield, radius: number, from: FieldPoint, to: FieldPoint): boolean {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const steps = Math.ceil(Math.sqrt(dx * dx + dy * dy) / (field.cell / 4));
    for (let i = 1; i <= steps; i++) if (!canStandAt(field, radius, from.x + (dx * i) / steps, from.y + (dy * i) / steps)) return false;
    return true;
}

/** Is there no solid cell on the straight line between two points? Bodies do not stop shots. */
export function clearShot(field: CompiledBattlefield, from: FieldPoint, to: FieldPoint): boolean {
    if (!field.opaque) return true;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const steps = Math.ceil(Math.sqrt(dx * dx + dy * dy) / (field.cell / 4));
    for (let i = 1; i < steps; i++) {
        const index = cellAt(field, from.x + (dx * i) / steps, from.y + (dy * i) / steps);
        if (index >= 0 && field.opaque[index]) return false;
    }
    return true;
}

/** The point to walk towards this tick: straight at the goal when nothing is in the way, else the next cell of the route. */
export function nextWaypoint(field: CompiledBattlefield, body: FieldBody, wanted: FieldPoint): FieldPoint {
    const goal = reachablePoint(field, body, wanted);
    const here = { x: body.pos_x, y: body.pos_y };
    if (clearWalk(field, body.radius, here, goal)) return goal;
    const from = cellAt(field, here.x, here.y);
    const to = cellAt(field, goal.x, goal.y);
    if (from < 0 || to < 0 || from === to) return goal;
    const cost = routeTo(field, body.radius, to);
    let best = from;
    let bestTotal = UNREACHED;
    forEachStep(field, groundFor(field, body.radius).region, from, (next, step) => {
        if (cost[next] === UNREACHED) return;
        const total = cost[next] + step;
        if (total < bestTotal) { bestTotal = total; best = next; }
    });
    return best === from ? here : centreOf(field, best);
}

/** Moves a body as far towards (x, y) as the ground allows, sliding along what stops it. */
export function placeOnGround(field: CompiledBattlefield, body: FieldBody, x: number, y: number): void {
    const nx = f(x);
    const ny = f(y);
    if (canStandAt(field, body.radius, nx, ny)) { body.pos_x = nx; body.pos_y = ny; return; }
    if (canStandAt(field, body.radius, nx, body.pos_y)) { body.pos_x = nx; return; }
    if (canStandAt(field, body.radius, body.pos_x, ny)) body.pos_y = ny;
}

export interface ContactBody extends FieldBody {
    /**
     * How firmly it stands: 0 walking, 1 paused, 2 told to stand here, 3 built into the
     * ground. The firmer of two enemies keeps its place unless the other is much heavier;
     * nothing and nobody moves a 3.
     */
    footing: 0 | 1 | 2 | 3;
    /** Walking under a move order: friends let it through instead of blocking it. */
    travelling: boolean;
    /** Light-footed and on the move: slips between enemies too. */
    slipping?: boolean;
    /** People keeping formation give way to their leader, or their places, which go where it goes, would push it along: `follows` one's `leads`. */
    leads?: string;
    follows?: string;
}

/**
 * Pushes overlapping bodies apart. Contacts with a unit standing its ground are
 * settled last, so pressure from behind cannot squeeze a body past a held line.
 */
export function separateBodies(field: CompiledBattlefield, bodies: readonly ContactBody[]): void {
    const mass = (body: ContactBody) => body.radius * body.radius;
    const holds = (body: ContactBody, against: ContactBody) =>
        body.footing > against.footing && (body.footing === 3
            || (body.team !== against.team && mass(against) < mass(body) * BATTLEFIELD_TUNING.shoveMassRatio));
    for (let pass = 0; pass <= CONTACT_PASSES; pass++) {
        const last = pass === CONTACT_PASSES;
        for (let i = 0; i < bodies.length; i++) {
            const a = bodies[i];
            for (let j = i + 1; j < bodies.length; j++) {
                const b = bodies[j];
                const need = a.radius + b.radius;
                const dx = b.pos_x - a.pos_x;
                if (dx >= need || dx <= -need) continue;
                const dy = b.pos_y - a.pos_y;
                if (dy >= need || dy <= -need) continue;
                const squared = dx * dx + dy * dy;
                if (squared >= need * need) continue;
                if (a.team === b.team && (a.travelling || b.travelling)) continue;
                if (a.team !== b.team && (a.slipping || b.slipping)) continue;
                if ((a.follows !== undefined && a.follows === b.leads) || (b.follows !== undefined && b.follows === a.leads)) continue;
                const aHolds = holds(a, b);
                const bHolds = holds(b, a);
                if (last && aHolds === bHolds) continue;
                const distance = Math.sqrt(squared);
                // Exactly stacked bodies have no direction; the earlier one goes west.
                const ux = distance > 0 ? dx / distance : 1;
                const uy = distance > 0 ? dy / distance : 0;
                const overlap = need - distance;
                const total = mass(a) + mass(b);
                const shareA = aHolds === bHolds ? mass(b) / total : aHolds ? 0 : 1;
                if (shareA > 0) placeOnGround(field, a, a.pos_x - ux * overlap * shareA, a.pos_y - uy * overlap * shareA);
                if (shareA < 1) placeOnGround(field, b, b.pos_x + ux * overlap * (1 - shareA), b.pos_y + uy * overlap * (1 - shareA));
            }
        }
    }
}

/** The point of an object's edge (or inside) nearest to `from`. */
export function nearestPointOn(object: FieldObject, from: FieldPoint): FieldPoint {
    return {
        x: Math.min(object.x + object.hw, Math.max(object.x - object.hw, from.x)),
        y: Math.min(object.y + object.hh, Math.max(object.y - object.hh, from.y)),
    };
}

/** Is `from` within the front arc of a body facing (faceX, faceY)? Facing need not be normalized. */
export function isInFront(body: FieldBody, faceX: number, faceY: number, from: FieldBody): boolean {
    const dx = from.pos_x - body.pos_x;
    const dy = from.pos_y - body.pos_y;
    const length = Math.sqrt(dx * dx + dy * dy) * Math.sqrt(faceX * faceX + faceY * faceY);
    return length === 0 || (dx * faceX + dy * faceY) / length >= BATTLEFIELD_TUNING.frontArcCos;
}
