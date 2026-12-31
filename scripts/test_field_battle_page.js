#!/usr/bin/env node
'use strict';
/** The practice battlefield: the bundled core fights as the real one does, and the page can reach nothing of the adventure. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const { bundleFieldCore } = require('./build_field_battle.js');
const { renderFieldPage } = require(path.join(root, 'out', 'fieldPracticeCore.js'));

// A browser has no require, process or Buffer: a bare context stands in for one.
const page = vm.createContext({ structuredClone });
vm.runInContext(bundleFieldCore(), page);
const real = require(path.join(root, 'out', 'fieldBattleWebCore.js'));
assert.deepStrictEqual(Object.keys(page.Core).sort(), Object.keys(real).sort());

function fight(core, specName, ticks) {
    const spec = core[specName](3);
    const context = core.createCombatStepContext(spec);
    let state = core.createCombatState(spec);
    for (let i = 0; i < ticks && !core.combatTerminalOutcome(state, context); i++) {
        state = core.stepCombat(state, context).state;
    }
    assert.ok(state.tick > 0, `${specName} did not move`);
    return JSON.stringify(state);
}
for (const scene of ['musouSpec', 'captainSpec', 'tankSpec', 'partySpec', 'bridgeDefenceSpec', 'fortressDefenceSpec']) {
    assert.strictEqual(fight(page.Core, scene, 40), fight(real, scene, 40), `${scene} differs in the page`);
}

const parts = { title: 't', styleUri: 's', scriptUri: 'j', partyUri: 'p', coreUri: 'c', cspSource: 'src', nonce: 'n1' };
const html = renderFieldPage(read('webview', 'field-battle', 'index.html'), parts);
assert.ok(!html.includes('{{'), 'a placeholder was left');
assert.ok(/default-src 'none'/.test(html) && /script-src 'nonce-n1'/.test(html));
assert.strictEqual((html.match(/<script /g) || []).length, (html.match(/<script nonce="n1" /g) || []).length);
assert.ok(!/https?:\/\//.test(html), 'the page must not load from the internet');

// Practice must leave the adventure alone: the page cannot speak to the extension, and the panel does not listen.
assert.ok(!/acquireVsCodeApi|fetch\(|XMLHttpRequest/.test(read('webview', 'field-battle', 'field-battle.js') + read('webview', 'field-battle', 'field-party.js')));
assert.ok(!/onDidReceiveMessage|workspaceFolders|writeFile|globalState|workspaceState/.test(read('src', 'fieldPracticeHost.ts')));

console.log('test_field_battle_page: ok');
