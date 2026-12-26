#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const {
    selectNarrativeContext,
    projectProtagonistView,
    narrativeDigest: hash,
} = require('../out/narrativeMemoryCore');

const CANARY_PRINCE = 'CANARY-prince-secret-d4f1';
const CANARY_LENA_SECRET = 'CANARY-lena-hidden-dagger-7a2b';
const CANARY_GM_SECRET = 'CANARY-gm-only-plot-8c3d';
const CANARY_MISTAKEN = 'CANARY-wrong-rumor-9e0c';
const CANARY_NPC_WHISPER = 'CANARY-npc-private-whisper-5b1e';

function makeRecord(overrides) {
    const content = overrides.content || '記録';
    const quote = overrides.quote || content;
    return {
        id: overrides.id,
        person: overrides.person,
        kind: overrides.kind || 'memory',
        content,
        anchorId: overrides.anchorId || 'turn-1',
        anchorHash: hash(overrides.anchorContent || quote),
        sourceId: overrides.sourceId || 'turn-1',
        sourceHash: hash(overrides.sourceContent || quote),
        quote,
        role: overrides.role || 'gm',
        origin: overrides.origin || 'player',
        approval: overrides.approval || 'accepted',
        status: overrides.status || 'open',
        ...(overrides.locationId ? { locationId: overrides.locationId } : {}),
    };
}

// 1. 12+ corrections + 105 turns: target open promise is still supplied, and excluded corrections still suppress contradicted sources.
{
    const entries = [
        { id: 'u1', role: 'user', content: 'ミナに青い風鈴を返すと約束する。' },
        { id: 'turn-1', role: 'gm', content: 'ミナは港で頷いた。納屋には縄が下がっている。' },
    ];
    for (let i = 2; i <= 105; i++) {
        entries.push({ id: `turn-${i}`, role: 'gm', content: `旅の記録ターン ${i}` });
    }
    const records = [
        makeRecord({
            id: 'p-mina',
            person: { id: 'npc:mina', npcId: 'mina', name: 'ミナ' },
            kind: 'promise',
            content: 'ミナへ青い風鈴を返す',
            anchorId: 'turn-1',
            anchorContent: entries[1].content,
            sourceId: 'u1',
            sourceContent: entries[0].content,
            role: 'user',
            locationId: 'harbor',
        }),
    ];
    for (let i = 0; i < 12; i++) {
        const turnEntry = entries[i + 2];
        records.push(makeRecord({
            id: `c-${i}`,
            person: { id: `story:place-${i}`, name: `場所${i}` },
            kind: 'correction',
            content: `訂正${i}: 正しい描写は青い風鈴ではなく古いランタン${i}`,
            anchorId: turnEntry.id,
            anchorContent: turnEntry.content,
            sourceId: turnEntry.id,
            sourceContent: turnEntry.content,
        }));
    }
    const state = {
        entries,
        world: { currentLocationId: 'harbor' },
        narrativeMemory: { format: 1, records },
    };
    const res = selectNarrativeContext(state, {
        playerAction: 'ミナに約束の品を渡す',
        maxChars: 900,
        surface: 'gm',
    });
    assert.ok(res.promptText.length <= 900, 'respects maxChars budget');
    assert.ok(res.selected.some(item => item.id === 'p-mina'), '10+ corrections and 100+ turns still supply target promise');
    assert.ok(res.selected.some(item => item.category === 'correction'), 'reserves at least 1 relevant correction');
    assert.ok(res.excluded.some(item => item.reason === 'budget'), 'overflowing authorized items report budget exclusion');
    for (let i = 0; i < 12; i++) {
        assert.ok(res.excludedSourceIds.has(`turn-${i + 2}`), 'even budgeted-out corrections keep contradicted source excluded');
    }
}

// 2. Homonym (同名) disambiguation & undefined !== undefined location guard.
{
    const e1 = { id: 'u-h1', role: 'user', content: '港のミナと約束した。' };
    const e2 = { id: 'g-h1', role: 'gm', content: '港のミナが笑った。' };
    const e3 = { id: 'g-h2', role: 'gm', content: '王都のミナが頷いた。' };
    const records = [
        makeRecord({
            id: 'p-harbor-mina',
            person: { id: 'npc:mina', npcId: 'mina', name: 'ミナ' },
            kind: 'promise',
            content: '港のミナへ青い風鈴を返す',
            anchorId: e2.id, anchorContent: e2.content,
            sourceId: e1.id, sourceContent: e1.content,
            locationId: 'harbor',
        }),
        makeRecord({
            id: 'p-capital-mina',
            person: { id: 'story:mina-capital', name: 'ミナ' },
            kind: 'promise',
            content: '王都のミナへ銀の鍵を届ける',
            anchorId: e3.id, anchorContent: e3.content,
            sourceId: e3.id, sourceContent: e3.content,
            locationId: 'capital',
        }),
    ];
    const harborState = { entries: [e1, e2, e3], world: { currentLocationId: 'harbor' }, narrativeMemory: { format: 1, records } };
    const byLoc = selectNarrativeContext(harborState, { playerAction: 'ミナに会う', maxChars: 600, surface: 'gm' });
    assert.equal(byLoc.targetResolution, 'location_disambiguated');
    assert.deepEqual(byLoc.resolvedTargetIds, ['npc:mina']);
    assert.match(byLoc.promptText, /港のミナへ青い風鈴を返す/);

    const byExplicit = selectNarrativeContext(harborState, {
        playerAction: 'ミナに会う',
        targetId: 'story:mina-capital',
        maxChars: 600,
        surface: 'gm',
    });
    assert.equal(byExplicit.targetResolution, 'explicit_target');
    assert.deepEqual(byExplicit.resolvedTargetIds, ['story:mina-capital']);
    assert.match(byExplicit.promptText, /王都のミナへ銀の鍵を届ける/);

    // Both locations undefined must NOT match or guess.
    const undefRecords = records.map(r => {
        const copy = { ...r };
        delete copy.locationId;
        return copy;
    });
    const undefState = { entries: [e1, e2, e3], world: {}, narrativeMemory: { format: 1, records: undefRecords } };
    const undefRes = selectNarrativeContext(undefState, { playerAction: 'ミナに会う', maxChars: 600, surface: 'gm' });
    assert.equal(undefRes.targetResolution, 'ambiguous', 'undefined locations never match as same location');
    assert.deepEqual(undefRes.resolvedTargetIds, []);
}

// 3. Pronoun / omitted name: same-scene last speaker works; move / branch / multiple candidates never guess.
{
    const e1 = { id: 'u-p1', role: 'user', content: 'ミナに風鈴を返すよ。' };
    const e2 = { id: 'g-p1', role: 'gm', content: 'ミナは静かに頷いた。' };
    const records = [
        makeRecord({
            id: 'p-mina-pronoun',
            person: { id: 'npc:mina', npcId: 'mina', name: 'ミナ' },
            kind: 'promise',
            content: 'ミナへ風鈴を返す',
            anchorId: e2.id, anchorContent: e2.content,
            sourceId: e1.id, sourceContent: e1.content,
            locationId: 'harbor',
        }),
        makeRecord({
            id: 'p-ren-pronoun',
            person: { id: 'npc:ren', npcId: 'ren', name: 'レン' },
            kind: 'promise',
            content: 'レンと噂を調べる',
            anchorId: e2.id, anchorContent: e2.content,
            sourceId: e2.id, sourceContent: e2.content,
            locationId: 'harbor',
        }),
    ];
    const baseState = { entries: [e1, e2], world: { currentLocationId: 'harbor' }, narrativeMemory: { format: 1, records } };
    const pronounOk = selectNarrativeContext(baseState, { playerAction: '彼女との約束を果たす', maxChars: 800, surface: 'gm' });
    assert.equal(pronounOk.targetResolution, 'last_speaker');
    assert.deepEqual(pronounOk.resolvedTargetIds, ['npc:mina']);
    assert.match(pronounOk.promptText, /ミナへ風鈴を返す/);

    const movedRes = selectNarrativeContext(baseState, { playerAction: '彼女との約束を果たす', moved: true, maxChars: 800, surface: 'gm' });
    assert.equal(movedRes.targetResolution, 'none');
    assert.deepEqual(movedRes.resolvedTargetIds, []);

    const branchRes = selectNarrativeContext(baseState, { playerAction: '彼女との約束を果たす', branchChanged: true, maxChars: 800, surface: 'gm' });
    assert.equal(branchRes.targetResolution, 'none');

    const multiState = {
        ...baseState,
        entries: [e1, e2, { id: 'g-multi', role: 'gm', content: 'ミナとレンが同時にこちらを見た。' }],
    };
    const multiRes = selectNarrativeContext(multiState, { playerAction: 'あの件を話す', maxChars: 800, surface: 'gm' });
    assert.equal(multiRes.targetResolution, 'ambiguous');
    assert.deepEqual(multiRes.resolvedTargetIds, []);
}

// 4. Authorization before ranking: 0 secrets on public & unrelated companion; mistaken hidden from self; GM gets attribution.
{
    const uWhisper = { id: 'u-w1', role: 'user', content: 'ミナだけに王子だと耳打ちした。' };
    const gWhisper = { id: 'g-w1', role: 'gm', content: 'ミナは息をのんだ。' };
    const gNpcSecret = { id: 'g-s2', role: 'gm', content: 'レンは懐の短剣を確かめた。' };
    const entries = [uWhisper, gWhisper, gNpcSecret];
    const knowledge = {
        format: 1,
        facts: [
            { id: 'f-prince', subjectRef: 'player', content: CANARY_PRINCE, visibility: 'limited', evidence: uWhisper.content },
            { id: 'f-lena', subjectRef: 'npc:lena', content: CANARY_LENA_SECRET, visibility: 'limited', evidence: gNpcSecret.content },
            { id: 'f-gm', subjectRef: 'world', content: CANARY_GM_SECRET, visibility: 'gm', evidence: gNpcSecret.content },
            { id: 'f-mistaken', subjectRef: 'player', content: CANARY_MISTAKEN, visibility: 'limited', evidence: gNpcSecret.content },
        ],
        beliefs: [
            {
                id: 'b-mina', factId: 'f-prince', personId: 'npc:mina', belief: CANARY_PRINCE,
                confidence: 'confirmed', channel: 'told', quote: uWhisper.content, quoteHash: hash(uWhisper.content),
                anchorId: gWhisper.id, approval: 'accepted',
            },
            {
                id: 'b-lena', factId: 'f-lena', personId: 'npc:lena', belief: CANARY_LENA_SECRET,
                confidence: 'confirmed', channel: 'experience', quote: gNpcSecret.content, quoteHash: hash(gNpcSecret.content),
                anchorId: gNpcSecret.id, approval: 'accepted',
            },
            {
                id: 'b-gm', factId: 'f-gm', personId: 'npc:mina', belief: CANARY_GM_SECRET,
                confidence: 'confirmed', channel: 'told', quote: uWhisper.content, quoteHash: hash(uWhisper.content),
                anchorId: gWhisper.id, approval: 'accepted',
            },
            {
                id: 'b-towa', factId: 'f-mistaken', personId: 'npc:towa', belief: CANARY_MISTAKEN,
                confidence: 'mistaken', channel: 'rumor', quote: gNpcSecret.content, quoteHash: hash(gNpcSecret.content),
                anchorId: gNpcSecret.id, approval: 'accepted',
            },
        ],
        utterances: [
            { entryId: uWhisper.id, scope: 'whisper', speakerId: 'player', targetId: 'npc:mina', participantIds: ['player', 'npc:mina'] },
            { entryId: gNpcSecret.id, scope: 'whisper', speakerId: 'npc:lena', targetId: 'npc:towa', participantIds: ['npc:lena', 'npc:towa'] },
        ],
    };
    const records = [
        makeRecord({
            id: 'r-npc-whisper',
            person: { id: 'npc:lena', npcId: 'lena', name: 'レン' },
            kind: 'memory',
            content: CANARY_NPC_WHISPER,
            anchorId: gNpcSecret.id, anchorContent: gNpcSecret.content,
            sourceId: gNpcSecret.id, sourceContent: gNpcSecret.content,
        }),
    ];
    const state = { entries, narrativeMemory: { format: 1, records }, narrativeKnowledge: knowledge };
    const npcNames = { mina: 'ミナ', lena: 'レン', towa: 'トワ', alicia: 'アリシア' };

    const pub = selectNarrativeContext(state, { playerAction: 'ミナ', maxChars: 2000, surface: 'public', npcNames });
    assert.equal(pub.promptText.includes(CANARY_PRINCE), false);
    assert.equal(pub.promptText.includes(CANARY_LENA_SECRET), false);
    assert.equal(pub.promptText.includes(CANARY_NPC_WHISPER), false);
    assert.equal(pub.selected.length, 0);
    assert.equal(pub.excluded.length, 0, 'public surface never leaks count/existence of unauthorized secrets');

    const alicia = selectNarrativeContext(state, {
        playerAction: 'ミナ',
        maxChars: 2000,
        surface: 'companion',
        viewerId: 'char:alicia',
        npcNames,
    });
    assert.equal(alicia.promptText.includes(CANARY_PRINCE), false, 'unrelated companion receives 0 secrets');
    assert.equal(alicia.promptText.includes(CANARY_LENA_SECRET), false);
    assert.equal(alicia.promptText.includes(CANARY_NPC_WHISPER), false);
    assert.equal(alicia.excluded.length, 0, 'unrelated companion sees 0 secret exclusions');

    const towa = selectNarrativeContext(state, {
        playerAction: '噂',
        maxChars: 2000,
        surface: 'companion',
        viewerId: 'npc:towa',
        npcNames,
    });
    assert.equal(towa.promptText.includes(CANARY_MISTAKEN), true, 'character receives what they believe');
    assert.equal(towa.promptText.includes('mistaken'), false, 'character does not receive author-only mistaken label');

    const gm = selectNarrativeContext(state, { playerAction: 'ミナ', maxChars: 2000, surface: 'gm', npcNames });
    assert.equal(gm.promptText.includes(CANARY_PRINCE), true);
    assert.match(gm.promptText, /npc:mina/);
    assert.match(gm.promptText, /only the named person holds each belief/);

    // 5. Protagonist screen projection & Host authorView authorization gate.
    const protView = projectProtagonistView(state, { authorView: false, npcNames });
    assert.equal(JSON.stringify(protView).includes(CANARY_LENA_SECRET), false, 'protagonist view hides other people secrets');
    assert.equal(JSON.stringify(protView).includes(CANARY_GM_SECRET), false, 'protagonist view hides gm-only facts');
    assert.equal(JSON.stringify(protView).includes(CANARY_NPC_WHISPER), false, 'protagonist view hides NPC-to-NPC private records');
    assert.equal(JSON.stringify(protView).includes(CANARY_MISTAKEN), false);
    assert.equal('authorKnowledge' in protView, false, 'no authorKnowledge field in protagonist view');
    assert.ok(protView.knowledge.some(k => k.belief === CANARY_PRINCE && k.personId === 'npc:mina'),
        'protagonist remembers secret they explicitly whispered to Mina');

    // Host test for narrativeMemoryView & authorView toggle authorization.
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-perspectives-d-'));
    const stateFile = path.join(tmpDir, 'game_state.json');
    fs.writeFileSync(stateFile, JSON.stringify(state));
    let developerCommands = false;
    const realLoad = Module._load;
    Module._load = function (name, parent, isMain) {
        if (parent?.filename.endsWith('narrativeMemoryHost.js')) {
            const mocks = {
                vscode: { window: {}, workspace: { getConfiguration: () => ({ get: (key, fallback) => key === 'debug.developerCommands' ? developerCommands : fallback }) } },
                './workspacePaths': { getWorkspacePath: () => tmpDir },
                './acceptedTurnReplayGuard': { loadExistingAcceptedTurnScope: () => ({ epoch: 1 }), getAcceptedTurnRestoreRepairLatchOutcome: () => false },
                './stateManager': { commitGameState: () => ({ ok: true }) },
                './gameRules': { loadGameRules: () => ({ narrativeMemoryMode: 'auto' }), saveGameRules: () => true },
                './npcRegistry': { loadNpcRegistry: () => ({ npcs: { mina: { name: 'ミナ', memories: [] }, lena: { name: 'レン', memories: [] } } }) },
                './lorebookLoader': { loadLorebookForUi: () => ({ entries: [] }), saveLorebookFromUi: () => ({ ok: true }) },
                './worldState': { readWorldStateSnapshotReadOnly: () => ({ state: { worldTurn: 1 } }) },
                './chronicleLoader': { buildChronicleForWorkspace: () => [] },
                './narrativePeopleHost': { peopleContext: () => ({ npcNames }) },
                './worldForge': { loadWorldForge: () => undefined },
                './i18n': { t: key => key },
            };
            if (Object.hasOwn(mocks, name)) return mocks[name];
        }
        return realLoad.call(this, name, parent, isMain);
    };
    delete require.cache[require.resolve('../out/narrativeMemoryHost')];
    const { narrativeMemoryView, handleNarrativeMemory } = require('../out/narrativeMemoryHost');
    Module._load = realLoad;

    const runHostChecks = async () => {
        try {
            const defaultView = narrativeMemoryView(tmpDir);
            assert.equal(defaultView.authorView, false);
            assert.equal('authorKnowledge' in defaultView, false);
            assert.equal(JSON.stringify(defaultView).includes(CANARY_LENA_SECRET), false);
            assert.equal(JSON.stringify(defaultView).includes(CANARY_NPC_WHISPER), false);

            const posted = [];
            const gate = { run: async (_, __, fn) => { await fn(); return { status: 'completed' }; } };

            await handleNarrativeMemory({ action: 'authorView', enabled: true }, gate, m => posted.push(m), async () => false);
            assert.equal(posted.at(-1).authorView, false, 'denied authorization cannot open author view');
            assert.equal(JSON.stringify(posted.at(-1)).includes(CANARY_LENA_SECRET), false);

            await handleNarrativeMemory({ action: 'authorView', enabled: true }, gate, m => posted.push(m), async () => true);
            assert.equal(posted.at(-1).authorView, false, 'ordinary play cannot open author view');
            assert.equal(posted.at(-1).canAuthorView, false);
            assert.equal(JSON.stringify(posted.at(-1)).includes(CANARY_LENA_SECRET), false);
            developerCommands = true;

            await handleNarrativeMemory({ action: 'authorView', enabled: true }, gate, m => posted.push(m), async () => true);
            assert.equal(posted.at(-1).authorView, true, 'authorized explicit toggle opens author view');
            assert.ok(posted.at(-1).authorKnowledge.some(k => k.belief === CANARY_MISTAKEN && k.confidence === 'mistaken'));

            await handleNarrativeMemory({ action: 'authorView', enabled: false }, gate, m => posted.push(m), async () => true);
            assert.equal(posted.at(-1).authorView, false, 'explicit toggle off returns to protagonist view');
            assert.equal('authorKnowledge' in posted.at(-1), false);
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    };

    // 6. Verify shared selection wiring in gmPromptBuilder.ts and webview module.
    const builderSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'gmPromptBuilder.ts'), 'utf8');
    assert.match(builderSrc, /selectPromptNarrativeContext\(/, 'gmPromptBuilder uses shared selection helper');
    assert.match(builderSrc, /buildInspectorPromptAssembly[\s\S]*buildMemoryContextForPrompt/, 'Inspector uses shared memory builder');
    assert.match(builderSrc, /buildGmPromptChunkSpecsWithMeta[\s\S]*buildMemoryContextForPrompt/, 'Production uses shared memory builder');
    const webviewSrc = fs.readFileSync(path.join(__dirname, '..', 'webview', 'modules', '82a-narrative-memory.js'), 'utf8');
    assert.match(webviewSrc, /authorViewToggle/, 'webview exposes explicit author view toggle');

    runHostChecks().then(() => {
        console.log('PASS perspectives D: speaker-aware selection, 10+ corrections, 100 turns, homonyms, pronouns, 0 secret leaks, protagonist & author view');
    }).catch(err => {
        console.error(err);
        process.exitCode = 1;
    });
}
