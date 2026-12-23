/* global registerTownKit */

// Style kit: wasteland survivor settlement. Rust, corrugated sheet, planks, tyres, tarps.
// Contract: 86f-town-engine.js. Draw big. The town is seen from far away at 45 degrees.
// Cactus, reeds and vents stay with the fantasy kit.

registerTownKit({
    id: 'wasteland',
    names: { en: 'Wasteland', ja: '終末世界', 'zh-CN': '末日废土', 'zh-TW': '末日廢土' },
    themes: ['postapoc', 'zombie'],
    ground: { tint: '#d2b07a', mix: 0.52, paving: '#9a8b72' },
    light: {
        day: { dir: [0.42, 1, 0.48], sun: '#ffe4c0', sunPower: 2.75, up: '#f3ddc2', down: '#c4a06e', skyPower: 1.12, exposure: 0.64, top: '#e8c48e', bottom: '#f7e8c8', glow: 0 },
        night: { dir: [-0.32, 0.86, 0.42], sun: '#8aa0c4', sunPower: 0.4, up: '#2c3854', down: '#2a2018', skyPower: 0.6, exposure: 0.72, top: '#100e18', bottom: '#3a2a20', glow: 1 },
    },
    shapes({ place, box, cyl, ball, hull, crate, rnd, pick, addLamp, addSmoke, addBeam }) {
        const RUST = '#a3442c', RUST2 = '#7a3424', RUST3 = '#c46a3a';
        const SHEET = '#c5c0b4', SHEET2 = '#8f938c', SHEET3 = '#6a6e68';
        const IRON = '#4a4844', IRON2 = '#2e2c2a';
        const WOOD = '#6e5136', WOOD2 = '#8a6844', WOOD3 = '#4e3828';
        const SAND = '#d2c29a', SAND2 = '#b7a67e';
        const GLASS = '#d5e2e0', GLOW = '#ffe0b4', FRAME = '#241f1c';
        const BUS = '#d2b15e', CANVAS = '#d4c7a4', RED = '#e02626';
        const TYRE = '#1a1a1a';

        const glow = (p = 0.6) => rnd() < p;

        // y is the centre. axis 'x' or 'z' is the thin side; sign is the outward direction.
        function win(x, y, z, w, h, lit, axis, sign = 1) {
            const pane = lit ? GLOW : GLASS, b = lit ? 'lit' : 'solid';
            if (axis === 'x') {
                box(0.06, h + 0.12, w + 0.12, FRAME, x, y, z, { mid: 1 });
                box(0.04, h, w, pane, x + sign * 0.03, y, z, { mid: 1, b, v: 0 });
                box(0.03, h, 0.04, FRAME, x + sign * 0.05, y, z, { mid: 1 });
                box(0.03, 0.04, w, FRAME, x + sign * 0.05, y, z, { mid: 1 });
            } else {
                box(w + 0.12, h + 0.12, 0.06, FRAME, x, y, z, { mid: 1 });
                box(w, h, 0.04, pane, x, y, z + sign * 0.03, { mid: 1, b, v: 0 });
                box(0.04, h, 0.03, FRAME, x, y, z + sign * 0.05, { mid: 1 });
                box(w, 0.04, 0.03, FRAME, x, y, z + sign * 0.05, { mid: 1 });
            }
        }
        // Bottom sits on y. Faces +x.
        function doorAt(x, y, z, w, h, hex) {
            box(0.06, h, w + 0.08, FRAME, x, y, z);
            box(0.04, h - 0.05, w, hex, x + 0.03, y, z, { v: 0.08 });
            box(0.03, 0.08, 0.08, RUST3, x + 0.06, y + h * 0.48, z + w * 0.28);
        }
        function wheel(x, y, z) {
            cyl(0.13, 0.13, 0.08, TYRE, x, y, z, { rz: Math.PI / 2, mid: 1, seg: 6 });
        }
        function tyreFlat(x, y, z) {
            cyl(0.2, 0.2, 0.1, TYRE, x, y, z, { seg: 7 });
            cyl(0.08, 0.08, 0.11, '#4a463e', x, y, z, { seg: 5 });
        }
        function drum(x, y, z, hex = RUST) {
            cyl(0.16, 0.14, 0.32, hex, x, y, z, { seg: 7, v: 0.12 });
            cyl(0.175, 0.175, 0.035, IRON2, x, y + 0.02, z, { seg: 6 });
            cyl(0.175, 0.175, 0.035, IRON2, x, y + 0.26, z, { seg: 6 });
        }
        function brazier(x, z, lamp) {
            drum(x, 0, z, RUST2);
            ball(0.08, '#ff6a1a', x, 0.36, z, { det: 0, b: 'lamp', v: 0.1 });
            ball(0.045, '#ffd29a', x, 0.43, z, { det: 0, b: 'lamp', v: 0 });
            if (lamp) addLamp(x, 0.46, z, '#ff7a3a');
        }
        function stack(x, y, z, h = 0.42) {
            cyl(0.065, 0.075, h, IRON, x, y, z, { seg: 6 });
            cyl(0.1, 0.1, 0.05, IRON2, x, y + h, z, { seg: 6 });
            addSmoke(x, y + h + 0.08, z);
        }
        // Crushed car, length along z, wheels on y = 0. About 0.42 tall.
        function hulk(hex) {
            for (const a of [-1, 1]) for (const b of [-1, 1]) wheel(a * 0.22, 0.13, b * 0.3);
            box(0.48, 0.16, 0.78, hex, 0, 0.14, 0, { v: 0.12 });
            box(0.42, 0.14, 0.36, '#4a4038', 0, 0.26, -0.06, { v: 0.08 });
            box(0.36, 0.04, 0.28, FRAME, 0, 0.3, -0.06);
            box(0.28, 0.06, 0.2, '#8aa0a0', 0, 0.32, -0.04, { v: 0 });
        }
        // Half-round roof. Ridge along x, span along z, panels sit with their centres on the arc.
        function arch(len, R, y0, hex, thick, x0 = 0) {
            const colors = Array.isArray(hex) ? hex : null;
            const N = 5, a0 = 0.28, a1 = Math.PI - 0.28;
            for (let i = 0; i < N; i++) {
                const t0 = a0 + (a1 - a0) * i / N, t1 = a0 + (a1 - a0) * (i + 1) / N, m = (t0 + t1) / 2;
                box(len, thick, R * (t1 - t0) * 1.22, colors ? colors[i] : hex, x0, y0 + Math.sin(m) * R, Math.cos(m) * R, { rx: Math.PI / 2 - m, mid: 1, v: 0.08 });
            }
        }
        // Gable, ridge along x. Returns the slope angle so a sign can lie on the +z face.
        function slopes(w, d, y, rise, hex) {
            const run = d / 2, a = Math.atan2(rise, run), L = Math.hypot(rise, run) + 0.05;
            for (const s of [1, -1]) box(w, 0.08, L, hex, 0, y + rise / 2, s * run / 2, { rx: s * a, mid: 1, v: 0.08 });
            box(w + 0.06, 0.1, 0.14, IRON2, 0, y + rise, 0);
            return a;
        }

        function shack() {
            box(1.5, 1.22, 1.6, WOOD, -0.12, 0, 0, { v: 0.1 });
            for (let i = 0; i < 4; i++) box(0.04, 1.22, 0.04, WOOD3, -0.12, 0, -0.6 + i * 0.4);
            box(1.52, 0.55, 0.14, WOOD2, -0.12, 1.22, -0.74);
            for (let i = 0; i < 4; i++) box(0.42, 0.07, 1.72, i % 2 ? RUST : SHEET3, -0.72 + i * 0.38, 1.2 + i * 0.12, 0, { v: 0.1 });
            box(0.08, 1.05, 0.08, WOOD3, 0.78, 0, -0.55);
            box(0.08, 1.05, 0.08, WOOD3, 0.78, 0, 0.55);
            box(0.55, 0.06, 1.25, SHEET2, 0.55, 1.05, 0);
            doorAt(0.64, 0, -0.28, 0.36, 0.78, WOOD2);
            win(0.66, 0.78, 0.38, 0.34, 0.32, glow(0.7), 'x', 1);
            stack(-0.12, 1.77, -0.74, 0.36);
            drum(0.85, 0, 0.72, SHEET3);
            tyreFlat(-0.85, 0, 0.72);
            ball(0.14, '#6a7048', -0.85, 0.18, 0.72, { det: 0, sy: 0.7, v: 0.1 });
        }
        function busHome() {
            for (const z of [-0.55, 0.5]) for (const x of [-0.34, 0.34]) wheel(x, 0.16, z);
            box(0.78, 1.12, 1.78, BUS, -0.05, 0.28, 0, { v: 0.06 });
            box(0.8, 0.08, 1.8, WOOD3, -0.05, 0.72, 0);
            box(0.72, 0.08, 1.7, SHEET, -0.05, 1.4, 0);
            for (const z of [-0.15, 0.22, 0.58]) win(0.36, 0.95, z, 0.26, 0.28, glow(0.55), 'x', 1);
            doorAt(0.36, 0.3, -0.62, 0.34, 0.78, SHEET2);
            box(0.7, 0.9, 0.08, WOOD, -0.15, 0, 0.86);
            for (const x of [-0.55, 0.35]) box(0.08, 1.15, 0.08, WOOD3, x, 0, -0.15);
            box(1.05, 0.06, 0.7, SHEET2, -0.1, 1.15, -0.15);
            cyl(0.16, 0.16, 0.3, SHEET2, -0.15, 1.48, 0.45, { seg: 6 });
            stack(0.15, 1.48, -0.4, 0.38);
            drum(-0.85, 0, -0.55, RUST2);
            tyreFlat(0.7, 0, 0.85);
        }
        function containerHome() {
            box(1.55, 1.9, 1.7, '#3f6d8c', 0, 0, 0, { v: 0.06 });
            for (const x of [-1, 1]) for (const z of [-1, 1]) {
                box(0.1, 1.9, 0.1, IRON2, x * 0.78, 0, z * 0.85);
                box(0.14, 0.1, 0.14, IRON, x * 0.78, 0, z * 0.85);
                box(0.14, 0.1, 0.14, IRON, x * 0.78, 1.8, z * 0.85);
            }
            for (let i = 0; i < 4; i++) box(0.08, 1.9, 0.06, '#2d5168', -0.5 + i * 0.32, 0, 0.88);
            doorAt(0.8, 0, -0.35, 0.42, 0.95, SHEET3);
            box(0.05, 0.85, 0.06, RUST3, 0.86, 0.05, -0.52);
            box(0.05, 0.85, 0.06, RUST3, 0.86, 0.05, -0.18);
            win(0.82, 1.3, 0.4, 0.4, 0.32, glow(0.8), 'x', 1);
            box(1.45, 0.06, 1.6, SHEET2, 0, 1.9, 0);
            cyl(0.05, 0.05, 1.9, IRON, 0.88, 0, -0.7, { seg: 5 });
            for (let i = 0; i < 5; i++) box(0.12, 0.05, 0.05, IRON, 0.8, 0.32 + i * 0.3, -0.7);
            cyl(0.05, 0.05, 0.14, IRON, 0.35, 1.96, 0.35, { seg: 5 });
            cyl(0.14, 0.05, 0.06, SHEET, 0.35, 2.08, 0.35, { rx: 0.55, mid: 1, seg: 6 });
            stack(-0.4, 1.96, -0.4, 0.26);
            tyreFlat(0.95, 0, 0.75);
        }
        function trailer() {
            for (const x of [-0.35, 0.4]) for (const z of [-0.48, 0.48]) wheel(x, 0.16, z);
            box(1.55, 0.1, 1.15, IRON, -0.05, 0.22, 0);
            box(1.45, 0.78, 1.05, '#e7e1d6', -0.08, 0.32, 0, { v: 0.04 });
            box(1.47, 0.08, 1.08, RUST, -0.08, 0.55, 0);
            box(1.4, 0.06, 1.02, SHEET2, -0.08, 1.1, 0);
            doorAt(0.66, 0.34, 0.22, 0.32, 0.7, SHEET3);
            win(0.68, 0.78, -0.28, 0.36, 0.28, glow(0.65), 'x', 1);
            box(0.28, 0.08, 0.12, IRON, 0.78, 0.28, 0);
            cyl(0.07, 0.07, 0.08, IRON2, 0.95, 0.32, 0, { rz: Math.PI / 2, mid: 1, seg: 6 });
            box(0.08, 1.2, 0.08, IRON, 0.55, 0, 0.72);
            box(0.08, 1.2, 0.08, IRON, -0.45, 0, 0.72);
            box(1.15, 0.05, 0.55, SHEET, 0.05, 1.2, 0.55);
            box(0.4, 0.16, 0.32, SHEET3, -0.35, 1.16, -0.15);
            stack(0.35, 1.16, -0.25, 0.4);
            drum(-0.85, 0, -0.72, SHEET3);
        }

        return {
            house({ variant: i }) {
                if (i === 1) busHome();
                else if (i === 2) containerHome();
                else if (i === 3) trailer();
                else shack();
            },
            inn() {
                box(2.35, 1.18, 2.7, '#e4ddd0', -0.22, 0, 0, { v: 0.04 });
                box(2.4, 0.12, 2.76, IRON, -0.22, 0, 0);
                box(2.42, 0.1, 2.78, RED, -0.22, 0.62, 0);
                box(1.75, 1.05, 2.25, '#d5cec2', -0.42, 1.18, 0, { v: 0.04 });
                box(1.9, 0.08, 2.4, SHEET2, -0.42, 2.23, 0);
                box(1.9, 0.16, 0.08, IRON, -0.42, 2.31, -1.16);
                box(1.9, 0.16, 0.08, IRON, -0.42, 2.31, 1.16);
                box(0.08, 0.16, 2.4, IRON, -1.37, 2.31, 0);
                box(0.95, 0.08, 2.4, WOOD, 0.78, 1.18, 0);
                for (const z of [-1.1, 1.1]) box(0.1, 1.18, 0.1, IRON, 1.18, 0, z);
                box(0.08, 0.32, 2.35, IRON, 1.2, 1.26, 0);
                for (let i = 0; i < 6; i++) box(0.07, 0.32, 0.07, IRON, 1.2, 1.26, -1.0 + i * 0.4);
                for (let i = 0; i < 8; i++) box(0.16, 0.2, 0.04, i % 2 ? RED : '#e4ddd0', 1.22, 0.98, -1.05 + i * 0.3);
                doorAt(0.96, 0, -0.55, 0.4, 0.9, WOOD2);
                for (const z of [-0.05, 0.45, 0.9]) win(0.97, 0.62, z, 0.32, 0.4, true, 'x', 1);
                for (const z of [-0.7, 0, 0.7]) doorAt(0.48, 1.18, z, 0.32, 0.72, SHEET3);
                win(0, 1.7, 1.1, 0.36, 0.32, glow(), 'z', 1);
                win(0, 1.7, -1.1, 0.36, 0.32, glow(0.4), 'z', -1);
                cyl(0.16, 0.18, 0.28, '#e4ddd0', -0.2, 2.31, 0.35, { seg: 7 });
                cyl(0.09, 0.11, 0.08, IRON, -0.2, 2.59, 0.35, { seg: 6 });
                box(0.08, 0.1, 0.08, IRON, -0.02, 2.42, 0.35);
                box(0.06, 0.16, 0.06, IRON, -0.38, 2.4, 0.35);
                stack(0.45, 2.31, -0.45, 0.4);
                ball(0.08, '#ffb060', 1.05, 0.85, 0.15, { det: 0, b: 'lamp', v: 0 });
                addLamp(1.05, 0.9, 0.15, '#ff9a3c');
                drum(1.25, 0, 1.2, RUST);
                crate(1.15, -1.15, 0.32);
            },
            shop({ variant: i }) {
                const accent = ['#d2652a', '#3a6578', '#d2b15e', '#2c6b4a'][i];
                box(2.15, 1.7, 1.55, WOOD, -0.2, 0, 0, { v: 0.1 });
                box(0.12, 2.55, 1.75, SHEET, 0.9, 0, 0, { v: 0.08 });
                for (let k = 0; k < 4; k++) box(0.05, 2.55, 0.05, IRON, 0.96, 0, -0.66 + k * 0.44);
                box(0.08, 1.15, 0.08, IRON, 1.35, 0, -0.7);
                box(0.08, 1.15, 0.08, IRON, 1.35, 0, 0.7);
                box(0.7, 0.07, 1.6, accent, 1.1, 1.15, 0);
                for (let k = 0; k < 4; k++) ball(0.06, '#ffd29a', 1.15, 1.09, -0.55 + k * 0.36, { det: 0, b: 'lamp', v: 0 });
                doorAt(0.97, 0, -0.48, 0.38, 0.86, WOOD2);
                win(0.98, 0.7, 0.2, 0.62, 0.42, true, 'x', 1);
                win(0.96, 1.85, 0.35, 0.3, 0.28, glow(), 'x', 1);
                cyl(0.22, 0.22, 0.06, RUST, 0.98, 2.15, -0.45, { rz: Math.PI / 2, mid: 1, seg: 8 });
                cyl(0.1, 0.1, 0.08, accent, 0.98, 2.15, -0.45, { rz: Math.PI / 2, mid: 1, seg: 6 });
                box(0.05, 0.36, 0.08, '#39f08a', 1.0, 1.55, 0.45, { rx: 0.6, mid: 1, b: 'neon', v: 0 });
                box(0.05, 0.36, 0.08, '#39f08a', 1.0, 1.55, 0.45, { rx: -0.6, mid: 1, b: 'neon', v: 0 });
                for (let k = 0; k < 3; k++) box(0.05, 0.06, 0.4, k === 1 ? accent : SHEET, 0.99, 1.15 + k * 0.12, -0.45);
                cyl(0.06, 0.07, 2.55, IRON, 1.4, 0, -0.85, { seg: 5 });
                box(0.08, 0.4, 0.36, accent, 1.45, 2.15, -0.85);
                box(0.05, 0.28, 0.1, '#e8d27a', 1.5, 2.15, -0.85, { rx: 0.5, mid: 1 });
                box(0.05, 0.28, 0.1, '#e8d27a', 1.5, 2.15, -0.85, { rx: -0.5, mid: 1 });
                for (let k = 0; k < 3; k++) tyreFlat(1.15, k * 0.1, 0.78);
                crate(-0.4, 0.9, 0.32);
                drum(0.4, 0, 0.9, SHEET3);
                addLamp(1.15, 1.05, 0, '#ff9a3c');
            },
            market({ stalls }) { // scrap stalls: corrugated tin, a patched lean-to, a torn tarp over a car wreck
                // Corrugated roof: overlapping sheets with ridges, falling towards the front (+x). `gap` leaves one out.
                const tin = (y, tilt, colors, gap = -1) => {
                    for (let i = 0; i < 5; i++) {
                        if (i === gap) { box(0.92, 0.03, 0.05, WOOD3, 0, y - 0.02, -0.38 + i * 0.19, { rz: -tilt, mid: 1 }); continue; }
                        const skew = (rnd() - 0.5) * 0.09, long = 0.94 + rnd() * 0.14;
                        box(long, 0.025, 0.2, colors[i % colors.length], 0.02, y + (i % 2) * 0.014, -0.38 + i * 0.19, { rz: -tilt, ry: skew, mid: 1, v: 0.14 });
                        for (const s of [-0.055, 0.055]) box(long, 0.03, 0.03, colors[(i + 1) % colors.length], 0.02, y + 0.022 + (i % 2) * 0.014, -0.38 + i * 0.19 + s, { rz: -tilt, ry: skew, mid: 1, v: 0.14 });
                    }
                };
                for (const [k, z0] of stalls) place(0, 0, z0, 0, () => {
                    for (const z of [-0.3, 0, 0.3]) ball(0.035, '#ffd29a', 0.5, z ? 0.72 : 0.68, z, { det: 0, b: 'lamp', v: 0 }); // salvaged bulbs along the eave
                    if (k === 0) {
                        for (const [x, z, h, lean] of [[-0.38, -0.4, 1.02, 0.03], [-0.38, 0.4, 1, -0.05], [0.38, -0.38, 0.76, 0.07], [0.36, 0.4, 0.8, -0.04]]) box(0.06, h, 0.06, WOOD3, x, 0, z, { rx: lean, v: 0.12 });
                        tin(0.92, 0.26, [RUST, SHEET3, RUST2, SHEET, RUST], 3);
                        for (const z of [-0.26, 0.26]) drum(0.06, 0, z, z < 0 ? RUST2 : SHEET3);
                        box(0.42, 0.05, 0.9, WOOD2, 0.06, 0.33, 0, { rz: 0.03, v: 0.12 });
                        for (let i = 0; i < 5; i++) cyl(0.05, 0.05, 0.11, pick([RUST, SHEET, '#3f6d8c', '#b8a25a']), 0.02 + (i % 2) * 0.12, 0.39, -0.3 + i * 0.14, { seg: 6 });
                        tyreFlat(0.02, 0.98, -0.2); // keeps the roof from flying off
                    } else if (k === 1) {
                        for (const [x, z, h] of [[-0.38, -0.4, 1.06], [-0.38, 0.4, 0.98], [0.38, -0.4, 0.8], [0.38, 0.38, 0.72]]) cyl(0.035, 0.045, h, IRON, x, 0, z, { seg: 5 });
                        box(0.04, 0.62, 0.86, SHEET3, -0.4, 0.1, 0, { v: 0.14 }); box(0.05, 0.3, 0.34, RUST, -0.42, 0.34, 0.16, { rx: 0.12, v: 0.1 });
                        tin(0.91, 0.24, [SHEET, RUST3, SHEET2, RUST, SHEET3]);
                        box(0.34, 0.02, 0.3, '#3a6578', 0.12, 0.945, 0.16, { rz: -0.24, ry: 0.25, mid: 1 });
                        for (const y of [0, 0.13, 0.26]) box(0.5, 0.09, 0.8, WOOD, 0, y, 0, { ry: (y - 0.13) * 0.3, v: 0.16 });
                        cyl(0.13, 0.11, 0.16, IRON2, 0.02, 0.36, -0.16, { seg: 7 }); addSmoke(0.02, 0.6, -0.16);
                        for (const z of [0.1, 0.26]) box(0.16, 0.12, 0.12, WOOD2, 0.04, 0.35, z, { v: 0.12 });
                        ball(0.06, '#ffd29a', 0.3, 0.68, 0, { det: 0, b: 'lamp', v: 0 }); addLamp(0.3, 0.68, 0, '#ff9a3c');
                    } else {
                        place(-0.08, 0, 0, 0, () => hulk('#8a5a3a'));
                        for (const [x, z, h, lean] of [[-0.4, -0.42, 1.04, 0], [-0.38, 0.42, 0.96, 0.05], [0.42, -0.4, 0.74, -0.06], [0.4, 0.42, 0.84, 0.04]]) box(0.045, h, 0.045, WOOD3, x, 0, z, { rx: lean });
                        for (const [z, w, y, hex] of [[-0.31, 0.32, 0.88, '#7c6a4a'], [0.01, 0.34, 0.84, '#6d6148'], [0.31, 0.3, 0.9, '#7c6a4a']]) box(0.9, 0.025, w, hex, 0, y, z, { rz: -0.22, rx: (z > 0 ? -1 : 1) * 0.1, mid: 1, v: 0.08 });
                        for (const [z, h] of [[-0.36, 0.2], [-0.2, 0.1], [-0.04, 0.26], [0.16, 0.12], [0.32, 0.22]]) box(0.02, h, 0.12, '#6d6148', 0.45, 0.76 - h, z, { v: 0.1 });
                        for (let i = 0; i < 4; i++) box(0.14, 0.05, 0.13, i % 2 ? SHEET : RUST, -0.02 + (i % 2) * 0.1, 0.36, -0.26 + i * 0.16, { ry: i * 0.5, v: 0.1 });
                        tyreFlat(0.36, 0, 0.26);
                    }
                });
            },
            warehouse() {
                const len = 3.6, R = 0.92, y0 = 1.02;
                box(len, 0.06, 1.7, '#5a5854', 0, 0, 0);
                box(len - 0.15, 1.5, 0.14, SHEET2, 0, 0, 0.72, { v: 0.08 });
                box(len - 0.15, 1.5, 0.14, SHEET2, 0, 0, -0.72, { v: 0.08 });
                for (const s of [-1, 1]) for (let i = 0; i < 5; i++) box(0.05, 1.5, 0.05, IRON, -1.4 + i * 0.7, 0, s * 0.8);
                arch(len, R, y0, [SHEET, RUST, SHEET2, RUST3, '#b7b2a4'], 0.08);
                arch(0.1, R, y0, RUST2, 0.12, -0.85);
                arch(0.1, R, y0, RUST2, 0.12, 0.85);
                box(0.12, 1.55, 1.6, SHEET3, -1.74, 0, 0, { v: 0.08 });
                win(-1.8, 0.95, 0.25, 0.36, 0.3, glow(0.5), 'x', -1);
                box(0.12, 1.2, 0.32, SHEET, 1.74, 0, -0.68);
                box(0.12, 1.2, 0.32, SHEET, 1.74, 0, 0.68);
                box(0.12, 0.4, 1.55, SHEET, 1.74, 1.15, 0);
                box(0.08, 1.1, 0.7, SHEET2, 1.82, 0, 0.55, { v: 0.08 });
                box(0.55, 0.22, 0.36, SHEET3, 0.45, 1.92, 0);
                win(0.45, 2.02, 0.2, 0.2, 0.12, true, 'z', 1);
                for (const z of [-0.35, 0.15]) crate(0.2, z, 0.36);
                drum(-0.6, 0, 0.35, RUST);
                drum(1.45, 0, -0.78, SHEET3);
            },
            workshop() {
                box(2.65, 0.06, 1.85, '#5a5854', 0, 0, 0);
                box(0.12, 1.72, 1.85, SHEET3, -1.28, 0, 0, { v: 0.08 });
                box(2.55, 1.72, 0.12, SHEET2, 0, 0, -0.88, { v: 0.08 });
                box(2.55, 1.72, 0.12, SHEET2, 0, 0, 0.88, { v: 0.08 });
                for (const z of [-0.82, 0.82]) box(0.12, 1.72, 0.14, IRON, 1.26, 0, z);
                box(0.14, 0.24, 1.7, IRON, 1.26, 1.5, 0);
                for (let i = 0; i < 4; i++) box(0.1, 0.07, 1.55, i % 2 ? SHEET : SHEET3, 1.2, 1.52 + i * 0.06, 0);
                box(2.7, 0.08, 1.95, '#7a756c', 0, 1.7, 0, { v: 0.08 });
                for (let i = 0; i < 5; i++) box(2.7, 0.04, 0.06, IRON, 0, 1.78, -0.7 + i * 0.35);
                win(0.3, 1.15, 0.96, 0.42, 0.32, true, 'z', 1);
                win(-0.2, 1.15, -0.96, 0.36, 0.28, glow(0.45), 'z', -1);
                for (const a of [-0.32, 0.32]) for (const b of [-0.55, 0.55]) box(0.08, 0.78, 0.08, IRON, 0.15 + a, 0, b);
                box(0.78, 0.08, 1.28, '#3e3c3a', 0.15, 0.78, 0);
                place(0.15, 0.86, 0, 0.12, () => {
                    wheel(-0.26, 0.13, -0.42);
                    wheel(0.26, 0.13, -0.42);
                    wheel(-0.26, 0.13, 0.42);
                    cyl(0.06, 0.06, 0.08, IRON, 0.26, 0.13, 0.42, { rz: Math.PI / 2, mid: 1, seg: 5 });
                    box(0.55, 0.18, 1.12, '#b23a28', 0, 0.16, 0, { v: 0.1 });
                    box(0.48, 0.16, 0.46, '#5a4038', 0, 0.32, -0.12, { v: 0.08 });
                    box(0.4, 0.1, 0.28, '#1e2424', 0, 0.38, -0.1, { v: 0 });
                    box(0.5, 0.05, 0.32, RUST2, 0, 0.3, 0.4, { rx: -0.3, mid: 1 });
                });
                box(0.7, 0.4, 0.4, WOOD, -0.85, 0, 0.45, { v: 0.1 });
                box(0.74, 0.05, 0.44, WOOD2, -0.85, 0.4, 0.45);
                box(0.35, 0.55, 0.28, '#5c5a56', -1.05, 0, -0.45);
                drum(1.05, 0, 0.65, RUST);
                tyreFlat(1.05, 0, -0.62);
                box(0.06, 0.22, 0.06, IRON, 0.45, 1.48, 0.25);
                box(0.22, 0.1, 0.22, '#ffb060', 0.45, 1.4, 0.25, { b: 'lamp', v: 0 });
                addLamp(0.45, 1.42, 0.25, '#ff9a3c');
                stack(-0.7, 1.78, -0.55, 0.36);
            },
            tower({ beacon }) {
                box(1.8, 0.1, 1.8, '#6a6560', 0, 0, 0, { v: 0.08 });
                const h = 3.15;
                for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
                    const x0 = sx * 0.74, z0 = sz * 0.74, dx = sx * (0.42 - 0.74), dz = sz * (0.42 - 0.74);
                    box(0.14, h, 0.14, IRON, x0, 0, z0, { rx: Math.atan2(dz, h), rz: -Math.atan2(dx, h), v: 0.06 });
                }
                for (const y of [1.15, 2.25]) {
                    const half = 0.74 + (0.42 - 0.74) * (y / h);
                    box(half * 2, 0.1, 0.1, RUST, 0, y, half);
                    box(half * 2, 0.1, 0.1, RUST, 0, y, -half);
                    box(0.1, 0.1, half * 2, RUST, half, y, 0);
                    box(0.1, 0.1, half * 2, RUST, -half, y, 0);
                }
                const span = 1.2, rise = 1.1, diag = Math.hypot(span, rise), tilt = Math.atan2(span, rise);
                box(0.08, diag, 0.08, RUST2, 0, 1.7, 0.58, { rz: tilt, mid: 1 });
                box(0.08, diag, 0.08, RUST2, 0, 1.7, -0.58, { rz: -tilt, mid: 1 });
                box(0.08, diag, 0.08, RUST2, 0.58, 1.7, 0, { rx: -tilt, mid: 1 });
                box(0.08, diag, 0.08, RUST2, -0.58, 1.7, 0, { rx: tilt, mid: 1 });
                cyl(0.6, 0.62, 0.9, SHEET, 0, h, 0, { seg: 8, v: 0.08 });
                cyl(0.66, 0.66, 0.07, RUST, 0, 3.32, 0, { seg: 8 });
                cyl(0.66, 0.66, 0.07, RUST, 0, 3.88, 0, { seg: 8 });
                cyl(0.3, 0.6, 0.18, SHEET2, 0, 4.05, 0, { seg: 8 });
                win(0.64, 3.6, 0.12, 0.2, 0.2, true, 'x', 1);
                for (const z of [-0.14, 0.14]) box(0.09, 3.4, 0.09, IRON2, 0.86, 0, z);
                for (let i = 0; i < 6; i++) box(0.08, 0.07, 0.36, IRON2, 0.86, 0.4 + i * 0.48, 0);
                box(0.18, 0.22, 0.18, '#6a6560', 0.5, 0, 0.5);
                cyl(0.06, 0.07, 2.95, IRON, 0.5, 0.2, 0.5, { seg: 5 });
                box(0.14, 0.12, 0.16, IRON2, 0.5, 0.16, 0.66);
                if (beacon) {
                    box(0.22, 0.16, 0.22, IRON2, 0, 4.18, 0);
                    cyl(0.1, 0.12, 0.24, '#f0e2c4', 0.16, 4.26, 0, { rz: Math.PI / 2, mid: 1, seg: 7, b: 'lamp', v: 0 });
                    addBeam(0.28, 4.26, 0);
                } else {
                    cyl(0.12, 0.14, 0.16, IRON2, 0, 4.23, 0, { seg: 6 });
                    ball(0.08, RUST, 0, 4.45, 0, { det: 0 });
                }
            },
            shrine() {
                box(2.8, 0.08, 2.75, '#6a6560', 0, 0, 0, { v: 0.08 });
                for (const [x, z] of [[0.2, -1.2], [0.2, 1.2], [-1.1, -1.2], [-1.1, 1.2]]) box(0.1, 2.22, 0.1, IRON, x, 0.08, z);
                box(1.5, 0.08, 2.6, SHEET, -0.45, 2.22, 0, { v: 0.06 });
                box(0.08, 0.1, 2.6, RUST, -0.45, 2.3, 0);
                box(0.08, 2.1, 2.35, SHEET3, -1.12, 0.08, 0, { v: 0.06 });
                win(-1.16, 1.25, -0.45, 0.5, 0.7, false, 'x', -1);
                win(-1.16, 1.25, 0.5, 0.5, 0.7, true, 'x', -1);
                box(0.08, 1.15, 0.7, SHEET2, 0.18, 0.5, -1.15);
                for (let i = 0; i < 4; i++) box(0.04, 0.05, 0.4, i % 2 ? RUST3 : SHEET, 0.24, 0.85 + i * 0.12, -1.15);
                box(0.1, 0.42, 1.3, WOOD, -0.35, 0.08, 0);
                box(0.4, 0.08, 1.35, WOOD2, -0.2, 0.5, 0);
                box(0.1, 2.55, 0.1, IRON, 1.0, 0.08, 0);
                box(0.08, 0.75, 0.6, SHEET, 1.0, 2.15, 0);
                cyl(0.26, 0.26, 0.06, RUST, 1.02, 2.7, 0, { rz: Math.PI / 2, mid: 1, seg: 8 });
                box(0.05, 0.36, 0.36, SHEET, 1.06, 2.7, 0, { rx: 0.78, mid: 1 });
                for (const rx of [0, Math.PI / 2, 0.75, -0.75]) box(0.04, 0.28, 0.07, RUST3, 1.08, 2.7, 0, { rx, mid: 1 });
                box(0.4, 0.28, 0.32, WOOD, 0.5, 0.08, 0.4);
                for (const z of [-0.1, 0, 0.1]) {
                    cyl(0.06, 0.065, 0.14, '#efe6d4', 0.5, 0.36, 0.4 + z, { seg: 6 });
                    ball(0.04, '#ffb060', 0.5, 0.52, 0.4 + z, { det: 0, b: 'lamp', v: 0 });
                }
                addLamp(0.5, 0.55, 0.4, '#ff9a3c');
                tyreFlat(0.15, 0.08, 0.85);
                tyreFlat(0.15, 0.08, -0.85);
                box(0.9, 0.28, 0.1, SHEET3, -0.3, 0.08, 1.28);
                box(0.9, 0.28, 0.1, SHEET3, -0.3, 0.08, -1.28);
            },
            clinic() {
                const y0 = 0.05, rise = 2, run = 0.85, w = 1.75;
                box(1.8, 0.05, 1.75, '#5a4636', 0, 0, 0);
                const a = slopes(w, run * 2, y0, rise, CANVAS);
                const cy = y0 + rise / 2, cz = run / 2;
                const oy = Math.cos(a) * 0.07, oz = Math.sin(a) * 0.07;
                box(0.18, 0.06, 0.55, RED, 0.1, cy + oy, cz + oz, { rx: a, mid: 1 });
                box(0.52, 0.06, 0.16, RED, 0.1, cy + oy, cz + oz, { rx: a, mid: 1 });
                box(0.08, 1.15, 0.08, IRON, 0.88, 0, 0.32);
                box(0.08, 1.15, 0.08, IRON, 0.88, 0, -0.32);
                box(0.55, 0.08, 0.08, IRON, 0.88, 1.15, 0);
                box(0.08, 0.7, 0.7, CANVAS, 0.9, 1.12, 0);
                box(0.05, 0.42, 0.12, RED, 0.95, 1.32, 0);
                box(0.05, 0.12, 0.4, RED, 0.97, 1.46, 0);
                box(0.08, 1.05, 0.4, '#e6dcc4', 0.9, 0, 0.58);
                win(0.96, 0.62, 0.58, 0.22, 0.26, true, 'x', 1);
                for (const s of [-1, 1]) for (const t of [-1, 1]) box(0.28, 0.16, 0.22, SAND, s * 0.7, 0, t * 0.72, { v: 0.08 });
                for (const a of [-1, 1]) box(0.06, 0.28, 0.06, IRON, 0.15, 0, a * 0.16);
                box(0.7, 0.05, 0.38, '#e6dcc4', 0.05, 0.28, 0);
                box(0.24, 0.04, 0.28, '#c45a58', 0.15, 0.33, 0);
                crate(-0.55, 0.35, 0.26);
            },
            barracks() {
                box(2.6, 1.3, 1.7, '#6e6a64', -0.05, 0, 0, { v: 0.08 });
                box(2.7, 0.1, 1.82, SHEET3, -0.05, 1.3, 0);
                for (let i = 0; i < 7; i++) box(0.28, 0.16, 0.32, i % 2 ? SAND : SAND2, 1.15, 1.4, -0.84 + i * 0.28, { ry: i % 2 ? 0.12 : -0.08, v: 0.08 });
                box(0.35, 0.85, 0.7, SAND, 1.35, 0, 0.48, { v: 0.08 });
                box(0.35, 0.85, 0.7, SAND2, 1.35, 0, -0.48, { v: 0.08 });
                box(0.1, 0.14, 0.7, IRON2, 1.28, 0.78, 0);
                box(0.08, 0.22, 0.82, FRAME, 1.3, 0.74, 0);
                doorAt(1.28, 0, 0, 0.36, 0.7, WOOD3);
                box(0.45, 0.28, 0.4, SHEET2, -0.55, 1.4, 0.2);
                win(-0.55, 1.54, 0.42, 0.2, 0.14, true, 'z', 1);
                box(0.08, 0.55, 0.08, IRON, -0.9, 1.4, -0.45);
                box(0.16, 0.08, 0.16, IRON2, -0.9, 1.95, -0.45);
                drum(-1.42, 0, 0.45, RUST2);
                place(0.2, 1.4, 0.35, 0, () => brazier(0, 0, true));
                stack(0.7, 1.4, -0.55, 0.32);
            },
            ruins() {
                box(1.8, 0.08, 1.7, '#5a5854', 0, 0, 0, { v: 0.12 });
                box(0.16, 1.4, 1.25, SHEET2, -0.78, 0, -0.1, { v: 0.12 });
                box(0.85, 0.7, 0.14, WOOD, -0.25, 0, -0.75, { v: 0.12 });
                box(0.16, 0.45, 0.55, '#3f6d8c', 0.55, 0, 0.6, { rz: -0.08, v: 0.1 });
                box(0.08, 1.2, 0.85, RUST, 0.2, 0, 0.05, { rz: -0.8 });
                box(0.1, 0.35, 0.4, FRAME, -0.86, 0.7, 0.15);
                box(0.06, 0.14, 0.16, GLASS, -0.9, 0.82, 0.22, { b: 'lit', v: 0 });
                for (const [x, z, w, h, d] of [[0.45, 0.35, 0.4, 0.16, 0.3], [-0.2, 0.5, 0.35, 0.12, 0.28], [0.6, -0.45, 0.32, 0.2, 0.26], [-0.5, -0.4, 0.28, 0.14, 0.24], [0.1, -0.35, 0.22, 0.1, 0.2]]) {
                    box(w, h, d, pick([SHEET3, RUST, WOOD, '#6a6560']), x, 0, z, { ry: 0.2, v: 0.15 });
                }
                ball(0.14, '#6a6560', 0.35, 0.06, -0.1, { det: 0, v: 0.15 });
                ball(0.1, RUST2, -0.35, 0.05, 0.35, { det: 0, v: 0.15 });
            },

            tree(pine) {
                if (pine) {
                    cyl(0.1, 0.15, 0.78, '#4a3c32', 0, 0, 0, { seg: 6, rz: 0.05 });
                    cyl(0.08, 0.1, 0.62, '#3e342c', 0.05, 0.58, 0.02, { rz: 0.62, seg: 5 });
                    cyl(0.075, 0.095, 0.58, '#4a3c32', -0.02, 0.52, 0, { rz: -0.72, ry: 0.5, seg: 5 });
                    cyl(0.07, 0.09, 0.5, '#5a4638', 0, 0.62, 0.03, { rx: 0.78, seg: 5 });
                    cyl(0.08, 0.1, 0.55, '#3e342c', 0.02, 0.78, 0, { rz: -0.18, seg: 5 });
                    return;
                }
                cyl(0.07, 0.11, 0.62, '#5a4030', 0, 0, 0, { seg: 6 });
                ball(0.36, '#7a7d55', 0.02, 1.0, 0, { det: 0, sy: 0.7, v: 0.1 });
                ball(0.28, '#8a865c', 0.24, 0.84, 0.12, { det: 0, v: 0.1 });
                ball(0.26, '#656844', -0.22, 0.82, -0.1, { det: 0, v: 0.1 });
                ball(0.25, '#6e7248', 0.06, 1.18, -0.04, { det: 0, sy: 0.8, v: 0.08 });
            },
            field() {
                box(0.96, 0.04, 0.96, '#9a7848', 0, 0, 0, { v: 0.08 });
                for (const [x, z] of [[-0.24, -0.18], [0.22, -0.14], [-0.02, 0.18]]) {
                    box(0.32, 0.1, 0.24, WOOD, x, 0.04, z, { v: 0.1 });
                    box(0.28, 0.09, 0.2, pick(['#8a8a4a', '#6e7a3e', '#9a8a48']), x, 0.14, z, { v: 0.12 });
                }
            },
            rock() {
                box(0.52, 0.3, 0.4, '#8a867e', 0, 0, 0, { ry: 0.25, v: 0.14 });
                box(0.28, 0.16, 0.22, '#6e6a64', 0.16, 0.18, 0.06, { rz: 0.3, v: 0.1 });
                cyl(0.05, 0.05, 0.18, RUST, -0.1, 0.22, 0.04, { rz: 0.45, seg: 4 });
            },
            crag() {
                box(0.55, 1.4, 0.32, '#7a7872', -0.12, 0, 0.02, { rz: 0.2, v: 0.1 });
                box(0.85, 0.26, 0.58, '#6a6760', 0.16, 0, 0.02, { v: 0.12 });
                box(0.22, 0.42, 0.2, '#8a8680', 0.32, 0, -0.22, { rz: -0.35 });
                cyl(0.05, 0.05, 0.26, RUST, -0.08, 0.85, 0.06, { rz: 0.35, seg: 4 });
            },
            deadTree() {
                cyl(0.12, 0.16, 0.58, '#2a2420', 0, 0, 0, { seg: 6 });
                cyl(0.08, 0.11, 0.48, '#2a2420', 0.02, 0.48, 0, { rz: 0.35, seg: 5 });
                cyl(0.075, 0.095, 0.5, '#3a3028', -0.02, 0.38, 0, { rz: 0.95, seg: 5 });
                cyl(0.07, 0.09, 0.44, '#2a2420', 0, 0.36, 0.02, { rz: -1.05, ry: 0.6, seg: 5 });
                cyl(0.07, 0.085, 0.4, '#3a3028', 0, 0.42, 0, { rx: 1.0, seg: 5 });
                ball(0.16, '#1a1614', 0.02, 0.92, 0, { det: 0 });
            },
            ruin() {
                box(0.24, 0.75, 0.16, SHEET2, -0.14, 0, -0.02, { rz: 0.08, v: 0.12 });
                box(0.07, 0.7, 0.4, RUST, 0.16, 0, 0.06, { rz: -0.95 });
                box(0.26, 0.14, 0.22, '#5c5a56', -0.02, 0, 0.24, { v: 0.12 });
                ball(0.12, '#6a6560', 0.2, 0.05, -0.16, { det: 0, v: 0.15 });
            },
            person(coat, hair) {
                cyl(0.15, 0.18, 0.4, coat, 0, 0, 0, { seg: 7 });
                box(0.2, 0.12, 0.1, '#3a342e', -0.02, 0.22, -0.08);
                ball(0.085, '#e0b090', 0, 0.48, 0.03, { det: 0 });
                ball(0.09, hair, 0, 0.54, -0.01, { det: 0, sy: 0.72 });
                box(0.12, 0.05, 0.06, IRON2, 0, 0.5, 0.07);
                box(0.18, 0.06, 0.12, '#2a2420', 0, 0, 0.02);
            },
            lamp(big) {
                if (big) {
                    box(0.2, 0.1, 0.2, '#5a5854', 0, 0, 0, { v: 0.08 });
                    cyl(0.055, 0.07, 1.05, IRON, 0, 0.1, 0, { seg: 6 });
                    cyl(0.16, 0.14, 0.24, RUST2, 0, 1.05, 0, { seg: 7, v: 0.1 });
                    ball(0.12, '#ff9a3c', 0, 1.31, 0, { det: 0, b: 'lamp', v: 0 });
                    ball(0.06, '#ffd29a', 0.03, 1.42, 0, { det: 0, b: 'lamp', v: 0 });
                    addLamp(0, 1.22, 0, '#ff7a3a');
                    return;
                }
                brazier(0, 0, false);
            },
            wall() {
                box(0.08, 1.05, 0.98, SHEET, -0.22, 0, 0, { v: 0.1 });
                for (let i = 0; i < 4; i++) box(0.04, 1.05, 0.05, IRON, -0.27, 0, -0.36 + i * 0.24);
                place(0.02, 0, 0.02, 0.05, () => hulk(pick([RUST, '#4e5848', '#3a4a62', '#6a5a3a'])));
                place(0.1, 0.26, -0.02, -0.18, () => hulk(pick([SHEET3, RUST2, '#5a4030'])));
                for (const z of [-0.32, 0, 0.32]) box(0.08, 0.42, 0.08, IRON2, 0.16, 0.7, z, { rz: -0.5 });
            },
            wallTower() {
                box(1.0, 0.4, 1.0, SAND, 0, 0, 0, { v: 0.08 });
                for (let i = 0; i < 3; i++) for (const x of [-0.28, 0.28]) box(0.26, 0.14, 0.32, i % 2 ? SAND2 : SAND, x, 0.4 + i * 0.13, 0, { v: 0.06 });
                for (const x of [-1, 1]) for (const z of [-1, 1]) box(0.1, 2.15, 0.1, IRON, x * 0.36, 0.15, z * 0.36);
                box(0.85, 0.08, 0.85, WOOD, 0, 1.15, 0);
                box(0.9, 0.08, 0.9, SHEET, 0, 2.15, 0);
                box(0.8, 0.08, 0.08, RUST, 0, 1.5, 0.36);
                box(0.8, 0.08, 0.08, RUST, 0, 1.5, -0.36);
                box(0.08, 0.08, 0.8, RUST, 0.36, 1.5, 0);
                box(0.08, 0.08, 0.8, RUST, -0.36, 1.5, 0);
                box(0.55, 0.4, 0.55, SHEET2, 0, 2.23, 0, { v: 0.06 });
                win(0.28, 2.43, 0, 0.22, 0.18, true, 'x', 1);
                drum(0, 1.23, 0.2, RUST2);
            },
            gate() {
                for (const s of [-1, 1]) place(0, 0, s * 0.78, 0, () => {
                    box(0.52, 0.45, 0.5, SAND, 0, 0, 0, { v: 0.08 });
                    box(0.4, 1.85, 0.38, SHEET2, 0, 0.45, 0, { v: 0.08 });
                    box(0.5, 0.1, 0.48, RUST, 0, 2.25, 0);
                    win(0.22, 1.45, 0, 0.16, 0.2, true, 'x', 1);
                });
                box(0.64, 0.4, 2.1, BUS, 0, 2.3, 0, { v: 0.06 });
                box(0.66, 0.07, 2.12, WOOD3, 0, 2.42, 0);
                for (const z of [-0.55, 0, 0.55]) {
                    box(0.05, 0.26, 0.38, FRAME, 0.32, 2.48, z, { mid: 1 });
                    box(0.04, 0.18, 0.28, GLOW, 0.35, 2.48, z, { mid: 1, b: 'lit', v: 0 });
                }
                box(0.08, 1.6, 0.5, SHEET, 0.14, 0, -0.32, { ry: 0.42 });
                box(0.08, 1.6, 0.5, RUST, 0.14, 0, 0.32, { ry: -0.38 });
                box(0.14, 0.12, 0.14, '#ffb060', 0, 2.7, 0.35, { b: 'lamp', v: 0 });
                addLamp(0, 2.76, 0.35, '#ff7a3a');
            },
            bridge(length) {
                const half = length / 2 + 0.28, n = 4 + length * 2;
                for (const e of [-1, 1]) box(0.95, 0.38, 0.26, '#5a5854', 0, 0, e * half, { v: 0.1 });
                for (const s of [-1, 1]) box(0.1, 0.12, half * 2, IRON, s * 0.38, 0.28, 0);
                for (let i = 0; i < n; i++) {
                    const z = -half + (i + 0.5) * (half * 2 / n);
                    box(0.78, 0.06, half * 2 / n * 1.08, i % 2 ? WOOD : WOOD2, 0, 0.38, z, { v: 0.12 });
                }
                for (const s of [-1, 1]) {
                    box(0.07, 0.08, half * 2, IRON2, s * 0.4, 0.46, 0);
                    for (let i = 0; i < length + 2; i++) {
                        const z = -half + i * (half * 2) / (length + 1);
                        box(0.08, 0.28, 0.08, IRON, s * 0.4, 0.44, z);
                    }
                }
                place(0.28, 0.38, half - 0.02, 0, () => brazier(0, 0, true));
            },
            well() {
                cyl(0.4, 0.46, 0.24, '#5a4636', 0, 0, 0, { seg: 8, v: 0.1 });
                cyl(0.28, 0.28, 0.04, '#1a1814', 0, 0.22, 0, { seg: 8, b: 'dark', v: 0 });
                for (const s of [-1, 1]) box(0.08, 0.74, 0.08, IRON, s * 0.32, 0, 0);
                box(0.76, 0.07, 0.08, IRON, 0, 0.7, 0);
                box(0.08, 0.06, 0.32, IRON, 0, 0.72, 0.12);
                cyl(0.08, 0.09, 0.14, WOOD, 0, 0, 0.24, { seg: 6 });
                box(0.03, 0.6, 0.03, IRON2, 0, 0.14, 0.24);
                cyl(0.035, 0.035, 0.16, IRON2, 0.2, 0.55, 0, { seg: 5 });
            },
            ship() {
                hull(2.9, 1.05, 0.42, RUST2);
                hull(2.95, 1.12, 0.08, IRON2);
                box(1.7, 0.06, 0.72, '#5c5854', 0.15, 0.42, 0);
                box(0.78, 0.46, 0.62, SHEET, -0.75, 0.44, 0, { v: 0.08 });
                win(-0.35, 0.68, 0.12, 0.22, 0.16, true, 'x', 1);
                cyl(0.05, 0.06, 1.2, WOOD, 0.35, 0.46, 0, { seg: 5 });
                box(0.08, 0.08, 0.7, IRON, 0.35, 1.2, 0);
                box(0.06, 0.7, 0.55, '#c4b49a', 0.42, 0.7, 0, { v: 0.06 });
                cyl(0.07, 0.08, 0.32, RUST, -0.95, 0.9, 0, { seg: 5 });
                cyl(0.1, 0.1, 0.05, IRON2, -0.95, 1.22, 0, { seg: 5 });
                tyreFlat(0.55, 0.28, 0.48);
                tyreFlat(-0.15, 0.28, -0.48);
            },
            boat(color) {
                for (const z of [-0.16, 0.16]) {
                    cyl(0.11, 0.11, 0.85, color, 0, 0.11, z, { rz: Math.PI / 2, mid: 1, seg: 6, v: 0.1 });
                    cyl(0.125, 0.125, 0.05, IRON2, 0.38, 0.11, z, { rz: Math.PI / 2, mid: 1, seg: 5 });
                    cyl(0.125, 0.125, 0.05, IRON2, -0.38, 0.11, z, { rz: Math.PI / 2, mid: 1, seg: 5 });
                }
                box(0.9, 0.05, 0.46, WOOD, 0, 0.22, 0, { v: 0.1 });
                box(0.28, 0.14, 0.24, WOOD2, -0.18, 0.27, 0);
                cyl(0.05, 0.055, 0.4, IRON, 0.18, 0.27, 0, { seg: 5 });
                box(0.45, 0.04, 0.06, WOOD3, 0.05, 0.27, 0.12, { ry: 0.35 });
            },
        };
    },
});
