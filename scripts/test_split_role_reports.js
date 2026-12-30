#!/usr/bin/env node
/** The split-role GM hands on every report that a GM writing the whole turn in one stage can make, each from one stage only. */
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), Module = require('node:module');
const root = path.join(__dirname, '..'), load = Module._load;
Module._load = function (id, ...rest) { return id === 'vscode' ? { workspace: { getConfiguration: () => ({ get: (_k, v) => v }) }, window: {}, env: { language: 'en' } } : load.call(this, id, ...rest); };
const out = name => require(path.join(root, 'out', name));
const a = out('agenticGmCore.js'), { buildVscodeLmTurnResult } = out('vscodeLmTurnResultCore.js');

const said = 'Mina gives you a silver whistle. She is an old friend of Toma. The lighthouse went dark.';
const mechanics = {
    resolvedQuests: ['quest_a'], elapsedWorldTurns: 2, cartographyReveal: { regions: [{ regionId: 'r1', strength: 'rumored' }] },
    tradeOps: [{ op: 'buy', marketLocationId: 'pier', commodityId: 'salt', qty: 1 }], npcAgencyOps: [{ npcId: 'mina', locationId: 'pier', arrivesTurn: 3 }],
    domainOps: { kind: 'monthly_commit', actions: ['commerce'] }, discoveryOps: [{ op: 'add', id: 'find_x', label: 'Shard', discoveryKind: 'material' }],
    encounterOps: [{ op: 'start_combat', encounterId: 'enc_1' }],
    reputationOps: [{ factionId: 'guild', delta: 3 }], relationshipOps: [{ a: 'mina', b: 'toma', delta: 5 }],
    campaignResourceOps: [{ op: 'delta', resourceId: 'oil', amount: -1 }], settlementOps: [{ type: 'expand_layer', layerId: 'l1' }],
    vehicleOps: [{ type: 'refuel_vehicle', vehicleId: 'v1', amount: 2 }], mobileBaseOps: [{ type: 'dock_mobile_base', vehicleId: 'v1' }],
    guildOps: { kind: 'weekly_commit', actions: ['recruit'] }, playerCharacter: { name: 'Ao', description: 'A courier.' },
};
const story = {
    narrativeMemoryProposals: [{ kind: 'memory', content: 'A gift.', sourceRole: 'gm', quote: 'Mina gives you a silver whistle.' }],
    narrativeKnowledgeProposals: [{ personId: 'player', content: 'The light is out.', visibility: 'public', quote: 'The lighthouse went dark.' }],
    initiative: { id: 'i1', quote: 'The lighthouse went dark.' }, area: 'Fog Harbor', news: { content: 'The lighthouse went dark.', quote: 'The lighthouse went dark.', size: 'big' },
    keepsake: { name: 'silver whistle', from: 'Mina', quote: 'Mina gives you a silver whistle.' }, ties: [{ a: 'Mina', b: 'Toma', tie: 'old friends', quote: 'She is an old friend of Toma.' }],
    fight: { act: 'none' }, technique: { name: 'Lamp Flash', look: 'light', from: '', who: '', quote: 'The lighthouse went dark.' },
};
const context = [...Object.keys(mechanics), ...Object.keys(story)].map(k => `If so, set turn_result.${k} as told.`).join('\n');
const split = (first, second, provider = 'grok') => {
    const referee = a.parseRefereeResultJson(JSON.stringify({ turnId: 'turn-2', ...first }));
    const merged = a.mergeAgenticTurnResult({ playerAction: 'look', referee, narrator: second && a.parseNarratorResultJson(JSON.stringify({ narration: said, ...second })), fallbackNarration: 'x', provider }).result;
    return { referee, merged: JSON.parse(JSON.stringify(merged)) };
};
const pick = (o, keys) => Object.fromEntries(Object.keys(keys).filter(k => k in o).map(k => [k, o[k]]));

// ── Nothing a reply can report is left out ──
const got = split(mechanics, story).merged;
assert.deepEqual(Object.keys({ ...mechanics, ...story }).filter(k => !(k in got)), [], 'lost on the way');
// The mechanics' own checks may fill in a detail; the rest arrives as it was said.
assert.deepEqual(pick(got, story), story);
for (const k of ['reputationOps', 'relationshipOps', 'campaignResourceOps', 'settlementOps', 'vehicleOps', 'mobileBaseOps', 'guildOps', 'playerCharacter', 'resolvedQuests', 'elapsedWorldTurns']) assert.deepEqual(got[k], mechanics[k], k);

// Every field of a turn is either the reply itself, the program's own, or one of these reports.
const own = ['turnId', 'playerAction', 'narration', 'diceLedger', 'statePatch', 'media', 'gmEntry', 'triggeredLore', 'promptReceipt', 'metadata', 'agentic', 'beforeHash', 'afterHash', 'appliedAt'];
const types = fs.readFileSync(path.join(root, 'src/types/TurnResult.ts'), 'utf8').replace(/\r/g, ''), body = types.slice(types.indexOf('export interface TurnResult {'));
assert.deepEqual([...body.matchAll(/^ {4}(\w+)\??:/gm)].map(m => m[1]).filter(k => !own.includes(k)).sort(), Object.keys({ ...mechanics, ...story }).sort());

// ── The same as the GM that writes a turn in one stage ──
for (const nested of [false, true]) {
    const says = nested ? { turn_result: { ...mechanics, ...story } } : { ...mechanics, ...story };
    const one = JSON.parse(JSON.stringify(buildVscodeLmTurnResult({ prev: {}, llmJson: says, narrative: said, turnId: 'turn-2', locale: 'en' })));
    const two = split(says, says, 'vscode-lm').merged, reports = pick(one, { ...mechanics, ...story });
    assert.ok(Object.keys(reports).length >= Object.keys(story).length + 4);
    assert.deepEqual(pick(two, reports), reports, nested ? 'inside turn_result' : 'at the top level');
}
assert.equal(split({}, { area: '' }).merged.area, '', 'on the road is an answer');
assert.deepEqual(pick(split({}, { ties: 'x', keepsake: 'x', news: 7, area: 3, narrativeMemoryProposals: {} }).merged, story), {});

// ── Once, and from the stage it belongs to ──
const draft = split({ ...story, keepsake: { name: 'draft' } }, null);
assert.deepEqual(pick(draft.merged, story), {}, 'a draft of the first stage counts for nothing');
assert.deepEqual(pick(split({}, mechanics).merged, mechanics), {}, 'the storyteller does not move the mechanics');
const both = split({ ...mechanics, ...story, keepsake: { name: 'draft' } }, { ...story, elapsedWorldTurns: 9, vehicleOps: [{ type: 'x' }] }).merged;
assert.deepEqual([both.keepsake.name, both.elapsedWorldTurns, both.vehicleOps], ['silver whistle', 2, mechanics.vehicleOps]);
assert.deepEqual(pick(split(mechanics, { ...story, promptReceipt: {}, afterHash: 'x' }).merged, { promptReceipt: 1, afterHash: 1 }), {}, 'what only the program writes');
// A GM that reports none of this in one stage reports none of it in two.
assert.deepEqual(pick(split({}, story, 'ollama').merged, story), {});

// ── What each stage is asked ──
const ask = (basePrompt, provider = 'grok', referee = { turnId: 'turn-2' }) => {
    const i = { basePrompt, playerAction: 'look', provider };
    return [a.buildRefereePrompt({ ...i, suggestedTurnId: 'turn-2' }), a.buildNarratorPrompt({ ...i, referee })].map(p => p.slice(p.indexOf("You are LoreRelay's")));
};
const [first, second] = ask(context);
for (const k of Object.keys(mechanics)) assert.ok(first.includes(`"${k}"`), `the first stage is asked for ${k}`);
for (const k of Object.keys(story)) { assert.ok(second.includes(`"${k}"`), `the second stage is asked for ${k}`); assert.match(first, new RegExp(`Leave out [^\\n]*"${k}"`)); }
assert.doesNotMatch(second, /"vehicleOps"|"guildOps"/);
const one = ask('Add turn_result.keepsake {"name"}.');
assert.ok(one[1].includes('"keepsake"') && !one[1].includes('"ties"'), 'only what the settings ask for');
for (const [text, by] of [['context', 'grok'], [context, 'ollama']]) assert.doesNotMatch(ask(text, by)[1], /Story reports/);
// The one-stage instructions of VS Code's AI ask for memories, whatever the context says.
const lm = a.buildNarratorPrompt({ basePrompt: 'context', playerAction: 'look', provider: 'vscode-lm', referee: { turnId: 'turn-2' } });
assert.match(lm, /asks for "narrativeMemoryProposals", "narrativeKnowledgeProposals", add it yourself/);
// A fight for the battle screen is asked for in its own words, and story only asks for no fight at all.
const { buildStoryCombatPromptInstruction } = out('combatEncounterTurnOpsCore.js');
assert.match(ask(buildStoryCombatPromptInstruction())[0], /asks for "encounterOps", add it/);
const rulesText = fs.readFileSync(path.join(root, 'src/gmPromptBuilder.ts'), 'utf8').match(/'(STORY ONLY: .*)'\);/)[1];
assert.match(rulesText, /no turn_result\.fight/);
for (const text of ask(rulesText)) assert.doesNotMatch(text, /\[Fights\]|\[Story reports\]|\[More reports\]/);
assert.ok(ask(`${rulesText}\nAdd turn_result.keepsake {}.`)[1].includes('asks for "keepsake", add it'));
// What the first stage left in its file is replaced by what was taken from it.
assert.match(fs.readFileSync(path.join(root, 'src/agenticGmRunner.ts'), 'utf8').replace(/\r/g, ''), /if \(referee\) \{\n\s*persistStageJson\(refereeResultPath, referee\);/);
// The second stage hears no more of the first than before.
assert.ok(!ask(context, 'grok', split({ ...story, keepsake: { name: 'DRAFT-SECRET' }, narrativeKnowledgeProposals: [{ content: 'DRAFT-SECRET' }] }).referee)[1].includes('DRAFT-SECRET'));

// ── And it is stored ──
const line = (id, role, content) => ({ id, role, sender: role === 'gm' ? 'GM' : 'You', content });
const before = { entries: [line('turn-1', 'gm', 'A pier.'), line('u1', 'user', 'I talk to Mina.')] }, after = { entries: [...before.entries, line('turn-2', 'gm', said)] };
const keep = ctx => out('narrativeKeepsakesCore.js').recordKeepsakeReport(before, after, got.keepsake, 'turn-2', ctx);
assert.equal(keep({ on: true }).items[0].name, 'silver whistle');
assert.equal(keep({ on: false }), undefined, 'switched off');
assert.ok(JSON.stringify(out('narrativeTiesCore.js').recordTieReport(before, after, got.ties, 'turn-2', { on: true })).includes('old friends'));
console.log('Split-role GM reports: OK');
