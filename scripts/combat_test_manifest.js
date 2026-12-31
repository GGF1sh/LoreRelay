#!/usr/bin/env node
'use strict';

/**
 * Shared combat regression list.
 *
 * These suites are compiled `node:test` files under `out/`. Until this manifest
 * existed nothing referenced them, so `npm test` and CI ran none of them — the
 * Golden Master, Direct Mode and mechanics-resolver coverage was local-only.
 *
 * Grouped rather than listed flat so `npm run test:list` shows what is covered
 * and a CI failure names the group as well as the file. Every group is executed
 * by run_all_tests.js in the `unit` category.
 *
 * Files are listed explicitly (no globbing) so adding a suite is a deliberate
 * act; `test_combat_manifest_coverage.js` fails if a compiled combat suite is
 * missing here or appears in more than one group.
 */

/** @typedef {{ id: string, description: string, files: string[], timeoutMs?: number }} CombatTestGroup */

/** @type {CombatTestGroup[]} */
module.exports.COMBAT_TEST_GROUPS = [
    {
        id: 'combat:golden-master',
        description: 'Gambit resolver parity with the Godot golden master (8 fixtures) and step-loop equivalence',
        files: ['gambitCombatCore.test.js', 'combatRtsStepExtractV1.test.js'],
    },
    {
        id: 'combat:large-battles',
        description: 'Large mixed battles pinned to their 2.2.0 results, with crowds, distance ties and engagement slots',
        files: ['combatLargeBattleParity.test.js'],
    },
    {
        id: 'combat:battlefield',
        description: 'Terrain, routes, body contact and front guards; bad ground is refused, results are repeatable',
        files: ['combatBattlefieldCore.test.js', 'combatBattlefieldV1.test.js'],
    },
    {
        id: 'combat:posts-and-goals',
        description: 'Posts and stances, enemy waves, gate/slay/hold goals, and the bridge defence scene end to end',
        files: ['combatPostsAndGoalsV1.test.js'],
    },
    {
        id: 'combat:weapons',
        description: 'Mounted weapons: arcs, traverse, minimum range, line of fire, shells in the air, blasts and dodging them',
        files: ['combatWeaponsV1.test.js', 'combatTowersV1.test.js'],
    },
    {
        id: 'combat:musou',
        description: 'Sweeps shown before they land, steering one hero by hand, knockback, and the one-against-a-hundred scene',
        files: ['combatMusouV1.test.js'],
    },
    {
        id: 'combat:squad',
        description: 'Squads that follow, gather and charge, morale when officers fall, and the captain-in-a-great-battle scene',
        files: ['combatSquadV1.test.js'],
    },
    {
        id: 'combat:tactics',
        description: 'Tactics read from the top (whom, then what), skills with casts, stuns, taunts, wards and raising, and the party scene',
        files: ['combatTacticsV1.test.js'],
    },
    {
        id: 'combat:parts',
        description: 'Big bodies in parts: which part is struck, what stops when it breaks, slow turning, vehicle modules, and the tank scene',
        files: ['combatPartsV1.test.js'],
    },
    {
        id: 'combat:recovery',
        description: 'Optional recovery in the field: from blows, rest and spoils',
        files: ['combatRecoveryV1.test.js'],
    },
    {
        id: 'combat:formation',
        description: 'Squad formations, front-rank relief, and archers keeping up with their leader',
        files: ['combatFormationV1.test.js'],
    },
    {
        id: 'combat:rts-order-slot',
        description: 'RTS order slot, command application phase, stop/resume_gambit, and the command-receipt skeleton',
        files: ['combatRtsOrderSlotStopResumeV1.test.js', 'combatRtsTickRateAndZeroTickV1.test.js'],
    },
    {
        id: 'combat:rts-multi-unit-supersede',
        description: 'RTS multi-unit command expansion order and supersede semantics',
        files: ['combatRtsMultiUnitSupersedeV1.test.js'],
    },
    {
        id: 'combat:rts-move-attack-target',
        description: 'RTS move_to and attack_target execution: arrival, approach, tryAttack reuse, target-death completion',
        files: ['combatRtsMoveAttackTargetV1.test.js'],
    },
    {
        id: 'combat:rts-attack-move',
        description: 'RTS attack_move execution: engage/disengage on in-range enemies, participantOrder tie-break, arrival completion',
        files: ['combatRtsAttackMoveV1.test.js'],
    },
    {
        id: 'combat:rts-replay-hash',
        description: 'RTS replayHash contract: SHA-256 over stable output bytes, presence rule, cross-run determinism',
        files: ['combatRtsReplayHashDeterminismV1.test.js'],
    },
    {
        id: 'combat:command-playtest',
        description: 'Combat Lab RTS command UI translation, untrusted-message validation, host-owned playback/subscribers, and real stepCombat state updates',
        files: [
            'combatCommandPlaytestCore.test.js',
            'combatCommandPlaytestHost.test.js',
            'combatCommandWebviewAdapter.test.js',
            'combatBattleViewAdapter.test.js',
        ],
    },
    {
        id: 'combat:playtest-analytics',
        description: 'Per-unit damage/heal/kill aggregation and bounded live-feed folding from stepCombat events, plus snapshot exposure',
        files: ['combatPlaytestAnalyticsCore.test.js'],
    },
    {
        id: 'combat:mechanics-resolver',
        description: 'Mechanics resolver: damage, statuses, heal block, regen, correctness',
        files: [
            'combatMechanicsResolver.test.js',
            'combatMechanicsCorrectness.test.js',
            'combatMechanicsHealBlockRegen.test.js',
            'gambitCombatMechanicsIntegration.test.js',
        ],
    },
    {
        id: 'combat:doom',
        description: 'Doom V1 lethal timers, lethality gate, and validator rules',
        files: ['combatDoomV1.test.js'],
    },
    {
        id: 'combat:aoe-engagement',
        description: 'AoE fan-out, delivery falloff, engagement slots, swarm multiplier',
        files: ['combatAoeEngagementV1.test.js'],
    },
    {
        id: 'combat:rts-command-input',
        description: 'RTS command input schema and deterministic normalization',
        files: ['combatRtsCommandInputV1.test.js'],
    },
    {
        id: 'combat:ability-validator',
        description: 'Ability definition validator and power budget',
        files: ['combatAbilityValidator.test.js'],
    },
    {
        id: 'combat:direct-mode',
        description: 'Direct Mode: foundation, headless move/attack, dodge and evasion credit',
        files: [
            'combatDirectModeFoundationV1.test.js',
            'combatDirectHeadlessMoveAttackV1.test.js',
            'combatDirectDodgeEvasionCreditV1.test.js',
        ],
        timeoutMs: 120000,
    },
    {
        id: 'combat:pr-regressions',
        description: 'PR #29 / #30 review remediation regressions',
        files: [
            'combatDirectPr29CodexFixV1.test.js',
            'combatDirectPr29CodexFix002V1.test.js',
            'combatDirectPr29CodexFix003V1.test.js',
            'combatDirectPr29CodexFix004V1.test.js',
            'combatDirectReviewRemediationV1.test.js',
        ],
        timeoutMs: 120000,
    },
    {
        id: 'combat:authoring-tools',
        description: 'Ability workshop, combat lab, and loadout UI cores',
        files: [
            'combatAbilityWorkshopCore.test.js',
            'combatAbilityWorkshopStore.test.js',
            'combatLabCore.test.js',
            'combatLabStore.test.js',
            'combatLoadoutUiCore.test.js',
        ],
    },
];

/** Flat list of every compiled suite this manifest owns. */
module.exports.COMBAT_TEST_FILES = module.exports.COMBAT_TEST_GROUPS
    .flatMap((group) => group.files);
