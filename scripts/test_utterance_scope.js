#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const CANARY = 'CANARY-prince-secret-9c2e';
const ACTION = `I tell only Mina: ${CANARY}`;

function compile(fileName) {
    const source = fs.readFileSync(path.join(root, 'src', fileName), 'utf8');
    return ts.transpileModule(source, {
        fileName,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
}

function load(fileName, sandboxRequire) {
    const module = { exports: {} };
    const context = vm.createContext({ exports: module.exports, module, require: sandboxRequire, console });
    new vm.Script(compile(fileName), { filename: fileName }).runInContext(context);
    return module.exports;
}

const scope = load('utteranceScopeCore.ts', () => { throw new Error('unexpected import'); });

function countOf(haystack, needle) {
    let count = 0;
    let from = 0;
    const text = haystack || '';
    while (from < text.length) {
        const found = text.indexOf(needle, from);
        if (found < 0) break;
        count += 1;
        from = found + needle.length;
    }
    return count;
}

const recorded = {};
for (const name of ['public', 'thought', 'whisper', 'covert', 'direction']) {
    const frozen = scope.freezeUtterance({
        text: ACTION,
        scope: name,
        targetId: name === 'whisper' ? 'mina' : '',
        speakerId: 'player',
        participantIds: ['alicia', 'mina'],
        adventureGeneration: '7',
        branchGeneration: 'timeline/a',
    });
    assert.equal(frozen.ok, true, name);
    recorded[name] = scope.gmActionFromUtterance({ playerAction: ACTION, envelope: frozen.envelope });
    assert.equal(countOf(recorded[name], CANARY) >= 1, true, `${name} reaches GM`);
    assert.equal(countOf(scope.publicUtteranceContent(frozen.envelope, ACTION), CANARY), name === 'public' ? 1 : 0, name);
}
assert.equal(recorded.direction.startsWith("[Author's Note:"), true);
assert.equal(scope.freezeUtterance({ text: ACTION, scope: 'whisper' }).ok, false);
assert.equal(scope.freezeUtterance({ text: ACTION }).envelope.scope, 'public');

const whisper = scope.freezeUtterance({
    text: ACTION, scope: 'whisper', targetId: 'alicia', adventureGeneration: '7', branchGeneration: 'timeline/a',
}).envelope;
const resent = scope.resendUtterance(whisper, { scope: 'public', targetId: '', text: 'hello' });
assert.equal(resent.scope, 'whisper');
assert.equal(resent.targetId, 'alicia');
assert.equal(resent.adventureGeneration, '7');
assert.deepEqual(scope.hostUtterance(whisper, { scope: 'public', text: 'public now' }), resent);
const clipboard = scope.gmActionFromUtterance({ playerAction: ACTION, envelope: resent });
const bridge = scope.gmActionFromUtterance({ playerAction: ACTION, envelope: scope.resendUtterance(resent, { scope: 'public' }) });
assert.equal(clipboard, bridge);
assert.equal(countOf(clipboard, CANARY), 1);

const companions = ['alicia', 'mina'];
const aimedPlan = scope.companionDispatchPlan(whisper, companions);
assert.equal(aimedPlan.skip, false);
assert.deepStrictEqual([...aimedPlan.audienceIds], ['alicia']);
assert.equal(scope.companionDispatchPlan({ ...whisper, targetId: 'townsfolk' }, companions).skip, true);
for (const hidden of ['thought', 'covert', 'direction']) {
    const envelope = scope.freezeUtterance({ text: ACTION, scope: hidden }).envelope;
    assert.equal(scope.companionDispatchPlan(envelope, companions).skip, true, hidden);
}

function loadCompanion(fixture) {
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
            if (id === './gameStateSync') return { getCachedGameState: () => ({ status: {} }) };
            throw new Error(id);
        },
        console,
    });
    new vm.Script(compile('companionAgent.ts'), { filename: 'companionAgent.ts' }).runInContext(context);
    return module.exports.interceptPlayerAction;
}

async function companionPrompts(envelope) {
    const prompts = [];
    const intercept = loadCompanion({
        ids: ['alicia', 'mina', 'ren'],
        characters: {
            alicia: { name: 'Alicia', personality: 'steady', controlledBy: 'ai' },
            mina: { name: 'Mina', personality: 'bright', controlledBy: 'ai' },
            ren: { name: 'Ren', personality: 'quiet', controlledBy: 'player' },
        },
        async generateText(system, user) { prompts.push({ system, user, name: prompts.length }); return 'I look over.'; },
    });
    const plan = scope.companionDispatchPlan(envelope, ['alicia', 'mina', 'ren']);
    let companionAction = ACTION;
    if (!plan.skip) companionAction = await intercept(ACTION, { audienceIds: plan.audienceIds });
    const gm = scope.gmActionFromUtterance({ playerAction: ACTION, envelope, companionAction });
    return { prompts, gm };
}

(async () => {
    const aimed = await companionPrompts(whisper);
    assert.equal(aimed.prompts.length, 1);
    assert.equal(countOf(aimed.prompts[0].user, CANARY), 1);
    assert.equal(countOf(aimed.gm, CANARY), 1);
    const aside = scope.freezeUtterance({ text: ACTION, scope: 'thought' }).envelope;
    const hidden = await companionPrompts(aside);
    assert.equal(hidden.prompts.length, 0);
    assert.equal(countOf(hidden.gm, CANARY), 1);
    const roster = [{ id: 'alicia', name: 'アリシア' }, { id: 'mina', name: 'ミナ' }, { id: 'npc:mina', name: 'ミナ' }];
    const named = scope.freezeUtterance({ text: ACTION, scope: 'whisper', targetId: 'アリシア', whisperTargets: roster });
    assert.equal(named.ok, true);
    assert.equal(named.envelope.targetId, 'alicia');
    assert.deepStrictEqual([...scope.companionDispatchPlan(named.envelope, ['alicia', 'mina']).audienceIds], ['alicia']);
    const unknown = scope.freezeUtterance({ text: ACTION, scope: 'whisper', targetId: '見知らぬ人', whisperTargets: roster });
    assert.equal(unknown.ok, false);
    assert.equal(unknown.code, 'whisper_target_unknown');
    const ambiguous = scope.freezeUtterance({
        text: ACTION, scope: 'whisper', targetId: 'ミナ',
        whisperTargets: [{ id: 'mina', name: 'ミナ' }, { id: 'mina-2', name: 'ミナ' }],
    });
    assert.equal(ambiguous.ok, false);
    assert.equal(ambiguous.code, 'whisper_target_ambiguous');
    const npc = scope.freezeUtterance({ text: ACTION, scope: 'whisper', targetId: 'npc:mina', whisperTargets: roster });
    assert.equal(npc.ok, true);
    assert.equal(npc.envelope.targetId, 'npc:mina');
    assert.equal(scope.companionDispatchPlan(npc.envelope, ['alicia']).skip, true);
    const npcByName = scope.freezeUtterance({
        text: ACTION, scope: 'whisper', targetId: 'ミナ',
        whisperTargets: [{ id: 'npc:mina', name: 'ミナ' }],
    });
    assert.equal(npcByName.ok, true);
    assert.equal(npcByName.envelope.targetId, 'npc:mina');
    const sameName = scope.freezeUtterance({ text: ACTION, scope: 'whisper', targetId: 'ミナ', whisperTargets: roster });
    assert.equal(sameName.ok, false);
    assert.equal(sameName.code, 'whisper_target_ambiguous');
    const companionId = scope.freezeUtterance({ text: ACTION, scope: 'whisper', targetId: 'mina', whisperTargets: roster });
    assert.equal(companionId.ok, true);
    assert.equal(companionId.envelope.targetId, 'mina');
    assert.equal(countOf(scope.publicUtteranceContent(npc.envelope, ACTION), CANARY), 0);
    assert.equal(countOf(scope.gmActionFromUtterance({ playerAction: ACTION, envelope: npc.envelope }), CANARY), 1);
    const extension = fs.readFileSync(path.join(root, 'src/extension.ts'), 'utf8');
    assert.match(extension, /resendUtterance\(utteranceEnvelope, \{ scope: 'public' \}\)/);
    assert.match(extension, /whisperTargets: whisperTargetCandidates\(\)/);
    assert.match(extension, /push\(`npc:\$\{id\}`, npc\?\.name\)/);
    assert.match(extension, /loadExistingAcceptedTurnScope\(/);
    assert.equal(extension.includes("branchGeneration: 'current'"), false);
    const locales = ['en', 'ja', 'zh-CN', 'zh-TW'].map(name => fs.readFileSync(path.join(root, 'locales', `${name}.json`), 'utf8'));
    for (const key of ['webview.utterance.public', 'webview.utterance.thought', 'webview.utterance.whisper', 'webview.utterance.covert', 'webview.utterance.direction']) {
        for (const locale of locales) assert.equal(locale.includes(`"${key}"`), true, key);
    }
    console.log('Utterance scope: five sends stay scoped, and outside companions receive no secret.');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
