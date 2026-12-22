#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src/narrativeKnowledgeCore.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
    fileName: 'narrativeKnowledgeCore.ts',
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const nodeRequire = require;
const loaded = { exports: {} };
new vm.Script(compiled, { filename: 'narrativeKnowledgeCore.ts' }).runInContext(vm.createContext({
    exports: loaded.exports,
    module: loaded,
    require(id) { if (id === 'crypto') return nodeRequire('crypto'); throw new Error(id); },
    console,
}));
const knowledge = loaded.exports;
const CANARY = 'CANARY-prince-secret-9c2e';

const missing = knowledge.readNarrativeKnowledge(undefined);
assert.equal(missing.shouldPersist, false);
assert.equal(knowledge.applyNarrativeKnowledgeProposals({ entries: [] }, [], 'auto', 'gm-1', 'hello'), undefined);

const quote = 'ミナだけに王子だと話した';
const spoken = `${quote}。約束はできない`;
const entries = [
    { id: 'user-1', role: 'user', content: spoken },
    { id: 'gm-1', role: 'gm', content: 'ミナは息をのんだ。' },
];
function proposal(extra) {
    return {
        content: CANARY, belief: CANARY, quote, personId: 'npc:mina', subjectRef: 'hero',
        confidence: 'confirmed', channel: 'told', sourceRole: 'user', visibility: 'public', ...extra,
    };
}
const state = { entries, narrativeKnowledge: undefined };
const saved = knowledge.applyNarrativeKnowledgeProposals(state, [
    proposal(),
    proposal(),
    proposal({ personId: 'story:mina-other', personName: 'ミナ' }),
    proposal({ quote: '約束はできない', content: '引き受けた', belief: '引き受けた' }),
    proposal({ confidence: 'suspected', channel: 'guess', belief: '疑っている' }),
    { content: CANARY, quote, personId: 'npc:mina', confidence: 'confirmed', channel: 'told', sourceRole: 'user', unexpected: true },
    proposal({ personId: 'npc:lena', content: 'x'.repeat(800), belief: 'x'.repeat(800), quote }),
    proposal({ personId: 'npc:tow', quote: 'いない引用', content: '漏れ' }),
    proposal({ personId: 'npc:ninth', quote, content: 'nine' }),
], 'auto', 'gm-1', `[Author's Note: 仲間には秘密]\n${spoken}`);
assert.equal(saved.beliefs.length <= 8, true);
assert.equal(saved.beliefs.filter(belief => belief.personId === 'npc:mina' && belief.belief === CANARY).length, 1);
assert.equal(saved.beliefs.some(belief => belief.personId === 'story:mina-other'), true);
assert.equal(saved.beliefs.some(belief => belief.quote === '約束はできない' && belief.approval === 'pending'), true);
assert.equal(saved.beliefs.some(belief => belief.approval === 'accepted' && belief.visibility === 'public'), false);
assert.equal(saved.facts.every(fact => fact.visibility !== 'public'), true);
assert.equal(saved.facts.every(fact => fact.content.length <= 500), true);
assert.equal(saved.beliefs.some(belief => belief.personId === 'npc:ninth'), false);
assert.equal(JSON.stringify(saved).includes('unexpected'), false);

const user2 = { id: 'user-2', role: 'user', content: spoken };
const gm2 = { id: 'gm-2', role: 'gm', content: 'ミナはうなずいた。' };
const revised = knowledge.applyNarrativeKnowledgeProposals({
    entries: [...entries, user2, gm2],
    narrativeKnowledge: saved,
}, [proposal({ content: '本当の名は別にある', belief: '本当の名は別にある', quote })], 'auto', 'gm-2', `[Author's Note: 仲間には秘密]\n${spoken}`);
assert.equal(revised.beliefs.some(belief => belief.belief === '本当の名は別にある'), true);
const undone = knowledge.reconcileNarrativeKnowledge(revised, entries);
assert.equal(undone.beliefs.some(belief => belief.belief === '本当の名は別にある'), false);
assert.equal(undone.beliefs.some(belief => belief.personId === 'npc:mina'), true);

const viewer = knowledge.projectKnowledge(saved, 'npc:lena', 'companion').join('\n');
const own = knowledge.projectKnowledge(saved, 'npc:mina', 'companion').join('\n');
assert.equal(viewer.includes(CANARY), false);
assert.equal(own.includes(CANARY), false, 'pending public upgrade is not an accepted belief');
const accepted = { ...saved, beliefs: saved.beliefs.map(belief => belief.personId === 'npc:mina' ? { ...belief, approval: 'accepted' } : belief) };
assert.equal(knowledge.projectKnowledge(accepted, 'npc:mina', 'companion').join('\n').includes(CANARY), true);
assert.equal(knowledge.projectKnowledge(accepted, 'npc:lena', 'companion').join('\n').includes(CANARY), false);
assert.equal(knowledge.projectKnowledge(accepted, undefined, 'public').length, 0);

const secret = 'ミナだけに王子だと話した';
const whisperUser = {
    id: 'user-w', role: 'user', content: '[whisper:npc:mina]',
    utterance: { text: secret, scope: 'whisper', speakerId: 'player', targetId: 'npc:mina', participantIds: ['npc:mina'] },
};
const whisperGm = { id: 'gm-w', role: 'gm', content: 'ミナは黙った。' };
const modelUtterance = { format: 1, facts: [], beliefs: [], utterances: [{ entryId: 'user-w', scope: 'direction', speakerId: 'player', participantIds: [] }] };
const harvested = knowledge.reconcileNarrativeKnowledge(modelUtterance, [whisperUser, whisperGm]);
assert.equal(harvested.utterances.length, 1);
assert.equal(harvested.utterances[0].scope, 'whisper');
assert.equal(harvested.utterances[0].targetId, 'npc:mina');
assert.equal(whisperUser.content.includes(secret), false);
const whisperSaved = knowledge.applyNarrativeKnowledgeProposals({ entries: [whisperUser, whisperGm] }, [{
    content: CANARY, belief: CANARY, quote: secret, personId: 'npc:mina', subjectRef: 'hero',
    confidence: 'confirmed', channel: 'told', sourceRole: 'user', visibility: 'limited',
}], 'auto', 'gm-w', `[Author's Note: 仲間には見せない]\n[whisper:npc:mina]\n${secret}`);
assert.equal(whisperSaved.utterances[0].scope, 'whisper');
assert.equal(whisperSaved.beliefs.some(belief => belief.belief === CANARY && belief.approval === 'accepted'), true);
assert.equal(knowledge.projectKnowledge(whisperSaved, undefined, 'public').length, 0);
assert.equal(knowledge.projectKnowledge(whisperSaved, 'npc:lena', 'companion').join('\n').includes(CANARY), false);
assert.equal(knowledge.projectKnowledge(whisperSaved, 'npc:mina', 'companion').join('\n').includes(CANARY), true);
const editedUser = { ...whisperUser, utterance: { ...whisperUser.utterance, text: '今日は天気の話だけ' } };
const edited = knowledge.reconcileNarrativeKnowledge(whisperSaved, [editedUser, whisperGm]);
assert.equal(edited.beliefs.find(belief => belief.belief === CANARY).approval, 'pending');
assert.equal(knowledge.projectKnowledge(edited, 'npc:mina', 'companion').join('\n').includes(CANARY), false);
const excluded = knowledge.reconcileNarrativeKnowledge(whisperSaved, [{ ...whisperUser, excludedFromPrompt: true }, whisperGm]);
assert.equal(excluded.beliefs.find(belief => belief.belief === CANARY).approval, 'pending');
const rejected = knowledge.reconcileNarrativeKnowledge({
    ...whisperSaved,
    beliefs: whisperSaved.beliefs.map(belief => belief.belief === CANARY ? { ...belief, approval: 'rejected', quote: '消えた引用' } : belief),
}, [editedUser, whisperGm]);
assert.equal(rejected.beliefs.find(belief => belief.belief === CANARY).approval, 'rejected');
const directionOnly = knowledge.applyNarrativeKnowledgeProposals({
    entries: [{ id: 'user-d', role: 'user', content: '[direction]', utterance: { text: 'この場面は雨', scope: 'direction', speakerId: 'player', participantIds: [] } }],
}, [], 'auto', 'gm-missing', 'ignored');
assert.equal(directionOnly.utterances[0].scope, 'direction');
assert.equal(directionOnly.facts.length, 0);
assert.equal(knowledge.applyNarrativeKnowledgeProposals({
    entries: [{ id: 'user-p', role: 'user', content: 'hello' }],
}, [], 'auto', 'gm-1', '[Author\'s Note: hidden]\nhello'), undefined);
const builder = fs.readFileSync(path.join(root, 'src/gmPromptBuilder.ts'), 'utf8');
assert.equal(builder.includes('reconcileNarrativeKnowledge(state.narrativeKnowledge, getGameEntryHistory())'), true);

const patch = fs.readFileSync(path.join(root, 'src/statePatch.ts'), 'utf8');
assert.match(patch, /hostKnowledge === undefined\) delete commitState\.narrativeKnowledge/);
assert.match(patch, /applyNarrativeKnowledgeProposals\(/);
console.log('Narrative knowledge: old saves stay untouched, and other people do not receive a secret.');
