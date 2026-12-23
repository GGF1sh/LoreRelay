'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');

const root = path.join(__dirname, '..');
const { findConsistencyWarnings } = require('../out/protagonistControlCore');
const { decideUnansweredPlayerInput } = require('../out/playerInputEntryCore');
const { PROMPT_CHUNK_PRIORITIES } = require('../out/gmPromptBuilderCore');

const mockVscode = {
    workspace: {
        isTrusted: true,
        workspaceFolders: [],
        getConfiguration: () => ({ get: (_key, fallback) => fallback, update: async () => undefined }),
        onDidChangeConfiguration: () => ({ dispose() {} }),
        createFileSystemWatcher: () => ({ onDidCreate() {}, onDidChange() {}, onDidDelete() {}, dispose() {} }),
    },
    window: {
        createOutputChannel: () => ({ append() {}, appendLine() {}, clear() {}, show() {}, dispose() {} }),
        showWarningMessage: () => {},
        showErrorMessage: () => {},
        showInformationMessage: async () => undefined,
        setStatusBarMessage: () => {},
    },
    env: { language: 'en' },
    Uri: { file: (p) => ({ fsPath: p, toString: () => p }) },
};
const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'vscode') return mockVscode;
    return originalLoad.apply(this, arguments);
};
const { buildPartyPromptContextFromData, buildPartyDirectorPromptContextFromData } = require('../out/gmPromptBuilder');

const policy = { partyFieldChars: 80, partyExampleChars: 80, dynamicProfileChars: 80 };


function loadFrom(map) {
    return (id) => map[id];
}

function sectionAfter(text, header) {
    const start = text.indexOf(header);
    assert.equal(start >= 0, true, header);
    const rest = text.slice(start + header.length);
    const next = rest.search(/\n\[/);
    return next < 0 ? rest : rest.slice(0, next);
}

const ao = {
    id: 'char_ade94c',
    name: 'アオ',
    description: '雨の匂いがする斥候。',
    personality: '短い言葉で動く。',
    controlledBy: 'player',
    stSource: {
        scenario: '港の朝',
        system_prompt: '一人称は私',
        first_mes: '着いた。',
        mes_example: 'アオ: 先に行く。',
    },
};
const mina = {
    id: 'char_mina',
    name: 'ミナ',
    description: '明るい水夫。',
    personality: 'よく喋る。',
    controlledBy: 'ai',
};
const ren = {
    id: 'char_ren',
    name: 'レン',
    description: '静かな観測者。',
    personality: '黙って見る。',
    controlledBy: 'gm',
};
const unnamed = {
    id: 'char_open',
    name: 'カオル',
    description: '制御者が未設定。',
    personality: '普通。',
};
const wrongCase = {
    id: 'char_case',
    name: 'アオ',
    description: '名前だけでは主人公にしない。',
    personality: '仲間。',
    controlledBy: 'Player',
};
const secondPlayer = {
    id: 'char_two',
    name: 'ユキ',
    description: 'もう一人の人間。',
    personality: '慎重。',
    controlledBy: 'player',
};

const playerOnly = buildPartyPromptContextFromData(policy, [ao.id], { [ao.id]: '昨日の約束' }, loadFrom({ [ao.id]: ao }));
assert.equal(playerOnly.includes('[Player Character]'), true);
assert.equal(playerOnly.includes('This is the protagonist played by the human.'), true);
assert.equal(playerOnly.includes('"Player" input is this character\'s own speech, thought and action.'), true);
assert.equal(playerOnly.includes('never a companion or bystander standing next to the player.'), true);
assert.equal(playerOnly.includes('Follow the Protagonist control rules'), true);
assert.equal(playerOnly.includes('--- アオ (ID: char_ade94c) ---'), true);
assert.equal(playerOnly.includes('Description: 雨の匂いがする斥候。'), true);
assert.equal(playerOnly.includes('Personality: 短い言葉で動く。'), true);
assert.equal(playerOnly.includes('Scenario: 港の朝'), true);
assert.equal(playerOnly.includes('Character rules: 一人称は私'), true);
assert.equal(playerOnly.includes('Opening line hint: 着いた。'), true);
assert.equal(playerOnly.includes('Example dialogue:\nアオ: 先に行く。'), true);
assert.equal(playerOnly.includes('Dynamic memory: 昨日の約束'), true);
assert.equal(playerOnly.includes('[Party Members]'), false);
assert.equal(playerOnly.includes('Have party members react'), false);
assert.equal(playerOnly.includes('Each of these is a human-played character.'), false);

const longPolicy = { partyFieldChars: 10, partyExampleChars: 10, dynamicProfileChars: 10 };
const longAo = { ...ao, description: '12345678901234567890' };
const clamped = buildPartyPromptContextFromData(longPolicy, [ao.id], {}, loadFrom({ [ao.id]: longAo }));
assert.equal(clamped.includes('Description: 1234567...'), true);

const mixedMap = { [ao.id]: ao, [mina.id]: mina, [ren.id]: ren, [unnamed.id]: unnamed };
const mixed = buildPartyPromptContextFromData(policy, [ao.id, mina.id, ren.id, unnamed.id], {}, loadFrom(mixedMap));
const playerSection = sectionAfter(mixed, '[Player Character]');
const partySection = sectionAfter(mixed, '[Party Members]');
assert.equal(playerSection.includes('--- アオ (ID: char_ade94c) ---'), true);
assert.equal(playerSection.includes('--- ミナ'), false);
assert.equal(partySection.includes('--- ミナ (ID: char_mina) ---'), true);
assert.equal(partySection.includes('--- レン (ID: char_ren) ---'), true);
assert.equal(partySection.includes('--- カオル (ID: char_open) ---'), true);
assert.equal(partySection.includes('--- アオ'), false);
assert.equal(partySection.includes('Have party members react in character, converse with each other, and adapt gear to the current world theme.'), true);
assert.equal(mixed.indexOf('[Player Character]') < mixed.indexOf('[Party Members]'), true);

const byNameOnly = buildPartyPromptContextFromData(policy, [wrongCase.id], {}, loadFrom({ [wrongCase.id]: wrongCase }));
assert.equal(byNameOnly.includes('[Player Character]'), false);
assert.equal(byNameOnly.includes('[Party Members]'), true);
assert.equal(byNameOnly.includes('--- アオ (ID: char_case) ---'), true);
assert.equal(byNameOnly.includes('Have party members react'), true);

const several = buildPartyPromptContextFromData(policy, [ao.id, secondPlayer.id], {}, loadFrom({ [ao.id]: ao, [secondPlayer.id]: secondPlayer }));
assert.equal(several.includes('Each of these is a human-played character.'), true);
assert.equal(several.includes('--- アオ (ID: char_ade94c) ---'), true);
assert.equal(several.includes('--- ユキ (ID: char_two) ---'), true);
assert.equal(several.includes('This is the protagonist played by the human.'), false);
assert.equal(several.includes('[Party Members]'), false);
assert.equal(buildPartyPromptContextFromData(policy, [], {}, () => undefined), '');

function member(extra) {
    return {
        verbosity: 50,
        muted: false,
        forceSpeak: false,
        relationships: {},
        hasRuntimeOverrides: false,
        ...extra,
    };
}
function director(members, notes) {
    return {
        global: { npcBanterEnabled: true, combatQuietMode: true },
        members,
        ...(notes ? { notes } : {}),
        hasRuntimeOverrides: false,
    };
}

const playerDirector = buildPartyDirectorPromptContextFromData(director({
    [ao.id]: member({ verbosity: 90, forceSpeak: true, relationships: { [mina.id]: 'romance' } }),
}, 'keep the dock quiet'), loadFrom({ [ao.id]: ao, [mina.id]: mina }));
assert.equal(playerDirector.includes('Director notes: keep the dock quiet'), true);
assert.equal(playerDirector.includes('NPC banter'), false);
assert.equal(playerDirector.includes('Combat quiet'), false);
assert.equal(playerDirector.includes('verbosity'), false);
assert.equal(playerDirector.includes('FORCE SPEAK'), false);
assert.equal(playerDirector.includes('romance'), false);
assert.equal(playerDirector.includes('Respect muted'), false);
assert.equal(playerDirector.includes(ao.id), false);
assert.equal(buildPartyDirectorPromptContextFromData(director({
    [ao.id]: member({ forceSpeak: true }),
}), loadFrom({ [ao.id]: ao })), '');

const mixedDirector = buildPartyDirectorPromptContextFromData(director({
    [ao.id]: member({ verbosity: 90, forceSpeak: true, muted: true, relationships: { [mina.id]: 'romance' } }),
    [mina.id]: member({ verbosity: 80, relationships: { [ao.id]: 'friend' } }),
    [unnamed.id]: member({ verbosity: 50 }),
}, 'notes stay'), loadFrom(mixedMap));
assert.equal(mixedDirector.includes('NPC banter: ON'), true);
assert.equal(mixedDirector.includes('Combat quiet mode: ON'), true);
assert.equal(mixedDirector.includes('Director notes: notes stay'), true);
assert.equal(mixedDirector.includes('--- ミナ (char_mina) ---'), true);
assert.equal(mixedDirector.includes('verbosity: high'), true);
assert.equal(mixedDirector.includes('Relationships: アオ: friend'), true);
assert.equal(mixedDirector.includes('--- カオル (char_open) ---'), true);
assert.equal(mixedDirector.includes('verbosity: 50/100'), true);
assert.equal(mixedDirector.includes('--- アオ'), false);
assert.equal(mixedDirector.includes('FORCE SPEAK'), false);
assert.equal(mixedDirector.includes('romance'), false);
assert.equal(mixedDirector.includes('MUTED'), false);
assert.equal(mixedDirector.includes('Respect muted/verbosity flags.'), true);
assert.equal(buildPartyDirectorPromptContextFromData(undefined, () => undefined), '');

const standard = { protagonistControl: 'standard' };
function warn(narration, playerAction, names) {
    return findConsistencyWarnings({ narration, playerAction, rules: standard, protagonistNames: names });
}
for (const narration of [
    'アオは「行こう」と言った。',
    'アオが「行こう」と笑った。',
    'アオ「行こう」',
    '「行こう」とアオは言った。',
    '「行こう」とアオが続けた。',
]) {
    const found = warn(narration, '窓を見る', ['アオ']);
    assert.equal(found.length, 1, narration);
    assert.equal(found[0].id, 'control-dialogue');
    assert.equal(found[0].evidence.includes('行こう'), true, narration);
    assert.deepEqual(found[0].choices, ['correct', 'register', 'ignore']);
}
assert.equal(warn('アオは「行こう」と言った。', '行こう', ['アオ']).length, 0);
assert.equal(warn('アオは窓の外を見た。\nミナは「行こう」と言った。', '窓を見る', ['アオ']).length, 0);
assert.equal(warn('アオは驚いた。ミナが「本当？」と聞いた。', '見る', ['アオ']).length, 0);
assert.equal(warn('カアオは「行こう」と言った。カアオが「行こう」と続け、カアオ「行こう」とも書いた。「行こう」とカアオは言った。「行こう」とカアオが言った。', '見る', ['アオ']).length, 0);
assert.equal(warn('アオカは「行こう」と言った。', '見る', ['アオ']).length, 0);
assert.equal(warn('アXオは「秘密」と言った。', '見る', ['ア.オ']).length, 0);
assert.equal(warn('ア.オは「秘密」と言った。', '見る', ['ア.オ']).length, 1);
const names = ['', '  ', 'アオ'];
const namesBefore = JSON.stringify(names);
const firstOk = warn('あなたは「見た」と言い、アオは「行こう」と続けた。', '見た', names);
assert.equal(JSON.stringify(names), namesBefore);
assert.equal(firstOk.length, 1);
assert.equal(firstOk[0].evidence.includes('行こう'), true);
const bothInvented = warn('あなたは「甲」と言い、アオは「乙」と言った。', '見る', ['アオ']);
assert.equal(bothInvented.length, 1);
assert.equal(bothInvented[0].evidence.includes('甲'), true);
assert.equal(warn('は「行こう」', '見る', ['', '   ']).length, 0);
assert.equal(findConsistencyWarnings({
    narration: 'アオは「行こう」と言った。',
    playerAction: '見る',
    rules: { protagonistControl: 'novel' },
    protagonistNames: ['アオ'],
}).length, 0);
assert.equal(findConsistencyWarnings({
    narration: 'あなたは「王子だと名乗った」と言った。',
    playerAction: '風鈴を見る',
    rules: standard,
}).length, 1);

function userEntry(content, utterance, id = 'user-1') {
    return { id, role: 'user', content, ...(utterance ? { utterance } : {}) };
}
function assertSameDecision(hostDecision, webDecision, label) {
    assert.equal(webDecision.append, hostDecision.append, label);
    assert.equal(webDecision.reuseId, hostDecision.reuseId, label);
}
const cases = [];
function check(entries, incoming, expectAppend, reuseId, label) {
    const snapshot = JSON.stringify(entries);
    const hostDecision = decideUnansweredPlayerInput(entries, incoming);
    assert.equal(JSON.stringify(entries), snapshot, label);
    assert.equal(hostDecision.append, expectAppend, label);
    assert.equal(hostDecision.reuseId, reuseId, label);
    cases.push({ entries, incoming, expectAppend, reuseId, label, hostDecision });
}
const hello = [userEntry('こんにちは')];
check(hello, { content: 'こんにちは' }, false, 'user-1', 'public resend');
check(hello, { content: 'こんにちは', utterance: { scope: 'public', participantIds: ['other'] } }, false, 'user-1', 'public scope with extra fields');
check(hello, { content: '別の行動' }, true, undefined, 'different action');
check([...hello, { id: 'gm-1', role: 'gm', content: '返事' }], { content: 'こんにちは' }, true, undefined, 'after GM reply');
check([...hello, { id: 'sys-1', role: 'system', content: 'GM failed' }], { content: 'こんにちは' }, false, 'user-1', 'system is not an answer');
check([...hello, { id: 'err-1', role: 'error', content: 'nope' }], { content: 'こんにちは' }, false, 'user-1', 'error is not an answer');
check([...hello, { id: 'gm-1', role: 'gm', content: '返事' }, { id: 'sys-2', role: 'system', content: 'later' }], { content: 'こんにちは' }, true, undefined, 'system after a reply still counts as answered');
const whisper = { scope: 'whisper', targetId: 'char_mina', text: '秘密', participantIds: ['char_mina'], adventureGeneration: '1' };
const whisperEntries = [userEntry('[whisper:char_mina]', whisper, 'user-w')];
check(whisperEntries, { content: '[whisper:char_mina]', utterance: { ...whisper, participantIds: ['changed'], adventureGeneration: '2' } }, false, 'user-w', 'whisper resend ignores unrelated envelope fields');
check(whisperEntries, { content: '[whisper:char_ren]', utterance: { ...whisper, targetId: 'char_ren' } }, true, undefined, 'different whisper target');
check(whisperEntries, { content: '[whisper:char_mina]', utterance: { ...whisper, text: '別のこと' } }, true, undefined, 'different whisper text');
check(whisperEntries, { content: '秘密' }, true, undefined, 'public text is not the whisper marker');
check([], { content: 'こんにちは' }, true, undefined, 'empty history');

const webSource = fs.readFileSync(path.join(root, 'webview/modules/10-game-state.js'), 'utf8');
const removed = [];
const elements = {};
function bubble(id) {
    const node = { id: `msg-${id}`, remove() { removed.push(this.id); } };
    elements[node.id] = node;
    return node;
}
const context = {
    messageHistory: [],
    console,
    document: {
        querySelectorAll: () => [],
        getElementById: (id) => elements[id] || null,
        body: { setAttribute() {} },
    },
    T: (key) => key,
};
vm.createContext(context);
vm.runInContext(webSource, context);
for (const item of cases) {
    const webDecision = context.decideUnansweredPlayerInput(item.entries, item.incoming);
    assertSameDecision(item.hostDecision, webDecision, `webview ${item.label}`);
}
bubble('user-remote-1');
bubble('user-remote-2');
context.messageHistory = [
    { id: 'user-remote-1', role: 'user', content: 'こんにちは' },
    { id: 'sys-1', role: 'system', content: 'GM failed' },
    { id: 'user-remote-2', role: 'user', content: 'こんにちは' },
];
assert.equal(context.adoptUnansweredPlayerCopy({ id: 'user-100', role: 'user', content: 'こんにちは' }), true);
assert.deepEqual(context.messageHistory.map((entry) => entry.id), ['user-100', 'sys-1']);
assert.deepEqual(removed, ['msg-user-remote-2']);
context.messageHistory = [
    { id: 'user-1', role: 'user', content: 'こんにちは' },
    { id: 'gm-1', role: 'gm', content: '返事' },
];
assert.equal(context.adoptUnansweredPlayerCopy({ id: 'user-2', role: 'user', content: 'こんにちは' }), false);
assert.equal(context.messageHistory[0].id, 'user-1');
context.messageHistory = [{
    id: 'user-local',
    role: 'user',
    content: '秘密',
    utterance: { scope: 'whisper', targetId: 'char_mina', text: '秘密' },
}];
bubble('user-local');
assert.equal(context.adoptUnansweredPlayerCopy({
    id: 'user-host',
    role: 'user',
    content: '[whisper:char_mina]',
    utterance: { scope: 'whisper', targetId: 'char_mina', text: '秘密' },
}), true);
assert.equal(context.messageHistory.length, 1);
assert.equal(context.messageHistory[0].id, 'user-host');
assert.equal(context.messageHistory[0].content, '秘密');
assert.equal(elements['msg-user-local'].id, 'msg-user-host');

// A name typed in the webview differs from the resolved target the host saved.
bubble('user-saved');
bubble('user-extra');
removed.length = 0;
context.messageHistory = [
    { id: 'user-saved', role: 'user', content: '[whisper:npc:npc_mina]', utterance: { scope: 'whisper', targetId: 'npc:npc_mina', text: '秘密' } },
    { id: 'user-extra', role: 'user', content: '秘密', utterance: { scope: 'whisper', targetId: 'ミナ', text: '秘密' } },
];
assert.equal(context.dropReusedPlayerInput('user-extra', 'user-saved'), true);
assert.deepEqual(context.messageHistory.map((entry) => entry.id), ['user-saved']);
assert.deepEqual(removed, ['msg-user-extra']);
assert.equal(context.dropReusedPlayerInput('missing', 'user-saved'), false);
context.messageHistory = [{ id: 'user-extra2', role: 'user', content: '秘密' }];
assert.equal(context.dropReusedPlayerInput('user-extra2', 'user-saved'), true);
assert.equal(context.messageHistory[0].id, 'user-saved');

// An old save holds the same line three times. It is one bubble, and later updates must not bring the repeats back.
{
    const gmEntry = (id) => ({ id, role: 'gm', content: id });
    const saved = [gmEntry('opening'), ...['a', 'b', 'c'].map(id => userEntry('1. ミナと話す', undefined, `user-${id}`)), gmEntry('turn-1')];
    const drawn = [];
    const view = { ...context, console, chatLog: { innerHTML: '' }, seenHiddenDiceIds: new Set(), currentTheme: 'fantasy', bgLayer: null,
        document: { ...context.document, getElementById: () => null } };
    vm.createContext(view);
    vm.runInContext(webSource, view);
    view.renderMessage = entry => drawn.push(entry.id);
    view.speakEntryText = () => {};
    // Only the entry list matters here; the rest of the screen is not mounted.
    const entriesDone = new Error('entries applied');
    view.updateStatus = () => { throw entriesDone; };
    // The real host sends a fresh copy each time.
    const apply = (entries, full) => assert.throws(() => view.applyGameState({ entries: JSON.parse(JSON.stringify(entries)) }, full), error => error === entriesDone);
    apply(saved, true);
    assert.deepEqual(Array.from(view.messageHistory, entry => entry.id), ['opening', 'user-c', 'turn-1']);
    const later = [...saved, userEntry('灯台へ向かう', undefined, 'user-d'), gmEntry('turn-2')];
    apply(later, false);
    apply([...later, userEntry('レンに聞く', undefined, 'user-e'), gmEntry('turn-3')], false);
    assert.deepEqual(Array.from(view.messageHistory, entry => entry.id), ['opening', 'user-c', 'turn-1', 'user-d', 'turn-2', 'user-e', 'turn-3']);
    assert.equal(drawn.filter(id => /user-[abc]/.test(id)).length, 1);
    // The same words after another saved line, or after a reply, are a new line.
    const ids = () => Array.from(view.messageHistory, entry => entry.id);
    const line = (id, text) => userEntry(text, undefined, id);
    apply([line('user-1', 'A'), line('user-2', 'B'), line('user-3', 'A'), gmEntry('turn-1'), line('user-4', 'A')], true);
    assert.deepEqual(ids(), ['user-1', 'user-2', 'user-3', 'turn-1', 'user-4']);
    // Lines typed here that the host saved under other ids still become one bubble each.
    view.messageHistory = [line('local-1', 'A'), line('local-2', 'B')];
    apply([line('host-1', 'A'), line('host-2', 'B')], false);
    assert.deepEqual(ids(), ['host-1', 'host-2']);
    // The host has saved only the first two of three lines. The last one stays, in its place.
    view.messageHistory = [line('local-1', 'A'), line('local-2', 'B'), line('local-3', 'A')];
    apply([line('host-3', 'A'), line('host-4', 'B')], false);
    assert.deepEqual(ids(), ['host-3', 'host-4', 'local-3']);
    apply([line('host-3', 'A'), line('host-4', 'B'), line('host-5', 'A')], false);
    assert.deepEqual(ids(), ['host-3', 'host-4', 'host-5']);
}

// A stale party id must not leave an instruction with nobody to act on it.
const stale = buildPartyPromptContextFromData(policy, [ao.id, 'char_gone'], {}, loadFrom({ [ao.id]: ao }));
assert.equal(stale.includes('[Player Character]'), true);
assert.equal(stale.includes('[Party Members]'), false);
assert.equal(buildPartyPromptContextFromData(policy, ['char_gone'], {}, () => undefined), '');

const builder = fs.readFileSync(path.join(root, 'src/gmPromptBuilder.ts'), 'utf8');
assert.equal(PROMPT_CHUNK_PRIORITIES.party, 80);
assert.equal(PROMPT_CHUNK_PRIORITIES.partyDirector, 75);
assert.match(builder, /limitChars: \(policy\.partyFieldChars \* 5\)/);
assert.equal(builder.includes("considerPromptChunk(meta, 'party'"), true);
assert.equal(builder.includes("considerPromptChunk(meta, 'partyDirector'"), true);
assert.equal(builder.includes("considerInspectorChunk('party'"), true);
assert.equal(builder.includes("considerInspectorChunk('partyDirector'"), true);
assert.equal((builder.match(/return buildPartyPromptContextFromData\(/g) || []).length, 2);
assert.equal((builder.match(/return buildPartyDirectorPromptContextFromData\(/g) || []).length, 2);

const sync = fs.readFileSync(path.join(root, 'src/gameStateSync.ts'), 'utf8');
const nameBody = sync.slice(sync.indexOf('function playerControlledPartyNames'), sync.indexOf('function buildNpcTrustLookup'));
assert.equal(nameBody.includes('getActiveCharacter'), false);
assert.equal(nameBody.includes("controlledBy !== 'player'"), true);
assert.equal(sync.includes('protagonistNames: playerControlledPartyNames()'), true);
const extension = fs.readFileSync(path.join(root, 'src/extension.ts'), 'utf8');
const persist = extension.slice(extension.indexOf('function persistPlayerInputEntry'), extension.indexOf('function isGameOverActive'));
assert.equal(persist.includes('decideUnansweredPlayerInput'), true);
assert.equal(persist.indexOf('if (!decision.append)') < persist.indexOf('nextEntries.push'), true);
const freeInput = fs.readFileSync(path.join(root, 'webview/modules/20-input-audio-prep.js'), 'utf8');
assert.equal(freeInput.includes('pushOptimisticPlayerEntry(text, spoken)'), true);
assert.equal(persist.includes("type: 'playerInputReused'"), true);
const remote = fs.readFileSync(path.join(root, 'webview/modules/90-bootstrap.js'), 'utf8');
assert.equal(remote.includes('decideUnansweredPlayerInput(messageHistory, { content })'), true);

console.log('PASS protagonist identity: player is not a companion, named lines are checked, unanswered resends do not duplicate');
