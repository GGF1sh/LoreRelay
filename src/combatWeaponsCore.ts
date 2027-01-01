/**
 * Mounted weapons for battles on a field: firing arcs, traverse, minimum range,
 * shells that take time to land, and blasts that weaken towards their edge.
 *
 * Part of docs/RTS_BATTLE_DESIGN.md §6. A unit may carry several, and each looks for
 * its own target and turns on its own, so a turret keeps firing while its carrier moves.
 *
 * Pure. Angles are kept as direction vectors and turned with a fixed polynomial,
 * because Math.sin and friends may differ between machines in the last digit.
 */

import { FieldPoint } from './combatBattlefieldCore';

export const MAX_WEAPONS_PER_UNIT = 12;

/** Ranges are measured from the carrier's edge to the target's edge, like attack_range on a field. */
export interface WeaponMount {
    id: string;
    damage: number;
    range: number;
    /** Too close to hit inside this. Default 0. */
    minRange?: number;
    cooldownSeconds: number;
    /** Where the mount points on the carrier: 0 ahead, 90 right, 180 astern. Default 0. */
    mountDegrees?: number;
    /** Whole width of the firing arc around the mount direction. Default 360. */
    arcDegrees?: number;
    /** Bolted on: always strikes straight along the mount, at whoever is in the arc. */
    fixed?: boolean;
    /** Traverse per second. Default: turns at once. */
    turnDegrees?: number;
    /** Time in the air. Default 0: hits at once. */
    flightSeconds?: number;
    /** Everyone within this of the point of impact is hit, friend or foe, the firer included. Needed with flightSeconds. */
    blastRadius?: number;
    /** Share of the damage left at the very edge of the blast. Default 0.25. */
    blastEdge?: number;
    /** Lobbed over walls. Otherwise solid ground (`#`) in between stops the shot. */
    arcing?: boolean;
    /** Swings through a fan this wide (360: all around), out to `range`, at every enemy in it. */
    sweepDegrees?: number;
    /** Shown before a sweep lands. The unit stands still meanwhile; its death, or being knocked back, calls the sweep off. */
    windupSeconds?: number;
    /** Never used on its own, only by fire_at. */
    manual?: boolean;
    /** Id of the carrier's part it belongs to: silent once that breaks (combatPartsCore). */
    part?: string;
    /** How far a hit throws people back. Default 0. */
    knockback?: number;
}

/** A fan: `dirX`, `dirY` is the unit vector down its middle. */
export interface Fan { dirX: number; dirY: number; degrees: number; }

/** What a weapon remembers between ticks. `aim` is relative to the carrier: x ahead, y to the right. */
export interface WeaponState { timer: number; aimX: number; aimY: number; }

/** An attack already decided: its place and moment are fixed, so it can be shown and dodged. */
export interface PendingBlast {
    unit: string;
    weapon: string;
    fromX: number;
    fromY: number;
    x: number;
    y: number;
    radius: number;
    edge: number;
    damage: number;
    startTick: number;
    impactTick: number;
    /** Set for a sweep: only this part of the circle, and only the other side, is hit. */
    fan?: Fan;
    knockback?: number;
}

export class WeaponError extends Error {
    constructor(detail: string) {
        super(`INVALID_WEAPON: ${detail}`);
        this.name = 'WeaponError';
    }
}

const f = Math.fround;
const HALF_TURN = 3.141592653589793;

/** Direction at `degrees` clockwise from ahead, as (ahead, right). Only + - * /, so identical everywhere. */
export function directionAt(degrees: number): FieldPoint {
    const turn = degrees - 360 * Math.floor((degrees + 180) / 360);
    const a = (turn * HALF_TURN) / 180;
    let cos = 1;
    let sin = a;
    let c = 1;
    let s = a;
    for (let n = 1; n <= 12; n++) {
        c = (-c * a * a) / ((2 * n - 1) * (2 * n));
        s = (-s * a * a) / ((2 * n) * (2 * n + 1));
        cos += c;
        sin += s;
    }
    return { x: f(cos), y: f(sin) };
}

const OPTIONAL_BOUNDS: ReadonlyArray<readonly [keyof WeaponMount, number, number]> = [
    ['minRange', 0, 1e4], ['mountDegrees', -360, 360], ['arcDegrees', 1, 360], ['turnDegrees', 1, 36_000],
    ['flightSeconds', 0, 30], ['blastRadius', 0, 1e3], ['blastEdge', 0, 1],
    ['sweepDegrees', 1, 360], ['windupSeconds', 0, 30], ['knockback', 0, 1e3],
];

export function validateWeapons(raw: unknown, unit: string): void {
    if (raw === undefined) return;
    if (!Array.isArray(raw) || raw.length > MAX_WEAPONS_PER_UNIT) throw new WeaponError(`${unit}: list`);
    const seen = new Set<unknown>();
    for (const weapon of raw as WeaponMount[]) {
        const bad = (what: string) => new WeaponError(`${unit}.${String(weapon?.id)}: ${what}`);
        if (!weapon || typeof weapon !== 'object' || typeof weapon.id !== 'string' || !weapon.id || seen.has(weapon.id)) throw bad('id');
        seen.add(weapon.id);
        for (const key of ['damage', 'range', 'cooldownSeconds'] as const) if (!Number.isFinite(weapon[key]) || weapon[key] <= 0) throw bad(key);
        for (const [key, min, max] of OPTIONAL_BOUNDS) {
            const value = weapon[key];
            if (value !== undefined && !(typeof value === 'number' && value >= min && value <= max)) throw bad(key);
        }
        if ((weapon.minRange ?? 0) >= weapon.range) throw bad('minRange');
        if ((weapon.flightSeconds ?? 0) > 0 && !((weapon.blastRadius ?? 0) > 0)) throw bad('blastRadius');
        if (weapon.sweepDegrees !== undefined ? weapon.flightSeconds !== undefined || weapon.blastRadius !== undefined : (weapon.windupSeconds ?? 0) > 0) throw bad('sweepDegrees');
    }
}

/** World direction to the carrier's frame. `face` need not be normalized. */
export function toCarrier(face: FieldPoint, world: FieldPoint): FieldPoint {
    const length = Math.sqrt((face.x * face.x + face.y * face.y) * (world.x * world.x + world.y * world.y));
    if (length === 0) return { x: 1, y: 0 };
    return { x: f((world.x * face.x + world.y * face.y) / length), y: f((world.y * face.x - world.x * face.y) / length) };
}

/** Carrier's frame to a world direction of length 1. */
export function toWorld(face: FieldPoint, local: FieldPoint): FieldPoint {
    const length = Math.sqrt(face.x * face.x + face.y * face.y) || 1;
    return { x: f((face.x * local.x - face.y * local.y) / length), y: f((face.y * local.x + face.x * local.y) / length) };
}

/** Can the mount point that way at all? `wanted` is a unit vector in the carrier's frame. */
export function withinArc(weapon: WeaponMount, wanted: FieldPoint): boolean {
    const arc = weapon.arcDegrees ?? 360;
    if (arc >= 360) return true;
    const mount = directionAt(weapon.mountDegrees ?? 0);
    return wanted.x * mount.x + wanted.y * mount.y >= directionAt(arc / 2).x;
}

/** One tick of traverse from `aim` towards `wanted`. Never swings through the part the arc leaves out. */
export function traverse(weapon: WeaponMount, aim: FieldPoint, wanted: FieldPoint, seconds: number): FieldPoint {
    const degrees = weapon.turnDegrees === undefined ? 180 : weapon.turnDegrees * seconds;
    if (degrees >= 180) return wanted;
    const step = directionAt(degrees);
    const cross = (a: FieldPoint, b: FieldPoint) => a.x * b.y - a.y * b.x;
    let side = cross(aim, wanted) < 0 ? -1 : 1;
    let blockedWay = false;
    if ((weapon.arcDegrees ?? 360) < 360) {
        const mount = directionAt(weapon.mountDegrees ?? 0);
        const astern = { x: -mount.x, y: -mount.y };
        blockedWay = side * cross(aim, astern) > 0 && side * cross(astern, wanted) > 0;
        if (blockedWay) side = -side;
    }
    if (!blockedWay && aim.x * wanted.x + aim.y * wanted.y >= step.x) return wanted;
    const x = aim.x * step.x - side * aim.y * step.y;
    const y = aim.y * step.x + side * aim.x * step.y;
    const length = Math.sqrt(x * x + y * y);
    return { x: f(x / length), y: f(y / length) };
}

/** Share of a blast's damage that reaches a body whose edge is `gap` from the centre; 0 means untouched. */
export function blastShare(radius: number, edge: number, gap: number): number {
    if (gap > radius) return 0;
    return 1 - (1 - edge) * (Math.max(0, gap) / radius);
}

/** Does a body at `at` touch the circle, or the fan cut from it? What is drawn and what is hit both come from here. */
export function touchesBlast(blast: Pick<PendingBlast, 'x' | 'y' | 'radius' | 'fan'>, at: FieldPoint, bodyRadius: number): boolean {
    const dx = at.x - blast.x;
    const dy = at.y - blast.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance - bodyRadius > blast.radius) return false;
    const { fan } = blast;
    if (!fan || fan.degrees >= 360 || distance <= bodyRadius) return true;
    const half = directionAt(fan.degrees / 2);
    const ahead = dx * fan.dirX + dy * fan.dirY;
    const aside = Math.abs(dy * fan.dirX - dx * fan.dirY);
    if (ahead >= half.x * distance) return true;
    // Outside the edge line, but the body may still overlap it.
    return ahead * half.x + aside * half.y > 0 && aside * half.x - ahead * half.y <= bodyRadius;
}

/** Shortest way out for a body inside: a unit vector, or null when it stands on the very centre of a circle. */
export function wayOut(blast: Pick<PendingBlast, 'x' | 'y' | 'radius' | 'fan'>, at: FieldPoint, bodyRadius: number): FieldPoint | null {
    const dx = at.x - blast.x;
    const dy = at.y - blast.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const { fan } = blast;
    if (fan && fan.degrees < 360) {
        const half = directionAt(fan.degrees / 2);
        const right = dy * fan.dirX - dx * fan.dirY;
        const side = right < 0 ? -1 : 1;
        const ahead = dx * fan.dirX + dy * fan.dirY;
        const acrossEdge = bodyRadius - (Math.abs(right) * half.x - ahead * half.y);
        // Straight across the nearer edge of the fan, if that edge lies beside the body at all.
        const beside = ahead * half.x + Math.abs(right) * half.y >= 0;
        if (distance === 0 || (beside && acrossEdge < blast.radius + bodyRadius - distance)) {
            return toWorld({ x: fan.dirX, y: fan.dirY }, { x: -half.y, y: side * half.x });
        }
    }
    return distance > 0 ? { x: dx / distance, y: dy / distance } : null;
}

export function restingWeapon(weapon: WeaponMount): WeaponState {
    const mount = directionAt(weapon.mountDegrees ?? 0);
    return { timer: 0, aimX: mount.x, aimY: mount.y };
}
