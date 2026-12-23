/* global registerTownKit */

// Style kit: storybook harbour town (plaster, timber frames, red tiles).
// Also the base kit: other kits fall back to its scenery. Contract: 86f-town-engine.js.

registerTownKit({
    id: 'fantasy',
    names: { en: 'Fantasy', ja: 'ファンタジー', 'zh-CN': '奇幻', 'zh-TW': '奇幻' },
    themes: ['fantasy', 'default'],
    shapes({ THREE, place, put, box, cyl, ball, poly, four, hull, barrel, crate, rnd, pick, addLamp, addSmoke, addBeam }) {
        const STONE = '#b0a594', TIMBER = '#7a5236', RED = '#b94a3a';

        // ---- parts --------------------------------------------------------
        // Gable roof over w (x) by d (z); the ridge runs along x.
        function gable(w, d, rise, y, hex, wall) {
            const ov = .16, half = d / 2, a = Math.atan2(rise, half), L = (half + ov) / Math.cos(a), rows = 5, cols = Math.max(4, Math.round(w * 2.4)), len = w + ov * 2;
            poly([[-w / 2, y, -half], [-w / 2, y, half], [-w / 2, y + rise, 0], [w / 2, y, half], [w / 2, y, -half], [w / 2, y + rise, 0]], wall);
            for (const s of [1, -1]) for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
                const t = (r + .5) / rows * L;
                box(len / cols * .97, .07, L / rows * 1.18, hex, -len / 2 + (c + .5) * len / cols, y + rise - Math.sin(a) * t + .05, s * Math.cos(a) * t, { rx: s * (a + .06), mid: 1, v: .3 });
            }
            box(len + .04, .1, .14, hex, 0, y + rise + .03, 0, { v: .1 });
        }
        function hip(w, d, rise, y, hex) {
            const g = new THREE.CylinderGeometry(.06, .7071, 1, 4, 5); g.rotateY(Math.PI / 4); g.scale(w + .36, rise, d + .36); g.translate(0, rise / 2, 0);
            put(g, hex, 0, y, 0); box(w + .4, .07, d + .4, '#6d4a35', 0, y - .05, 0);
        }
        function pane(x, y, w, h, lit, shut) {
            box(w + .1, h + .1, .05, '#f3e7cf', x, y - .05, .01);
            box(w, h, .05, lit ? '#ffd48a' : '#4d6f86', x, y, .03, { b: lit ? 'lit' : 'dark', v: 0 });
            box(.025, h, .03, TIMBER, x, y, .055); box(w, .025, .03, TIMBER, x, y + h / 2, .055);
            box(w + .16, .05, .12, '#8a6142', x, y - .08, .05);
            if (shut) for (const s of [-1, 1]) box(w * .42, h + .04, .04, shut, x + s * (w * .74), y - .02, .03);
        }
        function door(x, w, h, hex) {
            box(w + .12, h + .07, .06, '#e8d6b4', x, 0, .01); box(w, h, .06, hex, x, 0, .03);
            box(.04, .04, .04, '#e4b75a', x + w * .3, h * .48, .07); box(w + .3, .07, .28, '#a59c8e', x, 0, .14);
        }
        function chimney(x, y, z, h) {
            box(.24, h, .24, '#9a6a55', x, y, z, { v: .1 }); box(.3, .07, .3, '#c9b8a4', x, y + h, z); addSmoke(x, y + h + .1, z);
        }
        function lantern(x, y, z, big) {
            box(.09, .13, .09, '#ffe2a8', x, y, z, { b: 'lamp', v: 0 }); box(.13, .03, .13, '#3b3a3c', x, y + .13, z); if (big) addLamp(x, y, z);
        }
        // Plaster house with a timber frame; four() calls side 1 the front (+x).
        function plaster(o) {
            const { w, d, floors = 1, wall, roof, ridge = 'x', trim = TIMBER, shut, rise = .75, lit = .6 } = o, fh = .92, h = fh * floors + .12;
            box(w + .1, .14, d + .1, '#a59c8e', 0, 0, 0, { v: .1 }); box(w, h, d, wall, 0, 0, 0);
            for (const x of [-1, 1]) for (const z of [-1, 1]) box(.09, h, .09, trim, x * w / 2, 0, z * d / 2);
            for (let f = 1; f <= floors; f++) box(w + .06, .07, d + .06, trim, 0, f * fh + (f === floors ? .06 : 0), 0);
            four(w, d, (s, len) => {
                for (let f = 0; f < floors; f++) {
                    const n = Math.max(1, Math.floor(len / .78));
                    for (let i = 0; i < n; i++) {
                        const x = (i + .5) / n * len - len / 2;
                        if (f === 0 && s === 1 && i === (o.doorAt ?? n - 1)) door(x, .34, .64, o.door || '#6c4630');
                        else if (o.shop && f === 0 && s === 1) pane(x, .26, .5, .42, true);
                        else pane(x, f * fh + .32, .27, .36, rnd() < lit, shut);
                    }
                }
            });
            if (ridge === 'x') gable(w, d, rise, h, roof, wall); else place(0, 0, 0, Math.PI / 2, () => gable(d, w, rise, h, roof, wall));
            if (o.chimney) chimney(o.chimney[0], h + rise * .35, o.chimney[1], .75);
            return h;
        }
        function awning(w, y, deep, a, b) {
            const n = Math.round(w / .16);
            for (let i = 0; i < n; i++) box(w / n, .03, deep, i % 2 ? a : b, -w / 2 + (i + .5) * w / n, y, deep / 2, { rx: .36, v: 0 });
        }
        function pot(x, z) {
            cyl(.09, .07, .13, '#b8593a', x, 0, z); ball(.12, '#5b8f45', x, .2, z, { v: .2 });
            for (let i = 0; i < 4; i++) ball(.035, pick(['#f2c14e', '#e8705f', '#f6f0e4']), x + (rnd() - .5) * .18, .28, z + (rnd() - .5) * .18, { det: 0 });
        }

        return {
            // ---- buildings: front faces +x --------------------------------
            house({ variant: i }) {
                const tall = i % 2;
                plaster({ w: 1.5, d: 1.45, floors: tall ? 2 : 1, wall: ['#f2e3c6', '#efd9b4', '#e9dcc9', '#f0cfae'][i], roof: ['#c8553d', '#b94a3a', '#d06a45', '#a8483c'][i], ridge: tall ? 'x' : 'z', shut: ['#4c7f86', '#8a5a44', '#6d8a4e', '#4c7f86'][i], chimney: [-.35, .25], lit: .55 });
                if (i === 1) crate(.95, .4, .22); else pot(.92, -.15);
            },
            inn() {
                plaster({ w: 2.5, d: 2.3, floors: 2, wall: '#efd3a7', roof: RED, ridge: 'z', rise: 1.05, shut: '#5b7a4a', doorAt: 1, chimney: [-.5, -.6], lit: .8 });
                place(1.25, 0, 0, Math.PI / 2, () => { box(.9, .07, .5, TIMBER, 0, .86, .24); for (const s of [-1, 1]) cyl(.035, .035, .86, TIMBER, s * .38, 0, .44); lantern(-.55, .66, .12, true); box(.05, .05, .5, '#3b3a3c', .8, 1.42, .2); box(.05, .34, .36, '#5b3a26', .8, 1.06, .28); });
                place(0, 0, 1.15, 0, () => { box(1.5, .06, .36, TIMBER, 0, 1.1, .18); for (let i = 0; i < 8; i++) box(.03, .24, .03, TIMBER, -.7 + i * .2, 1.16, .34); box(1.5, .04, .04, TIMBER, 0, 1.4, .34); });
                barrel(1.42, .95); barrel(1.32, 1.2);
            },
            shop({ variant: i }) {
                const c = ['#3f7f8c', '#8a5a44', '#6d8a4e', '#5d7f95'][i];
                plaster({ w: 2.55, d: 1.7, floors: 2, wall: '#f7ead2', roof: c, shut: c, shop: 1, doorAt: 0, door: '#b5533c', chimney: [-.7, -.35], lit: .9 });
                place(1.28, 0, 0, Math.PI / 2, () => { awning(1.7, .98, .5, '#f7f1e6', '#e07a5f'); box(.5, .22, .05, '#7a4a30', -.35, 1.2, .06); lantern(.78, .86, .12, true); });
                place(0, 0, .86, 0, () => awning(1.5, 1, .28, '#f7f1e6', '#e07a5f'));
                pot(1.42, .1); pot(-.9, 1.02); pot(.9, 1.02);
            },
            market({ stalls }) {
                stalls.map(([k, z]) => [['#e07a5f', '#4c8c95', '#e3ae45'][k], z, k]).forEach(([c, z, k]) => place(0, 0, z, Math.PI / 2, () => {
                    for (const a of [-1, 1]) for (const b of [-1, 1]) cyl(.025, .025, b < 0 ? .98 : .78, TIMBER, a * .38, 0, b * .3);
                    place(0, 0, -.42, 0, () => awning(.92, .98, .86, '#f7f1e6', c));
                    box(.76, .32, .4, '#a97a4c', 0, 0, .1);
                    for (let i = 0; i < 12; i++) ball(.05, pick([['#d9483b', '#f08a4b'], ['#9fb8c4', '#c9d6da'], ['#6f9a45', '#f2c14e']][k]), -.3 + (i % 6) * .12, .35, .02 + Math.floor(i / 6) * .14, { det: 0 });
                }));
            },
            workshop() {
                box(2.6, .1, 1.8, '#8f8a83', 0, 0, 0);
                place(-.35, 0, 0, 0, () => { box(1.7, 1.15, 1.6, '#a79c8f', 0, 0, 0, { v: .1 }); four(1.7, 1.6, s => { if (s !== 1) pane(0, .4, .3, .34, rnd() < .5); }); gable(1.7, 1.6, .75, 1.15, '#6b5a58', '#a79c8f'); chimney(-.45, .9, -.35, 1.35); });
                for (const z of [-.7, .7]) cyl(.05, .05, .92, '#6d4a35', 1.2, 0, z);
                box(.86, .06, 1.7, '#6b5a58', .88, .92, 0, { rz: -.16 });
                box(.4, .42, .5, '#6e6660', .72, 0, -.35); box(.26, .08, .34, '#ff8c3a', .74, .42, -.35, { b: 'lamp', v: 0 }); addLamp(1, .7, -.35);
                box(.12, .2, .12, '#6d4a35', .95, 0, .3); box(.3, .1, .13, '#3f4145', .95, .2, .3); barrel(1.15, .62);
            },
            warehouse() {
                const wd = '#a4744a';
                for (const x of [-.95, .95]) place(x, 0, 0, 0, () => { box(1.8, 1.3, 1.7, wd, 0, 0, 0); for (let i = 0; i < 9; i++) for (const s of [-1, 1]) box(.02, 1.3, .02, '#7d5535', -.8 + i * .2, 0, s * .86); gable(1.72, 1.7, .8, 1.3, '#7b6a5c', wd); });
                place(1.86, 0, 0, Math.PI / 2, () => { box(.9, .95, .05, '#6d4a35', 0, 0, .02); box(.03, .95, .06, '#3b2a20', 0, 0, .03); box(1.3, .05, .05, '#e9dcc9', 0, .98, .05); });
                for (const x of [-.95, .95]) place(x, 0, .87, 0, () => { box(.7, .85, .05, '#6d4a35', 0, 0, .02); box(.95, .04, .05, '#e9dcc9', 0, .42, .05, { rz: .7, mid: 1 }); });
                crate(0, 1.1); crate(.32, 1.12, .24); crate(.12, 1.1, .22, .28); barrel(-.3, 1.08);
            },
            tower({ beacon }) {
                const H = 3.9, rings = 6, a = beacon ? '#cf4434' : '#a39884', b = beacon ? '#f7f1e6' : '#b9ad99', r = t => .66 - .26 * t;
                cyl(1, 1.12, .3, '#8f8a83', 0, 0, 0, { seg: 12, v: .1 });
                for (let i = 0; i < rings; i++) cyl(r((i + 1) / rings), r(i / rings), H / rings, i % 2 ? a : b, 0, .3 + i * H / rings, 0, { seg: 14, v: 0 });
                cyl(.6, .52, .12, '#5a5450', 0, 4.2, 0, { seg: 14 });
                for (let i = 0; i < 12; i++) { const q = i / 12 * Math.PI * 2; cyl(.014, .014, .24, '#2f2e31', Math.cos(q) * .56, 4.32, Math.sin(q) * .56, { seg: 4 }); }
                const rail = new THREE.TorusGeometry(.56, .016, 4, 24); rail.rotateX(Math.PI / 2); put(rail, '#2f2e31', 0, 4.56, 0);
                if (beacon) { cyl(.3, .3, .5, '#ffe6ad', 0, 4.32, 0, { seg: 10, b: 'lamp', v: 0 }); addBeam(0, 4.55, 0); }
                else lantern(0, 4.4, 0);
                for (let i = 0; i < 6; i++) { const q = i / 6 * Math.PI * 2; box(.035, .5, .035, '#2f2e31', Math.cos(q) * .31, 4.32, Math.sin(q) * .31); }
                cyl(.02, .46, .42, beacon ? a : '#5d7f95', 0, 4.82, 0, { seg: 10 }); ball(.06, '#e4b75a', 0, 5.27, 0);
                place(.6, .3, 0, Math.PI / 2, () => door(0, .34, .62, '#3f6373'));
                for (const [y, q, z] of [[1.7, Math.PI / 4, .54], [2.6, .2, .46]]) place(0, y, 0, q, () => place(0, 0, z, 0, () => pane(0, 0, .17, .28, true)));
            },
            shrine() {
                box(2.7, .16, 2.5, '#b3aa9b', 0, 0, 0, { v: .1 });
                place(-.35, .12, 0, 0, () => { box(1.7, 1.25, 1.5, '#e6dcc8', 0, 0, 0); gable(1.7, 1.5, .85, 1.25, '#5d7f95', '#e6dcc8'); for (const s of [0, Math.PI]) place(0, 0, 0, s, () => [-.45, .25].forEach(x => place(x, 0, .76, 0, () => pane(0, .4, .2, .5, true)))); });
                place(.85, .12, 0, 0, () => {
                    box(.82, 2.3, .82, '#ddd2bd', 0, 0, 0);
                    for (const x of [-1, 1]) for (const z of [-1, 1]) box(.14, .62, .14, '#cdbfa6', x * .33, 2.3, z * .33);
                    box(.92, .08, .92, '#b3aa9b', 0, 2.26, 0); cyl(.08, .2, .26, '#d9a441', 0, 2.52, 0, { seg: 10, v: 0 }); box(.7, .06, .06, '#6d4a35', 0, 2.8, 0);
                    hip(.82, .82, .95, 2.98, '#5d7f95'); box(.04, .34, .04, '#e4b75a', 0, 3.9, 0); box(.2, .04, .04, '#e4b75a', 0, 4.08, 0);
                    place(0, 0, .41, 0, () => pane(0, 1.35, .2, .4, true)); place(.41, 0, 0, Math.PI / 2, () => door(0, .4, .8, '#4e6b52'));
                });
            },
            clinic() {
                plaster({ w: 1.7, d: 1.6, wall: '#fbf6ea', roof: '#5f8f7b', ridge: 'z', shut: '#5f8f7b', lit: 1 });
                place(.86, 0, 0, Math.PI / 2, () => { box(.3, .1, .05, '#d9483b', 0, 1.3, .02); box(.1, .3, .05, '#d9483b', 0, 1.2, .02); }); pot(1, .3);
            },
            barracks() {
                box(2.7, .12, 1.85, '#8f8a83', 0, 0, 0);
                box(2.2, 1.35, 1.6, STONE, -.2, 0, 0, { v: .1 }); place(-.2, 0, 0, 0, () => { gable(2.2, 1.6, .7, 1.35, '#5a6470', STONE); four(2.2, 1.6, (s, len) => { if (s !== 1) for (let x = -len / 2 + .35; x < len / 2; x += .6) pane(x, .55, .14, .34, rnd() < .6); }); });
                place(.9, 0, 0, Math.PI / 2, () => { door(0, .46, .74, '#4a3426'); for (const s of [-1, 1]) { box(.26, .7, .03, '#a8483c', s * .52, .5, .04, { v: 0 }); box(.12, .12, .02, '#e4b75a', s * .52, .8, .07, { v: 0 }); } lantern(.27, .86, .12, true); });
                for (const z of [-.5, -.38, -.26]) cyl(.012, .012, .9, TIMBER, 1.2, 0, z, { rz: .12 });
                box(.06, .5, .06, TIMBER, 1.15, 0, .55); ball(.13, '#d8bd7c', 1.15, .6, .55, { sy: 1.3 });
            },
            ruins() {
                box(1.7, .08, 1.6, '#8f8a83', 0, 0, 0, { v: .2 });
                for (const [x, z, w, h, d] of [[-.7, 0, .16, 1.1, 1.4], [-.2, -.65, .9, .7, .16], [.55, -.65, .5, .35, .16], [.1, .65, .6, .45, .16], [.7, .2, .16, .3, .5]]) box(w, h, d, '#a39884', x, 0, z, { v: .25 });
                for (let i = 0; i < 9; i++) ball(.08 + rnd() * .12, '#8f877b', (rnd() - .5) * 1.4, .06, (rnd() - .5) * 1.3, { det: 0, v: .3 });
                box(1.2, .08, .1, '#5b4038', .1, .3, .1, { rz: .4, ry: .5 }); for (let i = 0; i < 4; i++) ball(.1, '#6f9f4a', -.6 + rnd() * .3, .3 + rnd() * .7, (rnd() - .5), { det: 0, v: .2 });
            },

            // ---- scenery --------------------------------------------------
            tree(pine) {
                if (pine) { cyl(.05, .07, .3, '#6d4a35', 0, 0, 0); for (let i = 0; i < 4; i++) cyl(0, .42 - i * .08, .5, '#3f7350', 0, .22 + i * .28, 0, { seg: 7, v: .18 }); }
                else { cyl(.05, .08, .55, TIMBER, 0, 0, 0); ball(.38, '#6f9f4a', 0, .82, 0, { v: .15 }); ball(.27, '#82b058', .2, .66, .12, { v: .15 }); ball(.25, '#5f8f45', -.2, .7, -.08, { v: .15 }); }
            },
            rock() { ball(.3, '#9b948a', 0, .14, 0, { det: 0, sy: .8, v: .2 }); ball(.18, '#8a8479', .27, .06, .12, { det: 0, v: .2 }); },
            crag() {
                cyl(.04, .52, 1.6, '#8c877c', 0, -.05, 0, { seg: 5, v: .14 }); cyl(.03, .36, 1, '#7d786e', .34, -.05, .18, { seg: 5, v: .14 }); cyl(.03, .3, .7, '#98928a', -.3, -.05, -.16, { seg: 4, v: .14 });
            },
            cactus() {
                const G = '#5f8f56'; cyl(.1, .11, .85, G, 0, 0, 0, { seg: 7 }); ball(.1, G, 0, .85, 0);
                for (const [s, y] of [[1, .35], [-1, .5]]) { cyl(.055, .055, .2, G, s * .16, y, 0, { rz: Math.PI / 2, mid: 1, seg: 6 }); cyl(.055, .055, .26, G, s * .25, y - .03, 0, { seg: 6 }); }
                ball(.045, '#e8909a', 0, .95, 0, { det: 0 });
            },
            deadTree() { cyl(.04, .09, .75, '#6a5a4c', 0, 0, 0, { seg: 5 }); for (const [r, y, h] of [[.7, .6, .5], [-.8, .5, .45], [.15, .7, .4]]) cyl(.012, .035, h, '#6a5a4c', 0, y, 0, { rz: r, ry: y * 9, seg: 4 }); },
            reeds() { for (let i = 0; i < 6; i++) { const x = (rnd() - .5) * .6, z = (rnd() - .5) * .6, h = .3 + rnd() * .2; cyl(.008, .014, h, '#8a9455', x, 0, z, { seg: 3, rz: (rnd() - .5) * .3 }); if (i % 2) cyl(.022, .022, .1, '#7a5538', x, h, z, { seg: 4 }); } },
            field() { box(.96, .03, .96, '#8a6a45', 0, 0, 0, { v: .1 }); for (let i = 0; i < 4; i++) box(.92, .16, .13, '#d8b953', 0, .02, -.36 + i * .24, { v: .22 }); },
            ruin() { for (const [x, z, h] of [[0, 0, .85], [.3, -.2, .4], [-.28, .22, .22]]) { box(.24, .07, .24, '#a39c8d', x, 0, z); cyl(.08, .09, h, '#b7b0a1', x, .05, z, { seg: 7, v: .14 }); } cyl(.08, .08, .5, '#b7b0a1', .1, .08, .34, { rz: Math.PI / 2, mid: 1, seg: 7 }); },
            vent() { cyl(.13, .42, .5, '#4a4140', 0, 0, 0, { seg: 7, v: .16 }); cyl(.11, .11, .03, '#ff7a3a', 0, .49, 0, { seg: 7, b: 'lamp', v: 0 }); for (let i = 0; i < 2; i++) ball(.05, '#ff7a3a', .3 - i * .62, .06, .25 - i * .4, { det: 0, b: 'lamp', v: 0 }); },
            person(coat, hair) {
                cyl(.05, .13, .3, coat, 0, 0, 0); ball(.085, '#f0c9a4', 0, .37, 0); ball(.092, hair, -.012, .4, -.02, { sy: .8 });
            },
            lamp(big) { cyl(.025, .04, .86, '#3b3a3c', 0, 0, 0); lantern(0, .86, 0, big); },
            wall() {
                for (let r = 0; r < 4; r++) for (let i = 0; i < 2; i++) box(.52, .33, .5, STONE, 0, r * .33, -.25 + i * .5, { v: .18 });
                box(.66, .08, 1, '#c3b8a6', 0, 1.32, 0); for (const i of [-.25, .25]) for (const s of [-1, 1]) box(.14, .2, .28, STONE, s * .26, 1.4, i, { v: .12 });
            },
            wallTower() { box(.95, 2, .95, STONE, 0, 0, 0, { v: .1 }); hip(.95, .95, .8, 2.02, RED); place(.48, 0, 0, Math.PI / 2, () => pane(0, 1.3, .16, .3, true)); },
            gate() {
                for (const s of [-1, 1]) { box(1, 2.3, .5, STONE, 0, 0, s * .62, { v: .1 }); place(0, 0, s * .62, 0, () => hip(1, .5, .6, 2.32, RED)); }
                box(.8, .5, .8, STONE, 0, 1.45, 0); for (let i = 0; i < 4; i++) box(.06, .22, .05, '#3b3a3c', .1, 1.25, -.26 + i * .17);
                box(.05, .55, .36, '#3f7f8c', .43, 1.35, 0, { v: 0 });
            },
            bridge(length) {
                const n = 7 + length * 2, half = length / 2 + .32;
                for (let i = 0; i < n; i++) { const t = (i + .5) / n * 2 - 1, y = .34 * (1 - t * t), d = half * 2 / n * 1.12; box(.92, .22, d, '#c3b8a6', 0, y - .1, t * half, { v: .14 }); for (const s of [-1, 1]) box(.11, .26, d, '#a89e8f', s * .45, y + .1, t * half, { v: .14 }); }
                for (const s of [-1, 1]) for (const e of [-1, 1]) { box(.18, .5, .18, STONE, s * .45, 0, e * half); lantern(s * .45, .5, e * half, s > 0 && e > 0); }
            },
            well() {
                cyl(.36, .4, .34, STONE, 0, 0, 0, { seg: 10, v: .15 }); cyl(.27, .27, .02, '#2f8ba3', 0, .335, 0, { seg: 10, b: 'dark', v: 0 });
                for (const s of [-1, 1]) box(.06, .95, .06, TIMBER, 0, 0, s * .34); hip(.4, .7, .34, .95, RED); cyl(.05, .04, .1, '#8a6142', 0, .55, 0); box(.01, .3, .01, '#e9dcc9', 0, .65, 0);
            },
            ship() {
                hull(3, .95, .55, '#8a4f35'); hull(3.04, .99, .12, '#f3e7cf'); box(1.9, .05, .6, '#c39a68', 0, .5, 0); box(.6, .36, .5, '#f2e3c6', -.75, .52, 0); box(.72, .05, .62, '#3f7f8c', -.75, .88, 0); place(-.45, .55, 0, Math.PI / 2, () => pane(0, .08, .16, .14, true));
                cyl(.03, .045, 2.7, TIMBER, .25, .4, 0);
                poly([[.2, 2.95, 0], [-.95, 1.25, .1], [.2, 1.15, 0], [.32, 2.75, 0], [.32, 1.05, 0], [1.42, .85, .12]], '#fbf3e0', { v: 0 }); box(1.2, .04, .04, TIMBER, -.35, 1.12, 0); box(.32, .16, .02, '#cf4434', .1, 3.02, 0); lantern(-1.12, .9, 0);
            },
            boat(color) { hull(1.25, .52, .26, color); for (const x of [-.25, .2]) box(.12, .03, .42, '#c39a68', x, .22, 0); box(1, .025, .03, '#d9b98a', 0, .3, .1, { ry: .3 }); },
        };
    },
});
