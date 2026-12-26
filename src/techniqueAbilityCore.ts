// A technique as the RTS engine knows abilities, so that the same one can be taken there later. No vscode/fs.
import type { AbilityDefinition, Effect, StatusDefinition, Vector } from './combatAbilityTypes';
import { validateAbilityDefinition, type AbilityValidationResult } from './combatAbilityValidator';
import { techniqueForce, type Technique, type TechniqueAct, type TechniqueKind } from './techniquesCore';

const VECTORS: Record<TechniqueKind, Vector> = { body: 'physical', arcane: 'magical', machine: 'technological', mind: 'mental', venom: 'biological' };
const COOLDOWN = { small: 2, medium: 6, large: 12, ultimate: 30 } as const, TIER = { small: 'normal', medium: 'normal', large: 'elite', ultimate: 'boss' } as const;
/** Harm before what builds up: the engine asks for that order. */
const ORDER: TechniqueAct[] = ['harm', 'heal', 'guard', 'move', 'stop', 'weaken'];

export function techniqueAbility(t: Technique, limitsOff: boolean): AbilityDefinition {
    const force = techniqueForce(t, limitsOff), vector = VECTORS[t.kind], many = force.targets > 1;
    const effect = (kind: Effect['kind'], magnitude: number, statusId?: string): Effect => ({ kind, vector, magnitude, targetRequirement: [], ...(statusId ? { statusId } : {}),
        penetration: { barrier: 'blocked', armor: 'reduced', requiresBodyContact: false, requiresDamageDealt: false } } as Effect);
    const harm = force.fell ? 999 : Math.max(1, force.power) * 8;
    const effects: Record<TechniqueAct, Effect> = {
        harm: effect('damage', harm), heal: effect('heal', Math.max(1, force.power) * 6), guard: effect('barrier', Math.max(1, force.power) * 8),
        move: effect('displace', 60), stop: effect('buildup', 12, 'paralysis'), weaken: effect('buildup', 8, 'fear'),
    };
    return {
        id: t.id, name: t.name, tier: TIER[t.size],
        delivery: { shape: t.reach === 'self' ? 'self' : many ? 'area' : 'single_target', range: t.kind === 'body' ? 40 : 160, ...(many ? { radius: 60 } : {}),
            maxTargets: many ? Math.min(8, force.targets) : 1, falloff: many ? .5 : 1, dodgeable: !force.sure, blockedByCover: true, pierces: false },
        effects: ORDER.filter(a => t.acts.includes(a)).map(a => effects[a]),
        auto: { cooldown: limitsOff && t.free?.rest !== undefined ? Math.max(1, t.free.rest * 3) : t.size === 'small' && force.rest > 0 ? 4 : COOLDOWN[t.size], gambitTags: [t.acts[0]] },
        scaleBehavior: { individual: 'full', huge: 'attenuate', squad: 'full', fleet: 'single_member' },
        counters: ['spread', 'barrier'], tags: ['technique', t.kind],
    };
}

/** A lifted technique may cost more than its rest pays for. Its form must still be right. */
export function validateTechniqueAbility(ability: AbilityDefinition, lifted: boolean, statuses: readonly StatusDefinition[]): AbilityValidationResult {
    const result = validateAbilityDefinition(ability, { statuses });
    const errors = lifted ? result.errors.filter(e => e.code !== 'POWER_BUDGET_EXCEEDED') : result.errors;
    return { ...result, errors, valid: errors.length === 0 };
}
