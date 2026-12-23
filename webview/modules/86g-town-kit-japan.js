/* global registerTownKit */

// Style kit: Japanese port town (dark boards, plaster, grey tiles, paper windows).
// Contract: 86f-town-engine.js. Boats, ruins and anything else not named here come from the fantasy kit.

registerTownKit({
    id: 'japan',
    names: { en: 'Japanese', ja: '日本風', 'zh-CN': '日式', 'zh-TW': '日式' },
    themes: ['eastern'],
    shapes({ THREE, place, put, box, cyl, ball, poly, four, hull, barrel, rnd, pick, addLamp, addSmoke, addBeam }) {
        const TILE = '#56636f', WOOD = '#4d3527', PLASTER = '#f4efe3', STONE = '#a9a59c', RED = '#c8402f';

        // ---- parts --------------------------------------------------------
        // Tiled roof with a soft curve; the ridge runs along x.
        function roof(w, d, rise, y, wall = PLASTER, ov = .26, hex = TILE) {
            const run = d / 2 + ov, len = w + ov * 1.7, rows = 5, cols = Math.max(5, Math.round(len * 3.6)), h = t => rise * Math.pow(1 - t, 1.28) - .04;
            if (wall) poly([[-w / 2, y, -d / 2], [-w / 2, y, d / 2], [-w / 2, y + rise * .84, 0], [w / 2, y, d / 2], [w / 2, y, -d / 2], [w / 2, y + rise * .84, 0]], wall);
            for (const s of [1, -1]) for (let r = 0; r < rows; r++) {
                const a = r / rows, b = (r + 1) / rows, dy = h(a) - h(b), dz = run / rows, L = Math.hypot(dy, dz) * 1.12, rx = s * Math.atan2(dy, dz), py = y + (h(a) + h(b)) / 2 + .06, pz = s * (a + b) / 2 * run;
                for (let c = 0; c < cols; c++) { const x = -len / 2 + (c + .5) * len / cols; box(len / cols, .06, L, hex, x, py, pz, { rx, mid: 1, v: .2 }); box(.055, .06, L, '#6b7884', x, py + .045, pz, { rx, mid: 1, v: .1 }); }
            }
            box(len + .02, .1, .16, '#e9e4d8', 0, y + rise, 0, { v: 0 }); box(len + .1, .09, .2, '#414c56', 0, y + rise + .1, 0);
            for (const s of [-1, 1]) box(.12, .24, .24, '#414c56', s * (len / 2 + .02), y + rise + .02, 0);
        }
        // Four-sided roof that flares at the eaves.
        function peak(w, d, rise, y, tip = true) {
            const part = (top, bot, h, y0, hex) => { const g = new THREE.CylinderGeometry(top * .7071, bot * .7071, 1, 4, 1); g.rotateY(Math.PI / 4); g.scale(w, h, d); g.translate(0, h / 2, 0); put(g, hex, 0, y0, 0); };
            part(1.42, 1.5, .06, y - .03, WOOD); part(.95, 1.5, rise * .3, y, TILE); part(tip ? .06 : .7, .97, rise * .7, y + rise * .29, '#5f6d79');
            for (const a of [-1, 1]) for (const b of [-1, 1]) { const k = Math.min(1, w * 1.1); box(.13 * k, .1 * k, .13 * k, '#414c56', a * w * .72, y + .03, b * d * .72); }
        }
        // Lean-to strip of tiles over a shop front (faces +z).
        function eave(w, y, deep) {
            const n = Math.max(4, Math.round(w * 4)), L = deep * 1.08;
            for (let i = 0; i < n; i++) { const x = -w / 2 + (i + .5) * w / n; box(w / n, .05, L, TILE, x, y, deep / 2, { rx: .34, mid: 1, v: .2 }); box(.045, .05, L, '#6b7884', x, y + .04, deep / 2, { rx: .34, mid: 1 }); }
        }
        function shoji(x, y, w, h, lit) {
            box(w + .09, h + .09, .05, WOOD, x, y - .045, .01); box(w, h, .05, lit ? '#ffe9bd' : '#f0e8d4', x, y, .03, { b: lit ? 'lit' : 'solid', v: 0 });
            const n = Math.max(2, Math.round(w / .13));
            for (let i = 1; i < n; i++) box(.016, h, .02, WOOD, x - w / 2 + i * w / n, y, .062);
            for (let i = 1; i < 3; i++) box(w, .016, .02, WOOD, x, y + i * h / 3, .062);
        }
        function noren(x, y, w, hex, h = .3) {
            box(w + .14, .035, .035, WOOD, x, y + h, .13);
            const n = Math.max(3, Math.round(w / .19));
            for (let i = 0; i < n; i++) box(w / n * .92, h, .02, hex, x - w / 2 + (i + .5) * w / n, y, .13, { rx: -.05, v: 0 });
            const g = new THREE.CylinderGeometry(h * .27, h * .27, .02, 12); g.rotateX(Math.PI / 2); put(g, '#fbf7ec', x, y + h * .5, .155, { v: 0 });
        }
        function chochin(x, y, z, hex = '#f2643f', s = 1, big) {
            cyl(.07 * s, .07 * s, .03 * s, '#2f2a28', x, y + .24 * s, z); cyl(.07 * s, .07 * s, .03 * s, '#2f2a28', x, y - .02 * s, z);
            const g = new THREE.SphereGeometry(.11 * s, 10, 7); g.scale(1, 1.2, 1); put(g, hex, x, y + .12 * s, z, { b: 'lamp', v: 0 });
            if (big) addLamp(x, y, z + .1);
        }
        // Town house: dark boards below, plaster above, paper windows.
        function townhouse(o) {
            const { w, d, floors = 1, ridge = 'x', cloth, lit = .6, rise = .62, upper = PLASTER } = o, fh = .9, h = fh * floors + .1;
            box(w + .14, .1, d + .14, STONE, 0, 0, 0, { v: .1 }); box(w, h, d, upper, 0, 0, 0, { v: .02 }); box(w + .03, .42, d + .03, '#5f4433', 0, .08, 0);
            for (const x of [-1, 1]) for (const z of [-1, 1]) box(.09, h, .09, WOOD, x * w / 2, 0, z * d / 2);
            for (let f = 1; f <= floors; f++) box(w + .05, .06, d + .05, WOOD, 0, f * fh + (f === floors ? .04 : 0), 0);
            four(w, d, (s, len) => {
                for (let i = 1; i < len / .2; i++) box(.016, .42, .02, '#3f2b20', -len / 2 + i * .2, .08, .02);
                for (let f = 0; f < floors; f++) {
                    if (f === 0 && s === 1) {
                        const a = len * .78; for (let i = 0; i < 2; i++) shoji(-a / 4 + i * a / 2, .1, a / 2 - .06, .6, i === 0 || rnd() < lit);
                        if (cloth) noren(0, .5, a * .8, cloth, .26);
                        eave(len + .1, fh - .02, .42); continue;
                    }
                    const n = Math.max(1, Math.floor(len / .95));
                    for (let i = 0; i < n; i++) shoji((i + .5) / n * len - len / 2, f * fh + (f ? .26 : .5), .46, f ? .42 : .28, rnd() < lit);
                }
            });
            if (ridge === 'x') roof(w, d, rise, h, upper); else place(0, 0, 0, Math.PI / 2, () => roof(d, w, rise, h, upper));
        }
        const bamboo = (x, z) => { for (let i = 0; i < 5; i++) { const a = x + (rnd() - .5) * .3, b = z + (rnd() - .5) * .3, h = 1 + rnd() * .5; cyl(.018, .024, h, '#7d9f4c', a, 0, b, { rz: (rnd() - .5) * .16, seg: 5 }); for (let k = 0; k < 3; k++) ball(.12, '#8fb85a', a + (rnd() - .5) * .2, h * (.65 + k * .16), b + (rnd() - .5) * .2, { det: 0, sy: .5, v: .2 }); } };

        return {
            // ---- buildings: front faces +x --------------------------------
            house({ variant: i }) {
                townhouse({ w: 1.55, d: 1.45, floors: i % 2 ? 2 : 1, ridge: i % 2 ? 'x' : 'z', upper: [PLASTER, '#e9dcc0', '#d9c39a', PLASTER][i], lit: .55 });
                if (i % 2) barrel(.98, .5); else bamboo(-.2, 1);
            },
            inn() { // balcony and a row of lanterns
                townhouse({ w: 2.4, d: 2.3, floors: 2, cloth: '#8f2f3a', ridge: 'z', rise: .85, upper: '#efe2c6', lit: .85 });
                place(1.2, 0, 0, Math.PI / 2, () => { box(2.3, .05, .3, WOOD, 0, 1.06, .16); for (let i = 0; i < 12; i++) box(.025, .24, .025, WOOD, -1.1 + i * .2, 1.1, .3); box(2.3, .035, .035, WOOD, 0, 1.33, .3); for (let i = 0; i < 4; i++) chochin(-.9 + i * .6, .52, .42, '#f2643f', 1, i === 1); });
                place(0, 0, 1.15, 0, () => eave(2.4, .9, .3)); bamboo(1.35, 1.25);
            },
            shop({ variant: i }) { // tea house, or any other shop with a curtain
                townhouse({ w: 2.5, d: 1.6, floors: 2, cloth: ['#2f6f86', '#8f2f3a', '#5a7d4a', '#6b4a7a'][i], lit: .9 });
                place(1.25, 0, 0, Math.PI / 2, () => { chochin(-.72, .5, .36, '#f7d9a0', 1, true); box(.5, .24, .05, '#7a5740', 0, 1.02, .08); });
                place(0, 0, .8, 0, () => eave(2.5, .9, .28)); bamboo(-1, 1.05);
                cyl(.018, .022, 1, WOOD, 1.45, 0, -.72); cyl(.02, .42, .2, RED, 1.45, .95, -.72, { seg: 12, v: .05 }); box(.26, .16, .6, '#b3261e', 1.4, 0, -.45, { v: 0 });
            },
            market({ stalls }) {
                stalls.map(([k, z]) => [['#2f5f86', '#b23a35', '#5a7d4a'][k], z, k]).forEach(([c, z, k]) => place(0, 0, z, Math.PI / 2, () => {
                    for (const a of [-1, 1]) for (const b of [-1, 1]) cyl(.024, .024, b < 0 ? 1 : .86, '#a98a52', a * .4, 0, b * .32);
                    box(.98, .035, .94, '#c9ae74', 0, .95, 0, { rx: .15, v: .1 }); for (let i = 0; i < 7; i++) box(.02, .03, .94, '#a98a52', -.42 + i * .14, .975, 0, { rx: .15 });
                    place(0, 0, .26, 0, () => noren(0, .58, .8, c, .24)); box(.76, .3, .42, '#8a6142', 0, 0, .08);
                    for (let i = 0; i < 12; i++) ball(.05, pick([['#9fb8c4', '#d2dde0'], ['#e8803a', '#d9483b'], ['#7fa24c', '#f3eee0']][k]), -.3 + (i % 6) * .12, .33, Math.floor(i / 6) * .15, { det: 0 });
                }));
                chochin(.4, .55, stalls.length / 2 - .08);
            },
            workshop() {
                place(-.35, 0, 0, 0, () => {
                    box(1.8, .1, 1.7, STONE, 0, 0, 0); box(1.7, 1.05, 1.6, '#5f4433', 0, 0, 0);
                    four(1.7, 1.6, (s, len) => { for (let i = 1; i < len / .2; i++) box(.02, 1.05, .02, '#3f2b20', -len / 2 + i * .2, 0, .01); if (s !== 1) shoji(0, .45, .5, .3, true); });
                    roof(1.7, 1.6, .65, 1.05, '#5f4433'); box(.6, .22, .4, '#5f4433', 0, 1.72, 0); roof(.6, .4, .16, 1.94, null, .1); addSmoke(0, 2.1, 0);
                });
                for (const z of [-.7, .7]) box(.07, .8, .07, WOOD, 1.2, 0, z); place(.5, 0, 0, Math.PI / 2, () => eave(1.75, .95, .85));
                box(.4, .4, .5, '#6e6660', .72, 0, -.35); box(.26, .08, .34, '#ff8c3a', .74, .4, -.35, { b: 'lamp', v: 0 }); addLamp(1, .6, -.35);
                box(.12, .2, .12, WOOD, .95, 0, .3); box(.3, .1, .13, '#3f4145', .95, .2, .3); barrel(1.3, .62);
            },
            warehouse() { // white storehouses with a criss-cross base
                for (const x of [-.98, .98]) place(x, 0, 0, 0, () => {
                    box(1.75, .12, 1.7, STONE, 0, 0, 0); box(1.6, 1.5, 1.55, '#faf7ee', 0, 0, 0, { v: 0 }); box(1.63, .55, 1.58, '#3c444c', 0, .1, 0);
                    four(1.63, 1.58, (s, len) => { const n = 6, k = len / n; for (let i = 0; i < n; i++) for (const a of [-1, 1]) box(k * 1.35, .025, .02, '#f4efe3', -len / 2 + (i + .5) * k, .37, .01, { rz: a * .8, mid: 1, v: 0 }); });
                    place(0, 0, .775, 0, () => { box(.62, .85, .06, '#3c444c', 0, .1, .02); box(.44, .72, .06, '#7a5740', 0, .1, .04); eave(.95, 1.06, .24); });
                    place(.8, 0, 0, Math.PI / 2, () => box(.36, .32, .05, '#3c444c', 0, 1.02, .02));
                    roof(1.6, 1.55, .6, 1.5, '#faf7ee');
                });
                for (const [x, z, y] of [[-.1, 1.1, 0], [.2, 1.12, 0], [.05, 1.1, .22]]) place(x, y, z, .2, () => { const g = new THREE.CylinderGeometry(.12, .12, .34, 9); g.rotateZ(Math.PI / 2); put(g, '#d8bd7c', 0, .12, 0, { v: .15 }); });
                barrel(-.5, 1.06);
            },
            tower({ beacon }) { // stone base, wooden tower; a night-light when it stands by the water
                for (let i = 0; i < 4; i++) box(2 - i * .22, .3, 2 - i * .22, STONE, 0, i * .3, 0, { v: .16 });
                const g = new THREE.CylinderGeometry(.42, .72, 1.9, 4); g.rotateY(Math.PI / 4); g.translate(0, .95, 0); put(g, '#6b4a35', 0, 1.2, 0);
                for (const y of [1.55, 2.05, 2.55]) box(1.03 - (y - 1.2) * .24, .05, 1.03 - (y - 1.2) * .24, WOOD, 0, y, 0);
                box(1.02, .08, 1.02, WOOD, 0, 3.08, 0); for (const a of [-1, 1]) for (const b of [-1, 1]) box(.05, .3, .05, RED, a * .46, 3.14, b * .46);
                for (const a of [-1, 1]) { box(.95, .04, .04, RED, 0, 3.38, a * .46); box(.04, .04, .95, RED, a * .46, 3.38, 0); }
                if (beacon) box(.6, .6, .6, '#ffe2a6', 0, 3.16, 0, { b: 'lamp', v: 0 }); else cyl(.14, .18, .34, '#5f8274', 0, 3.34, 0, { seg: 12, v: 0 });
                four(.6, .6, () => { for (let i = beacon ? 0 : 3; i < 4; i++) box(.03, .6, .03, WOOD, -.27 + i * .18, 3.16, .015); box(.6, .03, .03, WOOD, 0, 3.45, .015); });
                peak(.92, .92, .62, 3.78); ball(.09, '#d9a441', 0, 4.42, 0);
                place(.62, 1.2, 0, Math.PI / 2, () => shoji(0, .02, .34, .5, true)); if (beacon) addBeam(0, 3.5, 0);
            },
            shrine() { // hall, bell pavilion and a red gate
                box(2.8, .18, 2.6, STONE, 0, 0, 0, { v: .1 });
                place(-.55, .16, -.1, 0, () => {
                    box(1.45, .12, 1.75, '#7a5740', 0, 0, 0); box(1.1, 1, 1.35, PLASTER, 0, .12, 0);
                    for (const x of [-1, 1]) for (const z of [-1, 0, 1]) box(.09, 1, .09, RED, x * .56, .12, z * .68);
                    place(.55, .12, 0, Math.PI / 2, () => { shoji(-.32, .06, .5, .7, true); shoji(.32, .06, .5, .7, true); });
                    place(0, .12, .68, 0, () => shoji(0, .2, .5, .5, true));
                    peak(1.25, 1.5, .62, 1.12, false); place(0, 0, 0, Math.PI / 2, () => roof(1.02, .82, .5, 1.5, PLASTER, .1));
                });
                place(.82, .16, .68, 0, () => {
                    for (const x of [-1, 1]) for (const z of [-1, 1]) box(.09, 1.25, .09, WOOD, x * .36, 0, z * .36, { rx: -z * .05, rz: x * .05 });
                    box(.8, .06, .8, WOOD, 0, 1.18, 0); cyl(.15, .19, .4, '#5f8274', 0, .66, 0, { seg: 12, v: 0 }); cyl(.02, .02, .14, WOOD, 0, 1.05, 0); box(.05, .05, .5, '#b58a5c', .1, .82, .38);
                    peak(.72, .72, .55, 1.26);
                });
                place(1.5, 0, -.45, Math.PI / 2, () => {
                    for (const s of [-1, 1]) { cyl(.055, .065, 1.35, RED, s * .42, 0, 0, { rz: s * .03 }); cyl(.08, .085, .1, '#2f2a28', s * .43, 0, 0); }
                    box(1.02, .07, .08, RED, 0, 1.02, 0); box(1.26, .1, .12, RED, 0, 1.3, 0); box(1.36, .05, .16, '#2f2a28', 0, 1.4, 0); box(.12, .2, .05, '#2f2a28', 0, 1.1, .02);
                });
            },
            clinic() { townhouse({ w: 1.7, d: 1.6, cloth: '#4c8465', ridge: 'z', lit: 1 }); bamboo(.3, 1.05); },
            barracks() { // guard post: black boards, crested curtain, spear rack
                box(2.7, .12, 1.85, STONE, 0, 0, 0, { v: .1 }); place(-.2, 0, 0, 0, () => {
                    box(2.2, 1.2, 1.55, '#3f342e', 0, .1, 0); box(2.22, .3, 1.57, PLASTER, 0, .95, 0, { v: 0 });
                    four(2.2, 1.55, (s, len) => { if (s !== 1) for (let x = -len / 2 + .4; x < len / 2; x += .7) shoji(x, .55, .36, .28, rnd() < .6); });
                    roof(2.2, 1.55, .6, 1.28);
                    place(1.1, 0, 0, Math.PI / 2, () => { box(.7, .8, .04, '#6b4a35', 0, .1, .02); noren(0, .66, 1.1, '#26364a', .3); chochin(-.62, .55, .22, '#f7f1e6', 1, true); chochin(.62, .55, .22, '#f7f1e6'); });
                });
                for (const z of [-.72, -.62, -.52]) cyl(.012, .012, 1.2, '#7a5740', 1.2, .1, z, { rz: .1 }); box(.05, .05, .5, WOOD, 1.16, .75, -.62);
            },

            // ---- scenery --------------------------------------------------
            tree(pine) {
                if (pine) { // flat clouds of needles
                    cyl(.05, .09, .6, '#6d4a35', 0, 0, 0, { rz: .18 }); cyl(.04, .055, .6, '#6d4a35', -.1, .55, 0, { rz: -.2 });
                    for (const [a, y, b, r] of [[.25, .68, .1, .34], [-.32, .86, -.05, .32], [.06, 1.16, .02, .36], [-.05, .98, .26, .26]]) ball(r, '#3f7350', a, y, b, { sy: .42, v: .16 });
                } else { // cherry in blossom
                    cyl(.05, .09, .55, '#5b4038', 0, 0, 0); for (const r of [-.5, .5]) cyl(.025, .04, .4, '#5b4038', 0, .48, 0, { rz: r });
                    for (const [a, y, b, r] of [[0, .98, 0, .38], [.28, .82, .12, .28], [-.28, .84, -.08, .29], [.02, .8, -.28, .24]]) ball(r, pick(['#f3b6c4', '#f7cbd4', '#eea3b6']), a, y, b, { sy: .82, v: .08 });
                    for (let i = 0; i < 6; i++) box(.05, .012, .05, '#f7cbd4', (rnd() - .5) * 1.1, .005, (rnd() - .5) * 1.1, { ry: rnd() * 3 });
                }
            },
            field() { // flooded rice paddy
                box(.98, .07, .98, '#8a7a50', 0, 0, 0, { v: .1 }); box(.86, .02, .86, '#4f94a0', 0, .06, 0, { b: 'dark', v: .05 });
                for (let i = 0; i < 3; i++) for (let k = 0; k < 4; k++) cyl(.02, .045, .15, '#8fc05a', -.33 + k * .22, .07, -.28 + i * .28, { seg: 3, v: .15 });
            },
            person(coat, hair) {
                cyl(.07, .12, .3, coat, 0, 0, 0); cyl(.096, .1, .035, '#f1e4c4', 0, .16, 0); ball(.085, '#f0c9a4', 0, .37, 0); ball(.092, hair, -.012, .4, -.02, { sy: .8 });
                if (hair === '#a8552f') cyl(.01, .17, .09, '#d8bd7c', 0, .42, 0, { seg: 10 }); else ball(.035, hair, -.02, .5, -.02, { det: 0 });
            },
            lamp(big) {
                if (big) { cyl(.035, .045, .78, WOOD, 0, 0, 0, { seg: 4 }); box(.19, .24, .19, '#ffe4b0', 0, .78, 0, { b: 'lamp', v: 0 }); for (const a of [-1, 1]) for (const b of [-1, 1]) box(.025, .26, .025, WOOD, a * .095, .77, b * .095); peak(.24, .24, .12, 1.04); addLamp(0, .88, 0); return; }
                cyl(.14, .17, .08, STONE, 0, 0, 0, { seg: 6 }); cyl(.06, .08, .34, STONE, 0, .08, 0, { seg: 6 }); cyl(.15, .1, .07, STONE, 0, .42, 0, { seg: 6 });
                box(.13, .14, .13, '#ffe4b0', 0, .49, 0, { b: 'lamp', v: 0 }); cyl(.03, .22, .13, '#8f8b83', 0, .63, 0, { seg: 6 }); ball(.04, STONE, 0, .79, 0, { det: 0 });
            },
            wall() {
                for (let i = 0; i < 2; i++) box(.72, .42, .5, STONE, 0, 0, -.25 + i * .5, { v: .25 });
                box(.42, .62, 1, PLASTER, 0, .42, 0, { v: 0 }); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) box(.24, .05, .24, TILE, s * .13, 1.07, -.375 + i * .25, { rz: -s * .45, mid: 1, v: .15 }); box(.13, .1, 1, '#414c56', 0, 1.1, 0);
            },
            wallTower() { // two-storey turret
                box(1.15, .6, 1.15, STONE, 0, 0, 0, { v: .15 }); box(.98, .75, .98, PLASTER, 0, .6, 0); box(1, .28, 1, '#3f342e', 0, .6, 0); peak(.9, .9, .34, 1.32, false); box(.66, .5, .66, PLASTER, 0, 1.56, 0);
                four(.66, .66, () => shoji(0, 1.68, .3, .22, true)); peak(.72, .72, .55, 2.06);
            },
            gate() {
                place(0, 0, 0, Math.PI / 2, () => {
                    for (const s of [-1, 1]) { box(.42, 1.5, .5, STONE, s * .74, 0, 0, { v: .15 }); box(.13, 1.45, .13, WOOD, s * .47, 0, .2); }
                    box(1.9, .7, .72, PLASTER, 0, 1.5, 0); box(1.94, .1, .76, WOOD, 0, 1.45, 0); for (const s of [-1, 1]) place(0, 0, s * .36, s > 0 ? 0 : Math.PI, () => { for (const a of [-.55, 0, .55]) shoji(a, 1.72, .32, .28, true); });
                    roof(1.9, .72, .5, 2.2); for (const s of [-1, 1]) chochin(s * .34, 1.08, .32, '#f2643f', 1);
                });
            },
            bridge(length) { // red arched bridge
                const n = 9 + length * 2, half = length / 2 + .36, d = half * 2 / n * 1.2;
                for (let i = 0; i < n; i++) {
                    const t = (i + .5) / n * 2 - 1, y = .46 * (1 - t * t), rx = Math.atan(.92 * t / half);
                    box(.86, .07, d, '#b98a5c', 0, y, t * half, { rx, mid: 1, v: .14 });
                    for (const s of [-1, 1]) { box(.09, .13, d, RED, s * .43, y - .05, t * half, { rx, mid: 1, v: 0 }); box(.06, .06, d, RED, s * .43, y + .34, t * half, { rx, mid: 1, v: 0 }); if (i % 2 === 0) { box(.07, .36, .07, RED, s * .43, y, t * half, { v: 0 }); ball(.045, '#d9a441', s * .43, y + .41, t * half, { v: 0 }); } }
                }
                addLamp(.5, .7, half * .9);
            },
            well() { box(.8, .3, .8, STONE, 0, 0, 0, { v: .15 }); box(.52, .02, .52, '#2f8ba3', 0, .295, 0, { b: 'dark', v: 0 }); for (const s of [-1, 1]) box(.07, 1, .07, WOOD, 0, 0, s * .36); peak(.62, .8, .34, 1); cyl(.07, .06, .1, '#8a6142', 0, .5, 0); },
            ship() {
                hull(3, .9, .5, '#8a6142'); hull(3.04, .94, .1, '#4d3527'); box(2, .05, .58, '#c39a68', 0, .46, 0);
                box(.8, .34, .52, '#7a5740', -.7, .48, 0); place(-.7, 0, 0, 0, () => roof(.8, .5, .2, .8, null, .06)); cyl(.03, .045, 2.4, '#7a5740', .3, .4, 0);
                for (let i = 0; i < 5; i++) box(.05, 1.5, .245, i === 2 ? '#2f5f86' : '#fbf6e8', .38, .95, -.5 + i * .25, { rz: -.06, v: 0 });
                for (const y of [.92, 2.45]) box(.05, .05, 1.36, WOOD, .37, y, 0); chochin(-1.2, .62, 0, '#f7d9a0');
            },
        };
    },
});
