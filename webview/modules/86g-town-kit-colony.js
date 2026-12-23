/* global registerTownKit */

// Style kit: frontier colony on another world. White pods, glass domes, orange
// safety bands, tanks and dishes. Contract: 86f-town-engine.js.
// Cactus, reeds and vents stay with the fantasy kit.
// Drawn around the origin, standing on y = 0, front toward +x.
// Parts are chunky: the town is seen from far away at about 45 degrees.

registerTownKit({
    id: 'colony',
    names: { en: 'Frontier colony', ja: 'SF開拓地', 'zh-CN': '科幻殖民地', 'zh-TW': '科幻殖民地' },
    themes: ['scifi'],
    ground: { tint: '#b0603f', mix: 0.8, paving: '#c9cfcf' },
    light: {
        day: {
            dir: [0.38, 1, 0.5], sun: '#fff8ee', sunPower: 2.6, up: '#dcecf2', down: '#c79a80',
            skyPower: 1.1, exposure: 0.6, top: '#7fb7c9', bottom: '#f6dcc4', glow: 0,
        },
        night: {
            dir: [-0.36, 0.9, 0.45], sun: '#8eabff', sunPower: 0.46, up: '#1a3d6e', down: '#121a2c',
            skyPower: 0.58, exposure: 0.76, top: '#06101f', bottom: '#14324c', glow: 1,
        },
    },
    shapes({ place, box, cyl, ball, rnd, pick, addLamp, addSmoke, addBeam }) {
        const WHITE = '#f3f6f7', PALE = '#e3eaee', GREY = '#c5ced4', STEEL = '#8d98a1', INK = '#243038';
        const ORANGE = '#e07a2f', GLASS = '#c5e4ea', WARM = '#ffe1b4', CYAN = '#4fe3ef';
        const PLANT = '#2f8f78', PLANT2 = '#6a4a86', BARK = '#6a5344';
        const on = (p = 0.62) => rnd() < p;

        // y is the bottom of the pane. s is the outward sign along that axis.
        function paneX(x, y, z, w, h, lit) {
            box(0.08, h + 0.12, w + 0.12, INK, x, y - 0.06, z);
            box(0.045, h, w, lit ? WARM : GLASS, x + 0.045, y, z, { b: lit ? 'lit' : 'dark', v: 0 });
            box(0.03, 0.05, w, INK, x + 0.07, y + h * 0.42, z);
        }
        function paneZ(x, y, z, w, h, lit, s) {
            box(w + 0.12, h + 0.12, 0.08, INK, x, y - 0.06, z);
            box(w, h, 0.045, lit ? WARM : GLASS, x, y, z + s * 0.045, { b: lit ? 'lit' : 'dark', v: 0 });
            box(w, 0.05, 0.03, INK, x, y + h * 0.42, z + s * 0.07);
        }
        function doorX(x, y, z, w, h) {
            box(0.1, h, w + 0.14, INK, x, y, z);
            box(0.06, h - 0.1, w, PALE, x + 0.045, y + 0.05, z);
            box(0.05, 0.14, 0.12, ORANGE, x + 0.09, y + h * 0.42, z + w * 0.26);
            box(0.04, h * 0.24, w * 0.42, WARM, x + 0.09, y + h * 0.64, z, { b: 'lit', v: 0 });
        }
        function legs(w, d, h) {
            for (const x of [-1, 1]) for (const z of [-1, 1]) box(0.12, h, 0.12, STEEL, x * w, 0, z * d);
        }
        // Panel centre. The post below it meets that centre.
        function solar(x, y, z, w, d) {
            box(0.12, 0.36, 0.12, STEEL, x, y - 0.36, z);
            box(w, 0.1, d, '#14384c', x, y, z, { rx: -0.5, mid: 1 });
        }
        // Dish centre. rz tilts the face toward ±x. The post meets the hub.
        function dish(x, y, z, r, rz) {
            box(0.1, 0.34, 0.1, STEEL, x, y - 0.34, z);
            cyl(r, r * 0.22, 0.12, WHITE, x, y, z, { rz, mid: 1, seg: 8 });
            box(0.07, r * 0.95, 0.07, ORANGE, x, y, z, { rz, mid: 1 });
        }

        function capsuleHouse() {
            legs(0.62, 0.58, 0.4);
            box(1.5, 0.1, 1.8, GREY, -0.05, 0.36, 0);
            cyl(0.4, 0.4, 1.05, WHITE, -0.05, 0.84, 0, { rz: Math.PI / 2, mid: 1, seg: 8 });
            ball(0.4, WHITE, -0.55, 0.84, 0, { det: 0 });
            ball(0.4, WHITE, 0.45, 0.84, 0, { det: 0 });
            cyl(0.46, 0.46, 0.14, ORANGE, -0.05, 0.84, 0, { rz: Math.PI / 2, mid: 1, seg: 8 });
            box(0.8, 0.08, 1.8, PALE, -0.12, 0.76, 0);
            paneZ(0.05, 0.96, 0.42, 0.38, 0.26, on(), 1);
            doorX(0.82, 0.5, 0, 0.38, 0.68);
            solar(0, 1.5, 0, 0.95, 0.62);
        }
        function domeHouse() {
            cyl(0.88, 0.92, 1.02, WHITE, 0, 0, 0, { seg: 8 });
            cyl(0.98, 0.98, 0.14, ORANGE, 0, 0.06, 0, { seg: 8 });
            cyl(0.9, 0.9, 0.08, INK, 0, 0.96, 0, { seg: 8 });
            ball(0.9, GLASS, 0, 1.0, 0, { det: 0, b: 'dark' });
            doorX(0.86, 0, 0.28, 0.4, 0.78);
            paneZ(0, 0.4, 0.9, 0.36, 0.32, on(), 1);
            paneZ(0, 0.4, -0.9, 0.36, 0.32, on(0.4), -1);
            dish(0.62, 1.2, -0.55, 0.3, 0.6);
        }
        function stackHouse() {
            box(1.78, 0.12, 1.72, GREY, 0, 0, 0);
            cyl(0.78, 0.82, 0.88, WHITE, 0, 0.1, 0, { seg: 8 });
            cyl(0.88, 0.88, 0.12, ORANGE, 0, 0.18, 0, { seg: 8 });
            cyl(0.5, 0.54, 0.7, PALE, 0, 0.98, 0, { seg: 8 });
            cyl(0.58, 0.58, 0.1, ORANGE, 0, 1.02, 0, { seg: 8 });
            ball(0.52, GLASS, 0, 1.66, 0, { det: 0, b: 'dark' });
            paneX(0.5, 1.12, 0, 0.28, 0.3, true);
            doorX(0.78, 0.14, 0, 0.42, 0.72);
            box(0.32, 0.1, 0.64, GREY, 0.72, 0.12, 0);
        }
        function solarHouse() {
            legs(0.72, 0.62, 0.32);
            box(1.7, 1.22, 1.55, WHITE, -0.02, 0.3, 0);
            box(1.76, 0.12, 1.6, ORANGE, -0.02, 0.46, 0);
            doorX(0.84, 0.4, 0, 0.42, 0.78);
            paneZ(0.05, 0.68, 0.8, 0.46, 0.38, true, 1);
            paneX(0.84, 0.72, 0.32, 0.3, 0.3, on());
            cyl(0.16, 0.18, 0.78, GREY, -0.4, 0, 0.78, { seg: 6 });
            cyl(0.2, 0.2, 0.1, ORANGE, -0.4, 0.12, 0.78, { seg: 6 });
            solar(0.05, 1.88, 0.1, 1.15, 0.7);
        }

        return {
            house(site) {
                const v = Math.abs((site.variant | 0)) % 4;
                if (v === 1) domeHouse();
                else if (v === 2) stackHouse();
                else if (v === 3) solarHouse();
                else capsuleHouse();
            },
            // Ring of guest pods around an open court.
            inn() {
                for (let i = 0; i < 6; i++) {
                    const a = i * Math.PI / 3;
                    place(Math.cos(a) * 0.98, 0, Math.sin(a) * 0.98, -a, () => {
                        for (const x of [-0.18, 0.18]) for (const z of [-0.22, 0.22]) box(0.1, 0.42, 0.1, STEEL, x, 0, z);
                        box(0.72, 1.7, 0.64, i % 2 ? WHITE : PALE, 0, 0.4, 0);
                        box(0.76, 0.12, 0.68, ORANGE, 0, 0.95, 0);
                        if (i === 0) {
                            doorX(0.36, 0.52, 0, 0.4, 0.82);
                            box(0.06, 0.08, 0.5, CYAN, 0.42, 1.42, 0, { b: 'neon', v: 0 });
                        } else {
                            paneX(0.36, 0.82, 0, 0.32, 0.4, on(0.75));
                            paneX(0.36, 1.42, 0, 0.28, 0.28, on(0.45));
                        }
                    });
                }
                for (let i = 0; i < 6; i++) {
                    const a = (i + 0.5) * Math.PI / 3;
                    place(Math.cos(a) * 0.98, 1.2, Math.sin(a) * 0.98, -a, () => box(0.28, 0.4, 0.55, GREY, 0, 0, 0));
                }
                cyl(0.4, 0.4, 0.1, GREY, 0, 0, 0, { seg: 8 });
                ball(0.28, PLANT, 0, 0.28, 0, { det: 0, sy: 0.8 });
                dish(-0.98, 2.32, 0, 0.34, 0.75);
            },
            shop(site) {
                const shell = [WHITE, PALE, '#f7f4ef', '#e7eef0'][Math.abs((site.variant | 0)) % 4];
                box(2.6, 0.12, 1.8, GREY, -0.1, 0, 0);
                box(1.5, 1.48, 1.55, shell, -0.4, 0.12, 0);
                box(1.54, 0.12, 1.6, ORANGE, -0.4, 0.38, 0);
                doorX(0.36, 0.18, -0.28, 0.4, 0.88);
                paneX(0.36, 0.72, 0.32, 0.5, 0.4, true);
                box(0.7, 0.5, 1.35, PALE, 0.88, 0.12, 0);
                box(0.2, 0.16, 0.18, STEEL, 0.72, 0.62, -0.28);
                cyl(0.1, 0.11, 0.22, ORANGE, 0.95, 0.62, 0.12, { seg: 6 });
                box(0.16, 0.14, 0.2, GREY, 0.78, 0.62, 0.22);
                for (const z of [-0.62, 0.62]) box(0.1, 1.12, 0.1, STEEL, 1.05, 0.12, z);
                box(1.2, 0.1, 1.65, shell, 0.55, 1.2, 0);
                box(1.24, 0.07, 1.7, ORANGE, 0.55, 1.16, 0);
                cyl(0.07, 0.08, 1.1, STEEL, 0.55, 1.26, 0, { seg: 6 });
                box(0.08, 0.7, 0.48, INK, 0.55, 2.02, 0);
                box(0.05, 0.48, 0.12, CYAN, 0.62, 2.32, 0, { rz: 0.55, mid: 1, b: 'neon', v: 0 });
                box(0.05, 0.48, 0.12, CYAN, 0.62, 2.32, 0, { rz: -0.55, mid: 1, b: 'neon', v: 0 });
                box(0.05, 0.08, 0.34, CYAN, 0.62, 2.52, 0, { b: 'neon', v: 0 });
                box(0.4, 0.55, 0.36, GREY, -0.85, 0.12, 0.72);
                box(0.38, 0.38, 0.38, STEEL, -1.15, 0.12, -0.4);
                box(0.3, 0.26, 0.3, PALE, -1.05, 0.12, 0.28);
            },
            // Three canopy stalls along z. Each is about 0.9 deep, 0.95 wide and 1 high.
            market({ stalls }) {
                const roof = [WHITE, '#3f8f9c', '#d98a4a'];
                for (const [k, z0] of stalls) {
                    place(0, 0, z0, 0, () => {
                        for (const x of [-0.36, 0.36]) for (const z of [-0.4, 0.4]) box(0.08, 1, 0.08, STEEL, x, 0, z);
                        box(0.9, 0.1, 0.95, roof[k], 0, 0.9, 0);
                        box(0.94, 0.06, 0.99, ORANGE, 0, 0.86, 0);
                        box(0.46, 0.42, 0.7, PALE, 0.14, 0, 0);
                        box(0.05, 0.08, 0.8, WARM, 0.46, 0.84, 0, { b: 'lamp', v: 0 }); // light strip under the eave
                        box(0.32, 0.4, 0.32, k === 1 ? GREY : WHITE, -0.24, 0, -0.2);
                        box(0.36, 0.08, 0.36, ORANGE, -0.24, 0.28, -0.2);
                        if (k === 0) {
                            for (const x of [0.02, 0.18, 0.34]) cyl(0.09, 0.1, 0.2, x === 0.18 ? ORANGE : STEEL, x, 0.42, 0.04, { seg: 6 });
                        } else if (k === 1) {
                            box(0.2, 0.16, 0.18, WHITE, 0.04, 0.42, 0.04);
                            box(0.16, 0.14, 0.16, GREY, 0.24, 0.42, -0.06);
                            cyl(0.1, 0.11, 0.16, ORANGE, 0.12, 0.42, 0.14, { seg: 6 });
                        } else {
                            ball(0.11, ORANGE, 0.04, 0.53, 0.02, { det: 0 });
                            ball(0.1, GLASS, 0.22, 0.52, 0.06, { det: 0, b: 'dark' });
                            ball(0.1, PALE, 0.12, 0.52, -0.1, { det: 0 });
                        }
                    });
                }
            },
            // Six upright tanks and a pump cabin on the street side.
            warehouse() {
                const xs = [-1.5, -0.55, 0.4];
                const zs = [-0.46, 0.46];
                box(3.6, 0.1, 1.82, GREY, -0.12, 0, 0);
                for (const x of xs) {
                    for (const z of zs) {
                        cyl(0.4, 0.42, 1.82, WHITE, x, 0.1, z, { seg: 8 });
                        cyl(0.46, 0.46, 0.12, ORANGE, x, 0.72, z, { seg: 8 });
                        ball(0.4, PALE, x, 1.92, z, { det: 0 });
                    }
                }
                for (const z of zs) {
                    cyl(0.09, 0.09, 0.7, STEEL, -1.025, 0.55, z, { rz: Math.PI / 2, mid: 1, seg: 6 });
                    cyl(0.09, 0.09, 0.7, STEEL, -0.075, 0.55, z, { rz: Math.PI / 2, mid: 1, seg: 6 });
                }
                for (const x of xs) cyl(0.09, 0.09, 0.55, STEEL, x, 0.42, 0, { rx: Math.PI / 2, mid: 1, seg: 6 });
                box(0.86, 1.38, 1.45, WHITE, 1.22, 0.1, 0);
                box(0.9, 0.12, 1.5, ORANGE, 1.22, 0.32, 0);
                doorX(1.65, 0.16, -0.28, 0.36, 0.8);
                paneX(1.65, 0.55, 0.28, 0.34, 0.36, true);
            },
            // Open fabricator bay with a gantry over the bed.
            workshop() {
                box(2.55, 0.1, 1.75, GREY, -0.1, 0, 0);
                box(0.12, 1.6, 1.75, WHITE, -1.32, 0.1, 0);
                box(2.45, 1.6, 0.12, WHITE, -0.1, 0.1, -0.82);
                box(2.45, 1.6, 0.12, PALE, -0.1, 0.1, 0.82);
                box(2.5, 0.12, 1.8, GREY, -0.1, 1.7, 0);
                box(0.12, 1.6, 0.28, WHITE, 1.12, 0.1, -0.72);
                box(0.12, 1.6, 0.28, WHITE, 1.12, 0.1, 0.72);
                box(0.14, 0.28, 1.7, ORANGE, 1.12, 1.42, 0);
                paneZ(-0.15, 0.85, 0.88, 0.46, 0.38, true, 1);
                paneZ(-0.45, 0.9, -0.88, 0.4, 0.34, on(), -1);
                box(0.9, 0.34, 0.68, STEEL, -0.15, 0.1, 0);
                box(0.68, 0.08, 0.48, CYAN, -0.15, 0.44, 0, { b: 'neon', v: 0 });
                box(0.08, 0.22, 0.08, STEEL, 0.35, 1.48, 0.25);
                box(0.16, 0.1, 0.16, WARM, 0.35, 1.48, 0.25, { b: 'lamp', v: 0 });
                for (const z of [-0.95, 0.95]) {
                    box(0.12, 2.25, 0.12, STEEL, -1.2, 0, z);
                    box(0.12, 2.25, 0.12, STEEL, 1.05, 0, z);
                    box(2.35, 0.1, 0.12, STEEL, -0.08, 2.25, z);
                }
                box(0.16, 0.14, 2.05, ORANGE, 0.2, 2.32, 0);
                cyl(0.08, 0.08, 0.4, STEEL, 0.2, 1.92, 0, { seg: 6 });
                box(0.24, 0.1, 0.18, INK, 0.2, 1.88, 0);
                cyl(0.14, 0.16, 0.4, STEEL, -1.0, 1.82, -0.48, { seg: 6 });
                addSmoke(-1.0, 2.28, -0.48);
            },
            tower(site) {
                box(1.7, 0.12, 1.65, GREY, 0, 0, 0);
                box(1.45, 1.02, 1.4, WHITE, 0, 0.12, 0);
                box(1.5, 0.12, 1.45, ORANGE, 0, 0.28, 0);
                doorX(0.74, 0.18, 0, 0.4, 0.76);
                paneX(0.74, 0.42, 0.4, 0.32, 0.28, on());
                cyl(0.22, 0.26, 2.55, PALE, 0, 1.14, 0, { seg: 8 });
                cyl(0.32, 0.32, 0.12, ORANGE, 0, 1.7, 0, { seg: 8 });
                cyl(0.32, 0.32, 0.12, ORANGE, 0, 2.7, 0, { seg: 8 });
                box(0.85, 0.1, 0.85, GREY, 0, 2.42, 0);
                cyl(0.34, 0.28, 0.42, WHITE, 0, 3.69, 0, { seg: 8 });
                box(0.7, 0.12, 0.12, STEEL, 0.28, 3.4, 0);
                dish(0.5, 3.55, 0, 0.46, -0.65);
                if (site.beacon) {
                    cyl(0.1, 0.12, 0.26, INK, 0, 4.11, 0, { seg: 6 });
                    box(0.18, 0.14, 0.18, WARM, 0, 4.32, 0, { b: 'lamp', v: 0 });
                    addBeam(0, 4.42, 0);
                    addLamp(0, 4.42, 0, '#c8f4ff');
                } else {
                    ball(0.16, ORANGE, 0, 4.18, 0, { det: 0 });
                }
            },
            // Observatory dome. The ring sits on four posts, clear of the glass.
            shrine() {
                box(2.65, 0.16, 2.65, GREY, 0, 0, 0);
                box(0.4, 0.1, 1.05, PALE, 1.32, 0, 0);
                cyl(0.82, 0.86, 1.18, WHITE, 0, 0.16, 0, { seg: 8 });
                cyl(0.92, 0.92, 0.12, ORANGE, 0, 0.22, 0, { seg: 8 });
                cyl(0.88, 0.88, 0.08, INK, 0, 1.26, 0, { seg: 8 });
                ball(0.86, GLASS, 0, 1.3, 0, { det: 1, b: 'lit', v: 0 });
                doorX(0.84, 0.22, 0, 0.42, 0.78);
                paneZ(0, 0.55, 0.84, 0.36, 0.32, true, 1);
                for (let i = 0; i < 4; i++) {
                    const a = i * Math.PI / 2 + Math.PI / 4;
                    box(0.14, 2.4, 0.14, STEEL, Math.cos(a) * 1.22, 0.12, Math.sin(a) * 1.22);
                }
                for (let i = 0; i < 8; i++) {
                    const a = i * Math.PI / 4;
                    place(Math.cos(a) * 1.22, 2.4, Math.sin(a) * 1.22, -a, () => {
                        box(0.24, 0.16, 1.02, WHITE, 0, 0, 0);
                        box(0.28, 0.07, 1.02, ORANGE, 0, 0.1, 0);
                    });
                }
            },
            clinic() {
                box(1.72, 0.1, 1.68, GREY, -0.05, 0, 0);
                cyl(0.78, 0.82, 1.42, WHITE, -0.12, 0.1, 0, { seg: 8 });
                cyl(0.88, 0.88, 0.12, ORANGE, -0.12, 0.22, 0, { seg: 8 });
                box(0.5, 1.15, 1.15, WHITE, 0.52, 0.1, 0);
                doorX(0.78, 0.16, 0, 0.4, 0.82);
                paneX(0.78, 0.48, 0.36, 0.32, 0.36, true);
                box(0.16, 0.52, 0.16, ORANGE, -0.12, 1.52, 0);
                box(0.52, 0.16, 0.16, ORANGE, -0.12, 1.7, 0);
                cyl(0.15, 0.17, 0.7, GREY, -0.2, 0, 0.82, { seg: 6 });
                cyl(0.19, 0.19, 0.08, ORANGE, -0.2, 0.12, 0.82, { seg: 6 });
            },
            barracks() {
                box(2.35, 1.42, 1.7, WHITE, -0.22, 0, 0);
                box(2.4, 0.12, 1.76, ORANGE, -0.22, 0.68, 0);
                box(2.4, 0.08, 1.76, INK, -0.22, 1.32, 0);
                doorX(0.96, 0, -0.32, 0.4, 0.82);
                paneX(0.96, 0.48, 0.28, 0.4, 0.3, true);
                box(0.68, 2.2, 0.68, PALE, -1.02, 0, -0.42);
                box(0.74, 0.1, 0.74, ORANGE, -1.02, 1.25, -0.42);
                paneX(-0.66, 1.45, -0.42, 0.22, 0.26, true);
                dish(-1.02, 2.42, -0.42, 0.22, -0.5);
                place(1.18, 0, 0.32, 0.15, () => {
                    for (const a of [-1, 1]) for (const b of [-1, 1]) {
                        cyl(0.13, 0.13, 0.08, INK, a * 0.28, 0.13, b * 0.16, { rz: Math.PI / 2, mid: 1, seg: 6 });
                    }
                    box(0.72, 0.22, 0.38, PALE, 0, 0.18, 0);
                    box(0.28, 0.16, 0.28, GLASS, 0.14, 0.36, 0, { b: 'dark', v: 0 });
                    box(0.24, 0.07, 0.08, ORANGE, -0.02, 0.42, 0.08, { rz: 0.55, mid: 1 });
                    box(0.24, 0.07, 0.08, ORANGE, -0.02, 0.42, -0.08, { rz: -0.55, mid: 1 });
                });
            },
            ruins() {
                box(1.75, 0.1, 1.6, GREY, 0, 0, 0);
                box(0.16, 1.2, 1.15, WHITE, -0.58, 0.1, -0.05, { rz: 0.1 });
                box(0.85, 0.55, 0.14, PALE, -0.05, 0.1, -0.62);
                box(0.45, 0.28, 0.4, GREY, 0.4, 0, 0.35, { ry: 0.25 });
                ball(0.38, GLASS, 0.12, 0.26, -0.1, { det: 0, b: 'dark' });
                box(0.7, 0.08, 0.42, '#14384c', 0.48, 0.08, -0.32, { rx: 0.45 });
                paneX(-0.48, 0.42, 0.18, 0.28, 0.3, true);
                cyl(0.1, 0.12, 0.55, STEEL, 0.62, 0, 0.5, { rz: 0.95, seg: 5 });
                box(0.28, 0.12, 0.36, ORANGE, -0.72, 0, 0.48);
                box(0.22, 0.16, 0.22, STEEL, 0.55, 0, -0.55, { ry: 0.4 });
            },

            tree(pine) {
                if (pine) {
                    cyl(0.08, 0.11, 0.72, BARK, 0, 0, 0, { seg: 6 });
                    ball(0.4, GLASS, 0.02, 1.02, 0, { det: 0, b: 'dark' });
                    cyl(0.42, 0.42, 0.08, INK, 0.02, 0.98, 0, { seg: 8 });
                    ball(0.26, '#b7e0c8', -0.2, 0.78, 0.1, { det: 0, b: 'dark' });
                    return;
                }
                cyl(0.09, 0.12, 0.55, BARK, 0, 0, 0, { seg: 6 });
                ball(0.38, PLANT, 0.04, 1.05, 0, { det: 0, sy: 0.9 });
                ball(0.3, pick(['#3d6a4a', '#2f7a68', '#4a8a58']), -0.22, 0.82, 0.1, { det: 0 });
                ball(0.26, PLANT2, 0.2, 0.88, -0.12, { det: 0 });
            },
            field() {
                box(0.92, 0.08, 0.92, GREY, 0, 0, 0);
                box(0.82, 0.04, 0.78, '#14342e', 0, 0.08, 0, { b: 'dark', v: 0 });
                for (let i = 0; i < 4; i++) box(0.74, 0.1, 0.1, i % 2 ? PLANT : '#3d9a62', 0, 0.1, -0.28 + i * 0.18);
                box(0.9, 0.06, 0.06, STEEL, 0, 0.08, -0.4);
                box(0.9, 0.06, 0.06, STEEL, 0, 0.08, 0.4);
            },
            rock() {
                box(0.5, 0.28, 0.38, '#8a7d72', 0, 0, 0, { ry: rnd() * 0.6 });
                box(0.26, 0.18, 0.22, '#6e8a86', 0.14, 0.2, 0.04);
                cyl(0.07, 0.03, 0.2, '#c6f4ef', -0.1, 0.24, 0.02, { seg: 5 });
            },
            crag() {
                box(0.46, 1.35, 0.34, '#7a736c', -0.12, 0, 0.02, { rz: 0.16 });
                box(0.32, 1.1, 0.28, '#5e8a84', 0.18, 0, 0.08, { rz: -0.22 });
                box(0.5, 0.26, 0.38, '#6a6560', 0, 0, -0.1);
                cyl(0.09, 0.04, 0.4, '#c6f4ef', 0.36, 0, 0.1, { seg: 5 });
            },
            deadTree() {
                cyl(0.1, 0.14, 0.62, '#5a4638', 0, 0, 0, { seg: 6 });
                cyl(0.08, 0.1, 0.48, '#4a3c30', 0.02, 0.5, 0, { rz: 0.85, seg: 5 });
                cyl(0.07, 0.09, 0.42, '#5a4638', -0.02, 0.44, 0, { rz: -1.0, ry: 0.5, seg: 5 });
                cyl(0.07, 0.08, 0.36, '#4a3c30', 0, 0.52, 0, { rx: 0.9, seg: 5 });
                cyl(0.16, 0.16, 0.08, STEEL, 0, 0.58, 0, { seg: 6 });
            },
            ruin() {
                box(0.55, 0.1, 0.42, GREY, -0.04, 0, 0);
                box(0.12, 0.7, 0.34, WHITE, -0.16, 0.08, 0, { rz: 0.12 });
                box(0.26, 0.14, 0.2, PALE, 0.14, 0, 0.12, { ry: 0.4 });
                cyl(0.08, 0.08, 0.38, STEEL, 0.16, 0, -0.12, { rz: 1.15, seg: 5 });
                box(0.2, 0.06, 0.14, ORANGE, -0.04, 0.1, 0.14);
            },
            person(coat, hair) {
                cyl(0.16, 0.2, 0.36, coat, 0, 0, 0, { seg: 7 });
                box(0.18, 0.06, 0.14, INK, 0, 0, 0.02);
                box(0.16, 0.22, 0.1, '#3c4650', 0, 0.1, -0.12);
                ball(0.11, '#e7eef2', 0, 0.48, 0.02, { det: 0 });
                box(0.12, 0.045, 0.12, hair, 0, 0.54, 0);
                box(0.09, 0.04, 0.03, GLASS, 0, 0.48, 0.11, { b: 'dark', v: 0 });
            },
            lamp(big) {
                const h = big ? 1.25 : 0.78;
                box(0.24, 0.08, 0.24, GREY, 0, 0, 0);
                cyl(0.035, 0.055, h, STEEL, 0, 0.08, 0, { seg: 6 });
                box(0.1, 0.07, 0.1, ORANGE, 0, 0.08, 0);
                if (!big) { // path light: a bright globe under a small cap
                    cyl(0.1, 0.1, 0.2, WARM, 0, h, 0, { seg: 8, b: 'lamp', v: 0 });
                    cyl(0.05, 0.16, 0.06, WHITE, 0, h + 0.2, 0, { seg: 8 });
                    return;
                }
                // street light: two arms with long glowing tubes, a solar panel on top
                box(0.07, 0.05, 0.78, STEEL, 0, h, 0);
                for (const s of [-1, 1]) {
                    cyl(0.085, 0.085, 0.36, WARM, 0, h + 0.02, s * 0.32, { rx: Math.PI / 2, mid: 1, seg: 8, b: 'lamp', v: 0 });
                    for (const e of [0.12, 0.52]) cyl(0.1, 0.1, 0.05, WHITE, 0, h + 0.02, s * e, { rx: Math.PI / 2, mid: 1, seg: 8 });
                }
                box(0.3, 0.03, 0.3, '#14384c', 0, h + 0.16, 0, { rx: -0.45, mid: 1 });
                cyl(0.02, 0.02, 0.1, STEEL, 0, h + 0.05, 0, { seg: 5 });
                addLamp(0, h - 0.1, 0);
            },
            wall() {
                for (const z of [-0.42, 0.42]) {
                    box(0.18, 1.12, 0.18, WHITE, 0, 0, z);
                    box(0.22, 0.1, 0.22, ORANGE, 0, 1.02, z);
                }
                box(0.1, 0.7, 0.68, '#d5eef0', 0, 0.16, 0);
                box(0.08, 0.08, 0.64, CYAN, 0, 0.78, 0, { b: 'neon', v: 0 });
            },
            wallTower() {
                box(0.72, 0.16, 0.72, GREY, 0, 0, 0);
                box(0.48, 2.1, 0.48, WHITE, 0, 0.14, 0);
                box(0.54, 0.1, 0.54, ORANGE, 0, 0.9, 0);
                box(0.7, 0.1, 0.7, STEEL, 0, 2.22, 0);
                paneX(0.24, 1.4, 0, 0.22, 0.26, true);
                dish(0, 2.52, 0, 0.22, -0.4);
            },
            gate() {
                for (const s of [-1, 1]) {
                    box(0.48, 2.32, 0.4, WHITE, 0, 0, s * 0.68);
                    box(0.52, 0.12, 0.44, ORANGE, 0, 0, s * 0.68);
                    box(0.52, 0.12, 0.44, ORANGE, 0, 2.12, s * 0.68);
                    paneX(0.24, 1.35, s * 0.68, 0.18, 0.22, true);
                }
                box(0.52, 0.36, 1.76, WHITE, 0, 2.32, 0);
                box(0.56, 0.08, 1.8, ORANGE, 0, 2.28, 0);
                box(0.1, 0.12, 1.05, STEEL, 0.28, 0.28, 0);
                box(0.1, 0.12, 1.05, STEEL, 0.28, 2.08, 0);
                box(0.1, 1.68, 0.12, STEEL, 0.28, 0.4, -0.48);
                box(0.1, 1.68, 0.12, STEEL, 0.28, 0.4, 0.48);
                box(0.08, 1.3, 0.24, PALE, 0.18, 0.32, -0.22);
                box(0.08, 1.3, 0.24, PALE, 0.18, 0.32, 0.22);
                box(0.1, 0.12, 0.12, CYAN, 0.32, 2.02, 0, { b: 'neon', v: 0 });
                addLamp(0, 2.15, 0.35, '#9ff3f6');
            },
            bridge(length) {
                const half = length / 2 + 0.32;
                box(0.96, 0.14, half * 2, PALE, 0, 0.2, 0);
                box(1.02, 0.08, half * 2, GREY, 0, 0.14, 0);
                for (const s of [-1, 1]) box(0.1, 0.28, half * 2, ORANGE, s * 0.46, 0.28, 0);
                for (const e of [-1, 1]) box(0.72, 0.26, 0.22, STEEL, 0, 0, e * (half - 0.06));
                box(0.1, 0.42, 0.1, STEEL, 0.38, 0.34, half * 0.55);
                box(0.14, 0.12, 0.14, WARM, 0.38, 0.72, half * 0.55, { b: 'lamp', v: 0 });
                addLamp(0.38, 0.82, half * 0.55);
            },
            well() {
                cyl(0.46, 0.5, 0.28, PALE, 0, 0, 0, { seg: 8 });
                cyl(0.32, 0.32, 0.05, '#1a4a55', 0, 0.26, 0, { seg: 8, b: 'dark', v: 0 });
                cyl(0.16, 0.18, 0.7, WHITE, 0.4, 0, 0, { seg: 6 });
                cyl(0.2, 0.2, 0.1, ORANGE, 0.4, 0.52, 0, { seg: 6 });
                box(0.36, 0.1, 0.1, STEEL, 0.2, 0.58, 0);
                cyl(0.08, 0.08, 0.42, STEEL, 0, 0.28, 0, { seg: 6 });
                ball(0.14, GLASS, 0, 0.74, 0, { det: 0, b: 'dark' });
            },
            // Shuttle hull with pontoons, so the same shape sits on a pad or on water.
            ship() {
                for (const z of [-0.34, 0.34]) {
                    cyl(0.11, 0.11, 2.05, ORANGE, 0.05, 0.11, z, { rz: Math.PI / 2, mid: 1, seg: 6 });
                    box(0.14, 0.3, 0.1, STEEL, 0.35, 0.16, z);
                    box(0.14, 0.3, 0.1, STEEL, -0.45, 0.16, z);
                }
                cyl(0.28, 0.32, 2.15, WHITE, 0.05, 0.55, 0, { rz: Math.PI / 2, mid: 1, seg: 8 });
                ball(0.3, WHITE, 1.12, 0.55, 0, { det: 0 });
                ball(0.16, GLASS, 1.2, 0.7, 0, { det: 0, b: 'lit', v: 0 });
                box(0.08, 0.1, 0.24, INK, 1.3, 0.66, 0);
                cyl(0.36, 0.36, 0.1, ORANGE, 0.15, 0.55, 0, { rz: Math.PI / 2, mid: 1, seg: 8 });
                box(0.85, 0.08, 1.4, GREY, -0.1, 0.4, 0);
                box(0.5, 0.06, 0.1, CYAN, -0.05, 0.36, 0.42, { b: 'neon', v: 0 });
                box(0.5, 0.06, 0.1, CYAN, -0.05, 0.36, -0.42, { b: 'neon', v: 0 });
                box(0.1, 0.5, 0.5, WHITE, -1.0, 0.52, 0);
                box(0.38, 0.08, 0.7, GREY, -0.9, 0.82, 0);
                cyl(0.13, 0.18, 0.3, STEEL, -1.2, 0.5, 0.24, { rz: Math.PI / 2, mid: 1, seg: 6 });
                cyl(0.13, 0.18, 0.3, STEEL, -1.2, 0.5, -0.24, { rz: Math.PI / 2, mid: 1, seg: 6 });
            },
            boat(color) {
                box(1.25, 0.14, 0.58, INK, 0, 0, 0);
                box(1.05, 0.16, 0.42, color || WHITE, 0, 0.12, 0);
                box(0.42, 0.16, 0.32, GLASS, 0.16, 0.28, 0, { b: 'dark', v: 0 });
                box(0.46, 0.05, 0.36, INK, 0.16, 0.26, 0);
                cyl(0.12, 0.12, 0.08, STEEL, -0.36, 0.28, 0.15, { seg: 6 });
                cyl(0.12, 0.12, 0.08, STEEL, -0.36, 0.28, -0.15, { seg: 6 });
                box(0.2, 0.05, 0.46, ORANGE, 0.28, 0.26, 0);
            },
        };
    },
});
