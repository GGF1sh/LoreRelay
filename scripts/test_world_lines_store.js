'use strict';
// World lines on a real disk: what is kept comes back byte for byte, a change that is cut off at any step is finished or
// undone in full, and damaged records are refused. No vscode.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const L = require('../out/worldLineStoreCore.js');
const { readGitTimeline } = require('../out/worldLineGitImport.js');

const roots = [];
const folder = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-world-lines-')); roots.push(d); return d; };
const put = (ws, name, value) => { const f = path.join(ws, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2)); };
const snap = (ws) => Object.fromEntries([...L.readStoryFiles(ws)].sort().map(([n, d]) => [n, d.toString('base64')]));
const say = (k, text, extra) => ({ id: `u${k}`, role: 'user', sender: 'P', content: text, ...extra });
const gm = (k, text = `返事 ${k}`, extra) => ({ id: `g${k}`, role: 'gm', sender: 'GM', content: text, ...extra });
function write(ws, entries, extra = {}) {
    put(ws, 'game_state.json', { schemaVersion: 2, entries, status: { location: '港' }, ...extra });
    put(ws, 'game_history.json', entries);
}
const lineNamed = (ws, name) => L.loadIndex(ws).lines.find(l => l.name === name);
const keep = (ws, options) => L.recordNow(ws, 'c1', options);
function branch(ws, turnId, forkEntry) {
    const now = keep(ws, { verify: true }), index = L.loadIndex(ws);
    const line = L.addLine(index, now.line, { tip: turnId, campaign: 'c1', unnamed: true, forkEntry });
    L.saveIndex(ws, index);
    L.changeTo(ws, now.turn, L.readTurn(ws, turnId), line.id);
    return { line, old: now.line };
}

// ── Kept as it was, whatever the form of the file ──
{
    const ws = folder(), entries = [];
    for (let k = 1; k <= 60; k++) entries.push(say(k, `go ${k}`), gm(k));
    write(ws, entries);
    put(ws, 'state_journal.ndjson', Array.from({ length: 200 }, (_, i) => `{"n":${i}}\r\n`).join('') + '{"last":true}');
    put(ws, 'world_state.json', '{"day": 3}   ');
    put(ws, 'characters/hero.json', { name: '蓮' });
    put(ws, 'characters/face.png', Buffer.from([0, 255, 254, 13, 10, 200]));
    put(ws, 'notes.txt', 'mine');
    put(ws, 'characters/half.tmp', 'x');
    const before = snap(ws), now = keep(ws, { verify: true });
    assert.deepEqual(Object.fromEntries([...L.turnFiles(ws, now.turn)].sort().map(([n, d]) => [n, d.toString('base64')])), before);
    assert.ok(!('notes.txt' in now.turn.files) && !('characters/half.tmp' in now.turn.files), 'only the story is kept');
    const turns = () => fs.readdirSync(path.join(ws, L.WORLD_LINES_DIR, 'turns')).length, objects = () => fs.readdirSync(path.join(ws, L.WORLD_LINES_DIR, 'objects')).length;
    keep(ws); keep(ws, { onlyNewReply: true });
    assert.equal(turns(), 1, 'nothing changed, nothing new is written');
    const had = objects();
    entries.push(say(61, 'go 61'), gm(61)); write(ws, entries);
    keep(ws, { onlyNewReply: true });
    assert.equal(turns(), 2);
    assert.ok(objects() - had <= 3, 'a new turn shares the older messages');
    // An odd form of the save is kept as it stands.
    put(ws, 'game_state.json', JSON.stringify({ entries }) + '\n');
    const odd = snap(ws), turn = keep(ws, { verify: true }).turn;
    assert.equal(L.turnFiles(ws, turn).get('game_state.json').toString('base64'), odd['game_state.json']);
    // An older save holds the latest messages only.
    write(ws, entries.slice(-4)); put(ws, 'game_history.json', entries);
    assert.deepEqual(L.messagesOf(L.readStoryFiles(ws)).map(e => e.id), entries.map(e => e.id));
    put(ws, 'game_history.json', [...entries, say(99, 'not in the save')]);
    assert.deepEqual(L.messagesOf(L.readStoryFiles(ws)).map(e => e.id), entries.map(e => e.id), 'the save decides how the story ends');
    put(ws, 'game_history.json', entries);
    assert.equal(keep(ws, { mod: 'm1' }).turn.mod, 'm1', 'another MOD set is another turn even with the same files');
}

// ── Another story from an earlier reply, and back ──
{
    const ws = folder();
    write(ws, [say(1, '1. 港へ行く'), gm(1)]); put(ws, 'npc_registry.json', { npcs: {} });
    const first = keep(ws).turn;
    const atOne = snap(ws);
    write(ws, [say(1, '1. 港へ行く'), gm(1), say(2, '王国に残る'), gm(2)]); put(ws, 'settlement_state.json', { day: 2 }); put(ws, 'sagas/index.json', { chapters: [] });
    keep(ws);
    put(ws, 'settlement_state.json', { day: 2, sold: true }); // After the reply, before the next.
    const atTwo = snap(ws);
    const { line, old } = branch(ws, first.id, 'g1');
    assert.deepEqual(snap(ws), atOne, 'files that did not exist yet are gone');
    assert.equal(L.loadIndex(ws).current, line.id);
    assert.equal(L.readPending(ws), undefined);
    // A whisper is no name. The first ordinary words are.
    write(ws, [say(1, '1. 港へ行く'), gm(1), say(2, '正体は王子だ', { utterance: { scope: 'whisper', text: '正体は王子だ' } }), gm(2, '別の返事')]);
    keep(ws);
    assert.equal(L.loadIndex(ws).lines.find(l => l.id === line.id).name, '');
    write(ws, [say(1, '1. 港へ行く'), gm(1), say(2, 'x', { utterance: { scope: 'whisper', text: 'x' } }), gm(2, '別の返事'), say(3, '2) 反乱軍に加わる'), gm(3)]);
    keep(ws);
    assert.ok(lineNamed(ws, '反乱軍に加わる'), 'named after the first words, without the number of the choice');
    const atThree = snap(ws), here = keep(ws, { verify: true });
    L.changeTo(ws, here.turn, L.readTurn(ws, L.loadIndex(ws).lines.find(l => l.id === old.id).tip), old.id);
    assert.deepEqual(snap(ws), atTwo, 'what happened after the last reply is there as well');
    const again = keep(ws, { verify: true });
    L.changeTo(ws, again.turn, L.readTurn(ws, lineNamed(ws, '反乱軍に加わる').tip), line.id);
    assert.deepEqual(snap(ws), atThree);

    // After an undo the same ID comes again. The words decide which moment is meant.
    const tip = keep(ws).turn.id;
    assert.equal(L.findTurn(ws, tip, gm(1)), first.id);
    assert.equal(L.findTurn(ws, tip, gm(2)), undefined, 'the reply of the other story is not found here');
    assert.ok(L.findTurn(ws, tip, gm(2, '別の返事')));
    assert.equal(L.findTurn(ws, tip, gm(1, '直した', { editedAt: 'x' })), first.id, 'an edited one is found by its ID');
    assert.equal(L.findTurn(ws, tip, gm(1, '直した')), undefined);

    // Taking a line away leaves the others whole.
    assert.throws(() => L.removeLine(ws, old.id), /damaged/, 'only what was put away');
    const index = L.loadIndex(ws); index.lines.find(l => l.id === old.id).hidden = true; L.saveIndex(ws, index);
    const before = fs.readdirSync(path.join(ws, L.WORLD_LINES_DIR, 'turns')).length;
    L.removeLine(ws, old.id);
    assert.ok(fs.readdirSync(path.join(ws, L.WORLD_LINES_DIR, 'turns')).length < before);
    for (let id = L.loadIndex(ws).lines[0].tip; id;) { const t = L.readTurn(ws, id); L.turnFiles(ws, t); id = t.parent; }
    assert.throws(() => L.removeLine(ws, line.id), /damaged/, 'never the one being played');
}

// ── Cut off at every single step ──
{
    const real = { writeFileSync: fs.writeFileSync, renameSync: fs.renameSync, rmSync: fs.rmSync };
    const setup = () => {
        const ws = folder();
        write(ws, [say(1, 'a'), gm(1)]); put(ws, 'npc_registry.json', { npcs: { a: 1 } }); put(ws, 'discoveries.json', { only: 'one' });
        const one = keep(ws).turn, first = snap(ws);
        write(ws, [say(1, 'a'), gm(1), say(2, 'b'), gm(2)]); put(ws, 'npc_registry.json', { npcs: { b: 1 } }); put(ws, 'sagas/chapter-001.json', { x: 1 }); fs.rmSync(path.join(ws, 'discoveries.json'));
        const now = keep(ws, { verify: true }), index = L.loadIndex(ws), line = L.addLine(index, now.line, { tip: one.id, campaign: 'c1', forkEntry: 'g1' });
        L.saveIndex(ws, index);
        return { ws, one: L.readTurn(ws, one.id), now, line, first, second: snap(ws) };
    };
    /** Every write from the n-th on fails, as when the computer stops; or only the n-th. */
    const failing = (n, forever, run) => {
        let count = 0;
        for (const k of Object.keys(real)) fs[k] = (...a) => { count += 1; if (forever ? count >= n : count === n) throw new Error('cut off'); return real[k](...a); };
        try { run(); return { count, failed: false }; } catch (e) { assert.match(e.message, /cut off/); return { count, failed: true }; } finally { Object.assign(fs, real); }
    };
    let steps = 0, finished = 0, undone = 0;
    for (let n = 1; ; n += 1) {
        const s = setup(), { failed } = failing(n, true, () => L.changeTo(s.ws, s.now.turn, s.one, s.line.id));
        const pending = L.readPending(s.ws);
        if (pending) {
            assert.throws(() => keep(s.ws), /pending/, 'half a story is never kept as one');
            // Cut off again while it is being finished.
            failing(2, true, () => L.finishPending(s.ws));
            L.finishPending(s.ws);
            finished += 1;
        } else if (failed) undone += 1;
        const current = L.loadIndex(s.ws).current;
        assert.deepEqual(snap(s.ws), current === s.line.id ? s.first : s.second, `step ${n}: one story, whole`);
        assert.equal(L.readPending(s.ws), undefined);
        steps = n;
        if (!failed) break;
    }
    assert.ok(steps > 12 && finished > 8 && undone > 0, `${steps} ${finished} ${undone}`);
    for (let n = 1; n < steps; n += 1) {
        const s = setup(), { failed } = failing(n, false, () => L.changeTo(s.ws, s.now.turn, s.one, s.line.id));
        if (L.readPending(s.ws)) L.finishPending(s.ws);
        const current = L.loadIndex(s.ws).current;
        assert.deepEqual(snap(s.ws), current === s.line.id ? s.first : s.second, `one failure at ${n}`);
        if (failed) assert.equal(current, s.now.line.id, 'a change that was reported as failed leaves the story as it was');
    }
    // Cut off, and a content of the target goes bad before the next start: back to the story that was left, with nothing of the target.
    let returned = 0;
    for (let n = 1; n < steps; n += 1) {
        const s = setup(); failing(n, true, () => L.changeTo(s.ws, s.now.turn, s.one, s.line.id));
        if (!L.readPending(s.ws)) continue;
        fs.writeFileSync(path.join(s.ws, L.WORLD_LINES_DIR, 'objects', s.one.files['game_state.json'].blocks[0] + '.gz'), 'junk');
        // The present may already be the whole target; only a part of it must never stay.
        L.finishPending(s.ws);
        assert.deepEqual(snap(s.ws), s.second, `target went bad at ${n}`); assert.equal(L.loadIndex(s.ws).current, s.now.line.id);
        returned += 1;
    }
    assert.ok(returned > 8);
}

// ── Damage ──
{
    const ws = folder();
    write(ws, [say(1, 'a'), gm(1)]); const one = keep(ws).turn;
    write(ws, [say(1, 'a'), gm(1), say(2, 'b'), gm(2)]); const two = keep(ws, { verify: true }), before = snap(ws);
    const object = path.join(ws, L.WORLD_LINES_DIR, 'objects', one.files['game_state.json'].blocks[0] + '.gz'), good = fs.readFileSync(object);
    fs.writeFileSync(object, 'junk');
    assert.throws(() => L.changeTo(ws, two.turn, L.readTurn(ws, one.id), two.line.id), /damaged/);
    fs.rmSync(object);
    assert.throws(() => L.turnFiles(ws, one), /missing/);
    assert.deepEqual(snap(ws), before); assert.equal(L.readPending(ws), undefined);
    fs.writeFileSync(object, good);
    // What is needed for the present is written anew.
    fs.writeFileSync(path.join(ws, L.WORLD_LINES_DIR, 'objects', two.turn.files['game_state.json'].blocks[0] + '.gz'), 'junk');
    L.turnFiles(ws, keep(ws, { verify: true }).turn);
    // A record cannot name a file outside the story.
    const file = path.join(ws, L.WORLD_LINES_DIR, 'turns', one.id + '.json'), raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const name of ['../x.json', 'characters/../../x', 'notes.txt', 'characters\\..\\x', 'C:/x', 'sagas/a:b', 'game_state.json/x', 'characters/.. /x']) {
        assert.equal(L.isStoryFile(name), false, name);
        fs.writeFileSync(file, JSON.stringify({ ...raw, files: { ...raw.files, [name]: raw.files['game_history.json'] } }));
        assert.throws(() => L.readTurn(ws, one.id), /damaged/, name);
    }
    assert.throws(() => L.readTurn(ws, '../../x'), /damaged/);
    // The list falls back to its copy, and is never replaced when both are bad.
    const list = path.join(ws, L.WORLD_LINES_DIR, 'index.json');
    fs.writeFileSync(list, '{'); assert.ok(L.loadIndex(ws));
    fs.writeFileSync(list + '.bak', '{'); assert.throws(() => keep(ws), /damaged/); assert.equal(fs.readFileSync(list, 'utf8'), '{');
}

// ── Another adventure in the same folder ──
{
    const ws = folder();
    write(ws, [say(1, 'a'), gm(1)]); const a = keep(ws);
    // Another window writes this adventure: this one keeps nothing.
    const kept = fs.readFileSync(path.join(ws, '.text-adventure/worldlines/index.json'), 'utf8');
    assert.equal(L.recordNow(ws, 'c2', { claim: () => false }), undefined);
    assert.equal(fs.readFileSync(path.join(ws, '.text-adventure/worldlines/index.json'), 'utf8'), kept);
    assert.equal(L.recordNow(ws, 'c2').line.id, a.line.id, 'the same story under a new mark');
    write(ws, [{ ...say(1, 'z'), id: 'z1' }, { ...gm(1, '別の冒険'), id: 'z2' }]);
    const b = L.recordNow(ws, 'c3');
    assert.notEqual(b.line.id, a.line.id); assert.equal(b.index.lines.length, 2); assert.equal(b.line.origin, true);
}

// ── What Git Timeline kept ──
(async () => {
    const ws = folder(), env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(ws, 'none'), GIT_CONFIG_NOSYSTEM: '1' };
    for (const k of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX)/.test(k)) delete env[k];
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', ...args], { cwd: ws, env, encoding: 'utf8' });
    write(ws, [say(1, 'a'), gm(1)]);
    assert.equal(await readGitTimeline(ws, L.readStoryFiles(ws)), undefined, 'no Git');
    git('init', '-q', '-b', 'master');
    const commit = (n, more = []) => { git('add', '-A'); git('commit', '-qm', `Turn ${n}`, ...more); };
    const done = ['-m', 'LoreRelay-Timeline: 2'];
    commit(1, done);
    assert.deepEqual((await readGitTimeline(ws, L.readStoryFiles(ws))).stories, [], 'one story only');
    write(ws, [say(1, 'a'), gm(1), say(2, '王国に残る'), gm(2)]); put(ws, 'characters/名前.json', { name: '蓮' }); put(ws, 'notes.txt', 'n'); commit(2, done);
    const main = snap(ws);
    git('checkout', '-q', '-b', 'timeline/turn_1_5', 'HEAD~1');
    write(ws, [say(1, 'a'), gm(1), say(2, '反乱軍に加わる'), gm(2, '別')]); commit(2, done);
    // An older commit, which held only some of the files.
    git('checkout', '-q', '-b', 'timeline/old');
    put(ws, 'sagas/index.json', { chapters: ['chapter-001', 'chapter-002'], nextChapter: 3 });
    put(ws, 'sagas/verbatim/chapter-001.json', [{ id: 'u0' }]); put(ws, 'sagas/verbatim/chapter-002.json', [{ id: 'u1' }]);
    put(ws, '.text-adventure/profile_memo_journal.json', { later: true }); put(ws, 'settlement_state.json', { day: 9 });
    git('checkout', '-q', '--orphan', 'timeline/older'); git('rm', '-rq', '--cached', '.');
    git('add', 'game_state.json', 'game_history.json'); git('commit', '-qm', 'Turn 2');
    git('checkout', '-q', '-f', 'timeline/turn_1_5');
    put(ws, 'sagas/index.json', { chapters: ['chapter-001', 'chapter-002'], nextChapter: 3 });
    put(ws, 'sagas/verbatim/chapter-001.json', [{ id: 'u0' }]); put(ws, 'sagas/verbatim/chapter-002.json', [{ id: 'u1' }]);
    put(ws, '.text-adventure/profile_memo_journal.json', { later: true }); put(ws, 'settlement_state.json', { day: 9 });
    const head = git('rev-parse', 'HEAD'), status = git('status', '--porcelain'), found = await readGitTimeline(ws, L.readStoryFiles(ws));
    assert.equal(git('rev-parse', 'HEAD') + git('status', '--porcelain'), head + status, 'Git is only read');
    assert.equal(found.onSideBranch, true);
    const story = (name) => found.stories.find(s => s.branch === name);
    assert.equal(story('timeline/turn_1_5'), undefined, 'the story in the folder is not taken twice');
    assert.deepEqual(Object.fromEntries([...story('master').files].sort().map(([n, d]) => [n, d.toString('base64')])), main);
    assert.equal(story('master').main, true);
    const older = story('timeline/older').files;
    assert.deepEqual(JSON.parse(older.get('sagas/index.json')).chapters, ['chapter-001'], 'chapters written later are not told there');
    assert.equal(older.has('.text-adventure/profile_memo_journal.json'), false, 'neither are later notes');
    assert.ok(older.has('settlement_state.json'), 'a file it never held is taken from the present');
    const turn = L.importTurn(ws, story('master').files);
    assert.equal(L.turnFiles(ws, turn).get('characters/名前.json').toString(), JSON.stringify({ name: '蓮' }, null, 2));
    console.log('World lines store: all passed');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true, maxRetries: 5 }); });
