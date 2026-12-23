/* global THREE, document, window */

// ---------------------------------------------------------------------------
// 3D world map: the land of 86h-world-terrain.js as a table-top model, one unit per map tile.
// Drawn with the 3D town's brush and style kits (86f, 86g), so kits need nothing extra for it.
// Unknown land is a flat plain under cloud: nothing about it is in the data.
// ---------------------------------------------------------------------------

const RELIEF_FOV = 34;
const RELIEF_CELLS = 2; // terrain facets per tile and direction
const RELIEF_PITCH = [18, 84];

let _relief = null; // { renderer, model, key, world, labels, labelsFor }
let _reliefFailed = false;
let _reliefView = null; // camera: { yaw, pitch, distance, x, y, z }
let _reliefDrag = null;
let _reliefFrame = null;
let _reliefLast = 0;

/** Pure scene building: no page, no renderer. */
function buildReliefScene(msg, kit) {
    const t = worldTerrainOf(msg);
    const places = worldMapPlaces(msg, t);
    const field = createWorldField(t, places.filter((p) => !p.rumored));
    const palette = worldPalette(kit);
    const brush = createTownBrush(kit);
    const { place, box, cyl, ball, poly, lin, mats, shapes, base, draw, scenery } = brush;
    const hash = (x, y, s) => overmapHash(x, y, field.seed + s);
    const css = (c) => `#${c.map((n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0')).join('')}`;
    const size = Math.max(t.cols, t.rows);
    const mid = { x: t.cols / 2, z: t.rows / 2 };
    const scene = new THREE.Scene();
    const model = new THREE.Group();
    scene.add(model);

    // ---- land ---------------------------------------------------------------
    const nx = t.cols * RELIEF_CELLS;
    const ny = t.rows * RELIEF_CELLS;
    const grid = new Float32Array((nx + 1) * (ny + 1));
    for (let j = 0; j <= ny; j++) { for (let i = 0; i <= nx; i++) { grid[j * (nx + 1) + i] = field.height(i / RELIEF_CELLS, j / RELIEF_CELLS); } }
    const gridAt = (i, j) => grid[j * (nx + 1) + i];
    /** Height of the drawn surface, facets included. */
    const ground = (x, y) => {
        const gx = Math.max(0, Math.min(nx - 0.001, x * RELIEF_CELLS));
        const gy = Math.max(0, Math.min(ny - 0.001, y * RELIEF_CELLS));
        const i = Math.floor(gx);
        const j = Math.floor(gy);
        const u = gx - i;
        const v = gy - j;
        const b = gridAt(i + 1, j);
        const c = gridAt(i, j + 1);
        return u + v < 1 ? gridAt(i, j) * (1 - u - v) + b * u + c * v : gridAt(i + 1, j + 1) * (u + v - 1) + b * (1 - v) + c * (1 - u);
    };
    const paper = [196, 199, 208];
    const colorAt = (x, y, h) => {
        const { code, region } = field.at(x, y);
        if (code === WORLD_UNKNOWN) { return css(worldMix(paper, [170, 175, 190], worldNoise(x * 0.5, y * 0.5, 41))); }
        let color;
        if (code === 's' || h < (code === 'w' ? 0.02 : 0.09)) { color = palette.sand; } else {
            const look = palette.ground[code] || palette.ground.o;
            color = worldMix(look.base, look.alt, worldNoise(x * 1.7, y * 1.7, field.seed + 31) * 0.6);
            const top = TOWN_LAND[code] && TOWN_LAND[code].peak;
            if (code === 'm' && h > 1.1) { color = worldMix(color, [122, 117, 112], Math.min(0.8, h - 1.1)); }
            if (top && h > (code === 'n' ? 0.6 : 2.5)) { color = worldRgb(top); }
        }
        return css(region && region.rumored ? worldMix(color, paper, 0.62) : color);
    };
    const step = 1 / RELIEF_CELLS;
    for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
            const x = i * step;
            const y = j * step;
            const a = [x, gridAt(i, j), y];
            const b = [x + step, gridAt(i + 1, j), y];
            const c = [x, gridAt(i, j + 1), y + step];
            const d = [x + step, gridAt(i + 1, j + 1), y + step];
            poly([a, c, b], colorAt(x + step / 3, y + step / 3, (a[1] + b[1] + c[1]) / 3), { v: 0.07 });
            poly([b, c, d], colorAt(x + step * 0.67, y + step * 0.67, (d[1] + b[1] + c[1]) / 3), { v: 0.07 });
            // Cut faces at the rim of the model.
            for (const [on, p, q] of [[j === ny - 1, c, d], [j === 0, b, a], [i === nx - 1, d, b], [i === 0, a, c]]) {
                if (!on) { continue; }
                const low = (v) => [v[0], -1.2, v[2]];
                poly([p, low(p), q, q, low(p), low(q)], '#8a6b4f', { v: 0.1 });
            }
        }
    }
    box(t.cols + 0.8, 0.32, t.rows + 0.8, '#5b3a26', mid.x, -1.52, mid.z);
    box(t.cols + 1.4, 0.1, t.rows + 1.4, '#46301f', mid.x, -1.6, mid.z);

    // ---- roads and rivers ---------------------------------------------------
    const strip = (from, to, width, hex, lift, overWater) => {
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
        const n = Math.max(1, Math.ceil(length * 4));
        const side = [-(to[1] - from[1]) / (length || 1) * width / 2, (to[0] - from[0]) / (length || 1) * width / 2];
        const at = (k) => [from[0] + (to[0] - from[0]) * k / n, from[1] + (to[1] - from[1]) * k / n];
        const edge = ([x, y], s) => [x + side[0] * s, Math.max(ground(x + side[0] * s, y + side[1] * s), 0.02) + lift, y + side[1] * s];
        for (let k = 0; k < n; k++) {
            const p = at(k);
            const q = at(k + 1);
            const wet = ground((p[0] + q[0]) / 2, (p[1] + q[1]) / 2) < 0.03;
            const [a, b, c, d] = [edge(p, 1), edge(p, -1), edge(q, 1), edge(q, -1)];
            poly([a, c, b, b, c, d], wet && overWater ? overWater : hex, { v: 0.1 });
        }
    };
    for (const [a, b] of worldRoadLinks(t)) { strip(a, b, 0.26, '#d9c08c', 0.05, '#8d6a47'); }
    for (const river of (msg.navigation && msg.navigation.rivers) || []) {
        const points = (river.points || []).map((p) => [p.x / 1000 * t.cols, p.y / 1000 * t.rows]);
        for (let i = 1; i < points.length; i++) {
            if ([points[i - 1], points[i]].some(([x, y]) => field.tile(Math.floor(x), Math.floor(y)) === WORLD_UNKNOWN)) { continue; }
            strip(points[i - 1], points[i], Math.max(0.16, (river.width || 2) * 0.09), '#3f9cb8', 0.035);
        }
    }

    // ---- places ---------------------------------------------------------------
    const HALF = 0.5; // kit buildings are made for the town; here they stand at half size
    const building = (type, x, z, scale = HALF, front = 1, variant = 0) => place(x, 0, z, -front * Math.PI / 2,
        () => draw(type, pickTownShape(shapes, base, type), { type, variant, beacon: type === 'tower', label: '', stalls: [[0, -1], [1, 0], [2, 1]] }), scale);
    const small = (name, x, z, scale, turn = 0) => place(x, 0, z, turn, () => scenery(name), scale);
    const SETS = {
        village(v) { building('inn', 0, -0.5, 0.42, 1, v); building('house', -1.15, 0.2, 0.46, 1, v + 1); building('house', 1.15, 0.25, 0.46, 1, v + 2); small('well', 0, 0.75, 0.5); small('lamp', 0.6, 0.7, 0.6); },
        port(v) { building('warehouse', -0.95, -0.45, 0.4, 1, v); building('house', 0.55, -0.55, 0.44, 1, v); building('house', 1.3, 0.35, 0.44, 1, v + 1); building('tower', -1.5, 0.75, 0.42, 1, v); small('lamp', 0.1, 0.6, 0.6); },
        castle(v) { building('barracks', 0, 0, 0.62, 1, v); for (const [x, z] of [[-1.15, -0.85], [1.15, -0.85], [-1.15, 0.85], [1.15, 0.85]]) { building('tower', x, z, 0.42, 1, v); } },
        shrine(v) { building('shrine', 0, -0.2, 0.52, 1, v); building('house', 1.4, 0.5, 0.4, 1, v); small('tree', -1.3, 0.3, 0.6); },
        tower(v) { building('tower', 0, 0, 0.72, 1, v); building('house', 1.1, 0.5, 0.38, 1, v); },
        market(v) { building('market', 0, 0.55, 0.5, 1, v); building('shop', -0.95, -0.5, 0.44, 1, v); building('house', 0.9, -0.55, 0.44, 1, v); small('lamp', 1.3, 0.6, 0.6); },
        works(v) { building('workshop', -0.6, 0, 0.5, 1, v); building('warehouse', 1, -0.4, 0.36, 1, v); },
        dungeon() {
            small('crag', -0.5, -0.4, 0.9); small('crag', 0.55, -0.5, 0.75, 2); small('rock', 1, 0.4, 0.8);
            box(0.7, 0.85, 0.3, '#5d5863', 0, 0, 0.15); box(0.42, 0.6, 0.06, '#120d16', 0, 0, 0.31, { v: 0 });
            for (const x of [-0.5, 0.5]) { small('lamp', x, 0.55, 0.5); }
        },
        ruins(v) { building('ruins', 0, 0, 0.62, 1, v); small('ruin', 1.1, 0.4, 0.7); small('deadTree', -1.1, 0.3, 0.6); },
        camp() { cyl(0, 0.6, 0.85, '#d8c39a', -0.4, 0, 0, { seg: 6 }); cyl(0, 0.42, 0.6, '#c2a878', 0.65, 0, 0.3, { seg: 6 }); ball(0.09, '#ff9a4a', 0.1, 0.05, 0.75, { b: 'lamp', det: 0 }); },
    };
    const known = places.filter((p) => !p.rumored);
    known.forEach((p, i) => place(p.x, ground(p.x, p.y) - 0.02, p.y, 0, () => (SETS[p.kind] || SETS.village)(i % 3)));
    if (brush.lamps.length) { for (const l of brush.lamps) { l.y = Math.max(l.y, 0.2); } }

    // ---- what grows: each shape is drawn once and repeated ---------------------
    const stamps = new Map(); // key -> { make, spots: Matrix4[] }
    const spot = (key, make, x, y, h, turn, scale) => {
        if (!stamps.has(key)) { stamps.set(key, { make, spots: [] }); }
        stamps.get(key).spots.push(brush.tf(x, h, y, turn, 0, 0, scale));
    };
    const road = new Set(t.roads.map(([x, y]) => `${x},${y}`));
    const clear = (x, y, reach) => known.every((p) => Math.hypot(p.x - x, (p.y - y) * 0.9) > reach);
    for (let y = 0; y < t.rows; y++) {
        for (let x = 0; x < t.cols; x++) {
            const { code, region } = field.at(x + 0.5, y + 0.5);
            if (code === 's' || code === WORLD_UNKNOWN || !region || region.rumored || road.has(`${x},${y}`)) { continue; }
            if (code === 'y') {
                const h = ground(x + 0.5, y + 0.5);
                if (h > 0.1 && hash(x, y, 71) < 0.6 && clear(x + 0.5, y + 0.5, 2.3)) {
                    const v = Math.floor(hash(x, y, 72) * 3);
                    spot(`house${v}`, () => building('house', 0, 0, 1, 1, v), x + 0.5, y + 0.5, h - 0.02, Math.floor(hash(x, y, 73) * 4) * Math.PI / 2, 0.34);
                }
                continue;
            }
            const look = TOWN_LAND[code] || TOWN_LAND.o;
            for (let k = 0; k < 3; k++) {
                const px = x + hash(x * 3 + k, y, 74);
                const py = y + hash(x, y * 3 + k, 75);
                const h = ground(px, py);
                if (h < (code === 'w' ? 0.03 : 0.13) || h > 2.4 || !clear(px, py, 2) || field.code(px, py) !== code) { continue; }
                let r = hash(x * 5 + k, y * 7, 76);
                const plant = look.grow.find(([, chance]) => (r -= chance) < 0);
                if (!plant || road.has(`${Math.floor(px)},${Math.floor(py)}`)) { continue; }
                const pine = hash(x + k, y * 3, 77) < (plant[2] || 0);
                const v = Math.floor(hash(x, y + k * 9, 78) * 2);
                spot(`${plant[0]}${pine ? 'P' : ''}${v}`, () => scenery(plant[0], pine), px, py, h - 0.03, hash(x + k * 3, y, 79) * 6.28, 0.42 + hash(x, y + k, 80) * 0.24);
            }
        }
    }
    const clouds = [];
    let cloudMaterial = null; // its own, to keep clouds from outshining the known land at night
    for (let y = 0; y < t.rows; y++) {
        for (let x = 0; x < t.cols; x++) {
            const hidden = [-1, 0, 1].every((a) => [-1, 0, 1].every((b) => field.tile(x + a, y + b) === WORLD_UNKNOWN));
            if (hidden && hash(x, y, 81) < 0.3) { clouds.push(brush.tf(x + 0.5, 0.35 + hash(x, y, 82) * 0.35, y + 0.5, hash(x, y, 83) * 6.28, 0, 0, 0.8 + hash(x, y, 84) * 0.9)); }
        }
    }
    const repeat = (group, spots, shadow) => {
        for (const mesh of group.children) {
            const many = new THREE.InstancedMesh(mesh.geometry, mesh.material, spots.length);
            spots.forEach((m, i) => many.setMatrixAt(i, m));
            many.castShadow = many.receiveShadow = shadow;
            if (!shadow) { many.material = cloudMaterial = mesh.material.clone(); }
            many.frustumCulled = false; // its bounds are those of a single copy
            model.add(many);
        }
    };
    for (const { make, spots } of stamps.values()) { repeat(brush.aside(make), spots, true); }
    if (clouds.length) {
        repeat(brush.aside(() => {
            ball(0.75, '#f4f5f8', 0, 0, 0, { sy: 0.5, v: 0 });
            ball(0.55, '#eceef3', 0.7, -0.05, 0.15, { sy: 0.5, v: 0 });
            ball(0.5, '#ffffff', -0.6, -0.02, -0.2, { sy: 0.55, v: 0 });
        }), clouds, false);
    }
    brush.take(model);

    // ---- sea ------------------------------------------------------------------
    const wave = (x, z, s) => 0.03 * Math.sin(x * 1.3 + s * 0.9) + 0.025 * Math.sin(z * 1.7 - s * 0.8);
    const water = [];
    const waterColor = [];
    const deep = lin('#1f6f93');
    const shallow = lin('#49b0b8');
    for (let y = 0; y < t.rows; y++) {
        for (let x = 0; x < t.cols; x++) {
            if (![-1, 0, 1].some((a) => [-1, 0, 1].some((b) => field.tile(x + a, y + b) === 's'))) { continue; }
            for (const [a, b] of [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]]) {
                water.push(x + a, 0, y + b);
                const c = shallow.clone().lerp(deep, Math.max(0, Math.min(1, -ground(x + a, y + b) / 0.65)));
                waterColor.push(c.r, c.g, c.b);
            }
        }
    }
    let sea = null;
    if (water.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(water, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(waterColor, 3));
        g.computeVertexNormals();
        sea = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.05, flatShading: true, side: THREE.DoubleSide }));
        sea.receiveShadow = true;
        model.add(sea);
    }
    // One boat off each port, on the nearest open water.
    const boats = [];
    for (const p of known.filter((o) => o.kind === 'port')) {
        let best = null;
        for (let y = Math.max(0, Math.floor(p.y) - 7); y <= Math.min(t.rows - 1, p.y + 7); y++) {
            for (let x = Math.max(0, Math.floor(p.x) - 7); x <= Math.min(t.cols - 1, p.x + 7); x++) {
                if (ground(x + 0.5, y + 0.5) > -0.3 || ![-1, 0, 1].every((a) => field.tile(x + a, y) === 's')) { continue; }
                const d = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y);
                if (!best || d < best.d) { best = { x: x + 0.5, y: y + 0.5, d }; }
            }
        }
        if (!best) { continue; }
        const boat = brush.aside(() => place(0, 0, 0, 0, () => scenery('ship'), 0.5));
        boat.position.set(best.x, -0.08, best.y);
        model.add(boat);
        boats.push(boat);
    }

    // ---- "you are here" ---------------------------------------------------------
    const here = known.find((p) => p.current);
    let arrow = null;
    if (here) {
        arrow = brush.aside(() => cyl(0.42, 0, 0.8, '#ffd75f', 0, 0, 0, { seg: 4, b: 'lamp', v: 0 }));
        arrow.userData.y = ground(here.x, here.y) + 2.1;
        arrow.position.set(here.x, arrow.userData.y, here.y);
        for (const m of arrow.children) { m.castShadow = false; }
        model.add(arrow);
    }

    const sky = createTownSky(scene, kit, brush, mid, size);
    const api = { scene, field, ground, places, warnings: brush.warnings, exposure: 1, hasMotion: Boolean(sea || arrow) };
    api.setTime = (time) => { if (cloudMaterial) { cloudMaterial.color.set(time === 'night' ? '#6a6a78' : '#ffffff'); } api.exposure = sky.setTime(time).exposure * 0.9; };
    api.animate = (s) => {
        if (sea) {
            const p = sea.geometry.attributes.position;
            for (let i = 0; i < p.count; i++) { p.setY(i, wave(p.getX(i), p.getZ(i), s) - 0.02); }
            p.needsUpdate = true;
        }
        for (const b of boats) { b.position.y = -0.08 + wave(b.position.x, b.position.z, s); b.rotation.z = Math.sin(s * 0.9 + b.position.x) * 0.04; }
        if (arrow) { arrow.position.y = arrow.userData.y + Math.sin(s * 2.2) * 0.14; arrow.rotation.y = s * 0.8; }
    };
    api.dispose = () => {
        scene.traverse((o) => {
            if (o.geometry) { o.geometry.dispose(); }
            if (o.isInstancedMesh) { o.dispose(); }
            if (o.material) { o.material.dispose(); }
            if (o.shadow && o.shadow.map) { o.shadow.map.dispose(); }
        });
        for (const m of Object.values(mats)) { m.dispose(); }
        sky.dispose();
    };
    /** Opening camera: the part of the world the player knows, seen from the south so north stays up. */
    api.frame = (aspect) => {
        const b = { x0: t.cols, x1: 0, z0: t.rows, z1: 0, top: 2 };
        t.codes.forEach((row, y) => [...row].forEach((code, x) => {
            if (code === WORLD_UNKNOWN) { return; }
            b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x + 1); b.z0 = Math.min(b.z0, y); b.z1 = Math.max(b.z1, y + 1);
        }));
        if (b.x1 <= b.x0) { Object.assign(b, { x0: 0, x1: t.cols, z0: 0, z1: t.rows }); }
        const { target, distance } = fitTownCamera(b, 0, 50, RELIEF_FOV, aspect);
        return { yaw: 0, pitch: 50, distance: Math.max(14, distance), x: target.x, y: target.y, z: target.z };
    };
    api.setTime('day');
    api.animate(0);
    return api;
}

// ---- page side ----------------------------------------------------------------
const reliefEl = (id) => document.getElementById(`world-relief${id ? `-${id}` : ''}`);

function closeWorldRelief() {
    const panel = reliefEl('');
    if (!panel || panel.classList.contains('hidden')) { return; }
    panel.classList.add('hidden');
    stopReliefMotion();
    hideWorldTerrainTip();
    if (_relief && _relief.model) { _relief.model.dispose(); _relief.model = null; _relief.key = null; }
}

/** True while the 3D map shows the latest message, so nothing has to be drawn again. */
function isReliefCurrent() {
    return Boolean(_worldMapStyle === 'relief' && _relief && _relief.model && _relief.labelsFor === _tileOvermapMsg && reliefEl('stage').clientWidth);
}

/** Moves the 3D map to a marker. False = the 3D map is not on screen. */
function focusReliefMarker(marker) {
    if (!isReliefCurrent() || !_reliefView) { return false; }
    Object.assign(_reliefView, { x: marker.x + 0.5, z: marker.y + 0.5, moved: true });
    renderRelief();
    return true;
}

/** Shows the 3D map in the tile map's panel. False = not possible here, use the painted map. */
function drawWorldRelief(msg) {
    const panel = reliefEl('');
    const canvas = reliefEl('canvas');
    if (_reliefFailed || !panel || !canvas) { return false; }
    if (!isThreeAvailable()) {
        loadThreeJsLazy().then((ok) => { if (!ok) { _reliefFailed = true; } drawTileOvermap(); });
        return !_reliefFailed;
    }
    panel.classList.remove('hidden');
    const stage = reliefEl('stage');
    if (!stage.clientWidth) { return true; }
    const kit = worldMapKit(msg);
    const key = worldTerrainKey(msg);
    try {
        if (!_relief) { _relief = { renderer: createReliefRenderer(canvas), model: null }; }
        if (_relief.key !== key) {
            const model = buildReliefScene(msg, kit);
            if (_relief.model) { _relief.model.dispose(); }
            Object.assign(_relief, { model, key, labelsFor: null });
            if (model.warnings.length) { console.warn('[LoreRelay World] shapes replaced:', model.warnings.slice(0, 5)); }
            sizeRelief();
            if (_relief.world !== msg.worldName || !_reliefView) { _relief.world = msg.worldName; _reliefView = model.frame(reliefAspect()); }
            setReliefTime();
        }
        if (_relief.labelsFor !== msg) { buildReliefLabels(msg); renderRelief(); }
        startReliefMotion();
        return true;
    } catch (error) {
        reportDioramaLoaderError('3D world map failed; showing the painted map.', error);
        _reliefFailed = true;
        return false;
    }
}

function createReliefRenderer(canvas) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false; // the land stands still
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputEncoding = THREE.sRGBEncoding;
    return renderer;
}

function reliefAspect() {
    const stage = reliefEl('stage');
    return Math.max(1, stage.clientWidth) / Math.max(1, stage.clientHeight);
}

function sizeRelief() {
    const stage = reliefEl('stage');
    _relief.camera = _relief.camera || new THREE.PerspectiveCamera(RELIEF_FOV, 1, 1, 400);
    _relief.camera.aspect = reliefAspect();
    _relief.camera.updateProjectionMatrix();
    _relief.renderer.setSize(Math.max(1, stage.clientWidth), Math.max(1, stage.clientHeight), false);
}

function setReliefTime() {
    if (!_relief || !_relief.model) { return; }
    _relief.model.setTime(_townPrefs.time);
    _relief.renderer.shadowMap.needsUpdate = true;
    const btn = reliefEl('time');
    if (btn) {
        btn.textContent = T(_townPrefs.time === 'night' ? 'webview.world.dioramaTimeNight' : 'webview.world.dioramaTimeDay');
        btn.setAttribute('aria-pressed', String(_townPrefs.time === 'night'));
    }
}

function renderRelief() {
    if (!_relief || !_relief.model || !_reliefView) { return; }
    const v = _reliefView;
    const yaw = v.yaw * Math.PI / 180;
    const pitch = v.pitch * Math.PI / 180;
    const camera = _relief.camera;
    camera.position.set(v.x + v.distance * Math.cos(pitch) * Math.sin(yaw), v.y + v.distance * Math.sin(pitch), v.z + v.distance * Math.cos(pitch) * Math.cos(yaw));
    camera.lookAt(v.x, v.y, v.z);
    _relief.renderer.toneMappingExposure = _relief.model.exposure;
    _relief.renderer.render(_relief.model.scene, camera);
    placeReliefLabels();
}

// ---- names over the model --------------------------------------------------------
function buildReliefLabels(msg) {
    const box = reliefEl('labels');
    const { model } = _relief;
    const labels = [];
    const add = (tag, name, text, x, y, up, rank) => {
        const el = document.createElement(tag);
        el.className = `world-relief-label ${name}`;
        el.textContent = text;
        labels.push({ el, x, y: model.ground(x, y) + up, z: y, rank });
        return el;
    };
    for (const p of model.places) {
        if (p.rumored) { add('span', 'is-rumored', '?', p.x, p.y, 0.7, 2).title = T('webview.world.terrainRumoredPlace'); continue; }
        if (!p.name) { continue; }
        const el = add('button', p.current ? 'is-place is-current' : 'is-place', p.name, p.x, p.y, p.current ? 3.4 : 1.9, p.current ? 0 : 1);
        el.type = 'button';
        el.addEventListener('click', (e) => { e.stopPropagation(); selectWorldLocationPin(p.id); });
    }
    const t = worldTerrainOf(msg);
    const markers = msg.mapOverlay && Array.isArray(msg.mapOverlay.markers) ? msg.mapOverlay.markers : [];
    for (const group of groupOverlayMarkersByCell(markers.filter((m) => m && m.x >= 0 && m.y >= 0 && m.x < t.cols && m.y < t.rows)).values()) {
        const marker = group[0];
        const el = add('button', 'is-marker', resolveOverlayMarkerGlyph(marker) + (group.length > 1 ? `+${group.length - 1}` : ''), marker.x + 0.5, marker.y + 0.5, 0.9, 3);
        el.type = 'button';
        el.style.color = marker.fogVisibility === 'rumored' ? MAP_OVERLAY_TONE_COLORS.unknown : resolveOverlayMarkerColor(marker);
        el.title = group.slice(0, 4).map((m) => m.label || '').filter(Boolean).join(' · ');
        const labelsApi = window.LR_vehicleLabels;
        const vehicleId = labelsApi && labelsApi.vehicleIdFromOverlayMarker ? labelsApi.vehicleIdFromOverlayMarker(marker) : null;
        el.addEventListener('click', (e) => { e.stopPropagation(); if (vehicleId && window.openVehicleFromMapMarker) { window.openVehicleFromMapMarker(vehicleId); } });
    }
    for (const label of msg.cartographyRegionLabels || []) {
        const fog = getRegionFogVisibility(label.regionId, msg.fog);
        if (fog === 'unknown' || !label.regionName || typeof label.leftPct !== 'number') { continue; }
        add('span', fog === 'rumored' ? 'is-region is-rumored' : 'is-region', label.regionName, label.leftPct / 100 * t.cols, label.topPct / 100 * t.rows - 4, 1.2, 4);
    }
    labels.sort((a, b) => a.rank - b.rank);
    box.replaceChildren(...labels.map((l) => l.el));
    for (const l of labels) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
    Object.assign(_relief, { labels, labelsFor: msg });
}

function placeReliefLabels() {
    const stage = reliefEl('stage');
    const point = new THREE.Vector3();
    const taken = [];
    for (const l of _relief.labels || []) {
        point.set(l.x, l.y, l.z).project(_relief.camera);
        const x = (point.x + 1) / 2 * stage.clientWidth;
        const y = (1 - point.y) / 2 * stage.clientHeight;
        const box = [x - l.w / 2, y - l.h, x + l.w / 2, y];
        const hidden = point.z > 1 || x < 0 || y < 0 || x > stage.clientWidth || y > stage.clientHeight
            || taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
        l.el.style.visibility = hidden ? 'hidden' : 'visible';
        if (hidden) { continue; }
        taken.push(box);
        l.el.style.transform = `translate(${Math.round(box[0])}px, ${Math.round(box[1])}px)`;
    }
}

// ---- movement --------------------------------------------------------------------
function stopReliefMotion() {
    if (_reliefFrame !== null) { cancelAnimationFrame(_reliefFrame); _reliefFrame = null; }
}

function startReliefMotion() {
    const allowed = window.LR_anim ? window.LR_anim.isMotionEnabled() : !dioramaPrefersReducedMotion();
    if (!allowed) { stopReliefMotion(); return; }
    if (_reliefFrame === null && _relief.model.hasMotion) { _reliefFrame = requestAnimationFrame(reliefTick); }
}

function reliefTick(now) {
    _reliefFrame = null;
    if (!_relief || !_relief.model || worldMapMode !== 'tile' || _worldMapStyle !== 'relief' || !_relief.model.hasMotion || !reliefEl('canvas').clientWidth) { return; }
    if (now - _reliefLast >= TOWN_FRAME_MS && townCanvasOnScreen(reliefEl('canvas'))) {
        _reliefLast = now;
        _relief.model.animate(now / 1000);
        renderRelief();
    }
    _reliefFrame = requestAnimationFrame(reliefTick);
}

function moveRelief(change) {
    const v = _reliefView;
    if (!v || !_relief || !_relief.model) { return; }
    v.moved = true;
    const t = _relief.model.field;
    if (change.zoom) { v.distance = Math.max(7, Math.min(150, v.distance * change.zoom)); }
    if (change.yaw !== undefined) { v.yaw = change.yaw; }
    if (change.pitch !== undefined) { v.pitch = Math.max(RELIEF_PITCH[0], Math.min(RELIEF_PITCH[1], change.pitch)); }
    if (change.right || change.ahead) {
        const yaw = v.yaw * Math.PI / 180;
        const right = change.right || 0;
        const ahead = change.ahead || 0;
        const [cols, rows] = t.size;
        v.x = Math.max(0, Math.min(cols, v.x + Math.cos(yaw) * right - Math.sin(yaw) * ahead));
        v.z = Math.max(0, Math.min(rows, v.z - Math.sin(yaw) * right - Math.cos(yaw) * ahead));
    }
    renderRelief();
}

/** Map point under the pointer, in tile coordinates. */
function pickRelief(clientX, clientY) {
    if (!_relief || !_relief.model) { return null; }
    const rect = reliefEl('canvas').getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera({ x: (clientX - rect.left) / rect.width * 2 - 1, y: 1 - (clientY - rect.top) / rect.height * 2 }, _relief.camera);
    const { origin, direction } = ray.ray;
    if (direction.y >= -0.01) { return null; }
    const [cols, rows] = _relief.model.field.size;
    const end = (origin.y + 0.1) / -direction.y;
    for (let d = Math.max(0, (origin.y - 5) / -direction.y); d <= end; d += 0.12) {
        const x = origin.x + direction.x * d;
        const y = origin.z + direction.z * d;
        if (x < 0 || y < 0 || x >= cols || y >= rows) { continue; }
        if (origin.y + direction.y * d <= Math.max(0, _relief.model.ground(x, y))) { return { x, y }; }
    }
    return null;
}

function resetReliefView() {
    if (!_relief || !_relief.model) { return; }
    sizeRelief();
    _reliefView = _relief.model.frame(reliefAspect());
    renderRelief();
}

window.addEventListener('DOMContentLoaded', () => {
    const canvas = reliefEl('canvas');
    const stage = reliefEl('stage');
    if (!canvas || !stage) { return; }
    reliefEl('zoom-in')?.addEventListener('click', () => moveRelief({ zoom: 0.85 }));
    reliefEl('zoom-out')?.addEventListener('click', () => moveRelief({ zoom: 1.18 }));
    reliefEl('reset')?.addEventListener('click', resetReliefView);
    reliefEl('time')?.addEventListener('click', () => {
        saveTownViewPrefs({ time: _townPrefs.time === 'night' ? 'day' : 'night' });
        setReliefTime();
        renderRelief();
    });
    const pan = (direction, share) => {
        const [right, ahead] = DIORAMA_PAN_STEPS[direction];
        const far = (_reliefView ? _reliefView.distance : 0) * share;
        moveRelief({ right: right * far, ahead: ahead * far });
    };
    let timer = null;
    const stopPan = () => { if (timer !== null) { clearInterval(timer); timer = null; } };
    for (const direction of Object.keys(DIORAMA_PAN_STEPS)) {
        const btn = reliefEl(`pan-${direction}`);
        btn?.addEventListener('pointerdown', (e) => {
            stopPan();
            if (e.button) { return; }
            btn.setPointerCapture?.(e.pointerId); // so a release outside the view is reported too
            pan(direction, 0.05);
            timer = setInterval(() => { if (townCanvasOnScreen(canvas)) { pan(direction, 0.015); } else { stopPan(); } }, TOWN_FRAME_MS);
        });
        btn?.addEventListener('lostpointercapture', stopPan);
        btn?.addEventListener('click', (e) => { if (e.detail === 0) { pan(direction, 0.05); } });
    }
    for (const type of ['pointerup', 'pointercancel', 'blur']) { window.addEventListener(type, stopPan); }
    canvas.addEventListener('keydown', (e) => {
        const direction = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];
        if (direction) { e.preventDefault(); pan(direction, 0.05); }
    });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); moveRelief({ zoom: e.deltaY > 0 ? 1.08 : 0.92 }); }, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => {
        if (!_reliefView) { return; }
        if (e.button) { e.preventDefault(); }
        hideWorldTerrainTip();
        _reliefDrag = { x: e.clientX, y: e.clientY, yaw: _reliefView.yaw, pitch: _reliefView.pitch, pan: Boolean(e.button) || e.shiftKey === true, moved: false };
    });
    let dragged = false;
    window.addEventListener('mousemove', (e) => {
        const d = _reliefDrag;
        if (!d) { return; }
        if (e.buttons === 0) { _reliefDrag = null; return; } // released outside the view
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (Math.hypot(dx, dy) > 4) { d.moved = true; }
        if (!d.moved) { return; }
        if (d.pan) {
            const perPixel = 2 * _reliefView.distance * Math.tan(RELIEF_FOV * Math.PI / 360) / Math.max(1, canvas.clientHeight);
            d.x = e.clientX;
            d.y = e.clientY;
            moveRelief({ right: -dx * perPixel, ahead: dy * perPixel / Math.max(0.35, Math.sin(_reliefView.pitch * Math.PI / 180)) });
        } else {
            moveRelief({ yaw: d.yaw - dx * 0.35, pitch: d.pitch + dy * 0.3 });
        }
    });
    window.addEventListener('mouseup', () => { dragged = Boolean(_reliefDrag && _reliefDrag.moved); _reliefDrag = null; });
    canvas.addEventListener('mousemove', (e) => {
        if (_reliefDrag) { return; }
        const p = pickRelief(e.clientX, e.clientY);
        showWorldTerrainTip(p && describeWorldPoint(_tileOvermapMsg, p.x, p.y), e.clientX, e.clientY, stage);
    });
    canvas.addEventListener('mouseleave', hideWorldTerrainTip);
    canvas.addEventListener('click', (e) => {
        e.stopPropagation();
        if (dragged) { return; }
        const p = pickRelief(e.clientX, e.clientY);
        const info = p && describeWorldPoint(_tileOvermapMsg, p.x, p.y);
        if (info && info.placeId) { selectWorldLocationPin(info.placeId); } else { clearWorldLocationPinSelection(); }
    });
    canvas.addEventListener('webglcontextrestored', () => setTimeout(() => { if (_relief && _relief.model) { _relief.renderer.shadowMap.needsUpdate = true; renderRelief(); } }, 0));
    if (typeof ResizeObserver === 'function') {
        new ResizeObserver(() => {
            if (worldMapMode !== 'tile' || _worldMapStyle !== 'relief' || !stage.clientWidth) { return; }
            if (isReliefCurrent()) { sizeRelief(); renderRelief(); startReliefMotion(); } else { drawTileOvermap(); }
        }).observe(stage);
    }
});
