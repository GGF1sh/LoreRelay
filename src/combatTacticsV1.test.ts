import { strict as assert } from 'node:assert';
import test from 'node:test';
import { PARTY_DEFAULT, PARTY_PLANS, PARTY_ROLES, PARTY_SKILLS, partySpec } from './combatPartyScene';
import { Tactic, tacticFields, tacticFits, tacticsProblem } from './combatTacticsCore';
import { BattleSpec, CombatState, combatTerminalOutcome, createCombatState, createCombatStepContext, resolveCombat, stepCombat } from './gambitCombatCore';

const REST: Tactic[] = [];
/** The party with nothing to do but what the test gives, and foes that stand still, all in arm's reach of each other's skills. */
function drill(tactics: Partial<Record<string, Tactic[]>>, foes: ReadonlyArray<{ name: string; x: number; y: number; more?: object }>, allies: Record<string, object> = {}): BattleSpec {
    const spec = partySpec(1);
    const own = spec.initialState.units.allies.map((unit, index) => ({ ...unit, pos_x: 60 + index * 60, pos_y: 400, ...tacticFields(tactics[unit.name] ?? REST), ...allies[unit.name] }));
    const model = spec.initialState.units.enemies[0];
    const enemies = foes.map(foe => ({ ...model, ...tacticFields(REST), max_hp: 500, hp: 500, defense: 0, name: foe.name, pos_x: foe.x, pos_y: foe.y, ...foe.more }));
    const { spawns: _none, ...field } = spec.field as NonNullable<BattleSpec['field']>;
    return { ...spec, field, participantOrder: [...own, ...enemies].map(unit => unit.name), initialState: { units: { allies: own, enemies } } };
}
function run(spec: BattleSpec, ticks: number, each: (state: CombatState, events: ReturnType<typeof stepCombat>['events']) => void = () => undefined): CombatState {
    const ctx = createCombatStepContext(spec, spec.viewport);
    let state = createCombatState(spec);
    for (let i = 0; i < ticks && !combatTerminalOutcome(state, ctx); i++) {
        const stepped = stepCombat(state, ctx);
        state = stepped.state;
        each(state, stepped.events);
    }
    return state;
}

test('the first line that finds somebody and is ready wins; while a skill rests, the next line runs', () => {
    const spec = drill({ mage: [{ target: 'ally_fallen', use: 'back_off' }, { target: 'foe_weakest', use: 'lance' }, { target: 'foe_nearest', use: 'attack' }] },
        [{ name: 'near', x: 240, y: 330 }, { name: 'weak', x: 200, y: 320, more: { hp: 300 } }]);
    const used: string[] = [];
    const lines = new Set<number | undefined>();
    run(spec, 120, (state, events) => {
        for (const event of events.skills ?? []) if (event.phase === 'done') used.push(`${event.skill}:${event.target}`);
        lines.add(state.units.mage._tactic);
    });
    assert.equal(used[0], 'lance:weak');
    assert.deepEqual([...lines].sort(), [1, 2]);
});

test('a line that is off is passed over, and nobody found means waiting', () => {
    const at = [{ name: 'foe', x: 180, y: 330 }];
    assert.equal(run(drill({ ranger: [{ target: 'foe_nearest', use: 'attack', off: true }] }, at), 60).units.foe.hp, 500);
    assert.equal(run(drill({ ranger: [{ target: 'foe_healer', use: 'attack' }] }, at), 60).units.ranger._tactic ?? -1, -1);
});

test('a stun breaks a cast off, and the skill was not spent', () => {
    const chant = { skills: [{ id: 'chant', on: 'ally', range: 100, cooldownSeconds: 1, castSeconds: 2, heal: 50 }], ...tacticFields([{ target: 'self_hurt', param: 0.9, use: 'chant' }]), hp: 100 };
    const phases: string[] = [];
    const state = run(drill({ knight: [{ target: 'foe_preparing', use: 'bash' }] }, [{ name: 'shaman', x: 60, y: 375, more: chant }]), 20, (_state, events) => {
        for (const event of events.skills ?? []) phases.push(`${event.unit}:${event.skill}:${event.phase}`);
    });
    assert.deepEqual(phases.slice(0, 3), ['shaman:chant:cast', 'knight:bash:done', 'shaman:chant:broken']);
    assert.equal(state.units.shaman._ready, undefined);
    assert.ok(state.units.shaman.hp <= 100);
});

test('an officer shrugs off the stun but still loses its wind-up', () => {
    const smash = { id: 'smash', damage: 95, range: 60, cooldownSeconds: 6, sweepDegrees: 150, windupSeconds: 1.3 };
    let warned = false;
    const state = run(drill({ knight: [{ target: 'foe_preparing', use: 'bash' }] }, [{ name: 'brute', x: 60, y: 370, more: { officer: 0.3, weapons: [smash] } }]), 60, now => { warned ||= !!now.pending?.length; });
    assert.ok(warned);
    assert.equal(state.units.knight.hp, state.units.knight.max_hp);
    assert.ok(!state.mechanicsStates.brute.statuses?.some(status => status.id === 'stun'));
});

test('a taunt draws even those who pick their targets', () => {
    const picky = tacticFields([{ target: 'foe_frail', use: 'attack' }]);
    const spec = (taunts: boolean) => drill({ knight: taunts ? [{ target: 'foe_nearest', use: 'taunt' }] : [] }, [{ name: 'sling', x: 100, y: 340, more: { ...picky, attack_range: 200 } }]);
    const struck = (battle: BattleSpec) => { const targets = new Set<string>(); run(battle, 90, (_state, events) => events.attacks.forEach(blow => targets.add(blow.target))); return [...targets]; };
    assert.ok(!struck(spec(false)).includes('knight'));
    assert.deepEqual(struck(spec(true)), ['knight']);
});

test('the fallen are raised once the cast is done, and fight on', () => {
    const state = run(drill({ cleric: [{ target: 'ally_fallen', use: 'raise' }] }, [{ name: 'foe', x: 180, y: 40 }], { fighter: { hp: 1 }, mage: { pos_x: 240 } }), 1);
    state.units.fighter = { ...state.units.fighter, hp: 0, _dead: true };
    const spec = drill({ cleric: [{ target: 'ally_fallen', use: 'raise' }] }, [{ name: 'foe', x: 180, y: 40 }]);
    const ctx = createCombatStepContext(spec, spec.viewport);
    let now = state;
    for (let i = 0; i < 240 && now.units.fighter._dead; i++) now = stepCombat(now, ctx).state;
    assert.equal(now.units.fighter._dead, false);
    assert.equal(now.units.fighter.hp, Math.round(now.units.fighter.max_hp * 0.45));
    assert.equal(now.mechanicsStates.fighter.hp, now.units.fighter.hp);
});

test('a ward takes the blows before health does', () => {
    const spec = drill({ cleric: [{ target: 'ally_beset', param: 1, use: 'ward' }] }, [{ name: 'foe', x: 240, y: 380, more: { ...tacticFields([{ target: 'foe_nearest', use: 'attack' }]) } }]);
    const state = run(spec, 45);
    assert.equal(state.units.mage.hp, state.units.mage.max_hp);
    assert.ok((state.mechanicsStates.mage.barrier?.amount ?? 60) < 60);
});

test('stepping never changes the state it was given', () => {
    const spec = partySpec(3);
    const ctx = createCombatStepContext(spec, spec.viewport);
    let state = createCombatState(spec);
    for (let i = 0; i < 300; i++) {
        const before = i % 25 === 0 ? JSON.stringify(state) : '';
        const next = stepCombat(state, ctx).state;
        if (before) assert.equal(JSON.stringify(state), before);
        state = next;
    }
});

test('tactics that cannot be carried out are refused', () => {
    const skills = PARTY_SKILLS.cleric;
    assert.equal(tacticsProblem(skills, PARTY_PLANS.balanced.cleric), null);
    assert.ok(tacticsProblem(skills, [{ target: 'foe_nearest', use: 'heal' }]));
    assert.ok(tacticsProblem(skills, [{ target: 'ally_hurt', use: 'attack' }]));
    assert.ok(tacticsProblem(skills, [{ target: 'constructor', use: 'dodge' }]));
    assert.ok(tacticsProblem(skills, [{ target: 'foe_nearest', use: 'fireball' }]));
    assert.ok(tacticsProblem([{ id: 'attack', on: 'foe', range: 1, cooldownSeconds: 1 }], undefined));
    assert.ok(tacticFits('foe_on_frail', 'taunt', PARTY_SKILLS.knight), 'a skill on oneself may follow any condition');
    const spec = partySpec(1);
    spec.initialState.units.allies[0].tactics = [{ target: 'foe_nearest', use: 'nothing' }];
    assert.throws(() => createCombatStepContext(spec), /INVALID_TACTICS/);
    assert.throws(() => partySpec(1, undefined, { party: ['knight', 'mage'] }), /INVALID_PARTY/);
    assert.equal(partySpec(1, undefined, { party: PARTY_ROLES }).initialState.units.allies.length, 6);
});

test('the party wins by its tactics and loses by merely hitting; the same battle comes out the same', () => {
    const won = resolveCombat(partySpec(2));
    assert.match(won.outcome, /勝利/);
    assert.deepEqual(resolveCombat(partySpec(2)), won);
    assert.ok(won.skills?.length);
    const lost = resolveCombat(partySpec(2, undefined, { tactics: PARTY_PLANS.brawl }));
    assert.match(lost.outcome, /敗北/);
    assert.equal(lost.finalState.units.filter(unit => (PARTY_DEFAULT as readonly string[]).includes(unit.name) && unit.hp > 0).length, 0);
});
