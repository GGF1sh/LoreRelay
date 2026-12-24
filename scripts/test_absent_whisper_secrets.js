'use strict';
// What a whisper said goes to the GM only while someone who heard it can be at the scene. Whole GM prompt, real files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-whisper-'));
const anything = () => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => '' : anything()), apply: () => anything(), construct: () => anything() });
const known = {
    workspace: { workspaceFolders: [{ uri: { fsPath: ws, toString: () => `file://${ws}` }, name: 'w', index: 0 }], isTrusted: true, getConfiguration: () => ({ get: (_k, d) => d, inspect: () => undefined, update: async () => {} }) },
    env: { language: 'ja' }, extensions: { getExtension: () => undefined },
};
const vscode = new Proxy(known, { get: (t, k) => (k in t ? t[k] : anything()) });
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'vscode' ? vscode : load.call(this, name, ...rest); };
const out = path.join(__dirname, '..', 'out');
const memoryCore = require(path.join(out, 'narrativeMemoryCore.js'));
const knowledgeCore = require(path.join(out, 'narrativeKnowledgeCore.js'));
const sync = require(path.join(out, 'gameStateSync.js'));
const prompt = require(path.join(out, 'gmPromptBuilder.js'));

const write = (name, value) => { fs.mkdirSync(path.dirname(path.join(ws, name)), { recursive: true }); fs.writeFileSync(path.join(ws, name), JSON.stringify(value)); };
const npcNames = { npc_mina: 'ミナ', npc_ren: 'レン' };
const SECRET = '灯台守から預かった手紙をなくしてしまった';
const REPLY = 'ミナは声を落とした。「手紙のことは誰にも言わない。二人だけの話にしておくから、安心して店で休んでいって」';
const whisper = (targetId) => ({ text: SECRET, speakerId: 'player', scope: 'whisper', targetId, participantIds: [], adventureGeneration: '1', branchGeneration: '' });

function adventure({ target = 'npc:npc_mina', place = 'lighthouse', places = { npc_mina: 'cafe', npc_ren: 'lighthouse' }, party = [], reply = REPLY, last = 'レンは望遠鏡から顔を上げた。「ここに届くのは風と星のことばかりだ。町の噂はあまり上がってこない」' } = {}) {
    const bare = target.replace(/^npc:/, '');
    const state = { schemaVersion: 2, status: {}, options: [], world: { currentLocationId: 'cafe' }, entries: [
        { id: 'user-1', role: 'user', sender: 'P', content: '青い風鈴を必ず返すと、カフェのミナに約束する。大事にすると伝える' },
        { id: 'turn-1', role: 'gm', sender: 'GM', content: 'ミナは青い風鈴を手渡した。「約束だよ。港の祭りが終わったら返しに来て」と笑った。店の窓から波の音がした' },
        { id: 'user-2', role: 'user', sender: 'P', content: `[whisper:${target}]`, utterance: whisper(target) },
        { id: 'turn-2', role: 'gm', sender: 'GM', content: reply },
    ] };
    const propose = (turnId, action, memories, beliefs) => {
        state.narrativeMemory = memoryCore.appendNarrativeProposals(state, memories, 'auto', npcNames, turnId, action, { ally: 'アオ' });
        const next = knowledgeCore.applyNarrativeKnowledgeProposals(state, beliefs, 'auto', turnId, action, npcNames, { ally: 'アオ' });
        if (next) { state.narrativeKnowledge = next; }
    };
    propose('turn-2', state.entries[2].content,
        bare === 'npc_mina' ? [{ kind: 'promise', promisedBy: 'npc', npcId: 'npc_mina', sourceRole: 'gm', content: '手紙の件を黙っている', quote: '手紙のことは誰にも言わない' }] : [],
        [{ personId: target, content: SECRET, belief: SECRET, confidence: 'confirmed', channel: 'told', sourceRole: 'user', quote: SECRET }]);
    state.entries.push({ id: 'user-3', role: 'user', sender: 'P', content: '灯台へ向かい、レンに星の話と手紙の届け先について尋ねる。ゆっくり歩いて行く' }, { id: 'turn-3', role: 'gm', sender: 'GM', content: last });
    state.world.currentLocationId = place;
    write('game_state.json', state);
    write('game_history.json', state.entries);
    write('npc_registry.json', { version: 1, npcs: Object.fromEntries(Object.entries(npcNames).map(([id, name]) => [id, { name, ...(places[id] ? { locationId: places[id] } : {}), disposition: { playerTrust: 50, playerRomance: 0, playerFear: 0, mood: 'calm' }, needs: [], memories: [] }])) });
    write('game_rules.json', { enableNpcRegistry: true });
    write('characters/party.json', party);
    write('characters/ally.json', { id: 'ally', name: 'アオ' });
    write('characters/npc_mina.json', { id: 'npc_mina', name: 'ミナ' });
    write('characters/dynamic_profiles.json', { npc_mina: '手紙をなくした秘密を預かっている。黙っていると約束した' });
    sync.setGameEntryHistory(state.entries);
    return state;
}
const LEAK = /手紙の件を黙っている|手紙をなくし|手紙のことは誰にも/;
const sent = (action) => prompt.buildGmPromptContext(action);

// Mina is at the cafe, the player is with Ren: nothing of the whisper is sent, whatever the words search for.
adventure();
for (const action of ['手紙について何か知らないか尋ねる', 'レン、ミナから手紙のことを何か聞いてない？', '星を見る']) {
    const text = sent(action);
    assert.doesNotMatch(text, LEAK, action);
}
assert.match(sent('青い風鈴の約束を思い出す'), /青い風鈴/, 'what was said openly is still remembered');

// Talking to her, going to her, or being where she is brings it back, with the note who knows.
assert.match(sent('ミナに手紙の話をする'), LEAK);
assert.match(sent('[whisper:npc:npc_mina]\n手紙のこと、覚えてる？'), LEAK);
adventure({ place: 'cafe' });
const here = sent('手紙の話をする');
assert.match(here, LEAK);
assert.match(here, /only the protagonist and ミナ know this/);

// A companion travels along; a companion who left is absent once the talk is about others.
const ally = { target: 'ally', reply: 'アオは頷いた。「手紙のことは誰にも言わないよ」' };
adventure({ ...ally, party: ['ally'] });
assert.match(sent('手紙の話をする'), LEAK);
adventure(ally);
assert.doesNotMatch(sent('手紙の話をする'), LEAK);

// A person the registry does not place: at the scene while the talk is about them.
adventure({ places: { npc_ren: 'lighthouse' }, last: 'ミナが追いついてきて、レンに会釈した。灯台の下は風が強く、三人とも襟を立てて話を続けた' });
assert.match(sent('手紙の話をする'), LEAK);
adventure({ places: { npc_ren: 'lighthouse' } });
assert.doesNotMatch(sent('手紙の話をする'), LEAK);

// Many adventures place nobody. Naming Ren, who just spoke, is still talking to Ren.
adventure({ places: {} });
assert.doesNotMatch(sent('レン、ミナから手紙のことを何か聞いてない？'), LEAK);
assert.match(sent('ミナのところへ戻って手紙の話をする'), LEAK);

// Ren talking about Mina does not bring her here; being named in the narration does.
const about = 'レンはノートから顔を上げた。「ミナからは、何も聞いていない。今日は彼女と顔を合わせていない」風が鉄柵を低く鳴らしている';
adventure({ places: {}, last: about });
for (const action of ['レン、ミナから何か聞いてない？', '手紙の届け先について尋ねる', '星を見る']) { assert.doesNotMatch(sent(action), LEAK, action); }
assert.match(sent('ミナ、レンには手紙のことを話してないよね？'), LEAK, 'calling out to her');
adventure({ places: {}, last: 'ミナとレンが並んで灯台の扉の前に立ち、こちらに手を振っている。海からの風が二人の襟を揺らしていた' });
assert.match(sent('手紙の話をする'), LEAK);

// ミナ is not in スタミナ or ミナト, and カレン is not レン.
adventure({ places: { npc_ren: 'lighthouse' } });
for (const action of ['スタミナが切れたので休む', 'ミナトの町について尋ねる']) { assert.doesNotMatch(sent(action), LEAK, action); }
adventure({ places: { npc_ren: 'lighthouse' }, last: 'レンは言葉を切った。スタミナの尽きた足で、長い階段をゆっくり上っていく。風が強く吹いていた' });
assert.doesNotMatch(sent('星を見る'), LEAK);
npcNames.npc_karen = 'カレン';
adventure({ target: 'npc:npc_karen', reply: 'カレンは頷いた。「手紙のことは誰にも言わないよ」', places: { npc_ren: 'lighthouse', npc_karen: 'cafe' } });
assert.match(sent('カレンに手紙の話をする'), LEAK);
delete npcNames.npc_karen;
const named = memoryCore.mentionsName;
assert.deepEqual([named('ミナー！', 'ミナ'), named('ミナさん', 'ミナ'), named('葵井に聞く', '葵', ['葵', '葵井']), named('葵井と葵に聞く', '葵', ['葵', '葵井']), named('Annabel', 'Anna'), named('ask Anna.', 'Anna')], [true, true, false, true, false, true]);

// A companion who comes along is not the one being asked. Asking the companion about her is something else.
const notes = { npc_mina: '手紙をなくした秘密を預かっている', ally: 'ノートを持ち歩く' };
adventure({ party: ['ally'] }); write('characters/dynamic_profiles.json', notes);
assert.match(sent('アオとミナの店へ行き、ミナに手紙の話をする'), LEAK);
assert.doesNotMatch(sent('アオにミナのことを聞く'), LEAK);
// The same with someone who is here, not in the party.
adventure();
assert.match(sent('レンとミナの店へ行き、ミナに手紙の話をする'), LEAK);
for (const action of ['レンにミナの手紙のことを聞く', 'レンにミナの店の場所を聞く']) { assert.doesNotMatch(sent(action), LEAK, action); }
// Writing advice before the words and companions' remarks after them do not change who is meant.
adventure({ places: { npc_ren: 'lighthouse' } });
assert.match(sent("[Author's Note: 静かな調子で]\nミナ、レンには手紙のことを話してないよね？"), LEAK);
assert.doesNotMatch(sent('星を見る\n\n(AI Companions React):\n[アオ]: "ミナにも見せたいね"'), LEAK);
// Two people with one name: the one who is here is not the one who was told.
npcNames.npc_mina2 = 'ミナ';
adventure({ places: { npc_ren: 'lighthouse', npc_mina2: 'lighthouse' } });
assert.doesNotMatch(sent('ミナに手紙の話をする'), LEAK);
delete npcNames.npc_mina2;

// A whisper for which the GM proposed nothing, and one that only the history on disk holds.
for (const [party, empty] of [[['ally'], false], [[], false], [[], true]]) {
    const state = adventure({ target: 'ally', party, reply: 'アオはゆっくり頷いてから、ノートを閉じた。「手紙のことは誰にも言わないよ。約束するから、今日はもう休もう」' });
    delete state.narrativeKnowledge; delete state.narrativeMemory;
    // Recent turns go out by another way. This is about the search in older ones.
    for (let i = 4; i < 16; i++) { state.entries.push({ id: `user-${i}`, role: 'user', sender: 'P', content: `岬の道を歩き、灯台の周りの景色を眺めて過ごす ${i}` }, { id: `turn-${i}`, role: 'gm', sender: 'GM', content: `レンは望遠鏡を磨いている。海の色が少しずつ変わり、雲が東へ流れていった ${i}` }); }
    write('game_history.json', state.entries);
    write('game_state.json', { ...state, entries: state.entries.slice(-2) });
    sync.setGameEntryHistory(empty ? [] : state.entries);
    const text = sent('手紙のことは誰にも言わないと頷いた話を思い出す');
    if (party.length) { assert.match(text, LEAK, 'the search finds it'); } else { assert.doesNotMatch(text, LEAK, `memory empty: ${empty}`); }
}

// A private thought concerns the protagonist, who is always there.
const ids = memoryCore.absentWhisperEntryIds([{ id: 'a', role: 'user' }, { id: 'b', role: 'gm' }, { id: 'c', role: 'user' }, { id: 'd', role: 'gm' }, { id: 'e', role: 'user' }, { id: 'f', role: 'gm' }],
    [{ entryId: 'a', scope: 'thought', speakerId: 'player', participantIds: [] }, { entryId: 'c', scope: 'whisper', speakerId: 'player', targetId: 'npc:x', participantIds: [] }], () => false);
assert.deepEqual([...ids], ['c', 'd']);

fs.rmSync(ws, { recursive: true, force: true, maxRetries: 5 });
console.log('absent whisper secrets: all passed');
process.exit(0);
