'use strict';
// The map of world lines and two of them side by side, from their own records. Only what the protagonist knows is told.
const assert = require('node:assert/strict');
const { buildWorldMap, compareLines, commonMessages } = require('../out/worldLineMapCore.js');
const { narrativeEvidenceDigest: digest } = require('../out/narrativeMemoryCore.js');

const u = (id, content, extra) => ({ id, role: 'user', sender: 'P', content, ...extra });
const g = (id, content, extra) => ({ id, role: 'gm', sender: 'GM', content, ...extra });
const record = (id, source, kind, person, content, extra) => ({ id, person, kind, content, anchorId: source.id, anchorHash: digest(source), sourceId: source.id, sourceHash: digest(source),
    quote: content, role: source.role, origin: 'gm', approval: 'accepted', status: 'open', ...extra });
const mina = { id: 'npc:npc_mina', name: 'ミナ' }, smith = { id: 'npc:npc_smith', name: '地下の鍛冶師' }, secret = { id: 'npc:npc_king', name: '黒幕の王' };
const names = { npc_mina: 'ミナ', npc_smith: '地下の鍛冶師', npc_king: '黒幕の王' };
const story = (id, messages, records = [], more = {}) => ({ id, state: { entries: messages, narrativeMemory: { format: 1, records }, ...more.state }, messages, history: messages, ctx: { npcNames: names }, chapters: more.chapters ?? [], parent: more.parent });

const start = [u('u1', '港へ'), g('g1', 'ミナがいる。風鈴を返すと約束した。', { status: { location: '港町' } })];
const promise = (status, at = start[1]) => record('p1', at, 'promise', mina, '風鈴を返す', { status, promisedBy: 'player' });
const kingdom = [...start, u('u2', '王国に残る'), g('g2', 'ミナに風鈴を返す。城にいる。', { status: { location: '王都' } }), u('u3', '進む'), g('g3', '静かだ。')];
const rebels = [...start, u('u2', '反乱軍に加わる'), g('g2', '地下の鍛冶師と出会う。', { status: { location: '地下水路' } })];
const escape = [...rebels, u('u3', '船に乗る', { utterance: { version: 1, id: 'x', scope: 'whisper', text: '船に乗る', recipient: { kind: 'npc', id: 'npc_mina', displayName: 'ミナ' } } }), g('g3', '船が出る。')];
const A = story('A', kingdom, [promise('fulfilled')]);
const B = story('B', rebels, [promise('open'), record('m2', rebels[3], 'memory', smith, '地下の鍛冶師と出会う')], { chapters: [{ title: '裏切りの夜', entryId: 'g2' }] });
const C = story('C', escape, [promise('open')], { parent: 'B' });

assert.equal(commonMessages(kingdom, rebels), 2);
assert.equal(commonMessages(kingdom, kingdom.map(m => m.id === 'g1' ? { ...m, content: '直した', editedAt: 'x' } : m)), 6, 'a message edited later is still the same one');
assert.equal(commonMessages(kingdom, kingdom.map(m => m.id === 'g2' ? { ...m, content: '別の返事' } : m)), 3, 'the same ID with other words is another turn');

{
    const map = buildWorldMap([A, B, C]), [a, b, c] = map.lines;
    assert.deepEqual([a.from, a.start, a.end], [undefined, 0, 3]);
    assert.deepEqual([b.from, b.start, b.end], ['A', 1, 2]);
    assert.deepEqual([c.from, c.start, c.end], ['B', 2, 3], 'off the line it shares most with');
    assert.deepEqual(map.forks.map(f => [f.turn, f.entryId]), [[1, 'g1'], [2, 'g2']]);
    const marks = (l) => l.points.flatMap(p => p.marks.map(m => `${p.turn}:${m.kind}:${m.text}`));
    assert.ok(marks(a).some(m => m.startsWith('1:promise:')), marks(a).join());
    assert.ok(marks(b).includes('2:chapter:裏切りの夜'));
    assert.ok(b.points.every(p => p.turn > 1) && c.points.every(p => p.turn > 2), 'what is shared is drawn once');
    assert.equal(a.now.area, '王都'); assert.equal(b.now.area, '地下水路');
    // A line that is put away leaves the others connected.
    assert.equal(buildWorldMap([A, C]).lines[1].from, 'A');
    // Two stories without a common beginning stand for themselves.
    assert.equal(buildWorldMap([A, story('Z', [u('z1', 'x'), g('z2', 'y')])]).lines[1].from, undefined);
}
{
    const cmp = compareLines(A, B), row = (key) => cmp.rows.find(r => r.key === key);
    assert.deepEqual([cmp.fork.turn, cmp.fork.entryId], [1, 'g1']);
    assert.deepEqual([row('first').a[0].text, row('first').b[0].text], ['王国に残る', '反乱軍に加わる']);
    assert.deepEqual([row('promises').a[0].status, row('promises').b[0].status], ['fulfilled', 'open']);
    assert.deepEqual([row('people')?.a, row('people')?.b.map(p => p.text)], [[], ['地下の鍛冶師']]);
    const same = compareLines(B, B);
    assert.deepEqual(same.rows, [], 'the same story has no differences');
    assert.equal(compareLines(B, C).rows.find(r => r.key === 'first').b[0].private, true, 'a whisper carries its lock');
}
{
    // Someone the GM noted but whose name was never told is not named, on the map or in the comparison.
    const D = story('D', rebels, [record('k', rebels[3], 'memory', secret, '王が糸を引いている')]);
    const told = JSON.stringify([buildWorldMap([A, D]), compareLines(A, D)]);
    assert.doesNotMatch(told, /黒幕の王/);
}
{
    // Long stories stay quick.
    const long = Array.from({ length: 4000 }, (_, i) => i % 2 ? g(`g${i}`, `返事 ${i}`) : u(`u${i}`, `go ${i}`)), t = Date.now();
    const lines = Array.from({ length: 12 }, (_, i) => story(`L${i}`, [...long.slice(0, 1000 + i * 200), u(`x${i}`, 'x'), g(`y${i}`, 'y')]));
    const map = buildWorldMap(lines);
    assert.equal(map.lines.filter(l => l.from).length, 11);
    assert.ok(Date.now() - t < 8000, `${Date.now() - t} ms`);
}
console.log('World lines map: all passed');
