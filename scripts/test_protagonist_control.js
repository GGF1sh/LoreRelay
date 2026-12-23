'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const { narrativeGuidance, resolvedControl, findConsistencyWarnings } = require('../out/protagonistControlCore');
const { normalizeGameRules } = require('../out/gameRulesCore');

const SECRET = 'CANARY-hidden-prince-name-1a2b';
const old = { enableRpgMechanics: false, diceDifficulty: 'Normal' };
const oldJson = JSON.stringify(old);
const legacy = normalizeGameRules(old);
assert.equal(JSON.stringify(old), oldJson);
assert.equal(legacy.protagonistControl, 'legacy');
assert.equal(legacy.controlDialogue, 'inherit');
assert.equal(narrativeGuidance(legacy), '');
assert.equal(narrativeGuidance({ protagonistControl: 'nope', narrativeLength: 'huge' }), '');

for (const preset of ['manual', 'standard', 'novel']) {
    const text = narrativeGuidance({ protagonistControl: preset });
    assert.equal(text.includes('Trade, contracts, and promises'), true, preset);
    assert.equal(text.includes('Narration never grants money'), true, preset);
}
assert.match(narrativeGuidance({ protagonistControl: 'standard' }), /dialogue: do not invent/);
assert.match(narrativeGuidance({ protagonistControl: 'standard' }), /Protagonist control: dialogue: do not invent; inner thought: do not invent; light body reaction: may complete; ordinary action: may complete; romance: do not invent; important decision: do not invent/);
assert.match(narrativeGuidance({ protagonistControl: 'standard' }), /Do not write quoted lines for the protagonist beyond what the player entered; describe reactions of others and stop for the player\./);
assert.equal(narrativeGuidance({ protagonistControl: 'novel' }).includes('Do not write quoted lines'), false);
assert.equal(narrativeGuidance({ protagonistControl: 'manual', controlDialogue: 'allow' }).includes('Do not write quoted lines'), false);
assert.match(narrativeGuidance({ protagonistControl: 'manual' }), /Do not write quoted lines for the protagonist/);
assert.match(narrativeGuidance({ protagonistControl: 'novel', controlDialogue: 'forbid' }), /Do not write quoted lines for the protagonist/);
assert.match(narrativeGuidance({ protagonistControl: 'standard' }), /inner thought: do not invent/);
assert.match(narrativeGuidance({ protagonistControl: 'standard' }), /light body reaction: may complete/);
assert.match(narrativeGuidance({ protagonistControl: 'standard' }), /ordinary action: may complete/);
assert.match(narrativeGuidance({ protagonistControl: 'standard' }), /romance: do not invent/);
assert.match(narrativeGuidance({ protagonistControl: 'standard' }), /important decision: do not invent/);
assert.match(narrativeGuidance({ protagonistControl: 'manual' }), /ordinary action: do not invent/);
assert.match(narrativeGuidance({ protagonistControl: 'novel' }), /dialogue: may complete/);
assert.match(narrativeGuidance({ protagonistControl: 'novel' }), /inner thought: may complete/);
assert.equal(resolvedControl({ protagonistControl: 'manual', controlDialogue: 'allow' }).dialogue, true);
assert.match(narrativeGuidance({ protagonistControl: 'manual', controlDialogue: 'allow' }), /dialogue: may complete/);
assert.match(narrativeGuidance({ protagonistControl: 'standard', narrativeLength: 'long' }), /length=long/);
assert.equal(narrativeGuidance({ protagonistControl: 'standard', narrativePace: 'bogus' }).includes('bogus'), false);

const kept = normalizeGameRules({ diceDifficulty: 'Hard' }, normalizeGameRules({ protagonistControl: 'standard', narrativeLength: 'long' }));
assert.equal(kept.protagonistControl, 'standard');
assert.equal(kept.narrativeLength, 'long');
assert.equal(kept.diceDifficulty, 'Hard');
assert.equal(normalizeGameRules({ protagonistControl: 'public' }).protagonistControl, 'legacy');

const spoken = 'あなたは「王子だと名乗った」と言った。';
const invented = findConsistencyWarnings({ narration: spoken, playerAction: '風鈴を見る', rules: { protagonistControl: 'standard' } });
assert.equal(invented.length, 1);
assert.equal(invented[0].evidence.includes('王子だと名乗った'), true);
assert.equal(JSON.stringify(invented).includes(SECRET), false);
assert.deepEqual(invented[0].choices, ['correct', 'register', 'ignore']);
assert.equal(findConsistencyWarnings({ narration: spoken, playerAction: '風鈴を見る', rules: { protagonistControl: 'novel' } }).length, 0);
assert.equal(findConsistencyWarnings({ narration: spoken, playerAction: '風鈴を見る', rules: { protagonistControl: 'standard', controlDialogue: 'allow' } }).length, 0);
assert.equal(findConsistencyWarnings({ narration: spoken, playerAction: '王子だと名乗った', rules: { protagonistControl: 'standard' } }).length, 0);
assert.equal(findConsistencyWarnings({ narration: spoken, playerAction: '風鈴を見る', rules: {} }).length, 0);

const quote = '風鈴は赤かった';
const state = {
    credits: 12,
    entries: [{ content: `ミナは${quote}と言った。` }],
    narrativeMemory: { records: [{ id: 'corr-1', kind: 'correction', quote, content: SECRET, approval: 'accepted' }] },
};
const before = JSON.stringify(state);
const warnings = findConsistencyWarnings({
    narration: `新しい描写でも${quote}のままです。`,
    playerAction: '聞く',
    rules: { protagonistControl: 'standard' },
    corrections: state.narrativeMemory.records,
    entries: state.entries,
});
assert.equal(JSON.stringify(state), before);
assert.equal(warnings.some(warning => warning.id === 'correction-corr-1'), true);
assert.equal(JSON.stringify(warnings).includes(SECRET), false);
assert.equal(JSON.stringify(warnings).includes(quote), false);
assert.equal(findConsistencyWarnings({
    narration: `新しい描写でも${quote}のままです。`,
    playerAction: '聞く',
    rules: { protagonistControl: 'standard' },
    corrections: [{ id: 'corr-1', quote, content: SECRET, approval: 'pending' }],
    entries: state.entries,
}).length, 0);
assert.equal(findConsistencyWarnings({
    narration: `新しい描写でも${quote}のままです。`,
    playerAction: '聞く',
    rules: { protagonistControl: 'standard' },
    corrections: [{ id: 'corr-1', quote, content: SECRET, approval: 'accepted' }],
    entries: [{ content: '別の話' }],
}).length, 0);

const guide = JSON.parse(fs.readFileSync(path.join(root, 'resources/browser-start/settings.guide.json'), 'utf8'));
const reunion = JSON.parse(fs.readFileSync(path.join(root, 'resources/browser-start/reunion-three-people.json'), 'utf8'));
const example = JSON.parse(fs.readFileSync(path.join(root, 'resources/browser-start/example.json'), 'utf8'));
for (const preset of Object.values(guide.presets)) assert.equal(preset.gameRules.protagonistControl, 'standard');
assert.equal(reunion.gameRules.protagonistControl, 'standard');
assert.equal(example.gameRules.protagonistControl, 'standard');

const boot = fs.readFileSync(path.join(root, 'webview/modules/90-bootstrap.js'), 'utf8');
const start = boot.indexOf("msg.type === 'consistencyWarning'");
assert.equal(start > 0, true);
const branch = boot.slice(start, boot.indexOf('} else if', start));
assert.equal(branch.includes('postMessage'), false);
assert.equal(branch.includes('saveState'), false);
const handler = boot.slice(boot.indexOf('function showConsistencyWarning'), boot.indexOf('function updateRelayToggleButton'));
assert.equal(handler.includes('postMessage'), false);
assert.equal(handler.includes('saveState'), false);
assert.equal(handler.includes('messageHistory'), false);

for (const locale of ['en', 'ja', 'zh-CN', 'zh-TW']) {
    const data = JSON.parse(fs.readFileSync(path.join(root, 'locales', `${locale}.json`), 'utf8'));
    for (const key of ['webview.gameRules.protagonistControl', 'webview.gameRules.controlDialogue', 'webview.gameRules.narrativeLength', 'webview.consistency.correct', 'webview.consistency.register', 'webview.consistency.ignore']) {
        assert.equal(typeof data[key], 'string', `${locale} ${key}`);
    }
}

const builder = fs.readFileSync(path.join(root, 'src/gmPromptBuilder.ts'), 'utf8');
const internalStart = builder.indexOf('function buildProductionPromptAssemblyInternal');
const internalEnd = builder.indexOf('export function buildProductionPromptAssembly(');
const internal = builder.slice(internalStart, internalEnd);
assert.equal(internal.includes('narrativeGuidance'), false);
assert.equal(builder.includes("considerInspectorChunk('narrativeGuidance'"), true);
assert.equal(builder.includes("considerPromptChunk(meta, 'narrativeGuidance'"), true);
assert.equal(builder.includes("narrativeGuidance: 'system_rules'"), true);
const { PROMPT_CHUNK_PRIORITIES, isPromptChunkNeverEvict } = require('../out/gmPromptBuilderCore');
const inspector = require('../out/contextInspectorCore');
assert.equal(typeof PROMPT_CHUNK_PRIORITIES.narrativeGuidance, 'number');
assert.equal(PROMPT_CHUNK_PRIORITIES.narrativeGuidance > PROMPT_CHUNK_PRIORITIES.narrativeTime, true);
assert.equal(isPromptChunkNeverEvict('narrativeGuidance'), true);
assert.equal(inspector.CONTEXT_INSPECTOR_CATEGORY_BY_CHUNK_ID.narrativeGuidance, 'system');
assert.equal(inspector.DEFAULT_CONTEXT_INSPECTOR_LABELS.narrativeGuidance, 'Narrative Guidance');

console.log('PASS protagonist control: legacy stays quiet, new standard is explicit, warnings do not change state');
