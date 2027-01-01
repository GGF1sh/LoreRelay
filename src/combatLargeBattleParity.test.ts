import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
    BattleSpec, CombatStepEvents, combatTerminalOutcome, createCombatState, createCombatStepContext, stepCombat, stableCombatOutputBytes,
} from './gambitCombatCore';

/**
 * Large mixed battles, pinned to the results main `d1a6741` (2.2.0) gave before
 * the roster scans were made faster. The golden master covers small battles only;
 * crowds, exact distance ties and engagement slots are what these add. A changed
 * hash means a battle plays out differently, not just slower or faster.
 */
function crowdBattle(seed: number, perSide: number, mode: 'legacy_gambit' | 'mechanics_v1', commands: boolean): BattleSpec {
    let state = seed;
    const next = (n: number) => { state = (state * 16807) % 2147483647; return state % n; };
    const roles = ['Frontline', 'Shooter', 'Medic', 'Support', 'Scout', 'Raider'];
    const side = (prefix: string, x: number) => Array.from({ length: perSide }, (_, i) => {
        const role = roles[next(roles.length)];
        const ranged = role === 'Shooter' || role === 'Support';
        return {
            name: `${prefix}${i}`, role, max_hp: 40 + next(80), attack: 8 + next(10), defense: next(4),
            heal_power: role === 'Medic' ? 9 : 0, move_speed: 40 + next(40), attack_range: ranged ? 120 : 36,
            attack_cooldown: 0.5 + next(5) / 10, radius: 8,
            // A coarse grid, so equal distances (and so tie-breaks) are common.
            pos_x: x + (i % 5) * 20, pos_y: 60 + Math.floor(i / 5) * 20,
            ...(mode === 'mechanics_v1' ? {
                normalAttackAbility: {
                    id: 'sweep', tags: [], delivery: { shape: 'arc', range: 36, maxTargets: 1 + next(4), falloff: 0.6 }, auto: { cooldown: 0.6 },
                    effects: [{ kind: 'damage', vector: 'physical', magnitude: 10, targetRequirement: [], penetration: { barrier: 'blocked', armor: 0 } }],
                },
            } : {}),
        };
    });
    const allies = side('a', 200);
    const enemies = side('b', 360);
    const order = [...allies, ...enemies].map(unit => unit.name);
    for (let i = order.length - 1; i > 0; i--) { const j = next(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
    return {
        activePreset: 'crowd', deltaSeconds: 1 / 30, viewport: { width: 900, height: 800 }, participantOrder: order,
        initialState: { units: { allies, enemies } }, combatMode: mode,
        ...(commands ? {
            command: {
                schemaVersion: 'combat-command-input-v1', tickRate: 30, events: [
                    { tick: 5, seq: 0, issuerTeam: 0, unitIds: ['a0', 'a1', 'a2'], command: 'attack_move', point: { x: 420, y: 100 } },
                    { tick: 9, seq: 1, issuerTeam: 0, unitIds: ['a3', 'a4'], command: 'attack_target', targetId: 'b0' },
                    { tick: 20, seq: 2, issuerTeam: 1, unitIds: ['b3', 'b4'], command: 'stop' },
                ],
            },
        } : {}),
    } as unknown as BattleSpec;
}

function digest(spec: BattleSpec, maxTicks: number): { hash: string; attacks: number; deaths: number } {
    const ctx = createCombatStepContext(spec, spec.viewport);
    let state = createCombatState(spec);
    const events: CombatStepEvents[] = [];
    while (state.tick < maxTicks && !combatTerminalOutcome(state, ctx)) {
        const stepped = stepCombat(state, ctx);
        state = stepped.state;
        events.push(stepped.events);
    }
    return {
        hash: createHash('sha256').update(stableCombatOutputBytes({ events, state })).digest('hex').slice(0, 16),
        attacks: events.reduce((sum, e) => sum + e.attacks.length, 0),
        deaths: events.reduce((sum, e) => sum + e.deaths.length, 0),
    };
}

const PINNED: Array<[number, number, 'legacy_gambit' | 'mechanics_v1', boolean, string]> = [
    [11, 12, 'legacy_gambit', false, '85dbb9352c510a43'],
    [12, 30, 'legacy_gambit', true, 'c8d1859d899a0e1f'],
    [13, 12, 'mechanics_v1', false, '00b616e2612b9dbe'],
    [14, 30, 'mechanics_v1', true, '2b01caad20819454'],
];

for (const [seed, perSide, mode, commands, expected] of PINNED) {
    test(`${perSide} against ${perSide}, ${mode}${commands ? ' with commands' : ''}, plays out as it did in 2.2.0`, () => {
        const result = digest(crowdBattle(seed, perSide, mode, commands), 600);
        assert.ok(result.attacks > 50 && result.deaths > 5, 'the battle must actually be fought');
        assert.equal(result.hash, expected);
    });
}

test('a guard walks to an ally whose attacker stands on the very same spot', () => {
    const unit = (name: string, role: string, x: number) => ({
        name, role, max_hp: 500, hp: 500, attack: 5, defense: 0, heal_power: 0, move_speed: 60,
        attack_range: 20, attack_cooldown: 1, radius: 8, pos_x: x, pos_y: 100,
    });
    const spec = {
        activePreset: 'stacked', deltaSeconds: 1 / 30, viewport: { width: 900, height: 800 }, participantOrder: ['guard', 'archer', 'enemy'],
        initialState: { units: { allies: [unit('guard', 'Frontline', 100), unit('archer', 'Shooter', 300)], enemies: [unit('enemy', 'Raider', 300)] } },
    } as unknown as BattleSpec;
    const { state } = stepCombat(createCombatState(spec), createCombatStepContext(spec, spec.viewport));
    assert.ok(state.units.guard.pos_x > 100, `moved to ${state.units.guard.pos_x}`);
    assert.equal(state.units.guard.pos_y, 100);
});
