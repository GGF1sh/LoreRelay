'use strict';
// Win rates by the protagonist's stats, with the code that decides real fights. Not a test: run it after changing the numbers.
//   node scripts/fight_balance.js [fights each, default 4000]
const path = require('path');
const F = require(path.join(__dirname, '../out/talkFightCore.js'));
const N = Number(process.argv[2]) || 4000, on = { on: true };
const tech = (id, size, kind) => ({ id, name: id, look: '', acts: ['harm'], reach: 'one', size, kind, by: [{ id: 'player', name: '' }] });
const KITS = { body: ['small', 'medium', 'large'].map(s => tech('b' + s, s, 'body')), mind: ['small', 'medium', 'large'].map(s => tech('m' + s, s, 'mind')), none: [] };
const FOES = { tough: [{ name: 'x', size: 'tough' }], strong: [{ name: 'x', size: 'strong' }], boss: [{ name: 'x', size: 'boss' }], three: ['a', 'b', 'c'].map(name => ({ name, size: 'weak' })) };
const stats = v => v && { power: v[0], speed: v[1], guard: v[2], heart: v[3] };
const state = (foes, v, items, id) => ({ entries: [{ id: 't-1', role: 'gm', sender: 'GM', content: 'x' }], narrativeTechniques: { version: 1, items, offers: [] }, narrativeFight: { version: 1, fights: [{ id, turnId: 't-1', foes, turns: [], ...(v ? { stats: stats(v) } : {}) }] } });
function run(foes, v, kit, act) {
    let good = 0; const rounds = [];
    for (let i = 0; i < N; i++) {
        let s = state(FOES[foes], v, KITS[kit], 'f' + i);
        if (act) for (let n = 0; n < 60 && F.openFight(s.narrativeFight); n++) s = { ...s, narrativeFight: F.quickMove(s, { act }, on).doc };
        else s.narrativeFight = F.playOut(s, on).doc;
        const f = s.narrativeFight.fights[0];
        good += ['won', 'settled'].includes(F.fightEnd(f)) ? 1 : 0; rounds.push(f.turns.length);
    }
    return [Math.round(good / N * 100), rounds.sort((a, b) => a - b)[N >> 1]];
}
const BUILDS = [['without', null], ['3333', [3, 3, 3, 3]], ['5232', [5, 2, 3, 2]], ['5133', [5, 1, 3, 3]], ['5151', [5, 1, 5, 1]], ['5511', [5, 5, 1, 1]], ['3513', [3, 5, 1, 3]], ['1533', [1, 5, 3, 3]], ['2523', [2, 5, 2, 3]], ['3531', [3, 5, 3, 1]], ['1551', [1, 5, 5, 1]], ['3153', [3, 1, 5, 3]], ['2253', [2, 2, 5, 3]], ['4431', [4, 4, 3, 1]], ['4341', [4, 3, 4, 1]], ['1155', [1, 1, 5, 5]], ['1515', [1, 5, 1, 5]], ['5115', [5, 1, 1, 5]], ['3315', [3, 3, 1, 5]], ['2235', [2, 2, 3, 5]], ['aaaa', [10, 10, 10, 10]], ['1111', [1, 1, 1, 1]]];
console.log('power speed guard heart; good ends % / moves in the middle; ' + N + ' fights each');
console.log(['build', 'boss body', 'boss mind', 'boss attack', 'strong body', 'tough attack', 'three attack', 'strong talk', 'tough talk'].map(x => x.padEnd(13)).join(''));
for (const [name, v] of BUILDS) console.log([name, ...[['boss', 'body'], ['boss', 'mind'], ['boss', 'none', 'harm'], ['strong', 'body'], ['tough', 'none', 'harm'], ['three', 'none', 'harm'], ['strong', 'none', 'talk'], ['tough', 'none', 'talk']]
    .map(([f, k, a]) => run(f, v, k, a).join(' / '))].map(x => x.padEnd(13)).join(''));
