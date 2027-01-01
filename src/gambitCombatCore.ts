import { createHash } from 'node:crypto';
import { AbilityDefinition, StatusDefinition } from './combatAbilityTypes';
import { advanceMechanicsState, canAct, canMove, ENGAGEMENT_OVERFLOW_MULTIPLIER, engagementSlotsFor, falloffAtIndex, MechanicsCombatant, MechanicsReceipt, resolveMechanics } from './combatMechanicsResolver';
import { CombatSelectableMode, combatModeAllowsTacticalOrder, isCombatSelectableMode } from './combatModeContract';
import { stableSerialize } from './determinismSpineCore';
import {
    CommandInputEvent, CommandInputLog, CommandPoint, RtsCommand, RtsStance,
    emptyCommandInputLog, normalizeCommandInputLog,
} from './combatRtsCommandInputCore';
import {
    BATTLEFIELD_TUNING, BattlefieldError, BattlefieldV1, CompiledBattlefield, ContactBody, FieldObject, FieldPoint, FieldTower,
    canStandAt, clearShot, clearWalk, compileBattlefield, isInFront, nearestPointOn, nextWaypoint, placeOnGround, reachablePoint, separateBodies,
} from './combatBattlefieldCore';
import {
    Fan, PendingBlast, WeaponMount, WeaponState,
    blastShare, directionAt, restingWeapon, toCarrier, touchesBlast, toWorld, traverse, validateWeapons, wayOut, withinArc,
} from './combatWeaponsCore';
import { hasteUnder, shiftMorale, strengthUnder } from './combatMoraleCore';
import { driveLeft, PART_TUNING, partsProblem, struckPart, turnLeft, UnitPart } from './combatPartsCore';
import { closeRanks, Formation, FORMATION_TUNING, FORMATIONS, formationSeats, FormationState, relief, Seated, seatAll, tradeSeats } from './combatFormationCore';
import { freeSlot, SQUAD_TUNING, squadOffset, SquadPlace } from './combatSquadCore';
import { pointsBack, Recovery, restTells, validateRecovery } from './combatRecoveryCore';
import { Cast, pickTarget, Skill, SkillEvent, Tactic, tacticsProblem, TacticView } from './combatTacticsCore';
import { SiegeGauge, stepSiege, validateSiegeGauge } from './combatSiegeCore';

export type CombatMode = 'legacy_gambit' | 'mechanics_v1';

export interface CombatVector2 {
    x: number;
    y: number;
}

export interface CombatUnitState {
    name: string;
    role: string;
    team: number; // 0 for ally, 1 for enemy
    max_hp: number;
    hp: number;
    attack: number;
    defense: number;
    heal_power: number;
    move_speed: number;
    /** Between centres; between body edges when the battle has a `field`. */
    attack_range: number;
    attack_cooldown: number;
    radius: number;
    pos_x: number;
    pos_y: number;
    gambits?: any[];
    normalAttackAbility?: AbilityDefinition;
    healAbility?: AbilityDefinition;
    mechanics?: MechanicsCombatant;
    /**
     * Only read when the battle has a `field`: multiplier (0-1) on damage taken
     * from the front, e.g. 0.4 for a shield bearer. Absent means no guard.
     */
    frontGuard?: number;
    /** Only set when the battle has a `field`: where the unit faces (not normalized). */
    face_x?: number;
    face_y?: number;
    /** Only read when the battle has a `field`: weapons that aim and fire by themselves, besides attack_range / attack. */
    weapons?: WeaponMount[];
    /** Only read when the battle has a `field`: enemies cannot body-block it while it moves. */
    lightFooted?: boolean;
    /** Only read when the battle has a `field`: foes that `presses` fill this instead of striking. */
    siege?: SiegeGauge;
    /** One of a crowd: standing close to an enemy with a `siege` gauge is its whole attack. */
    presses?: boolean;
    /** Whose squad it starts in, and goes back to when that leader's gambits call. Only read when the battle has a `field`. */
    leader?: string;
    /** The shape its squad starts in. Default: loosely around it. Only read when the battle has a `field`. */
    formation?: Formation;
    /** Leading people: where it stood last tick, and the tick of its last step. Replaced whole. */
    _stride?: { x: number; y: number; tick: number };
    /** The shape its squad keeps now. Replaced whole. */
    _formation?: FormationState;
    /** A big body in parts. Only read when the battle has a `field`. */
    parts?: UnitPart[];
    /** What is left of each part, by id. */
    _parts?: Record<string, number>;
    /** Turns no faster than this per second, and only moves the way it faces. Default: turns at once. */
    turnDegrees?: number;
    /** Rank and file: a leader short of people may call it in. Only read when the battle has a `field`. */
    enlists?: boolean;
    /** An officer: how far morale swings when it falls, 0 to 1. Only read when the battle has a `field`. */
    officer?: number;
    /** The way it chose out of the warning it is dodging, kept until that one is over. */
    /** The tower a breaker has set out for. */
    _razing?: string;
    _evade?: { unit: string; startTick: number; x: number; y: number };
    /** Gets strength back in the field, and lets its squad rest and share spoils. Only read when the battle has a `field`. */
    recovery?: Recovery;
    /** Ticks out of the fighting. */
    _quiet?: number;
    /** How full the siege gauge is, 0 to 1. */
    _siege?: number;
    /** Breaking out of a crowd: goes on until the gauge is well down, so it does not turn back at the brink. */
    _breaking?: boolean;
    /** One entry per weapon, replaced whole each tick. */
    _weapons?: WeaponState[];
    /** Only read when the battle has a `field`. */
    skills?: Skill[];
    /** "Whom, then what", in order. Takes the place of `gambits`, which then only says who minds warnings. */
    tactics?: Tactic[];
    /** Which line of `tactics` it follows now; -1 for none. */
    _tactic?: number;
    _cast?: Cast;
    /** Tick from which each skill may be used again. Replaced whole. */
    _ready?: Record<string, number>;
    /** Goes for this one until the tick. */
    _taunt?: { by: string; until: number };

    // internal state
    _cooldown_timer: number;
    _dead: boolean;
    _last_action: string;
}

export interface BattleSpec {
    activePreset: string;
    deltaSeconds: number;
    /**
     * Overrides deltaSeconds for `delta` when truthy (1/fixedFps). Already read
     * informally before COMBAT-RTS-TICK-RATE-AND-ZERO-TICK-FIXED-001; declared
     * formally now so effectiveBattleTickRate can share its exact basis without
     * a cast. This does not change createCombatStepContext's existing delta
     * computation, which still keys off truthiness, not integer-ness.
     */
    fixedFps?: number;
    viewport: { width: number; height: number };
    participantOrder: string[];
    initialState: {
        units: {
            allies: any[];
            enemies: any[];
        };
    };
    combatMode?: CombatMode;
    mechanics?: { statuses: StatusDefinition[] };
    /**
     * Raw RTS command log, pre-normalization — see combatRtsCommandInputCore.
     *
     * Normalized once by createCombatStepContext (COMBAT-RTS-ORDER-SLOT-STOP-
     * RESUME-001, PR3 of docs/COMBAT_RTS_COMMAND_SPINE_DESIGN.md). Absent, or
     * present but failing normalizeCommandInputLog, both collapse to an empty
     * log — resolveCombat's signature has no channel to report a malformed
     * log, and an absent/empty log must behave exactly like today's fully
     * automatic battle either way.
     */
    command?: unknown;
    /**
     * Gates RTS command acceptance (see combatModeContract). Defaults to
     * 'command' when absent or unrecognized — existing callers never set this
     * and never populate `command` either, so the default has no observable
     * effect on them. `direct_action` (companion-unit commands) and
     * `spectator` (all commands rejected) are also valid.
     */
    selectableMode?: CombatSelectableMode;
    /**
     * Terrain. With it, units walk around what they cannot cross, take up room,
     * and have a front (see combatBattlefieldCore). Absent, none of that applies and the
     * battle is byte-identical to one from before this field existed. Malformed
     * ground, or a unit that starts where it cannot stand, throws a
     * BattlefieldError when the step context is created.
     */
    field?: BattlefieldV1;
}

export interface CombatEvent {
    tick: number;
    unit?: string;
    team?: number;
    [key: string]: any;
}

export interface CombatExpectedOutput {
    evaluations: CombatEvent[];
    decisions: CombatEvent[];
    attacks: CombatEvent[];
    heals: CombatEvent[];
    deaths: CombatEvent[];
    focusChanges: CombatEvent[];
    mechanicsReceipts?: Array<CombatEvent & { receipt: MechanicsReceipt }>;
    /**
     * Present only when spec.command normalized to a non-empty log — omitted
     * entirely otherwise, which is what keeps the golden master byte-identical
     * for every battle that never issues a command.
     */
    commandReceipts?: CommandReceipt[];
    /** Blows on field objects. Present only when the field has objects. */
    objectHits?: ObjectHitEvent[];
    /** Present only when somebody carries weapons. */
    shots?: ShotEvent[];
    blasts?: BlastEvent[];
    /** Present only when somebody used one. */
    skills?: SkillEvent[];
    finalState: {
        /** Units whose wave had not come when the battle ended are left out. */
        units: { name: string; hp: number; pos_x: number; pos_y: number }[];
        /** Remaining hp of field objects. Present only when the field has objects. */
        objects?: Record<string, number>;
    };
    outcome: string;
    /**
     * Stable JSON bytes of this result (every field above, exactly as
     * returned — never including outputBytes/replayHash themselves) — see
     * stableCombatOutputBytes. Present under the same condition as
     * replayHash; see that field's doc comment.
     */
    outputBytes?: string;
    /**
     * SHA-256 hex digest of outputBytes (COMBAT-RTS-REPLAY-HASH-
     * DETERMINISM-001, PR7 of docs/COMBAT_RTS_COMMAND_SPINE_DESIGN.md §6).
     * Mirrors the existing direct-mode contract (combatDirectHeadlessCore.ts's
     * own replayHash: same algorithm, same "hash of stably serialized output"
     * shape) rather than inventing a second convention.
     *
     * Present if and only if `ctx.commandLog.events.length > 0` — the exact
     * same condition already gating commandReceipts's presence, reused
     * verbatim rather than derived in parallel. This means: with spec.command
     * absent, an explicit empty log, or a log that fails normalization (all
     * three already collapse to an empty ctx.commandLog), replayHash and
     * outputBytes are both omitted entirely — the result has exactly the
     * same key set it had before this field existed, preserving Golden
     * Master byte-identity and the absent/empty compatibility contract (§8)
     * with no special-casing beyond reusing the existing gate.
     */
    replayHash?: string;
}

/**
 * Stable JSON bytes for a CombatExpectedOutput-shaped payload (used for
 * replayHash). Delegates to determinismSpineCore's stableSerialize — a
 * recursive, key-sorted structural serializer — rather than a plain JSON
 * round-trip.
 *
 * A plain `JSON.stringify(JSON.parse(JSON.stringify(payload)))` (this
 * function's original implementation) preserves whatever key insertion
 * order the payload happens to have; it does not canonicalize it. That is
 * harmless for THIS runtime's own output, since every CombatExpectedOutput
 * field is built the same way on every call — but it does not hold as a
 * general guarantee, and this contract is documented as reproducible by
 * another runtime (design §6.1): a differently-ordered but semantically
 * identical reconstruction of the same payload must still hash identically
 * (Codex review on PR #38). stableSerialize sorts every object's keys
 * recursively before serializing, so the result is independent of
 * insertion order in the strong, cross-runtime sense the contract actually
 * requires, not merely "happens to be stable for this codebase's own
 * construction order."
 */
export function stableCombatOutputBytes(payload: unknown): string {
    return stableSerialize(payload);
}

/**
 * A unit's currently active RTS order. Null/absent means gambits control the
 * unit. See docs/COMBAT_RTS_COMMAND_SPINE_DESIGN.md §3.
 *
 * `move_to` / `attack_target` / `attack_move` are accepted and installed here
 * exactly like `stop`, which is what suppresses gambit evaluation for that
 * unit; their movement/attack execution (arrival, engagement, completion) is
 * implemented in `stepCombat`'s RTS order execution block (PR4 for move_to /
 * attack_target, PR5 for attack_move). `stop` alone still just idles — it is
 * the only one of the four with no execution of its own.
 */
export interface ActiveOrder {
    command: RtsCommand;
    point?: CommandPoint;
    targetId?: string;
    /** Tick the order was accepted on. */
    issuedTick: number;
    /** attack_move only: true while an in-range enemy is selected for combat and movement is paused; false while resuming/moving. */
    engaging?: boolean;
}

/** Where a unit was told to stand. Its gambits keep running, within the stance's distance of this point. */
export interface UnitPost {
    x: number;
    y: number;
    stance: RtsStance;
    /** Set while it follows someone: the post walks along. */
    squad?: SquadPlace;
}

/** One blow on a field object; `hp` is what is left of it. */
export interface ObjectHitEvent {
    tick: number;
    unit: string;
    object: string;
    damage: number;
    hp: number;
}

/** A mounted weapon went off. `impactTick` is later than `tick` when the shell is still in the air. */
export interface ShotEvent {
    tick: number;
    unit: string;
    weapon: string;
    fromX: number;
    fromY: number;
    x: number;
    y: number;
    impactTick: number;
}

export interface BlastEvent {
    tick: number;
    unit: string;
    weapon: string;
    x: number;
    y: number;
    radius: number;
    /** A sweep rather than a blast. */
    fan?: Fan;
}

export type CommandReceiptKind =
    | 'order_accepted' | 'order_rejected' | 'order_started'
    | 'order_completed' | 'order_superseded' | 'order_interrupted' | 'order_timeout';

/**
 * `unit_not_found` / `unit_dead` / `not_your_team` / `mode_forbids_command`
 * come from command acceptance (PR3). `invalid_target` / `target_not_found` /
 * `target_defeated` come from attack_target execution (PR4). `invalid_point`
 * and `unknown_command` are declared for schema-level rejection but are not
 * yet produced by any execution path.
 */
export type CommandRejectReason =
    | 'unit_not_found' | 'unit_dead' | 'not_your_team' | 'mode_forbids_command'
    | 'no_leader'
    | 'invalid_target' | 'target_not_found' | 'target_defeated'
    | 'invalid_point' | 'unknown_command'
    /** fire_at: no weapon that lobs shells can bear on that point from here. */
    | 'cannot_fire_there';

export interface CommandReceipt {
    tick: number;
    unitId: string;
    command: RtsCommand;
    kind: CommandReceiptKind;
    reason?: CommandRejectReason;
    detail?: string;
}

/** After any skill, before the next blow or skill. */
const SKILL_RECOVERY_SECONDS = 0.7;

/** A mounted weapon's blow as an ability, so mechanics_v1 armour and barriers apply to it. */
function weaponHit(id: string, magnitude: number): AbilityDefinition {
    return {
        id, name: id, tier: 'normal',
        delivery: { shape: 'single_target', range: 1, maxTargets: 1, falloff: 1, dodgeable: false, blockedByCover: false, pierces: false },
        effects: [{
            kind: 'damage', vector: 'physical', magnitude, targetRequirement: [],
            penetration: { barrier: 'blocked', armor: 'blocked', requiresBodyContact: false, requiresDamageDealt: false },
        }],
        auto: { cooldown: 0, gambitTags: [] },
        scaleBehavior: { individual: 'full', huge: 'full', squad: 'full', fleet: 'full' },
        counters: [], tags: [],
    };
}

const DEFAULT_GAMBITS: Record<string, any[]> = {
    "Shooter": [
        { "cond": "self_hp_below", "param": 0.3, "action": "flee_to_healer", "factor": 1.3 },
        { "cond": "enemy_too_close", "param": 130.0, "action": "retreat_to_safe", "factor": 1.2 },
        { "cond": "enemy_in_range", "action": "focus_fire" },
        { "cond": "nearest_enemy_exists", "action": "move_to_nearest_enemy" },
    ],
    "Medic": [
        { "cond": "enemy_too_close", "param": 110.0, "action": "retreat_to_safe", "factor": 1.3 },
        { "cond": "self_hp_below", "param": 0.6, "action": "heal_self" },
        { "cond": "ally_hp_below", "param": 0.7, "action": "heal_lowest_hp_ally" },
        { "cond": "enemy_in_range", "action": "attack_nearest" },
        { "cond": "nearest_enemy_exists", "action": "move_to_nearest_enemy" },
    ],
    "Support": [
        { "cond": "self_hp_below", "param": 0.3, "action": "flee_to_healer" },
        { "cond": "enemy_in_range", "action": "focus_fire" },
        { "cond": "nearest_enemy_exists", "action": "move_to_nearest_enemy" },
    ],
    "Scout": [
        { "cond": "self_hp_below", "param": 0.3, "action": "retreat_to_safe" },
        { "cond": "enemy_in_range", "action": "attack_weakest" },
        { "cond": "nearest_enemy_exists", "action": "move_to_nearest_enemy" },
    ],
    "Frontline": [
        { "cond": "backline_threatened", "param": 150.0, "action": "protect_ally" },
        { "cond": "enemy_in_range", "action": "attack_nearest" },
        { "cond": "nearest_enemy_exists", "action": "move_to_nearest_enemy" },
    ]
};

function getGambits(role: string): any[] {
    return DEFAULT_GAMBITS[role] || [
        { "cond": "enemy_in_range", "action": "attack_nearest" },
        { "cond": "nearest_enemy_exists", "action": "move_to_nearest_enemy" }
    ];
}

const f = Math.fround;
/** Who stands on which tower, by unit name. */
export function towerHolders(towers: readonly FieldTower[], roster: readonly CombatUnitState[], hpLeft: Record<string, number> = {}): Map<string, FieldTower> {
    const held = new Map<string, FieldTower>();
    for (const tower of towers) {
        if ((hpLeft[tower.id] ?? 1) <= 0) continue;
        const holder = roster.find(unit => !unit._dead && unit.hp > 0 && !held.has(unit.name) && !unit.weapons?.length && !(unit.heal_power > 0)
            && unit.attack_range > SQUAD_TUNING.archerReach && dist(unit, { pos_x: tower.x, pos_y: tower.y }) <= tower.r);
        if (holder) held.set(holder.name, tower);
    }
    return held;
}

const dist = (u1: any, u2: any) => {
    const dx = f(u2.pos_x - u1.pos_x);
    const dy = f(u2.pos_y - u1.pos_y);
    return f(Math.sqrt(f(f(dx * dx) + f(dy * dy))));
};

// ---------------------------------------------------------------------------
// Deterministic combat state machine
//
// `resolveCombat` used to hold every piece of tick state in closures, so a
// battle could only be run start-to-finish with no way to observe or influence
// it mid-run. The tick body was lifted verbatim into `stepCombat`; the loop now
// lives in `resolveCombat`. Behaviour is unchanged — the Godot golden master
// fixtures are the proof, since they compare every emitted event and every final
// position.
//
// Nothing here reads a clock, a random source, the DOM or the filesystem, so a
// battle is a pure function of its inputs. Player commands are deliberately NOT
// part of this change; see docs/COMBAT_RTS_COMMAND_SPINE_DESIGN.md for the spine
// this extraction unblocks.
// ---------------------------------------------------------------------------

export const COMBAT_TIMEOUT_TICKS = 3600;

/** Events emitted by one tick. Accumulated by the caller; never stored in state. */
export interface CombatStepEvents {
    evaluations: CombatEvent[];
    decisions: CombatEvent[];
    attacks: CombatEvent[];
    heals: CombatEvent[];
    deaths: CombatEvent[];
    focusChanges: CombatEvent[];
    /** Only populated in `mechanics_v1`, matching the existing output contract. */
    mechanicsReceipts: Array<CombatEvent & { receipt: MechanicsReceipt }>;
    /** Always present (possibly empty) at the per-tick level; see CombatExpectedOutput.commandReceipts for the omit-when-empty rule at the whole-battle level. */
    commandReceipts: CommandReceipt[];
    /** Present only when the field has objects. */
    objectHits?: ObjectHitEvent[];
    /** Present only when somebody carries weapons. */
    shots?: ShotEvent[];
    blasts?: BlastEvent[];
    /** Present only when somebody used one. */
    skills?: SkillEvent[];
}

/**
 * Everything that survives a tick boundary. JSON-safe and self-contained, so a
 * battle can be paused, serialized and resumed without re-deriving it from the spec.
 */
export interface CombatState {
    tick: number;
    /** Empty string while the battle is still running. */
    outcome: string;
    units: Record<string, CombatUnitState>;
    /** Populated only in `mechanics_v1`. */
    mechanicsStates: Record<string, MechanicsCombatant>;
    /** Last `cond|action` signature per unit. Drives `evaluations` de-duplication. */
    lastEvals: Record<string, string>;
    /** Current focus target per team. Drives `focusChanges`. */
    focusTarget: Record<number, string>;
    /** Per-unit active RTS order. Absent or null = gambits control the unit. */
    orders: Record<string, ActiveOrder | null>;
    /** Index into ctx.commandLog.events of the next command not yet applied. */
    commandCursor: number;
    /** Posts given so far. Absent until the first take_post / set_stance. */
    posts?: Record<string, UnitPost>;
    /** Remaining hp of field objects by id. Absent when the field has none. */
    objects?: Record<string, number>;
    /** Shells in the air. Absent until the first one. */
    pending?: PendingBlast[];
    /** Points given by fire_at and not yet fired upon. */
    fireOrders?: Record<string, FieldPoint>;
    /** Whose heart is in it, -1 to 1, the allies' being positive. Absent until an officer falls. */
    morale?: number;
}

/** Immutable per-battle configuration derived from the spec. Never mutated. */
export interface CombatStepContext {
    /** Read-only. Only `mechanics.statuses` is consulted during a tick. */
    spec: BattleSpec;
    participantOrder: string[];
    delta: number;
    combatMode: CombatMode;
    battleRect: { x: number; y: number; w: number; h: number };
    timeoutTicks: number;
    /**
     * Normalized once from spec.command (see BattleSpec.command's doc comment
     * for the absent/invalid → empty fallback). Never mutated; the per-tick
     * cursor into it lives on CombatState instead, since it changes every step.
     */
    commandLog: CommandInputLog;
    /** Gates RTS command acceptance. Defaults to 'command' — see BattleSpec.selectableMode. */
    selectableMode: CombatSelectableMode;
    /** Compiled BattleSpec.field. Undefined = open ground, bodies pass through each other. */
    field?: CompiledBattlefield;
    /** Who joins when, from the field's spawns, in participantOrder within a tick. Empty without a field. */
    arrivals: ReadonlyArray<{ atTick: number; name: string; team: number }>;
    /** Somebody carries weapons, and there is a field to use them on. */
    armed: boolean;
}

/** Compiles spec.field and checks that everyone starts on ground that carries them. */
function battlefieldForSpec(spec: BattleSpec): CompiledBattlefield | undefined {
    if (spec.field === undefined) return undefined;
    const field = compileBattlefield(spec.field);
    for (const unit of [...(spec.initialState.units.allies || []), ...(spec.initialState.units.enemies || [])]) {
        if (typeof unit.radius !== 'number' || !Number.isFinite(unit.radius) || unit.radius <= 0) throw new BattlefieldError('INVALID_UNIT_RADIUS', String(unit.name));
        validateWeapons(unit.weapons, String(unit.name));
        validateSiegeGauge(unit.siege, String(unit.name));
        validateRecovery(unit.recovery, String(unit.name));
        const wrongTactic = tacticsProblem(unit.skills, unit.tactics);
        if (wrongTactic) throw new BattlefieldError('INVALID_TACTICS', `${unit.name}: ${wrongTactic}`);
        if (unit.formation !== undefined && !FORMATIONS.includes(unit.formation)) throw new BattlefieldError('INVALID_FORMATION', String(unit.name));
        const wrongPart = partsProblem(unit.parts) ?? (unit.weapons?.some((weapon: WeaponMount) => weapon.part !== undefined && !unit.parts?.some((part: UnitPart) => part.id === weapon.part)) ? 'weapon on no part' : null);
        if (wrongPart) throw new BattlefieldError('INVALID_PARTS', `${unit.name}: ${wrongPart}`);
        if (unit.turnDegrees !== undefined && !(unit.turnDegrees > 0 && unit.turnDegrees <= 36_000)) throw new BattlefieldError('INVALID_TURN', String(unit.name));
        if (unit.officer !== undefined && !(unit.officer >= 0 && unit.officer <= 1)) throw new BattlefieldError('INVALID_OFFICER', String(unit.name));
        if (!canStandAt(field, unit.radius, unit.pos_x, unit.pos_y)) throw new BattlefieldError('UNIT_OFF_GROUND', String(unit.name));
    }
    const { objective } = field;
    const limit = field.timeLimitTicks ?? COMBAT_TIMEOUT_TICKS;
    if (objective.type === 'hold' && objective.untilTick > limit) throw new BattlefieldError('INVALID_FIELD_OBJECTIVE', 'hold outlasts the time limit');
    if (field.spawns.some(spawn => spawn.atTick > limit)) throw new BattlefieldError('INVALID_FIELD_SPAWN', 'after the time limit');
    if (objective.type === 'slay' && !(spec.initialState.units.enemies || []).some(unit => unit.name === objective.unitId)) {
        throw new BattlefieldError('INVALID_FIELD_OBJECTIVE', `no enemy ${objective.unitId}`);
    }
    if (objective.type === 'slay' && objective.keepId !== undefined && !(spec.initialState.units.allies || []).some(unit => unit.name === objective.keepId)) {
        throw new BattlefieldError('INVALID_FIELD_OBJECTIVE', `no ally ${objective.keepId}`);
    }
    return field;
}

function arrivalsForSpec(spec: BattleSpec, field: CompiledBattlefield | undefined): CombatStepContext['arrivals'] {
    const teamOf = new Map<string, number>();
    for (const unit of spec.initialState.units.allies || []) teamOf.set(unit.name, 0);
    for (const unit of spec.initialState.units.enemies || []) teamOf.set(unit.name, 1);
    const arrivals = (field?.spawns || []).flatMap(spawn => spawn.units.map(name => {
        const team = teamOf.get(name);
        const rank = spec.participantOrder.indexOf(name);
        if (team === undefined || rank < 0) throw new BattlefieldError('UNKNOWN_SPAWN_UNIT', name);
        return { atTick: spawn.atTick, name, team, rank };
    }));
    arrivals.sort((a, b) => a.atTick - b.atTick || a.rank - b.rank);
    return arrivals.map(({ atTick, name, team }) => ({ atTick, name, team }));
}

function isPositiveIntegerNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value > 0;
}

/**
 * Relative tolerance for reconciling deltaSeconds against its rounded integer
 * reciprocal.
 *
 * A truncated literal like the golden-master fixtures' 60fps delta
 * (0.0166666667, not the full repeating decimal) round-trips through
 * `1 / Math.round(1 / delta)` with a relative error around 2e-9 — comfortably
 * inside this bound.
 *
 * Tightened from an earlier 1e-6 after review: a deliberately different rate
 * that happens to land close to an integer — e.g. 1/60.00005 (relative error
 * from exact 1/60 is ~8.33e-7) — passed a 1e-6 check, so a battle whose real
 * rate was 60.00005fps could still match a command log declaring tickRate 60.
 * 1e-7 keeps the fixture literal's ~2e-9 error comfortably inside (50x margin)
 * while rejecting that specific near-miss (~8x margin) and anything looser.
 *
 * This bound alone cannot perfectly distinguish "a truncated literal of
 * exactly N" from "a deliberately different rate that happens to be numerically
 * close to N" — no finite epsilon can, since both are just numbers near
 * 1/N. What makes a false-positive match harmless is that
 * createCombatStepContext canonicalizes `delta` to `1/N` whenever
 * effectiveBattleTickRate resolves to N, rather than leaving the caller's own
 * (possibly slightly different) deltaSeconds in place — so an accepted match
 * can no longer diverge from the timebase it was matched against, whatever the
 * caller's original literal actually was.
 */
const TICK_RATE_MATCH_EPSILON = 1e-7;

/**
 * Derives the battle's tick rate (ticks per second) from the exact same basis
 * createCombatStepContext uses for `delta`: a truthy fixedFps takes priority,
 * otherwise deltaSeconds. Each candidate is independently required to be a
 * clean positive integer — command log tickRate is a positive integer by
 * schema (combatRtsCommandInputCore) — so a fixedFps that is truthy but not a
 * clean integer (e.g. 59.94) does NOT fall through to deltaSeconds: deltaSeconds
 * is not what ctx.delta would actually be using in that case, and mixing bases
 * would silently validate a command log against a rate the battle is not
 * really running at. Returns null when neither source yields a usable rate.
 *
 * createCombatStepContext calls this exactly once per battle and reuses the
 * single result for both `delta` and the command log's tick-rate check, so the
 * two can never be computed from different values by construction.
 */
function effectiveBattleTickRate(spec: BattleSpec): number | null {
    if (spec.fixedFps) {
        return isPositiveIntegerNumber(spec.fixedFps) ? spec.fixedFps : null;
    }
    const deltaSeconds = spec.deltaSeconds;
    if (typeof deltaSeconds !== 'number' || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
        return null;
    }
    const rounded = Math.round(1 / deltaSeconds);
    if (!isPositiveIntegerNumber(rounded)) return null;
    // Reconstruct and compare rather than trusting the rounded value blindly —
    // this is what keeps a genuinely non-integer rate from being forced into a
    // nearby integer tick rate it does not actually represent.
    if (Math.abs(1 / rounded - deltaSeconds) > TICK_RATE_MATCH_EPSILON * deltaSeconds) return null;
    return rounded;
}

interface RtsCommandLogResolution {
    log: CommandInputLog;
    /**
     * True only when `raw` was actually supplied, successfully validated
     * against expectedTickRate, AND the resulting log has at least one event.
     *
     * A validated-but-empty log (e.g. the caller explicitly serializes
     * emptyCommandInputLog(30) rather than omitting `command`) is deliberately
     * NOT "accepted" here, even though normalizeCommandInputLog itself would
     * report ok:true for it. BattleSpec.command's doc comment promises that an
     * absent command and an empty one behave identically — an empty log can
     * never run a single command regardless of its own declared tickRate, so
     * there is nothing for delta canonicalization to keep consistent with, and
     * canonicalizing only the explicit-empty-log case would make it diverge
     * from the absent case, which is exactly the divergence that contract
     * exists to rule out. False for an absent command, an invalid one, a
     * tickRate mismatch, an undeterminable battle rate, or a validated-but-
     * empty log — every case createCombatStepContext must treat identically
     * for delta.
     */
    accepted: boolean;
}

/**
 * Resolves spec.command into a CommandInputLog, enforcing that its tickRate
 * agrees with the battle's own effective tick rate.
 *
 * Absent input, input that fails normalizeCommandInputLog (including a
 * tickRate mismatch), and a battle whose own rate cannot be pinned down as a
 * positive integer all collapse to an empty log — see BattleSpec.command's
 * doc comment for why that fallback is the only option. The empty log still
 * carries the battle's real tickRate as metadata when one is known, rather
 * than always defaulting to 30 — only a genuinely undeterminable battle rate
 * falls back to the schema default, since there is no real rate to attach.
 */
function resolveRtsCommandLogForSpec(raw: unknown, expectedTickRate: number | null): RtsCommandLogResolution {
    if (expectedTickRate === null) return { log: emptyCommandInputLog(), accepted: false };
    if (raw === undefined) return { log: emptyCommandInputLog(expectedTickRate), accepted: false };
    const result = normalizeCommandInputLog(raw, expectedTickRate);
    if (!result.ok) return { log: emptyCommandInputLog(expectedTickRate), accepted: false };
    // Validated but empty still counts as unaccepted for canonicalization
    // purposes — see RtsCommandLogResolution.accepted's doc comment.
    return { log: result.log, accepted: result.log.events.length > 0 };
}

export function createCombatStepContext(
    spec: BattleSpec,
    // The 64x64 default preserves the historical headless golden contract.
    // Interactive adapters may explicitly supply their rendered viewport so
    // pointer destinations and the rectangle enforced by stepCombat coincide.
    battleViewport: { width: number; height: number } = { width: 64.0, height: 64.0 },
): CombatStepContext {
    const MARGIN = 8.0;
    const PANEL_W = 260.0;
    const LOG_H = 210.0;

    // In Godot 4, headless mode sets the visible rect size to the minimum window size (64x64)
    // This results in negative battle_rect sizes, and Godot's clamp() behaves differently than Math.min/max
    const battle_view_w = battleViewport.width;
    const battle_view_h = battleViewport.height;

    // Snapshotted BEFORE spec.command is touched at all, in this order:
    // legacyDelta, then tickRate, then rawCommand. A fourth review round found
    // that combatRtsCommandInputCore's own adversarial-input contract (PR2:
    // property reads on `command` are getter/Proxy-safe by design, so they may
    // run arbitrary code) cuts both ways — a getter on an explicit EMPTY log's
    // `events` can mutate the very `spec` object closed over by this function
    // (`spec.deltaSeconds = 999`, say) as a side effect of being read, not just
    // return a value. The previous code recomputed the fallback delta from
    // spec.fixedFps/spec.deltaSeconds AFTER normalizing spec.command, so that
    // recomputation observed the mutation — an explicit-but-empty log with a
    // hostile getter could silently corrupt delta even though the command
    // itself is accepted:false and has no other effect. legacyDelta below is
    // computed from the exact previous truthy-fixedFps rule, captured before
    // spec.command is dereferenced by anything, so no later mutation of
    // spec.fixedFps/spec.deltaSeconds — however it happens — can reach it.
    const legacyDelta = spec.fixedFps ? (1.0 / spec.fixedFps) : spec.deltaSeconds;
    const tickRate = effectiveBattleTickRate(spec);
    const rawCommand = spec.command;
    const commandResolution = resolveRtsCommandLogForSpec(rawCommand, tickRate);
    const field = battlefieldForSpec(spec);

    return {
        spec,
        participantOrder: spec.participantOrder,
        // Canonicalized to 1/tickRate ONLY when a command log was actually
        // accepted (raw supplied, validated, AND non-empty) — never merely
        // because a clean tick rate happens to be determinable.
        //
        // A second review round found the earlier, broader "canonicalize
        // whenever determinable" rule reached callers with no command log at
        // all: Combat Lab's battleSpecForCombatLab never sets spec.command, and
        // isValidScenario only requires deltaSeconds > 0 — no precision
        // requirement — so an imported or hand-edited scenario can carry an
        // imprecise literal like 0.033333333 that would have been silently
        // canonicalized to exactly 1/30, changing established command-free
        // combat timing for no reason (there was no command log to protect
        // consistency for), and leaving runCombatLab's own
        // `durationSeconds: ticks * scenario.deltaSeconds` display
        // disagreeing with the timebase the simulation had actually used.
        //
        // A third review round found that "accepted" alone was still too
        // broad: a caller supplying an explicit but EMPTY log — e.g.
        // emptyCommandInputLog(30), which validates fine against a matching
        // tick rate — was still marked accepted, so an imprecise deltaSeconds
        // canonicalized for that battle but not for the behaviorally-identical
        // command-absent battle, even though an empty log can never run a
        // single command either way. BattleSpec.command's own doc comment
        // promises absent and empty behave the same; RtsCommandLogResolution
        // now requires at least one event for `accepted`, so both cases take
        // the same, uncanonicalized path.
        //
        // Scoped this way, canonicalization is bit-identical to the original
        // fixedFps-or-deltaSeconds computation for every existing caller:
        // Combat Lab never supplies a command log, so commandResolution.accepted
        // is always false for it and delta is untouched, regardless of how
        // deltaSeconds is spelled. The golden-master fixtures likewise never
        // supply a command by default. Canonicalization only ever fires for a
        // spec that both determines a clean tick rate AND has a real, matching,
        // non-empty command log — precisely the case that needs delta and the
        // log to agree, and the only case introduced by this feature in the
        // first place.
        //
        // The fallback branch reads legacyDelta — the snapshot taken above,
        // before spec.command was ever touched — never spec.fixedFps /
        // spec.deltaSeconds directly. Re-reading those fields here (as the
        // previous version did) is exactly what a fourth review round found
        // exploitable: normalizing spec.command runs arbitrary getter code by
        // contract, and that code can mutate spec itself before this line
        // would have re-read it.
        delta: (commandResolution.accepted && tickRate !== null) ? (1.0 / tickRate) : legacyDelta,
        combatMode: spec.combatMode || 'legacy_gambit',
        battleRect: field ? { x: 0, y: 0, w: field.width, h: field.height } : {
            x: MARGIN,
            y: MARGIN,
            w: battle_view_w - PANEL_W - MARGIN * 3.0,
            h: battle_view_h - LOG_H - MARGIN * 3.0
        },
        timeoutTicks: field?.timeLimitTicks ?? COMBAT_TIMEOUT_TICKS,
        commandLog: commandResolution.log,
        selectableMode: isCombatSelectableMode(spec.selectableMode) ? spec.selectableMode : 'command',
        ...(field ? { field } : {}),
        arrivals: arrivalsForSpec(spec, field),
        armed: field !== undefined && [...(spec.initialState.units.allies || []), ...(spec.initialState.units.enemies || [])]
            .some(unit => unit.weapons?.length > 0),
    };
}

/** A unit as it enters the battle, from its entry in the spec. */
function enteringUnit(raw: any, team: number): CombatUnitState {
    return { hp: raw.max_hp, ...raw, team, _cooldown_timer: 0.0, _dead: false, _last_action: "" };
}

function enteringMechanics(unit: CombatUnitState): MechanicsCombatant {
    return unit.mechanics ? structuredClone(unit.mechanics) : { id: unit.name, hp: unit.hp, maxHp: unit.max_hp, attack: unit.attack, defense: unit.defense };
}

export function createCombatState(spec: BattleSpec): CombatState {
    const field = spec.field === undefined ? undefined : compileBattlefield(spec.field);
    const later = new Set((field?.spawns || []).flatMap(spawn => spawn.units));
    const units: Record<string, CombatUnitState> = {};
    const alliesRaw = spec.initialState.units.allies || [];
    const enemiesRaw = spec.initialState.units.enemies || [];

    for (const u of alliesRaw) if (!later.has(u.name)) units[u.name] = enteringUnit(u, 0);
    for (const u of enemiesRaw) if (!later.has(u.name)) units[u.name] = enteringUnit(u, 1);

    const mechanicsStates: Record<string, MechanicsCombatant> = {};
    if ((spec.combatMode || 'legacy_gambit') === 'mechanics_v1') {
        for (const name of Object.keys(units)) mechanicsStates[name] = enteringMechanics(units[name]);
    }

    const breakables = [...(field?.objects ?? []), ...(field?.towers ?? [])].flatMap(({ id, hp }) => hp === undefined ? [] : [[id, hp] as const]);
    return { tick: 0, outcome: "", units, mechanicsStates, lastEvals: {}, focusTarget: {}, orders: {}, commandCursor: 0,
        ...(breakables.length ? { objects: Object.fromEntries(breakables) } : {}),
    };
}

/**
 * Roster helpers shared by the terminal check and the tick body. Bound to one
 * `units` map so the extracted body keeps calling them exactly as it did before.
 */
function combatRosterHelpers(units: Record<string, CombatUnitState>, participantOrder: string[]) {
    function isAlive(name: string) {
        const u = units[name];
        return u && !u._dead && u.hp > 0;
    }
    function getUnits(team: number): string[] {
        return participantOrder.filter(name => units[name] && units[name].team === team);
    }
    function getAliveUnits(team: number): string[] {
        return getUnits(team).filter(isAlive);
    }
    function countAlive(team: number) {
        return getAliveUnits(team).length;
    }
    function isBackline(u: CombatUnitState) {
        return u.heal_power > 0 || u.role === "Shooter" || u.role === "Support" || u.role === "Medic";
    }
    return { isAlive, getUnits, getAliveUnits, countAlive, isBackline };
}

/**
 * Win/lose check for the state as it stands, evaluated before the tick advances
 * so the ordering of the original top-of-loop check is preserved exactly.
 */
export function combatTerminalOutcome(state: CombatState, ctx: CombatStepContext): string {
    const { countAlive } = combatRosterHelpers(state.units, ctx.participantOrder);
    const objective = ctx.field?.objective;
    const coming = (team: number) => ctx.arrivals.some(arrival => arrival.team === team && arrival.atTick > state.tick);
    if (objective?.type === 'defend' && (state.objects?.[objective.objectId] ?? 0) <= 0) {
        return "敗北… 守る物を壊された";
    }
    if (objective?.type === 'slay') {
        const target = state.units[objective.unitId];
        if (target && (target._dead || target.hp <= 0)) return "勝利！ 狙った敵を討った";
        const kept = objective.keepId === undefined ? undefined : state.units[objective.keepId];
        if (kept && (kept._dead || kept.hp <= 0)) return "敗北… 隊長が倒れた";
    }
    if (countAlive(1) === 0 && !coming(1)) {
        return objective?.type === 'defend' ? "勝利！ 守りきった" : "勝利！ 敵を全滅させた";
    }
    if (objective?.type === 'hold' && state.tick >= objective.untilTick && countAlive(0) > 0) {
        return "勝利！ 時間まで持ちこたえた";
    }
    if (countAlive(0) === 0 && !coming(0)) {
        return "敗北… 味方が全滅した";
    }
    return "";
}

/**
 * Per-tick copy. Every unit field mutated during a tick is a scalar, and each
 * mechanics entry (and each order) is replaced wholesale rather than mutated
 * in place, so copying one level deep — two for orders, since an ActiveOrder
 * is itself an object — is enough to leave the caller's state untouched.
 */
function cloneCombatState(state: CombatState): CombatState {
    const units: Record<string, CombatUnitState> = {};
    for (const name of Object.keys(state.units)) units[name] = { ...state.units[name] };
    const orders: Record<string, ActiveOrder | null> = {};
    for (const name of Object.keys(state.orders)) {
        const order = state.orders[name];
        orders[name] = order ? { ...order } : null;
    }
    return {
        tick: state.tick,
        outcome: state.outcome,
        units,
        mechanicsStates: { ...state.mechanicsStates },
        lastEvals: { ...state.lastEvals },
        focusTarget: { ...state.focusTarget },
        orders,
        commandCursor: state.commandCursor,
        // Entries are replaced, never mutated in place.
        ...(state.posts ? { posts: { ...state.posts } } : {}),
        ...(state.objects ? { objects: { ...state.objects } } : {}),
        ...(state.pending ? { pending: [...state.pending] } : {}),
        ...(state.fireOrders ? { fireOrders: { ...state.fireOrders } } : {}),
        ...(state.morale !== undefined ? { morale: state.morale } : {}),
    };
}

/**
 * Maps a normalized command event's declared tick to the simulation tick it is
 * actually applied on. combatRtsCommandInputCore's schema accepts tick 0 (a
 * non-negative integer), but stepCombat's first call already advances tickCount
 * to 1 before the command phase runs — tickCount is never 0. Comparing a raw
 * `event.tick` of 0 against tickCount would never match on any call, which
 * would permanently stall commandCursor on that event and silently block every
 * later command in the log, no matter its own tick. Folding tick 0 into tick 1
 * here — the earliest tick a command can actually take effect — is what keeps
 * the cursor advancing. This is deliberately not `event.tick <= tickCount`:
 * that would apply an arbitrarily-delayed event unconditionally the first time
 * stepCombat is called for a tick past it, rather than exactly once on the
 * tick it maps to.
 */
function effectiveCommandTick(event: CommandInputEvent): number {
    return event.tick === 0 ? 1 : event.tick;
}

/**
 * A unit's dispatch rank for command fan-out. Unknown units (not in
 * participantOrder) sort to the end, all at the same rank.
 *
 * Ties at this rank (multiple unknown ids in one event) are NOT broken here
 * — every unknown id shares Number.POSITIVE_INFINITY, so `orderRank` alone
 * cannot distinguish them. The caller (applyRtsCommandEvent) adds a
 * secondary tie-break by the id string itself, specifically so that ties
 * among unknown ids do not fall back to the event's own unitIds array order
 * (Codex review on PR #38, COMBAT-RTS-REPLAY-HASH-DETERMINISM-001): the
 * replayHash contract requires unitIds order to never affect output for
 * equivalent normalized commands, including when every id in the tie is
 * unrecognized.
 */
function orderRank(unitId: string, participantOrder: string[]): number {
    const index = participantOrder.indexOf(unitId);
    return index === -1 ? Number.POSITIVE_INFINITY : index;
}

const isLobbed = (weapon: WeaponMount): boolean => (weapon.flightSeconds ?? 0) > 0;

/** Can the player point it? Everything else picks its own moment. */
const isAimed = (weapon: WeaponMount): boolean => isLobbed(weapon) || weapon.manual === true;

/** Range and arc only: a lobbed shell clears walls when it is `arcing`, and the weapon phase checks the rest. */
function canLobAt(unit: CombatUnitState, weapon: WeaponMount, point: FieldPoint): boolean {
    const gap = dist(unit, { pos_x: point.x, pos_y: point.y }) - unit.radius;
    // A sweep is only given a direction.
    if (weapon.sweepDegrees === undefined && (gap > weapon.range || gap < (weapon.minRange ?? 0))) return false;
    const face = { x: unit.face_x ?? 0, y: unit.face_y ?? (unit.team === 0 ? -1 : 1) };
    return withinArc(weapon, toCarrier(face, { x: point.x - unit.pos_x, y: point.y - unit.pos_y }));
}

/** Gives a unit a place around its leader, keeping the one it has. Calls off a charge. */
function joinSquad(state: CombatState, unit: CombatUnitState, leader: string): void {
    const own = state.posts?.[unit.name]?.squad;
    const taken = new Set<number>();
    for (const [name, post] of Object.entries(state.posts || {})) {
        if (name !== unit.name && post.squad?.leader === leader && !state.units[name]?._dead) taken.add(post.squad.slot);
    }
    const slot = own?.leader === leader ? own.slot : freeSlot(taken);
    state.posts = { ...state.posts, [unit.name]: { x: unit.pos_x, y: unit.pos_y, stance: 'hold', squad: { leader, slot, ...(own?.strayed ? { strayed: true as const } : {}) } } };
}

/** Everyone in a leader's squad, as the formation sees them. */
function seatedWith(state: CombatState, leader: string): Seated[] {
    return Object.entries(state.posts || {}).filter(([name, post]) => post.squad?.leader === leader && state.units[name] && !state.units[name]._dead).map(([name, post]) => {
        const unit = state.units[name];
        return { name, seat: post.squad?.slot ?? 0, health: unit.hp / unit.max_hp, resting: post.squad?.resting === true, striker: unit.attack_range <= SQUAD_TUNING.archerReach && !(unit.heal_power > 0) };
    });
}

function reseat(state: CombatState, seats: ReadonlyMap<string, number>, resting?: string): void {
    for (const [name, slot] of seats) {
        const post = state.posts?.[name];
        if (!post?.squad || (post.squad.slot === slot && name !== resting)) continue;
        state.posts = { ...state.posts, [name]: { ...post, squad: { ...post.squad, slot, ...(name === resting ? { resting: true as const } : {}) } } };
    }
}

/** The squad takes up a shape, facing the way its leader does unless it already faces somewhere. */
function formUp(state: CombatState, leader: CombatUnitState, shape: Formation): void {
    const fx = leader.face_x ?? 0, fy = leader.face_y ?? 0, length = Math.sqrt(fx * fx + fy * fy);
    const facing = leader._formation ?? (length > 0 ? { x: f((leader.face_x ?? 0) / length), y: f((leader.face_y ?? 0) / length) } : { x: 0, y: leader.team === 0 ? -1 : 1 });
    leader._formation = { shape, x: facing.x, y: facing.y };
    reseat(state, seatAll(seatedWith(state, leader.name).sort((a, b) => a.seat - b.seat)));
}

function sendCharging(state: CombatState, unit: CombatUnitState, point: FieldPoint, tick: number): void {
    const post = state.posts?.[unit.name];
    if (!post?.squad) return;
    const { leader, slot } = post.squad;
    state.posts = { ...state.posts, [unit.name]: { ...post, squad: { leader, slot, rush: { x: point.x, y: point.y, since: tick, run: 0 } } } };
}

/**
 * Applies one normalized command event to every unit it targets, in
 * participantOrder rank — never the event's own unitIds order, which is a UI
 * accident (drag-select direction, hit-test order), not a simulation input.
 * See docs/COMBAT_RTS_COMMAND_SPINE_DESIGN.md §4.
 *
 * A bad unit in the selection is rejected individually; the rest of the
 * event's fan-out still proceeds — one bad id must not silently drop an
 * entire multi-unit command.
 *
 * Sort is two-level: primary key is orderRank (participantOrder index, or
 * Infinity for an unrecognized id); ties — which can only happen among
 * unrecognized ids, since participantOrder itself has no duplicates — are
 * broken by the id string itself, never by comparing `Infinity - Infinity`
 * (`NaN`, which Array.prototype.sort treats as "no information" and would
 * silently fall back to unitIds' own array order). This keeps the whole
 * ordering, including this edge case, independent of the event's own
 * unitIds order (Codex review on PR #38).
 */
function applyRtsCommandEvent(
    event: CommandInputEvent,
    tick: number,
    participantOrder: string[],
    state: CombatState,
    selectableMode: CombatSelectableMode,
    receipts: CommandReceipt[],
    field?: CompiledBattlefield,
): void {
    const { units, orders } = state;
    const orderedUnitIds = event.unitIds
        .slice()
        .sort((a, b) => {
            const rankA = orderRank(a, participantOrder);
            const rankB = orderRank(b, participantOrder);
            if (rankA !== rankB) return rankA - rankB;
            return a < b ? -1 : a > b ? 1 : 0;
        });

    for (const unitId of orderedUnitIds) {
        if (!combatModeAllowsTacticalOrder(selectableMode)) {
            receipts.push({ tick, unitId, command: event.command, kind: 'order_rejected', reason: 'mode_forbids_command' });
            continue;
        }

        const unit = units[unitId];
        if (!unit) {
            receipts.push({ tick, unitId, command: event.command, kind: 'order_rejected', reason: 'unit_not_found' });
            continue;
        }
        if (unit._dead || unit.hp <= 0) {
            receipts.push({ tick, unitId, command: event.command, kind: 'order_rejected', reason: 'unit_dead' });
            continue;
        }
        if (unit.team !== event.issuerTeam) {
            receipts.push({ tick, unitId, command: event.command, kind: 'order_rejected', reason: 'not_your_team' });
            continue;
        }

        // attack_target: the target is validated once, here, at acceptance —
        // not re-validated on every subsequent execution tick. A rejection here
        // `continue`s before the order slot is ever touched below, so it never
        // replaces whatever order this unit already had active (COMBAT-RTS-
        // MOVE-ATTACK-TARGET-001), and the fan-out loop still proceeds to the
        // next selected unit exactly like every other per-unit rejection.
        if (event.command === 'attack_target') {
            const targetId = event.targetId;
            const target = targetId ? units[targetId] : undefined;
            if (!targetId || !target) {
                receipts.push({ tick, unitId, command: event.command, kind: 'order_rejected', reason: 'target_not_found' });
                continue;
            }
            if (target._dead || target.hp <= 0) {
                receipts.push({ tick, unitId, command: event.command, kind: 'order_rejected', reason: 'target_defeated' });
                continue;
            }
            if (target.team === unit.team) {
                receipts.push({ tick, unitId, command: event.command, kind: 'order_rejected', reason: 'invalid_target' });
                continue;
            }
        }

        // A stance is not an order: it changes how far the unit strays from its
        // post and leaves whatever it is doing alone. Without a post, it stands
        // guard where it is, or where it is already being sent.
        if (event.command === 'set_stance' && event.stance) {
            const going = orders[unitId]?.point;
            const at = state.posts?.[unitId] ?? { x: going?.x ?? unit.pos_x, y: going?.y ?? unit.pos_y };
            state.posts = { ...state.posts, [unitId]: { x: at.x, y: at.y, stance: event.stance } };
            receipts.push({ tick, unitId, command: event.command, kind: 'order_accepted' });
            receipts.push({ tick, unitId, command: event.command, kind: 'order_completed' });
            continue;
        }
        if (event.command === 'form_up' && event.formation) {
            if (!field) {
                receipts.push({ tick, unitId, command: event.command, kind: 'order_rejected', reason: 'no_leader' });
                continue;
            }
            // Like a stance, it does not interrupt what the leader is doing.
            formUp(state, unit, event.formation);
            receipts.push({ tick, unitId, command: event.command, kind: 'order_accepted' });
            receipts.push({ tick, unitId, command: event.command, kind: 'order_completed' });
            continue;
        }
        if (event.command === 'rally' || event.command === 'charge') {
            const leader = event.command === 'rally' ? units[event.targetId ?? ''] : units[state.posts?.[unitId]?.squad?.leader ?? ''];
            const able = !!field && !!leader && leader !== unit && leader.team === unit.team && !leader._dead && unit.move_speed > 0;
            if (!able || (event.command === 'charge' && !event.point)) {
                receipts.push({ tick, unitId, command: event.command, kind: 'order_rejected', reason: 'no_leader' });
                continue;
            }
            const replaced = orders[unitId];
            if (replaced) receipts.push({ tick, unitId, command: replaced.command, kind: 'order_superseded' });
            orders[unitId] = null;
            if (event.command === 'rally') joinSquad(state, unit, leader.name);
            else sendCharging(state, unit, event.point as FieldPoint, tick);
            receipts.push({ tick, unitId, command: event.command, kind: 'order_accepted' });
            receipts.push({ tick, unitId, command: event.command, kind: 'order_completed' });
            continue;
        }
        if (event.command === 'fire_at' && event.point) {
            const point = event.point;
            if (!field || !(unit.weapons || []).some(weapon => isAimed(weapon) && canLobAt(unit, weapon, point))) {
                receipts.push({ tick, unitId, command: event.command, kind: 'order_rejected', reason: 'cannot_fire_there' });
                continue;
            }
            state.fireOrders = { ...state.fireOrders, [unitId]: point };
            receipts.push({ tick, unitId, command: event.command, kind: 'order_accepted' });
            continue;
        }
        if (event.command === 'take_post' && event.point) {
            state.posts = { ...state.posts, [unitId]: { ...event.point, stance: state.posts?.[unitId]?.stance ?? 'hold' } };
        } else if (state.posts && (event.command === 'move_to' || event.command === 'attack_move' || event.command === 'resume_gambit' || event.command === 'steer')) {
            // Being sent elsewhere, or handed back to gambits entirely, gives up
            // the post. `stop` and `attack_target` are interruptions: it returns.
            delete state.posts[unitId];
        }

        // Accepted. Whatever was previously active for this unit is replaced —
        // same rule whether the replacement is another concrete order or
        // resume_gambit clearing the slot back to nothing.
        const previous = orders[unitId];
        if (previous) {
            receipts.push({ tick, unitId, command: previous.command, kind: 'order_superseded' });
        }
        receipts.push({ tick, unitId, command: event.command, kind: 'order_accepted' });

        if (event.command === 'resume_gambit') {
            orders[unitId] = null;
            continue;
        }

        orders[unitId] = { command: event.command, point: event.point, targetId: event.targetId, issuedTick: tick };
        receipts.push({ tick, unitId, command: event.command, kind: 'order_started' });
    }
}

/**
 * Advances the battle by exactly one tick. Pure: the input state is never
 * mutated and the same (state, ctx) always produces the same result.
 */
export function stepCombat(state: CombatState, ctx: CombatStepContext): { state: CombatState; events: CombatStepEvents } {
    const next = cloneCombatState(state);

    // These names deliberately match the pre-extraction closure scope, so the
    // tick body below is byte-for-byte what the original loop ran.
    const spec = ctx.spec;
    const participantOrder = ctx.participantOrder;
    const combatMode = ctx.combatMode;
    const delta = ctx.delta;
    const battle_rect = ctx.battleRect;
    const units = next.units;
    const mechanicsStates = next.mechanicsStates;
    const lastEvals = next.lastEvals;
    const focusTarget = next.focusTarget;
    const orders = next.orders;
    let tickCount = next.tick;

    // ▸ Arrivals: whoever's wave is due joins before commands and actions.
    for (const arrival of ctx.arrivals) {
        if (arrival.atTick !== tickCount + 1) continue;
        const side = arrival.team === 0 ? spec.initialState.units.allies : spec.initialState.units.enemies;
        const unit = enteringUnit(side.find(raw => raw.name === arrival.name), arrival.team);
        units[arrival.name] = unit;
        if (combatMode === 'mechanics_v1') mechanicsStates[arrival.name] = enteringMechanics(unit);
    }

    const evaluations: CombatEvent[] = [];
    const decisions: CombatEvent[] = [];
    const attacks: CombatEvent[] = [];
    const heals: CombatEvent[] = [];
    const partsBroken: CombatUnitState[] = [];
    const deaths: CombatEvent[] = [];
    const focusChanges: CombatEvent[] = [];
    const mechanicsReceipts: Array<CombatEvent & { receipt: MechanicsReceipt }> = [];
    const commandReceipts: CommandReceipt[] = [];
    const objectHits: ObjectHitEvent[] = [];
    const shots: ShotEvent[] = [];
    const blasts: BlastEvent[] = [];
    const skillEvents: SkillEvent[] = [];
    // Populated during the per-unit loop below when an attack_move holder is
    // within arrivalEpsilon of its destination with no living enemy in range
    // *at that unit's own turn*. Completion is only finalized by the end-of-
    // tick attack_move arrival sweep (never inline), which rechecks living
    // enemies against final positions and also defers to holder-death priority
    // (attack_target target-death sweep pattern; PR #35 review discussion
    // r3619920590): a holder that arrives AND dies later this same tick must
    // still receive order_interrupted, not order_completed.
    const arrivedThisTick = new Set<string>();

    const { isAlive, getAliveUnits, isBackline } = combatRosterHelpers(units, participantOrder);

    // The scans below run for every unit against every other unit. Looking each
    // one up by name (`units[name]`) dominated the whole tick once a battle grew
    // past a few dozen units, so they walk these direct references instead.
    // `units` entries are mutated in place during a tick, never replaced, and
    // `team` never changes, so the references stay valid until the tick ends.
    // Both keep participantOrder's order: every tie-break depends on it.
    const roster: CombatUnitState[] = [];
    for (const name of participantOrder) if (units[name]) roster.push(units[name]);
    const rosterByTeam: Record<number, CombatUnitState[]> = {};
    for (const unit of roster) (rosterByTeam[unit.team] || (rosterByTeam[unit.team] = [])).push(unit);
    const aliveOnTeam = (team: number): CombatUnitState[] =>
        (rosterByTeam[team] || []).filter(unit => !unit._dead && unit.hp > 0);

    // ▸ Terrain and bodies (combatBattlefieldCore). Without a field each helper below is
    // exactly the expression it replaced.
    const field = ctx.field;
    const startOfTick = field ? roster.map(unit => ({ x: unit.pos_x, y: unit.pos_y })) : [];

    /** The tower a shooter stands on. One shooter each: the first in roster order keeps it. */
    const towerOf = towerHolders(field?.towers ?? [], roster, state.objects);
    const towerPower = (unit: CombatUnitState): number => towerOf.get(unit.name)?.power ?? 1;

    /**
     * Greatest distance between centres at which `attacker` reaches `target`. Bodies take
     * up room on a field, so attack_range is the gap between their edges there: a spear
     * reaches a giant's flank, not its heart.
     */
    function reachOf(attacker: CombatUnitState, target: CombatUnitState): number {
        return field
            ? attacker.radius + target.radius + Math.max(attacker.attack_range * (towerOf.get(attacker.name)?.reach ?? 1), BATTLEFIELD_TUNING.contactReach)
            : attacker.attack_range;
    }

    /** Can `attacker` hit `target` from where both stand? Solid ground in between stops it. */
    function inReach(attacker: CombatUnitState, target: CombatUnitState): boolean {
        return dist(attacker, target) <= reachOf(attacker, target)
            && (!field?.opaque || clearShot(field, { x: attacker.pos_x, y: attacker.pos_y }, { x: target.pos_x, y: target.pos_y }));
    }

    function facesAttacker(target: CombatUnitState, attacker: CombatUnitState): boolean {
        return isInFront(target, target.face_x ?? 0, target.face_y ?? 0, attacker);
    }

    /** Which way slow bodies want to turn this tick. */
    const turnWishes = new Map<CombatUnitState, FieldPoint>();
    function turnTo(unit: CombatUnitState, x: number, y: number): void {
        if (unit.turnDegrees !== undefined) { turnWishes.set(unit, { x: f(x - unit.pos_x), y: f(y - unit.pos_y) }); return; }
        const dx = f(x - unit.pos_x);
        const dy = f(y - unit.pos_y);
        if (dx !== 0 || dy !== 0) { unit.face_x = dx; unit.face_y = dy; }
    }

    /** Share of a blow that gets through to the body: what the guard and the part it lands on let by. Wears that part down. */
    function bear(target: CombatUnitState, attacker: CombatUnitState, amount: number, shot = false): number {
        const share = guardAgainst(target, attacker);
        if (!field || !target.parts?.length) return share;
        const left = target._parts ?? {};
        const part = struckPart(target.parts, left, toCarrier({ x: target.face_x ?? 0, y: target.face_y ?? 1 }, { x: attacker.pos_x - target.pos_x, y: attacker.pos_y - target.pos_y }), shot);
        target._parts = part ? { ...left, [part.id]: Math.max(0, left[part.id] - Math.max(1, Math.round(amount * share))) } : left;
        if (part && left[part.id] > 0 && target._parts[part.id] === 0) partsBroken.push(target);
        return part ? share * PART_TUNING.through[part.role] : share;
    }

    /** The resolver takes what weakens a blow and what strengthens it apart. */
    const delivered = (share: number) => ({ engagement: Math.min(1, share), power: Math.max(1, share) });

    function guardAgainst(target: CombatUnitState, attacker: CombatUnitState): number {
        const strength = next.morale && attacker.team !== undefined ? strengthUnder(next.morale, attacker.team) : 1;
        const drill = field ? drillAgainst(target, attacker) : 1;
        if (!field || target.frontGuard === undefined || !facesAttacker(target, attacker)) return strength * drill;
        return Math.min(1, Math.max(0, target.frontGuard)) * strength * drill;
    }

    /** What keeping formation is worth, to whoever stands in it and to whoever shoots from inside. */
    function drillAgainst(target: CombatUnitState, attacker: CombatUnitState): number {
        const place = next.posts?.[target.name];
        const kept = place?.squad && !place.squad.rush && dist(target, { pos_x: place.x, pos_y: place.y }) <= FORMATION_TUNING.inPlace ? units[place.squad.leader]?._formation : undefined;
        const ahead = kept ? toCarrier(kept, { x: attacker.pos_x - target.pos_x, y: attacker.pos_y - target.pos_y }).x : 0;
        const guard = kept?.shape === 'ring' && tickCount - (units[place?.squad?.leader ?? '']?._stride?.tick ?? tickCount) >= FORMATION_TUNING.ringSetTicks ? FORMATION_TUNING.ringGuard
            : kept?.shape === 'horseshoe' && ahead > 0.3 ? FORMATION_TUNING.horseshoeGuard : kept?.shape === 'wedge' && ahead < 0.6 ? FORMATION_TUNING.wedgeOpen : 1;
        if (attacker.name === undefined) return guard;
        const own = attacker._formation?.shape ?? units[next.posts?.[attacker.name]?.squad?.leader ?? '']?._formation?.shape;
        const shoots = attacker.attack_range > SQUAD_TUNING.archerReach;
        return guard * (own === 'horseshoe' && shoots ? FORMATION_TUNING.shelteredShot : own === 'wedge' && !shoots ? FORMATION_TUNING.wedgeBlow : 1);
    }

    /** Where an ordered point leads on this ground: itself, or the nearest place the unit can walk to. */
    function orderedPoint(unit: CombatUnitState, point: FieldPoint): FieldPoint {
        return field ? reachablePoint(field, unit, point) : point;
    }

    /**
     * Bodies cannot share a point. Once a friend rests on it, whoever comes to rest
     * against one standing nearer has arrived too. A friend merely in the way does not count.
     */
    function arrivedInCrowd(unit: CombatUnitState, point: FieldPoint, remaining: number): boolean {
        if (!field || remaining > unit.radius * BATTLEFIELD_TUNING.crowdArrivalRadii) return false;
        const resting = roster.filter(other => other !== unit && other.team === unit.team && !other._dead
            && (!orders[other.name] || orders[other.name]?.command === 'stop'));
        if (!resting.some(other => dist(other, { pos_x: point.x, pos_y: point.y }) < unit.radius)) return false;
        return resting.some(other => dist(unit, other) <= unit.radius + other.radius + 1
            && dist(other, { pos_x: point.x, pos_y: point.y }) < remaining);
    }

    if (field) {
        for (const unit of roster) if (unit.parts?.length && !unit._parts) unit._parts = Object.fromEntries(unit.parts.map(part => [part.id, part.hp]));
        // First tick: everyone faces the nearest enemy.
        for (const unit of roster) {
            if (unit.face_x !== undefined) continue;
            let nearest: CombatUnitState | null = null;
            let best = Infinity;
            for (const other of roster) {
                if (other.team === unit.team) continue;
                const d = dist(unit, other);
                if (d < best) { best = d; nearest = other; }
            }
            unit.face_x = 0;
            unit.face_y = unit.team === 0 ? -1 : 1;
            if (nearest) turnTo(unit, nearest.pos_x, nearest.pos_y);
        }
    }

    function godotClamp(val: number, min: number, max: number): number {
        return Math.min(max, Math.max(min, val));
    }

    function clampToBattlefield(u: CombatUnitState) {
        const m = u.radius + 2.0;
        u.pos_x = godotClamp(u.pos_x, battle_rect.x + m, battle_rect.x + battle_rect.w - m);
        u.pos_y = godotClamp(u.pos_y, battle_rect.y + m, battle_rect.y + battle_rect.h - m);
    }

    tickCount++;

    // ---------------------------------------------------------------------
    // ▸ RTS command application phase (COMBAT-RTS-ORDER-SLOT-STOP-RESUME-001)
    //
    // All commands scheduled for this tick land before any unit acts (design
    // §2/§4): no unit's order can depend on where an earlier-moving ally ended
    // up this same tick. The cursor only ever advances, so a battle with no
    // commands (ctx.commandLog.events is empty) runs this loop zero times,
    // every tick, for its entire duration — the golden master's byte-identity
    // depends on that being a true no-op, not merely a cheap one.
    //
    // Compared via effectiveCommandTick, not raw event.tick — see that
    // function's doc comment for why a raw tick-0 event would otherwise stall
    // the cursor forever. The events array is still sorted by (tick, seq) —
    // normalizeCommandInputLog guarantees this on raw tick, and tick 0 always
    // sorts before tick 1 regardless of seq — so a tick-0 command and a tick-1
    // command targeting the same unit are still applied in that order, with
    // tick 1 (correctly) superseding tick 0.
    // ---------------------------------------------------------------------
    {
        const commandEvents = ctx.commandLog.events;
        let cursor = next.commandCursor;
        while (cursor < commandEvents.length && effectiveCommandTick(commandEvents[cursor]) === tickCount) {
            applyRtsCommandEvent(commandEvents[cursor], tickCount, participantOrder, next, ctx.selectableMode, commandReceipts, ctx.field);
            cursor++;
        }
        next.commandCursor = cursor;
    }

    // ▸ Squads: places walk with their leader before anyone acts.
    if (field && tickCount === 1) {
        for (const unit of roster) if (unit.leader && units[unit.leader] && !next.posts?.[unit.name] && !orders[unit.name]) joinSquad(next, unit, unit.leader);
    }
    if (field && next.posts) for (const name of new Set(Object.values(next.posts).map(post => post.squad?.leader))) {
        const leader = units[name ?? ''];
        if (!leader || leader._dead) continue;
        const was = leader._stride;
        leader._stride = { x: leader.pos_x, y: leader.pos_y, tick: was && dist(leader, { pos_x: was.x, pos_y: was.y }) < f(leader.move_speed * delta * 0.5) ? was.tick : tickCount };
    }
    if (field && next.posts) for (const leader of roster) {
        if (leader._dead) continue;
        if (tickCount === 1 && leader.formation && !leader._formation) formUp(next, leader, leader.formation);
        const formation = leader._formation;
        if (!formation) continue;
        // The front turns towards the nearest foe, or else the way the leader looks.
        const foe = roster.filter(other => !other._dead && other.team !== leader.team && dist(leader, other) <= FORMATION_TUNING.faceReach)
            .reduce<CombatUnitState | null>((best, other) => (best && dist(leader, best) <= dist(leader, other) ? best : other), null);
        const towards = foe ? { x: foe.pos_x - leader.pos_x, y: foe.pos_y - leader.pos_y } : { x: leader.face_x ?? 0, y: leader.face_y ?? 0 };
        const facing = towards.x === 0 && towards.y === 0 ? formation : toWorld(formation, traverse({ id: 'front', damage: 1, range: 1, cooldownSeconds: 1, turnDegrees: FORMATION_TUNING.turnDegrees }, { x: 1, y: 0 }, toCarrier(formation, towards), delta));
        leader._formation = { ...formation, x: facing.x, y: facing.y };
        reseat(next, closeRanks(seatedWith(next, leader.name)));
        // Whoever would both get home sooner in the other's seat trades with them, so that nobody has to push through.
        if (tickCount % FORMATION_TUNING.tradeTicks === 0) {
            const members = seatedWith(next, leader.name);
            const spots = formationSeats(formation.shape, members.length, directionAt).map(seat => ({ pos_x: leader.pos_x + facing.x * seat.x - facing.y * seat.y, pos_y: leader.pos_y + facing.y * seat.x + facing.x * seat.y }));
            reseat(next, tradeSeats(members.filter(person => !next.posts?.[person.name]?.squad?.rush), (person, seat) => dist(units[person.name], spots[seat])));
        }
        if ((tickCount - (formation.relievedAt ?? -1e9)) * delta < FORMATION_TUNING.reliefSeconds) continue;
        const people = seatedWith(next, leader.name);
        const change = relief(people, formationSeats(formation.shape, people.length, directionAt));
        if (!change) continue;
        const seatOf = (name: string) => people.find(person => person.name === name)?.seat ?? 0;
        reseat(next, new Map([[change[0], seatOf(change[1])], [change[1], seatOf(change[0])]]), change[0]);
        leader._formation = { ...leader._formation, relievedAt: tickCount };
    }
    const seatPlans = new Map<string, FieldPoint[]>();
    const seatOffset = (leader: CombatUnitState, slot: number, front: FieldPoint): FieldPoint => {
        const shape = leader._formation?.shape;
        if (!shape) return squadOffset(slot, directionAt);
        let plan = seatPlans.get(leader.name);
        if (!plan) seatPlans.set(leader.name, plan = formationSeats(shape, seatedWith(next, leader.name).length, directionAt));
        const seat = plan[slot] ?? { x: 0, y: 0 };
        return { x: f(front.x * seat.x - front.y * seat.y), y: f(front.y * seat.x + front.x * seat.y) };
    };
    if (field && next.posts) for (const unit of roster) {
        const post = next.posts[unit.name];
        if (!post?.squad || unit._dead) continue;
        const { leader: leaderName, slot } = post.squad;
        const leader = units[leaderName];
        if (!leader || leader._dead) {
            // Nobody to follow any more: they fight on where they are.
            next.posts[unit.name] = { x: unit.pos_x, y: unit.pos_y, stance: 'chase' };
            continue;
        }
        const worn = leader._formation !== undefined && unit.hp < unit.max_hp * FORMATION_TUNING.wornBelow;
        const rush = !worn && post.squad.rush && (tickCount - post.squad.rush.since) * delta < SQUAD_TUNING.rushSeconds ? post.squad.rush : undefined;
        const centre = rush ?? { x: leader.pos_x, y: leader.pos_y };
        const offset = seatOffset(leader, slot, leader._formation ?? { x: 1, y: 0 });
        const resting = !rush && (worn || post.squad.resting) && unit.hp < unit.max_hp * FORMATION_TUNING.restedAt;
        const edge = unit.radius + 2;
        const at = reachablePoint(field, unit, {
            x: f(godotClamp(centre.x + offset.x, battle_rect.x + edge, battle_rect.x + battle_rect.w - edge)),
            y: f(godotClamp(centre.y + offset.y, battle_rect.y + edge, battle_rect.y + battle_rect.h - edge)),
        });
        const away = dist(unit, { pos_x: at.x, pos_y: at.y });
        const strayed = !rush && away > (post.squad.strayed ? SQUAD_TUNING.rejoinedAt : SQUAD_TUNING.strayedAt);
        next.posts[unit.name] = { x: at.x, y: at.y, stance: post.stance, squad: { leader: leaderName, slot, ...(strayed ? { strayed: true as const } : {}), ...(resting ? { resting: true as const } : {}), ...(rush ? { rush } : {}) } };
    }
    /** The living members of someone's squad, and how many of them are at hand. */
    const squadOf = (leader: string): { members: CombatUnitState[]; gathered: number } => {
        const members = field && next.posts ? roster.filter(unit => !unit._dead && next.posts?.[unit.name]?.squad?.leader === leader) : [];
        return { members, gathered: members.filter(unit => !next.posts?.[unit.name]?.squad?.strayed && !next.posts?.[unit.name]?.squad?.rush).length };
    };

    /** Damage from a mounted weapon or a blast, through the same armour, guard and receipts as any other blow. */
    const wound = (by: string, weapon: string, victim: CombatUnitState, amount: number, guard: number): void => {
        let damage: number;
        if (combatMode === 'mechanics_v1') {
            const result = resolveMechanics({
                ability: weaponHit(weapon, amount), attacker: mechanicsStates[by], target: mechanicsStates[victim.name],
                statuses: spec.mechanics?.statuses || [], delivery: delivered(guard),
            });
            mechanicsStates[victim.name] = result.target;
            victim.hp = result.target.hp;
            damage = result.damageDealt;
            for (const receipt of result.receipts) mechanicsReceipts.push({ tick: tickCount, unit: by, target: victim.name, receipt });
        } else {
            damage = Math.max(1, Math.round((amount - victim.defense) * guard));
            victim.hp -= damage;
        }
        attacks.push({ tick: tickCount, unit: by, target: victim.name, damage, weapon });
        if (victim.hp <= 0) { victim.hp = 0; victim._dead = true; deaths.push({ tick: tickCount, unit: victim.name }); }
    };
    /** Thrown straight away from the blow, if the way is clear and it is not built into the ground. Calls off its sweep. */
    const throwBack = (victim: CombatUnitState, from: CombatUnitState, distance: number): void => {
        const d = dist(from, victim);
        if (!field || d === 0 || victim.move_speed === 0) return;
        const to = { x: f(victim.pos_x + ((victim.pos_x - from.pos_x) / d) * distance), y: f(victim.pos_y + ((victim.pos_y - from.pos_y) / d) * distance) };
        if (next.pending) next.pending = next.pending.filter(blast => !blast.fan || blast.unit !== victim.name);
        if (clearWalk(field, victim.radius, { x: victim.pos_x, y: victim.pos_y }, to)) { victim.pos_x = to.x; victim.pos_y = to.y; }
    };
    const breakCast = (unit: CombatUnitState): void => {
        const cast = unit._cast;
        delete unit._cast;
        if (cast) skillEvents.push({ tick: tickCount, unit: unit.name, skill: cast.skill, target: cast.target, phase: 'broken', x: unit.pos_x, y: unit.pos_y });
    };
    /** Mid-swing: it neither moves nor strikes. */
    const windingUp = (unit: CombatUnitState): boolean => !!next.pending?.some(blast => blast.fan && blast.unit === unit.name);
    /** A sweep spares its own side; a blast does not. */
    const threatens = (blast: Pick<PendingBlast, 'unit' | 'x' | 'y' | 'radius' | 'fan'>, victim: CombatUnitState): boolean =>
        !(blast.fan && units[blast.unit]?.team === victim.team) && touchesBlast(blast, { x: victim.pos_x, y: victim.pos_y }, victim.radius);
    /** Hits everyone it touches, harder the nearer to its centre. */
    const burst = (blast: Omit<PendingBlast, 'fromX' | 'fromY' | 'startTick' | 'impactTick'>): void => {
        blasts.push({ tick: tickCount, unit: blast.unit, weapon: blast.weapon, x: blast.x, y: blast.y, radius: blast.radius, ...(blast.fan ? { fan: blast.fan } : {}) });
        const centre = { pos_x: blast.x, pos_y: blast.y } as CombatUnitState;
        for (const victim of roster) {
            if (victim._dead || !threatens(blast, victim)) continue;
            const share = blastShare(blast.radius, blast.edge, dist(centre, victim) - victim.radius);
            if (share > 0) wound(blast.unit, blast.weapon, victim, Math.max(1, Math.round(blast.damage * share)), bear(victim, centre, blast.damage * share));
            if (share > 0 && blast.knockback && !victim._dead) throwBack(victim, centre, blast.knockback);
        }
    };

    // ▸ Shells due this tick land before anyone acts, on the positions last shown.
    if (next.pending?.length) {
        const due = next.pending.filter(blast => blast.impactTick <= tickCount);
        if (due.length) next.pending = next.pending.filter(blast => blast.impactTick > tickCount);
        for (const blast of due) if (!blast.fan || !units[blast.unit]?._dead) burst(blast);
    }

    // --- extracted tick body: unchanged from the original while-loop ----------
    // Engagement slots are assigned each tick to every living hostile currently engaging a
    // defender (in range, nearest enemy is that defender), ordered by participantOrder — not
    // only to attackers who happen to fire this tick. Overflow beyond the size table deals ×0.25.
    const engagementRankFor = (attackerName: string, defenderName: string): number => {
        const defender = units[defenderName];
        if (!defender || defender._dead) return 1;
        let engaged = 0;
        for (const attacker of roster) {
            if (attacker._dead || attacker.team === defender.team) continue;
            const reach = dist(attacker, defender);
            if (!inReach(attacker, defender)) continue;
            // Engaging this defender means it is the attacker's nearest hostile, with
            // ties going to whoever comes first in participantOrder. One closer (or
            // equally close and earlier) candidate settles it, so stop looking there.
            let nearest = reach < Infinity;
            let beforeDefender = true;
            for (const candidate of roster) {
                if (!nearest) break;
                if (candidate === defender) { beforeDefender = false; continue; }
                if (candidate._dead || candidate.team === attacker.team) continue;
                const d = dist(attacker, candidate);
                if (beforeDefender ? d <= reach : d < reach) nearest = false;
            }
            if (!nearest) continue;
            engaged++;
            if (attacker.name === attackerName) return engaged;
        }
        return engaged + 1;
    };

    // Evaluate gambits
    for (const unitName of participantOrder) {
        const u = units[unitName];
        if (!u || u.hp <= 0) continue;

        if (u._cooldown_timer > 0.0) {
            u._cooldown_timer -= next.morale ? delta * hasteUnder(next.morale, u.team) : delta;
        }

        if (ctx.armed && windingUp(u)) continue;

        const move_delta = f(delta);

        const allyTeam = u.team;
        const enemyTeam = 1 - u.team;

        const aliveAllies = aliveOnTeam(allyTeam);

        // ▸ Post: with no order in the way, a posted unit fights by its gambits
        // but only sees enemies it could strike without leaving its post too far.
        const turnStart = { pos_x: u.pos_x, pos_y: u.pos_y };
        const post = orders[unitName] ? undefined : next.posts?.[unitName];
        const postAt = { pos_x: post?.x ?? 0, pos_y: post?.y ?? 0 };
        const leash = !post ? Infinity : post.squad ? (post.squad.rush ? SQUAD_TUNING.rushLeash : post.squad.resting ? FORMATION_TUNING.restLeash : FORMATION_TUNING.leash[units[post.squad.leader]?._formation?.shape as Formation] ?? SQUAD_TUNING.leash) : BATTLEFIELD_TUNING.postLeash[post.stance];
        // One step short of the leash, so that a full step towards a target never breaks it.
        const roam = leash - f(u.move_speed * move_delta);
        // A little inside its reach, so that rounding cannot leave it a hair too far to strike.
        const closeIn = (eu: CombatUnitState) => reachOf(u, eu) - 1;
        /**
         * Where a posted unit goes to strike someone: straight ahead until in reach, or, if
         * that lies too far from the post, the spot within its bounds nearest to them.
         */
        const strikingPoint = (eu: CombatUnitState): FieldPoint => {
            const d = dist(u, eu);
            const share = d > 0 ? Math.max(0, d - closeIn(eu)) / d : 0;
            const ahead = { x: f(u.pos_x + (eu.pos_x - u.pos_x) * share), y: f(u.pos_y + (eu.pos_y - u.pos_y) * share) };
            if (dist(postAt, { pos_x: ahead.x, pos_y: ahead.y }) <= roam) return ahead;
            const fromPost = dist(postAt, eu);
            const out = fromPost > 0 ? Math.min(1, roam / fromPost) : 0;
            return { x: f(postAt.pos_x + (eu.pos_x - postAt.pos_x) * out), y: f(postAt.pos_y + (eu.pos_y - postAt.pos_y) * out) };
        };
        const coveredByPost = (eu: CombatUnitState): boolean => {
            if (inReach(u, eu)) return true;
            if (dist(postAt, eu) > roam + closeIn(eu)) return false;
            if (!field || post?.stance === 'chase') return true;
            const at = strikingPoint(eu);
            return clearWalk(field, u.radius, { x: u.pos_x, y: u.pos_y }, at) && clearShot(field, at, { x: eu.pos_x, y: eu.pos_y });
        };
        const aliveEnemies = post ? aliveOnTeam(enemyTeam).filter(coveredByPost) : aliveOnTeam(enemyTeam);
        let returnToPost = false;
        let leavingDanger = false;
        /** Warnings shown for at least the `param` seconds of its danger_here rule: gambits have reflexes too, not foresight. */
        const noticed = (): PendingBlast[] => {
            const delay = ((u.gambits || []).find((rule: { cond?: string }) => rule.cond === 'danger_here')?.param ?? 0) / delta;
            return (next.pending || []).filter(blast => tickCount - blast.startTick >= delay);
        };
        /** The shell that lands soonest among those about to hit this unit where it stands. */
        const dangerHere = (): PendingBlast | null => {
            let soonest: PendingBlast | null = null;
            for (const blast of noticed()) {
                if (soonest && blast.impactTick >= soonest.impactTick) continue;
                if (threatens(blast, u)) soonest = blast;
            }
            return soonest;
        };

        const threatenedAt = (x: number, y: number): boolean => {
            const there = { ...u, pos_x: x, pos_y: y };
            return noticed().some(blast => threatens(blast, there));
        };
        /** The shortest way to ground that nothing shown is about to hit, not merely out of one circle into the next. */
        const wayToSafety = (blast: PendingBlast): FieldPoint | null => {
            const direct = wayOut(blast, { x: u.pos_x, y: u.pos_y }, u.radius);
            const ways = [...(direct ? [direct] : []), ...Array.from({ length: 16 }, (_, turn) => directionAt(turn * 22.5))];
            const swinger = blast.fan && blast.fan.degrees < 360 ? units[blast.unit] : undefined;
            const inTime = u.move_speed * delta * Math.max(1, blast.impactTick - tickCount);
            let best = direct;
            let least = Infinity;
            for (const way of ways) {
                for (let far = 6; far <= 180; far += 6) {
                    const x = f(u.pos_x + way.x * far);
                    const y = f(u.pos_y + way.y * far);
                    if (threatenedAt(x, y)) continue;
                    if (field && !clearWalk(field, u.radius, { x: u.pos_x, y: u.pos_y }, { x, y })) break;
                    // Past a swing's flank beats backing off, as long as it gets there in time.
                    const cost = far + (far > inTime ? 1000 : 0) + (swinger ? 0.6 * dist(swinger, { pos_x: x, pos_y: y }) : 0);
                    if (cost < least) { least = cost; best = way; }
                    break;
                }
            }
            return best;
        };
        /** Someone close by who is swinging, cannot turn any more, and is not swinging at everyone around. */
        const opening = (): { blast: PendingBlast; foe: CombatUnitState } | null => {
            let found: { blast: PendingBlast; foe: CombatUnitState } | null = null;
            for (const blast of noticed()) {
                const foe = units[blast.unit];
                if (!blast.fan || blast.fan.degrees >= 360 || !foe || foe._dead || foe.team === u.team || dist(u, foe) > 180) continue;
                if (!found || dist(u, foe) < dist(u, found.foe)) found = { blast, foe };
            }
            return found;
        };


        /** Enemies a ready `manual` sweep would hit from here; 0 while it recovers. */
        const sweepCatches = (): number => {
            const slot = field ? (u.weapons || []).findIndex((weapon, index) => weapon.manual && weapon.sweepDegrees !== undefined && !((u._weapons?.[index].timer ?? 0) > 0)) : -1;
            const weapon = u.weapons?.[slot];
            if (!weapon) return 0;
            const face = toWorld({ x: u.face_x ?? 0, y: u.face_y ?? 1 }, { x: 1, y: 0 });
            const swing = { x: u.pos_x, y: u.pos_y, radius: u.radius + weapon.range, fan: { dirX: face.x, dirY: face.y, degrees: weapon.sweepDegrees as number } };
            return aliveOnTeam(enemyTeam).filter(eu => touchesBlast(swing, { x: eu.pos_x, y: eu.pos_y }, eu.radius)).length;
        };

        const taunter = (): CombatUnitState | null => (u._taunt && u._taunt.until > tickCount ? aliveEnemies.find(foe => foe.name === u._taunt?.by) ?? null : null);
        const findNearestEnemy = () => {
            const loud = taunter();
            if (loud) return loud.name;
            let nearest: string | null = null;
            let best = Infinity;
            for (const eu of aliveEnemies) {
                const d = dist(u, eu);
                if (d < best) {
                    best = d;
                    nearest = eu.name;
                }
            }
            return nearest;
        };

        const findNearestEnemyTo = (x: number, y: number) => {
            const from = { pos_x: x, pos_y: y };
            let nearest: string | null = null;
            let best = Infinity;
            for (const eu of aliveEnemies) {
                const d = dist(from, eu);
                if (d < best) {
                    best = d;
                    nearest = eu.name;
                }
            }
            return nearest;
        };

        const findThreatenedBackline = (param: number) => {
            let best: string | null = null;
            let best_threat = param;
            for (const au of aliveAllies) {
                if (au === u) continue;
                if (!isBackline(au)) continue;
                const eName = findNearestEnemyTo(au.pos_x, au.pos_y);
                if (!eName) continue;
                const eu = units[eName];
                const d = dist(au, eu);
                if (d < best_threat) {
                    best_threat = d;
                    best = au.name;
                }
            }
            return best;
        };

        const findNearestHealer = () => {
            let nearest: string | null = null;
            let best = Infinity;
            for (const au of aliveAllies) {
                if (au === u) continue;
                if (au.heal_power <= 0) continue;
                const d = dist(u, au);
                if (d < best) {
                    best = d;
                    nearest = au.name;
                }
            }
            return nearest;
        };

        const findWoundedAlly = (threshold: number) => {
            let target: string | null = null;
            let lowestRatio = threshold;
            for (const au of aliveAllies) {
                if (au === u) continue;
                if (post && dist(postAt, au) > leash + reachOf(u, au)) continue;
                const ratio = au.hp / au.max_hp;
                if (ratio < lowestRatio) {
                    lowestRatio = ratio;
                    target = au.name;
                }
            }
            return target;
        };

        const findWeakestEnemy = () => {
            let weakest: string | null = null;
            let lowest = Infinity;
            for (const eu of aliveEnemies) {
                if (eu.hp < lowest) {
                    lowest = eu.hp;
                    weakest = eu.name;
                }
            }
            return weakest;
        };

        /** The object an enemy goes for: the one the battle is about, else the nearest still standing. */
        const findObjectToBreak = (): FieldObject | null => {
            if (!field || u.team !== 1) return null;
            const objective = field.objective;
            let nearest: FieldObject | null = null;
            let best = Infinity;
            for (const object of field.objects) {
                if ((next.objects?.[object.id] ?? 0) <= 0) continue;
                if (objective.type === 'defend' && object.id === objective.objectId) return object;
                const at = nearestPointOn(object, { x: u.pos_x, y: u.pos_y });
                const d = dist(u, { pos_x: at.x, pos_y: at.y });
                if (d < best) { best = d; nearest = object; }
            }
            return nearest;
        };

        /** The nearest breakable tower one of the other side stands on. Once picked it stays the goal, even if they climb down. */
        const findTowerToBreak = (): FieldObject | null => {
            const holder = (tower: FieldTower) => [...towerOf].find(([, other]) => other === tower)?.[0];
            const held = (field?.towers ?? []).filter(tower => (next.objects?.[tower.id] ?? 0) > 0).filter(tower => {
                const by = holder(tower);
                return by === undefined ? u._razing === tower.id : units[by].team !== u.team;
            })
                .sort((a, b) => dist(u, { pos_x: a.x, pos_y: a.y }) - dist(u, { pos_x: b.x, pos_y: b.y }))[0];
            return held ? { id: held.id, kind: 'gate', x: held.x, y: held.y, hw: held.r, hh: held.r, hp: held.hp ?? 0 } : null;
        };

        /** An empty tower within `sight` that nobody of this unit's kind and side is nearer to. */
        const findTowerToClimb = (sight: number): FieldTower | null => {
            if (towerOf.has(u.name) || u.attack_range <= SQUAD_TUNING.archerReach) return null;
            const taken = new Set(towerOf.values());
            const gap = (unit: CombatUnitState, tower: FieldTower) => dist(unit, { pos_x: tower.x, pos_y: tower.y });
            const rivals = aliveAllies.filter(ally => ally !== u && ally.attack_range > SQUAD_TUNING.archerReach && !ally.weapons?.length && !(ally.heal_power > 0) && !towerOf.has(ally.name));
            return (field?.towers ?? []).filter(tower => !taken.has(tower) && (next.objects?.[tower.id] ?? 1) > 0 && gap(u, tower) <= sight
                && !rivals.some(ally => gap(ally, tower) < gap(u, tower))).sort((a, b) => gap(u, a) - gap(u, b))[0] ?? null;
        };

        /** Holding a post means not backing off from it; chasing may, while there is room. */
        const postAllows = (rule: any): boolean => {
            if (!post) return true;
            const backsOff = rule.action === 'retreat' || rule.action === 'retreat_to_safe';
            if (!backsOff && rule.action !== 'flee_to_healer') return true;
            const healer = backsOff ? null : findNearestHealer();
            if (healer) return dist(postAt, units[healer]) <= leash;
            return post.stance === 'chase' && dist(u, postAt) < leash - f(u.move_speed * move_delta);
        };

        const checkCond = (rule: any) => {
            const param = rule.param || 0.0;
            switch (rule.cond) {
                case "self_hp_below": return (u.hp / u.max_hp) < param;
                case "ally_hp_below": return findWoundedAlly(param) !== null;
                case "backline_threatened": return findThreatenedBackline(param) !== null;
                case "enemy_in_range": {
                    const e = findNearestEnemy();
                    return e !== null && inReach(u, units[e]);
                }
                case "enemy_too_close": {
                    const e2 = findNearestEnemy();
                    return e2 !== null && dist(u, units[e2]) < param;
                }
                case "nearest_enemy_exists": return findNearestEnemy() !== null;
                case "opening": return opening() !== null;
                case "siege_above": {
                    const filled = u._siege ?? 0;
                    const out = filled >= param || (u._breaking === true && filled >= param * 0.4);
                    if (out) u._breaking = true;
                    else delete u._breaking;
                    return out;
                }
                case "danger_here": return dangerHere() !== null;
                // `param` enemies or more would be caught by the big sweep right now.
                case "sweep_would_catch": return sweepCatches() >= (rule.param ?? 1);
                // Leading a squad: enough of it (`param`, a share) is at hand / too little is.
                case "squad_ready": {
                    const { members, gathered } = squadOf(u.name);
                    const foe = findNearestEnemy();
                    return members.length > 0 && gathered >= members.length * param && foe !== null && dist(u, units[foe]) < SQUAD_TUNING.rushLeash * 1.6;
                }
                case "squad_scattered": {
                    const { members, gathered } = squadOf(u.name);
                    return members.length > 0 && gathered < members.length * param;
                }
                // Foes near on three sides or more, and not in a ring yet / in one, with `param` clear of all but one side.
                case "beset": return u._formation !== undefined && u._formation.shape !== 'ring' && sidesPressed(param) >= 3;
                case "ring_done": return u._formation?.shape === 'ring' && u.formation !== 'ring' && sidesPressed(param) <= 1;
                // Fewer than `param` in the squad, and someone unattached near enough to call in.
                case "squad_short": return squadOf(u.name).members.length < param && unattached().length > 0;
                // Within `param` of the quarry and in front of it, where it is strongest.
                case "before_quarry": {
                    const goal = quarry();
                    return goal !== null && dist(u, goal) < param && toCarrier({ x: goal.face_x ?? 0, y: goal.face_y ?? 1 }, { x: u.pos_x - goal.pos_x, y: u.pos_y - goal.pos_y }).x > 0.15;
                }
                case "quarry_standing": return quarry() !== null;
                case "tower_held": return findTowerToBreak() !== null;
                case "tower_free": return findTowerToClimb(rule.param ?? Infinity) !== null;
                case "on_tower": return towerOf.has(u.name);
                case "objective_standing": return findObjectToBreak() !== null;
                default: return false;
            }
        };

        /** On how many of its four sides a foe stands within `reach`. */
        const sidesPressed = (reach: number): number => new Set(aliveOnTeam(enemyTeam).filter(foe => dist(u, foe) - u.radius - foe.radius <= reach).map(foe => {
            const at = toCarrier(u._formation ?? { x: 0, y: -1 }, { x: foe.pos_x - u.pos_x, y: foe.pos_y - u.pos_y });
            return Math.abs(at.x) >= Math.abs(at.y) ? (at.x > 0 ? 0 : 2) : at.y > 0 ? 1 : 3;
        })).size;
        /** Rank and file of the same side, near, and in nobody's squad. */
        const unattached = (): CombatUnitState[] => field ? aliveAllies.filter(ally => ally !== u && ally.enlists === true
            && !next.posts?.[ally.name]?.squad && !orders[ally.name] && dist(u, ally) <= SQUAD_TUNING.callReach) : [];
        /** Whoever the battle is about bringing down. */
        const quarry = (): CombatUnitState | null => {
            const goal = field?.objective;
            const target = goal?.type === 'slay' && u.team === 0 ? units[goal.unitId] : undefined;
            return target && !target._dead ? target : null;
        };

        const setAction = (label: string, targetName: string = "") => {
            if (post && label === '待機' && dist(u, postAt) > Math.max(BATTLEFIELD_TUNING.postSlack, f(u.move_speed * move_delta))) {
                returnToPost = true;
                label = '持ち場へ戻る';
                targetName = '';
            }
            if (label !== u._last_action) {
                u._last_action = label;
                decisions.push({
                    tick: tickCount,
                    unit: u.name,
                    action: label,
                    target: targetName
                });
            }
        };

        const tryAttack = (targetName: string) => {
            if (u._cooldown_timer > 0.0) return;
            const tu = units[targetName];
            if (field) turnTo(u, tu.pos_x, tu.pos_y);
            if (combatMode === 'mechanics_v1' && u.normalAttackAbility) {
                const ability = u.normalAttackAbility;
                // Consume the ability's priced cooldown so AoE loadouts pay their budgeted rate.
                // Committed on the attempt tick, before the act gate, so a unit that is stunned
                // out of its swing still pays for it and cannot fire the instant control lapses.
                u._cooldown_timer = typeof ability.auto?.cooldown === 'number' && ability.auto.cooldown > 0
                    ? ability.auto.cooldown
                    : u.attack_cooldown;
                if (!canAct(mechanicsStates[u.name])) return;
                const maxTargets = Math.max(1, Math.trunc(ability.delivery?.maxTargets ?? 1));
                const falloff = typeof ability.delivery?.falloff === 'number' ? ability.delivery.falloff : 1;
                // Primary target first, then the rest of the hostile line in participantOrder. Selection is
                // deterministic and never repeats a combatant, so fan-out is reproducible.
                const struck = [targetName, ...getAliveUnits(1 - u.team).filter(name => name !== targetName
                    && (!field || inReach(u, units[name])))].slice(0, maxTargets);
                focusTarget[u.team] = targetName;
                focusChanges.push({ tick: tickCount, team: u.team, target: targetName });
                for (let index = 0; index < struck.length; index++) {
                    const name = struck[index];
                    const victim = units[name];
                    if (!victim || victim._dead) continue;
                    // Fixed slot rank among all current engagers (participantOrder), independent of who fires this tick.
                    const rank = engagementRankFor(u.name, name);
                    const flanking = field !== undefined && BATTLEFIELD_TUNING.flankersIgnoreSlots && !facesAttacker(victim, u);
                    const overflow = !flanking && rank > engagementSlotsFor(mechanicsStates[name]) ? ENGAGEMENT_OVERFLOW_MULTIPLIER : 1;
                    const result = resolveMechanics({
                        ability, attacker: mechanicsStates[u.name], target: mechanicsStates[name],
                        statuses: spec.mechanics?.statuses || [],
                        delivery: { falloff: falloffAtIndex(index + 1, maxTargets, falloff), ...delivered(overflow * towerPower(u) * bear(victim, u, u.attack * overflow * towerPower(u), u.attack_range > SQUAD_TUNING.archerReach)) },
                    });
                    mechanicsStates[name] = result.target;
                    victim.hp = result.target.hp;
                    attacks.push({ tick: tickCount, unit: u.name, target: name, damage: result.damageDealt });
                    for (const receipt of result.receipts) mechanicsReceipts.push({ tick: tickCount, unit: u.name, target: name, receipt });
                    if (victim.hp <= 0) { victim.hp = 0; victim._dead = true; deaths.push({ tick: tickCount, unit: name }); }
                }
                return;
            }
            u._cooldown_timer = u.attack_cooldown;
            const power = towerPower(u);
            const guard = power * bear(tu, u, u.attack * power, u.attack_range > SQUAD_TUNING.archerReach);
            const damage = guard === 1
                ? Math.max(1, u.attack - tu.defense)
                : Math.max(1, Math.round((u.attack - tu.defense) * guard));
            
            focusTarget[u.team] = targetName;
            focusChanges.push({ tick: tickCount, team: u.team, target: targetName });

            attacks.push({ tick: tickCount, unit: u.name, target: targetName, damage });
            
            tu.hp -= damage;
            if (tu.hp <= 0) {
                tu.hp = 0;
                tu._dead = true;
                deaths.push({ tick: tickCount, unit: targetName });
            }
        };

        const moveToward = (targetName: string) => {
            const tu = units[targetName];
            if (!tu) return;
            if (combatMode === 'mechanics_v1' && !canMove(mechanicsStates[u.name])) return;
            if (post && tu.team !== u.team) {
                const at = strikingPoint(tu);
                if (dist(u, { pos_x: at.x, pos_y: at.y }) <= f(u.move_speed * move_delta)) { u.pos_x = at.x; u.pos_y = at.y; }
                else moveTowardPoint(at.x, at.y);
                return;
            }
            if (field) { moveTowardPoint(tu.pos_x, tu.pos_y); return; }
            const dx = f(tu.pos_x - u.pos_x);
            const dy = f(tu.pos_y - u.pos_y);
            const d = dist(u, tu);
            if (d > 0) {
                u.pos_x = f(u.pos_x + (dx / d) * u.move_speed * move_delta);
                    u.pos_y = f(u.pos_y + (dy / d) * u.move_speed * move_delta);
            }
        };

        // Same math as moveToward, generalized to a raw point instead of a
        // named unit — move_to's order carries a destination, not a target id.
        // No parallel movement formula: this is moveToward's own body with
        // `tu.pos_x/pos_y` replaced by the point's coordinates.
        const moveTowardPoint = (goalX: number, goalY: number, pace = u.move_speed) => {
            if (combatMode === 'mechanics_v1' && !canMove(mechanicsStates[u.name])) return;
            const { x: targetX, y: targetY } = field ? nextWaypoint(field, u, { x: goalX, y: goalY }) : { x: goalX, y: goalY };
            const target = { pos_x: targetX, pos_y: targetY } as any;
            const dx = f(targetX - u.pos_x);
            const dy = f(targetY - u.pos_y);
            const d = dist(u, target);
            if (d > 0) {
                u.pos_x = f(u.pos_x + (dx / d) * pace * move_delta);
                u.pos_y = f(u.pos_y + (dy / d) * pace * move_delta);
            }
        };

        const nearestInReach = (): string | null => {
            let nearest: string | null = null;
            let best = Infinity;
            for (const eu of aliveOnTeam(enemyTeam)) {
                const d = dist(u, eu);
                if (d < best && inReach(u, eu)) { best = d; nearest = eu.name; }
            }
            return nearest;
        };

        // ▸ RTS order execution (PR4: COMBAT-RTS-MOVE-ATTACK-TARGET-001,
        // PR5: COMBAT-RTS-ATTACK-MOVE-001)
        //
        // A non-null order still suppresses gambit evaluation entirely — no
        // blending (design §3) — but for move_to / attack_target /
        // attack_move "suppressed" now means the order's own execution runs
        // in gambits' place, not mere idling. `stop` alone still just idles,
        // exactly as PR3 left it — it has no execution of its own.
        const activeOrder = orders[unitName];
        if (activeOrder && u._cast) breakCast(u);
        if (activeOrder) {
            if (activeOrder.command === 'move_to' && activeOrder.point) {
                // Arrival is checked BEFORE moving, using this tick's starting
                // position — arrivalEpsilon is one tick of travel (design §5),
                // so a unit already within that distance is done, not moved
                // one more (overshooting) step past its destination.
                const arrivalEpsilon = f(u.move_speed * move_delta);
                const goal = orderedPoint(u, activeOrder.point);
                const remaining = dist(u, { pos_x: goal.x, pos_y: goal.y } as any);
                if (remaining <= arrivalEpsilon || arrivedInCrowd(u, goal, remaining)) {
                    orders[unitName] = null;
                    commandReceipts.push({ tick: tickCount, unitId: unitName, command: 'move_to', kind: 'order_completed' });
                } else {
                    // Ignores any enemy in range — move_to is a movement order,
                    // not an engage order (design §5). No attack call here, ever.
                    moveTowardPoint(goal.x, goal.y);
                }
                continue;
            }
            if (activeOrder.command === 'attack_target' && activeOrder.targetId) {
                const targetId = activeOrder.targetId;
                const targetAlive = () => {
                    const t = units[targetId];
                    return !!t && !t._dead && t.hp > 0;
                };
                // Completion (order_completed / target_defeated) is never
                // finalized inline here — only by the end-of-tick attack_target
                // target-death sweep below. Deferring it lets that sweep check
                // THIS unit's own end-of-tick survival before completing, so a
                // holder that also dies this same tick (to a hostile acting
                // later in participantOrder) correctly falls through to the
                // Unit-death interruption pass and receives order_interrupted
                // — holder-death priority (design §3) — instead of
                // order_completed, even though its target (whether already
                // dead before this unit's turn, or killed by this unit's own
                // attack below) died first. Completing inline here would clear
                // orders[unitName] before that later death is known, which is
                // exactly the bug Codex flagged on PR #35
                // (review discussion r3619920590): the sweep would then skip a
                // unit already reported dead, but the interruption pass would
                // find no active order left to interrupt either.
                if (!targetAlive()) {
                    // Target already gone (from any source, this tick or a
                    // prior one) — do not move or attack. The order is left
                    // exactly as-is for the end-of-tick sweep to resolve.
                    continue;
                }
                // Mirrors design §3's "canAct/canMove false -> retain the order
                // and idle" — already true of move_to via moveToward's own
                // internal canMove check, but attack_target has both a move
                // phase and an attack phase, so both gates are checked together
                // here, before either. tryAttack's own canAct check only runs
                // inside its mechanics_v1-ability branch (a mechanics_v1 unit
                // with no normalAttackAbility falls through to the plain damage
                // formula, which never checks canAct at all) — this check does
                // not depend on that branch and applies uniformly regardless of
                // whether the unit has an ability. Neither the order nor the
                // target-liveness state is touched: the order is retained
                // exactly as-is and re-evaluated next tick.
                if (combatMode === 'mechanics_v1' && (!canAct(mechanicsStates[u.name]) || !canMove(mechanicsStates[u.name]))) {
                    continue;
                }
                if (inReach(u, units[targetId])) {
                    tryAttack(targetId);
                } else {
                    moveToward(targetId);
                }
                // No inline re-check after acting: a target this unit's own
                // attack just defeated still completes the same tick, because
                // the end-of-tick sweep runs after every unit has acted and
                // stamps completions with this same tickCount — see the
                // comment above.
                continue;
            }
            if (activeOrder.command === 'attack_move' && activeOrder.point) {
                // Mirrors attack_target's canAct/canMove gate (design §3 /
                // §5): unlike attack_target's target-alive check, attack_move
                // has no "already resolved, complete regardless" exception —
                // a disabled holder retains its order unchanged, with no
                // completion, full stop, checked before anything else.
                if (combatMode === 'mechanics_v1' && (!canAct(mechanicsStates[u.name]) || !canMove(mechanicsStates[u.name]))) {
                    continue;
                }

                // Reacquired fresh every tick from the unit's current
                // position — no persistent target slot (design: attack_move
                // is not a second attack_target). Candidates and the nearest-
                // distance tie-break both derive from participantOrder, never
                // Object.keys/Object.values, so selection is deterministic.
                // Iterating in participantOrder order and only replacing on a
                // strictly smaller distance means an exact-distance tie keeps
                // whichever candidate has the lower participantOrder index.
                let nearestEnemy: string | null = null;
                let nearestDist = Infinity;
                for (const candidateName of participantOrder) {
                    const candidate = units[candidateName];
                    if (!candidate || candidate._dead || candidate.hp <= 0 || candidate.team === u.team) continue;
                    const d = dist(u, candidate);
                    if (!inReach(u, candidate)) continue;
                    if (d < nearestDist) {
                        nearestDist = d;
                        nearestEnemy = candidateName;
                    }
                }

                if (nearestEnemy) {
                    // Stop and fight: no movement call at all this tick,
                    // regardless of whether tryAttack's own cooldown gate
                    // actually lets the attack land — "stopped while an
                    // enemy is in range" does not depend on cooldown state.
                    // Also skips the arrival check entirely (design §5:
                    // "enemy at destination -> fight first, complete only
                    // after no in-range enemy remains").
                    activeOrder.engaging = true;
                    tryAttack(nearestEnemy);
                    continue;
                }
                activeOrder.engaging = false;

                // No living enemy in range: resume straight-line movement.
                // Same arrivalEpsilon / "checked before moving" discipline as
                // move_to (design §5) — reuses moveTowardPoint verbatim, no
                // second movement formula.
                const arrivalEpsilon = f(u.move_speed * move_delta);
                const goal = orderedPoint(u, activeOrder.point);
                const remaining = dist(u, { pos_x: goal.x, pos_y: goal.y } as any);
                if (remaining <= arrivalEpsilon || arrivedInCrowd(u, goal, remaining)) {
                    // Arrival-with-no-enemy-in-range is only recorded here —
                    // completion is finalized by the end-of-tick attack_move
                    // arrival sweep below, never inline. See arrivedThisTick's
                    // declaration comment for why.
                    arrivedThisTick.add(unitName);
                } else {
                    moveTowardPoint(goal.x, goal.y);
                }
                continue;
            }
            if (activeOrder.command === 'take_post' && activeOrder.point) {
                const goal = orderedPoint(u, activeOrder.point);
                const remaining = dist(u, { pos_x: goal.x, pos_y: goal.y });
                const crowded = remaining > f(u.move_speed * move_delta);
                if (!crowded || arrivedInCrowd(u, goal, remaining)) {
                    // From next tick gambits run again, around the place it really got to.
                    const at = crowded ? { x: u.pos_x, y: u.pos_y } : goal;
                    next.posts = { ...next.posts, [unitName]: { ...at, stance: next.posts?.[unitName]?.stance ?? 'hold' } };
                    orders[unitName] = null;
                    commandReceipts.push({ tick: tickCount, unitId: unitName, command: 'take_post', kind: 'order_completed' });
                } else {
                    // Strikes whoever is in the way, without stopping for them.
                    const foe = nearestInReach();
                    if (foe && (combatMode !== 'mechanics_v1' || canAct(mechanicsStates[u.name]))) tryAttack(foe);
                    moveTowardPoint(goal.x, goal.y);
                }
                continue;
            }
            if (activeOrder.command === 'steer' && activeOrder.point) {
                const goal = orderedPoint(u, activeOrder.point);
                const foe = nearestInReach();
                if (foe && (combatMode !== 'mechanics_v1' || canAct(mechanicsStates[u.name]))) tryAttack(foe);
                if (dist(u, { pos_x: goal.x, pos_y: goal.y }) > f(u.move_speed * move_delta)) moveTowardPoint(goal.x, goal.y);
                else if (combatMode !== 'mechanics_v1' || canMove(mechanicsStates[u.name])) { u.pos_x = f(goal.x); u.pos_y = f(goal.y); }
                continue;
            }
            // `stop`: idle.
            continue;
        }

        // ▸ Running back to the squad, or at the enemy in a charge, comes before gambits.
        const squad = post?.squad;
        if (post && squad && (squad.strayed || squad.rush?.run !== undefined)) {
            const foe = nearestInReach();
            const pace = squad.strayed
                ? f(Math.max(u.move_speed, units[squad.leader].move_speed) * SQUAD_TUNING.catchUp)
                : f(u.move_speed * SQUAD_TUNING.rushSpeed);
            const able = combatMode !== 'mechanics_v1' || canAct(mechanicsStates[u.name]);
            if (squad.strayed) {
                if (foe && able) tryAttack(foe);
                setAction('隊へ戻る', squad.leader);
                moveTowardPoint(post.x, post.y, pace);
                continue;
            }
            const rush = squad.rush as NonNullable<typeof squad.rush>;
            const met = foe ? units[foe] : null;
            // Archers stop where they can shoot; everyone else runs until bodies all but touch.
            const close = met !== null && (u.attack_range > SQUAD_TUNING.archerReach || dist(u, met) <= u.radius + met.radius + SQUAD_TUNING.impactGap);
            if (met && close && able && u.attack_range <= SQUAD_TUNING.archerReach && (rush.run ?? 0) >= SQUAD_TUNING.impactAfter) {
                turnTo(u, met.pos_x, met.pos_y);
                const drive = units[squad.leader]?._formation?.shape === 'wedge' ? FORMATION_TUNING.wedgeImpact : 1;
                const impact = Math.round(SQUAD_TUNING.impactDamage * drive);
                wound(u.name, 'charge', met, impact, bear(met, u, impact));
                if (!met._dead) throwBack(met, u, SQUAD_TUNING.impactKnockback * drive);
            }
            const near = findNearestEnemy();
            const prey = u.attack_range <= SQUAD_TUNING.archerReach && near && dist(u, units[near]) <= SQUAD_TUNING.impactSeek ? units[near] : null;
            const arrived = !prey && dist(u, postAt) <= Math.max(u.radius, f(pace * move_delta));
            const { run, ...stopped } = rush;
            if (!close && !arrived) {
                setAction('突撃');
                if (prey) moveTowardPoint(prey.pos_x, prey.pos_y, pace);
                else moveTowardPoint(post.x, post.y, pace);
            }
            next.posts = { ...next.posts, [unitName]: { ...post, squad: { ...squad, rush: close || arrived ? stopped : { ...rush, run: f((run ?? 0) + pace * move_delta) } } } };
            continue;
        }

        // ▸ Archers keep up with a leader who walks on: a parting shot only at blades, and only while near enough to catch up.
        if (post && squad && !squad.rush && u.attack_range > SQUAD_TUNING.archerReach && dangerHere() === null) {
            const outranged = aliveOnTeam(enemyTeam).some(foe => foe.attack_range > SQUAD_TUNING.archerReach && dist(u, foe) <= reachOf(foe, u));
            const walking = tickCount - (units[squad.leader]?._stride?.tick ?? -1e9) <= SQUAD_TUNING.walkingTicks;
            const lag = dist(u, postAt);
            if (walking && lag > SQUAD_TUNING.archerLag) {
                const mark = !outranged && lag <= SQUAD_TUNING.archerParting ? nearestInReach() : null;
                if (mark && (combatMode !== 'mechanics_v1' || canAct(mechanicsStates[u.name]))) tryAttack(mark);
                setAction('隊長を追う', squad.leader);
                moveTowardPoint(post.x, post.y, f(Math.max(u.move_speed, units[squad.leader].move_speed) * 1.15));
                continue;
            }
            const blade = aliveOnTeam(enemyTeam).filter(foe => foe.attack_range <= SQUAD_TUNING.archerReach && dist(u, foe) - u.radius - foe.radius <= SQUAD_TUNING.archerShy)
                .reduce<CombatUnitState | null>((best, foe) => (best && dist(u, best) <= dist(u, foe) ? best : foe), null);
            if (blade && u._cooldown_timer > 0) {
                const gap = dist(u, blade) || 1;
                const back = { x: f(u.pos_x + ((u.pos_x - blade.pos_x) / gap) * 20), y: f(u.pos_y + ((u.pos_y - blade.pos_y) / gap) * 20) };
                if (dist({ ...u, pos_x: back.x, pos_y: back.y }, postAt) < leash && clearWalk(field as CompiledBattlefield, u.radius, { x: u.pos_x, y: u.pos_y }, back)) {
                    setAction('間合いを取る', blade.name);
                    moveTowardPoint(back.x, back.y);
                    continue;
                }
            }
        }

        const gambits = (u.gambits && u.gambits.length > 0) ? u.gambits : getGambits(u.role);
        let ruleMatched = false;

        const runAction = (rule: any) => {
            const action = rule.action;
            const param = rule.param || 0.0;
            
            if (action === "attack_nearest") {
                const en = findNearestEnemy();
                if (!en) { setAction("待機"); return; }
                if (inReach(u, units[en])) {
                    setAction("攻撃", en);
                    tryAttack(en);
                } else {
                    setAction("接近", en);
                    moveToward(en);
                }
            } else if (action === "attack_weakest") {
                const en = findWeakestEnemy();
                if (!en) { setAction("待機"); return; }
                if (inReach(u, units[en])) {
                    setAction("攻撃", en);
                    tryAttack(en);
                } else {
                    setAction("接近", en);
                    moveToward(en);
                }
            } else if (action === "focus_fire") {
                let en: string | null = focusTarget[u.team] || null;
                if (!en || !isAlive(en) || (post && !aliveEnemies.includes(units[en]))) {
                    en = findNearestEnemy();
                }
                if (!en) { setAction("待機"); return; }
                if (inReach(u, units[en])) {
                    setAction("攻撃", en);
                    tryAttack(en);
                } else {
                    setAction("接近", en);
                    moveToward(en);
                }
            } else if (action === "protect_ally") {
                const ally = findThreatenedBackline(param || 150.0);
                if (!ally) {
                    const en = findNearestEnemy();
                    if (!en) { setAction("待機"); return; }
                    if (inReach(u, units[en])) {
                        setAction("攻撃", en);
                        tryAttack(en);
                    } else {
                        setAction("接近", en);
                        moveToward(en);
                    }
                    return;
                }
                const threat = findNearestEnemyTo(units[ally].pos_x, units[ally].pos_y);
                if (!threat) {
                    const en = findNearestEnemy();
                    if (!en) { setAction("待機"); return; }
                    if (inReach(u, units[en])) {
                        setAction("攻撃", en);
                        tryAttack(en);
                    } else {
                        setAction("接近", en);
                        moveToward(en);
                    }
                    return;
                }
                if (inReach(u, units[threat])) {
                    setAction("護衛(迎撃)", threat);
                    tryAttack(threat);
                    return;
                }
                const au = units[ally];
                const tu = units[threat];
                const dx = f(tu.pos_x - au.pos_x);
                const dy = f(tu.pos_y - au.pos_y);
                const d = dist(au, tu);
                let guard_x = au.pos_x;
                let guard_y = au.pos_y;
                if (d > 0) {
                    guard_x += (dx / d) * (au.radius * 2.0 + 16.0);
                    guard_y += (dy / d) * (au.radius * 2.0 + 16.0);
                }
                setAction("護衛", ally);
                const mx = f(guard_x - u.pos_x);
                const my = f(guard_y - u.pos_y);
                const md = f(Math.sqrt(f(f(mx * mx) + f(my * my))));
                if (md > 2.0) {
                    // An enemy standing exactly on the ally gives no ally-to-threat
                    // direction (0 / 0), which used to make the guard's position NaN
                    // for the rest of the battle. Walk to the ally instead.
                    const stepX = d > 0 ? dx / d : mx / md;
                    const stepY = d > 0 ? dy / d : my / md;
                    u.pos_x = f(u.pos_x + stepX * u.move_speed * move_delta);
                    u.pos_y = f(u.pos_y + stepY * u.move_speed * move_delta);
                }
                clampToBattlefield(u);
            } else if (action === "retreat") {
                const en = findNearestEnemy();
                if (!en) { setAction("待機"); return; }
                setAction("後退", en);
                const tu = units[en];
                const dx = u.pos_x - tu.pos_x;
                const dy = u.pos_y - tu.pos_y;
                const d = dist(u, tu);
                if (d > 0) {
                    u.pos_x = f(u.pos_x + (dx / d) * u.move_speed * move_delta);
                    u.pos_y = f(u.pos_y + (dy / d) * u.move_speed * move_delta);
                }
                clampToBattlefield(u);
            } else if (action === "retreat_to_safe") {
                const factor = rule.factor || 1.3;
                const en = findNearestEnemy();
                if (!en) { setAction("待機"); return; }
                const tu = units[en];
                const safe = Math.max(150.0, tu.attack_range * factor);
                const d = dist(u, tu);
                if (d >= safe) {
                    setAction("待機(警戒)", en);
                } else {
                    setAction("後退", en);
                    if (d > 0) {
                        const dx = u.pos_x - tu.pos_x;
                        const dy = u.pos_y - tu.pos_y;
                        u.pos_x = f(u.pos_x + (dx / d) * u.move_speed * move_delta);
                    u.pos_y = f(u.pos_y + (dy / d) * u.move_speed * move_delta);
                    }
                    clampToBattlefield(u);
                }
            } else if (action === "flee_to_healer") {
                const factor = rule.factor || 1.3;
                const medic = findNearestHealer();
                if (!medic) {
                    const en = findNearestEnemy();
                    if (!en) { setAction("待機"); return; }
                    const tu = units[en];
                    const safe = Math.max(150.0, tu.attack_range * factor);
                    const d = dist(u, tu);
                    if (d >= safe) {
                        setAction("待機(警戒)", en);
                    } else {
                        setAction("後退", en);
                        const dx = u.pos_x - tu.pos_x;
                        const dy = u.pos_y - tu.pos_y;
                        if (d > 0) {
                            u.pos_x = f(u.pos_x + (dx / d) * u.move_speed * move_delta);
                    u.pos_y = f(u.pos_y + (dy / d) * u.move_speed * move_delta);
                        }
                        clampToBattlefield(u);
                    }
                    return;
                }
                const mu = units[medic];
                const d = dist(u, mu);
                if (d > 48.0) {
                    setAction("後退", medic);
                    const dx = mu.pos_x - u.pos_x;
                    const dy = mu.pos_y - u.pos_y;
                    if (field) {
                        moveTowardPoint(mu.pos_x, mu.pos_y);
                    } else if (d > 0) {
                        u.pos_x = f(u.pos_x + (dx / d) * u.move_speed * move_delta);
                    u.pos_y = f(u.pos_y + (dy / d) * u.move_speed * move_delta);
                    }
                    clampToBattlefield(u);
                } else {
                    setAction("待機(警戒)", medic);
                }
            } else if (action === "heal_self") {
                if (u.hp >= u.max_hp) {
                    setAction("待機");
                    return;
                }
                setAction("自己回復", u.name);
                if (u._cooldown_timer <= 0.0) {
                    u._cooldown_timer = u.attack_cooldown;
                    if (combatMode === 'mechanics_v1' && u.healAbility) {
                        const result = resolveMechanics({ ability: u.healAbility, attacker: mechanicsStates[u.name], target: mechanicsStates[u.name], statuses: spec.mechanics?.statuses || [] });
                        mechanicsStates[u.name] = result.target; u.hp = result.target.hp;
                        const amount = result.receipts.filter(receipt => receipt.kind === 'healed').reduce((sum, receipt) => sum + (receipt.amount || 0), 0);
                        for (const receipt of result.receipts) mechanicsReceipts.push({ tick: tickCount, unit: u.name, target: u.name, receipt });
                        if (amount > 0) heals.push({ tick: tickCount, unit: u.name, source: u.name, amount });
                        return;
                    }
                    const amount = Math.min(u.max_hp - u.hp, u.heal_power);
                    u.hp += amount;
                    if (amount > 0) {
                        heals.push({ tick: tickCount, unit: u.name, source: u.name, amount });
                    }
                }
            } else if (action === "heal_lowest_hp_ally") {
                const ally = findWoundedAlly(param || 0.7);
                if (!ally) { setAction("待機"); return; }
                const au = units[ally];
                if (inReach(u, au)) {
                    setAction("回復", ally);
                    if (u._cooldown_timer <= 0.0) {
                        u._cooldown_timer = u.attack_cooldown;
                        if (combatMode === 'mechanics_v1' && u.healAbility) {
                            const result = resolveMechanics({ ability: u.healAbility, attacker: mechanicsStates[u.name], target: mechanicsStates[ally], statuses: spec.mechanics?.statuses || [] });
                            mechanicsStates[ally] = result.target; au.hp = result.target.hp;
                            const amount = result.receipts.filter(receipt => receipt.kind === 'healed').reduce((sum, receipt) => sum + (receipt.amount || 0), 0);
                            for (const receipt of result.receipts) mechanicsReceipts.push({ tick: tickCount, unit: u.name, target: ally, receipt });
                            if (amount > 0) heals.push({ tick: tickCount, unit: ally, source: u.name, amount });
                            return;
                        }
                        const amount = Math.min(au.max_hp - au.hp, u.heal_power);
                        au.hp += amount;
                        if (amount > 0) {
                            heals.push({ tick: tickCount, unit: ally, source: u.name, amount });
                        }
                    }
                } else {
                    setAction("接近(回復)", ally);
                    moveToward(ally);
                }
            } else if (action === "move_to_nearest_enemy") {
                const en = findNearestEnemy();
                if (!en) { setAction("待機"); return; }
                setAction("接近", en);
                moveToward(en);
            } else if (action === "flank") {
                const gap = opening();
                if (!gap) { setAction("待機"); return; }
                setAction("回り込み", gap.foe.name);
                if (inReach(u, gap.foe)) { tryAttack(gap.foe.name); return; }
                const near = nearestInReach();
                if (near) tryAttack(near);
                if (combatMode === 'mechanics_v1' && !canMove(mechanicsStates[u.name])) return;
                // Of the ways that stay clear of every warning, the one that gets nearest to its back.
                const { dirX, dirY } = gap.blast.fan as Fan;
                const back = { pos_x: gap.foe.pos_x - dirX * gap.foe.radius, pos_y: gap.foe.pos_y - dirY * gap.foe.radius };
                const stride = Math.min(24, Math.max(6, dist(u, back)));
                let best: FieldPoint | null = null;
                let least = dist(u, back);
                for (let turn = 0; turn < 32; turn++) {
                    const way = directionAt(turn * 11.25);
                    const x = f(u.pos_x + way.x * stride);
                    const y = f(u.pos_y + way.y * stride);
                    const left = dist({ pos_x: x, pos_y: y }, back);
                    if (left >= least || threatenedAt(x, y) || threatenedAt(f(u.pos_x + way.x * stride / 2), f(u.pos_y + way.y * stride / 2))) continue;
                    if (field && !clearWalk(field, u.radius, { x: u.pos_x, y: u.pos_y }, { x, y })) continue;
                    least = left;
                    best = way;
                }
                if (best) {
                    u.pos_x = f(u.pos_x + best.x * u.move_speed * move_delta);
                    u.pos_y = f(u.pos_y + best.y * u.move_speed * move_delta);
                }
            } else if (action === "break_away") {
                setAction("離脱");
                if (combatMode === 'mechanics_v1' && !canMove(mechanicsStates[u.name])) return;
                // Of sixteen ways, the one that ends farthest from the press as a whole and under no blow.
                // Weighed by closeness, not counted, or it would circle the crowd's edge.
                const stride = 70;
                let best: FieldPoint | null = null;
                let least = Infinity;
                for (let turn = 0; turn < 16; turn++) {
                    const way = directionAt(turn * 22.5);
                    const at = { x: f(u.pos_x + way.x * stride), y: f(u.pos_y + way.y * stride) };
                    if (field && !clearWalk(field, u.radius, { x: u.pos_x, y: u.pos_y }, at)) continue;
                    const there = { ...u, pos_x: at.x, pos_y: at.y };
                    const crowd = aliveOnTeam(enemyTeam).reduce((sum, eu) => { const away = dist(there, eu); return sum + (eu.presses ? 1 / Math.max(1, away * away) : 0); }, 0);
                    const cost = crowd + ((next.pending || []).some(blast => threatens(blast, there)) ? 100 : 0);
                    if (cost < least) { least = cost; best = at; }
                }
                if (best) moveTowardPoint(best.x, best.y);
            } else if (action === "call_squad") {
                setAction("集合の号令");
                const short = Math.max(0, param - squadOf(u.name).members.length);
                for (const ally of unattached().sort((a, b) => dist(u, a) - dist(u, b)).slice(0, short)) joinSquad(next, ally, u.name);
            } else if (action === "form_ring" || action === "form_own") {
                setAction("陣形の号令");
                formUp(next, u, action === "form_ring" ? 'ring' : u.formation ?? 'ring');
            } else if (action === "charge_squad") {
                const goal = quarry();
                const en = findNearestEnemy();
                const at = goal && dist(u, goal) < SQUAD_TUNING.rushLeash * 2 ? goal : en ? units[en] : null;
                if (!at) { setAction("待機"); return; }
                setAction("突撃の号令", at.name);
                for (const member of squadOf(u.name).members) sendCharging(next, member, { x: at.pos_x, y: at.pos_y }, tickCount);
            } else if (action === "circle_quarry") {
                const goal = quarry();
                if (!goal) { setAction("待機"); return; }
                setAction("回り込み", goal.name);
                // Round to whichever flank is nearer, closing in a little, but clear of its reach.
                const near = goal.radius + 75;
                const from = toCarrier({ x: goal.face_x ?? 0, y: goal.face_y ?? 1 }, { x: u.pos_x - goal.pos_x, y: u.pos_y - goal.pos_y });
                const ahead = toWorld(toWorld({ x: goal.face_x ?? 0, y: goal.face_y ?? 1 }, from), directionAt(from.y < 0 ? -35 : 35));
                const away = Math.max(near, dist(u, goal) * 0.9);
                moveTowardPoint(f(goal.pos_x + ahead.x * away), f(goal.pos_y + ahead.y * away));
            } else if (action === "advance_on_quarry") {
                const goal = quarry();
                if (!goal) { setAction("待機"); return; }
                setAction("進軍", goal.name);
                moveTowardPoint(goal.pos_x, goal.pos_y);
            } else if (action === "unleash_sweep") {
                setAction("大技");
                // The weapon phase below swings it this very tick, the way the unit faces.
                next.fireOrders = { ...next.fireOrders, [u.name]: { x: f(u.pos_x + (u.face_x ?? 0)), y: f(u.pos_y + (u.face_y ?? 1)) } };
            } else if (action === "leave_danger") {
                const blast = dangerHere();
                if (!blast) { setAction("待機"); return; }
                setAction("退避");
                if (combatMode === 'mechanics_v1' && !canMove(mechanicsStates[u.name])) return;
                // Dead centre has no nearest way out; any will do, so go back the way it faces from.
                // One decision per warning: changing its mind halfway looks like dithering.
                const kept = u._evade && u._evade.unit === blast.unit && u._evade.startTick === blast.startTick ? u._evade : null;
                const away = kept ?? wayToSafety(blast) ?? toWorld({ x: u.face_x ?? 0, y: u.face_y ?? 1 }, { x: -1, y: 0 });
                u.pos_x = f(u.pos_x + away.x * u.move_speed * move_delta);
                u.pos_y = f(u.pos_y + away.y * u.move_speed * move_delta);
                u._evade = { unit: blast.unit, startTick: blast.startTick, x: away.x, y: away.y };
                leavingDanger = true;
            } else if (action === "climb_tower") {
                const tower = findTowerToClimb(Infinity);
                if (!tower) { setAction("待機"); return; }
                setAction("登る", tower.id);
                moveTowardPoint(tower.x, tower.y);
            } else if (action === "assault_objective" || action === "assault_tower") {
                const object = action === "assault_tower" ? findTowerToBreak() : findObjectToBreak();
                if (!object) { setAction("待機"); return; }
                if (action === "assault_tower") u._razing = object.id;
                const at = nearestPointOn(object, { x: u.pos_x, y: u.pos_y });
                // Ground is tracked per cell, so a walker may be stopped up to one cell short.
                const reach = u.radius + (field?.cell ?? 0) + Math.max(u.attack_range, BATTLEFIELD_TUNING.contactReach);
                if (dist(u, { pos_x: at.x, pos_y: at.y }) > reach) {
                    setAction("進軍", object.id);
                    moveTowardPoint(at.x, at.y);
                    return;
                }
                setAction("破壊", object.id);
                turnTo(u, at.x, at.y);
                if (u._cooldown_timer > 0.0) return;
                u._cooldown_timer = u.attack_cooldown;
                if (combatMode === 'mechanics_v1' && !canAct(mechanicsStates[u.name])) return;
                const hp = Math.max(0, (next.objects?.[object.id] ?? 0) - Math.max(1, u.attack));
                objectHits.push({ tick: tickCount, unit: u.name, object: object.id, damage: (next.objects?.[object.id] ?? 0) - hp, hp });
                next.objects = { ...next.objects, [object.id]: hp };
            } else {
                setAction("待機");
            }
        };

        /** Tactics: the first line that finds somebody and is ready. See combatTacticsCore. */
        const followTactics = (ground: CompiledBattlefield, tactics: Tactic[]) => {
            const stunned = (unit: CombatUnitState) => combatMode === 'mechanics_v1' && !canAct(mechanicsStates[unit.name]);
            if (stunned(u)) { setAction('ひるみ'); return; }
            const gap = (a: CombatUnitState, b: CombatUnitState) => dist(a, b) - a.radius - b.radius;
            const view: TacticView<CombatUnitState> = {
                self: u, foes: aliveEnemies, friends: aliveAllies, gap, stunned,
                fallen: roster.filter(unit => unit._dead && unit.team === u.team),
                preparing: unit => unit._cast !== undefined || windingUp(unit),
                marked: focusTarget[u.team] ?? null,
                frail: isBackline,
            };
            const skillOf = (id: string) => u.skills?.find(skill => skill.id === id);
            const loud = taunter();
            let line = -1;
            let mark: CombatUnitState | null = null;
            for (let i = 0; i < tactics.length && line < 0; i++) {
                const tactic = tactics[i];
                if (tactic.off || (u._cast && i > u._cast.rule)) continue;
                if (tactic.use === 'dodge') { if (dangerHere()) line = i; continue; }
                if ((u._ready?.[tactic.use] ?? 0) > tickCount) continue;
                mark = pickTarget(view, tactic);
                if (mark && loud && mark.team !== u.team && skillOf(tactic.use)?.on !== 'self') mark = loud;
                if (mark) line = i;
            }
            const move = line < 0 ? '' : tactics[line].use;
            if (u._cast && move !== 'dodge') {
                const cast = u._cast;
                const skill = skillOf(cast.skill);
                const target = units[cast.target];
                if (!skill || !target || (skill.on === 'fallen') !== target._dead) { breakCast(u); return; }
                u._tactic = cast.rule;
                if (target !== u) turnTo(u, target.pos_x, target.pos_y);
                if (tickCount >= cast.endTick) { delete u._cast; land(skill, target); }
                return;
            }
            if (u._tactic !== line) {
                u._tactic = line;
                evaluations.push({ tick: tickCount, unit: u.name, cond: line < 0 ? 'fallback' : tactics[line].target, rule_action: line < 0 ? '待機' : move, line });
            }
            if (line < 0) { setAction('待機'); return; }
            if (move === 'dodge') { if (u._cast) breakCast(u); runAction({ action: 'leave_danger' }); return; }
            if (move === 'back_off') { runAction({ action: 'retreat' }); return; }
            const target = mark as CombatUnitState;
            if (move === 'attack') {
                const reaches = inReach(u, target);
                setAction(reaches ? '攻撃' : '接近', target.name);
                if (reaches) tryAttack(target.name); else moveToward(target.name);
                return;
            }
            const skill = skillOf(move) as Skill;
            const on = skill.on === 'self' ? u : target;
            setAction(skill.id, on.name);
            if (on !== u) {
                const apart = gap(u, on);
                if (apart > skill.range || (apart > BATTLEFIELD_TUNING.contactReach && !clearShot(ground, { x: u.pos_x, y: u.pos_y }, { x: on.pos_x, y: on.pos_y }))) {
                    moveTowardPoint(on.pos_x, on.pos_y);
                    return;
                }
                turnTo(u, on.pos_x, on.pos_y);
            }
            if (u._cooldown_timer > 0) return;
            const castTicks = Math.round((skill.castSeconds ?? 0) / delta);
            if (castTicks === 0) { land(skill, on); return; }
            u._cast = { skill: skill.id, target: on.name, rule: line, startTick: tickCount, endTick: tickCount + castTicks };
            skillEvents.push({ tick: tickCount, unit: u.name, skill: skill.id, target: on.name, phase: 'cast', x: on.pos_x, y: on.pos_y, ...(skill.radius ? { radius: skill.radius } : {}) });
        };
        const land = (skill: Skill, on: CombatUnitState) => {
            u._ready = { ...u._ready, [skill.id]: tickCount + Math.round(skill.cooldownSeconds / delta) };
            u._cooldown_timer = SKILL_RECOVERY_SECONDS;
            skillEvents.push({ tick: tickCount, unit: u.name, skill: skill.id, target: on.name, phase: 'done', x: on.pos_x, y: on.pos_y, ...(skill.radius ? { radius: skill.radius } : {}) });
            const radius = skill.radius ?? 0;
            const reached = radius > 0 ? roster.filter(unit => unit === on || (!unit._dead && unit.team === on.team && dist(unit, on) - unit.radius <= radius)) : [on];
            for (const unit of reached) {
                if (skill.damage) {
                    const reeling = combatMode === 'mechanics_v1' && !canAct(mechanicsStates[unit.name]);
                    const amount = Math.round(skill.damage * (reeling ? skill.stunnedBonus ?? 1 : 1));
                    focusTarget[u.team] = on.name;
                    wound(u.name, skill.id, unit, amount + (skill.pierce ? unit.defense : 0), skill.pierce ? 1 : bear(unit, u, amount, skill.range > SQUAD_TUNING.archerReach));
                }
                if (unit._dead && !skill.revive) continue;
                if (skill.interrupts || skill.stunSeconds) {
                    if (unit._cast) breakCast(unit);
                    if (next.pending) next.pending = next.pending.filter(blast => !blast.fan || blast.unit !== unit.name);
                }
                // Officers shrug off a stun, but not the interruption.
                if (skill.stunSeconds && !unit.officer && combatMode === 'mechanics_v1') {
                    const state = mechanicsStates[unit.name];
                    mechanicsStates[unit.name] = { ...state, statuses: [...(state.statuses || []).filter(status => status.id !== 'stun'), { id: 'stun', remainingSeconds: skill.stunSeconds, intensity: 1 }] };
                }
                const gain = skill.revive && unit._dead ? Math.max(1, Math.round(unit.max_hp * skill.revive)) : skill.heal ? Math.min(unit.max_hp - unit.hp, skill.heal) : 0;
                if (gain > 0) {
                    if (unit._dead) { unit._dead = false; unit.hp = 0; unit._cooldown_timer = 1; delete unit._cast; }
                    unit.hp += gain;
                    if (combatMode === 'mechanics_v1') mechanicsStates[unit.name] = { ...mechanicsStates[unit.name], hp: unit.hp };
                    heals.push({ tick: tickCount, unit: unit.name, source: u.name, amount: gain });
                }
                if (skill.ward && combatMode === 'mechanics_v1') {
                    const amount = Math.max(mechanicsStates[unit.name].barrier?.amount ?? 0, skill.ward);
                    mechanicsStates[unit.name] = { ...mechanicsStates[unit.name], barrier: { amount, blocksVectors: ['physical', 'magical'], blocksStatusApplication: false } };
                }
            }
            if (skill.taunt) for (const foe of aliveOnTeam(enemyTeam)) {
                if (dist(u, foe) - u.radius - foe.radius <= skill.taunt.radius) foe._taunt = { by: u.name, until: tickCount + Math.round(skill.taunt.seconds / delta) };
            }
        };

        if (field && u.tactics) { followTactics(field, u.tactics); ruleMatched = true; }
        else for (const rule of gambits) {
            if (checkCond(rule) && postAllows(rule)) {
                const sig = rule.cond + "|" + rule.action;
                if (lastEvals[u.name] !== sig) {
                    evaluations.push({
                        tick: tickCount,
                        unit: u.name,
                        cond: rule.cond,
                        rule_action: rule.action
                    });
                    lastEvals[u.name] = sig;
                }
                runAction(rule);
                ruleMatched = true;
                break;
            }
        }

        if (!ruleMatched) {
            const sig = "fallback|待機";
            if (lastEvals[u.name] !== sig) {
                evaluations.push({
                    tick: tickCount,
                    unit: u.name,
                    cond: "fallback",
                    rule_action: "待機"
                });
                lastEvals[u.name] = sig;
            }
            setAction("待機");
        }
        // Whoever minds warnings at all does not walk into one either.
        if (next.pending?.length && !leavingDanger && (u.pos_x !== turnStart.pos_x || u.pos_y !== turnStart.pos_y)
            && gambits.some((rule: { cond?: string }) => rule.cond === 'danger_here')
            && threatenedAt(u.pos_x, u.pos_y) && !threatenedAt(turnStart.pos_x, turnStart.pos_y)) {
            u.pos_x = turnStart.pos_x;
            u.pos_y = turnStart.pos_y;
        }
        if (post) {
            if (returnToPost) moveTowardPoint(post.x, post.y);
            const strayed = dist(u, postAt);
            if (!leavingDanger && strayed > leash && strayed > dist(turnStart, postAt)) { u.pos_x = turnStart.pos_x; u.pos_y = turnStart.pos_y; }
        }
    }
    // ▸ Slow bodies turn first and then move the way they face, on whatever drives are left.
    if (field) roster.forEach((unit, index) => {
        // Mid wind-up the body stays put, so that the warning stays in front of it.
        if (unit.turnDegrees === undefined || unit._dead || windingUp(unit)) return;
        const start = startOfTick[index];
        const step = { x: f(unit.pos_x - start.x), y: f(unit.pos_y - start.y) };
        const moved = step.x !== 0 || step.y !== 0;
        const wish = moved ? step : turnWishes.get(unit);
        if (!wish || (wish.x === 0 && wish.y === 0)) return;
        const left = unit._parts ?? {};
        const parts = unit.parts ?? [];
        const face = { x: unit.face_x ?? 0, y: unit.face_y ?? 1 };
        const drive = driveLeft(parts, left);
        const turned = drive > 0 ? traverse({ id: 'body', damage: 1, range: 1, cooldownSeconds: 1, turnDegrees: unit.turnDegrees * turnLeft(parts, left) }, { x: 1, y: 0 }, toCarrier(face, wish), delta) : { x: 1, y: 0 };
        const heading = toWorld(face, turned);
        unit.face_x = heading.x;
        unit.face_y = heading.y;
        if (!moved) return;
        const aligned = toCarrier(heading, step).x > 0.8;
        unit.pos_x = f(start.x + (aligned ? step.x * drive : 0));
        unit.pos_y = f(start.y + (aligned ? step.y * drive : 0));
    });
    // ▸ Mounted weapons, after everyone has moved: each picks its own target, turns, and fires once it bears.
    if (field && ctx.armed) {
        const startOf = new Map(roster.map((unit, index) => [unit, startOfTick[index]]));
        roster.forEach(unit => {
            if (unit._dead || !unit.weapons?.length) return;
            const able = combatMode !== 'mechanics_v1' || canAct(mechanicsStates[unit.name]);
            const face = { x: unit.face_x ?? 0, y: unit.face_y ?? 1 };
            const here = { x: unit.pos_x, y: unit.pos_y };
            const ordered = orders[unit.name]?.command === 'attack_target' ? orders[unit.name]?.targetId : undefined;
            let busy = windingUp(unit);
            const before = unit._weapons ?? unit.weapons.map(restingWeapon);
            unit._weapons = unit.weapons.map((weapon, slot) => {
                const timer = Math.max(0, before[slot].timer - delta);
                const aim = { x: before[slot].aimX, y: before[slot].aimY };
                if (!able || busy || (weapon.part !== undefined && unit._parts?.[weapon.part] === 0)) return { timer, aimX: aim.x, aimY: aim.y };
                const sweep = weapon.sweepDegrees;
                const flightTicks = isLobbed(weapon) ? Math.max(1, Math.round((weapon.flightSeconds ?? 0) / delta)) : 0;
                const windupTicks = Math.round((weapon.windupSeconds ?? 0) / delta);
                const radius = weapon.blastRadius ?? 0;
                const bearing = (at: FieldPoint) => toCarrier(face, { x: at.x - here.x, y: at.y - here.y });
                const usable = (at: FieldPoint, gap: number): boolean => gap <= weapon.range && gap >= (weapon.minRange ?? 0)
                    && withinArc(weapon, bearing(at)) && (weapon.arcing === true || clearShot(field, here, at));

                const swung = (to: FieldPoint) => traverse(unit._parts && weapon.turnDegrees ? { ...weapon, turnDegrees: weapon.turnDegrees * turnLeft(unit.parts ?? [], unit._parts) } : weapon, aim, to, delta);
                // Until its shell lands, a barrel stays on the spot it fired at.
                const inFlight = flightTicks ? next.pending?.find(shell => shell.unit === unit.name && shell.weapon === weapon.id && shell.impactTick > tickCount) : undefined;
                if (inFlight) {
                    const held = withinArc(weapon, bearing(inFlight)) ? swung(bearing(inFlight)) : aim;
                    return { timer, aimX: held.x, aimY: held.y };
                }

                const told = isAimed(weapon) ? next.fireOrders?.[unit.name] : undefined;
                let at: FieldPoint | null = null;
                let target: CombatUnitState | null = null;
                if (told && (sweep !== undefined ? withinArc(weapon, bearing(told)) : usable(told, dist(unit, { pos_x: told.x, pos_y: told.y }) - unit.radius))) at = told;
                if (!at && !weapon.manual) {
                    let best = Infinity;
                    for (const enemy of aliveOnTeam(1 - unit.team)) {
                        // Shells are aimed where the enemy will be if it keeps walking.
                        const start = startOf.get(enemy) as FieldPoint;
                        const spot = flightTicks
                            ? { x: f(enemy.pos_x + (enemy.pos_x - start.x) * flightTicks), y: f(enemy.pos_y + (enemy.pos_y - start.y) * flightTicks) }
                            : { x: enemy.pos_x, y: enemy.pos_y };
                        const gap = dist(unit, { pos_x: spot.x, pos_y: spot.y }) - unit.radius - (flightTicks ? 0 : enemy.radius);
                        const rank = enemy.name === ordered ? -1 : gap;
                        if (rank >= best || !usable(spot, gap)) continue;
                        // Left to themselves, gunners do not drop shells on their own side. fire_at overrides that.
                        if (radius > 0 && aliveOnTeam(unit.team).some(friend => dist(friend, { pos_x: spot.x, pos_y: spot.y }) - friend.radius <= radius)) continue;
                        best = rank;
                        at = spot;
                        target = enemy;
                    }
                }
                if (!at) return { timer, aimX: aim.x, aimY: aim.y };
                const wanted = weapon.fixed ? directionAt(weapon.mountDegrees ?? 0) : bearing(at);
                const turned = swung(wanted);
                if (timer > 0 || turned !== wanted) return { timer, aimX: turned.x, aimY: turned.y };

                const knock = weapon.knockback ? { knockback: weapon.knockback } : {};
                const heading = toWorld(face, turned);
                const blast = sweep === undefined
                    ? { unit: unit.name, weapon: weapon.id, x: at.x, y: at.y, radius, edge: weapon.blastEdge ?? 0.25, damage: weapon.damage, ...knock }
                    : { unit: unit.name, weapon: weapon.id, x: here.x, y: here.y, radius: unit.radius + weapon.range, edge: weapon.blastEdge ?? 1, damage: weapon.damage, fan: { dirX: heading.x, dirY: heading.y, degrees: sweep }, ...knock };
                const delayTicks = sweep === undefined ? flightTicks : windupTicks;
                shots.push({ tick: tickCount, unit: unit.name, weapon: weapon.id, fromX: here.x, fromY: here.y, x: at.x, y: at.y, impactTick: tickCount + delayTicks });
                if (told === at && next.fireOrders) {
                    delete next.fireOrders[unit.name];
                    commandReceipts.push({ tick: tickCount, unitId: unit.name, command: 'fire_at', kind: 'order_completed' });
                }
                if (delayTicks) {
                    next.pending = [...(next.pending || []), { ...blast, fromX: here.x, fromY: here.y, startTick: tickCount, impactTick: tickCount + delayTicks }];
                    busy = sweep !== undefined;
                } else if (radius > 0 || sweep !== undefined) burst(blast);
                else if (target && !target._dead) wound(unit.name, weapon.id, target, weapon.damage, bear(target, unit, weapon.damage, true));
                return { timer: weapon.cooldownSeconds, aimX: turned.x, aimY: turned.y };
            });
        });
    }
    // ▸ Officers who fell this tick, by whatever hand, swing morale from the next.
    if (field) for (const death of deaths) {
        const fallen = death.unit === undefined ? undefined : units[death.unit];
        if (fallen?.officer) next.morale = shiftMorale(next.morale ?? 0, fallen.team, fallen.officer);
    }
    // ▸ Siege gauges, once everyone has moved and struck.
    if (field) for (const unit of roster) {
        if (!unit.siege || unit._dead) continue;
        const gauge = unit.siege;
        const close = (foe: CombatUnitState) => foe.presses === true && foe.team !== unit.team && dist(unit, foe) - unit.radius - foe.radius <= gauge.reach;
        const pressing = roster.filter(foe => !foe._dead && close(foe));
        const fallen = deaths.filter(death => death.unit !== undefined && units[death.unit] && close(units[death.unit])).length;
        // Its own big sweep clears the air at once.
        const swept = shots.some(shot => shot.unit === unit.name && unit.weapons?.some(weapon => weapon.id === shot.weapon && weapon.manual));
        const siege = stepSiege(gauge, swept ? 0 : unit._siege ?? 0, swept ? 0 : pressing.length, fallen, delta);
        unit._siege = siege.filled;
        if (siege.strikes) {
            const nearest = pressing.reduce((a, b) => (dist(unit, b) < dist(unit, a) ? b : a));
            wound(nearest.name, 'siege', unit, gauge.damage, 1);
        }
    }
    // ▸ Strength coming back, last of all, so that it never saves anyone a blow already felled.
    if (field) for (const unit of roster) {
        if (unit._dead) continue;
        const leaderName = next.posts?.[unit.name]?.squad?.leader;
        const recovery: Recovery | undefined = unit.recovery ?? (leaderName ? units[leaderName]?.recovery : undefined);
        if (!recovery) continue;
        const hurt = attacks.some(blow => blow.target === unit.name);
        const quiet = !hurt && !roster.some(foe => !foe._dead && foe.team !== unit.team && dist(unit, foe) - unit.radius - foe.radius <= (unit.recovery ? recovery.quietReach : recovery.squadQuietReach));
        unit._quiet = quiet ? (unit._quiet ?? 0) + 1 : 0;
        const dealt = unit.recovery ? attacks.reduce((sum, blow) => sum + (blow.unit === unit.name && units[blow.target]?.team === 1 - unit.team ? blow.damage : 0), 0) : 0;
        const prizes = deaths.filter(death => death.unit !== undefined && units[death.unit]?.officer && units[death.unit].team !== unit.team).length + partsBroken.filter(foe => foe.team !== unit.team).length;
        const amount = Math.min(unit.max_hp - unit.hp, pointsBack(dealt * recovery.leech) + prizes * pointsBack(unit.max_hp * recovery.spoils)
            + (restTells(recovery, unit._quiet, delta) ? pointsBack(unit.max_hp * recovery.restPerSecond) : 0));
        if (amount <= 0) continue;
        unit.hp += amount;
        if (combatMode === 'mechanics_v1') mechanicsStates[unit.name] = { ...mechanicsStates[unit.name], hp: unit.hp };
        heals.push({ tick: tickCount, unit: unit.name, source: unit.name, amount });
    }
    if (combatMode === 'mechanics_v1') {
        // Anyone already dead is a defeated caster, so their lethal timers lift this tick.
        const defeatedIds = participantOrder.filter(name => units[name] && units[name]._dead);
        for (const name of Object.keys(mechanicsStates)) {
            if (units[name]._dead) continue;
            const tickReceipts: MechanicsReceipt[] = [];
            mechanicsStates[name] = advanceMechanicsState(mechanicsStates[name], delta, { statuses: spec.mechanics?.statuses || [], receipts: tickReceipts, defeatedIds });
            for (const receipt of tickReceipts) mechanicsReceipts.push({ tick: tickCount, unit: name, receipt });
            units[name].hp = mechanicsStates[name].hp;
            if (units[name].hp <= 0) {
                units[name].hp = 0; units[name]._dead = true;
                deaths.push({ tick: tickCount, unit: name });
            }
        }
    }
    // A swing ends with whoever was winding it up, warning and all. A shell already in the air still lands.
    if (next.pending?.some(blast => blast.fan && units[blast.unit]?._dead)) {
        next.pending = next.pending.filter(blast => !blast.fan || !units[blast.unit]?._dead);
    }
    if (field) {
        // Units acted as if the ground were open. Hold each to what it can cross,
        // then push bodies apart. The dead no longer take up room.
        const bodies: ContactBody[] = [];
        const standing = roster.filter((unit, index) => {
            const wantedX = unit.pos_x;
            const wantedY = unit.pos_y;
            unit.pos_x = startOfTick[index].x;
            unit.pos_y = startOfTick[index].y;
            if (unit._dead) return false;
            const moved = wantedX !== unit.pos_x || wantedY !== unit.pos_y;
            const order = orders[unit.name];
            // Told to stand here (a held post, or `stop`) beats having merely paused to
            // strike, or the ranks behind an attacker would shove a held line back.
            const planted = order ? order.command === 'stop' || order.command === 'steer' : next.posts?.[unit.name]?.stance === 'hold' && !next.posts[unit.name].squad;
            const footing = unit.move_speed === 0 ? 3 : planted ? 2 : moved ? 0 : 1;
            if (moved) {
                turnTo(unit, wantedX, wantedY);
                placeOnGround(field, unit, wantedX, wantedY);
            }
            const travelling = !!order && (order.command === 'move_to' || order.command === 'take_post' || (order.command === 'steer' && moved) || (order.command === 'attack_move' && !order.engaging));
            const crew = next.posts?.[unit.name]?.squad?.leader;
            bodies.push({ pos_x: unit.pos_x, pos_y: unit.pos_y, radius: unit.radius, team: unit.team, footing, travelling, slipping: moved && (unit.lightFooted === true || !!next.posts?.[unit.name]?.squad?.strayed), ...(unit._formation ? { leads: unit.name } : {}), ...(crew && units[crew]?._formation ? { follows: crew } : {}) });
            return true;
        });
        separateBodies(field, bodies);
        standing.forEach((unit, index) => { unit.pos_x = bodies[index].pos_x; unit.pos_y = bodies[index].pos_y; });
    }
    // --- end extracted tick body ---------------------------------------------

    // ▸ attack_target target-death sweep (Codex review on PR #35): when
    // multiple units hold attack_target on the same enemy, a unit later in
    // participantOrder can land the killing blow (or the mechanics_v1
    // lethal-timer sweep can) AFTER an earlier unit's own per-tick liveness
    // check already passed this same tick — that earlier unit's order would
    // otherwise stay active with no order_completed receipt, and if the
    // defeated unit was the battle's last opponent the omission becomes
    // permanent: combatTerminalOutcome ends the battle before another tick
    // ever runs to notice. Swept once, here, after every unit has acted and
    // mechanics_v1 has resolved, for any attack_target order whose target is
    // no longer alive — including a target that died while its attacker was
    // disabled (canAct/canMove false) and never got to act at all this tick.
    // Skips a unit whose own HOLDER already died this tick; that case is
    // covered by the unit-death interruption pass below instead, with
    // order_interrupted rather than order_completed — the two sweeps never
    // touch the same order, so there is no priority ambiguity between them.
    // Iterates participantOrder, never Object.keys(orders), for the same
    // determinism reason as the sweep below.
    for (const unitName of participantOrder) {
        const activeOrder = orders[unitName];
        if (!activeOrder || activeOrder.command !== 'attack_target' || !activeOrder.targetId) continue;
        const unit = units[unitName];
        if (!unit || unit._dead || unit.hp <= 0) continue;
        const target = units[activeOrder.targetId];
        if (target && !target._dead && target.hp > 0) continue;
        orders[unitName] = null;
        commandReceipts.push({ tick: tickCount, unitId: unitName, command: 'attack_target', kind: 'order_completed', reason: 'target_defeated' });
    }

    // ▸ attack_move arrival sweep: mirrors the attack_target target-death
    // sweep directly above, for the same reason. Arrival eligibility
    // (arrivalEpsilon reached, no living enemy in range *at the holder's own
    // turn*) is recorded in arrivedThisTick during the per-unit loop — but
    // completion is only finalized here, once every unit has acted, so:
    //   (1) a holder that arrives and is then killed later this same tick
    //       correctly falls through to the Unit-death interruption pass below
    //       and receives order_interrupted instead of order_completed;
    //   (2) a holder that recorded arrival with no enemy in range, then had
    //       an enemy move into attack_range later in participantOrder this
    //       same tick, retains the order (rechecked against *final* positions)
    //       instead of completing and resuming gambits while a fight is now
    //       available at the destination.
    // Iterates participantOrder, never arrivedThisTick's own insertion order
    // (a Set has none to rely on anyway), for the same determinism reason as
    // every other sweep here.
    for (const unitName of participantOrder) {
        if (!arrivedThisTick.has(unitName)) continue;
        const activeOrder = orders[unitName];
        if (!activeOrder || activeOrder.command !== 'attack_move') continue;
        const unit = units[unitName];
        if (!unit || unit._dead || unit.hp <= 0) continue;
        // Final-position recheck: any living hostile now inside attack_range
        // keeps the order live so next tick's attack_move branch can fight.
        // Same candidate filter as the mid-tick attack_move scan (participantOrder,
        // living, opposing team, distance ≤ attack_range).
        let enemyInRange = false;
        for (const candidateName of participantOrder) {
            const candidate = units[candidateName];
            if (!candidate || candidate._dead || candidate.hp <= 0 || candidate.team === unit.team) continue;
            if (inReach(unit, candidate)) {
                enemyInRange = true;
                break;
            }
        }
        if (enemyInRange) continue;
        orders[unitName] = null;
        commandReceipts.push({ tick: tickCount, unitId: unitName, command: 'attack_move', kind: 'order_completed' });
    }

    // ▸ Unit-death interruption (design §3, "shared interruptions"): any order
    // still active for a unit that is dead by the end of this tick is cleared
    // with an order_interrupted receipt. Checked once, here, after all of this
    // tick's damage and mechanics resolution, so it catches death from any
    // source (melee tryAttack, resolveMechanics, or the mechanics_v1 lethal-
    // timer sweep above) uniformly, without threading receipt emission through
    // every death call site. Iterates participantOrder, never Object.keys(orders),
    // so this pass's own receipt order never depends on object key insertion order.
    for (const unitName of participantOrder) {
        const activeOrder = orders[unitName];
        if (!activeOrder) continue;
        const unit = units[unitName];
        if (unit && !unit._dead && unit.hp > 0) continue;
        orders[unitName] = null;
        commandReceipts.push({ tick: tickCount, unitId: unitName, command: activeOrder.command, kind: 'order_interrupted' });
    }

    next.tick = tickCount;
    return {
        state: next,
        events: {
            evaluations, decisions, attacks, heals, deaths, focusChanges, mechanicsReceipts, commandReceipts,
            ...(next.objects ? { objectHits } : {}),
            ...(ctx.armed ? { shots, blasts } : {}),
            ...(skillEvents.length ? { skills: skillEvents } : {}),
        },
    };
}

export function resolveCombat(spec: BattleSpec): CombatExpectedOutput {
    const ctx = createCombatStepContext(spec);
    let state = createCombatState(spec);

    const evaluations: CombatEvent[] = [];
    const decisions: CombatEvent[] = [];
    const attacks: CombatEvent[] = [];
    const heals: CombatEvent[] = [];
    const deaths: CombatEvent[] = [];
    const focusChanges: CombatEvent[] = [];
    const mechanicsReceipts: Array<CombatEvent & { receipt: MechanicsReceipt }> = [];
    const commandReceipts: CommandReceipt[] = [];
    const objectHits: ObjectHitEvent[] = [];
    const shots: ShotEvent[] = [];
    const blasts: BlastEvent[] = [];
    const skillEvents: SkillEvent[] = [];

    while (state.tick <= ctx.timeoutTicks) {
        const terminal = combatTerminalOutcome(state, ctx);
        if (terminal) {
            state = { ...state, outcome: terminal };
            break;
        }
        const stepped = stepCombat(state, ctx);
        state = stepped.state;
        evaluations.push(...stepped.events.evaluations);
        decisions.push(...stepped.events.decisions);
        attacks.push(...stepped.events.attacks);
        heals.push(...stepped.events.heals);
        deaths.push(...stepped.events.deaths);
        focusChanges.push(...stepped.events.focusChanges);
        mechanicsReceipts.push(...stepped.events.mechanicsReceipts);
        commandReceipts.push(...stepped.events.commandReceipts);
        objectHits.push(...(stepped.events.objectHits || []));
        shots.push(...(stepped.events.shots || []));
        blasts.push(...(stepped.events.blasts || []));
        skillEvents.push(...(stepped.events.skills || []));
    }

    let outcome = state.outcome;
    if (state.tick > ctx.timeoutTicks && outcome === "") {
        outcome = "Timeout";
    }

    const finalStateUnits = ctx.participantOrder.filter(name => !ctx.field || state.units[name]).map(name => {
        const u = state.units[name];
        return {
            name: u.name,
            hp: u.hp,
            pos_x: u.pos_x,
            pos_y: u.pos_y
        };
    });

    const output: CombatExpectedOutput = {
        evaluations,
        decisions,
        attacks,
        heals,
        deaths,
        focusChanges,
        finalState: { units: finalStateUnits, ...(state.objects ? { objects: state.objects } : {}) },
        outcome
    };
    if (state.objects) output.objectHits = objectHits;
    if (ctx.armed) { output.shots = shots; output.blasts = blasts; }
    if (skillEvents.length) output.skills = skillEvents;
    if (ctx.combatMode === 'mechanics_v1') output.mechanicsReceipts = mechanicsReceipts;
    if (ctx.commandLog.events.length > 0) {
        output.commandReceipts = commandReceipts;
        // Payload is `output` exactly as built above — every field the
        // caller will actually receive, and nothing else — captured before
        // outputBytes/replayHash themselves exist on it, so the hash can
        // never include itself. See CombatExpectedOutput.replayHash's doc
        // comment for the full contract (algorithm, payload, presence rule).
        const outputBytes = stableCombatOutputBytes(output);
        output.outputBytes = outputBytes;
        output.replayHash = createHash('sha256').update(outputBytes).digest('hex');
    }
    return output;
}
