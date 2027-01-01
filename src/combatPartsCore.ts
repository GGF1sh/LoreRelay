/**
 * Big bodies made of parts: which part a blow lands on depends on where it comes
 * from, and a broken part stops doing its job (docs/RTS_BATTLE_DESIGN.md §6.14).
 * Also carries parts to and from the modules of a story vehicle (vehicleCore).
 *
 * Pure; the numbers are provisional (仮決め).
 */

import { FieldPoint } from './combatBattlefieldCore';
import { directionAt } from './combatWeaponsCore';
import type { VehicleModule, VehicleModuleCondition } from './vehicleCore';

export type PartRole = 'armor' | 'drive' | 'engine' | 'turret';

export interface UnitPart {
    /** A weapon that names it as its `part` falls silent when it breaks. */
    id: string;
    role: PartRole;
    /** Side of the body it is on: 0 ahead, 90 right, 180 astern. Default 0. */
    mountDegrees?: number;
    /** Blows from within this whole width around that side land on it. Default 360. */
    arcDegrees?: number;
    hp: number;
    maxHp: number;
    /** Out of reach of hand weapons: only shots land on it, and those before anything else. */
    high?: boolean;
}

export const PART_TUNING = {
    /** Share of a blow that still reaches the body through a part that holds. A broken one lets all of it through. */
    through: { armor: 0.08, drive: 0.35, engine: 0.8, turret: 0.15 } satisfies Record<PartRole, number>,
    /** With a broken engine everything turns this much slower. */
    limpingTurn: 0.45,
} as const;

export const MAX_PARTS_PER_UNIT = 12;
const ROLES: ReadonlySet<unknown> = new Set(['armor', 'drive', 'engine', 'turret']);

export function partsProblem(raw: unknown): string | null {
    if (raw === undefined) return null;
    if (!Array.isArray(raw) || raw.length > MAX_PARTS_PER_UNIT) return 'list';
    const seen = new Set<unknown>();
    for (const part of raw as UnitPart[]) {
        if (!part || typeof part !== 'object' || typeof part.id !== 'string' || !part.id || seen.has(part.id)) return 'id';
        seen.add(part.id);
        if (!ROLES.has(part.role)) return `${part.id}: role`;
        if (!(part.maxHp > 0 && Number.isFinite(part.maxHp) && part.hp >= 0 && part.hp <= part.maxHp)) return `${part.id}: hp`;
        for (const [value, min, max] of [[part.mountDegrees, -360, 360], [part.arcDegrees, 1, 360]] as const) {
            if (value !== undefined && !(value >= min && value <= max)) return `${part.id}: degrees`;
        }
    }
    return null;
}

/** The part a blow lands on. `from` is the direction it comes from in the body's frame, length 1. Null: the bare body. */
export function struckPart(parts: readonly UnitPart[], left: Readonly<Record<string, number>>, from: FieldPoint, shot: boolean): UnitPart | null {
    const faces = (part: UnitPart): boolean => {
        const arc = part.arcDegrees ?? 360;
        if (arc >= 360) return true;
        const mount = directionAt(part.mountDegrees ?? 0);
        return from.x * mount.x + from.y * mount.y >= directionAt(arc / 2).x;
    };
    if (shot) {
        const high = parts.find(part => part.high && left[part.id] > 0 && faces(part));
        if (high) return high;
    }
    return parts.find(part => !part.high && left[part.id] > 0 && faces(part)) ?? null;
}

/** Share of its speed left: every broken drive takes an equal part of it. */
export function driveLeft(parts: readonly UnitPart[], left: Readonly<Record<string, number>>): number {
    const drives = parts.filter(part => part.role === 'drive');
    return drives.length ? drives.filter(part => left[part.id] > 0).length / drives.length : 1;
}

export function turnLeft(parts: readonly UnitPart[], left: Readonly<Record<string, number>>): number {
    return parts.some(part => part.role === 'engine') && !parts.some(part => part.role === 'engine' && left[part.id] > 0) ? PART_TUNING.limpingTurn : 1;
}

const SHARE_LEFT: Record<VehicleModuleCondition, number> = { ok: 1, worn: 0.75, damaged: 0.4, disabled: 0 };

export function conditionOf(hp: number, maxHp: number): VehicleModuleCondition {
    const share = hp / maxHp;
    return share <= 0 ? 'disabled' : share <= 0.4 ? 'damaged' : share <= 0.75 ? 'worn' : 'ok';
}

/** Blueprint parts in the state a story vehicle's modules are in. Keys of `moduleOf` are part ids, values module ids. */
export function partsFromModules(blueprint: readonly UnitPart[], modules: readonly VehicleModule[], moduleOf: Readonly<Record<string, string>>): UnitPart[] {
    return blueprint.map(part => {
        const carried = modules.find(module => module.id === moduleOf[part.id]);
        return carried ? { ...part, hp: Math.round(part.maxHp * SHARE_LEFT[carried.condition ?? 'ok']) } : { ...part };
    });
}

/** The modules after the battle. Several parts on one module: the worst counts. Never better than before. */
export function modulesAfterBattle(modules: readonly VehicleModule[], parts: readonly UnitPart[], left: Readonly<Record<string, number>>, moduleOf: Readonly<Record<string, string>>): VehicleModule[] {
    return modules.map(module => {
        const own = parts.filter(part => moduleOf[part.id] === module.id);
        if (!own.length) return { ...module };
        const before = SHARE_LEFT[module.condition ?? 'ok'];
        const worst = own.map(part => conditionOf(left[part.id] ?? part.hp, part.maxHp)).reduce((a, b) => (SHARE_LEFT[b] < SHARE_LEFT[a] ? b : a));
        return SHARE_LEFT[worst] < before ? { ...module, condition: worst } : { ...module };
    });
}
