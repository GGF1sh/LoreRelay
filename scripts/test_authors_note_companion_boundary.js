#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const extensionSource = fs.readFileSync(path.join(root, 'src/extension.ts'), 'utf8');
const companionSource = fs.readFileSync(path.join(root, 'src/companionAgent.ts'), 'utf8');
const CANARY = 'CANARY-blue-wind-chime-secret-7f3a';
const PLAYER_ACTION = 'I hand Mina the wind chime.';

function extractBalanced(source, signature) {
    const start = source.indexOf(signature);
    assert.notEqual(start, -1, `missing production text: ${signature}`);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') depth++;
        else if (source[i] === '}') {
            depth--;
            if (depth === 0) return source.slice(start, i + 1);
        }
    }
    throw new Error(`unbalanced production text: ${signature}`);
}

function countOf(haystack, needle) {
    let count = 0;
    let from = 0;
    while (haystack && from < haystack.length) {
        const found = haystack.indexOf(needle, from);
        if (found < 0) break;
        count++;
        from = found + needle.length;
    }
    return count;
}

function compile(source, filename) {
    const output = ts.transpileModule(source, {
        fileName: filename,
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            strict: false,
        },
    });
    return output.outputText;
}

function loadCompanion(fixture) {
    const compiled = compile(companionSource, 'companionAgent.ts');
    const module = { exports: {} };
    const context = vm.createContext({
        exports: module.exports,
        module,
        require(id) {
            if (id === './characterManager') {
                return {
                    getPartyMemberIds: () => fixture.ids,
                    loadCharacterById: (characterId) => fixture.characters[characterId],
                };
            }
            if (id === './llmClient') return { generateText: fixture.generateText };
            if (id === 'vscode') return { window: { setStatusBarMessage() {} } };
            if (id === './i18n') return { t: () => '' };
            if (id === './gameStateSync') return { getCachedGameState: () => fixture.state };
            throw new Error(`unexpected companion import: ${id}`);
        },
        console,
    });
    const script = new vm.Script(compiled, { filename: 'companionAgent.ts' });
    script.runInContext(context);
    assert.equal(typeof module.exports.interceptPlayerAction, 'function');
    return module.exports.interceptPlayerAction;
}

function loadDispatchGmBoundary(interceptPlayerAction, cancellations) {
    const formatter = extractBalanced(extensionSource, 'function formatPlayerActionWithNote(');
    const marker = 'dispatchGm: async (playerAction) => {';
    const bodyStart = extensionSource.indexOf(marker);
    assert.notEqual(bodyStart, -1, 'dispatchGm production boundary missing');
    const providerAt = extensionSource.indexOf('const provider = getGmProvider();', bodyStart);
    assert.notEqual(providerAt, -1, 'dispatchGm provider split missing');
    const boundary = extensionSource.slice(bodyStart + marker.length, providerAt);
    const relayStart = extensionSource.indexOf('dispatchRelay: async (playerAction) => {');
    assert.notEqual(relayStart, -1, 'dispatchRelay missing');
    const relaySlice = extensionSource.slice(relayStart, bodyStart);
    assert.equal(relaySlice.includes('interceptPlayerAction'), false);
    assert.equal(relaySlice.includes('formatPlayerActionWithNote'), false);
    const compiled = compile(`
${formatter}
async function runDispatchGmBoundary(playerAction, processedAuthorsNote) {
${boundary}
    return actionForGm;
}
exports.runDispatchGmBoundary = runDispatchGmBoundary;
`, 'extension-dispatch-gm-boundary.ts');
    const module = { exports: {} };
    const context = vm.createContext({
        exports: module.exports,
        module,
        consumeGmBridgeCancellationRequest: () => cancellations.shift() === true,
        interceptPlayerAction,
        console,
    });
    new vm.Script(compiled, { filename: 'extension-dispatch-gm-boundary.ts' }).runInContext(context);
    return module.exports.runDispatchGmBoundary;
}

function companionFixture(ids) {
    const prompts = [];
    return {
        ids,
        characters: {
            alicia: { name: 'Alicia', personality: 'steady', controlledBy: 'ai' },
            mina: { name: 'Mina', personality: 'bright', controlledBy: 'ai' },
            ren: { name: 'Ren', personality: 'quiet', controlledBy: 'player' },
        },
        state: { status: { location: 'Gate', hp: { current: 9, max: 12 } } },
        prompts,
        async generateText(system, user) {
            prompts.push({ system, user });
            return `"Noted ${prompts.length}."`;
        },
    };
}

function assertCanary(label, prompts, gmText, expectedGmCount) {
    const companionText = prompts.map((prompt) => `${prompt.system}\n${prompt.user}`).join('\n');
    assert.equal(countOf(companionText, CANARY), 0, `${label}: companion input must not contain the secret`);
    assert.equal(countOf(gmText || '', CANARY), expectedGmCount, `${label}: GM input canary count`);
}

async function main() {
    assert.match(companionSource, /const user = `Player's action: \$\{playerAction\}`;/);

    const noted = companionFixture(['alicia', 'mina', 'ren']);
    const notedRun = loadDispatchGmBoundary(loadCompanion(noted), [false, false]);
    const notedGm = await notedRun(PLAYER_ACTION, CANARY);
    assert.equal(noted.prompts.length, 2, 'only AI companions are called');
    for (const prompt of noted.prompts) {
        assert.equal(prompt.user, `Player's action: ${PLAYER_ACTION}`);
    }
    assertCanary('authors note', noted.prompts, notedGm, 1);
    assert.match(notedGm, /^\[Author's Note: CANARY-blue-wind-chime-secret-7f3a\]\n/);
    assert.match(notedGm, /\[Alicia\]: "Noted 1\."/);
    assert.match(notedGm, /\[Mina\]: "Noted 2\."/);
    assert.equal(notedGm.includes('[Ren]'), false);

    const plain = companionFixture(['alicia']);
    const plainGm = await loadDispatchGmBoundary(loadCompanion(plain), [false, false])(PLAYER_ACTION, undefined);
    assert.equal(plain.prompts.length, 1);
    assert.equal(plain.prompts[0].user, `Player's action: ${PLAYER_ACTION}`);
    assert.equal(plainGm.includes("[Author's Note:"), false);
    assert.match(plainGm, new RegExp(`^${PLAYER_ACTION}\\n\\n\\(AI Companions React\\):`));
    assertCanary('no note', plain.prompts, plainGm, 0);

    const blank = companionFixture(['alicia', 'mina']);
    const blankGm = await loadDispatchGmBoundary(loadCompanion(blank), [false, false])(PLAYER_ACTION, '   ');
    assert.equal(blank.prompts.length, 2);
    assert.equal(blankGm.includes("[Author's Note:"), false);
    assert.match(blankGm, /\[Alicia\]/);
    assert.match(blankGm, /\[Mina\]/);

    const cancelled = companionFixture(['alicia', 'mina']);
    const cancelledGm = await loadDispatchGmBoundary(loadCompanion(cancelled), [true])(PLAYER_ACTION, CANARY);
    assert.equal(cancelledGm, undefined);
    assert.equal(cancelled.prompts.length, 0, 'cancellation before the companion call sends nothing');

    const cancelledAfter = companionFixture(['alicia']);
    const cancelledAfterGm = await loadDispatchGmBoundary(loadCompanion(cancelledAfter), [false, true])(PLAYER_ACTION, CANARY);
    assert.equal(cancelledAfterGm, undefined);
    assert.equal(cancelledAfter.prompts.length, 1);
    assertCanary('cancel after companion', cancelledAfter.prompts, '', 0);

    const alone = companionFixture(['ren']);
    const aloneGm = await loadDispatchGmBoundary(loadCompanion(alone), [false, false])(PLAYER_ACTION, CANARY);
    assert.equal(alone.prompts.length, 0);
    assert.equal(aloneGm, `[Author's Note: ${CANARY}]\n${PLAYER_ACTION}`);
    assertCanary('no AI companion', alone.prompts, aloneGm, 1);

    console.log('Author note companion boundary: secret stays out of companion input and reaches GM once.');
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
