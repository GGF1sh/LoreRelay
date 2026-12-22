/* global registerTownKit */

// Style kit: prosperous wuxia river town. Flying eaves, grey brick, vermilion columns.
// Contract: 86f-town-engine.js. Ruins and any scenery not named here come from the fantasy kit.

registerTownKit({
    id: 'china',
    names: { en: 'Chinese', ja: '中華風', 'zh-CN': '中式', 'zh-TW': '中式' },
    themes: ['chinese'],
    shapes({ place, box, cyl, ball, poly, four, hull, rnd, pick, addLamp, addSmoke, addBeam }) {
        const TILE = '#6e917c', RIB = '#3a5246', AMBER = '#e0a04a', AMBER_RIB = '#a56a28', JADE = '#3eae8c', JADE_RIB = '#1d6d56';
        const BRICK = '#8d8880', PLASTER = '#f7f3ea', WARM = '#f0e2cc', VERM = '#d6452c', WOOD = '#4a3428', STONE = '#a39e94', GOLD = '#e2b85c';

        // Glazed hip-gable. Ridge along x. The slope is concave and the corners sweep up.
        function roof(w, d, rise, y, hex, o = {}) {
            const ov = o.ov ?? .28, run = d / 2 + ov, len = w + ov * 1.55, rows = o.rows ?? 5, cols = Math.max(4, Math.round(len * 3.1));
            const lift = o.lift ?? Math.min(.34, rise * .62), rib = o.rib || RIB;
            const hAt = (t, u) => rise * Math.pow(1 - t, 1.45) + lift * Math.pow(u, 2.5) * t * t;
            if (o.wall) poly([[-w / 2, y, -d / 2], [-w / 2, y, d / 2], [-w / 2, y + rise * .72, 0], [w / 2, y, d / 2], [w / 2, y, -d / 2], [w / 2, y + rise * .72, 0]], o.wall);
            for (const s of [1, -1]) for (let r = 0; r < rows; r++) {
                const a = r / rows, b = (r + 1) / rows, dz = run / rows;
                for (let c = 0; c < cols; c++) {
                    const u = Math.abs((c + .5) / cols * 2 - 1), x = -len / 2 + (c + .5) * len / cols;
                    const y0 = hAt(a, u), y1 = hAt(b, u), dy = y0 - y1, L = Math.hypot(dy, dz) * 1.16, rx = s * Math.atan2(dy, dz);
                    const py = y + (y0 + y1) / 2 + .03, pz = s * (a + b) / 2 * run;
                    box(len / cols * .98, .05, L, hex, x, py, pz, { rx, mid: 1, v: .14 });
                    box(.03, .042, L * .96, rib, x, py + .032, pz, { rx, mid: 1, v: .05 });
                    if (r === rows - 1 && o.caps !== false) cyl(.03, .036, .024, hex, x, py, pz + s * L * .4, { rx: s * 1.15, mid: 1, seg: 5, v: 0 });
                }
            }
            box(len, .06, .11, '#f4efe4', 0, y + rise + .02, 0, { v: 0 });
            box(len + .04, .05, .15, hex, 0, y + rise + .08, 0);
            if (o.ornament !== false) {
                ball(.045, GOLD, 0, y + rise + .14, 0, { det: 0, v: 0 });
                for (const s of [-1, 1]) {
                    ball(.06, hex, s * (len / 2 + .01), y + rise + .08, 0, { det: 0, v: 0 });
                    box(.04, .13, .04, VERM, s * (len / 2 + .08), y + rise + .08, 0, { rz: -s * .85, mid: 1, v: 0 });
                    box(.035, .08, .03, GOLD, s * (len / 2 + .13), y + rise + .16, 0, { rz: -s * .35, mid: 1, v: 0 });
                }
            }
            if (o.horns !== false) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
                box(.048, .042, .28, hex, sx * (len / 2), y + lift * .72, sz * (run - .02), { rx: -sz * 1.2, rz: sx * .22, mid: 1, v: .04 });
            }
        }
        // Lower eave of a double roof. Faces +z; corners curl up. four() walks the sides.
        function skirtSide(len, y, hex, rib) {
            const n = Math.max(4, Math.round(len * 2.5)), deep = .48;
            for (let i = 0; i < n; i++) {
                const u = Math.abs((i + .5) / n * 2 - 1), curl = Math.pow(u, 2.4) * .22, x = -len / 2 + (i + .5) * len / n;
                box(len / n * .96, .04, deep, hex, x, y + curl, deep * .32, { rx: .52 - curl * 3.1, mid: 1, v: .12 });
                if (i % 2 === 0) box(.028, .036, deep, rib, x, y + curl + .028, deep * .32, { rx: .52 - curl * 3.1, mid: 1 });
            }
            for (const end of [-1, 1]) box(.042, .04, .18, hex, end * len / 2, y + .2, deep * .7, { rx: -1.12, rz: end * .22, mid: 1 });
        }
        function lattice(x, y, w, h, glow) {
            box(w, h, .035, glow ? '#ffd9a3' : '#e6d8bb', x, y, .02, { b: glow ? 'lit' : 'solid', v: 0 });
            box(w + .06, .035, .045, WOOD, x, y + h / 2, .04); box(w + .06, .035, .045, WOOD, x, y - h / 2, .04);
            box(.035, h + .05, .045, WOOD, x - w / 2, y, .04); box(.035, h + .05, .045, WOOD, x + w / 2, y, .04);
            box(.016, h * .9, .016, '#161310', x, y, .05, { rz: .6, mid: 1 }); box(.016, h * .9, .016, '#161310', x, y, .05, { rz: -.6, mid: 1 });
        }
        function lantern(x, y, z, s = 1, glow) {
            cyl(.04 * s, .046 * s, .02 * s, GOLD, x, y + .15 * s, z, { seg: 6 });
            cyl(.034 * s, .04 * s, .016 * s, GOLD, x, y, z, { seg: 6 });
            ball(.072 * s, '#e23b2b', x, y + .075 * s, z, { sy: 1.45, det: 0, b: 'lamp', v: 0 });
            box(.008 * s, .08 * s, .008 * s, GOLD, x, y - .045 * s, z);
            if (glow) addLamp(x, y + .07 * s, z);
        }
        function banner(x, z, hex, h = 1.02) {
            cyl(.016, .02, h + .22, WOOD, x, 0, z, { seg: 5 });
            box(.045, .05, .045, GOLD, x, h + .1, z);
            box(.035, h, .26, hex, x, h * .42, z, { v: 0 });
            box(.012, h * .4, .012, '#f6f1e6', x + .028, h * .46, z, { v: 0 });
        }
        // Hall: brick base, plaster, red columns, lattice. Front is +x.
        function hall(o) {
            const { w, d, floors = 1, hex = TILE, rib = RIB, plaster = PLASTER, lit = .6, moon = false, double = false, columns = true } = o;
            const fh = .9, h = fh * floors + .06, rise = o.rise ?? .6;
            box(w + .12, .1, d + .12, STONE, 0, 0, 0, { v: .1 });
            box(w, h, d, plaster, 0, 0, 0, { v: .02 });
            box(w + .03, .34, d + .03, BRICK, 0, 0, 0, { v: .1 });
            for (let f = 1; f <= floors; f++) box(w + .05, .05, d + .05, WOOD, 0, f * fh, 0);
            if (columns) {
                const n = Math.max(2, Math.round(d / .75));
                for (let i = 0; i < n; i++) cyl(.042, .048, h, VERM, w / 2 + .03, 0, -d / 2 + (i + .5) * d / n, { seg: 6 });
            }
            for (const x of [-1, 1]) for (const z of [-1, 1]) if (!(columns && x > 0)) box(.07, h, .07, WOOD, x * w / 2, 0, z * d / 2);
            four(w, d, (s, len) => {
                if (s === 1) {
                    for (const side of [-1, 1]) {
                        const px = side * (moon ? .4 : len * .34);
                        box(.055, .46, .016, VERM, px, .4, .05, { v: 0 });
                        box(.01, .2, .01, GOLD, px, .42, .065, { v: 0 });
                    }
                    box(len * .46, .05, .14, STONE, 0, 0, .1, { v: .08 });
                    if (moon) {
                        const glow = rnd() < lit;
                        cyl(.24, .24, .05, glow ? '#ffd7a1' : '#1c1814', 0, .4, .03, { rx: Math.PI / 2, mid: 1, seg: 10, b: glow ? 'lamp' : 'solid', v: 0 });
                        cyl(.29, .29, .04, VERM, 0, .4, .012, { rx: Math.PI / 2, mid: 1, seg: 10 });
                        for (let f = 1; f < floors; f++) lattice(0, f * fh + .46, .4, .32, rnd() < lit);
                        return;
                    }
                }
                const n = Math.max(1, Math.floor(len / .98));
                for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
                    const x = (i + .5) / n * len - len / 2;
                    if (f === 0 && s === 1 && i === Math.floor((n - 1) / 2)) {
                        box(.34, .68, .04, VERM, x, 0, .03);
                        box(.4, .05, .06, WOOD, x, .68, .02);
                        for (const a of [-1, 1]) for (const by of [.28, .55]) box(.03, .03, .016, GOLD, x + a * .09, by, .06, { v: 0 });
                    } else lattice(x, f * fh + .46, .36, f ? .32 : .3, rnd() < lit);
                }
            });
            const draw = () => {
                if (double) {
                    four(w + .2, d + .2, (s, len) => skirtSide(len + .12, h - .02, hex, rib));
                    box(w * .7, .34, d * .7, plaster, 0, h, 0, { v: .02 });
                    roof(w * .68, d * .68, rise * .82, h + .34, hex, { wall: plaster, rib, rows: 4 });
                } else roof(w, d, rise, h, hex, { wall: plaster, rib });
            };
            if (o.ridge === 'z') place(0, 0, 0, Math.PI / 2, draw); else draw();
        }
        function horseHead(x) {
            for (const [zw, y0] of [[1.48, 1.02], [1.12, 1.38], [.78, 1.74], [.48, 2.1]]) {
                box(.15, .3, zw, PLASTER, x, y0, 0, { v: 0 });
                box(.2, .055, zw + .08, '#3a4740', x, y0 + .28, 0);
            }
        }

        return {
            // ---- buildings: front faces +x --------------------------------
            house({ variant: i }) {
                if (i === 2) { // small walled court and a moon gate
                    place(-.4, 0, 0, 0, () => hall({ w: 1.12, d: 1.32, hex: TILE, columns: true }));
                    box(.85, .58, .08, BRICK, .12, 0, .7, { v: .1 }); box(.85, .58, .08, BRICK, .12, 0, -.7, { v: .1 });
                    box(.1, .58, 1.46, PLASTER, .58, 0, 0, { v: 0 }); box(.14, .08, 1.5, BRICK, .58, 0, 0);
                    place(.58, 0, 0, Math.PI / 2, () => {
                        cyl(.2, .2, .06, '#1c1814', 0, .32, .02, { rx: Math.PI / 2, mid: 1, seg: 10, b: 'dark', v: 0 });
                        cyl(.25, .25, .04, VERM, 0, .32, 0, { rx: Math.PI / 2, mid: 1, seg: 10 });
                    });
                    box(.5, .02, .85, STONE, .12, 0, 0, { v: .08 });
                    lantern(.62, .48, .42, .6, false); lantern(.62, .48, -.42, .6, false);
                    return;
                }
                hall({ w: 1.55, d: 1.45, floors: i === 0 ? 1 : 2, plaster: i === 1 ? WARM : PLASTER, moon: i === 3, ridge: i === 1 ? 'z' : 'x', lit: .55 });
            },
            inn() { // two-storey wine house, balcony, lantern string, double eaves
                hall({ w: 2.2, d: 2.1, floors: 2, hex: AMBER, rib: AMBER_RIB, plaster: WARM, double: true, lit: .85, rise: .66 });
                place(1.12, 0, 0, Math.PI / 2, () => {
                    box(1.85, .045, .3, WOOD, 0, 1.0, .14);
                    for (let i = 0; i < 9; i++) box(.028, .18, .028, VERM, -.82 + i * .205, 1.02, .28);
                    box(1.85, .03, .03, VERM, 0, 1.2, .28);
                    box(1.7, .012, .012, '#2a2420', 0, .62, .4);
                    for (let i = 0; i < 4; i++) lantern(-.75 + i * .5, .4, .4, .68, i === 1);
                });
                banner(1.22, -.82, VERM, 1.15);
            },
            shop({ variant: i }) { // tea house and a vertical banner
                const cloth = ['#1f6a58', '#d6452c', '#d8b15a', '#2c4f73'][i];
                hall({ w: 2.3, d: 1.55, floors: 2, hex: i % 2 ? JADE : TILE, rib: i % 2 ? JADE_RIB : RIB, plaster: i === 2 ? WARM : PLASTER, lit: .9 });
                place(1.15, 0, 0, Math.PI / 2, () => skirtSide(1.7, .95, i % 2 ? JADE : TILE, i % 2 ? JADE_RIB : RIB));
                banner(1.28, -.62, cloth, 1.2);
                cyl(.035, .05, .48, WOOD, 1.2, 0, .48, { seg: 4 });
                ball(.08, '#f6f1e8', 1.2, .58, .48, { det: 0, sy: .8 });
                cyl(.02, .028, .05, '#f6f1e8', 1.26, .62, .48, { seg: 4, rz: .7 });
                lantern(1.22, .7, -.15, .7, true);
            },
            market({ stalls }) { // tiled fruit booth, tea umbrella with steamers, cloth-roofed jar seller
                for (const [k, z] of stalls) place(0, 0, z, Math.PI / 2, () => { // front is +z here
                    if (k === 0) {
                        for (const a of [-1, 1]) for (const b of [-1, 1]) cyl(.034, .04, .92, VERM, a * .37, 0, b * .27, { seg: 6 });
                        box(.8, .5, .04, WOOD, 0, .06, -.27); box(.82, .07, .05, VERM, 0, .82, .29); box(.3, .12, .03, '#1f3d36', 0, .74, .33); box(.22, .03, .02, GOLD, 0, .785, .35, { v: 0 });
                        for (let i = 0; i < 6; i++) { // two tiled slopes, corners swept up
                            const u = Math.abs(i - 2.5) / 2.5, curl = u * u * .1, x = -.44 + i * .176;
                            for (const s of [-1, 1]) {
                                box(.17, .04, .46, TILE, x, 1.06 + curl, s * .2, { rx: s * .5, mid: 1, v: .1 });
                                box(.03, .035, .46, RIB, x, 1.09 + curl, s * .2, { rx: s * .5, mid: 1 });
                            }
                        }
                        box(.9, .07, .08, RIB, 0, 1.17, 0); for (const s of [-1, 1]) box(.05, .16, .07, VERM, s * .47, 1.2, 0, { rz: -s * .5 });
                        for (const [y, zz] of [[.2, .3], [.34, .12]]) { box(.76, .06, .22, WOOD, 0, y, zz); for (let i = 0; i < 6; i++) ball(.058, pick(['#e25b4a', '#f0a23c', '#7daf4a', '#f2c14e']), -.3 + i * .12, y + .1, zz, { det: 0 }); }
                        box(.76, .2, .4, '#8a5c3e', 0, 0, .2, { v: .08 });
                        lantern(-.36, .56, .36, .75, true); lantern(.36, .56, .36, .75, false);
                    } else if (k === 1) {
                        cyl(.022, .026, 1.12, WOOD, 0, 0, -.06, { seg: 6 });
                        cyl(.04, .56, .26, '#c8382c', 0, .96, -.06, { seg: 8, v: .03 }); cyl(.57, .57, .035, GOLD, 0, .94, -.06, { seg: 8 });
                        ball(.045, GOLD, 0, 1.26, -.06, { det: 0, v: 0 });
                        box(.78, .3, .36, '#6e4631', 0, 0, .06, { v: .08 }); box(.84, .04, .42, WOOD, 0, .3, .06);
                        for (const [x, n] of [[-.22, 4], [.06, 3]]) { for (let i = 0; i < n; i++) cyl(.12, .125, .065, i % 2 ? '#d9bd8c' : '#ead6b4', x, .34 + i * .068, .06, { seg: 10 }); }
                        for (const x of [.24, .34]) ball(.05, '#f7f1e6', x, .38, .1, { det: 0, sy: .8 });
                        addSmoke(-.22, .7, .06);
                        for (const x of [-.24, .24]) cyl(.075, .085, .15, '#9b6a44', x, 0, .4, { seg: 7 });
                    } else {
                        for (const a of [-1, 1]) for (const b of [-1, 1]) cyl(.022, .026, b > 0 ? .8 : 1, WOOD, a * .38, 0, b * .28, { seg: 5 });
                        box(.86, .03, .72, '#2f5f7a', 0, .91, 0, { rx: .28, mid: 1, v: .03 }); // one plain indigo cloth, weighted at the hem
                        for (let i = 0; i < 5; i++) box(.15, i % 2 ? .1 : .14, .015, i % 2 ? '#d9e2dc' : '#2f5f7a', -.34 + i * .17, i % 2 ? .7 : .66, .35, { v: 0 });
                        box(.76, .16, .5, '#7a5238', 0, 0, .06, { v: .08 }); box(.76, .16, .24, '#8a5c3e', 0, .16, -.08, { v: .08 });
                        for (let i = 0; i < 4; i++) { const h = .13 + (i % 2) * .05; cyl(.05, .075, h, pick([JADE, '#c4794a', '#5b7f9c', '#e8e2d2']), -.27 + i * .18, .32, -.08, { seg: 8 }); cyl(.035, .035, .03, '#a2332a', -.27 + i * .18, .32 + h, -.08, { seg: 6 }); }
                        for (let i = 0; i < 3; i++) cyl(.09, .1, .15, pick(['#6b4a38', '#4d6b62']), -.24 + i * .24, .16, .2, { seg: 8 });
                        place(.42, 0, -.3, -Math.PI / 2, () => banner(0, 0, '#c8382c', .95));
                    }
                });
            },
            warehouse() { // brick granary; stepped horse-head gables face the street
                box(3.2, .1, 1.55, STONE, 0, 0, 0, { v: .1 });
                box(3.05, 1.2, 1.4, PLASTER, 0, .08, 0, { v: .02 });
                box(3.08, .38, 1.44, BRICK, 0, .08, 0, { v: .1 });
                place(0, 0, 0, Math.PI / 2, () => roof(1.15, 2.55, .42, 1.28, TILE, { wall: PLASTER, rows: 4 }));
                horseHead(-1.55); horseHead(1.55);
                box(.38, .66, .05, '#5a3828', 1.6, .12, 0); box(.07, .07, .016, GOLD, 1.64, .42, .1, { v: 0 });
                for (const z of [-1, 1]) place(0, 0, z * .72, z > 0 ? 0 : Math.PI, () => { lattice(-.55, .55, .32, .28, true); lattice(.45, .55, .32, .28, rnd() < .5); });
            },
            workshop() { // brick kiln with a tall flue beside an open, tiled shed
                cyl(.72, .82, .85, BRICK, -.55, 0, 0, { seg: 10, v: .14 }); cyl(.77, .77, .07, '#6f6a62', -.55, .8, 0, { seg: 10 });
                ball(.68, '#9a6a55', -.55, .85, 0, { sy: .62, det: 1, v: .1 });
                cyl(.13, .19, .95, BRICK, -.72, 1.1, 0, { seg: 7, v: .12 }); cyl(.17, .17, .07, '#5c5954', -.72, 2, 0, { seg: 7 });
                box(.2, .5, .52, '#6f6a62', .22, 0, 0); box(.12, .34, .34, '#ff9340', .28, .06, 0, { b: 'lamp', v: 0 });
                addLamp(.55, .4, 0); addSmoke(-.72, 2.15, 0);
                for (const x of [.42, 1.32]) for (const z of [-.78, .78]) cyl(.045, .05, 1, VERM, x, 0, z, { seg: 6 });
                place(.87, 0, 0, Math.PI / 2, () => roof(1.6, .95, .36, 1, TILE, { rows: 3, caps: false, ov: .2 }));
                box(.4, .05, .7, WOOD, 1.05, .36, .4); for (const z of [.12, .68]) box(.34, .36, .05, WOOD, 1.05, 0, z);
                for (let i = 0; i < 3; i++) cyl(.07, .085, .17, [JADE, '#c4794a', '#e8dcc4'][i], 1.05, .41, .18 + i * .22, { seg: 7 });
                for (let i = 0; i < 3; i++) cyl(.13, .16, .3, i === 1 ? JADE : '#b58958', 1.1, 0, -.68 + i * .27, { seg: 7, v: .08 });
            },
            tower({ beacon }) { // tiered pagoda; a beacon lights the finial and sweeps
                box(1.5, .14, 1.5, STONE, 0, 0, 0, { v: .1 });
                for (let i = 0; i < 4; i++) {
                    const s = 1.32 - i * .22, y = .14 + i * .9;
                    box(s * .6, .54, s * .6, i === 0 ? VERM : PLASTER, 0, y, 0, { v: .02 });
                    if (i === 0) for (const a of [-1, 1]) for (const b of [-1, 1]) cyl(.04, .045, .54, VERM, a * s * .26, y, b * s * .26, { seg: 5 });
                    place(s * .3, y, 0, Math.PI / 2, () => (i === 0
                        ? box(.2, .36, .035, '#f4efe4', 0, .08, .02)
                        : lattice(0, .26, .18, .22, Boolean(beacon) || i === 3)));
                    roof(s, s, .3, y + .54, i < 2 ? AMBER : TILE, { rib: i < 2 ? AMBER_RIB : RIB, rows: 3, caps: false, wall: i === 0 ? VERM : PLASTER });
                }
                const top = .14 + 4 * .9 + .15;
                cyl(.025, .035, .32, GOLD, 0, top, 0, { seg: 5 });
                ball(.055, GOLD, 0, top + .34, 0, { det: 0, v: 0 });
                if (beacon) { ball(.11, '#ffe2a8', 0, top + .12, 0, { det: 0, b: 'lamp', v: 0 }); addBeam(0, top + .2, 0); }
            },
            shrine() { // hall on a terrace, incense, and a paifang (a roofed gate, not a torii)
                box(2.55, .12, 2.35, STONE, -.2, 0, 0, { v: .1 });
                box(2.15, .1, 1.95, '#b1ab9f', -.25, .12, 0, { v: .08 });
                place(-.5, .22, 0, 0, () => hall({ w: 1.65, d: 1.5, hex: JADE, rib: JADE_RIB, double: true, lit: .8, rise: .58 }));
                place(.45, .22, 0, 0, () => {
                    for (const [x, z] of [[-.1, 0], [.08, .1], [.08, -.1]]) cyl(.04, .045, .14, '#8d6b3c', x, 0, z, { seg: 5 });
                    cyl(.14, .1, .16, '#c4a15a', 0, .12, 0, { seg: 8 });
                    cyl(.08, .12, .06, '#d4b56a', 0, .26, 0, { seg: 8 });
                    addSmoke(0, .4, 0);
                });
                place(1.2, 0, 0, Math.PI / 2, () => {
                    for (const x of [-.82, -.28, .28, .82]) { cyl(.045, .05, 1.4, VERM, x, 0, 0, { seg: 6 }); box(.1, .08, .1, STONE, x, 0, 0); }
                    box(1.85, .07, .1, VERM, 0, 1.05, 0); box(1.95, .07, .12, VERM, 0, 1.22, 0);
                    box(.5, .28, .045, '#f7f1e4', 0, .82, .04, { v: 0 });
                    box(.09, .09, .016, VERM, 0, .82, .075, { rz: .78, mid: 1, v: 0 });
                    roof(1.9, .48, .3, 1.32, AMBER, { rib: AMBER_RIB, rows: 3 });
                    lantern(-.55, .7, .16, .65, true); lantern(.55, .7, .16, .65, false);
                });
            },
            clinic() { // apothecary, drying rack, gourd sign
                hall({ w: 1.55, d: 1.45, moon: true, lit: 1 });
                for (const z of [-.32, .32]) cyl(.014, .016, .85, WOOD, 1.02, 0, z, { seg: 4 });
                box(.02, .02, .72, WOOD, 1.02, .82, 0);
                for (let i = 0; i < 4; i++) ball(.045, pick(['#c45a48', '#d8c07a', '#6a8f4a']), 1.02, .7, -.24 + i * .16, { det: 0, sy: 1.35 });
                cyl(.012, .016, 1.1, WOOD, 1.15, 0, .55, { seg: 4 });
                ball(.07, '#e0b15a', 1.15, .95, .55, { det: 0, sy: 1.15 });
                ball(.05, '#f0c878', 1.15, 1.12, .55, { det: 0, sy: 1.1 });
            },
            barracks() { // guard hall, plain banners, spear rack
                hall({ w: 2.35, d: 1.55, hex: '#5d6e62', rib: '#3a4740', plaster: '#e4e0d6', lit: .45 });
                banner(1.28, -.58, VERM, .95); banner(1.28, .58, '#1e3a5c', .95);
                for (const z of [-.28, -.16, -.04, .08]) cyl(.012, .012, 1.1, '#6b5038', 1.18, .05, z, { rz: .08, seg: 4 });
                box(.04, .04, .48, WOOD, 1.12, .62, -.1);
                lantern(1.15, .55, 0, .65, true);
            },

            // ---- scenery --------------------------------------------------
            tree(pine) {
                if (pine) {
                    if (rnd() < .65) { // twisted pine, flat pads of needles
                        cyl(.055, .1, .55, '#5c4030', 0, 0, 0, { rz: .22, seg: 6 }); cyl(.04, .058, .6, '#5c4030', -.11, .48, 0, { rz: -.32, seg: 6 });
                        for (const [x, y, z, r, c] of [[.3, .7, .06, .34, '#2f6b46'], [-.36, .82, -.05, .33, '#3c7c52'], [.08, 1.18, .02, .36, '#35734b'], [-.05, .96, .26, .27, '#275c3c']]) ball(r, c, x, y, z, { sy: .36, v: .12 });
                    } else { // bamboo clump
                        for (let i = 0; i < 6; i++) {
                            const a = (rnd() - .5) * .42, b = (rnd() - .5) * .42, h = .95 + rnd() * .42;
                            cyl(.02, .028, h, '#8aa354', a, 0, b, { rz: (rnd() - .5) * .12, seg: 5 });
                            for (let k = 0; k < 3; k++) ball(.15 - k * .02, pick(['#8fb85a', '#7da84e', '#a5c76c']), a + (rnd() - .5) * .16, h * (.58 + k * .19), b + (rnd() - .5) * .16, { det: 0, sy: .5, v: .15 });
                        }
                    }
                    return;
                }
                const k = rnd();
                if (k < .4) { // willow: a dome with hanging strands
                    cyl(.06, .1, .7, '#5a4034', 0, 0, 0, { rz: .06, seg: 6 });
                    for (const [x, y, z, r] of [[0, 1.02, 0, .38], [.24, .9, .1, .27], [-.24, .9, -.08, .28], [.02, .88, -.25, .25]]) ball(r, pick(['#86ad4e', '#94ba5a', '#7aa348']), x, y, z, { sy: .7, v: .1 });
                    for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2 + rnd() * .3, r = .4 + rnd() * .1, L = .42 + rnd() * .28; box(.07, L, .035, pick(['#94ba5a', '#a3c668', '#86ad4e']), Math.cos(a) * r, .92 - L, Math.sin(a) * r, { ry: -a, v: .08 }); }
                } else { // plum in blossom, or a ginkgo in autumn gold
                    const plum = k < .72, colors = plum ? ['#e58ba4', '#f0a9ba', '#d9708f'] : ['#e2b84a', '#efcb5e', '#d7a63c'];
                    cyl(.05, .085, .58, plum ? '#4a302c' : '#6b4c36', 0, 0, 0, { seg: 6 });
                    for (const r of [-.55, .55]) cyl(.025, .04, .4, plum ? '#4a302c' : '#6b4c36', 0, .48, 0, { rz: r, seg: 5 });
                    for (const [x, y, z, r] of plum ? [[0, 1, 0, .34], [.28, .82, .12, .26], [-.29, .86, -.06, .27], [.03, .8, -.27, .23]] : [[0, .82, 0, .37], [.2, .74, .16, .26], [-.2, .74, -.14, .27], [0, 1.16, 0, .27]]) ball(r, pick(colors), x, y, z, { sy: .88, v: .1 });
                    for (let i = 0; i < 6; i++) box(.05, .012, .05, colors[i % 3], (rnd() - .5) * 1.1, .005, (rnd() - .5) * 1.1, { ry: rnd() * 3 });
                }
            },
            field() { // flooded plot with a lotus pad; stays under TOWN_PLANT_HEIGHT.field
                box(.96, .045, .96, '#8a7348', 0, 0, 0, { v: .08 });
                box(.78, .018, .78, '#3e8f86', 0, .04, 0, { b: 'dark', v: .04 });
                for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) cyl(.012, .026, .1, '#8fbf58', -.24 + k * .24, .045, -.24 + i * .24, { seg: 3, v: .12 });
                cyl(.06, .06, .012, '#3d8f4e', .2, .05, -.16, { rx: .45, mid: 1, seg: 6 });
            },
            person(coat, hair) {
                cyl(.12, .16, .36, coat, 0, 0, 0, { seg: 8 });
                box(.16, .03, .035, '#f3e6c8', 0, .2, .06, { v: 0 });
                ball(.075, '#f0c9a0', 0, .44, .02, { det: 0 });
                ball(.08, hair, 0, .49, -.01, { det: 0, sy: .7 });
                ball(.032, hair, 0, .57, 0, { det: 0 });
            },
            lamp(big) {
                if (big) {
                    box(.16, .08, .16, STONE, 0, 0, 0, { v: .1 });
                    cyl(.028, .034, 1.02, VERM, 0, .08, 0, { seg: 6 });
                    box(.32, .028, .028, WOOD, 0, 1.08, 0);
                    lantern(0, .78, .14, .95, true);
                    for (const s of [-1, 1]) box(.04, .035, .12, TILE, s * .14, 1.12, 0, { rz: -s * .65, mid: 1 });
                    return;
                }
                cyl(.11, .13, .14, STONE, 0, 0, 0, { seg: 6, v: .1 });
                cyl(.018, .022, .5, WOOD, 0, .14, 0, { seg: 4 });
                box(.42, .022, .022, WOOD, 0, .64, 0);
                lantern(-.14, .38, 0, .58, false); lantern(.14, .38, 0, .58, false);
            },
            wall() {
                box(.48, .92, 1, BRICK, 0, 0, 0, { v: .12 });
                box(.54, .06, 1.02, '#5c5954', 0, .92, 0);
                for (const z of [-.33, 0, .33]) box(.54, .18, .2, BRICK, 0, .98, z, { v: .08 });
            },
            wallTower() {
                box(1.02, 1.35, 1.02, BRICK, 0, 0, 0, { v: .1 });
                for (const a of [-1, 1]) for (const b of [-1, 1]) box(.2, .18, .2, BRICK, a * .36, 1.35, b * .36);
                box(.62, .4, .62, PLASTER, 0, 1.45, 0);
                roof(.78, .78, .32, 1.85, TILE, { rows: 3, caps: false });
            },
            gate() { // brick city gate, passage along x, pavilion on top
                for (const s of [-1, 1]) {
                    box(.58, 1.45, .4, BRICK, 0, 0, s * .58, { v: .12 });
                    box(.62, .16, .16, BRICK, 0, 1.45, s * .68); box(.62, .16, .16, BRICK, 0, 1.45, s * .48);
                }
                for (const x of [-1, 1]) for (let i = 0; i < 5; i++) {
                    const a = Math.PI * i / 4;
                    box(.1, .09, .09, '#5c5854', x * .26, .7 + Math.sin(a) * .32, Math.cos(a) * .32);
                }
                box(.7, .32, 1.45, BRICK, 0, 1.28, 0, { v: .08 });
                box(.85, .42, 1.35, PLASTER, 0, 1.58, 0);
                four(.7, 1.15, () => lattice(0, 1.72, .28, .22, true));
                four(1.05, 1.5, (s, len) => skirtSide(len, 1.58, AMBER, AMBER_RIB));
                place(0, 0, 0, Math.PI / 2, () => roof(1.4, .85, .36, 2.02, AMBER, { rib: AMBER_RIB, rows: 3, wall: PLASTER }));
                lantern(-.32, 1.05, .36, .6, true); lantern(.32, 1.05, .36, .6, false);
            },
            bridge(length) { // steep stone moon bridge along z
                const n = 8 + length * 2, half = length / 2 + .32, rise = Math.min(.9, half * .85);
                for (let i = 0; i < n; i++) {
                    const t = (i + .5) / n * 2 - 1, y = rise * (1 - t * t), d = half * 2 / n * 1.16, rx = Math.atan2(2 * rise * t, half);
                    box(.72, .08, d, STONE, 0, y, t * half, { rx, mid: 1, v: .12 });
                    for (const s of [-1, 1]) box(.07, .1, d, '#8e8980', s * .36, y + .08, t * half, { rx, mid: 1, v: .08 });
                }
                for (const e of [-1, 1]) box(.84, .16, .16, STONE, 0, 0, e * half, { v: .1 });
                addLamp(0, rise + .15, 0);
            },
            well() {
                cyl(.38, .42, .26, STONE, 0, 0, 0, { seg: 8, v: .12 });
                cyl(.26, .26, .02, '#2c8f9a', 0, .25, 0, { seg: 8, b: 'dark', v: 0 });
                for (const s of [-1, 1]) cyl(.032, .036, .66, VERM, s * .32, 0, 0, { seg: 6 });
                box(.74, .045, .07, VERM, 0, .66, 0);
                roof(.62, .5, .24, .72, TILE, { rows: 3, caps: false });
            },
            ship() { // junk: high stern, two battened sails
                hull(2.85, 1.02, .44, '#6e4e34'); hull(2.9, 1.08, .08, '#3a2a22');
                box(.78, .34, .72, '#7a5340', -.9, .4, 0);
                place(-.9, 0, 0, 0, () => roof(.72, .66, .22, .74, TILE, { rows: 3, caps: false, horns: true }));
                cyl(.025, .034, 2.05, WOOD, .15, .38, 0, { seg: 5 });
                box(.03, 1.35, 1.1, '#f3ecda', .22, .78, 0, { v: 0 });
                for (let i = 0; i < 5; i++) box(.045, .028, 1.16, '#3a2a22', .24, .28 + i * .26, 0);
                cyl(.018, .024, 1.35, WOOD, -.4, .4, 0, { seg: 5 });
                box(.025, .85, .62, '#efe4cc', -.32, .85, 0, { v: 0 });
                for (let i = 0; i < 4; i++) box(.04, .022, .68, '#3a2a22', -.3, .52 + i * .2, 0);
                poly([[.15, 2.4, 0], [.15, 2.18, 0], [.42, 2.26, 0]], VERM, { v: 0 });
                lantern(-1.25, .62, 0, .6, false);
            },
            boat(color) {
                hull(1.35, .55, .2, color);
                box(.8, .02, .36, '#d9c4a0', -.05, .18, 0);
                for (const x of [-.22, .18]) for (const z of [-.14, .14]) cyl(.012, .014, .28, WOOD, x, .18, z, { seg: 4 });
                box(.55, .02, .4, '#f0e2c4', -.02, .46, 0);
                box(.48, .018, .035, WOOD, .42, .22, .16, { rz: -.45, ry: .35 });
            },
        };
    },
});
