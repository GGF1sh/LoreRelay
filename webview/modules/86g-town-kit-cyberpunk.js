/* global registerTownKit */

// Style kit: rain-dark neon district. Stacked concrete and metal, light as trim.
// Contract: 86f-town-engine.js. Cactus, reeds and vents stay with the fantasy kit.
// Drawn around the origin, on y = 0, front toward +x. Bold parts only: the camera sits far away.

registerTownKit({
    id: 'cyberpunk',
    names: { en: 'Cyberpunk', ja: 'サイバーパンク', 'zh-CN': '赛博朋克', 'zh-TW': '賽博龐克' },
    themes: ['cyberpunk'],
    // Overcast dusk, lifted so dark concrete still reads; night drops into violet with a teal horizon.
    light: {
        day: { dir: [0.24, 0.96, 0.4], sun: '#d8e3f0', sunPower: 2.5, up: '#d0dae8', down: '#7c8794', skyPower: 1.08, exposure: 0.76, top: '#74849c', bottom: '#e0d4dc', glow: 0 },
        night: { dir: [-0.3, 0.75, 0.42], sun: '#a08cff', sunPower: 0.85, up: '#6a4bc0', down: '#1f6f80', skyPower: 1.25, exposure: 1, top: '#1a0d33', bottom: '#27596a', glow: 1 },
    },
    ground: { tint: '#2a3040', mix: 0.86, paving: '#4a5568' },
    shapes({ place, box, cyl, ball, four, hull, rnd, pick, addLamp, addSmoke, addBeam }) {
        const CONC = '#4e5966', CONC2 = '#3a4450', INK = '#14181e', STEEL = '#9aa6b2', PALE = '#d5dde6';
        const GLASS = '#c5d6e4', WARM = '#ffe3bc';
        const MAG = '#ff2bd6', CYAN = '#22e8ff', ACID = '#d6ff2b';
        const RED = '#b8432f', TEAL = '#2f6f78', SAND = '#c4a15a', OLIVE = '#4e6a52';

        const glow = (w, h, d, hex, x, y, z, o) => box(w, h, d, hex, x, y, z, { ...o, b: 'neon', v: 0 });
        // Pane on a face whose outside is ±x (s = 1) or, via paneZ, ±z. Pale glass by day, warm when lit.
        function paneX(x, y, z, w, h, on, s) {
            box(.07, h + .08, w + .08, INK, x, y, z);
            box(.04, h, w, on ? WARM : GLASS, x + s * .03, y, z, { b: on ? 'lit' : 'solid', v: 0 });
            if (w > .24) box(.028, h, .035, INK, x + s * .05, y, z);
        }
        function paneZ(x, y, z, w, h, on, s) {
            box(w + .08, h + .08, .07, INK, x, y, z);
            box(w, h, .04, on ? WARM : GLASS, x, y, z + s * .03, { b: on ? 'lit' : 'solid', v: 0 });
            if (w > .24) box(.035, h, .028, INK, x, y, z + s * .05);
        }
        /** Rows of small windows on the outer faces of a w by d block centred on (x, z), about two in three lit. */
        function windows(w, d, y0, y1, x = 0, z = 0, sides = [0, 2, 3]) {
            place(x, 0, z, 0, () => four(w, d, (s, len) => {
                if (!sides.includes(s)) return;
                const n = Math.max(2, Math.floor(len / .34));
                for (let y = y0; y < y1; y += .32) for (let i = 0; i < n; i++) {
                    const on = rnd() < .62, hue = rnd();
                    box(.17, .15, .04, on ? (hue < .7 ? WARM : hue < .88 ? '#9ff3ff' : '#ff9be9') : '#6d7f90', (i + .5) / n * len - len / 2, y, .01, { b: on ? (hue < .7 ? 'lit' : 'neon') : 'solid', v: 0 });
                }
            }));
        }
        /** Glowing outline of a roof edge. */
        const rim = (w, d, y, hex, x = 0, z = 0) => { for (const s of [-1, 1]) { glow(w, .05, .05, hex, x, y, z + s * d / 2); glow(.05, .05, d, hex, x + s * w / 2, y, z); } };
        function doorX(x, y, z, w, h) {
            box(.08, h + .06, w + .1, INK, x, y, z);
            box(.05, h, w, '#2a3138', x + .03, y, z);
            glow(.04, .07, .07, CYAN, x + .06, y + h * .48, z + w * .28);
        }
        // Shipping container: band and corner castings, so the stack reads without fine ribs.
        function container(w, h, d, hex, x, y, z) {
            box(w, h, d, hex, x, y, z, { v: .08 });
            box(w + .05, .07, d + .05, STEEL, x, y + h * .62, z);
            const k = .11;
            for (const a of [-1, 1]) for (const b of [-1, 1]) {
                box(k, .09, k, PALE, x + a * (w / 2 - k / 2), y, z + b * (d / 2 - k / 2));
                box(k, .09, k, PALE, x + a * (w / 2 - k / 2), y + h - .09, z + b * (d / 2 - k / 2));
            }
        }
        function ac(x, y, z, ry) {
            place(x, y, z, ry, () => {
                box(.34, .2, .18, PALE, 0, 0, 0);
                box(.26, .035, .02, INK, 0, .05, .09);
                box(.26, .035, .02, INK, 0, .11, .09);
            });
        }
        function tank(x, y, z) {
            cyl(.16, .18, .28, STEEL, x, y, z, { seg: 8 });
            cyl(.13, .13, .04, '#6a737c', x, y + .26, z, { seg: 6 });
        }
        function mast(x, y, z, h) {
            cyl(.045, .05, h, PALE, x, y, z, { seg: 5 });
            box(.18, .035, .06, INK, x, y + h * .55, z);
            ball(.065, MAG, x, y + h, z, { det: 0, b: 'neon', v: 0 });
        }
        function pod(x, y, z) {
            const on = rnd() < .7;
            cyl(.15, .15, .2, INK, x, y, z, { rz: Math.PI / 2, mid: 1, seg: 6 });
            cyl(.175, .175, .045, on ? CYAN : '#3d4c5c', x + .09, y, z, { rz: Math.PI / 2, mid: 1, seg: 6, b: on ? 'neon' : 'solid', v: 0 });
            box(.04, .14, .14, on ? WARM : GLASS, x + .1, y, z, { mid: 1, b: on ? 'lit' : 'solid', v: 0 });
        }
        // Robot arm standing on the floor; each segment overlaps the one before it.
        function robotArm(x, z) {
            cyl(.18, .22, .12, INK, x, 0, z, { seg: 8 });
            box(.18, .58, .18, PALE, x, .1, z);
            cyl(.1, .1, .18, '#6a737c', x, .62, z, { rz: Math.PI / 2, mid: 1, seg: 6 });
            box(.5, .14, .14, STEEL, x + .16, .6, z, { mid: 1 });
            glow(.1, .1, .16, MAG, x + .4, .54, z, { mid: 1 });
            box(.07, .18, .045, INK, x + .48, .5, .07, { mid: 1 });
            box(.07, .18, .045, INK, x + .48, .5, -.07, { mid: 1 });
        }
        function shutter(x, y, z, w, h, axis) {
            const n = 5;
            if (axis === 'x') {
                box(.07, h, w, '#101418', x, y, z, { b: 'dark', v: 0 });
                for (let i = 0; i < n; i++) box(.045, .06, w * .9, i % 2 ? STEEL : '#5a6570', x + .04, y + .08 + i * (h / 5.6), z);
            } else {
                box(w, h, .07, '#101418', x, y, z, { b: 'dark', v: 0 });
                for (let i = 0; i < n; i++) box(w * .9, .06, .045, i % 2 ? STEEL : '#5a6570', x, y + .08 + i * (h / 5.6), z + .04);
            }
        }

        return {
            // ---- buildings: front faces +x --------------------------------
            house({ variant: i = 0 }) {
                const v = ((i % 4) + 4) % 4;
                box(1.82, .08, 1.74, INK, 0, 0, 0);
                if (v === 2) { // two containers side by side, one stacked on the left
                    container(1.68, .74, .78, RED, 0, .08, -.42);
                    container(1.68, .74, .78, TEAL, 0, .08, .42);
                    container(1.2, .64, .68, SAND, -.12, .82, -.42);
                    cyl(.045, .045, .78, '#6a737c', 0, .78, 0, { rx: Math.PI / 2, mid: 1, seg: 5 });
                    tank(-.12, 1.46, -.42);
                    mast(-.12, 1.74, -.28, .38);
                    doorX(.84, .08, -.55, .26, .46);
                    paneX(.84, .28, -.22, .26, .24, true, 1);
                    paneX(.84, .28, .5, .28, .24, rnd() < .6, 1);
                    paneX(-.72, 1.0, -.42, .28, .22, rnd() < .7, 1);
                    ac(0, .28, .81, 0);
                    glow(.06, 1.35, .06, ACID, .78, .08, .74);
                    return;
                }
                const plans = [
                    [{ w: 1.72, d: 1.58, h: .78, hex: RED }, { w: 1.28, d: 1.18, h: .66, hex: TEAL, x: -.12, z: .12 }],
                    [{ w: 1.74, d: 1.6, h: .58, hex: TEAL }, { w: 1.34, d: 1.2, h: .54, hex: SAND, x: .1, z: -.1 }, { w: 1.0, d: .9, h: .48, hex: RED, x: -.08, z: .08 }],
                    [],
                    [{ w: 1.7, d: 1.55, h: .52, hex: OLIVE }, { w: 1.26, d: 1.12, h: .48, hex: '#5c6770', x: -.14 }, { w: .96, d: .86, h: .44, hex: RED, x: .06, z: -.06 }, { w: .7, d: .62, h: .36, hex: TEAL, x: -.02, z: .04 }],
                ];
                let y = .08;
                let top = plans[v][0];
                plans[v].forEach((layer, n) => {
                    const x = layer.x || 0, z = layer.z || 0;
                    container(layer.w, layer.h, layer.d, layer.hex, x, y, z);
                    paneX(x + layer.w / 2, y + layer.h * .26, z + layer.d * .22, Math.min(.38, layer.d * .32), layer.h * .4, rnd() < .65, 1);
                    if (n === 0) {
                        doorX(x + layer.w / 2, y, z - layer.d * .2, .3, Math.min(.5, layer.h * .68));
                        paneZ(x, y + layer.h * .28, z + layer.d / 2, Math.min(.4, layer.w * .28), layer.h * .38, rnd() < .5, 1);
                        ac(x - layer.w / 2, y + .16, z + .15, -Math.PI / 2);
                    }
                    y += layer.h;
                    top = { x, z, y0: y - layer.h, h: layer.h };
                });
                if (v === 3) mast(top.x, y, top.z, .32);
                else {
                    tank(top.x, y, top.z);
                    if (v === 0) mast(top.x, y + .28, top.z + .12, .34);
                }
                glow(.06, y - .1, .06, [MAG, CYAN, ACID, MAG][v], .78, .08, .68);
                box(.12, 1.1, .34, INK, .92, .7, -.6); glow(.06, .94, .22, [CYAN, MAG, CYAN, ACID][v], .97, .78, -.6);
                box(.24, .24, .24, CONC2, .35, 0, .84);
            },
            inn() { // capsule hotel: a dark block punched with round pods
                box(2.7, .1, 2.58, INK, 0, 0, 0);
                box(2.5, 2.22, 2.42, '#3c4a5a', 0, .1, 0, { v: .04 });
                const cols = [-.9, -.3, .3, .9], rows = [1.15, 1.65, 2.08];
                rows.forEach((y, r) => cols.forEach((z) => { if (r === 0 && Math.abs(z) < .5) return; pod(1.25, y, z); }));
                glow(.05, .06, 2.05, CYAN, 1.3, 1.4, 0);
                glow(.05, .06, 2.05, MAG, 1.3, 1.9, 0);
                doorX(1.25, .1, 0, .55, .72);
                box(.46, .07, 1.05, INK, 1.2, .78, 0);
                box(.06, .82, .06, INK, 1.38, 0, .46);
                box(.06, .82, .06, INK, 1.38, 0, -.46);
                addLamp(1.32, .82, 0, CYAN);
                // Fire escape tied into the side wall, landings on posts.
                const ez = -1.24;
                for (const x of [-.55, .22]) box(.06, 1.48, .06, INK, x, 0, ez);
                box(.88, .05, .24, STEEL, -.16, .72, ez);
                box(.88, .05, .24, STEEL, -.16, 1.28, ez);
                for (let i = 0; i < 3; i++) box(.8, .04, .04, '#6a737c', -.16, .86 + i * .14, ez);
                cyl(.05, .06, 2.65, INK, 1.38, 0, -1.12, { seg: 5 });
                box(.1, 1.4, .42, INK, 1.38, .95, -1.12);
                glow(.06, 1.05, .28, MAG, 1.44, 1.08, -1.12);
                cyl(.1, .1, .06, MAG, 1.46, 2.05, -1.12, { rz: Math.PI / 2, mid: 1, seg: 8, b: 'neon', v: 0 });
                box(2.6, .08, 2.52, INK, 0, 2.32, 0);
                glow(2.55, .045, .06, ACID, 0, 2.36, 1.23);
                glow(2.55, .045, .06, ACID, 0, 2.36, -1.23);
                windows(2.5, 2.42, .45, 2.2);
                tank(-.7, 2.4, .55);
                ac(.55, 2.4, -.4, 0);
                cyl(.05, .055, 1.1, '#6a737c', 1.2, .4, 1.22, { seg: 5 });
            },
            shop({ variant: i = 0 }) {
                const noodle = i % 2 === 0;
                box(2.58, .1, 1.76, INK, 0, 0, 0);
                box(2.4, 2.02, 1.6, CONC, 0, .1, 0, { v: .05 });
                windows(2.4, 1.6, .4, 1.1); rim(2.44, 1.64, 2.1, noodle ? MAG : CYAN);
                paneX(1.2, 1.32, -.38, .4, .34, true, 1);
                paneX(1.2, 1.32, .38, .4, .34, rnd() < .8, 1);
                paneZ(-.2, 1.32, .8, .42, .32, rnd() < .6, 1);
                if (noodle) { // counter, neon awning, tall blade on the front corner
                    box(.48, .07, 1.4, INK, 1.16, 1.05, 0);
                    glow(.07, .05, 1.32, MAG, 1.36, 1.02, 0);
                    box(.42, .4, 1.15, CONC2, 1.12, 0, .08);
                    box(.46, .05, 1.18, '#6a737c', 1.12, .4, .08);
                    for (let k = 0; k < 4; k++) cyl(.07, .08, .08, '#f4f1ea', 1.02 + (k % 2) * .08, .45, -.28 + k * .18, { seg: 6 });
                    cyl(.11, .13, .12, RED, 1.22, .45, .32, { seg: 6 });
                    doorX(1.2, .1, -.58, .28, .62);
                    cyl(.05, .06, 2.55, INK, 1.22, 0, .66, { seg: 5 });
                    box(.1, 1.3, .4, INK, 1.22, .85, .66);
                    glow(.06, 1.0, .28, MAG, 1.28, .98, .66);
                    cyl(.1, .1, .06, MAG, 1.3, 1.82, .66, { rz: Math.PI / 2, mid: 1, seg: 8, b: 'neon', v: 0 });
                    cyl(.05, .055, .36, '#6a737c', -.8, 2.12, -.35, { seg: 5 });
                    addSmoke(-.8, 2.5, -.35);
                    addLamp(1.4, 1.15, 0, MAG);
                } else { // glass gadget front and a wide marquee
                    doorX(1.2, .1, -.58, .26, .68);
                    paneX(1.2, .12, .08, .58, .7, true, 1);
                    paneX(1.2, .12, .55, .26, .7, true, 1);
                    for (let k = 0; k < 4; k++) {
                        box(.1, .14, .12, INK, 1.22, .38, -.12 + k * .16);
                        glow(.04, .045, .045, pick([CYAN, MAG, ACID]), 1.28, .46, -.12 + k * .16);
                    }
                    box(.14, .38, 1.3, INK, 1.26, 1.08, 0);
                    glow(.07, .24, 1.12, CYAN, 1.34, 1.14, 0);
                    cyl(.05, .05, .22, PALE, .55, 2.12, .35, { seg: 5 });
                    cyl(.2, .2, .06, STEEL, .55, 2.3, .35, { seg: 8 });
                    mast(-.7, 2.12, -.4, .4);
                    addLamp(1.36, 1.2, 0, CYAN);
                }
            },
            market({ stalls }) { // street stalls along z, each about 0.95 by 0.9 and 1 high
                stalls.map(([k, z]) => [[MAG, CYAN, ACID][k], z, k]).forEach(([hex, z, k]) => {
                    box(.7, .42, .82, CONC2, -.02, 0, z);
                    box(.76, .05, .86, '#6a737c', -.02, .42, z);
                    box(.08, .5, .84, INK, -.36, .42, z);
                    for (const a of [-1, 1]) for (const b of [-1, 1]) box(.07, .98, .07, INK, a * .4, 0, z + b * .4);
                    glow(.92, .08, .94, hex, 0, .94, z);
                    glow(.06, .16, .88, hex, .42, .8, z);
                    box(.36, .08, .46, '#ffd2a8', 0, .88, z, { b: 'lamp', v: 0 });
                    if (k === 0) {
                        for (let i = 0; i < 4; i++) cyl(.07, .08, .08, '#f4f1ea', -.22 + i * .14, .47, z - .06, { seg: 6 });
                        cyl(.1, .12, .12, RED, .18, .47, z + .08, { seg: 6 });
                        addSmoke(.18, .62, z + .08);
                    } else if (k === 1) {
                        for (let i = 0; i < 4; i++) cyl(.06, .065, .16, pick([CYAN, MAG, ACID, '#f4f1ea']), -.22 + i * .15, .47, z, { seg: 5, b: i === 1 ? 'neon' : 'solid', v: 0 });
                        addLamp(.2, 1.0, z, CYAN);
                    } else {
                        for (let i = 0; i < 4; i++) box(.14, .12, .14, i % 2 ? PALE : RED, -.22 + i * .15, .47, z);
                    }
                });
            },
            warehouse() { // long logistics bay: shutters, hazard band, raised cab
                box(3.6, .1, 1.82, INK, 0, 0, 0);
                box(3.42, 1.76, 1.66, CONC, 0, .1, 0, { v: .05 });
                shutter(1.7, .22, 0, 1.15, 1.3, 'x');
                for (const x of [-1.05, .05, 1.1]) shutter(x, .28, .82, .72, 1.15, 'z');
                for (let i = 0; i < 12; i++) box(.26, .12, .05, i % 2 ? ACID : INK, -1.5 + i * .26, .14, .84, { b: i % 2 ? 'neon' : 'solid', v: 0 });
                box(.78, .4, 1.15, CONC2, -1.22, 1.86, 0);
                paneX(-1.61, 1.96, .15, .32, .2, true, -1);
                rim(3.5, 1.74, 1.93, CYAN); windows(3.42, 1.66, 1.5, 1.7);
                tank(.35, 1.86, .35);
                tank(1.05, 1.86, -.3);
                ac(-.4, 1.86, .55, 0);
                box(.1, 1.5, .1, INK, 1.88, 0, .55);
                box(.1, 1.5, .1, INK, 1.88, 0, -.55);
                box(.12, .1, 1.25, STEEL, 1.88, 1.42, 0);
                box(3.5, .08, 1.74, INK, 0, 1.86, 0);
            },
            workshop() { // repair bay as big as the lot, open mouth, arm reaching out
                box(2.58, .1, 1.76, INK, 0, 0, 0);
                box(2.35, 1.62, 1.58, '#4a4038', -.08, .1, 0, { v: .06 });
                box(.12, 1.1, 1.12, '#0c0e12', 1.02, .12, .06, { b: 'dark', v: 0 });
                box(.12, .22, 1.18, STEEL, 1.12, 1.22, .06);
                box(1.1, .08, .1, PALE, .6, 1.42, .06);
                for (let i = 0; i < 5; i++) box(.05, .32, .1, i % 2 ? ACID : INK, 1.14, .7, -.5 + i * .16, { mid: 1, rz: i % 2 ? .5 : -.5, b: i % 2 ? 'neon' : 'solid', v: 0 });
                robotArm(.7, .12);
                box(.35, .05, .5, '#ffb060', .78, .1, .08, { b: 'lamp', v: 0 });
                addLamp(1.0, .85, .35, '#ffb060');
                box(.28, .5, .36, CONC2, .82, 0, -.52);
                cyl(.13, .14, .28, '#3a4450', .95, 0, -.22, { seg: 7 });
                cyl(.13, .14, .28, '#5a6570', 1.05, 0, -.48, { seg: 7 });
                paneZ(-.2, .85, .79, .4, .32, true, 1);
                paneZ(.35, .9, -.79, .36, .28, rnd() < .5, -1);
                cyl(.05, .055, .38, '#6a737c', -.95, 1.72, -.4, { seg: 5 });
                addSmoke(-.95, 2.12, -.4);
                tank(.55, 1.72, .4);
            },
            tower({ beacon }) { // slim set-back spire; a beacon sweeps, otherwise the cap stays lit
                const S = 1.12;
                box(1.74, .5, 1.74, CONC2, 0, 0, 0, { v: .05 });
                paneX(.87, .1, 0, .72, .26, true, 1);
                glow(1.7, .04, .05, CYAN, 0, .46, .86);
                box(S, 1.72, S, '#46525e', 0, .46, 0, { v: .04 });
                box(.74, 1.02, .74, '#526070', 0, 2.14, 0); windows(.74, .74, 2.25, 3, 0, 0, [0, 1, 2, 3]);
                box(.46, .4, .46, INK, 0, 3.12, 0);
                glow(.06, 1.6, .06, CYAN, .54, .52, .54);
                glow(.06, 1.6, .06, MAG, -.54, .52, -.5);
                four(S, S, () => {
                    box(.6, 1.2, .05, '#b7c9d6', 0, .64, 0, { b: 'dark', v: 0 });
                    for (let i = 0; i < 4; i++) box(.6, .04, .025, INK, 0, .78 + i * .26, .03);
                    if (rnd() < .75) box(.18, .2, .03, WARM, -.14, .92, .02, { b: 'lit', v: 0 });
                    if (rnd() < .55) box(.18, .2, .03, WARM, .14, 1.28, .02, { b: 'lit', v: 0 });
                });
                glow(.5, .045, .06, MAG, 0, 3.12, .36);
                glow(.5, .045, .06, MAG, 0, 3.12, -.36);
                glow(.06, .045, .5, CYAN, .36, 3.16, 0);
                glow(.06, .045, .5, CYAN, -.36, 3.16, 0);
                cyl(.045, .05, .52, PALE, 0, 3.48, 0, { seg: 5 });
                ball(.12, beacon ? '#fff1c9' : CYAN, 0, 4.0, 0, { det: 0, b: beacon ? 'lamp' : 'neon', v: 0 });
                if (beacon) addBeam(0, 4.05, 0);
            },
            shrine() { // low dark hall and a frame holding a holographic mark
                box(2.7, .1, 2.55, '#2a313a', -.05, 0, 0, { v: .06 });
                const hx = -.45;
                box(1.7, 1.72, 1.58, '#1a2128', hx, .1, 0, { v: .04 });
                box(1.95, .1, 1.82, '#101418', hx, 1.82, 0);
                glow(1.96, .045, .07, MAG, hx, 1.88, .88);
                glow(1.96, .045, .07, MAG, hx, 1.88, -.88);
                paneX(hx + .85, .4, .32, .2, .55, false, 1);
                box(.05, .5, .08, CYAN, hx + .84, .42, .32, { b: 'neon', v: 0 });
                paneX(hx + .85, .4, -.38, .18, .5, rnd() < .4, 1);
                doorX(hx + .85, .26, 0, .4, .68);
                for (let i = 0; i < 4; i++) box(.32, .1, 1.15, '#3a4450', 1.02 - i * .2, i * .06, 0, { v: .05 });
                const fx = 1.08;
                for (const a of [-1, 1]) box(.14, 2.4, .14, INK, fx, 0, a * .72);
                box(.16, .16, 1.6, INK, fx, 2.4, 0);
                glow(.08, .85, .08, CYAN, fx, 1.55, 0);
                box(.07, .64, .64, CYAN, fx, 1.28, 0, { mid: 1, rx: Math.PI / 4, b: 'neon', v: 0 });
                box(.05, .3, .07, MAG, fx + .04, 1.16, .12, { mid: 1, rx: .55, b: 'neon', v: 0 });
                box(.05, .3, .07, MAG, fx + .04, 1.16, -.12, { mid: 1, rx: -.55, b: 'neon', v: 0 });
                box(.1, .08, 1.5, INK, fx, 1.78, 0);
                box(.72, .08, .08, INK, .7, 1.78, 0);
                mast(fx, 2.56, 0, .32);
                for (const a of [-1, 1]) {
                    cyl(.045, .05, .5, INK, .55, .1, a * .9, { seg: 5 });
                    ball(.07, a > 0 ? CYAN : MAG, .55, .64, a * .9, { det: 0, b: 'neon', v: 0 });
                }
                addLamp(.55, .7, .9, CYAN);
            },
            clinic() { // clean white block, nothing else like it, neon cross on the front
                box(1.76, .1, 1.7, PALE, 0, 0, 0);
                box(1.6, 1.62, 1.52, '#f7fafc', 0, .1, 0, { v: .015 });
                box(1.15, .4, 1.1, '#f7fafc', 0, 1.72, 0, { v: .015 });
                paneX(.8, .12, -.32, .4, .7, true, 1);
                paneX(.8, .12, .4, .36, .7, true, 1);
                paneZ(0, 1.05, .76, .4, .32, true, 1);
                paneZ(0, 1.05, -.76, .4, .32, true, -1);
                glow(.07, .78, .18, '#7dfff2', .84, 1.0, 0);
                glow(.07, .18, .58, '#7dfff2', .84, 1.28, 0);
                box(.32, .07, .78, '#e7eef2', .82, .78, 0);
                box(.05, .82, .05, PALE, .92, 0, .32);
                box(.05, .82, .05, PALE, .92, 0, -.32);
                cyl(.04, .045, .2, PALE, .35, 2.12, 0, { seg: 5 });
            },
            barracks() { // armoured station: glacis, corner turret, slit windows
                box(2.58, .1, 1.76, INK, 0, 0, 0);
                box(1.55, 1.45, 1.5, '#323a44', -.4, .1, -.05, { v: .05 });
                box(.9, .62, 1.35, '#2a323a', .45, .1, -.2, { rz: -.42 });
                box(.72, 2.15, .72, '#2a3038', .72, 0, .46, { v: .05 });
                box(.4, .2, .28, INK, .72, 2.15, .52);
                glow(.14, .08, .06, MAG, .72, 2.2, .64);
                paneX(-.4 + .78, .95, -.05, .55, .12, rnd() < .5, 1);
                paneX(.72 + .36, 1.35, .46, .16, .1, true, 1);
                box(.34, .4, .7, '#3a4450', 1.05, 0, -.55);
                box(.34, .4, .55, '#3a4450', 1.05, 0, .05);
                box(.16, .08, .12, '#ffd2a8', .72, 2.05, .78, { b: 'lamp', v: 0 });
                addLamp(.72, 2.15, .85, '#ffd2a8');
                for (let i = 0; i < 4; i++) box(.05, .22, .08, i % 2 ? ACID : INK, .4, .72, -.42 + i * .14, { mid: 1, rz: i % 2 ? .55 : -.55, b: i % 2 ? 'neon' : 'solid', v: 0 });
                cyl(.05, .055, .3, PALE, .72, 2.35, .46, { seg: 5 });
            },
            ruins() {
                box(1.72, .08, 1.62, '#2c333c', 0, 0, 0, { v: .1 });
                box(.2, 1.35, 1.25, '#4a5560', -.62, 0, .05, { v: .1 });
                box(.7, .48, .16, '#4a5560', -.15, 0, .62, { v: .1 });
                box(.95, .4, .5, RED, .25, 0, -.25, { rz: .22, v: .1 });
                box(1.05, .12, .4, '#5a6570', .1, 0, .15, { rz: -.48, ry: .25 });
                glow(.08, .4, .08, MAG, -.52, .7, .28);
                glow(.7, .07, .16, CYAN, .2, 0, .45, { ry: .35 });
                for (let i = 0; i < 5; i++) ball(.1 + rnd() * .06, i % 2 ? '#3a424c' : '#5a6570', (rnd() - .5) * 1.2, .06, (rnd() - .5) * 1.1, { det: 0, v: .15 });
            },

            // ---- scenery --------------------------------------------------
            tree(pine) {
                cyl(.2, .16, .2, '#2a3038', 0, 0, 0, { seg: 6 });
                if (pine) { // potted synthetic tree: thick trunk, one mass of crowns
                    cyl(.08, .1, .74, '#5c6770', 0, .12, 0, { seg: 6 });
                    ball(.36, '#2f6a55', 0, 1.02, 0, { det: 0, sy: .72 });
                    ball(.3, '#3d8a68', .2, .9, .08, { det: 0, sy: .78 });
                    ball(.28, '#245644', -.18, .88, -.06, { det: 0, sy: .75 });
                    glow(.045, .4, .045, CYAN, .06, .7, .04);
                    return;
                }
                cyl(.07, .09, .78, INK, 0, .12, 0, { seg: 5 });
                // Holo-blossom: violet crowns, glowing rings and a few bright petals.
                for (const [x, y, z, r, c] of [[0, 1.04, 0, .34, '#8a4fd0'], [.22, .86, .1, .27, '#b04fc4'], [-.22, .86, -.08, .27, '#5a55d6']]) ball(r, c, x, y, z, { sy: .78, v: .2 });
                for (const [y, r, c] of [[.66, .3, CYAN], [.98, .4, MAG]]) for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; glow(.05, .035, r * .8, c, Math.cos(a) * r, y, Math.sin(a) * r, { ry: -a }); }
                for (let i = 0; i < 7; i++) { const a = rnd() * 6.28; ball(.045, pick([MAG, CYAN, '#ffd1f4']), Math.cos(a) * .3, .85 + rnd() * .35, Math.sin(a) * .3, { det: 0, b: 'neon', v: 0 }); }
            },
            field() { // hydroponic tray; stays under TOWN_PLANT_HEIGHT.field
                box(.94, .07, .94, '#2a3038', 0, 0, 0);
                box(.8, .045, .8, '#143028', 0, .07, 0);
                for (let i = 0; i < 3; i++) glow(.68, .03, .06, '#39ff88', 0, .115, -.22 + i * .22);
                for (let i = 0; i < 3; i++) ball(.055, '#1f6b45', -.18 + i * .18, .15, .02, { det: 0 });
            },
            person(coat, hair) {
                box(.26, .36, .16, coat, 0, 0, 0);
                box(.12, .16, .08, INK, 0, .12, -.1);
                box(.3, .06, .18, INK, 0, .28, 0);
                ball(.085, '#f0c9a4', 0, .42, .02, { det: 0 });
                ball(.09, hair, 0, .48, -.01, { det: 0, sy: .72 });
                glow(.12, .03, .035, CYAN, 0, .42, .07);
            },
            lamp(big) {
                const hex = pick([MAG, CYAN, ACID]);
                if (big) {
                    box(.24, .08, .24, INK, 0, 0, 0);
                    cyl(.05, .055, 1.15, '#3a424c', 0, .08, 0, { seg: 6 });
                    cyl(.075, .075, .05, hex, 0, .7, 0, { seg: 6, b: 'neon', v: 0 });
                    box(.4, .08, .14, INK, 0, 1.2, 0);
                    glow(.3, .045, .07, hex, 0, 1.16, .05);
                    addLamp(0, 1.22, .1, hex);
                    return;
                }
                cyl(.1, .12, .28, '#2a3038', 0, 0, 0, { seg: 6 });
                cyl(.11, .11, .06, hex, 0, .28, 0, { seg: 6, b: 'neon', v: 0 });
                ball(.07, hex, 0, .4, 0, { det: 0, b: 'neon', v: 0 });
            },
            wall() {
                box(.46, .98, 1, '#3a424c', 0, 0, 0, { v: .08 });
                box(.52, .08, 1.02, INK, 0, .98, 0);
                glow(.08, .045, .94, CYAN, 0, 1.02, 0);
                cyl(.04, .04, .9, '#6a737c', .2, .42, 0, { rx: Math.PI / 2, mid: 1, seg: 5 });
            },
            wallTower() {
                box(.9, 1.55, .9, '#323a44', 0, 0, 0, { v: .06 });
                box(.7, .48, .7, '#3e4854', 0, 1.55, 0);
                box(.46, .22, .3, INK, 0, 2.03, .12);
                glow(.16, .08, .06, MAG, 0, 2.08, .22);
                paneZ(0, 1.15, .45, .5, .1, true, 1);
                cyl(.04, .045, .28, PALE, 0, 2.18, .12, { seg: 4 });
            },
            gate() { // passage along x, piers along z
                for (const a of [-1, 1]) {
                    box(.62, 2.25, .5, '#323a44', 0, 0, a * .64, { v: .06 });
                    box(.38, .32, .34, INK, 0, 1.75, a * .64);
                    glow(.06, .14, .18, a > 0 ? CYAN : MAG, .3, 1.4, a * .64);
                }
                box(.7, .28, 1.78, INK, 0, 2.18, 0);
                glow(.1, .06, 1.55, MAG, 0, 2.42, 0);
                glow(.08, .045, 1.4, CYAN, 0, 2.32, 0);
                box(.1, 1.5, .5, '#5c6772', 0, 0, .3);
                box(.04, .2, .08, ACID, .03, 1.0, .3, { mid: 1, rz: .55, b: 'neon', v: 0 });
                box(.04, .2, .08, ACID, .03, 1.0, .3, { mid: 1, rz: -.55, b: 'neon', v: 0 });
            },
            bridge(length) {
                const half = length / 2, span = length + .3;
                box(.92, .12, span, '#3a4450', 0, .06, 0);
                for (const a of [-1, 1]) {
                    box(.1, .28, span, INK, a * .42, .1, 0);
                    glow(.06, .045, span - .08, a > 0 ? CYAN : MAG, a * .46, .34, 0);
                }
                for (const z of [-half, half]) for (const a of [-1, 1]) box(.12, .2, .14, INK, a * .36, 0, z);
                if (length > 2) for (const a of [-1, 1]) box(.12, .2, .14, INK, a * .36, 0, 0);
                addLamp(.25, .55, half * .35, CYAN);
            },
            well() {
                cyl(.34, .4, .32, '#3a424c', 0, 0, 0, { seg: 8, v: .08 });
                cyl(.22, .22, .04, '#14343c', 0, .3, 0, { seg: 8, b: 'dark', v: 0 });
                cyl(.05, .055, .72, STEEL, .32, 0, 0, { seg: 5 });
                box(.42, .08, .08, STEEL, .1, .66, 0);
                cyl(.07, .09, .1, CYAN, 0, .28, 0, { seg: 6, b: 'neon', v: 0 });
            },
            ship() {
                hull(2.6, .95, .4, '#3a4550');
                glow(1.9, .06, 1.02, CYAN, .05, .2, 0);
                box(.72, .36, .52, INK, -.62, .36, 0);
                box(.08, .16, .28, WARM, -.24, .48, 0, { b: 'lit', v: 0 });
                box(.48, .26, .34, RED, .28, .36, .12);
                box(.44, .22, .3, TEAL, .32, .36, -.14);
                cyl(.04, .045, .42, PALE, -.82, .72, 0, { seg: 4 });
                ball(.06, MAG, -.82, 1.14, 0, { det: 0, b: 'neon', v: 0 });
            },
            boat(color) {
                hull(1.28, .5, .18, color);
                box(.55, .04, .28, INK, -.05, .16, 0);
                box(.14, .1, .16, INK, .4, .12, 0);
                glow(.65, .035, .05, CYAN, -.02, .14, .18);
            },
            rock() {
                box(.44, .26, .32, '#4a525c', 0, 0, 0, { ry: .3, v: .12 });
                box(.24, .16, .2, '#323a44', .1, .2, .04, { ry: -.35 });
                glow(.1, .045, .12, ACID, .02, .34, .06);
            },
            crag() { // sheared slab and a torn light panel, under TOWN_PLANT_HEIGHT.crag
                box(.4, 1.32, .82, '#323a44', 0, 0, 0, { v: .1 });
                box(.3, .9, .48, '#2a3038', .18, 0, .1);
                glow(.07, .5, .36, MAG, .32, .32, .1);
                box(.2, .18, .2, INK, -.04, 1.32, -.08);
            },
            deadTree() {
                cyl(.07, .11, .8, '#3a3836', 0, 0, 0, { seg: 6 });
                cyl(.05, .065, .36, '#3a3836', .02, .58, 0, { rz: -1.02, seg: 5 });
                box(.18, .16, .18, INK, 0, .72, 0);
                glow(.07, .14, .07, MAG, .05, .82, .06);
            },
            ruin() {
                box(.28, .7, .3, '#4a5560', -.08, 0, 0, { v: .1 });
                box(.58, .1, .24, '#5a6570', .16, 0, .08, { rz: -.48 });
                glow(.07, .2, .08, CYAN, -.08, .48, .06);
            },
        };
    },
});
