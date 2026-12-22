/* global registerTownKit */

// Style kit: haunted old-world town. Steep slate, crooked timber, pale stone,
// sickly windows, cold green lamps. Contract: 86f-town-engine.js.

registerTownKit({
    id: 'gothic',
    names: { en: 'Dark fantasy', ja: 'ダークファンタジー', 'zh-CN': '黑暗奇幻', 'zh-TW': '黑暗奇幻' },
    themes: ['gothic', 'horror'],
    ground: { tint: '#454c42', mix: 0.74, paving: '#5e636c' },
    light: {
        day: {
            dir: [0.28, 1, 0.42], sun: '#dfe8ee', sunPower: 1.75, up: '#b9c9d4', down: '#7d8578',
            skyPower: 1.15, exposure: 0.68, top: '#5f717d', bottom: '#b4bfbb', glow: 0,
        },
        night: {
            dir: [-0.38, 0.88, 0.32], sun: '#c9d7f5', sunPower: 0.72, up: '#445a86', down: '#1c2636',
            skyPower: 0.78, exposure: 0.76, top: '#10182c', bottom: '#2a3c5c', glow: 1,
        },
    },
    shapes({ place, box, cyl, ball, poly, four, hull, barrel, crate, rnd, pick, addLamp, addSmoke, addBeam }) {
        const SLATE = '#343c48', SLATE_D = '#232830', STONE = '#8b908c', STONE_D = '#5a605c';
        const TIMBER = '#2c241c', PLASTER = '#d2cebf', IRON = '#1c2026', BONE = '#e4dcc8';
        const YELLOW = '#f1e2a6', GREEN = '#c8ffd8', MOSS = '#314232';

        // Pointed hood in the current wall plane (outward is +z). Centre of the chevron.
        function point(x, y, w, hex) {
            box(w * 0.62, 0.07, 0.07, hex, x - w * 0.16, y, 0.03, { rz: 0.62, mid: 1 });
            box(w * 0.62, 0.07, 0.07, hex, x + w * 0.16, y, 0.03, { rz: -0.62, mid: 1 });
        }
        // Window on the current four() face. y is the bottom of the pane.
        function faceWin(x, y, w, h, on) {
            const pane = on ? YELLOW : pick(['#c5d8e6', '#d5e4d4', '#ddd8c4']);
            box(w + 0.1, h + 0.1, 0.07, STONE_D, x, y - 0.04, 0);
            box(w, h, 0.04, pane, x, y, 0.035, { b: on ? 'lit' : 'dark', v: 0 });
            box(0.04, h, 0.03, IRON, x, y, 0.055);
            point(x, y + h * 0.92, w + 0.12, STONE);
        }
        function faceDoor(x, w, h) {
            box(w + 0.12, h + 0.06, 0.08, STONE_D, x, 0, 0);
            box(w, h, 0.05, '#2a221c', x, 0, 0.03);
            box(0.05, h, 0.03, IRON, x, 0, 0.06);
            box(w * 0.9, 0.05, 0.03, IRON, x, h * 0.46, 0.06);
            box(0.07, 0.07, 0.04, '#8a7a55', x + w * 0.28, h * 0.48, 0.075);
            point(x, h + 0.02, w + 0.16, STONE);
            box(w * 0.5, 0.14, 0.04, YELLOW, x, h + 0.02, 0.055, { b: 'lit', v: 0 });
            box(w + 0.2, 0.07, 0.18, STONE, x, 0, 0.1);
        }
        // Window whose face is +x. y is the bottom.
        function winX(x, y, z, w, h, on) {
            const pane = on ? YELLOW : '#c5d8e6';
            box(0.07, h + 0.1, w + 0.1, STONE_D, x, y - 0.04, z);
            box(0.04, h, w, pane, x + 0.03, y, z, { b: on ? 'lit' : 'dark', v: 0 });
            box(0.03, h, 0.04, IRON, x + 0.05, y, z);
            box(0.06, 0.07, w * 0.6, STONE, x + 0.03, y + h * 0.95, z - w * 0.15, { rx: 0.6, mid: 1 });
            box(0.06, 0.07, w * 0.6, STONE, x + 0.03, y + h * 0.95, z + w * 0.15, { rx: -0.6, mid: 1 });
        }
        // Steep gable. Ridge runs along x; the point faces ±x. y is the wall top.
        function gable(w, d, rise, y, hex, wall) {
            const ov = 0.16, run = d / 2 + ov, a = Math.atan2(rise, run), L = run / Math.cos(a), len = w + ov * 2;
            if (wall) poly([[-w / 2, y, -d / 2], [-w / 2, y, d / 2], [-w / 2, y + rise, 0], [w / 2, y, d / 2], [w / 2, y, -d / 2], [w / 2, y + rise, 0]], wall);
            for (const s of [1, -1]) {
                const t0 = L * 0.32, t1 = L * 0.76;
                box(len, 0.1, L * 0.66, hex, 0, y + rise - Math.sin(a) * t0, s * Math.cos(a) * t0, { rx: s * a, mid: 1, v: 0.06 });
                box(len * 0.98, 0.08, L * 0.5, SLATE_D, 0, y + rise - Math.sin(a) * t1, s * Math.cos(a) * t1, { rx: s * a, mid: 1, v: 0.05 });
                for (const edge of [-1, 1]) box(0.07, 0.08, L, IRON, edge * len / 2, y + rise - Math.sin(a) * (L * 0.5), s * Math.cos(a) * (L * 0.5), { rx: s * a, mid: 1 });
            }
            box(len, 0.08, 0.14, IRON, 0, y + rise, 0);
            const n = Math.max(3, Math.round(len / 0.75));
            for (let i = 0; i < n; i++) box(0.07, 0.16, 0.07, IRON, -len / 2 + (n === 1 ? 0.5 : i / (n - 1)) * len, y + rise, 0);
            box(w + 0.12, 0.06, d + 0.12, TIMBER, 0, y - 0.02, 0);
        }
        function chimney(x, y, z, h) {
            box(0.22, h, 0.22, '#5a524c', x, y, z, { v: 0.08 });
            box(0.3, 0.07, 0.3, '#3a3834', x, y + h, z);
        }
        function skull(x, y, z, s = 1) {
            ball(0.07 * s, BONE, x, y + 0.06 * s, z, { det: 0, sy: 0.85 });
            box(0.03 * s, 0.025 * s, 0.02 * s, '#1a1814', x - 0.025 * s, y + 0.07 * s, z + 0.05 * s);
            box(0.03 * s, 0.025 * s, 0.02 * s, '#1a1814', x + 0.025 * s, y + 0.07 * s, z + 0.05 * s);
            box(0.055 * s, 0.03 * s, 0.04 * s, '#d5cbb8', x, y + 0.02 * s, z + 0.03 * s);
        }
        function candle(x, y, z) {
            cyl(0.03, 0.036, 0.12, '#f3ead0', x, y, z, { seg: 5 });
            ball(0.03, '#ffc56a', x, y + 0.13, z, { det: 0, b: 'lamp', v: 0 });
        }
        function bottle(x, y, z, hex) {
            cyl(0.035, 0.042, 0.12, hex, x, y, z, { seg: 6, b: 'dark', v: 0 });
            cyl(0.016, 0.016, 0.045, hex, x, y + 0.12, z, { seg: 5, b: 'dark', v: 0 });
        }
        function hangHerb(x, y, z) {
            box(0.04, 0.16, 0.04, '#5a4030', x, y - 0.16, z);
            ball(0.08, '#3e5a38', x, y - 0.16, z, { det: 0, sy: 1.15 });
            ball(0.045, '#7a8a48', x + 0.03, y - 0.1, z, { det: 0 });
        }
        function crow(x, y, z, ry = 0) {
            place(x, y, z, ry, () => {
                ball(0.07, '#16181c', 0, 0.06, 0, { det: 0, sy: 0.7 });
                ball(0.042, '#16181c', 0.07, 0.09, 0, { det: 0 });
                box(0.08, 0.03, 0.03, '#2c3036', 0.12, 0.08, 0);
                box(0.1, 0.04, 0.16, '#101216', -0.02, 0.1, 0.02, { rz: 0.4, rx: 0.25 });
                box(0.1, 0.04, 0.16, '#101216', -0.02, 0.1, -0.02, { rz: -0.2, rx: -0.4 });
            });
        }
        function gargoyle(x, y, z, ry = 0) {
            place(x, y, z, ry, () => {
                box(0.2, 0.12, 0.28, '#3a4048', 0, 0, 0.08);
                ball(0.08, '#4a525c', 0, 0.1, 0.2, { det: 0 });
                box(0.16, 0.05, 0.18, '#2e343c', -0.12, 0.14, 0.06, { rz: 0.4, rx: -0.2 });
                box(0.16, 0.05, 0.18, '#2e343c', 0.12, 0.14, 0.06, { rz: -0.4, rx: -0.2 });
                box(0.06, 0.05, 0.12, '#3a4048', 0, 0.07, 0.26);
            });
        }
        function grave(x, z, h, tilt = 0) {
            box(0.08, h, 0.22, '#8d928a', x, 0, z, { rx: tilt });
            box(0.1, 0.06, 0.26, '#6a6e68', x, h * 0.82, z);
        }
        function moss(x, z) { ball(0.11, MOSS, x, 0.04, z, { det: 0, sy: 0.55, v: 0.12 }); }
        // Along local x, posts standing on y. Caller places it.
        function rails(len, y) {
            box(len, 0.05, 0.05, IRON, 0, y + 0.2, 0);
            const n = Math.max(2, Math.round(len / 0.32));
            for (let i = 0; i < n; i++) box(0.05, 0.22, 0.05, IRON, -len / 2 + (i + 0.5) * len / n, y, 0);
        }
        function canopy(w, d, y, rise, hex) {
            const run = d / 2, a = Math.atan2(rise, run), L = run / Math.cos(a), t = L * 0.5;
            for (const s of [1, -1]) box(w, 0.06, L * 1.06, hex, 0, y + rise - Math.sin(a) * t, s * Math.cos(a) * t, { rx: s * a, mid: 1, v: 0.05 });
            box(w * 0.92, 0.05, 0.06, TIMBER, 0, y + rise - 0.02, 0);
        }
        // Crooked timber house. Front is +x. Returns the roof so callers can hang props on it.
        function timberHouse(w, d, floors, o = {}) {
            const base = 0.08, gh = o.gh ?? 0.78, uh = o.uh ?? 0.46, rise = o.rise ?? 0.78;
            const plaster = o.plaster || PLASTER, jetty = floors > 1 ? (o.jetty ?? 0.1) : 0, lean = o.lean || 0;
            const uw = w + jetty, ud = d + (floors > 1 ? 0.06 : 0), ox = jetty * 0.45;
            box(w, base, d, STONE_D, 0, 0, 0, { v: 0.08 });
            box(w - 0.06, gh, d - 0.06, plaster, 0, base, 0, { v: 0.03 });
            for (const x of [-1, 1]) for (const z of [-1, 1]) box(0.08, base + gh, 0.08, TIMBER, x * (w / 2 - 0.02), 0, z * (d / 2 - 0.02));
            four(w - 0.06, d - 0.06, (s, len) => {
                box(len, 0.07, 0.06, TIMBER, 0, base + gh - 0.04, 0.03);
                if (s !== 1 && len > 1.15) {
                    box(0.06, len * 0.4, 0.05, TIMBER, -len * 0.16, base + gh * 0.48, 0.04, { rz: 0.7, mid: 1 });
                    box(0.06, len * 0.4, 0.05, TIMBER, len * 0.16, base + gh * 0.48, 0.04, { rz: -0.7, mid: 1 });
                }
                if (s === 1 && !o.skipFront) {
                    faceDoor(len > 1.3 ? len * 0.12 : 0, Math.min(0.4, len * 0.42), Math.min(0.74, gh - 0.08));
                    if (len > 1.2) faceWin(-len * 0.22, base + 0.32, 0.28, 0.34, true);
                } else if (s % 2 === 0 && len > 0.9) faceWin(0, base + 0.34, Math.min(0.32, len * 0.22), 0.32, rnd() < (o.lit ?? 0.6));
            });
            let roofY = base + gh;
            if (floors > 1) {
                place(ox, 0, lean, 0, () => {
                    box(uw, uh, ud, plaster, 0, roofY, 0, { v: 0.03 });
                    box(uw + 0.08, 0.08, ud + 0.08, TIMBER, 0, roofY - 0.02, 0);
                    four(uw, ud, (s, len) => {
                        if (s % 2 === 0 && len > 0.7) faceWin(0, roofY + 0.08, Math.min(0.26, len * 0.2), Math.min(0.26, uh - 0.12), rnd() < 0.5);
                    });
                });
                const fx = ox + uw / 2;
                for (const z of [-1, 1]) box(0.24, 0.16, 0.1, TIMBER, fx - 0.2, roofY - 0.16, lean + z * ud * 0.28);
                roofY += uh;
            }
            const usedW = floors > 1 ? uw : w, usedD = floors > 1 ? ud : d;
            place(ox, 0, lean, 0, () => gable(usedW, usedD, rise, roofY, o.roof || SLATE, plaster));
            if (o.gableWin !== false) {
                const gw = Math.min(0.24, usedD * 0.2);
                winX(ox + usedW / 2 + 0.03, roofY + rise * 0.36, lean, gw, Math.min(0.3, rise * 0.34), true);
                box(0.07, rise * 0.62, 0.06, TIMBER, ox + usedW / 2 + 0.03, roofY, lean);
            }
            return { ox, oz: lean, w, d, uw: usedW, ud: usedD, roofY, rise, peak: roofY + rise, base, gh };
        }
        function onSlope(info, frac) {
            const run = info.ud / 2 + 0.16;
            return { y: info.roofY + info.rise * (1 - frac) - 0.1, z: info.oz + run * frac, run };
        }
        function beak(x, y, z) {
            box(0.22, 0.06, 0.06, IRON, x - 0.12, y, z);
            ball(0.11, '#e7e1d4', x, y, z, { det: 0 });
            box(0.035, 0.04, 0.03, '#1a1814', x + 0.06, y + 0.03, z - 0.045);
            box(0.035, 0.04, 0.03, '#1a1814', x + 0.06, y + 0.03, z + 0.045);
            cyl(0.03, 0.06, 0.16, '#d8d2c4', x + 0.06, y - 0.02, z, { rz: -0.7, seg: 5 });
        }
        function tankard(x, y, z) {
            box(0.26, 0.06, 0.06, IRON, x - 0.12, y + 0.16, z);
            box(0.05, 0.28, 0.05, IRON, x, y, z);
            box(0.32, 0.38, 0.06, '#6e2430', x, y - 0.16, z);
            cyl(0.07, 0.08, 0.16, BONE, x, y - 0.14, z + 0.05, { seg: 6 });
            box(0.045, 0.1, 0.04, BONE, x + 0.09, y - 0.12, z + 0.05);
        }
        function eyeSign(x, y, z) {
            box(0.24, 0.05, 0.05, IRON, x - 0.1, y, z);
            cyl(0.11, 0.11, 0.045, '#e8e4d8', x, y, z, { rz: -Math.PI / 2, mid: 1, seg: 8 });
            cyl(0.05, 0.05, 0.04, '#1a3044', x + 0.03, y, z, { rz: -Math.PI / 2, mid: 1, seg: 6, b: 'dark', v: 0 });
        }
        function rose(x, y, z, r) {
            cyl(r, r, 0.05, '#e7d7a4', x, y, z, { rz: -Math.PI / 2, mid: 1, seg: 10, b: 'lit', v: 0 });
            cyl(r * 0.46, r * 0.46, 0.04, '#b7d4c8', x + 0.025, y, z, { rz: -Math.PI / 2, mid: 1, seg: 8, b: 'lit', v: 0 });
            for (let i = 0; i < 6; i++) box(0.04, r * 1.85, 0.04, IRON, x + 0.04, y, z, { rx: i * Math.PI / 6, mid: 1 });
            for (let i = 0; i < 8; i++) {
                const a = i / 8 * Math.PI * 2;
                box(0.08, 0.08, 0.08, STONE, x, y + Math.sin(a) * r, z + Math.cos(a) * r);
            }
        }
        // Covered stall, local front +z, about 0.95 wide and 0.9 deep.
        function stall(kind) {
            const cloth = ['#4a3034', '#32363c', '#243028'][kind];
            for (const x of [-1, 1]) for (const z of [-1, 1]) cyl(0.045, 0.05, z > 0 ? 0.98 : 0.9, TIMBER, x * 0.4, 0, z * 0.36, { seg: 5 });
            box(0.9, 0.8, 0.06, cloth, 0, 0, -0.38);
            canopy(0.98, 0.86, 0.9, 0.2, cloth);
            box(0.8, 0.2, 0.05, cloth, 0, 0.7, 0.4);
            box(0.7, 0.36, 0.38, '#4a382c', 0, 0, 0.06);
            box(0.76, 0.05, 0.44, '#5c4636', 0, 0.36, 0.06);
            if (kind === 0) {
                skull(-0.16, 0.41, 0.08, 1); skull(0.14, 0.41, 0.1, 0.85);
                box(0.2, 0.06, 0.06, BONE, 0.02, 0.41, 0);
                skull(0.4, 0.98, 0.36, 0.75);
            } else if (kind === 1) {
                for (const x of [-0.22, -0.07, 0.08, 0.22]) candle(x, 0.41, 0.08);
                addLamp(0, 0.62, 0.12, '#ffd09a');
            } else {
                for (const x of [-0.18, 0.02, 0.22]) hangHerb(x, 1.1, 0.02);
                bottle(-0.16, 0.41, 0.08, '#6a8f62'); bottle(0.12, 0.41, 0.08, '#7a6848');
            }
        }
        function buttress(x, z, s) {
            box(0.26, 0.72, 0.16, STONE_D, x, 0, z + s * 0.06, { v: 0.08 });
            box(0.18, 0.32, 0.14, STONE, x, 0.72, z + s * 0.04);
            box(0.22, 0.08, 0.2, SLATE, x, 0.66, z + s * 0.1, { rx: -s * 0.65, mid: 1 });
        }

        return {
            // ---- buildings: front faces +x --------------------------------
            house({ variant: i }) {
                if (i === 1) { // a pair of narrow crooked houses
                    place(0, 0, -0.46, 0, () => timberHouse(1.66, 0.78, 2, { lean: 0.06, jetty: 0.1, rise: 0.7, gh: 0.74, uh: 0.4, plaster: '#d2cebf' }));
                    place(0.05, 0, 0.46, 0, () => timberHouse(1.58, 0.76, 2, { lean: -0.08, jetty: 0.08, rise: 0.88, gh: 0.7, uh: 0.42, plaster: '#c2bba8', roof: '#3a463c' }));
                    crow(0.15, 2.02, -0.46, 0.6); moss(0.55, -0.8);
                    return;
                }
                const steep = i === 3;
                const info = timberHouse(1.78, 1.76, steep ? 1 : 2, {
                    lean: i === 2 ? -0.1 : 0.08, jetty: steep ? 0 : 0.1,
                    rise: steep ? 1.12 : 0.78, gh: steep ? 0.8 : 0.78,
                    plaster: ['#d2cebf', '#c6c0ae', '#b7b39f', '#cfc6b0'][i],
                    roof: i === 2 ? '#3a463c' : SLATE,
                });
                if (!steep) {
                    const s = onSlope(info, 0.4);
                    chimney(info.ox - 0.15, s.y, s.z, 0.36);
                }
                if (i === 2) {
                    const s = onSlope(info, 0.42);
                    box(0.34, 0.28, 0.26, '#cfc6b0', info.ox, s.y, s.z);
                    place(info.ox, 0, s.z + 0.13, 0, () => faceWin(0, s.y + 0.04, 0.16, 0.18, true));
                    box(0.4, 0.06, 0.34, SLATE, info.ox, s.y + 0.3, s.z, { rx: -0.35, mid: 1 });
                }
                crow(info.ox + 0.22, info.peak - 0.02, info.oz, 0.4);
                if (i === 0) {
                    barrel(0.62, 0.72); moss(0.7, 0.82);
                    for (let k = 0; k < 4; k++) ball(0.1, MOSS, 0.15, 0.18 + k * 0.16, info.d / 2 - 0.02, { det: 0, v: 0.1 });
                }
            },
            inn() { // cross-gabled tavern, porch, hanging tankard
                const info = timberHouse(2.36, 2.52, 2, {
                    skipFront: true, gh: 0.92, uh: 0.7, rise: 0.92, jetty: 0.06, lean: 0.04, plaster: '#cbbfa6', lit: 0.85,
                });
                const fx = info.w / 2, deck = info.base + info.gh;
                place(fx, 0, 0, Math.PI / 2, () => faceDoor(0, 0.42, 0.74));
                box(0.3, 0.07, 1.5, TIMBER, fx + 0.1, deck, 0);
                for (const z of [-0.68, 0.68]) box(0.08, deck, 0.08, TIMBER, fx + 0.22, 0, z);
                place(fx + 0.22, deck + 0.07, 0, Math.PI / 2, () => rails(1.45, 0));
                tankard(fx + 0.22, deck - 0.12, 0.55);
                box(0.04, 0.18, 0.04, IRON, fx + 0.12, deck - 0.18, 0);
                box(0.11, 0.13, 0.11, '#ffd8a0', fx + 0.12, deck - 0.32, 0, { b: 'lamp', v: 0 });
                addLamp(fx + 0.12, deck - 0.26, 0, '#ffc56a');
                place(info.ox, 0, info.oz, Math.PI / 2, () => gable(info.ud * 0.78, info.uw * 0.52, info.rise * 0.8, info.roofY, SLATE, '#cbbfa6'));
                const s = onSlope(info, 0.38);
                chimney(info.ox - 0.4, s.y, s.z, 0.5);
                addSmoke(info.ox - 0.4, s.y + 0.56, s.z);
                barrel(fx + 0.05, 1.05); barrel(fx + 0.16, 1.22);
                crow(info.ox - 0.3, info.peak - 0.02, info.oz, -0.5);
            },
            shop({ variant: i }) { // curiosity shop: a glowing bay and an eye
                const info = timberHouse(2.4, 1.74, 2, {
                    skipFront: true, gableWin: false, gh: 0.9, uh: 0.62, rise: 0.86, jetty: 0.08,
                    lean: i === 2 ? 0.06 : 0, plaster: ['#c8c4b4', '#d0cbb8', '#b7b3a4', '#c2beb0'][i], lit: 0.9,
                });
                const fx = info.w / 2;
                place(fx, 0, 0, Math.PI / 2, () => faceDoor(-0.55, 0.32, 0.7));
                box(0.26, 0.07, 0.96, TIMBER, fx + 0.02, 0.38, -0.1);
                box(0.14, 0.24, 0.1, TIMBER, fx, 0.16, -0.46);
                box(0.14, 0.24, 0.1, TIMBER, fx, 0.16, 0.26);
                box(0.22, 0.5, 0.88, '#e4eee4', fx + 0.12, 0.44, -0.1, { b: 'lit', v: 0 });
                for (const z of [-0.36, -0.1, 0.16]) box(0.24, 0.5, 0.045, TIMBER, fx + 0.14, 0.44, z);
                box(0.3, 0.06, 1.02, SLATE, fx + 0.14, 0.96, -0.1, { rz: -0.22, mid: 1 });
                skull(fx + 0.06, 0.45, -0.28, 0.75);
                bottle(fx + 0.06, 0.45, -0.08, '#7fbf9a');
                bottle(fx + 0.06, 0.45, 0.08, '#8eb4c8');
                bottle(fx + 0.06, 0.45, 0.22, '#c8b060');
                eyeSign(fx + 0.16, 1.25, 0.62);
                addLamp(fx + 0.14, 0.7, -0.1, '#ffd9a0');
                crow(info.ox + 0.25, info.peak - 0.02, info.oz, 0.8);
            },
            market() {
                [[0, -1], [1, 0], [2, 1]].forEach(([kind, z]) => place(0, 0, z, Math.PI / 2, () => stall(kind)));
            },
            warehouse() { // long stone store with buttresses and a low roof
                const w = 3.5, d = 1.58, top = 1.6;
                box(w, 0.1, d, STONE_D, 0, 0, 0, { v: 0.08 });
                box(w - 0.08, 1.5, d - 0.08, '#9a9e98', 0, 0.1, 0, { v: 0.05 });
                box(w, 0.08, d, STONE_D, 0, 1.52, 0);
                gable(w - 0.08, d - 0.08, 0.46, top, SLATE, '#9a9e98');
                for (const s of [-1, 1]) {
                    for (const x of [-1.15, -0.35, 0.45, 1.2]) buttress(x, s * (d / 2 - 0.04), s);
                    place(0, 0, s * (d / 2), s > 0 ? 0 : Math.PI, () => {
                        faceWin(-0.7, 0.95, 0.22, 0.26, true);
                        faceWin(0.55, 0.95, 0.22, 0.26, rnd() < 0.5);
                    });
                }
                place(w / 2, 0, 0, Math.PI / 2, () => {
                    faceDoor(0, 0.55, 0.95);
                    box(0.5, 0.06, 0.03, IRON, 0, 0.38, 0.08);
                    box(0.5, 0.06, 0.03, IRON, 0, 0.72, 0.08);
                });
                crate(1.72, 0.62, 0.32); crate(1.78, 0.28, 0.24); barrel(1.7, -0.55);
                moss(1.5, 0.7);
            },
            workshop({ variant: i }) { // alchemist's shed, or a coffin maker on the odd lots
                const alchemy = i % 2 === 0;
                place(-0.22, 0, 0, 0, () => {
                    box(2.02, 0.1, 1.62, STONE_D, 0, 0, 0, { v: 0.08 });
                    box(1.92, 1.28, 1.5, '#6e6a62', 0, 0.1, 0, { v: 0.05 });
                    box(1.98, 0.08, 1.56, TIMBER, 0, 1.3, 0);
                    for (const x of [-1, 1]) for (const z of [-1, 1]) box(0.08, 1.38, 0.08, TIMBER, x * 0.94, 0, z * 0.72);
                });
                place(-0.22, 0, 0.05, 0, () => gable(1.92, 1.5, 0.62, 1.38, SLATE, '#6e6a62'));
                place(0.74, 0, 0, Math.PI / 2, () => faceDoor(0, 0.4, 0.78));
                place(-0.22, 0, 0.75, 0, () => faceWin(0.15, 0.58, 0.32, 0.3, true));
                cyl(0.12, 0.16, 2.15, '#3a3e42', -0.95, 0, -0.62, { seg: 6, v: 0.08 });
                cyl(0.18, 0.18, 0.08, IRON, -0.95, 2.15, -0.62, { seg: 6 });
                addSmoke(-0.95, 2.28, -0.62);
                if (alchemy) {
                    cyl(0.32, 0.38, 0.5, '#4a4e54', 1.02, 0, 0.05, { seg: 8, v: 0.06 });
                    cyl(0.26, 0.26, 0.1, GREEN, 1.02, 0.48, 0.05, { seg: 8, b: 'neon', v: 0 });
                    ball(0.2, '#5a6458', 1.02, 0.66, 0.05, { det: 0, sy: 0.6 });
                    box(0.5, 0.06, 0.34, TIMBER, 1.02, 0.36, 0.5);
                    box(0.06, 0.36, 0.06, TIMBER, 0.86, 0, 0.38);
                    box(0.06, 0.36, 0.06, TIMBER, 1.18, 0, 0.38);
                    bottle(0.88, 0.42, 0.5, '#7fbf9a'); bottle(1.02, 0.42, 0.55, '#8eb4c8'); bottle(1.16, 0.42, 0.48, '#c8b060');
                } else {
                    for (const [z, lean] of [[-0.45, 0.1], [-0.1, -0.06], [0.28, 0.12]]) {
                        box(0.22, 0.72, 0.16, '#3a2e26', 1.05, 0, z, { rz: lean });
                        box(0.06, 0.06, 0.1, IRON, 1.08, 0.4, z);
                    }
                    box(0.55, 0.06, 0.32, TIMBER, 1.08, 0.34, 0.62);
                    box(0.06, 0.34, 0.06, TIMBER, 0.92, 0, 0.52);
                    box(0.06, 0.34, 0.06, TIMBER, 1.24, 0, 0.52);
                }
                moss(0.7, 0.7);
            },
            tower({ beacon }) { // black spire; the lantern room burns green when it is a beacon
                box(1.72, 0.24, 1.72, '#6a6e72', 0, 0, 0, { v: 0.08 });
                box(1.38, 1.2, 1.38, '#4a5058', 0, 0.24, 0, { v: 0.05 });
                box(1.16, 1.0, 1.16, '#3e444c', 0, 1.44, 0, { v: 0.05 });
                box(0.96, 0.72, 0.96, '#343a42', 0, 2.44, 0, { v: 0.04 });
                box(1.46, 0.08, 1.46, '#9aa098', 0, 1.4, 0);
                box(1.24, 0.08, 1.24, '#9aa098', 0, 2.4, 0);
                box(1.05, 0.08, 1.05, IRON, 0, 2.46, 0);
                box(1.05, 0.08, 1.05, IRON, 0, 3.02, 0);
                box(1.2, 0.1, 1.2, '#2a3036', 0, 3.1, 0);
                for (const a of [-1, 1]) for (const b of [-1, 1]) box(0.16, 0.16, 0.16, '#3e444c', a * 0.46, 3.2, b * 0.46);
                cyl(0.02, 0.36, 1.16, '#161a20', 0, 3.2, 0, { seg: 6 });
                box(0.07, 0.15, 0.07, IRON, 0, 4.36, 0);
                four(1.38, 1.38, (s) => { if (s === 1) faceWin(0, 0.7, 0.2, 0.36, true); else if (s % 2 === 0) faceWin(0, 0.72, 0.16, 0.3, false); });
                four(0.96, 0.96, () => box(0.26, 0.4, 0.05, beacon ? GREEN : '#1a2420', 0, 2.58, 0.03, { b: beacon ? 'neon' : 'dark', v: 0 }));
                place(0.69, 0, 0, Math.PI / 2, () => faceDoor(0, 0.36, 0.7));
                gargoyle(0.42, 3.18, 0.42, 0.8); gargoyle(0.42, 3.18, -0.42, -0.4);
                crow(-0.2, 3.17, 0.15, 1);
                moss(0.7, 0.7);
                if (beacon) { addLamp(0, 2.8, 0, '#8fefb8'); addBeam(0, 3.15, 0); }
            },
            shrine() { // cathedral: nave, transept, rose, and a yard of graves
                const nx = -0.2, top = 1.58;
                box(2.15, 0.1, 2.55, STONE_D, -0.15, 0, 0, { v: 0.08 });
                box(2.05, 1.48, 1.15, '#c8c6bc', nx, 0.1, 0, { v: 0.03 });
                box(1.55, 0.82, 0.36, '#b4b2a8', nx, 0.1, 0.72);
                box(1.55, 0.82, 0.36, '#b4b2a8', nx, 0.1, -0.72);
                box(0.74, 1.48, 2.5, '#c8c6bc', -0.15, 0.1, 0, { v: 0.03 });
                gable(2.05, 1.35, 0.92, top, SLATE, '#c8c6bc');
                place(-0.15, 0, 0, Math.PI / 2, () => gable(2.5, 0.95, 0.7, top, SLATE, '#c8c6bc'));
                box(0.4, 0.42, 0.4, '#d4d2c8', nx + 0.05, 2.2, 0);
                cyl(0.02, 0.18, 0.4, SLATE_D, nx + 0.05, 2.62, 0, { seg: 6 });
                box(0.06, 0.1, 0.06, IRON, nx + 0.05, 3.02, 0);
                rose(0.86, 1.18, 0, 0.26);
                place(0.825, 0, 0, Math.PI / 2, () => faceDoor(0, 0.4, 0.78));
                box(0.55, 0.08, 1.05, STONE, 0.95, 0, 0);
                box(0.4, 0.08, 0.75, STONE, 1.1, 0.08, 0);
                for (const s of [-1, 1]) {
                    buttress(nx - 0.45, s * 0.7, s); buttress(nx + 0.45, s * 0.7, s);
                    place(nx, 0, s * 0.58, s > 0 ? 0 : Math.PI, () => faceWin(0.2, 1.05, 0.18, 0.32, true));
                }
                grave(1.15, -0.55, 0.4, 0.06); grave(1.28, -0.15, 0.32, -0.05); grave(1.18, 0.28, 0.46, 0.04);
                box(0.06, 0.42, 0.06, '#8d928a', 1.32, 0, 0.6); box(0.06, 0.06, 0.2, '#8d928a', 1.32, 0.26, 0.6);
                gargoyle(0.7, 1.58, 0.62, 0.5); gargoyle(0.7, 1.58, -0.62, -0.5);
                crow(nx + 0.3, top + 0.9, 0.1, 0.2);
                moss(0.9, 0.85);
            },
            clinic() { // plague doctor's house: crow steps, beak, green bottles
                const info = timberHouse(1.76, 1.7, 2, {
                    gh: 0.8, uh: 0.44, rise: 0.8, jetty: 0.04, lean: -0.06, plaster: '#b7b49a', lit: 1, roof: '#3a463c',
                });
                const n = 5, half = info.ud / 2;
                for (const s of [-1, 1]) for (let k = 0; k < n; k++) {
                    const t = k / n;
                    box(0.1, info.rise / n + 0.03, half * (1 - t) * 2 + 0.06, STONE_D, info.ox + s * (info.uw / 2 + 0.02), info.roofY + info.rise * t, info.oz);
                }
                beak(info.w / 2 + 0.02, 1.12, -0.48);
                box(0.16, 0.06, 0.42, TIMBER, info.w / 2 + 0.02, 0.48, 0.42);
                bottle(info.w / 2 + 0.04, 0.54, 0.28, '#6fbf86');
                bottle(info.w / 2 + 0.04, 0.54, 0.42, '#8eb4c8');
                bottle(info.w / 2 + 0.04, 0.54, 0.56, '#6fbf86');
                for (const x of [0.15, 0.4]) for (const z of [0.78, 0.98]) box(0.04, 0.26, 0.04, IRON, x, 0, z * (z > 0.9 ? 1 : 1));
                box(0.32, 0.04, 0.04, IRON, 0.28, 0.24, 0.78);
                hangHerb(0.28, 0.26, 0.78);
                crow(info.ox - 0.1, info.peak - 0.02, info.oz, 1.2);
            },
            barracks() { // grim keep: crenellations, no spire
                box(2.55, 0.1, 1.7, STONE_D, 0, 0, 0, { v: 0.08 });
                box(2.4, 1.85, 1.55, '#7e8480', 0, 0.1, 0, { v: 0.05 });
                box(2.5, 0.1, 1.65, '#4a504c', 0, 1.9, 0);
                for (let x = -1.05; x <= 1.05; x += 0.35) for (const z of [-1, 1]) box(0.18, 0.26, 0.16, '#6a706c', x, 2.0, z * 0.72);
                for (const x of [-1, 1]) for (const z of [-1, 1]) {
                    box(0.38, 2.35, 0.38, '#6a706c', x * 1.05, 0, z * 0.62, { v: 0.06 });
                    cyl(0.02, 0.16, 0.26, SLATE_D, x * 1.05, 2.35, z * 0.62, { seg: 6 });
                }
                place(1.2, 0, 0, Math.PI / 2, () => {
                    faceDoor(0, 0.46, 0.8);
                    box(0.16, 0.7, 0.04, '#4a2030', -0.55, 0.55, 0.06);
                    box(0.1, 0.1, 0.03, BONE, -0.55, 0.85, 0.09);
                });
                four(2.4, 1.55, (s, len) => { if (s !== 1 && len > 1) faceWin(0, 1.05, 0.14, 0.32, s === 0); });
                cyl(0.04, 0.045, 1.7, TIMBER, 1.32, 0, -0.55, { seg: 5 });
                box(0.06, 0.55, 0.32, '#3a2428', 1.36, 1.15, -0.55, { v: 0 });
                for (const z of [-0.15, 0.05, 0.25]) box(0.08, 0.9, 0.06, '#5a4636', 1.28, 0, z, { rz: 0.12 });
                box(0.08, 0.06, 0.5, TIMBER, 1.22, 0.55, 0.05);
                moss(1.15, 0.7);
            },
            ruins() {
                box(1.7, 0.08, 1.6, '#5a5e58', 0, 0, 0, { v: 0.15 });
                box(1.45, 1.35, 0.18, '#8a8e86', -0.05, 0, -0.62, { v: 0.12 });
                box(0.18, 0.85, 0.7, '#7a7e76', 0.55, 0, -0.35, { v: 0.12 });
                winX(-0.02, 0.55, -0.5, 0.22, 0.4, true);
                box(0.16, 0.5, 0.16, STONE, 0.15, 0.85, -0.5, { rz: 0.7, mid: 1 });
                box(0.16, 0.5, 0.16, STONE, -0.15, 0.85, -0.5, { rz: -0.7, mid: 1 });
                cyl(0.08, 0.2, 1.15, SLATE, 0.15, 0.16, 0.25, { rz: Math.PI / 2, mid: 1, seg: 6 });
                for (let k = 0; k < 6; k++) ball(0.1 + rnd() * 0.06, '#6a6e68', (rnd() - 0.5) * 1.3, 0.06, (rnd() - 0.5) * 1.1, { det: 0, v: 0.2 });
                grave(-0.45, 0.45, 0.28, 0.1);
                candle(0.35, 0.08, 0.55);
                crow(0.1, 1.32, -0.62, 0.4);
                moss(-0.6, -0.55);
            },

            // ---- scenery --------------------------------------------------
            tree(pine) {
                if (pine) {
                    cyl(0.08, 0.13, 0.36, '#2a221c', 0, 0, 0, { seg: 6 });
                    cyl(0.03, 0.38, 0.48, '#1a2e22', 0, 0.26, 0, { seg: 7, v: 0.08 });
                    cyl(0.02, 0.28, 0.4, '#203628', 0, 0.64, 0, { seg: 7, v: 0.08 });
                    cyl(0, 0.18, 0.36, '#14261c', 0, 0.98, 0, { seg: 6 });
                    return;
                }
                cyl(0.08, 0.13, 0.55, '#2a221c', 0, 0, 0, { seg: 6, rz: 0.08 });
                cyl(0.05, 0.065, 0.42, '#2a221c', 0.02, 0.4, 0, { seg: 5, rz: -0.95 });
                cyl(0.05, 0.06, 0.38, '#2a221c', -0.02, 0.46, 0.02, { seg: 5, rx: 0.85 });
                ball(0.36, '#243028', 0.08, 0.95, 0.02, { det: 1, v: 0.08 });
                ball(0.28, '#1c2a20', -0.26, 0.78, -0.06, { det: 1, v: 0.1 });
                ball(0.26, '#2c4030', 0.22, 0.8, 0.12, { det: 1, v: 0.1 });
                ball(0.18, '#3a4a32', 0.02, 1.18, 0.04, { det: 0, v: 0.08 });
            },
            field() {
                box(0.98, 0.06, 0.98, '#3e4036', 0, 0, 0, { v: 0.08 });
                for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) {
                    ball(0.07, pick(['#3e5a38', '#6a7844', '#2c3828']), -0.28 + k * 0.28, 0.08, -0.26 + i * 0.26, { det: 0, sy: 0.65 });
                }
                cyl(0.04, 0.05, 0.08, BONE, 0.32, 0.06, 0.22, { seg: 5 });
                ball(0.06, BONE, 0.32, 0.13, 0.22, { det: 0, sy: 0.45 });
            },
            rock() {
                ball(0.26, '#4a4e54', 0, 0.1, 0, { det: 0, sy: 0.7, v: 0.15 });
                ball(0.16, '#3a3e44', 0.2, 0.07, 0.08, { det: 0, v: 0.15 });
                ball(0.1, '#5a5e64', -0.16, 0.04, -0.08, { det: 0 });
            },
            crag() {
                cyl(0.06, 0.4, 1.45, '#454a50', 0, -0.08, 0, { seg: 5, rz: 0.07, v: 0.1 });
                cyl(0.05, 0.26, 0.95, '#3a3e44', 0.28, -0.06, 0.1, { seg: 5, rz: -0.12, v: 0.1 });
                cyl(0.04, 0.2, 0.6, '#2e3238', -0.22, -0.05, -0.08, { seg: 4, rz: 0.1, v: 0.1 });
            },
            deadTree() {
                cyl(0.09, 0.14, 0.82, '#2a241e', 0, 0, 0, { seg: 6, rz: 0.04 });
                cyl(0.05, 0.065, 0.4, '#2a241e', 0.02, 0.62, 0, { seg: 5, rz: -1.0 });
                cyl(0.05, 0.06, 0.36, '#322820', -0.02, 0.55, 0.02, { seg: 5, rx: 0.95 });
                cyl(0.04, 0.055, 0.3, '#2a241e', 0.04, 0.7, 0, { seg: 5, rz: -0.25 });
                crow(0.06, 0.78, 0.02, 0.5);
            },
            ruin() {
                box(0.2, 0.72, 0.5, '#7a7e76', -0.08, 0, 0, { v: 0.12 });
                box(0.16, 0.16, 0.16, '#5a5e58', 0.02, 0.72, 0);
                box(0.45, 0.12, 0.18, '#4a4e48', 0.22, 0, 0.16, { ry: 0.4 });
                grave(0.12, -0.28, 0.3, 0.08);
                ball(0.1, MOSS, -0.22, 0.04, 0.12, { det: 0 });
            },
            person(coat, hair) {
                cyl(0.14, 0.19, 0.5, coat, 0, 0, 0, { seg: 7 });
                box(0.26, 0.1, 0.16, coat, 0, 0.42, 0.02);
                ball(0.08, '#e4d2c0', 0, 0.6, 0.04, { det: 0 });
                ball(0.1, hair, 0, 0.64, -0.02, { det: 0, sy: 0.78 });
                cyl(0, 0.07, 0.14, hair, 0, 0.68, -0.02, { seg: 5 });
                box(0.1, 0.14, 0.06, '#1c1e22', 0.14, 0.3, 0.06);
            },
            lamp(big) {
                const h = big ? 1.12 : 0.78;
                box(0.22, 0.08, 0.22, STONE_D, 0, 0, 0);
                cyl(0.05, 0.07, h, IRON, 0, 0.06, 0, { seg: 6 });
                box(0.32, 0.06, 0.06, IRON, 0.1, h + 0.02, 0);
                box(0.05, 0.16, 0.05, IRON, 0.22, h - 0.14, 0);
                box(0.14, 0.18, 0.14, GREEN, 0.22, h - 0.32, 0, { b: 'neon', v: 0 });
                cyl(0.02, 0.09, 0.08, IRON, 0.22, h - 0.16, 0, { seg: 5 });
                if (big) addLamp(0.22, h - 0.28, 0, '#9dffc8');
            },
            wall() {
                box(0.46, 0.92, 1, '#6e746e', 0, 0, 0, { v: 0.1 });
                box(0.34, 0.08, 1.04, SLATE, -0.08, 0.96, 0, { rz: 0.35, mid: 1 });
                box(0.34, 0.08, 1.04, SLATE_D, 0.08, 0.96, 0, { rz: -0.35, mid: 1 });
                for (const z of [-0.34, 0, 0.34]) box(0.05, 0.14, 0.05, IRON, 0, 0.98, z);
            },
            wallTower() {
                box(1.02, 1.9, 1.02, '#5c6260', 0, 0, 0, { v: 0.08 });
                box(1.12, 0.1, 1.12, '#3a4038', 0, 1.88, 0);
                for (const a of [-1, 1]) for (const b of [-1, 1]) box(0.2, 0.16, 0.2, '#5c6260', a * 0.38, 1.98, b * 0.38);
                gable(0.72, 0.72, 0.42, 1.96, SLATE, '#6a7068');
                place(0.51, 0, 0, Math.PI / 2, () => faceWin(0, 1.32, 0.16, 0.32, true));
            },
            gate() {
                for (const s of [-1, 1]) {
                    box(0.58, 2.2, 0.46, '#5e6460', 0, 0, s * 0.66, { v: 0.08 });
                    box(0.22, 0.12, 0.24, '#4a504c', 0.28, 1.52, s * 0.66);
                    gargoyle(0.36, 1.6, s * 0.66, s > 0 ? 0.6 : -0.6);
                }
                box(0.62, 0.24, 1.72, '#6a7068', 0, 2.02, 0);
                box(0.18, 0.85, 0.18, '#7a8078', 0.24, 1.7, -0.2, { rx: 0.5, mid: 1 });
                box(0.18, 0.85, 0.18, '#7a8078', 0.24, 1.7, 0.2, { rx: -0.5, mid: 1 });
                for (const z of [-0.28, -0.1, 0.1, 0.28]) box(0.05, 2.15, 0.05, IRON, 0.04, 0, z);
                box(0.05, 0.05, 0.72, IRON, 0.04, 0.7, 0);
                box(0.05, 0.05, 0.72, IRON, 0.04, 1.4, 0);
                place(0, 0, 0, Math.PI / 2, () => gable(1.55, 0.72, 0.48, 2.26, SLATE, '#6e746c'));
                box(0.05, 0.42, 0.05, IRON, 0.18, 1.72, 0.34);
                box(0.12, 0.14, 0.12, GREEN, 0.18, 1.58, 0.34, { b: 'neon', v: 0 });
                addLamp(0.18, 1.64, 0.34, '#b8ffc8');
            },
            bridge(length) {
                const n = 6 + length * 2, half = length / 2 + 0.3, rise = Math.min(0.48, 0.18 + length * 0.08);
                for (let i = 0; i < n; i++) {
                    const t = (i + 0.5) / n * 2 - 1, y = rise * (1 - t * t), d = half * 2 / n * 1.18, rx = Math.atan2(2 * rise * t, half);
                    box(0.9, 0.16, d, '#6a6e68', 0, y, t * half, { rx, mid: 1, v: 0.1 });
                    for (const s of [-1, 1]) box(0.1, 0.22, d, '#4e544e', s * 0.42, y + 0.12, t * half, { rx, mid: 1, v: 0.06 });
                }
                for (const e of [-1, 1]) {
                    box(1.02, 0.16, 0.22, '#5a5e58', 0, 0, e * half);
                    for (const s of [-1, 1]) box(0.12, 0.36, 0.12, '#4a4e48', s * 0.42, 0, e * half);
                }
                box(0.12, 0.14, 0.12, GREEN, 0.42, 0.36, half, { b: 'neon', v: 0 });
                addLamp(0.42, 0.42, half, '#b8ffc8');
            },
            well() {
                cyl(0.4, 0.46, 0.34, STONE, 0, 0, 0, { seg: 8, v: 0.1 });
                cyl(0.26, 0.26, 0.04, '#1a3334', 0, 0.32, 0, { seg: 8, b: 'dark', v: 0 });
                for (const s of [-1, 1]) box(0.08, 0.86, 0.08, IRON, s * 0.28, 0, 0);
                box(0.7, 0.06, 0.08, IRON, 0, 0.86, 0);
                gable(0.55, 0.46, 0.28, 0.9, SLATE, null);
                box(0.04, 0.54, 0.04, IRON, 0, 0.32, 0);
                cyl(0.07, 0.07, 0.1, TIMBER, 0, 0.28, 0.14, { seg: 6, rx: Math.PI / 2, mid: 1 });
                skull(0.32, 0.34, 0, 0.6);
            },
            ship() {
                hull(2.9, 1.02, 0.48, '#2c2824');
                hull(2.94, 1.08, 0.1, '#161412');
                box(0.72, 0.4, 0.74, '#3a342e', -0.85, 0.4, 0);
                place(-0.85, 0, 0, 0, () => gable(0.64, 0.68, 0.22, 0.8, SLATE, '#3a342e'));
                cyl(0.045, 0.06, 1.7, '#2a241c', 0.15, 0.4, 0, { seg: 6 });
                box(0.07, 1.05, 0.4, '#3a4048', 0.15, 0.72, 0);
                box(0.06, 0.82, 0.3, '#2a3036', 0.16, 0.64, -0.3);
                box(0.06, 0.7, 0.28, '#4a5058', 0.14, 0.58, 0.3);
                box(0.08, 0.06, 1.05, TIMBER, 0.15, 1.28, 0);
                skull(1.15, 0.48, 0, 0.85);
                box(0.05, 0.36, 0.05, IRON, -1.18, 0.48, 0);
                box(0.12, 0.14, 0.12, GREEN, -1.18, 0.66, 0, { b: 'neon', v: 0 });
                addLamp(-1.18, 0.73, 0, '#9dffc0');
            },
            boat(color) {
                hull(1.32, 0.56, 0.22, color);
                box(0.42, 0.14, 0.26, '#2a241e', -0.12, 0.18, 0);
                box(0.7, 0.05, 0.07, '#4a4036', 0.22, 0.2, 0.14);
            },
        };
    },
});
