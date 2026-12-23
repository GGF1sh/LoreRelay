/* global THREE */

// ---------------------------------------------------------------------------
// Settlement town view: draws msg.settlementDiorama.town (src/settlementTownCore.ts)
// with a style kit. Everything is code-made: no model files, no textures.
//
// HOW TO ADD A STYLE KIT: add one file, webview/modules/86g-town-kit-<id>.js.
// build-webview.js picks it up by name; nothing else needs editing.
//
//   registerTownKit({
//       id: 'japan',
//       names: { en: '…', ja: '…', 'zh-CN': '…', 'zh-TW': '…' },   // all four
//       themes: ['eastern'],     // world themes that pick this kit on "match the world"
//       light: { day: {…}, night: {…} },                            // optional, see TOWN_LIGHT
//       ground: { tint: '#5a5a60', mix: 0.6, paving: '#6a6c74' },   // optional: pulls soil and grass towards tint
//       shapes(t) { return { house(site) {…}, tree(pine) {…}, … }; },
//   });
//
// Buildings: house inn shop market warehouse workshop tower shrine clinic barracks ruins.
//   Draw around the origin, standing on y = 0, FRONT FACING +x, inside the lot size in
//   TOWN_LOTS ([depth along x, width along z]). The engine turns, scales and places it.
//   site = { type, variant: 0-3, beacon, label }. A type the kit leaves out uses its house.
//   market: draw one stall per entry of site.stalls = [[kind 0-2, z], …]; there are one to three, 1 apart along z.
// Scenery: tree(pine) person(coat, hair) lamp(big) wall() wallTower() gate() bridge(length)
//   ship() boat(color) well(). Walls run along z, a gate opens along x, a bridge runs along z.
//   Scenery the kit leaves out uses the fantasy kit's.
// Land around the town (plan.land, from the world map): the same tree(pine), plus rock() crag()
//   cactus() deadTree() reeds() field() ruin() vent(). One cell wide, no taller than TOWN_PLANT_HEIGHT.
// Tools (t): see `tools` in createTownBrush. A shape that throws is replaced, not fatal.
// ---------------------------------------------------------------------------

const TOWN_KITS = [];
const TOWN_BASE_KIT_ID = 'fantasy';

/** Same table as SETTLEMENT_BUILDING_LOTS in src/settlementTownCore.ts (a test compares them). */
const TOWN_LOTS = {
    house: [2, 2], inn: [3, 3], shop: [3, 2], market: [1, 3], warehouse: [4, 2], workshop: [3, 2],
    tower: [2, 2], shrine: [3, 3], clinic: [2, 2], barracks: [3, 2], ruins: [2, 2],
};

/** dir = towards the sun or moon; up/down = sky and ground bounce; top/bottom = backdrop. */
const TOWN_LIGHT = {
    day: { dir: [0.32, 1, 0.72], sun: '#fff4e0', sunPower: 2.9, up: '#d6ecfa', down: '#a9b08a', skyPower: 1.15, exposure: 0.59, top: '#79bfe0', bottom: '#d8eff5', glow: 0 },
    night: { dir: [-0.4, 0.9, 0.55], sun: '#8fb0ff', sunPower: 0.55, up: '#4a64a8', down: '#26304f', skyPower: 0.8, exposure: 0.68, top: '#0d1836', bottom: '#2a4473', glow: 1 },
};

const TOWN_MAX_LAMPS = 8;

/** Tallest each plant or rock may be drawn at scale 1; the engine shrinks them to keep the town in view. */
const TOWN_PLANT_HEIGHT = { tree: 1.6, rock: 0.6, crag: 1.7, cactus: 1, deadTree: 1.2, reeds: 0.6, field: 0.3, ruin: 1, vent: 0.7 };

/**
 * Look of each world-map biome code (TILE_BIOME_CODES in src/tileOvermapCore.ts); a code not listed uses 'o'.
 * ground/tufts = colours, rise = how steeply the land climbs away from the town,
 * grow = [shape, chance per cell, share of pines]; the first entry also stands inside the town.
 */
const TOWN_LAND = {
    o: { ground: '#7fa654', rise: 0.02, grow: [['tree', 0.16, 0.3]], tufts: ['#6f9f4a', '#8fb85e', '#f2c14e', '#f6f0e4', '#e8909a'] },
    p: { ground: '#93b558', rise: 0.01, fields: 0.42, grow: [['tree', 0.07, 0.1]], tufts: ['#a9c266', '#d9c766', '#f2c14e', '#f6f0e4'] },
    f: { ground: '#64904a', rise: 0.07, grow: [['tree', 0.66, 0.6], ['rock', 0.04]], tufts: ['#5d8a45', '#77a552', '#b9c86a'] },
    c: { ground: '#84aa5a', rise: 0.04, grow: [['tree', 0.12, 0.4], ['rock', 0.07]], tufts: ['#a9b868', '#e8dcae', '#f6f0e4'] },
    m: { ground: '#8f8b80', rise: 0.5, grow: [['tree', 0.12, 1], ['crag', 0.16], ['rock', 0.22]], tufts: ['#7d8a5c', '#a39c8d'], home: '#8a9e60', peak: '#f0f3f5' },
    n: { ground: '#e9eff3', rise: 0.22, grow: [['tree', 0.2, 1], ['rock', 0.08]], tufts: ['#ffffff', '#cfdbe3'], peak: '#ffffff' },
    d: { ground: '#dfc182', rise: 0.13, grow: [['cactus', 0.09], ['rock', 0.07]], tufts: ['#c9a765', '#b9a55c', '#ecd59b'] },
    w: { ground: '#6b7d4a', rise: 0, grow: [['deadTree', 0.12], ['reeds', 0.45]], tufts: ['#59693c', '#8a9455', '#4f6040'] },
    x: { ground: '#a08a66', rise: 0.05, grow: [['deadTree', 0.1], ['rock', 0.12]], tufts: ['#8a7650', '#b39d74'] },
    v: { ground: '#574d4b', rise: 0.42, grow: [['rock', 0.2], ['vent', 0.09], ['crag', 0.1], ['deadTree', 0.06]], tufts: ['#453c3b', '#6b5d57'], home: '#7d8258' },
    r: { ground: '#8a9a62', rise: 0.03, grow: [['deadTree', 0.05], ['ruin', 0.14], ['tree', 0.08, 0.2], ['rock', 0.1]], tufts: ['#76874f', '#a8a07e'] },
    g: { ground: '#77766c', rise: 0.2, grow: [['rock', 0.24], ['crag', 0.12], ['deadTree', 0.06]], tufts: ['#66685a', '#8b8878'], home: '#87965f' },
};
TOWN_LAND.s = TOWN_LAND.c;
TOWN_LAND.y = { ...TOWN_LAND.p, fields: 0.2, grow: [['tree', 0.14, 0.1]] };
TOWN_LAND.u = TOWN_LAND.g;
const TOWN_SAND = '#e2cf9c';

/** How tall things may be at a distance (cells) from the town's edge before they cover it at the opening camera angle. */
function townSightLine(away, towardCamera) {
    return away * 0.6 + (towardCamera ? 0 : 1.3);
}

function registerTownKit(kit) {
    if (kit && kit.id && typeof kit.shapes === 'function') { TOWN_KITS.push(kit); }
}

function getTownKit(id) {
    return TOWN_KITS.find((kit) => kit.id === id) || null;
}

/** 'auto' follows the world theme the snapshot already carries; unknown themes use fantasy. */
function resolveTownKit(choice, theme) {
    return getTownKit(choice)
        || TOWN_KITS.find((kit) => (kit.themes || []).includes(theme))
        || getTownKit(TOWN_BASE_KIT_ID)
        || TOWN_KITS[0]
        || null;
}

/** Which shape draws a building: the kit's own, its house, then the base kit. */
function pickTownShape(shapes, base, type) {
    return [shapes[type], shapes.house, base[type], base.house].filter((fn) => typeof fn === 'function');
}

/** Camera target and distance at which the box just fills the frame, centred (corner by corner, both axes). */
function fitTownCamera(box, yawDeg, pitchDeg, fovDeg, aspect) {
    const yaw = yawDeg * Math.PI / 180;
    const pitch = pitchDeg * Math.PI / 180;
    const tanY = Math.tan(fovDeg * Math.PI / 360);
    const tanX = tanY * aspect;
    const back = [Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)];
    const right = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const up = [-Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch), -Math.sin(pitch) * Math.cos(yaw)];
    const corners = [box.x0, box.x1].flatMap((x) => [0, box.top].flatMap((y) => [box.z0, box.z1].map((z) => [x, y, z])));
    const target = { x: (box.x0 + box.x1) / 2, y: 0, z: (box.z0 + box.z1) / 2 };
    let distance = 4;
    for (let pass = 0; pass < 4; pass++) {
        const seen = corners.map((c) => {
            const v = [c[0] - target.x, c[1] - target.y, c[2] - target.z];
            const dot = (a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
            return { back: dot(back), right: dot(right), up: dot(up) };
        });
        distance = Math.max(4, ...seen.map((s) => s.back + Math.max(Math.abs(s.right) / tanX, Math.abs(s.up) / tanY)));
        if (pass === 3) { break; }
        // Near corners look lower and larger than far ones; slide the target so the picture is centred.
        const heights = seen.map((s) => s.up / (distance - s.back));
        target.y += (Math.max(...heights) + Math.min(...heights)) / 2 * distance / Math.cos(pitch);
    }
    return { target, distance };
}

/**
 * Everything a style kit needs to draw, without a town around it. The town view and the 3D world map share it.
 * What is drawn collects in batches; take() turns them into meshes under `parent` and starts empty ones.
 */
function createTownBrush(kit) {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pick = (list) => list[Math.floor(rnd() * list.length)];
    const look = kit.ground || {};
    /** Soil, sand and grass colour after the kit's tint. */
    const soil = (hex) => (look.tint ? `#${new THREE.Color(hex).lerp(new THREE.Color(look.tint), look.mix ?? 0.5).getHexString()}` : hex);
    const colors = new Map();
    const lin = (hex) => {
        if (!colors.has(hex)) { colors.set(hex, new THREE.Color(hex).convertSRGBToLinear()); }
        return colors.get(hex);
    };

    // ---- batches: many small shapes, one mesh per material ------------------
    const scrap = new THREE.Vector3();
    const normalMatrix = new THREE.Matrix3();
    class Batch {
        constructor() { this.p = []; this.n = []; this.c = []; }
        add(geo, hex, matrix, vary) {
            const pos = geo.attributes.position;
            const nor = geo.attributes.normal;
            const index = geo.index;
            const color = lin(hex);
            const k = 1 + (rnd() - 0.5) * vary;
            normalMatrix.getNormalMatrix(matrix);
            const count = index ? index.count : pos.count;
            for (let i = 0; i < count; i++) {
                const v = index ? index.getX(i) : i;
                scrap.fromBufferAttribute(pos, v).applyMatrix4(matrix);
                this.p.push(scrap.x, scrap.y, scrap.z);
                scrap.fromBufferAttribute(nor, v).applyMatrix3(normalMatrix).normalize();
                this.n.push(scrap.x, scrap.y, scrap.z);
                this.c.push(color.r * k, color.g * k, color.b * k);
            }
            geo.dispose();
        }
        cut(length) { this.p.length = this.n.length = this.c.length = length; }
        mesh(material) {
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
            g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
            g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
            const m = new THREE.Mesh(g, material);
            m.castShadow = m.receiveShadow = true;
            return m;
        }
    }
    const mats = {
        solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, flatShading: true, side: THREE.DoubleSide }),
        lit: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, emissive: lin('#ffb347').clone(), emissiveIntensity: 0 }),
        dark: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.1 }),
        lamp: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, emissive: lin('#ffd08a').clone(), emissiveIntensity: 0 }),
        neon: new THREE.MeshBasicMaterial({ vertexColors: true }),
    };
    const fresh = () => ({ solid: new Batch(), lit: new Batch(), dark: new Batch(), lamp: new Batch(), neon: new Batch() });
    const flush = (batches, parent) => {
        for (const k of Object.keys(batches)) { if (batches[k].p.length) { parent.add(batches[k].mesh(mats[k])); } }
        return parent;
    };
    let out = fresh();

    // ---- drawing tools handed to kits (origin of a part = bottom centre) -----
    let M = new THREE.Matrix4();
    const tf = (x, y, z, ry = 0, rx = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s));
    /** Runs fn with everything it draws moved, turned (radians about y) and scaled. */
    const place = (x, y, z, ry, fn, s = 1) => {
        const keep = M;
        M = M.clone().multiply(tf(x, y, z, ry, 0, 0, s));
        try { fn(); } finally { M = keep; }
    };
    /** o: rx ry rz (radians), v = colour variation 0-1, b = 'solid' | 'lit' | 'dark' | 'lamp' | 'neon' (glows in its own colour, day and night), mid = centre the part. */
    const put = (geo, hex, x, y, z, o = {}) => out[o.b || 'solid'].add(geo, hex, M.clone().multiply(tf(x, y, z, o.ry, o.rx, o.rz)), o.v ?? 0.06);
    const box = (w, h, d, hex, x, y, z, o = {}) => {
        const g = new THREE.BoxGeometry(w, h, d);
        if (!o.mid) { g.translate(0, h / 2, 0); }
        put(g, hex, x, y, z, o);
    };
    const cyl = (top, bottom, h, hex, x, y, z, o = {}) => {
        const g = new THREE.CylinderGeometry(top, bottom, h, o.seg || 8);
        if (!o.mid) { g.translate(0, h / 2, 0); }
        put(g, hex, x, y, z, o);
    };
    const ball = (r, hex, x, y, z, o = {}) => {
        const g = new THREE.IcosahedronGeometry(r, o.det ?? 1);
        if (o.sy) { g.scale(1, o.sy, 1); }
        put(g, hex, x, y, z, o);
    };
    /** Loose triangles: a flat list of [x, y, z] corners. */
    const poly = (points, hex, o) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
        g.computeVertexNormals();
        put(g, hex, 0, 0, 0, o);
    };
    /** Calls fn(side, length) on each wall of a w (x) by d (z) block, facing +z. Side 1 is the front. */
    const four = (w, d, fn) => {
        for (let s = 0; s < 4; s++) {
            place(0, 0, 0, s * Math.PI / 2, () => place(0, 0, (s % 2 ? w : d) / 2, 0, () => fn(s, s % 2 ? d : w)));
        }
    };
    const hull = (l, w, h, hex) => {
        const g = new THREE.BoxGeometry(l, h, w, 10, 2, 1);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const t = Math.abs(p.getX(i)) / (l / 2);
            const low = 0.5 - p.getY(i) / h;
            p.setZ(i, p.getZ(i) * (1 - Math.pow(t, 2.6) * 0.92) * (1 - low * 0.45));
            p.setY(i, p.getY(i) + Math.pow(t, 2.4) * h * 0.35);
        }
        g.computeVertexNormals();
        put(g, hex, 0, h / 2, 0, { v: 0 });
    };
    const barrel = (x, z) => {
        cyl(0.11, 0.1, 0.28, '#9a6b41', x, 0, z, { v: 0.15 });
        for (const y of [0.07, 0.19]) { cyl(0.118, 0.118, 0.03, '#4a4a4e', x, y, z); }
    };
    const crate = (x, z, s = 0.28, y = 0) => box(s, s, s, '#b98a55', x, y, z, { ry: rnd() * 0.5, v: 0.2 });
    const lamps = [];
    const smokes = [];
    const beams = [];
    const mark = (list) => (x, y, z, color) => { list.push(Object.assign(new THREE.Vector3(x, y, z).applyMatrix4(M), { color })); };
    const tools = {
        THREE, place, put, box, cyl, ball, poly, four, hull, barrel, crate, rnd, pick,
        /** Night light (x, y, z, colour), chimney smoke, lighthouse beam at a point of the current shape. */
        addLamp: mark(lamps), addSmoke: mark(smokes), addBeam: mark(beams),
    };
    const baseKit = getTownKit(TOWN_BASE_KIT_ID) || kit;
    const base = baseKit.shapes(tools);
    const shapes = kit === baseKit ? base : { ...kit.shapes(tools) };
    const warnings = [];
    /** Draws the first candidate that works; a broken shape leaves nothing behind. */
    const draw = (name, candidates, ...args) => {
        for (const shape of candidates) {
            const from = Object.keys(out).map((k) => [k, out[k].p.length]);
            const lists = [lamps, smokes, beams].map((l) => [l, l.length]);
            try { shape(...args); return true; } catch (error) {
                warnings.push(`${kit.id}.${name}: ${error && error.message}`);
                for (const [k, n] of from) { out[k].cut(n); }
                for (const [l, n] of lists) { l.length = n; }
            }
        }
        return false;
    };
    const scenery = (name, ...args) => draw(name, [shapes[name], base[name]].filter(Boolean), ...args);
    /** Draws fn into a group of its own, from the origin. Its lamps are dropped: a moving light is not placed. */
    const aside = (fn) => {
        const keep = [out, M, lamps.length];
        out = fresh();
        M = new THREE.Matrix4();
        try { fn(); return flush(out, new THREE.Group()); } finally { [out, M, lamps.length] = keep; }
    };
    const take = (parent) => { const full = out; out = fresh(); return flush(full, parent); };
    return { ...tools, tf, lin, soil, look, mats, lamps, smokes, beams, shapes, base, warnings, draw, scenery, aside, take };
}

/** Sun, sky, lamp glow and backdrop of a kit, for a model of `size` cells around `mid`. */
function createTownSky(scene, kit, brush, mid, size) {
    const { lin, mats, lamps } = brush;
    const reach = size * 0.75 + 1;
    const sun = new THREE.DirectionalLight(0xffffff, 1);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: size * 3.5 });
    sun.target.position.set(mid.x, 0, mid.z);
    const sky = new THREE.HemisphereLight(0xffffff, 0x888888, 0.6);
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(size * 4, size * 4), new THREE.ShadowMaterial({ opacity: 0.22 }));
    shade.rotation.x = -Math.PI / 2;
    shade.position.set(mid.x, -1.61, mid.z);
    shade.receiveShadow = true;
    scene.add(sun, sun.target, sky, shade);
    // Spread the few real lights over the town instead of lighting one street.
    const lit = [];
    for (const p of lamps) { if (lit.length < TOWN_MAX_LAMPS && lit.every((o) => o.distanceTo(p) > 2.6)) { lit.push(p); } }
    const glow = lit.map((p) => {
        const l = new THREE.PointLight(lin(p.color || '#ffab52'), 0, 5.2, 1.6);
        l.position.copy(p);
        l.position.y += 0.15;
        l.visible = false;
        scene.add(l);
        return l;
    });

    const backdrops = {};
    function backdrop(time, light) {
        if (!backdrops[time]) {
            const canvas = document.createElement('canvas');
            canvas.width = 2;
            canvas.height = 256;
            const g = canvas.getContext('2d');
            const fade = g.createLinearGradient(0, 0, 0, 256);
            fade.addColorStop(0, light.top);
            fade.addColorStop(1, light.bottom);
            g.fillStyle = fade;
            g.fillRect(0, 0, 2, 256);
            backdrops[time] = new THREE.CanvasTexture(canvas);
            backdrops[time].encoding = THREE.sRGBEncoding;
        }
        return backdrops[time];
    }
    return {
        /** Returns the light in use, so the caller can follow its exposure and glow. */
        setTime(time) {
            const light = { ...(TOWN_LIGHT[time] || TOWN_LIGHT.day), ...((kit.light || {})[time] || {}) };
            sun.position.set(...light.dir).normalize().multiplyScalar(size * 1.65).add(sun.target.position);
            sun.color.copy(lin(light.sun));
            sun.intensity = light.sunPower;
            sky.color.copy(lin(light.up));
            sky.groundColor.copy(lin(light.down));
            sky.intensity = light.skyPower;
            mats.lit.emissiveIntensity = light.glow * 1.5;
            mats.lamp.emissiveIntensity = 0.15 + light.glow * 2.2;
            for (const l of glow) { l.intensity = light.glow * 1.5; l.visible = light.glow > 0; }
            scene.background = backdrop(time, light);
            return light;
        },
        dispose() { for (const texture of Object.values(backdrops)) { texture.dispose(); } },
    };
}

function buildTownScene(plan, kit, options = {}) {
    const brush = createTownBrush(kit);
    const { place, box, cyl, ball, poly, rnd, pick, lin, soil, look, mats, lamps, smokes, beams, shapes, base, warnings, draw, scenery } = brush;
    const W = plan.width;
    const D = plan.depth;
    const land = plan.land;
    const P = land ? land.pad : 0;
    const size = Math.max(W, D) + P * 2;
    const biome = (code) => TOWN_LAND[code] || TOWN_LAND.o;
    const home = biome(land ? land.home : 'o');
    const mid = { x: (W - 1) / 2, z: (D - 1) / 2 };
    const inTown = (x, y) => x >= 0 && y >= 0 && x < W && y < D;
    const landAt = (x, y) => (land && !inTown(x, y) && land.rows[y + P] ? land.rows[y + P][x + P] : undefined);
    /** Town cell, 'w' or ',' (land) in the band around it, undefined beyond the model. */
    const at = (x, y) => {
        if (inTown(x, y)) { return plan.cells[y][x]; }
        const code = landAt(x, y);
        return code && (code === 's' ? 'w' : ',');
    };
    const wet = (x, y) => 'wdb'.includes(at(x, y) || '-');
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];

    // ---- ground -------------------------------------------------------------
    const built = new Set();
    for (const b of plan.buildings) {
        for (let j = 0; j < b.d; j++) { for (let i = 0; i < b.w; i++) { built.add(`${b.x + i},${b.y + j}`); } }
    }
    function ground() {
        for (let y = 0; y < D; y++) {
            for (let x = 0; x < W; x++) {
                const c = at(x, y);
                if (wet(x, y)) { continue; }
                box(1, 1.05, 1, soil('#8a6b4f'), x, -1.2, y, { v: 0.12 });
                const paved = c === 'p' || c === 'G';
                if (paved) {
                    box(1, 0.13, 1, '#a89e8f', x, -0.15, y);
                    for (let a = 0; a < 3; a++) {
                        for (let b = 0; b < 3; b++) { box(0.3, 0.05, 0.3, look.paving || '#c9bda8', x - 0.333 + a * 0.333, -0.03, y - 0.333 + b * 0.333, { v: 0.22 }); }
                    }
                } else {
                    const turf = soil(c === 'h' ? '#6b5a48' : home.home || home.ground);
                    for (const a of [-0.25, 0.25]) { for (const b of [-0.25, 0.25]) { box(0.5, 0.15, 0.5, turf, x + a, -0.15, y + b, { v: 0.16 }); } }
                    if (c === 'r') {
                        for (let i = 0; i < 6; i++) { cyl(0.13 + rnd() * 0.07, 0.16, 0.035, soil('#cdb893'), x + (rnd() - 0.5) * 0.75, 0, y + (rnd() - 0.5) * 0.75, { seg: 6, v: 0.2 }); }
                    } else if (c === 'h') {
                        for (let i = 0; i < 3; i++) { ball(0.08 + rnd() * 0.1, i ? '#4a4038' : '#ff7a3a', x + (rnd() - 0.5) * 0.7, 0.02, y + (rnd() - 0.5) * 0.7, { det: 0, b: i ? 'solid' : 'lamp', v: 0.2 }); }
                    }
                }
                for (const [a, b] of dirs) {
                    if (!wet(x + a, y + b)) { continue; }
                    if (paved) {
                        box(a ? 0.1 : 1, 0.8, b ? 0.1 : 1, '#8f877b', x + a * 0.5, -0.8, y + b * 0.5, { v: 0.15 });
                        box(a ? 0.2 : 1.02, 0.08, b ? 0.2 : 1.02, '#d8ccb8', x + a * 0.44, 0, y + b * 0.44, { v: 0.1 });
                    } else {
                        for (let i = 0; i < 3; i++) {
                            ball(0.16 + rnd() * 0.16, '#9b948a', x + a * (0.5 + rnd() * 0.12) + (b ? (i - 1) * 0.33 : 0), -0.3 + rnd() * 0.1, y + b * (0.5 + rnd() * 0.12) + (a ? (i - 1) * 0.33 : 0), { det: 0, sy: 0.7, v: 0.25 });
                        }
                    }
                }
            }
        }
        box(W + P * 2 + 0.5, 0.32, D + P * 2 + 0.5, '#5b3a26', mid.x, -1.52, mid.z);
        box(W + P * 2 + 0.8, 0.1, D + P * 2 + 0.8, '#46301f', mid.x, -1.6, mid.z);
    }
    const tufts = (x, h, y, colors) => {
        for (let i = 0; i < 3; i++) { ball(0.05 + rnd() * 0.07, soil(pick(colors)), x + (rnd() - 0.5) * 0.8, h + 0.03, y + (rnd() - 0.5) * 0.8, { det: 0 }); }
    };
    /** Land from the world map: a low-poly height field around the town, bare where it would hide it. */
    function outland() {
        if (!land) { return; }
        const hash = (x, y, s) => {
            let h = Math.imul(x + 64, 374761393) + Math.imul(y + 64, 668265263) + Math.imul(s, 1274126177);
            h = Math.imul(h ^ (h >>> 13), 1103515245);
            return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
        };
        const away = (px, py) => Math.hypot(Math.max(-0.5 - px, px - W + 0.5, 0), Math.max(-0.5 - py, py - D + 0.5, 0));
        const near = (px, py) => px > W - 0.5 || py > D - 0.5;
        /** Height at the corner between cells (cx - 1, cy - 1) and (cx, cy). */
        const height = (cx, cy) => {
            const d = away(cx - 0.5, cy - 0.5);
            const codes = [[-1, -1], [0, -1], [-1, 0], [0, 0]].map(([a, b]) => landAt(cx + a, cy + b)).filter(Boolean);
            if (!d || codes.includes('s')) { return 0; }
            const rise = codes.reduce((sum, c) => sum + biome(c).rise, 0) / codes.length;
            return Math.min(townSightLine(d, true) * 0.85, d * rise * (0.45 + 1.1 * hash(cx, cy, 3)));
        };
        for (let y = -P; y < D + P; y++) {
            for (let x = -P; x < W + P; x++) {
                const code = landAt(x, y);
                if (!code || code === ' ' || code === 's') { continue; }
                const site = biome(code);
                const shore = [-2, -1, 0, 1, 2].some((a) => [-2, -1, 0, 1, 2].some((b) => Math.abs(a) + Math.abs(b) < 3 && wet(x + a, y + b)));
                const beach = shore && 'cdpo'.includes(code);
                const c = [[x - 0.5, height(x, y), y - 0.5], [x + 0.5, height(x + 1, y), y - 0.5], [x - 0.5, height(x, y + 1), y + 0.5], [x + 0.5, height(x + 1, y + 1), y + 0.5]];
                const h = (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4;
                const lawn = site.home && code === land.home && away(x, y) < 0.6 + hash(x, y, 6) * 1.4; // town turf fades out
                const color = soil(beach ? TOWN_SAND : site.peak && h > 1.7 ? site.peak : lawn ? site.home : site.ground);
                poly([c[0], c[2], c[1]], color, { v: 0.12 });
                poly([c[1], c[2], c[3]], color, { v: 0.12 });
                // Banks at the water and at the rim of the model.
                for (const [a, b, i, j] of [[1, 0, 3, 1], [-1, 0, 0, 2], [0, 1, 2, 3], [0, -1, 1, 0]]) {
                    const next = at(x + a, y + b);
                    if (next !== undefined && !wet(x + a, y + b)) { continue; }
                    const low = (q) => [q[0], -1.2, q[2]];
                    poly([c[i], low(c[i]), c[j], c[j], low(c[i]), low(c[j])], soil(beach && next ? '#c9b483' : '#8a6b4f'), { v: 0.12 });
                    if (next && !beach) {
                        for (let k = 0; k < 2; k++) { ball(0.16 + rnd() * 0.16, '#9b948a', x + a * 0.52 + (b ? k * 0.5 - 0.25 : 0), -0.3, y + b * 0.52 + (a ? k * 0.5 - 0.25 : 0), { det: 0, sy: 0.7, v: 0.25 }); }
                    }
                }
                const d = away(x, y);
                const room = townSightLine(d, near(x, y)) - h;
                if (!beach && site.fields && hash(Math.floor(x / 3), Math.floor(y / 3), 9) < site.fields) {
                    if (room > TOWN_PLANT_HEIGHT.field) { place(x, h, y, (hash(Math.floor(x / 3), Math.floor(y / 3), 4) > 0.5 ? 1 : 0) * Math.PI / 2, () => scenery('field')); }
                    continue;
                }
                let r = rnd();
                const plant = site.grow.find(([, chance]) => (r -= beach ? chance * 0.3 : chance) < 0);
                if (!plant) { if (rnd() < 0.4) { tufts(x, h, y, site.tufts); } continue; }
                const scale = Math.min(0.75 + rnd() * 0.45, room / TOWN_PLANT_HEIGHT[plant[0]]);
                if (scale < 0.35) { tufts(x, h, y, site.tufts); continue; }
                const pine = rnd() < (plant[2] || 0);
                place(x + (rnd() - 0.5) * 0.3, h - 0.04, y + (rnd() - 0.5) * 0.3, rnd() * 6, () => scenery(plant[0], pine), scale);
            }
        }
    }
    function greenery() {
        const thick = home.grow[0][0] === 'tree' ? 1 : 0.45;
        const stood = new Set([...plan.markers, ...plan.wells].map((m) => `${m.x},${m.y}`));
        const near = (x, y) => {
            for (let a = -1; a < 2; a++) { for (let b = -1; b < 2; b++) { if (built.has(`${x + a},${y + b}`)) { return true; } } }
            return false;
        };
        for (let y = 0; y < D; y++) {
            for (let x = 0; x < W; x++) {
                if (at(x, y) !== '.' || built.has(`${x},${y}`) || stood.has(`${x},${y}`)) { continue; }
                const r = rnd();
                const rim = x < 2 || y < 2;
                // Only low growth on the sides nearest the camera, so trees never hide the town.
                const front = x >= W - 2 || y >= D - 2;
                const f = plan.focus;
                const central = x >= f.x0 && x <= f.x1 && y >= f.y0 && y <= f.y1;
                if (r < (front ? 0.06 : rim ? 0.5 : near(x, y) ? 0.08 : central ? 0.17 : 0.36) * (land ? thick : 1)) {
                    place(x + (rnd() - 0.5) * 0.4, 0, y + (rnd() - 0.5) * 0.4, rnd() * 6, () => scenery(home.grow[0][0], y < D * 0.22 || x < 2 || home.grow[0][2] === 1), 0.8 + rnd() * 0.45);
                } else if (r < 0.72) {
                    tufts(x, 0, y, home.tufts);
                }
            }
        }
    }
    function walls() {
        const solid = (x, y) => 'xG'.includes(at(x, y) || '-');
        for (let y = 0; y < D; y++) {
            for (let x = 0; x < W; x++) {
                const c = at(x, y);
                if (c !== 'x' && c !== 'G') { continue; }
                const ew = solid(x - 1, y) || solid(x + 1, y);
                const ns = solid(x, y - 1) || solid(x, y + 1);
                const turn = ew && !ns ? Math.PI / 2 : 0;
                if (c === 'G') { place(x, 0, y, turn, () => scenery('gate')); continue; }
                const corner = ew && ns;
                if (corner) { place(x, 0, y, Math.PI / 2, () => scenery('wall')); }
                place(x, 0, y, turn, () => { scenery('wall'); if (corner || (ew ? x : y) % 6 === 2) { scenery('wallTower'); } });
            }
        }
    }
    function crossings() {
        for (let y = 0; y < D; y++) {
            for (let x = 0; x < W; x++) {
                const c = at(x, y);
                if (c === 'd') {
                    const alongX = 'd'.includes(at(x - 1, y) || '-') || 'd'.includes(at(x + 1, y) || '-');
                    place(x, 0, y, alongX ? 0 : Math.PI / 2, () => {
                        for (let i = 0; i < 5; i++) { box(0.18, 0.06, 0.92, '#b58a5c', -0.4 + i * 0.2, -0.04, 0, { v: 0.25 }); }
                        for (const s of [-1, 1]) {
                            box(1, 0.08, 0.08, '#7d5535', 0, -0.12, s * 0.38);
                            if ((x + y) % 2) { cyl(0.06, 0.07, 1.25, '#6d4a35', 0, -1.1, s * 0.5); cyl(0.075, 0.075, 0.05, '#e9dcc9', 0, 0.15, s * 0.5); }
                        }
                    });
                }
                if (c === 'b') {
                    // One bridge per straight run, drawn from its first cell.
                    const alongX = at(x - 1, y) === 'b' || at(x + 1, y) === 'b' || (!wet(x - 1, y) && !wet(x + 1, y));
                    if (at(x - (alongX ? 1 : 0), y - (alongX ? 0 : 1)) === 'b') { continue; }
                    let n = 1;
                    while (at(x + (alongX ? n : 0), y + (alongX ? 0 : n)) === 'b') { n++; }
                    place(x + (alongX ? (n - 1) / 2 : 0), 0, y + (alongX ? 0 : (n - 1) / 2), alongX ? Math.PI / 2 : 0, () => scenery('bridge', n));
                }
            }
        }
    }
    const pickMeshes = [];
    const pickMaterial = new THREE.MeshBasicMaterial();
    const pickBox = (w, h, d, x, z, data) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), pickMaterial);
        m.position.set(x, h / 2, z);
        m.visible = false; // still answers the raycaster
        m.userData = data;
        pickMeshes.push(m);
        return m;
    };
    function buildings() {
        for (const b of plan.buildings) {
            const x = b.x + (b.w - 1) / 2;
            const z = b.y + (b.d - 1) / 2;
            const [deep, wide] = TOWN_LOTS[b.type] || TOWN_LOTS.house;
            const fit = b.front % 2 ? Math.min(b.d / deep, b.w / wide) : Math.min(b.w / deep, b.d / wide);
            const stalls = Math.max(1, Math.min(3, b.front % 2 ? b.w : b.d));
            const site = b.type === 'market' ? { ...b, stalls: Array.from({ length: stalls }, (_, i) => [((b.variant || 0) + i) % 3, i - (stalls - 1) / 2]) } : b;
            const scale = b.type === 'market' ? 1 : Math.max(0.42, Math.min(1.15, fit));
            place(x, 0.02, z, -b.front * Math.PI / 2, () => draw(b.type, pickTownShape(shapes, base, b.type), site), scale);
            pickBox(b.w * 0.92, 2.4 * scale, b.d * 0.92, x, z, { kind: 'block', label: b.label, type: b.type });
        }
        for (const w of plan.wells) {
            place(w.x, 0, w.y, 0, () => scenery('well'));
            pickBox(0.9, 1.1, 0.9, w.x, w.y, { kind: 'block', label: w.label });
        }
    }
    function streetLamps() {
        let n = 0;
        for (let y = 0; y < D; y++) {
            for (let x = 0; x < W; x++) {
                if (!'pr'.includes(at(x, y)) || built.has(`${x},${y}`) || (x * 5 + y * 3) % 11) { continue; }
                const side = dirs.find(([a, b]) => at(x + a, y + b) === '.' || built.has(`${x + a},${y + b}`));
                if (!side || n >= 16) { continue; }
                n++;
                place(x + side[0] * 0.4, 0, y + side[1] * 0.4, 0, () => scenery('lamp', n % 2 === 1));
            }
        }
    }
    const PERSON = {
        player: ['#2f8f9d', '#33415c'], merchant: ['#f2c14e', '#a8552f'],
        visitor: ['#9a7bb0', '#4a3426'], resident: ['#e07a5f', '#6b4230'],
    };
    const PIN = { incident: '#d9483b', stock_low: '#e3ae45', project: '#4c8c95', structure_note: '#f3e7cf' };
    function markers() {
        for (const m of plan.markers) {
            const top = 'd'.includes(at(m.x, m.y)) ? 0.03 : 0.02;
            place(m.x, top, m.y, 0, () => {
                if (PERSON[m.kind]) { scenery('person', ...PERSON[m.kind]); } else {
                    cyl(0.02, 0.025, 0.55, '#6d4a35', 0, 0, 0);
                    box(0.05, 0.22, 0.34, PIN[m.kind] || PIN.structure_note, 0, 0.42, 0, { ry: Math.PI / 4, v: 0 });
                }
                if (m.kind === 'player') { // "you are here"
                    cyl(0.13, 0, 0.24, '#ffd75f', 0, 0.86, 0, { seg: 4, b: 'lamp', v: 0 });
                }
            });
            pickBox(0.5, 0.9, 0.5, m.x, m.y, { kind: 'marker', id: m.id, label: m.label });
        }
    }

    // ---- assemble -----------------------------------------------------------
    const scene = new THREE.Scene();
    const town = new THREE.Group();
    scene.add(town);
    ground(); walls(); crossings(); buildings(); streetLamps(); markers(); greenery(); outland();
    brush.take(town);
    for (const m of pickMeshes) { town.add(m); }

    // ---- sea: small facets that rise and fall together ----------------------
    const SEA_Y = -0.34;
    let sea = null;
    let seaRest = null;
    const wave = (x, z, t) => 0.035 * Math.sin(x * 1.7 + t * 1.1) + 0.03 * Math.sin(z * 2.1 - t * 0.9) + 0.018 * Math.sin((x + z) * 3.3 + t * 1.6);
    (function buildSea() {
        const p = [];
        const c = [];
        const deep = lin('#1f6f93');
        const shallow = lin('#3aa0ae');
        const foam = lin('#dff3ea');
        const shore = (px, pz) => {
            let m = 9;
            for (let a = -3; a < 4; a++) {
                for (let b = -3; b < 4; b++) {
                    const x = Math.round(px) + a;
                    const y = Math.round(pz) + b;
                    if (at(x, y) === undefined || wet(x, y)) { continue; }
                    m = Math.min(m, Math.hypot(Math.max(0, Math.abs(px - x) - 0.5), Math.max(0, Math.abs(pz - y) - 0.5)));
                }
            }
            return m;
        };
        const tint = (d) => (d < 0.12 ? foam.clone().lerp(shallow, d / 0.16) : shallow.clone().lerp(deep, Math.min(1, d / 3.2)));
        const push = (v, color) => { p.push(...v); c.push(color.r, color.g, color.b); };
        for (let y = -P; y < D + P; y++) {
            for (let x = -P; x < W + P; x++) {
                if (!wet(x, y)) { continue; }
                const s = 1 / 3;
                for (let a = 0; a < 3; a++) {
                    for (let b = 0; b < 3; b++) {
                        const X = x - 0.5 + a * s;
                        const Z = y - 0.5 + b * s;
                        for (const [i, j] of [[X, Z], [X, Z + s], [X + s, Z], [X + s, Z], [X, Z + s], [X + s, Z + s]]) { push([i, 0, j], tint(shore(i, j))); }
                    }
                }
                for (const [a, b] of dirs) { // cut face at the rim of the model
                    if (at(x + a, y + b) !== undefined) { continue; }
                    const X = x + a * 0.5;
                    const Z = y + b * 0.5;
                    const u = a ? [0, 0.5] : [0.5, 0];
                    const q = [[X - u[0], 0, Z - u[1]], [X + u[0], 0, Z + u[1]], [X - u[0], -0.9, Z - u[1]], [X + u[0], -0.9, Z + u[1]]];
                    for (const k of (a > 0 || b < 0 ? [0, 1, 2, 1, 3, 2] : [0, 2, 1, 1, 2, 3])) { push(q[k], lin(k > 1 ? '#17506e' : '#2f8ba3')); }
                }
            }
        }
        if (!p.length) { return; }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
        g.computeVertexNormals();
        sea = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.05, flatShading: true, side: THREE.DoubleSide }));
        sea.position.y = SEA_Y;
        sea.receiveShadow = true;
        town.add(sea);
        seaRest = p;
    }());

    // ---- boats, smoke, gulls, lighthouse beam -------------------------------
    const boats = [];
    (function moorBoats() {
        const spots = [];
        for (let y = 1; y < D - 1; y++) {
            for (let x = 1; x < W - 1; x++) {
                if (at(x, y) !== 'w' || [[1, 0], [-1, 0]].some(([a, b]) => at(x + a, y + b) !== 'w')) { continue; }
                const pier = at(x, y - 1) === 'd' || at(x, y + 1) === 'd';
                const open = at(x, y - 1) === 'w' && at(x, y + 1) === 'w';
                if (pier || open) { spots.push({ x, y, pier, open, key: (pier ? 0 : 1) + ((x * 7 + y * 13) % 17) / 17 }); }
            }
        }
        spots.sort((a, b) => a.key - b.key);
        const taken = [];
        const paint = ['#3f7f8c', '#cf4434', '#f2c14e', '#f7f1e6'];
        let ship = false;
        const max = Math.min(5, Math.ceil(spots.length / 14));
        for (const s of spots) {
            if (boats.length >= max) { break; }
            if (taken.some((o) => Math.hypot(o.x - s.x, o.y - s.y) < 3.2)) { continue; }
            const big = !ship && s.pier && at(s.x - 1, s.y) === 'w' && at(s.x + 1, s.y) === 'w'
                && [1, -1].some((k) => [-1, 0, 1].every((a) => at(s.x + a, s.y + k) === 'w'));
            const g = brush.aside(() => { if (big) { ship = true; scenery('ship'); } else { scenery('boat', paint[boats.length % 4]); } });
            const awayY = at(s.x, s.y - 1) === 'd' ? 0.25 : at(s.x, s.y + 1) === 'd' ? -0.25 : 0;
            g.position.set(s.x, big ? -0.5 : -0.42, s.y + awayY);
            g.rotation.y = s.pier ? 0 : ((s.x * 5 + s.y) % 7) * 0.35;
            g.userData = { y: g.position.y, i: boats.length };
            town.add(g);
            boats.push(g);
            taken.push(s);
        }
    }());
    const puffs = smokes.slice(0, 8).flatMap((p, k) => [0, 1, 2].map((i) => {
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 1),
            new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, roughness: 1, depthWrite: false }));
        m.userData = { p, o: i / 3 + k * 0.13 };
        town.add(m);
        return m;
    }));
    const beamMeshes = beams.map((p) => {
        const g = new THREE.CylinderGeometry(0.12, 1.5, 11, 20, 1, true);
        g.translate(0, -5.5, 0);
        g.rotateZ(Math.PI / 2 - 0.1);
        const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { k: { value: 0 } },
            vertexShader: 'varying float d;void main(){d=length(position.xz)/11.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
            fragmentShader: 'uniform float k;varying float d;void main(){gl_FragColor=vec4(1.,.86,.58,k*pow(max(0.,1.-d),1.6)*.42);}',
        }));
        m.position.copy(p);
        town.add(m);
        return m;
    });

    // ---- light --------------------------------------------------------------
    const sky = createTownSky(scene, kit, brush, mid, size);
    const api = { scene, hitMeshes: pickMeshes, warnings, exposure: 1, hasMotion: Boolean(sea || puffs.length || boats.length) };
    api.setTime = (time) => {
        const light = sky.setTime(time);
        for (const m of beamMeshes) { m.material.uniforms.k.value = light.glow; m.visible = light.glow > 0; }
        api.exposure = light.exposure;
    };
    api.animate = (t) => {
        if (sea) {
            const p = sea.geometry.attributes.position;
            for (let i = 0; i < p.count; i++) { if (seaRest[i * 3 + 1] === 0) { p.setY(i, wave(seaRest[i * 3], seaRest[i * 3 + 2], t)); } }
            p.needsUpdate = true;
        }
        for (const b of boats) {
            b.position.y = b.userData.y + wave(b.position.x, b.position.z, t) * 1.3;
            b.rotation.z = Math.sin(t * 0.9 + b.userData.i) * 0.03;
            b.rotation.x = Math.sin(t * 1.1 + b.userData.i * 2) * 0.04;
        }
        for (const m of puffs) {
            const k = (t * 0.16 + m.userData.o) % 1;
            m.position.copy(m.userData.p);
            m.position.x += k * 0.7;
            m.position.y += k * 1.5;
            m.scale.setScalar(0.6 + k * 1.9);
            m.material.opacity = 0.42 * Math.sin(Math.PI * Math.min(1, k * 1.05 + 0.04)) * (1 - k * 0.5);
        }
        for (const m of beamMeshes) { m.rotation.y = t * 0.5; }
    };
    api.dispose = () => {
        scene.traverse((o) => {
            if (o.geometry) { o.geometry.dispose(); }
            if (o.material) { o.material.dispose(); }
            if (o.shadow && o.shadow.map) { o.shadow.map.dispose(); }
        });
        for (const m of Object.values(mats)) { m.dispose(); }
        sky.dispose();
        pickMaterial.dispose();
    };
    /** Close framing: the built-up area, not the whole slab. */
    api.frame = (aspect, fov) => {
        const f = plan.focus;
        const { target, distance } = fitTownCamera({ x0: f.x0 - 0.6, x1: f.x1 + 0.6, z0: f.y0 - 0.6, z1: f.y1 + 0.6, top: 2 }, 45, 33, fov, aspect);
        // Orbit targets use the snapshot's axes: y is the plane, z is height.
        return { target: { x: target.x, y: target.z, z: target.y }, distance, yaw: 45, pitch: 33, minDistance: 6, maxDistance: Math.max(distance * 1.8, size * 2.6) };
    };
    api.setTime(options.time);
    api.animate(0);
    return api;
}
