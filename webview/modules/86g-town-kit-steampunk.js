/* global registerTownKit */

// Style kit: a proud Victorian machine town. Red-brown brick, dark iron, brass and
// copper, patina domes, gears and gaslight. Contract: 86f-town-engine.js.
// Drawn around the origin, standing on y = 0, front facing +x, inside TOWN_LOTS.

registerTownKit({
    id: 'steampunk',
    names: { en: 'Steampunk', ja: 'スチームパンク', 'zh-CN': '蒸汽朋克', 'zh-TW': '蒸汽龐克' },
    themes: ['industrial'],
    ground: { tint: '#6a5e54', mix: 0.4, paving: '#5a534c' },
    light: {
        day: {
            dir: [0.34, 1, 0.5], sun: '#fff6e4', sunPower: 3, up: '#f6ead8', down: '#c8b89a',
            skyPower: 1.25, exposure: 0.66, top: '#e2d0b0', bottom: '#f8f1e2', glow: 0,
        },
        night: {
            dir: [-0.32, 0.86, 0.42], sun: '#9eb4de', sunPower: 0.48, up: '#3d4e78', down: '#2a241c',
            skyPower: 0.74, exposure: 0.74, top: '#10182e', bottom: '#4a3428', glow: 1,
        },
    },
    shapes({ THREE, place, put, box, cyl, ball, four, hull, crate, rnd, pick, addLamp, addSmoke, addBeam }) {
        const BRICK = '#8d3b2c', BRICK_D = '#6a2e24', STONE = '#b3a394';
        const IRON = '#2c3238', IRON_D = '#1a1e22', STEEL = '#5a626a';
        const BRASS = '#d4a84b', COPPER = '#b87333', PATINA = '#3e8f78';
        const SLATE = '#3c434c', GLASS = '#d7e6ee', CREAM = '#e6d5b6', SOOT = '#3a342e';
        const GLOW = '#ffd7a1';

        // Round-headed window. x is the wall face; the pane steps outward along sign * axis.
        function winX(x, y, z, w, h, on) {
            const pane = on ? GLASS : '#b7c6c2', b = on ? 'lit' : 'dark';
            box(0.07, h + 0.08, w + 0.1, IRON, x, y - 0.02, z);
            box(0.05, h, w, pane, x + 0.03, y, z, { b, v: 0 });
            cyl(w / 2, w / 2, 0.05, pane, x + 0.03, y + h, z, { rz: Math.PI / 2, mid: 1, seg: 8, b, v: 0 });
            cyl(w / 2 + 0.045, w / 2 + 0.045, 0.045, IRON, x + 0.02, y + h, z, { rz: Math.PI / 2, mid: 1, seg: 8 });
            box(0.045, h, 0.045, IRON, x + 0.05, y, z);
        }
        function winZ(x, y, z, w, h, on, sign) {
            const pane = on ? GLASS : '#b7c6c2', b = on ? 'lit' : 'dark', o = sign * 0.03;
            box(w + 0.1, h + 0.08, 0.07, IRON, x, y - 0.02, z);
            box(w, h, 0.05, pane, x, y, z + o, { b, v: 0 });
            cyl(w / 2, w / 2, 0.05, pane, x, y + h, z + o, { rx: Math.PI / 2, mid: 1, seg: 8, b, v: 0 });
            cyl(w / 2 + 0.045, w / 2 + 0.045, 0.045, IRON, x, y + h, z + sign * 0.02, { rx: Math.PI / 2, mid: 1, seg: 8 });
            box(0.045, h, 0.045, IRON, x, y, z + sign * 0.05);
        }
        function doorX(x, z, w, h) {
            box(0.08, h, w + 0.12, IRON, x, 0, z);
            box(0.06, h - 0.02, w, '#3a2a24', x + 0.03, 0, z);
            box(0.04, 0.08, w * 0.72, BRASS, x + 0.06, h * 0.55, z);
            cyl(0.045, 0.045, 0.04, BRASS, x + 0.07, h * 0.48, z + w * 0.24, { rz: Math.PI / 2, mid: 1, seg: 6 });
            cyl(w * 0.42, w * 0.42, 0.05, GLASS, x + 0.04, h, z, { rz: Math.PI / 2, mid: 1, seg: 8, b: 'lit', v: 0 });
            cyl(w * 0.5, w * 0.5, 0.045, BRASS, x + 0.02, h, z, { rz: Math.PI / 2, mid: 1, seg: 8 });
            box(0.36, 0.1, w + 0.28, STONE, x + 0.16, 0, z);
        }
        // Toothed disc. axis 'x' faces the front, 'z' faces the side, 'y' lies flat.
        function gear(x, y, z, r, hex, axis) {
            const rx = axis === 'z' ? Math.PI / 2 : 0, rz = axis === 'x' ? Math.PI / 2 : 0;
            cyl(r * 0.76, r * 0.76, 0.08, hex, x, y, z, { rx, rz, mid: 1, seg: 10 });
            cyl(r * 0.2, r * 0.2, 0.1, IRON, x, y, z, { rx, rz, mid: 1, seg: 6 });
            for (let i = 0; i < 8; i++) {
                const a = i / 8 * Math.PI * 2;
                if (axis === 'x') box(0.08, r * 0.4, r * 0.2, hex, x, y + Math.cos(a) * r * 0.9, z + Math.sin(a) * r * 0.9, { rx: a, mid: 1 });
                else if (axis === 'z') box(r * 0.2, r * 0.4, 0.08, hex, x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9, z, { rz: a - Math.PI / 2, mid: 1 });
                else box(r * 0.22, 0.07, r * 0.38, hex, x + Math.cos(a) * r * 0.9, y, z + Math.sin(a) * r * 0.9, { ry: -a, mid: 1 });
            }
        }
        function valve(x, y, z) {
            cyl(0.11, 0.11, 0.05, BRASS, x, y, z, { mid: 1, seg: 8 });
            box(0.24, 0.04, 0.045, BRASS, x, y, z, { mid: 1 });
            box(0.045, 0.04, 0.24, BRASS, x, y, z, { mid: 1 });
        }
        // Frustum roof. top is the cap width as a fraction of the base; small top = a hip.
        function cap(w, d, y, rise, hex, top) {
            const g = new THREE.CylinderGeometry(top * 0.7071, 0.7071, rise, 4, 1);
            g.rotateY(Math.PI / 4);
            g.scale(w, 1, d);
            g.translate(0, rise / 2, 0);
            put(g, hex, 0, y, 0, { v: 0.06 });
            if (top > 0.25) box(w * top, 0.08, d * top, hex, 0, y + rise - 0.02, 0);
        }
        function pots(x, y, z, n, smoke) {
            box(0.14 + n * 0.16, 0.32, 0.28, BRICK_D, x, y, z, { v: 0.08 });
            for (let i = 0; i < n; i++) {
                const px = x + (i - (n - 1) / 2) * 0.16;
                cyl(0.055, 0.072, 0.14, '#6a4034', px, y + 0.32, z, { seg: 6 });
                if (smoke && i === 0) addSmoke(px, y + 0.5, z);
            }
        }
        function parapet(w, d, y) {
            box(w + 0.04, 0.16, 0.08, BRICK, 0, y, d / 2);
            box(w + 0.04, 0.16, 0.08, BRICK, 0, y, -d / 2);
            box(0.08, 0.16, d + 0.04, BRICK, w / 2, y, 0);
            box(0.08, 0.16, d + 0.04, BRICK, -w / 2, y, 0);
        }
        function quoins(w, d, h) {
            for (const a of [-1, 1]) for (const b of [-1, 1]) box(0.12, h, 0.12, STONE, a * (w / 2), 0, b * (d / 2), { v: 0.06 });
        }
        // Brick block, stone plinth, parapet, chimney pots. Returns the wall-top height.
        function terrace(w, d, wall, nPots, smoke) {
            box(w + 0.08, 0.14, d + 0.08, STONE, 0, 0, 0, { v: 0.08 });
            box(w, wall, d, BRICK, 0, 0, 0, { v: 0.07 });
            box(w + 0.04, 0.06, d + 0.04, STONE, 0, wall * 0.46, 0);
            box(w - 0.1, 0.08, d - 0.1, SLATE, 0, wall, 0);
            parapet(w, d, wall);
            pots(-w * 0.28, wall + 0.06, -d * 0.22, nPots, smoke);
            cyl(0.07, 0.07, wall, COPPER, w / 2 - 0.02, 0, d / 2 - 0.02, { seg: 6 });
            box(0.16, 0.1, 0.16, COPPER, w / 2 - 0.02, wall - 0.02, d / 2 - 0.02);
            return wall;
        }
        function clockFace(x, y, r) {
            cyl(r + 0.05, r + 0.05, 0.07, BRASS, x, y, 0.02, { rx: Math.PI / 2, mid: 1, seg: 12 });
            cyl(r, r, 0.05, '#f3efe2', x, y, 0.04, { rx: Math.PI / 2, mid: 1, seg: 12 });
            box(0.035, r * 0.75, 0.025, IRON, x, y, 0.07, { rz: 0.45, mid: 1 });
            box(0.025, r * 0.5, 0.025, IRON, x, y, 0.08, { rz: -0.85, mid: 1 });
            cyl(0.05, 0.05, 0.04, BRASS, x, y, 0.08, { rx: Math.PI / 2, mid: 1, seg: 6 });
        }
        // Envelope rests on a yard-arm; the gondola hangs from that arm by two straps.
        function moor(y, x, z) {
            cyl(0.06, 0.08, 0.68, IRON, x, y, z, { seg: 6 });
            const armY = y + 0.68;
            box(1.05, 0.08, 0.08, IRON, x + 0.28, armY, z);
            const cx = x + 0.32, cy = armY + 0.26;
            const g = new THREE.IcosahedronGeometry(0.24, 0);
            g.scale(1.7, 0.92, 0.92);
            put(g, CREAM, cx, cy, z, { v: 0.03 });
            for (const dx of [-0.14, 0.16]) cyl(0.2, 0.2, 0.05, IRON, cx + dx, cy, z, { rz: Math.PI / 2, mid: 1, seg: 8 });
            box(0.05, 0.22, 0.05, IRON, cx - 0.12, armY - 0.18, z);
            box(0.05, 0.22, 0.05, IRON, cx + 0.12, armY - 0.18, z);
            box(0.42, 0.16, 0.18, BRICK_D, cx, armY - 0.34, z);
            box(0.16, 0.08, 0.03, GLASS, cx, armY - 0.26, z + 0.09, { b: 'lit', v: 0 });
            gear(cx - 0.38, cy, z, 0.14, BRASS, 'x');
        }
        function tank(x, y, z, hex) {
            cyl(0.12, 0.12, 0.46, '#d5e8ea', x, y, z, { seg: 8, b: 'dark', v: 0 });
            cyl(0.085, 0.085, 0.34, hex, x, y + 0.05, z, { seg: 8, b: 'neon', v: 0 });
            cyl(0.135, 0.135, 0.05, BRASS, x, y + 0.44, z, { seg: 8 });
            cyl(0.135, 0.135, 0.04, BRASS, x, y, z, { seg: 8 });
        }
        function sawtooth(w, d, y, n) {
            const step = w / n, rise = 0.46;
            box(w, 0.08, d, SLATE, 0, y - 0.02, 0);
            for (let i = 0; i < n; i++) {
                const x0 = -w / 2 + i * step, run = step * 0.78, L = Math.hypot(rise, run), ang = Math.atan2(rise, run);
                box(0.07, rise, d * 0.9, GLASS, x0 + run, y, 0, { b: 'lit', v: 0 });
                box(0.09, rise + 0.06, 0.07, IRON, x0 + run, y, d * 0.46);
                box(0.09, rise + 0.06, 0.07, IRON, x0 + run, y, -d * 0.46);
                box(L, 0.07, d, '#3a4048', x0 + run / 2, y + rise / 2, 0, { rz: ang, mid: 1, v: 0.06 });
            }
        }
        function flywheel(x, y, z, r) {
            cyl(r, r, 0.1, IRON, x, y, z, { rx: Math.PI / 2, mid: 1, seg: 12 });
            cyl(r * 0.84, r * 0.84, 0.12, '#4a342c', x, y, z, { rx: Math.PI / 2, mid: 1, seg: 12 });
            for (let i = 0; i < 4; i++) box(r * 1.6, 0.07, 0.08, BRASS, x, y, z + 0.07, { rz: i * Math.PI / 4, mid: 1 });
            cyl(r * 0.16, r * 0.16, 0.16, BRASS, x, y, z, { rx: Math.PI / 2, mid: 1, seg: 8 });
            box(0.16, y - r + 0.04, 0.18, IRON, x, 0, z);
        }
        function planter() {
            box(0.52, 0.22, 0.52, IRON, 0, 0, 0);
            box(0.58, 0.06, 0.58, BRASS, 0, 0.22, 0);
            cyl(0.065, 0.09, 0.5, '#5a4034', 0, 0.24, 0, { seg: 6 });
        }

        return {
            house(site) {
                const i = site ? site.variant || 0 : 0;
                const wall = i === 3 ? 1.2 : 1.72;
                terrace(1.72, 1.64, wall, i === 1 ? 3 : 2, i === 0);
                const fx = 0.86;
                doorX(fx, -0.28, 0.38, i === 3 ? 0.78 : 0.86);
                if (i !== 2) winX(fx, 0.4, 0.32, 0.34, 0.5, true);
                if (wall > 1.4) winX(fx, 1.12, -0.22, 0.32, 0.4, true);
                winZ(0.15, wall > 1.4 ? 1.1 : 0.48, 0.82, 0.32, 0.4, true, 1);
                winZ(-0.2, 0.46, -0.82, 0.3, 0.42, rnd() < 0.7, -1);
                if (i === 2) {
                    box(0.26, 0.62, 0.7, BRICK, fx + 0.06, 0.32, 0.28);
                    box(0.08, 0.48, 0.56, GLASS, fx + 0.16, 0.38, 0.28, { b: 'lit', v: 0 });
                    box(0.1, 0.06, 0.74, BRASS, fx + 0.16, 0.88, 0.28);
                }
                if (i === 3) {
                    cyl(0.16, 0.16, 0.62, IRON, 0.1, 0.16, 0.82, { rz: Math.PI / 2, mid: 1, seg: 8 });
                    valve(0.1, 0.34, 0.82);
                }
                quoins(1.72, 1.64, wall);
            },
            inn() {
                const w = 2.55, d = 2.45, wall = 1.62, fx = w / 2;
                box(w + 0.1, 0.14, d + 0.1, STONE, 0, 0, 0, { v: 0.08 });
                box(w, wall, d, BRICK, 0, 0, 0, { v: 0.06 });
                box(w + 0.06, 0.08, d + 0.06, STONE, 0, 0.9, 0);
                quoins(w, d, wall);
                cap(w + 0.08, d + 0.08, wall, 0.7, SLATE, 0.56);
                pots(-0.55, wall + 0.74, -0.5, 2, false);
                for (const z of [-0.72, 0, 0.72]) box(0.07, 0.9, 0.07, IRON, fx + 0.16, 0, z);
                box(0.26, 0.07, 1.7, IRON, fx + 0.06, 0.9, 0);
                box(0.06, 0.28, 1.7, IRON, fx + 0.16, 0.97, 0);
                doorX(fx, 0, 0.46, 0.92);
                winX(fx, 0.38, -0.62, 0.36, 0.46, true);
                winX(fx, 0.38, 0.62, 0.36, 0.46, true);
                winX(fx, 1.08, -0.55, 0.3, 0.36, true);
                winX(fx, 1.08, 0.55, 0.3, 0.36, true);
                winZ(0.2, 1.05, d / 2, 0.34, 0.38, true, 1);
                winZ(-0.35, 1.05, -d / 2, 0.34, 0.38, true, -1);
                box(0.28, 0.32, 0.26, BRICK, 1.0, 1.88, 0.42);
                box(0.06, 0.2, 0.16, GLASS, 1.12, 1.94, 0.42, { b: 'lit', v: 0 });
                box(0.34, 0.06, 0.32, IRON, 1.02, 2.18, 0.42, { rz: -0.3, mid: 1 });
                box(0.28, 0.32, 0.26, BRICK, 1.0, 1.88, -0.42);
                box(0.06, 0.2, 0.16, GLASS, 1.12, 1.94, -0.42, { b: 'lit', v: 0 });
                box(0.34, 0.06, 0.32, IRON, 1.02, 2.18, -0.42, { rz: -0.3, mid: 1 });
                box(0.14, 0.22, 0.14, GLOW, fx, 0.62, 0.38, { b: 'lamp', v: 0 });
                addLamp(fx, 0.74, 0.38, '#ffb15a');
                moor(wall + 0.74, -0.15, 0.28);
            },
            shop(site) {
                const i = site ? site.variant || 0 : 0;
                const w = 2.6, d = 1.74, wall = 2.15, fx = w / 2;
                const cloth = [BRASS, COPPER, PATINA, '#c4553a'][i];
                box(w + 0.08, 0.14, d + 0.08, STONE, 0, 0, 0, { v: 0.08 });
                box(w, wall, d, i === 2 ? '#7a3a30' : BRICK, 0, 0, 0, { v: 0.06 });
                box(w + 0.04, 0.07, d + 0.04, STONE, 0, 1.12, 0);
                box(w - 0.08, 0.08, d - 0.08, SLATE, 0, wall, 0);
                parapet(w, d, wall);
                doorX(fx, -0.48, 0.4, 0.9);
                winX(fx, 0.28, 0.28, 0.7, 0.72, true);
                box(0.34, 0.06, 1.15, COPPER, fx + 0.1, 1.08, 0.22, { rz: -0.18, mid: 1 });
                winX(fx, 1.4, -0.28, 0.32, 0.46, true);
                winX(fx, 1.4, 0.32, 0.28, 0.4, rnd() < 0.8);
                place(fx, 0, 0, Math.PI / 2, () => clockFace(0.15, 1.62, 0.24));
                gear(fx + 0.1, 1.78, 0.52, 0.4, cloth, 'x');
                box(0.16, 0.16, 0.16, IRON, fx - 0.02, 1.5, 0.52);
                winZ(0.3, 1.35, d / 2, 0.32, 0.42, true, 1);
                cyl(0.06, 0.08, 0.4, COPPER, -0.7, wall, -0.35, { seg: 6 });
            },
            market({ stalls }) {
                const goods = (kind) => {
                    if (kind === 0) {
                        for (const gz of [-0.24, 0.02, 0.26]) gear(0.12, 0.54, gz, 0.13, gz === 0.02 ? COPPER : BRASS, 'y');
                    } else if (kind === 1) {
                        for (const gz of [-0.22, 0.02, 0.24]) {
                            cyl(0.08, 0.09, 0.2, pick(['#3dff9a', '#ffb03a', '#7ec8ff']), 0.12, 0.49, gz, { seg: 7, b: 'neon', v: 0 });
                            cyl(0.1, 0.1, 0.04, BRASS, 0.12, 0.67, gz, { seg: 7 });
                        }
                    } else {
                        crate(0.05, -0.16, 0.2, 0.49);
                        crate(0.12, 0.16, 0.16, 0.49);
                        ball(0.12, SOOT, 0.14, 0.574, 0.28, { det: 0, sy: 0.7 });
                    }
                };
                for (const [kind, z] of stalls) place(0, 0, z, 0, () => {
                    const wz = 0.92, dx = 0.88, h = 1, rise = 0.2, run = dx / 2;
                    const L = Math.hypot(rise, run), ang = Math.atan2(rise, run);
                    for (const a of [-1, 1]) for (const b of [-1, 1]) box(0.06, h, 0.06, IRON, b * (dx / 2 - 0.03), 0, a * (wz / 2 - 0.03));
                    box(0.06, 0.74, wz - 0.06, BRICK_D, -dx / 2 + 0.04, 0, 0);
                    box(0.34, 0.42, wz - 0.14, IRON, 0.08, 0, 0);
                    box(0.4, 0.07, wz - 0.08, '#8a6848', 0.1, 0.42, 0);
                    box(0.07, 0.07, wz, BRASS, 0, h + rise, 0);
                    for (const s of [-1, 1]) {
                        box(L, 0.045, wz - 0.02, GLASS, s * run / 2, h + rise / 2, 0, { rz: -s * ang, mid: 1, b: 'lit', v: 0 });
                        box(L, 0.04, 0.045, IRON, s * run / 2, h + rise / 2, wz / 2 - 0.02, { rz: -s * ang, mid: 1 });
                    }
                    goods(kind);
                    if (kind === 1) {
                        cyl(0.03, 0.03, 0.2, IRON, 0, 1.0, 0, { seg: 5 });
                        box(0.14, 0.16, 0.14, GLOW, 0, 0.84, 0, { b: 'lamp', v: 0 });
                        addLamp(0, 0.92, 0, '#ffb15a');
                    }
                });
                box(0.08, 0.08, stalls.length - 0.05, IRON, 0, 1.16, 0);
            },
            warehouse() {
                const w = 3.55, d = 1.72, wall = 1.55, fx = w / 2;
                box(w + 0.08, 0.12, d + 0.08, STONE, 0, 0, 0, { v: 0.08 });
                box(w, wall, d, BRICK, 0, 0, 0, { v: 0.07 });
                box(w + 0.04, 0.08, d + 0.04, IRON, 0, wall - 0.02, 0);
                sawtooth(w - 0.05, d + 0.06, wall, 4);
                doorX(fx, 0, 0.7, 1.05);
                for (const x of [-1.15, -0.35, 0.45]) winZ(x, 0.7, d / 2, 0.28, 0.4, true, 1);
                for (const x of [-0.8, 0.15]) winZ(x, 0.72, -d / 2, 0.28, 0.38, rnd() < 0.6, -1);
                for (const x of [-1.2, 0.2]) {
                    box(0.08, 0.85, 0.08, IRON, x, 0.55, d / 2 + 0.02, { rz: 0.65, mid: 1 });
                    box(0.08, 0.85, 0.08, IRON, x, 0.55, d / 2 + 0.02, { rz: -0.65, mid: 1 });
                }
                cyl(0.1, 0.14, 0.55, IRON, -1.3, wall + 0.4, -0.4, { seg: 7 });
                cyl(0.18, 0.18, 0.08, BRASS, -1.3, wall + 0.9, -0.4, { seg: 7 });
                crate(fx + 0.05, 0.55, 0.32);
                crate(fx + 0.1, 0.22, 0.24, 0.32);
            },
            workshop() {
                const hx = -0.35, hw = 2.05, hd = 1.7, wall = 1.6, front = hx + hw / 2;
                box(hw + 0.08, 0.12, hd + 0.08, STONE, hx, 0, 0, { v: 0.08 });
                box(hw, wall, hd, BRICK, hx, 0, 0, { v: 0.07 });
                box(hw + 0.06, 0.08, hd + 0.06, IRON, hx, wall, 0);
                cap(hw, hd, wall, 0.28, SLATE, 0.2);
                winZ(hx, 0.75, -hd / 2, 0.32, 0.42, true, -1);
                place(front, 0, -0.42, Math.PI / 2, () => {
                    box(0.62, 0.55, 0.1, IRON, 0, 0.2, 0);
                    box(0.4, 0.36, 0.06, '#ff9a3c', 0, 0.26, 0.04, { b: 'lamp', v: 0 });
                    cyl(0.2, 0.2, 0.06, '#ff9a3c', 0, 0.62, 0.04, { rx: Math.PI / 2, mid: 1, seg: 8, b: 'lamp', v: 0 });
                });
                addLamp(front + 0.16, 0.55, -0.42, '#ff9a3c');
                const by = 0.5, br = 0.3, bx = 0.94, bz = 0.32;
                cyl(br, br, 0.95, '#4a453e', bx, by, bz, { rx: Math.PI / 2, mid: 1, seg: 10 });
                for (const dz of [-0.28, 0.28]) cyl(br + 0.03, br + 0.03, 0.06, BRASS, bx, by, bz + dz, { rx: Math.PI / 2, mid: 1, seg: 10 });
                ball(0.26, '#5a5048', bx, by, bz + 0.38, { det: 0 });
                box(0.16, by - br, 0.32, IRON, bx, 0, bz - 0.22);
                box(0.16, by - br, 0.32, IRON, bx, 0, bz + 0.22);
                cyl(0.07, 0.07, 0.26, IRON, bx, by + br, bz, { seg: 6 });
                valve(bx, by + br + 0.26, bz);
                cyl(0.08, 0.08, 0.04, '#ffb060', bx + 0.26, by, bz, { rz: Math.PI / 2, mid: 1, seg: 8, b: 'neon', v: 0 });
                flywheel(-0.2, 0.56, 0.9, 0.48);
                cyl(0.08, 0.08, 0.28, IRON, -0.2, 0.56, 0.74, { rx: Math.PI / 2, mid: 1, seg: 6 });
                cyl(0.2, 0.24, 2.15, BRICK, -1.22, 0, -0.4, { seg: 8, v: 0.1 });
                cyl(0.28, 0.28, 0.1, IRON, -1.22, 2.15, -0.4, { seg: 8 });
                cyl(0.14, 0.18, 0.14, SOOT, -1.22, 2.25, -0.4, { seg: 7 });
                addSmoke(-1.22, 2.44, -0.4);
                ball(0.13, '#2a2622', 0.4, 0.09, -0.9, { det: 0, sy: 0.7 });
                ball(0.11, '#2a2622', 0.58, 0.07, -0.78, { det: 0, sy: 0.65 });
            },
            tower(site) {
                const beacon = Boolean(site && site.beacon);
                box(1.7, 0.24, 1.7, STONE, 0, 0, 0, { v: 0.08 });
                box(1.28, 2.55, 1.28, BRICK, 0, 0.16, 0, { v: 0.06 });
                box(1.4, 0.08, 1.4, BRASS, 0, 2.64, 0);
                box(1.52, 0.95, 1.52, BRICK_D, 0, 2.72, 0, { v: 0.05 });
                box(1.64, 0.08, 1.64, IRON, 0, 2.68, 0);
                for (const a of [-1, 1]) for (const b of [-1, 1]) box(0.08, 0.28, 0.08, IRON, a * 0.7, 2.76, b * 0.7);
                box(1.5, 0.06, 0.06, IRON, 0, 2.98, 0.74);
                box(1.5, 0.06, 0.06, IRON, 0, 2.98, -0.74);
                box(0.06, 0.06, 1.5, IRON, 0.74, 2.98, 0);
                box(0.06, 0.06, 1.5, IRON, -0.74, 2.98, 0);
                four(1.5, 1.5, () => clockFace(0, 3.2, 0.32));
                four(1.28, 1.28, (s) => { if (s !== 1) winZ(0, 1.35, 0, 0.3, 0.55, true, 1); });
                doorX(0.64, 0, 0.4, 0.82);
                winX(0.64, 1.55, 0, 0.28, 0.46, true);
                if (beacon) {
                    cyl(0.22, 0.28, 0.26, IRON, 0, 3.67, 0, { seg: 8 });
                    box(0.2, 0.16, 0.2, STEEL, 0, 3.93, 0);
                    cyl(0.11, 0.15, 0.32, '#fff6d8', 0.18, 4.08, 0, { rz: Math.PI / 2, mid: 1, seg: 8, b: 'lamp', v: 0 });
                    addBeam(0.38, 4.08, 0);
                    addLamp(0.22, 4.08, 0, '#fff1c4');
                } else {
                    cap(0.7, 0.7, 3.67, 0.4, PATINA, 0.15);
                    cyl(0.05, 0.07, 0.22, BRASS, 0, 4.05, 0, { seg: 6 });
                    ball(0.07, BRASS, 0, 4.3, 0, { det: 0 });
                }
            },
            shrine() {
                box(2.6, 0.14, 2.35, STONE, -0.1, 0, 0, { v: 0.08 });
                box(2.15, 1.32, 2.0, BRICK, -0.2, 0.14, 0, { v: 0.06 });
                box(2.25, 0.08, 2.1, BRASS, -0.2, 1.46, 0);
                for (const z of [-0.82, 0.82]) cyl(0.09, 0.1, 1.32, COPPER, 0.85, 0.14, z, { seg: 8 });
                cyl(0.9, 0.98, 0.32, BRICK_D, -0.2, 1.5, 0, { seg: 12 });
                const dome = new THREE.SphereGeometry(0.9, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
                put(dome, PATINA, -0.2, 1.82, 0, { v: 0.05 });
                cyl(0.62, 0.62, 0.06, BRASS, -0.2, 2.15, 0, { seg: 12 });
                cyl(0.05, 0.08, 0.28, BRASS, -0.2, 2.72, 0, { seg: 6 });
                ball(0.08, BRASS, -0.2, 3.04, 0, { det: 0 });
                gear(0.9, 0.82, 0, 0.4, PATINA, 'x');
                cyl(0.16, 0.16, 0.08, GLASS, 0.96, 0.82, 0, { rz: Math.PI / 2, mid: 1, seg: 10, b: 'lit', v: 0 });
                winZ(-0.35, 0.5, 1.0, 0.32, 0.48, true, 1);
                winZ(-0.35, 0.5, -1.0, 0.32, 0.48, true, -1);
                box(0.55, 0.1, 1.05, STONE, 1.1, 0, 0);
                box(0.36, 0.1, 0.72, STONE, 1.28, 0.1, 0);
                box(0.12, 0.2, 0.12, GLOW, 0.95, 0.55, 0.55, { b: 'lamp', v: 0 });
                addLamp(0.95, 0.65, 0.55, '#ffb15a');
            },
            clinic() {
                const w = 1.74, d = 1.64, wall = 1.7, fx = w / 2;
                box(w + 0.08, 0.12, d + 0.08, STONE, 0, 0, 0, { v: 0.08 });
                box(w, wall, d, '#f0e2cc', 0, 0, 0, { v: 0.04 });
                box(w + 0.02, 0.4, d + 0.02, BRICK, 0, 0, 0, { v: 0.08 });
                cap(w + 0.06, d + 0.06, wall, 0.48, PATINA, 0.12);
                cyl(0.07, 0.09, 0.32, COPPER, 0, wall + 0.42, 0, { seg: 6 });
                doorX(fx, -0.4, 0.36, 0.84);
                winX(fx, 0.95, 0.15, 0.7, 0.42, true);
                box(0.2, 0.08, 1.1, IRON, fx - 0.04, 0.82, 0.1);
                tank(fx - 0.02, 0.9, -0.28, '#3dff9a');
                tank(fx - 0.02, 0.9, 0.1, '#ffb03a');
                tank(fx - 0.02, 0.9, 0.46, '#7ec8ff');
                box(0.16, 0.05, 0.06, IRON, fx - 0.04, 1.38, -0.55);
                box(0.05, 0.14, 0.05, IRON, fx + 0.02, 1.24, -0.55);
                ball(0.1, BRASS, fx + 0.02, 1.18, -0.55, { det: 0, sy: 0.5 });
                cyl(0.03, 0.03, 0.16, BRASS, fx + 0.06, 1.2, -0.55, { rz: 0.45, seg: 5 });
                winZ(0, 1.05, d / 2, 0.3, 0.36, true, 1);
            },
            barracks() {
                const w = 2.5, d = 1.66, wall = 1.58, fx = w / 2;
                box(w + 0.06, 0.12, d + 0.06, IRON_D, 0, 0, 0);
                box(w, wall, d, IRON, 0, 0.08, 0, { v: 0.05 });
                for (const y of [0.4, 0.85, 1.3]) box(w + 0.04, 0.06, d + 0.04, STEEL, 0, y, 0);
                for (const a of [-1, 1]) for (const b of [-1, 1]) box(0.14, 0.14, 0.14, STEEL, a * (w / 2 - 0.02), 0.2, b * (d / 2 - 0.02));
                doorX(fx, -0.35, 0.42, 0.9);
                gear(fx + 0.02, 0.55, -0.2, 0.14, BRASS, 'x');
                for (const z of [0.15, 0.5]) winX(fx, 0.7, z, 0.16, 0.36, true);
                winZ(-0.3, 0.75, d / 2, 0.18, 0.34, true, 1);
                winZ(0.4, 0.75, -d / 2, 0.18, 0.34, true, -1);
                cyl(0.32, 0.36, 2.2, IRON, 1.02, 0, 0.52, { seg: 8, v: 0.05 });
                cyl(0.42, 0.28, 0.16, STEEL, 1.02, 2.2, 0.52, { seg: 8 });
                cyl(0.07, 0.07, 0.18, BRASS, 1.02, 2.36, 0.52, { seg: 6 });
                winX(1.32, 1.4, 0.52, 0.16, 0.28, true);
                box(0.08, 0.7, 0.55, '#6e2a28', fx + 0.04, 0.7, 0.55, { v: 0 });
            },
            ruins() {
                box(1.7, 0.1, 1.6, SOOT, 0, 0, 0, { v: 0.12 });
                box(1.35, 1.2, 0.24, BRICK, -0.05, 0, -0.55, { v: 0.14 });
                box(0.22, 0.65, 0.7, BRICK_D, 0.55, 0, -0.28, { v: 0.12 });
                winZ(-0.15, 0.45, -0.4, 0.3, 0.42, true, 1);
                box(0.2, 0.16, 0.55, BRICK, 0.15, 1.05, -0.55, { rz: 0.4, ry: 0.4 });
                cyl(0.26, 0.26, 0.9, IRON, 0.1, 0.26, 0.22, { rz: Math.PI / 2, mid: 1, seg: 8 });
                cyl(0.3, 0.3, 0.06, BRASS, 0.1, 0.26, 0.22, { rz: Math.PI / 2, mid: 1, seg: 8 });
                cyl(0.14, 0.18, 0.45, BRICK, -0.55, 0, 0.35, { seg: 6 });
                cyl(0.07, 0.07, 0.55, COPPER, -0.2, 0.07, 0.55, { rz: Math.PI / 2, mid: 1, seg: 6 });
                gear(0.45, 0.05, 0.45, 0.24, BRASS, 'y');
                for (let k = 0; k < 5; k++) ball(0.08 + rnd() * 0.05, k % 2 ? IRON : BRICK, (rnd() - 0.5) * 1.3, 0.06, (rnd() - 0.5) * 1.1, { det: 0, v: 0.2 });
            },

            tree(pine) {
                planter();
                if (pine) {
                    cyl(0.16, 0.4, 0.48, '#1e5a38', 0, 0.5, 0, { seg: 8, v: 0.08 });
                    cyl(0, 0.28, 0.46, '#267248', 0, 0.88, 0, { seg: 7, v: 0.08 });
                    return;
                }
                if (rnd() < 0.5) {
                    box(0.72, 0.5, 0.72, '#24643c', 0, 0.62, 0, { v: 0.1 });
                    box(0.54, 0.24, 0.54, '#2e7a4a', 0, 1.06, 0, { v: 0.08 });
                } else {
                    ball(0.38, '#2f6b3e', 0, 1.02, 0, { det: 0, sy: 0.8, v: 0.08 });
                    ball(0.28, '#3d7c4c', 0.16, 0.86, 0.08, { det: 0, v: 0.08 });
                    ball(0.26, '#245636', -0.14, 0.9, -0.06, { det: 0, v: 0.08 });
                }
            },
            field() {
                box(0.96, 0.06, 0.96, '#4a4034', 0, 0, 0, { v: 0.08 });
                box(1, 0.08, 0.06, IRON, 0, 0, 0.47);
                box(1, 0.08, 0.06, IRON, 0, 0, -0.47);
                box(0.06, 0.08, 1, IRON, 0.47, 0, 0);
                box(0.06, 0.08, 1, IRON, -0.47, 0, 0);
                for (let i = 0; i < 3; i++) box(0.78, 0.14, 0.16, i === 1 ? '#c4a24a' : '#3f7a3a', 0, 0.06, -0.26 + i * 0.26, { v: 0.1 });
            },
            rock() {
                ball(0.28, '#3a3834', 0, 0.14, 0, { det: 0, sy: 0.7, v: 0.15 });
                ball(0.16, '#4a4038', 0.18, 0.08, 0.06, { det: 0, v: 0.12 });
                cyl(0.22, 0.22, 0.05, IRON, 0.02, 0.16, 0, { seg: 6 });
            },
            crag() {
                cyl(0.12, 0.4, 1.4, '#4a463e', 0, 0, 0, { seg: 5, v: 0.12 });
                cyl(0.08, 0.26, 0.9, '#3c3834', 0.3, 0, 0.1, { seg: 5, rz: -0.1, v: 0.1 });
                cyl(0.06, 0.18, 0.5, '#5a5348', -0.24, 0, -0.08, { seg: 4, rz: 0.12, v: 0.1 });
                box(0.4, 0.08, 0.16, '#6e5c48', 0.06, 0.7, 0.1, { ry: 0.35 });
            },
            deadTree() {
                cyl(0.08, 0.12, 0.72, '#2c2622', 0, 0, 0, { seg: 6 });
                cyl(0.05, 0.07, 0.36, '#2c2622', 0, 0.55, 0, { seg: 5, rz: -0.9 });
                cyl(0.05, 0.065, 0.32, '#3a3028', 0, 0.5, 0, { seg: 5, rx: 0.85 });
                cyl(0.14, 0.14, 0.08, IRON, 0, 0.18, 0, { seg: 6 });
            },
            ruin() {
                box(0.28, 0.7, 0.42, BRICK, -0.08, 0, 0, { v: 0.12 });
                box(0.16, 0.14, 0.16, IRON, 0, 0.7, 0);
                cyl(0.18, 0.18, 0.06, BRASS, 0.18, 0.08, -0.12, { rx: 0.5, mid: 1, seg: 8 });
                cyl(0.06, 0.06, 0.4, IRON, 0.05, 0.06, 0.2, { rz: Math.PI / 2, mid: 1, seg: 5 });
            },
            person(coat, hair) {
                box(0.1, 0.08, 0.16, IRON_D, -0.05, 0, 0.02);
                box(0.1, 0.08, 0.16, IRON_D, 0.05, 0, 0.02);
                cyl(0.08, 0.09, 0.26, '#2a2420', 0, 0.06, 0, { seg: 6 });
                cyl(0.14, 0.17, 0.38, coat, 0, 0.24, 0, { seg: 8 });
                box(0.32, 0.08, 0.08, coat, 0, 0.46, 0.02);
                ball(0.08, '#e4c8ae', 0, 0.7, 0.02, { det: 0 });
                ball(0.085, hair, 0, 0.74, -0.01, { det: 0, sy: 0.75 });
                cyl(0.1, 0.1, 0.03, IRON, 0, 0.76, 0, { seg: 8 });
                cyl(0.07, 0.07, 0.1, IRON, 0, 0.79, 0, { seg: 8 });
            },
            lamp(big) {
                const h = big ? 1.15 : 0.8;
                box(0.28, 0.08, 0.28, IRON, 0, 0, 0);
                cyl(0.055, 0.07, h, IRON, 0, 0.08, 0, { seg: 6 });
                box(0.08, 0.08, 0.28, IRON, 0, h + 0.02, 0.06);
                box(0.18, 0.24, 0.18, GLOW, 0, h - 0.22, 0.1, { b: 'lamp', v: 0 });
                box(0.22, 0.04, 0.22, IRON, 0, h - 0.02, 0.1);
                box(0.22, 0.04, 0.22, IRON, 0, h - 0.22, 0.1);
                if (big) addLamp(0, h - 0.1, 0.1, '#ffb15a');
            },
            wall() {
                box(0.42, 1.02, 1, BRICK, 0, 0, 0, { v: 0.1 });
                box(0.5, 0.08, 1.04, IRON, 0, 1.02, 0);
                for (const f of [-1, 1]) for (const r of [-1, 1]) box(0.06, 1.12, 0.08, IRON, f * 0.22, 0.52, 0, { rx: r * 0.72, mid: 1 });
                for (const z of [-0.32, 0.32]) box(0.54, 0.1, 0.1, STEEL, 0, 0.47, z * 1.45);
            },
            wallTower() {
                box(0.98, 1.75, 0.98, BRICK, 0, 0, 0, { v: 0.08 });
                box(1.08, 0.1, 1.08, IRON, 0, 1.75, 0);
                box(0.7, 0.4, 0.7, IRON, 0, 1.85, 0);
                cap(0.78, 0.78, 2.2, 0.32, SLATE, 0.15);
                cyl(0.04, 0.05, 0.16, BRASS, 0, 2.5, 0, { seg: 5 });
                winX(0.49, 1.15, 0, 0.22, 0.32, true);
            },
            gate() {
                for (const s of [-1, 1]) {
                    box(0.55, 2.45, 0.5, IRON, 0, 0, s * 0.74, { v: 0.05 });
                    box(0.62, 0.12, 0.56, BRASS, 0, 2.45, s * 0.74);
                    gear(0.22, 1.85, s * 0.74, 0.16, BRASS, 'x');
                }
                box(0.48, 0.28, 1.95, IRON, 0, 2.15, 0);
                gear(0.22, 2.2, 0, 0.34, BRASS, 'x');
                cyl(0.045, 0.045, 0.35, IRON, 0.18, 1.9, 0, { seg: 6 });
                box(0.08, 0.08, 1.15, BRASS, 0.12, 1.88, 0);
                for (const s of [-1, 1]) {
                    box(0.08, 1.9, 0.4, STEEL, 0.06, 0, s * 0.28);
                    box(0.06, 1.9, 0.06, IRON, 0.1, 0, s * 0.12);
                    box(0.06, 1.9, 0.06, IRON, 0.1, 0, s * 0.44);
                }
                box(0.14, 0.18, 0.14, GLOW, 0.16, 1.45, 0.74, { b: 'lamp', v: 0 });
                addLamp(0.18, 1.55, 0.74, '#ffb15a');
            },
            bridge(length) {
                const n = 7 + length * 2, half = length / 2 + 0.34, rise = Math.min(0.5, 0.2 + length * 0.06);
                for (let i = 0; i < n; i++) {
                    const t = (i + 0.5) / n * 2 - 1, y = rise * (1 - t * t), seg = half * 2 / n * 1.16;
                    const rx = Math.atan2(2 * rise * t, half);
                    box(0.86, 0.1, seg, STEEL, 0, y, t * half, { rx, mid: 1, v: 0.08 });
                    for (const s of [-1, 1]) {
                        box(0.08, 0.18, seg, IRON, s * 0.4, y + 0.1, t * half, { rx, mid: 1 });
                        if (i % 2 === 0) box(0.1, 0.08, 0.1, BRASS, s * 0.4, y + 0.2, t * half);
                    }
                }
                for (const e of [-1, 1]) {
                    box(1.05, 0.26, 0.24, BRICK, 0, 0, e * half, { v: 0.08 });
                    for (const s of [-1, 1]) cyl(0.06, 0.06, 0.42, IRON, s * 0.4, 0, e * half, { seg: 6 });
                }
            },
            well() {
                cyl(0.38, 0.44, 0.32, BRICK, 0, 0, 0, { seg: 8, v: 0.1 });
                cyl(0.46, 0.46, 0.06, IRON, 0, 0.32, 0, { seg: 8 });
                cyl(0.26, 0.26, 0.04, '#1a3338', 0, 0.34, 0, { seg: 8, b: 'dark', v: 0 });
                cyl(0.06, 0.07, 0.72, IRON, 0.4, 0, 0, { seg: 6 });
                box(0.34, 0.06, 0.06, IRON, 0.22, 0.7, 0);
                box(0.1, 0.08, 0.16, BRASS, 0.08, 0.64, 0);
                box(0.05, 0.16, 0.05, BRASS, 0.4, 0.64, 0.06, { rx: 0.5, mid: 1 });
                valve(0.4, 0.74, 0);
            },
            ship() {
                hull(2.9, 1.05, 0.42, '#6e3a2c');
                hull(2.95, 1.12, 0.1, IRON_D);
                box(2.15, 0.06, 0.68, '#5c4638', 0, 0.42, 0);
                for (const s of [-1, 1]) {
                    box(0.72, 0.5, 0.16, IRON, 0.05, 0.16, s * 0.5);
                    cyl(0.3, 0.3, 0.18, IRON, 0.05, 0.36, s * 0.52, { rx: Math.PI / 2, mid: 1, seg: 10 });
                    cyl(0.12, 0.12, 0.2, BRASS, 0.05, 0.36, s * 0.52, { rx: Math.PI / 2, mid: 1, seg: 8 });
                }
                cyl(0.13, 0.16, 0.7, IRON, -0.55, 0.46, 0, { seg: 8 });
                cyl(0.18, 0.18, 0.08, BRASS, -0.55, 1.12, 0, { seg: 8 });
                cyl(0.1, 0.13, 0.12, SOOT, -0.55, 1.2, 0, { seg: 7 });
                box(0.55, 0.36, 0.42, CREAM, 0.55, 0.46, 0);
                box(0.06, 0.18, 0.28, GLASS, 0.82, 0.54, 0, { b: 'lit', v: 0 });
                cyl(0.035, 0.045, 0.55, IRON, 1.05, 0.46, 0, { seg: 5 });
            },
            boat(color) {
                hull(1.35, 0.52, 0.22, color);
                box(0.46, 0.16, 0.28, IRON, -0.12, 0.2, 0);
                cyl(0.06, 0.07, 0.26, IRON, -0.12, 0.36, 0, { seg: 6 });
                cyl(0.09, 0.09, 0.05, BRASS, -0.12, 0.62, 0, { seg: 6 });
                box(0.32, 0.04, 0.2, '#c4b49a', 0.28, 0.2, 0);
            },
        };
    },
});
