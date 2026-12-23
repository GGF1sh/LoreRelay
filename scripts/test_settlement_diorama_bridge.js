#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const bridgePath = path.join(root, 'out', 'settlementDioramaBridge.js');
const viewPath = path.join(root, 'out', 'settlementViewCore.js');
const rulesSrcPath = path.join(root, 'src', 'gameRulesCore.ts');
const settlementCorePath = path.join(root, 'out', 'settlementCore.js');

let failed = 0;
function fail(msg) { console.error(`FAIL: ${msg}`); failed++; }
function ok(msg) { console.log(`OK: ${msg}`); }

for (const p of [bridgePath, viewPath, rulesSrcPath, settlementCorePath]) {
    if (!fs.existsSync(p)) {
        fail(`${p} missing - run npm run compile first`);
        process.exit(1);
    }
}

const {
    settlementDioramaEnabled,
    buildWorkspaceSettlementDiorama,
    resolveDioramaThemeFromOvermap,
} = require(bridgePath);
const { buildSettlementViewSnapshot } = require(viewPath);
const { parseSettlementState } = require(settlementCorePath);
const gameRulesSrc = fs.readFileSync(rulesSrcPath, 'utf8');

const baseState = parseSettlementState({
    version: 1,
    settlementId: 'scrapbound_hub',
    name: 'Scrapbound Enclave',
    morale: 55,
    safety: 40,
    stocks: [{ id: 'food', amount: 5 }],
    structures: [{ id: 'market_hall', name: 'Market Hall', status: 'intact', layerId: 'z0' }],
    residents: [],
    visitors: [],
    merchants: [],
    incidents: [],
});

const baseView = baseState
    ? buildSettlementViewSnapshot({ state: baseState, selectedLayerId: 'z0' })
    : undefined;

if (!baseView) {
    fail('fixture view should build');
    process.exit(1);
}

{
    if (settlementDioramaEnabled(undefined)) {
        fail('undefined rules should not enable diorama');
    } else if (settlementDioramaEnabled({ enableSettlementMode: true })) {
        fail('settlement on alone should not enable diorama');
    } else if (settlementDioramaEnabled({ enableSettlementDiorama: true })) {
        fail('diorama on alone should not enable without settlement mode');
    } else if (!settlementDioramaEnabled({ enableSettlementMode: true, enableSettlementDiorama: true })) {
        fail('both flags should enable diorama');
    } else {
        ok('settlementDioramaEnabled respects dual gate');
    }
}

{
    if (!/enableSettlementDiorama:\s*false/.test(gameRulesSrc)) {
        fail('DEFAULT_GAME_RULES should define enableSettlementDiorama: false');
    } else {
        ok('gameRules default enableSettlementDiorama is false');
    }
}

{
    const off = buildWorkspaceSettlementDiorama(baseView, { enableSettlementMode: true, enableSettlementDiorama: false });
    if (off !== undefined) {
        fail('flag off should not build diorama snapshot');
    } else {
        ok('flag off yields undefined');
    }
}

{
    const snap = buildWorkspaceSettlementDiorama(baseView, {
        enableSettlementMode: true,
        enableSettlementDiorama: true,
    });
    if (!snap || !snap.blocks.length) {
        fail('dual flag on should build diorama with blocks');
    } else if (snap.version !== 1) {
        fail(`diorama version should be 1: ${snap.version}`);
    } else {
        ok('dual flag on builds diorama from settlementView');
    }
}

{
    const themed = buildWorkspaceSettlementDiorama(baseView, {
        enableSettlementMode: true,
        enableSettlementDiorama: true,
    }, { theme: resolveDioramaThemeFromOvermap('postapoc') });
    if (!themed || themed.palette.theme !== 'postapoc') {
        fail(`postapoc theme mapping failed: ${themed?.palette?.theme}`);
    } else {
        ok('overmap theme maps to diorama palette theme');
    }
}

{
    const cases = [
        ['oriental', 'wuxia', 'chinese'],
        ['oriental', 'Xianxia sect', 'chinese'],
        ['oriental', 'WUXIA', 'chinese'],
        ['fantasy', 'chinese river town', 'chinese'],
        ['fantasy', 'China', 'chinese'],
        ['fantasy', '中華', 'chinese'],
        ['fantasy', '中华', 'chinese'],
        ['fantasy', '武侠', 'chinese'],
        ['fantasy', '武俠', 'chinese'],
        ['fantasy', '仙侠', 'chinese'],
        ['fantasy', '仙俠', 'chinese'],
        ['fantasy', '和風 武侠', 'chinese'],
        ['oriental', 'samurai', 'eastern'],
        ['oriental', 'Sengoku', 'eastern'],
        ['fantasy', 'japan', 'eastern'],
        ['fantasy', 'Japanese highlands', 'eastern'],
        ['fantasy', '和風', 'eastern'],
        ['fantasy', '戦国', 'eastern'],
        ['fantasy', '江戸', 'eastern'],
        ['oriental', 'oriental-fantasy', 'eastern'],
        ['oriental', undefined, 'eastern'],
        ['oriental', 'freedom', 'eastern'],
        ['fantasy', 'freedom', 'fantasy'],
        ['fantasy', 'edo', 'fantasy'],
        ['fantasy', 'the Edo period', 'fantasy'],
        ['fantasy', undefined, 'fantasy'],
        ['fantasy', 'dark-fantasy', 'gothic'],
        ['fantasy', 'ダークファンタジー', 'gothic'],
        ['oriental', 'dark-fantasy', 'eastern'],
        ['cyberpunk', 'cyberpunk', 'cyberpunk'],
        ['steampunk', 'steampunk', 'industrial'],
        ['zombie', 'zombie-apocalypse', 'zombie'],
        ['horror', 'cosmic-horror', 'horror'],
        ['postapoc', 'wuxia', 'postapoc'],
        ['horror', 'japan', 'horror'],
        [undefined, 'wuxia', 'default'],
    ];
    let themeMisses = 0;
    for (const [key, worldTheme, expected] of cases) {
        const got = resolveDioramaThemeFromOvermap(key, worldTheme);
        if (got !== expected) {
            fail(`${key} + ${worldTheme} -> ${got}, expected ${expected}`);
            themeMisses++;
        }
    }
    const themed = buildWorkspaceSettlementDiorama(baseView, {
        enableSettlementMode: true,
        enableSettlementDiorama: true,
    }, { theme: resolveDioramaThemeFromOvermap('oriental', 'wuxia') });
    if (themed?.palette.theme !== 'chinese' || themed.palette.accent !== '#e34234') {
        fail(`chinese world should use the vermilion palette, got ${themed?.palette?.theme} ${themed?.palette?.accent}`);
    } else if (themeMisses === 0) {
        ok('raw world theme splits chinese and japanese diorama themes');
    }
}

{
    const viewClone = JSON.parse(JSON.stringify(baseView));
    buildWorkspaceSettlementDiorama(viewClone, {
        enableSettlementMode: true,
        enableSettlementDiorama: true,
    });
    if (JSON.stringify(viewClone) !== JSON.stringify(baseView)) {
        fail('bridge must not mutate settlementView input');
    } else {
        ok('settlementView input is not mutated');
    }
}

if (failed > 0) {
    console.error(`\n${failed} test(s) failed`);
    process.exit(1);
}
console.log('\nAll settlement diorama bridge tests passed');