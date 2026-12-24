'use strict';
// The exchanges just before the current input reach the GM, however many notes the adventure has. Whole GM prompt, real files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-recent-'));
const settings = { 'promptBudget.mode': 'balanced', 'memory.backend': 'tfidf' };
const anything = () => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => '' : anything()), apply: () => anything(), construct: () => anything() });
const known = {
    workspace: { workspaceFolders: [{ uri: { fsPath: ws, toString: () => `file://${ws}` }, name: 'w', index: 0 }], isTrusted: true, getConfiguration: () => ({ get: (k, d) => settings[k] ?? d, inspect: () => undefined, update: async () => {} }) },
    env: { language: 'ja' }, extensions: { getExtension: () => undefined },
};
const vscode = new Proxy(known, { get: (t, k) => (k in t ? t[k] : anything()) });
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'vscode' ? vscode : load.call(this, name, ...rest); };
const out = path.join(__dirname, '..', 'out');
const memoryCore = require(path.join(out, 'narrativeMemoryCore.js'));
const sync = require(path.join(out, 'gameStateSync.js'));
const prompt = require(path.join(out, 'gmPromptBuilder.js'));

const write = (name, value) => { fs.mkdirSync(path.dirname(path.join(ws, name)), { recursive: true }); fs.writeFileSync(path.join(ws, name), JSON.stringify(value)); };
const user = (id, content, more = {}) => ({ id, role: 'user', sender: 'Player', content, ...more });
const gm = (id, content, more = {}) => ({ id, role: 'gm', sender: 'GM', content, ...more });
const secret = (id, scope, text, targetId) => user(id, `[${scope}${targetId ? `:${targetId}` : ''}]`, { utterance: { text, speakerId: 'player', scope, ...(targetId ? { targetId } : {}), participantIds: [], adventureGeneration: '1', branchGeneration: '' } });
const npcNames = { npc_mina: 'ミナ', npc_ren: 'レン' };
const MODES = ['compact', 'balanced', 'expanded'];
const ASK = 'さっき教えた合言葉、覚えてる？';

// An adventure whose notes alone fill the room memories used to share.
const early = [];
for (let i = 1; i <= 12; i++) {
    early.push(user(`user-${i}`, `レンと灯台の${i}番目の部屋を調べ、棚にある古い道具の使い道を教えてもらう`),
        gm(`turn-${i}`, `レンは${i}番目の棚を開けた。「この道具は大事にしている。次に来る時までに必ず磨いておくと約束するよ」海からの風が窓を鳴らし、灯りが小さく揺れた。`));
}
const OLD = [user('user-0', '埠頭の倉庫で風見鶏の修理代について船大工のガロに尋ねる。帳簿も見せてもらう'),
    gm('turn-0', '船大工のガロは帳簿をめくった。「風見鶏の修理代なら銀貨七枚だ。来月の満月までに払ってくれればいい」と言い、指で木くずを払った。')];
const PASSWORD = [user('user-20', 'レンに、合言葉は『銀の鍵』だと教える'),
    gm('turn-20', 'レンは深く頷き、手帳を閉じた。「銀の鍵、だな。忘れないよ」と静かに言った。')];
const NEXT = [user('user-21', '灯台の外へ出て星を見る'), gm('turn-21', '雲が切れ、北の空に明るい星が三つ並んだ。レンは黙って隣に立っている。')];

function adventure(entries, { change, place = 'lighthouse' } = {}) {
    const state = { schemaVersion: 2, status: {}, options: [], world: { currentLocationId: place }, entries: early.map(e => ({ ...e })) };
    for (let i = 1; i <= 12; i++) {
        state.narrativeMemory = memoryCore.appendNarrativeProposals(state, [{ kind: 'promise', promisedBy: 'npc', npcId: 'npc_ren', sourceRole: 'gm',
            content: `灯台の${i}番目の部屋の棚にある古い道具を、次に来る時までに必ず磨いておくと約束した`, quote: '次に来る時までに必ず磨いておくと約束するよ' }], 'auto', npcNames, `turn-${i}`, early[(i - 1) * 2].content, {});
    }
    state.entries = [...OLD, ...early, ...entries];
    change?.(state);
    write('game_state.json', state);
    write('game_history.json', state.entries);
    write('npc_registry.json', { version: 1, npcs: Object.fromEntries(Object.entries(npcNames).map(([id, name]) => [id, { name, locationId: id === 'npc_ren' ? 'lighthouse' : 'cafe', disposition: { playerTrust: 50, playerRomance: 0, playerFear: 0, mood: 'calm' }, needs: [], memories: [] }])) });
    write('game_rules.json', { enableNpcRegistry: true });
    sync.setGameEntryHistory(state.entries);
    return state;
}
const assembly = (action, options) => prompt.buildProductionPromptAssembly(action, 'grok-acp', options);
const chunk = (built, id) => built.selectedSpecs.find(spec => spec.id === id)?.text ?? '';
const held = (...entries) => new Set([...early, ...entries].map(entry => entry.id));
const count = (text, part) => text.split(part).length - 1;

// 1. What was said a turn ago is there, in order, once, in every size.
for (const mode of MODES) {
    settings['promptBudget.mode'] = mode;
    adventure([...PASSWORD, user('user-22', ASK)]);
    const built = assembly(ASK), text = built.promptText, recent = chunk(built, 'recentTalk');
    assert.match(text, /銀の鍵/, `${mode}: the player's words reach the GM`);
    assert.match(chunk(built, 'memory'), /narrative memories/, `${mode}: the notes are still sent`);
    assert.ok(recent.indexOf('合言葉は『銀の鍵』だと教える') >= 0 && recent.indexOf('合言葉は『銀の鍵』だと教える') < recent.indexOf('銀の鍵、だな'), `${mode}: oldest first`);
    assert.equal(count(text, '合言葉は『銀の鍵』だと教える'), 1, `${mode}: sent once`);
    assert.equal(recent.includes(ASK), false, `${mode}: the current input is not repeated as something that happened`);
    assert.equal(prompt.buildGmPromptBreakdown(ASK).sections.find(s => s.id === 'recentTalk')?.text, recent, `${mode}: the inspector shows what is sent`);

    adventure([...PASSWORD, ...NEXT, user('user-22', ASK)]);
    const later = chunk(assembly(ASK), 'recentTalk');
    assert.match(later, /銀の鍵、だな[\s\S]*北の空に明るい星/, `${mode}: two exchanges back`);

    // 2. The search result is not pushed out by the notes.
    const old = 'ガロに風見鶏の修理代がいくらだったか尋ねる';
    adventure([...PASSWORD, ...NEXT, user('user-22', old)]);
    const memory = chunk(assembly(old), 'memory');
    assert.match(memory, /銀貨七枚/, `${mode}: the older conversation found by the search`);
    assert.match(memory, /narrative memories/);
}

// 3. Never over the budget, with very long replies and with a small one set by hand.
const long = 'レンは長い話を続けた。'.repeat(500);
for (const mode of MODES) {
    for (const tokens of [0, 1000, 2000]) {
        settings['promptBudget.mode'] = mode;
        settings['promptBudget.maxTokens'] = tokens;
        adventure([user('user-19', long), gm('turn-19', long), PASSWORD[0], gm('turn-20', `${long}最後にレンは鍵を机に置いた。`), user('user-22', ASK)]);
        const built = assembly(ASK), name = `${mode}/${tokens}`;
        assert.ok(chunk(built, 'recentTalk').length <= built.policy.recentTalkChars, name);
        assert.ok(built.selectedSpecs.reduce((sum, spec) => sum + spec.text.length, 0) <= built.policy.targetTokens * 4, name);
        assert.doesNotMatch(chunk(built, 'recentTalk'), /\[truncated\]/, name);
        assert.match(chunk(built, 'recentTalk'), /最後にレンは鍵を机に置いた/, `${name}: the end of the latest reply stays`);
        if (!tokens) assert.match(chunk(built, 'recentTalk'), /合言葉は『銀の鍵』/, name);
    }
}
settings['promptBudget.maxTokens'] = 0;

// 4. Secrets follow the same rule as the search.
settings['promptBudget.mode'] = 'balanced';
const WHISPER = '手紙をなくしてしまった', HUSH = '手紙のことは誰にも言わない';
const told = [secret('user-20', 'whisper', WHISPER, 'npc:npc_mina'), gm('turn-20', `ミナは声を落とした。「${HUSH}」`)];
adventure([...told, ...NEXT, user('user-22', 'レンに星の話をする')]);
let text = assembly('レンに星の話をする').promptText;
assert.doesNotMatch(text, /手紙をなくし|手紙のことは誰にも/, 'Mina is at the cafe, Ren is here');
assert.match(text, /北の空に明るい星/);
adventure([...told, user('user-22', '手紙の話をする')], { place: 'cafe' });
text = chunk(assembly('手紙の話をする'), 'recentTalk');
assert.match(text, /手紙をなくし[\s\S]*手紙のことは誰にも/, 'she is here');
assert.equal(count(text, 'only the protagonist and ミナ know this'), 2, 'the line and its reply both say who knows');
// A whisper that got no reply, then a spoken line: the reply answers both.
adventure([told[0], user('user-20b', 'ミナに手を振る'), told[1], ...NEXT, user('user-22', 'レンに星の話をする')]);
assert.doesNotMatch(assembly('レンに星の話をする').promptText, /手紙をなくし|手紙のことは誰にも/);
// The same further back, where only the search reaches.
const reply = gm('turn-20', `ミナは声を落とした。「${HUSH}。二人だけの話にしておくから、安心して店で休んでいって」と言い、窓を閉めた。`);
const walk = [1, 2, 3, 4, 5].flatMap(i => [user(`user-w${i}`, `岬を歩く ${i}`), gm(`turn-w${i}`, `レンが隣を歩いている ${i}`)]);
const SEEK = '手紙のことは誰にも言わない、二人だけの話について聞く';
adventure([told[0], user('user-20b', 'ミナに手を振る'), reply, ...walk, user('user-22', SEEK)]);
assert.doesNotMatch(assembly(SEEK).promptText, /手紙をなくし|声を落とした/);
adventure([told[0], user('user-20b', 'ミナに手を振る'), reply, ...walk, user('user-22', SEEK)], { place: 'cafe' });
assert.match(chunk(assembly(SEEK), 'memory'), /声を落とした/, 'she is here, and the search finds it');
// Only the history on disk knows of the whisper.
adventure([...told, ...NEXT, user('user-22', 'レンに星の話をする')]);
sync.setGameEntryHistory([]);
text = assembly('レンに星の話をする').promptText;
assert.doesNotMatch(text, /手紙をなくし|手紙のことは誰にも/);
assert.match(text, /北の空に明るい星/);
// The protagonist's own thought and covert act stay marked. A stage direction is not something that was said.
adventure([secret('user-19', 'thought', '本当は船が怖い'), gm('turn-19', '胸の奥が重くなる。'), secret('user-20', 'covert', '机の鍵をそっと抜き取る'), gm('turn-20', '鍵は音もなく袖に収まった。'),
    secret('user-21', 'direction', '次は嵐の場面にして'), gm('turn-21', '黒い雲が広がった。'), user('user-22', ASK)]);
const built = assembly(ASK);
text = chunk(built, 'recentTalk');
assert.match(text, /private thought: nobody else knows the thought\)[^\n]*\n本当は船が怖い/);
assert.match(text, /covert act: others know of the act only if it was discovered\)[^\n]*\n机の鍵をそっと抜き取る/);
assert.equal(count(text, 'private thought'), 2);
assert.equal(count(text, 'covert act'), 2);
assert.match(built.promptText, /\[Private player input\]/);
assert.doesNotMatch(built.promptText, /次は嵐の場面にして/);
assert.match(text, /黒い雲が広がった/);

// 5. Hidden and corrected messages stay out.
adventure([PASSWORD[0], { ...PASSWORD[1], excludedFromPrompt: true }, ...NEXT, user('user-22', ASK)]);
text = assembly(ASK).promptText;
assert.doesNotMatch(text, /銀の鍵、だな/);
assert.match(text, /合言葉は『銀の鍵』だと教える/);
adventure([...PASSWORD, ...NEXT, user('user-22', ASK)], { change: state => {
    const source = state.entries.find(e => e.id === 'turn-20');
    state.narrativeMemory.records.push({ id: 'fix', person: { id: 'npc:npc_ren', npcId: 'npc_ren', name: 'レン' }, kind: 'correction', content: '合言葉は「金の鍵」', anchorId: source.id,
        anchorHash: memoryCore.narrativeEvidenceDigest(source), sourceId: source.id, sourceHash: memoryCore.narrativeEvidenceDigest(source), quote: '銀の鍵、だな', role: 'gm', origin: 'player', approval: 'accepted', status: 'open' });
} });
text = assembly(ASK).promptText;
assert.doesNotMatch(text, /銀の鍵、だな/, 'the corrected reply is not sent');
assert.match(text, /金の鍵/);

// 6. A session that is continued already holds what it was sent. Only what it missed is added.
adventure([...PASSWORD, ...NEXT, user('user-22', ASK)]);
assert.equal(chunk(assembly(ASK, { seenEntryIds: held(...PASSWORD, ...NEXT) }), 'recentTalk'), '');
text = chunk(assembly(ASK, { seenEntryIds: held(...PASSWORD) }), 'recentTalk');
assert.match(text, /北の空に明るい星/);
assert.doesNotMatch(text, /銀の鍵/);
assert.match(chunk(assembly(ASK, { seenEntryIds: new Set(['turn-undone']) }), 'recentTalk'), /銀の鍵/, 'what it does not hold is sent');
adventure([PASSWORD[0], { ...PASSWORD[1], content: 'レンは「金の鍵、だな」と言い直した。', editedAt: '2026-12-25T00:00:00Z' }, ...NEXT, user('user-22', ASK)]);
text = chunk(assembly(ASK, { seenEntryIds: held(...PASSWORD, ...NEXT) }), 'recentTalk');
assert.match(text, /user-edited[^\n]*\n[^\n]*金の鍵、だな/, 'the session holds the text from before the edit');
const bridge = fs.readFileSync(path.join(__dirname, '..', 'src', 'gmBridgeRunner.ts'), 'utf8');
assert.match(bridge, /isContinuation \? \{ seenEntryIds: grokSessionEntryIds \} : undefined/);
assert.match(bridge, /grokSessionActive = true;\s*grokSessionEntryIds = new Set\(\[\.\.\.\(promptOptions\?\.seenEntryIds \?\? \[\]\), \.\.\.promptAssembly\.toldEntryIds, \.\.\.\(turn\?\.turnId/);
// What was held back was never told, so it follows once she is there.
adventure([...told, ...NEXT, user('user-22', 'レンに星の話をする')]);
const away = assembly('レンに星の話をする').toldEntryIds;
assert.deepEqual([...away].sort(), [...early.slice(-6), ...NEXT].map(entry => entry.id).concat('user-22').sort(), 'the withheld whisper and its reply are not counted as told');
adventure([...told, ...NEXT, user('user-22', 'レンに星の話をする'), gm('turn-22', 'レンは頷いた。'), user('user-23', '手紙の話をする')], { place: 'cafe' });
text = chunk(assembly('手紙の話をする', { seenEntryIds: new Set([...away, 'turn-22']) }), 'recentTalk');
assert.match(text, /only the protagonist and ミナ know this[^\n]*\n手紙をなくし/);
assert.doesNotMatch(text, /北の空に明るい星|レンは頷いた/);

// 6b. An input that got no reply is told with the next one, also before the history has caught up with the save.
adventure([...PASSWORD, user('user-21', '鐘を三回鳴らす'), user('user-22', ASK)]);
for (const late of [false, true]) {
    if (late) { const seen = [...OLD, ...early, ...PASSWORD, user('user-21', '鐘を三回鳴らす')]; write('game_history.json', seen); sync.setGameEntryHistory(seen); }
    const next = assembly(ASK);
    text = chunk(next, 'recentTalk');
    assert.match(text, /not answered[^\n]*\n鐘を三回鳴らす/, `late ${late}`);
    assert.equal(text.includes(ASK), false);
    assert.ok(next.toldEntryIds.includes('user-21') && next.toldEntryIds.includes('user-22'));
}

// 7. Nothing was said yet: nothing is added.
write('game_state.json', { schemaVersion: 2, status: {}, options: [], entries: [user('user-1', '始める')] });
write('game_history.json', []);
sync.setGameEntryHistory([]);
assert.equal(chunk(assembly('始める'), 'recentTalk'), '');

fs.rmSync(ws, { recursive: true, force: true, maxRetries: 5 });
console.log('recent talk in prompt: all passed');
process.exit(0);
