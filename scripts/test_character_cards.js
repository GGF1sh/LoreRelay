#!/usr/bin/env node
/** SillyTavern cards and World Info: what is read, what reaches the AI, and what a later edit keeps. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const Module = require('module');
const out = path.join(__dirname, '..', 'out');

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lorerelay-cards-'));
process.on('exit', () => fs.rmSync(ws, { recursive: true, force: true }));
const shown = [];
let file = '';
let pick = 0;
let answer;
const nothing = () => new Proxy(function () {}, {
    get: (_t, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : nothing(),
    apply: () => nothing(),
    construct: () => nothing(),
});
const withRest = (known) => new Proxy(known, { get: (target, key) => key in target ? target[key] : nothing() });
const vscode = withRest({
    window: withRest({
        showOpenDialog: async () => [{ fsPath: file }],
        showQuickPick: async (choices) => { shown.push(...choices); return choices[pick]; },
        showInputBox: () => new Promise((resolve) => { answer = resolve; }),
        showErrorMessage: async (text) => { shown.push(`error ${text}`); },
        showInformationMessage: async (text) => { shown.push(text); },
    }),
    workspace: withRest({
        workspaceFolders: [{ uri: { fsPath: ws } }],
        getConfiguration: () => ({ get: (key, fallback) => key === 'locale' ? 'ja' : fallback, inspect: () => undefined }),
    }),
    env: { language: 'ja' },
});
const load = Module._load;
Module._load = function (request, ...rest) { return request === 'vscode' ? vscode : load.call(this, request, ...rest); };

const core = require(path.join(out, 'characterCardCore.js'));
const { extractJsonFromPng } = require(path.join(out, 'tavernCardImporterCore.js'));
const { injectPngMetadata, removePngText } = require(path.join(out, 'utils', 'pngMetadata.js'));
const { selectLorebookEntries } = require(path.join(out, 'lorebookMatcher.js'));
const parlor = require(path.join(out, 'parlorPromptBuilderCore.js'));
const people = require(path.join(out, 'characterManager.js'));
const { importTavernCard } = require(path.join(out, 'tavernCardImporter.js'));
const { buildParlorUserPrompt } = require(path.join(out, 'parlorPromptBuilder.js'));
const lore = require(path.join(out, 'lorebookLoader.js'));
const gm = require(path.join(out, 'gmPromptBuilder.js'));

const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, data, Buffer.alloc(4)]);
};
const png = (...chunks) => Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.alloc(13)), ...chunks, chunk('IEND', Buffer.alloc(0)),
]);
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64');
const tEXt = (key, text) => chunk('tEXt', Buffer.from(`${key}\0${text}`, 'latin1'));
const card = (data, spec = 'chara_card_v2') => ({ spec, data });
const shiori = {
    name: '汐里',
    description: '{{char}}は古書店の店主。{{user}}を「お客さん」と呼ぶ。',
    personality: '物静か',
    scenario: '雨の夕方、{{ user }}が店に来た。',
    first_mes: '「いらっしゃい、{{user}}さん」',
    alternate_greetings: ['「閉店です、<USER>さん」'],
    mes_example: '<START>\n{{user}}: 本は？\n{{char}}: 「こちらを」',
    system_prompt: '{{original}}{{char}}の一人称は「私」。',
    post_history_instructions: '返事は三文以内。',
    character_book: { entries: [
        { keys: ['灯台'], content: '灯台は十年前から灯っていない。', enabled: true, insertion_order: 10, comment: '灯台' },
        { keys: [], content: '夜に鐘を鳴らしてはいけない。', enabled: true, insertion_order: 1, constant: true },
        { keys: ['祖父'], content: '{{char}}の祖父は船乗り。', enabled: false, insertion_order: 1 },
    ] },
};

// ----- PNG -----
{
    const iTXt = (text, packed) => chunk('iTXt', Buffer.concat([
        Buffer.from('chara\0'), Buffer.from([packed ? 1 : 0, 0]), Buffer.from('\0\0'), packed ? zlib.deflateSync(Buffer.from(text)) : Buffer.from(text),
    ]));
    const name = (picture) => JSON.parse(extractJsonFromPng(picture)).data.name;
    assert.strictEqual(name(png(iTXt(b64(card({ name: 'A' })), false))), 'A', 'iTXt');
    assert.strictEqual(name(png(iTXt(b64(card({ name: 'B' })), true))), 'B', 'packed iTXt');
    const zTXt = chunk('zTXt', Buffer.concat([Buffer.from('chara\0\0'), zlib.deflateSync(Buffer.from(b64(card({ name: 'C' }))))]));
    assert.strictEqual(name(png(zTXt)), 'C', 'zTXt');
    assert.strictEqual(name(png(tEXt('chara', JSON.stringify(card({ name: 'D' }))))), 'D', 'plain JSON');
    const both = png(tEXt('chara', b64(card({ name: 'old' }))), tEXt('ccv3', b64(card({ name: 'new' }, 'chara_card_v3'))));
    assert.strictEqual(name(both), 'new', 'the V3 card is preferred');
    assert.strictEqual(name(png(tEXt('chara', b64(card({ name: 'old' }))), tEXt('ccv3', '###'))), 'old', 'a damaged V3 card falls back');
    assert.strictEqual(extractJsonFromPng(png()), null);

    // Exported and read again; the picture held another card before.
    const exported = core.buildCard({ name: '渚', description: '新しい', tags: ['x'], char_version: '2', exportFormat: 'st-v2' }, shiori);
    const again = injectPngMetadata(removePngText(both, ['chara', 'ccv3']), 'chara', b64(exported));
    const read = core.readCardData(JSON.parse(extractJsonFromPng(again)));
    assert.strictEqual(read.version, 'v2');
    assert.deepStrictEqual([read.data.name, read.data.description, read.data.character_version], ['渚', '新しい', '2']);
    assert.strictEqual(read.data.character_book.entries.length, 3, 'the book goes along');
}

// ----- Texts -----
{
    const names = { char: '$&汐里', user: 'ナギ' };
    assert.strictEqual(core.expandCardText('{{Char}}と{{ user }}、<BOT>、{{// 覚え書き}}{{random::朝::夜}}{{time}}', names),
        '$&汐里とナギ、$&汐里、朝{{time}}');
    assert.strictEqual(core.expandCardText(undefined, names), '');
    assert.strictEqual(core.cardCharName({ name: '長い名前', stSource: { nickname: 'しお' } }), 'しお');
    assert.strictEqual(core.readCardData({ hello: 1 }), undefined, 'any JSON is not a card');
    assert.strictEqual(core.readCardData({ name: 'package', version: '1' }), undefined);
    assert.strictEqual(core.readCardData({ char_name: 'Old', char_persona: 'p' }).data.description, 'p');
    assert.deepStrictEqual(core.cardBookEntries({ id: 'a', name: 'A', stSource: { character_book: {} } }, names), []);
}

// ----- World Info -----
{
    const world = { entries: {
        0: { key: ['灯台', '/lamp\\d/i'], keysecondary: ['夜'], comment: '灯台', content: '秘密', selective: true, order: 100, disable: false },
        1: { key: [], comment: '掟', content: '鐘を鳴らすな', constant: true, order: 50 },
        2: { key: [], content: '鍵なし' },
        3: { key: ['船'], content: '休み', disable: true },
    } };
    const entries = core.convertWorldInfo(world);
    assert.deepStrictEqual(entries.map((e) => [e.enabled, e.pinned === true]), [[true, false], [true, true], [false, false], [false, false]]);
    assert.deepStrictEqual(entries[0].secondary_keys, ['夜'], 'both words are needed, not either');
    assert.strictEqual(entries[0].use_regex, true);
    const mine = [{ id: 'st-1', keys: ['a'], content: 'mine' }];
    const first = core.addWorldInfo(mine, entries);
    assert.strictEqual(first.added, 4);
    assert.deepStrictEqual(first.entries.map((e) => e.id), ['st-1', 'st-2', 'st-3', 'st-4', 'st-5']);
    assert.strictEqual(core.addWorldInfo(first.entries, entries).added, 0, 'not twice');
    assert.strictEqual(core.convertWorldInfo(card(shiori)).length, 3, 'the book of a card');

    const many = [...Array(9)].map((_, i) => ({ id: `p${i}`, pinned: true, content: 'x' }));
    const chosen = selectLorebookEntries([...many, { id: 'k', keys: ['灯台'], content: 'y' }], '灯台', 5);
    assert(chosen.some((e) => e.id === 'k'), 'entries always given do not push out the one asked about');
    const five = selectLorebookEntries([...many.slice(0, 5), ...['a', 'b'].map((id) => ({ id, keys: ['灯台'], content: id }))], '灯台', 5);
    assert.deepStrictEqual(five.map((e) => e.id), ['p0', 'p1', 'p2', 'p3', 'p4', 'a', 'b'], 'and are all given themselves');
    assert.strictEqual(selectLorebookEntries([...Array(9)].map((_, i) => ({ id: `m${i}`, keys: ['灯台'], content: 'x' })), '灯台', 5).length, 5);
}

// ----- A long card -----
{
    const long = { id: 'l', name: 'L', description: `START${'あ'.repeat(9000)}`, personality: 'calm', stSource: { mes_example: 'い'.repeat(9000), first_mes: 'う'.repeat(3000) } };
    const session = { version: 1, characterId: 'l', messages: [] };
    for (const limit of [parlor.parlorPromptLimit('clipboard'), parlor.parlorPromptLimit('grok-acp')]) {
        const parts = parlor.buildParlorPromptParts({ locale: 'ja', character: long, session, userMessage: 'やあ', maxPromptChars: limit });
        const prompt = parlor.assembleParlorUserPrompt(parts, 'ja', limit);
        assert(prompt.length <= limit, `${prompt.length} fits in ${limit}`);
        for (const part of ['Name: L', 'Personality: calm', 'START', 'やあ']) { assert(prompt.includes(part), `${part} is kept at ${limit}`); }
    }
}

{
    const wordy = {
        id: 'w', name: 'W', personality: `PERS${'ア'.repeat(5000)}`, description: `DESC${'イ'.repeat(9000)}`,
        stSource: { scenario: `SCEN${'ウ'.repeat(5000)}`, system_prompt: `ACT${'エ'.repeat(5000)}`, mes_example: 'オ'.repeat(5000) },
    };
    const parts = parlor.buildParlorPromptParts({ locale: 'ja', character: wordy, session: { version: 1, characterId: 'w', messages: [] }, userMessage: 'や'.repeat(2000) });
    const prompt = parlor.assembleParlorUserPrompt(parts, 'ja');
    assert(prompt.length <= 12000);
    for (const start of ['PERS', 'SCEN', 'ACT', 'DESC']) { assert(prompt.includes(start), `${start} keeps its beginning`); }
}

// ----- From the file to the prompt -----
(async () => {
    people.initCharacterManager({ getPanel: () => undefined });
    require(path.join(out, 'gameStateSync.js')).initGameStateSync(withRest({ getPanel: () => undefined }));
    const profile = (id) => JSON.parse(fs.readFileSync(path.join(ws, 'characters', `${id}.json`), 'utf8'));
    const put = (name, content) => { file = path.join(ws, name); fs.writeFileSync(file, content); };

    put('shiori.png', png(tEXt('chara', b64(card(shiori)))));
    pick = 1;
    const id = await importTavernCard({ activate: false });
    const talk = profile(id);
    assert(shown.some((text) => text.startsWith('1. ') && !text.includes('{{')), 'the choices are readable');
    assert.strictEqual(talk.stSource.first_mes, '「閉店です、<USER>さん」');
    assert.notStrictEqual(talk.controlledBy, 'player');
    assert.deepStrictEqual(fs.readdirSync(ws).filter((name) => /^lorebook/.test(name)), [], 'no file that nothing reads');

    const session = { version: 1, characterId: id, messages: [{ id: 'm', role: 'user', content: '灯台が見える' }] };
    const prompt = buildParlorUserPrompt(talk, session, 'あれは何？');
    for (const part of ['汐里は古書店の店主', '灯台は十年前', '夜に鐘を', '一人称は「私」', '三文以内', 'プレイヤーを「お客さん」']) {
        assert(prompt.includes(part), `the AI is told: ${part}`);
    }
    assert(!/\{\{(?:char|user|original)\}\}|<USER>/.test(prompt), 'no macro is left');
    assert(!prompt.includes('祖父'), 'an entry switched off stays off');

    // The hero of an adventure: in the party, played by the human.
    const heroId = await importTavernCard({ hero: true });
    assert.strictEqual(profile(heroId).controlledBy, 'player');
    assert.deepStrictEqual(people.getPartyMemberIds(), [heroId]);
    assert.strictEqual(people.getActiveCharacterId(), heroId);
    const party = gm.buildPartyPromptContextFromData({ partyFieldChars: 800, partyExampleChars: 800 }, [heroId], {}, people.loadCharacterById);
    assert(party.includes('[Player Character]') && party.includes('相手を「お客さん」'));
    assert(!party.includes('Character rules') && !party.includes('Opening line'), 'how an AI should speak is not for the hero');
    assert(gm.getTriggeredLoreLabels('灯台へ').some((label) => label.includes('灯台')), 'the World Info of the hero is used');
    assert.deepStrictEqual(gm.getTriggeredLoreLabels('灯台へ', 5, false), []);
    put('second.json', `\ufeff${JSON.stringify(card({ name: 'Second', description: 'b' }))}`);
    const second = await importTavernCard({ hero: true });
    assert.deepStrictEqual(people.getPartyMemberIds(), [second], 'before the story, another card replaces the hero');

    // A form that shows only part of the card.
    people.saveCharacter({ id, name: '汐里', description: '直した説明', personality: '物静か', portrait: 'https://file.example/x.png' });
    const edited = profile(id);
    assert.strictEqual(edited.description, '直した説明');
    assert.strictEqual(edited.stSource.character_book.entries.length, 3, 'the World Info is kept');
    assert.strictEqual(edited.portrait, talk.portrait, 'the portrait is still the file');
    people.saveCharacter({ ...edited, stSource: undefined, scenario: '', first_mes: '「やあ、{{user}}」' });
    assert.deepStrictEqual([profile(id).stSource.scenario, profile(id).stSource.first_mes], ['', '「やあ、{{user}}」'], 'the full form can change and empty a field');

    // The small form does not send the expressions; the large one sends the addresses they are shown under.
    const smile = path.join(ws, 'characters', `${id}_expr_smile.png`);
    people.saveCharacter({ ...profile(id), expressions: { smile } });
    people.saveCharacter({ id, name: '汐里', description: 'd' });
    assert.deepStrictEqual(profile(id).expressions, { smile });
    people.saveCharacter({ ...profile(id), expressions: { smile: 'https://file.example/s.png' } });
    assert.deepStrictEqual(profile(id).expressions, { smile });
    people.saveCharacter({ ...profile(id), expressions: {} });
    assert.strictEqual(profile(id).expressions, undefined, 'removed on purpose');

    // World Info goes into the book the GM is given.
    const world = path.join(ws, 'from-st.json');
    fs.writeFileSync(world, JSON.stringify({ entries: { 0: { key: ['船'], content: '船の話' } } }));
    const book = path.join(ws, 'lorebook.json');
    fs.writeFileSync(path.join(ws, 'world_info.json'), JSON.stringify({ entries: [{ id: 'port', keys: ['港'], content: '港は閉鎖' }] }));
    fs.writeFileSync(book, JSON.stringify({ entries: { 0: { key: ['山'], content: '山の話' } } }));
    const first = lore.addWorldInfoFile(world);
    assert.strictEqual(first.added, 1);
    assert.strictEqual(first.newIds.length, 2, 'the panel learns of the one it could not list, too');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(book, 'utf8')).entries.map((e) => e.content), ['港は閉鎖', '山の話', '船の話']);
    assert.deepStrictEqual(lore.addWorldInfoFile(world), { found: 1, added: 0, newIds: [] });
    fs.writeFileSync(book, '{ broken');
    assert.throws(() => lore.addWorldInfoFile(world));
    assert.strictEqual(fs.readFileSync(book, 'utf8'), '{ broken', 'a book that cannot be read is left alone');

    // The name box is open while the player chooses somebody else.
    const bridge = require(path.join(out, 'parlorBridge.js'));
    let panel = { webview: { postMessage: () => true, asWebviewUri: (uri) => uri } };
    bridge.initParlorBridge(withRest({ getPanel: () => panel }));
    people.saveCharacter({ id: 'quiet', name: 'Quiet', description: 'q' });
    people.setActiveCharacter('quiet');
    const early = bridge.startParlorMode(id);
    assert.strictEqual(typeof answer, 'function', 'asked');
    assert.strictEqual(people.getActiveCharacterId(), 'quiet', 'nothing is changed before the answer');
    assert.strictEqual(await bridge.startParlorMode('quiet'), true);
    answer('ナギ');
    assert.strictEqual(await early, false);
    assert.strictEqual(people.getActiveCharacterId(), 'quiet', 'the later choice stays');
    fs.unlinkSync(path.join(ws, 'persona.json'));
    const closed = bridge.startParlorMode(id);
    panel = undefined;
    answer(undefined);
    assert.strictEqual(await closed, false, 'the screen was closed');
    panel = { webview: { postMessage: () => true, asWebviewUri: (uri) => uri } };
    const { saveExperienceConfig, loadExperienceConfig } = require(path.join(out, 'experience.js'));
    saveExperienceConfig({ parlor: { activePersonaId: 'mine' } });
    const last = bridge.startParlorMode(id);
    answer('ナギ');
    assert.strictEqual(await last, true);
    assert.strictEqual(loadExperienceConfig().parlor.activePersonaId, 'mine', 'the chosen persona stays chosen');
    assert(fs.readFileSync(path.join(ws, `parlor_session.${id}.json`), 'utf8').includes('やあ、ナギ'));

    shown.length = 0;
    put('other.json', '{"hello":1}');
    assert.strictEqual(await importTavernCard(), undefined);
    assert(shown[0].startsWith('error '));
    console.log('test_character_cards: OK');
    process.exit(0);
})().catch((error) => { console.error(error); process.exit(1); });
