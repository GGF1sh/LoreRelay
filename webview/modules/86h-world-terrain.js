/* global document, window, localStorage */

// ---------------------------------------------------------------------------
// World map scenery: the painted 2D map, and the terrain both it and the 3D map (86i) are drawn from.
//
// Input is msg.worldTerrain (src/worldTerrainViewCore.ts). Unknown land arrives as '?', so nothing
// drawn here can give it away; never read msg.tileOvermap for scenery. Colours follow the same style
// kit as the 3D town, so one world looks alike in both.
// ---------------------------------------------------------------------------

const WORLD_MAP_STYLES = ['glyph', 'painted', 'relief'];
const WORLD_MAP_STYLE_KEY = 'lorerelay.worldMapStyle';
const WORLD_UNKNOWN = '?';
/** Height of each terrain above the sea in tiles, and how rough it is. */
const WORLD_HEIGHT = {
    s: [-0.7, 0.1], c: [0.16, 0.1], p: [0.28, 0.12], f: [0.4, 0.3], m: [1.7, 2.6], d: [0.34, 0.45], w: [0.1, 0.06],
    x: [0.4, 0.4], y: [0.32, 0.06], r: [0.4, 0.3], g: [0.9, 1.1], u: [0.7, 0.8], n: [0.75, 1], v: [1.5, 2.3], o: [0.3, 0.2],
    [WORLD_UNKNOWN]: [0.24, 0],
};
const WORLD_KIT_ROOF = {
    fantasy: '#b5523c', japan: '#4d5a68', china: '#a63d2f', cyberpunk: '#38c6d9', wasteland: '#8c5a3a',
    gothic: '#3d3a4c', colony: '#e4e9ec', steampunk: '#7b4a34',
};

let _worldMapStyle = loadWorldMapStyle();
let _worldMapShown = 'glyph'; // what is on screen: 'painted' while the 3D map cannot be drawn
let _paintedBase = null; // { key, canvas }
let _terrainTip = null;

function loadWorldMapStyle() {
    try {
        const saved = localStorage.getItem(WORLD_MAP_STYLE_KEY);
        return WORLD_MAP_STYLES.includes(saved) ? saved : 'glyph';
    } catch { return 'glyph'; }
}

function setWorldMapStyle(style) {
    if (!WORLD_MAP_STYLES.includes(style)) { return; }
    _worldMapStyle = style;
    if (style === 'relief') { _reliefFailed = false; } // choosing it again tries again
    try { localStorage.setItem(WORLD_MAP_STYLE_KEY, style); } catch { /* this session only */ }
    hideWorldTerrainTip();
    hideMapOverlayTooltip();
    drawTileOvermap();
}

function worldTerrainOf(msg) {
    const t = msg && msg.worldTerrain;
    return t && t.cols > 0 && t.rows > 0 && [t.codes, t.owners].every((rows) => Array.isArray(rows) && rows.length === t.rows) ? t : null;
}

function worldMapKit(msg) {
    return resolveTownKit(typeof _townPrefs === 'object' ? _townPrefs.kit : 'auto', msg && msg.worldStyleTheme);
}

/** Changes whenever either map has to be redrawn. Worked out once per message. */
const _worldTerrainKeys = new WeakMap();
function worldTerrainKey(msg) {
    if (!_worldTerrainKeys.has(msg)) {
        _worldTerrainKeys.set(msg, JSON.stringify([msg.worldName, msg.worldTerrain, msg.cartographyPins, msg.cartographyRegionLabels, msg.currentLocationId, msg.navigation && msg.navigation.rivers, ((msg.mapOverlay && msg.mapOverlay.markers) || []).map((m) => [m.x, m.y])]));
    }
    const kit = worldMapKit(msg);
    return `${kit ? kit.id : ''}|${_worldTerrainKeys.get(msg)}`;
}

function worldNoise(x, y, s) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = overmapHash(ix, iy, s);
    const b = overmapHash(ix + 1, iy, s);
    const c = overmapHash(ix, iy + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + overmapHash(ix + 1, iy + 1, s)) * u * v;
}

/**
 * The land as smooth functions of tile coordinates (tile centres at .5).
 * places = [{ x, y }]: the ground is level around them.
 */
function createWorldField(t, places) {
    const seed = t.seed % 100000;
    const clamp = (n, max) => Math.max(0, Math.min(max - 1, n));
    const tile = (x, y) => t.codes[clamp(y, t.rows)][clamp(x, t.cols)];
    /** Moves a point a little, so borders between tiles come out wavy instead of square. */
    const bend = (x, y) => [
        x + (worldNoise(x * 0.35, y * 0.35, seed + 15) - 0.5) * 2.6 + (worldNoise(x * 1.1, y * 1.1, seed + 11) - 0.5) * 1.2,
        y + (worldNoise(x * 0.35, y * 0.35, seed + 16) - 0.5) * 2.6 + (worldNoise(x * 1.1, y * 1.1, seed + 12) - 0.5) * 1.2,
    ];
    /** What lies at a point: { code, region }, both from the same tile. */
    const at = (x, y) => {
        const [bx, by] = bend(x, y).map(Math.floor);
        return { code: tile(bx, by), region: regionAt(clamp(bx, t.cols), clamp(by, t.rows)) };
    };
    const code = (x, y) => at(x, y).code;
    const raw = (px, py) => {
        const [x, y] = bend(px, py);
        const x0 = Math.floor(x - 0.5);
        const y0 = Math.floor(y - 0.5);
        const fx = x - 0.5 - x0;
        const fy = y - 0.5 - y0;
        let base = 0;
        let rough = 0;
        for (const [a, b, k] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
            const h = WORLD_HEIGHT[tile(x0 + a, y0 + b)] || WORLD_HEIGHT.o;
            base += h[0] * k;
            rough += h[1] * k;
        }
        const ridge = 1 - Math.abs(worldNoise(x * 0.55, y * 0.55, seed + 21) * 2 - 1);
        const fine = worldNoise(x * 1.4, y * 1.4, seed + 22) - 0.5;
        return base + rough * (ridge * ridge * 0.8 - 0.2 + fine * 0.45);
    };
    const level = places.map((p) => ({ ...p, h: Math.max(0.14, Math.min(1.5, raw(p.x, p.y))) }));
    const height = (x, y) => {
        let h = raw(x, y);
        for (const p of level) {
            const d = Math.hypot(p.x - x, p.y - y);
            if (d < 2.4) { const k = Math.min(1, (2.4 - d) / 1.1); h += (p.h - h) * k * k * (3 - 2 * k); }
        }
        return h;
    };
    const regionAt = (x, y) => {
        const row = t.owners[Math.floor(y)];
        const index = row ? row.charCodeAt(Math.floor(x)) - 48 : -1;
        return index >= 0 ? t.regions[index] : undefined;
    };
    return { tile, at, code, height, regionAt, seed, size: [t.cols, t.rows] };
}

const WORLD_PLACE_WORDS = [
    ['port', /port|harbou?r|haven|dock|wharf|港|船着|埠/i],
    ['castle', /castle|fort|keep|citadel|bastion|watch|garrison|城|砦|要塞|関所|寨/i],
    ['shrine', /temple|shrine|church|abbey|cathedral|monastery|sanctuary|神社|寺|神殿|教会|聖堂|廟|庙/i],
    ['tower', /tower|lighthouse|beacon|spire|observatory|塔|灯台|展望/i],
    ['market', /market|bazaar|trade|exchange|市場|商店|市集/i],
    ['works', /mine|forge|foundry|works|factory|mill|鉱山|工房|工場|製鉄|矿/i],
];

/** Places the player knows, in tile coordinates. Rumoured ones carry no name and no kind. */
function worldMapPlaces(msg, t) {
    const meta = buildPinMetaMap(msg);
    const places = [];
    for (const pin of Array.isArray(msg.cartographyPins) ? msg.cartographyPins : []) {
        if (typeof pin.leftPct !== 'number' || typeof pin.topPct !== 'number') { continue; }
        const info = meta.get(pin.locationId);
        const fog = getRegionFogVisibility(pin.regionId, msg.fog);
        const current = Boolean(pin.locationId) && pin.locationId === msg.currentLocationId;
        if (fog === 'unknown' && !current) { continue; }
        const rumored = fog !== 'discovered' && !current;
        const name = rumored ? '' : (info && info.locationName) || pin.locationName || '';
        const type = rumored ? 'rumor' : (info && info.locationType) || 'other';
        const word = WORLD_PLACE_WORDS.find(([, re]) => re.test(name));
        const kind = type === 'dungeon' || type === 'ruins' || type === 'rumor' ? type
            : word ? word[0] : type === 'landmark' ? 'tower' : type === 'wilderness' ? 'camp' : 'village';
        places.push({ id: pin.locationId, name, kind, type, rumored, current, info, x: (pin.leftPct / 100) * t.cols, y: (pin.topPct / 100) * t.rows });
    }
    return places;
}

/** Road tiles joined to their neighbours: [[x, y], [x, y]] in tile coordinates. */
function worldRoadLinks(t) {
    const set = new Set(t.roads.map(([x, y]) => `${x},${y}`));
    const links = [];
    for (const [x, y] of t.roads) {
        for (const [a, b] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
            if (!set.has(`${x + a},${y + b}`)) { continue; }
            // A diagonal beside a corner tile would draw a small triangle.
            if (a && b && (set.has(`${x + a},${y}`) || set.has(`${x},${y + b}`))) { continue; }
            links.push([[x + 0.5, y + 0.5], [x + a + 0.5, y + b + 0.5]]);
        }
    }
    return links;
}

// ---- colours --------------------------------------------------------------
function worldRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
}
const worldMix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const worldCss = (c) => `rgb(${c.map((n) => Math.round(Math.max(0, Math.min(255, n)))).join(',')})`;

/** Ground colours of a kit: the town engine's land colours, pulled towards the kit's own tint. */
function worldPalette(kit) {
    const look = (kit && kit.ground) || {};
    const tint = (hex) => (look.tint ? worldMix(worldRgb(hex), worldRgb(look.tint), (look.mix ?? 0.5) * 0.7) : worldRgb(hex));
    const ground = {};
    for (const code of Object.keys(TOWN_LAND)) { ground[code] = { base: tint(TOWN_LAND[code].ground), alt: tint(TOWN_LAND[code].tufts[0]) }; }
    ground.y = { base: tint('#b9ad93'), alt: tint('#a3b06c') };
    return { ground, tint, roof: worldRgb((kit && WORLD_KIT_ROOF[kit.id]) || WORLD_KIT_ROOF.fantasy), sand: tint(TOWN_SAND) };
}

const WORLD_PAPER = [203, 190, 160];

/** Colour, light and shade of the land as a picture, `scale` pixels per tile. */
function paintWorldGround(t, field, palette, scale) {
    const w = t.cols * scale;
    const h = t.rows * scale;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(w, h);
    const spots = new Array(w * h);
    const heights = new Float32Array(w * h);
    for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
            const x = (i + 0.5) / scale;
            const y = (j + 0.5) / scale;
            spots[j * w + i] = field.at(x, y);
            heights[j * w + i] = field.height(x, y);
        }
    }
    const shoreAt = (i, j, reach) => {
        for (let r = 1; r <= reach; r++) {
            for (const [a, b] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]]) {
                const c = spots[Math.max(0, Math.min(h - 1, j + b)) * w + Math.max(0, Math.min(w - 1, i + a))].code;
                if (c !== 's' && c !== WORLD_UNKNOWN) { return r; }
            }
        }
        return 0;
    };
    const deep = [47, 104, 138];
    const shallow = [108, 171, 183];
    for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
            const at = j * w + i;
            const { code, region } = spots[at];
            const x = i / scale;
            const y = j / scale;
            const grain = worldNoise(x * 3.1, y * 3.1, field.seed + 31);
            let color;
            if (code === WORLD_UNKNOWN) {
                const cloud = worldNoise(x * 0.45, y * 0.45, 41) * 0.6 + worldNoise(x * 1.3, y * 1.3, 42) * 0.4;
                color = worldMix(WORLD_PAPER, [172, 158, 128], cloud);
            } else if (code === 's') {
                const shore = shoreAt(i, j, Math.round(scale * 1.6));
                color = shore ? worldMix(shallow, deep, shore / (scale * 1.6)) : deep;
                if (shore === 1) { color = [70, 84, 88]; } else if (shore === Math.round(scale * 0.45) || shore === Math.round(scale * 0.9)) { color = worldMix(color, [224, 240, 236], 0.45); }
                color = worldMix(color, [255, 255, 255], (grain - 0.5) * 0.08);
            } else {
                const look = palette.ground[code] || palette.ground.o;
                color = worldMix(look.base, look.alt, grain * 0.75);
                const dx = heights[j * w + Math.min(w - 1, i + 1)] - heights[j * w + Math.max(0, i - 1)];
                const dy = heights[Math.min(h - 1, j + 1) * w + i] - heights[Math.max(0, j - 1) * w + i];
                const light = Math.max(-0.4, Math.min(0.35, -(dx + dy) * scale * 0.16)); // lit from the upper left
                color = light < 0 ? worldMix(color, [38, 36, 52], -light) : worldMix(color, [255, 250, 226], light);
                const peak = TOWN_LAND[code] && TOWN_LAND[code].peak;
                if (peak && heights[at] > 2.5) { color = worldMix(color, worldRgb(peak), Math.min(0.85, (heights[at] - 2.5) * 1.6)); }
                if (region && region.rumored) { color = worldMix(color, WORLD_PAPER, 0.62); }
            }
            image.data.set([color[0], color[1], color[2], 255], at * 4);
        }
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
}

// ---- small drawings, origin at the foot, s = pixels per tile ----------------
function paintBlob(ctx, points, fill, line) {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (line) { ctx.strokeStyle = line; ctx.stroke(); }
}

function paintHouse(ctx, x, y, w, roof, ink) {
    paintBlob(ctx, [[x - w / 2, y], [x - w / 2, y - w * 0.5], [x + w / 2, y - w * 0.5], [x + w / 2, y]], '#efe3c8', ink);
    paintBlob(ctx, [[x - w * 0.66, y - w * 0.46], [x, y - w * 1.1], [x + w * 0.66, y - w * 0.46]], roof, ink);
}

function paintTower(ctx, x, y, w, high, roof, ink) {
    paintBlob(ctx, [[x - w / 2, y], [x - w * 0.42, y - high], [x + w * 0.42, y - high], [x + w / 2, y]], '#e6dcc6', ink);
    paintBlob(ctx, [[x - w * 0.7, y - high], [x, y - high - w * 1.1], [x + w * 0.7, y - high]], roof, ink);
}

function paintPlace(ctx, place, s, palette) {
    const ink = 'rgba(52,38,28,0.9)';
    const roof = worldCss(palette.roof);
    const x = place.x * s;
    const y = place.y * s + s * 0.35;
    const u = Math.max(5, s * 0.85);
    ctx.lineWidth = Math.max(0.8, s * 0.07);
    if (place.kind === 'rumor') {
        ctx.font = `700 ${Math.max(12, s * 1.5)}px Georgia, serif`;
        drawOvermapOutlinedText(ctx, '?', x, y - u * 0.7, '#e9dfc4');
        return;
    }
    ctx.fillStyle = 'rgba(40,32,24,0.25)';
    ctx.beginPath();
    ctx.ellipse(x, y, u * 1.7, u * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    if (place.kind === 'dungeon') {
        paintBlob(ctx, [[x - u * 1.3, y], [x - u * 0.7, y - u * 1.3], [x + u * 0.2, y - u * 1.7], [x + u * 1.3, y]], '#8b857c', ink);
        paintBlob(ctx, [[x - u * 0.4, y], [x - u * 0.4, y - u * 0.6], [x, y - u], [x + u * 0.4, y - u * 0.6], [x + u * 0.4, y]], '#231d26', ink);
    } else if (place.kind === 'ruins') {
        for (const [a, high] of [[-1, 1.2], [-0.2, 0.7], [0.6, 1.4]]) { paintBlob(ctx, [[x + a * u, y], [x + a * u, y - high * u], [x + (a + 0.4) * u, y - (high - 0.2) * u], [x + (a + 0.4) * u, y]], '#cfc7b4', ink); }
    } else if (place.kind === 'tower') {
        paintTower(ctx, x, y, u * 0.9, u * 1.7, roof, ink);
    } else if (place.kind === 'castle') {
        paintTower(ctx, x - u, y, u * 0.7, u * 1.4, roof, ink);
        paintTower(ctx, x + u, y, u * 0.7, u * 1.4, roof, ink);
        paintBlob(ctx, [[x - u, y], [x - u, y - u * 0.9], [x + u, y - u * 0.9], [x + u, y]], '#d6ccb6', ink);
        paintBlob(ctx, [[x - u * 0.28, y], [x - u * 0.28, y - u * 0.45], [x, y - u * 0.65], [x + u * 0.28, y - u * 0.45], [x + u * 0.28, y]], '#4a3a2e');
    } else if (place.kind === 'camp') {
        paintBlob(ctx, [[x - u * 0.9, y], [x, y - u * 1.2], [x + u * 0.9, y]], '#d8c39a', ink);
        paintBlob(ctx, [[x - u * 0.22, y], [x, y - u * 0.7], [x + u * 0.22, y]], '#4a3a2e');
    } else {
        paintHouse(ctx, x - u * 0.9, y - u * 0.35, u * 0.85, roof, ink);
        paintHouse(ctx, x + u * 0.85, y - u * 0.3, u * 0.9, roof, ink);
        if (place.kind === 'shrine') { paintTower(ctx, x, y, u, u * 1.2, roof, ink); } else { paintHouse(ctx, x, y, u * 1.15, roof, ink); }
        if (place.kind === 'port') {
            paintBlob(ctx, [[x + u * 1.5, y + u * 0.35], [x + u * 1.75, y + u * 0.75], [x + u * 2.7, y + u * 0.75], [x + u * 2.95, y + u * 0.35]], '#7d5535', ink);
            paintBlob(ctx, [[x + u * 2.2, y + u * 0.3], [x + u * 2.2, y - u], [x + u * 2.85, y + u * 0.15]], '#fbf4e2', ink);
        }
    }
}

/** What grows or stands on one tile. */
function paintScenery(ctx, code, x, y, s, r, palette) {
    const shade = (hex, k) => worldCss(worldMix(palette.tint(hex), [30, 34, 40], k));
    const tree = (px, py, size, pine) => {
        ctx.fillStyle = 'rgba(30,40,24,0.28)';
        ctx.beginPath();
        ctx.ellipse(px + size * 0.2, py, size * 0.55, size * 0.2, 0, 0, Math.PI * 2);
        ctx.fill();
        const dark = shade(pine ? '#3f6b45' : '#57813d', 0.12);
        if (pine) {
            paintBlob(ctx, [[px - size * 0.45, py], [px, py - size * 1.35], [px + size * 0.45, py]], dark);
            paintBlob(ctx, [[px - size * 0.45, py], [px, py - size * 1.35], [px - size * 0.02, py]], shade('#6b9a5c', 0));
        } else {
            ctx.fillStyle = dark;
            ctx.beginPath(); ctx.arc(px, py - size * 0.5, size * 0.5, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = shade('#86ad55', 0);
            ctx.beginPath(); ctx.arc(px - size * 0.12, py - size * 0.62, size * 0.32, 0, Math.PI * 2); ctx.fill();
        }
    };
    const peak = (size, light, dark, cap) => {
        const top = [x + size * (r - 0.5) * 0.3, y - size * 1.25];
        const foot = [x + size * 0.12, y + size * 0.05];
        paintBlob(ctx, [[x - size * 0.85, y], top, foot], light);
        paintBlob(ctx, [foot, top, [x + size * 0.85, y]], dark);
        if (cap) { paintBlob(ctx, [[top[0] - size * 0.24, top[1] + size * 0.36], top, [top[0] + size * 0.24, top[1] + size * 0.36], [top[0], top[1] + size * 0.28]], cap); }
    };
    if (code === 'f') {
        tree(x - s * 0.25, y - s * 0.12, s * (0.7 + r * 0.3), r > 0.45);
        tree(x + s * 0.28, y + s * 0.22, s * (0.65 + r * 0.3), r < 0.6);
    } else if ((code === 'm' && r < 0.5) || (code === 'v' && r < 0.32)) {
        peak(s * (1.1 + r * 1.6), shade(code === 'm' ? '#b3aca0' : '#7a625b', 0), shade(code === 'm' ? '#77716a' : '#43393a', 0.1), code === 'm' ? '#f4f6f7' : '#e2663a');
    } else if (code === 'n') {
        if (r < 0.14) { peak(s * 1.5, '#eef3f6', '#a9b8c6', '#ffffff'); } else if (r < 0.32) { tree(x, y, s * 0.75, true); }
    } else if (code === 'd' && r < 0.3) {
        ctx.strokeStyle = shade('#b8935a', 0);
        ctx.lineWidth = Math.max(0.8, s * 0.09);
        ctx.beginPath(); ctx.arc(x, y + s * 0.5, s * 0.75, Math.PI * 1.2, Math.PI * 1.8); ctx.stroke();
    } else if (code === 'w' && r < 0.5) {
        ctx.strokeStyle = shade('#4c6138', 0);
        ctx.lineWidth = Math.max(0.7, s * 0.07);
        for (const a of [-0.25, 0, 0.25]) { ctx.beginPath(); ctx.moveTo(x + a * s, y); ctx.lineTo(x + a * s * 1.7, y - s * (0.45 + r * 0.3)); ctx.stroke(); }
    } else if (code === 'y' && r < 0.55) {
        paintHouse(ctx, x, y + s * 0.2, s * (0.6 + r * 0.4), worldCss(palette.roof), 'rgba(52,38,28,0.55)');
    } else if ((code === 'r' || code === 'g' || code === 'u') && r < 0.26) {
        for (const [a, high] of [[-0.35, 0.8], [0.15, 0.45]]) { paintBlob(ctx, [[x + a * s, y], [x + a * s, y - high * s], [x + (a + 0.22) * s, y - (high - 0.1) * s], [x + (a + 0.22) * s, y]], shade(code === 'r' ? '#cfc7b4' : '#8b8699', 0), 'rgba(52,38,28,0.5)'); }
    } else if ('pco'.includes(code) && r < 0.1) {
        tree(x, y, s * 0.65, false);
    } else if (code === 'x' && r < 0.14) {
        paintBlob(ctx, [[x - s * 0.35, y], [x - s * 0.1, y - s * 0.4], [x + s * 0.2, y - s * 0.3], [x + s * 0.4, y]], shade('#8a7456', 0.05));
    }
}

function paintWorldBase(t, msg, s, dpr) {
    const kit = worldMapKit(msg);
    const palette = worldPalette(kit);
    const places = worldMapPlaces(msg, t);
    const field = createWorldField(t, places);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(t.cols * s * dpr);
    canvas.height = Math.round(t.rows * s * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(paintWorldGround(t, field, palette, 10), 0, 0, t.cols * s, t.rows * s);
    ctx.lineJoin = ctx.lineCap = 'round';
    const links = worldRoadLinks(t);
    for (const [width, color] of [[0.42, 'rgba(70,50,32,0.55)'], [0.22, '#e8d3a2']]) {
        ctx.beginPath();
        for (const [a, b] of links) { ctx.moveTo(a[0] * s, a[1] * s); ctx.lineTo(b[0] * s, b[1] * s); }
        ctx.lineWidth = Math.max(1, s * width);
        ctx.strokeStyle = color;
        ctx.stroke();
    }
    if (typeof drawWaterNavigationCanvas === 'function') { drawWaterNavigationCanvas(ctx, msg, t.cols * s, t.rows * s); }
    const road = new Set(t.roads.map(([x, y]) => `${x},${y}`));
    for (let y = 0; y < t.rows; y++) {
        for (let x = 0; x < t.cols; x++) {
            const { code, region } = field.at(x + 0.5, y + 0.5);
            if (code === WORLD_UNKNOWN || code === 's' || !region || region.rumored || road.has(`${x},${y}`)) { continue; }
            if (places.some((p) => Math.abs(p.x - x - 0.5) < 2 && p.y - y - 0.5 < 1.6 && y + 0.5 - p.y < 2)) { continue; }
            const px = (x + 0.3 + overmapHash(x, y, field.seed + 51) * 0.4) * s;
            const py = (y + 0.5 + overmapHash(x, y, field.seed + 52) * 0.4) * s;
            paintScenery(ctx, code, px, py, s, overmapHash(x, y, field.seed + 53), palette);
        }
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const { hazard, tiles } of t.hazards) {
        const style = TILE_OVERMAP_HAZARD_STYLE[hazard];
        if (!style) { continue; }
        ctx.font = `600 ${Math.max(8, s * 0.95)}px sans-serif`;
        for (const [x, y] of tiles) {
            if (overmapHash(x, y, field.seed + 61) < 0.5) { drawOvermapOutlinedText(ctx, style.glyph, (x + 0.5) * s, (y + 0.5) * s, style.fg); }
        }
    }
    for (const place of [...places].sort((a, b) => a.y - b.y)) { paintPlace(ctx, place, s, palette); }
    paintWorldLabels(ctx, msg, places, t, s);
    return canvas;
}

function paintWorldLabels(ctx, msg, places, t, s) {
    // Pictures and markers keep their room; names go around them.
    const markers = (msg.mapOverlay && msg.mapOverlay.markers) || [];
    const taken = [
        ...places.map((p) => [(p.x - 1.4) * s, (p.y - 1.2) * s, (p.x + 1.4) * s, (p.y + 0.7) * s]),
        ...markers.map((m) => [m.x * s, m.y * s, (m.x + 1) * s, (m.y + 1) * s]),
    ];
    const width = t.cols * s;
    const write = (text, x, y, size, fill, halo, font, force) => {
        ctx.font = `${font} ${size}px Georgia, "Yu Mincho", "Hiragino Mincho ProN", serif`;
        const half = ctx.measureText(text).width / 2 + 3;
        const cx = Math.min(Math.max(x, half), width - half);
        const box = [cx - half, y - size * 0.6, cx + half, y + size * 0.6];
        if (!force && taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) { return false; }
        taken.push(box);
        ctx.lineWidth = 3;
        ctx.strokeStyle = halo;
        ctx.strokeText(text, cx, y);
        ctx.fillStyle = fill;
        ctx.fillText(text, cx, y);
        return true;
    };
    const size = Math.max(10, Math.min(15, s * 1.05));
    for (const place of [...places].sort((a, b) => Number(b.current) - Number(a.current))) {
        if (!place.name) { continue; }
        // Below the picture, else above, else further down; on a crowded map a known place keeps its name anyway.
        const at = (dy, force) => write(place.name, place.x * s, (place.y + dy) * s + size * 0.4, size, place.current ? '#7a2414' : '#33261c', 'rgba(250,241,216,0.92)', '700', force);
        if (!at(1.3, place.current) && !at(-1.9, false) && !at(2.4, false)) { at(1.3, true); }
    }
    for (const label of Array.isArray(msg.cartographyRegionLabels) ? msg.cartographyRegionLabels : []) {
        const fog = getRegionFogVisibility(label.regionId, msg.fog);
        const text = label.regionName || '';
        if (fog === 'unknown' || !text || typeof label.leftPct !== 'number') { continue; }
        for (const dy of [-2.2, 3.4, -3.6, 4.8, -5]) {
            if (write(text, (label.leftPct / 100) * width, ((label.topPct / 100) * t.rows + dy) * s, size + 1, fog === 'rumored' ? 'rgba(84,70,54,0.75)' : '#4a2f1e', 'rgba(250,241,216,0.6)', 'italic 600', false)) { break; }
        }
    }
}

/** Draws the painted map into the tile map's canvas. Clicks and overlay markers keep working as on the character map. */
function drawPaintedWorldMap(msg, canvas) {
    const t = worldTerrainOf(msg);
    const panelWidth = canvas.parentElement ? canvas.parentElement.clientWidth : 0;
    if (!t || !panelWidth) { return; }
    const panel = canvas.parentElement;
    const room = panel.classList.contains('is-expanded') ? Math.min(panelWidth, panel.clientHeight - canvas.offsetTop - 12) : panelWidth;
    const s = Math.max(5, Math.floor(room / t.cols)) * (typeof waterTileZoom === 'number' ? waterTileZoom : 1);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const route = typeof waterRoute !== 'undefined' && waterRoute ? JSON.stringify(waterRoute.edgeIds || []) : '';
    const key = `${s}|${dpr}|${route}|${worldTerrainKey(msg)}`;
    if (!_paintedBase || _paintedBase.key !== key) { _paintedBase = { key, canvas: paintWorldBase(t, msg, s, dpr) }; }
    const base = _paintedBase.canvas;
    if (canvas.width !== base.width || canvas.height !== base.height) { canvas.width = base.width; canvas.height = base.height; }
    canvas.style.width = `${t.cols * s}px`;
    canvas.style.height = `${t.rows * s}px`;
    canvas.style.borderRadius = '4px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(base, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const here = worldMapPlaces(msg, t).find((p) => p.current);
    if (here) {
        const motion = Boolean(window.LR_anim && window.LR_anim.isMotionEnabled());
        const bob = motion ? Math.sin(_tileAnimPhase / 420) * s * 0.18 : 0;
        const x = here.x * s;
        const y = (here.y - 1.35) * s + bob;
        ctx.lineWidth = 1.5;
        paintBlob(ctx, [[x - s * 0.5, y - s * 0.8], [x + s * 0.5, y - s * 0.8], [x, y]], '#ffd75f', '#5a2d12');
    }
    drawMapOverlayMarkers(ctx, msg, s, t.cols * s, t.rows * s);
}

// ---- what is under the pointer --------------------------------------------
/** Text for a point of the map in tile coordinates: { title, lines }. */
function describeWorldPoint(msg, x, y) {
    const t = worldTerrainOf(msg);
    if (!t || x < 0 || y < 0 || x >= t.cols || y >= t.rows) { return null; }
    const say = (key) => T(`webview.world.${key}`);
    const place = worldMapPlaces(msg, t).map((p) => ({ p, d: Math.hypot(p.x - x, p.y - y) })).filter((o) => o.d < 1.7).sort((a, b) => a.d - b.d)[0];
    const field = createWorldField(t, []);
    const { code, region } = field.at(x, y);
    if (code === WORLD_UNKNOWN && !place) { return { title: say('terrainUnknown'), lines: [] }; }
    const label = region && (msg.cartographyRegionLabels || []).find((r) => r.regionId === region.id);
    const regionName = (label && label.regionName) || '';
    const terrain = code === WORLD_UNKNOWN ? '' : say(`terrain.${code}`);
    const lines = [];
    let title = regionName || terrain;
    if (place) {
        title = place.p.rumored ? say('terrainRumoredPlace') : place.p.name || place.p.id;
        if (place.p.current) { lines.push(say('terrainHere')); }
        if (regionName) { lines.push(regionName); }
    }
    if (terrain && title !== terrain) { lines.push(terrain); }
    if (region && region.rumored) { lines.push(say('terrainRumored')); }
    const feedback = region && !region.rumored && (msg.regionMapFeedback || []).find((r) => r.regionId === region.id);
    if (feedback && typeof feedback.dangerLevel === 'number') { lines.push(`${say('terrainDanger')} ${Math.round(feedback.dangerLevel)}`); }
    if (feedback && feedback.controllingFactionName) { lines.push(feedback.controllingFactionName); }
    return { title, lines, placeId: place && !place.p.rumored ? place.p.id : undefined };
}

function hideWorldTerrainTip() {
    if (_terrainTip) { _terrainTip.classList.add('hidden'); }
}

/** parent = positioned element the tip lives in. */
function showWorldTerrainTip(info, clientX, clientY, parent) {
    if (!info || !parent) { hideWorldTerrainTip(); return; }
    if (!_terrainTip) {
        _terrainTip = document.createElement('div');
        _terrainTip.className = 'world-terrain-tip hidden';
        _terrainTip.setAttribute('role', 'tooltip');
    }
    if (_terrainTip.parentElement !== parent) { parent.appendChild(_terrainTip); }
    _terrainTip.replaceChildren(...[info.title, ...info.lines].map((text, i) => {
        const el = document.createElement(i ? 'span' : 'strong');
        el.textContent = text;
        return el;
    }));
    _terrainTip.classList.remove('hidden');
    const rect = parent.getBoundingClientRect();
    const right = clientX - rect.left > rect.width * 0.6;
    const low = clientY - rect.top > rect.height * 0.7;
    _terrainTip.style.left = `${clientX - rect.left + parent.scrollLeft + (right ? -14 : 14)}px`;
    _terrainTip.style.top = `${clientY - rect.top + parent.scrollTop + (low ? -12 : 14)}px`;
    _terrainTip.style.transform = `translate(${right ? '-100%' : '0'}, ${low ? '-100%' : '0'})`;
}

/** Shows the whole map panel over the page, or puts it back. */
function setWorldMapExpanded(on) {
    const panel = document.getElementById('world-overmap');
    if (!panel || typeof panel.showPopover !== 'function' || panel.classList.contains('is-expanded') === on) { return; }
    panel.classList.toggle('is-expanded', on);
    if (on) { panel.setAttribute('popover', 'manual'); panel.showPopover(); } else { panel.hidePopover(); panel.removeAttribute('popover'); }
    const btn = document.getElementById('world-overmap-expand');
    if (btn) {
        btn.setAttribute('aria-pressed', String(on));
        btn.textContent = T(on ? 'webview.world.dioramaCollapse' : 'webview.world.dioramaExpand');
    }
    if (worldMapMode !== 'tile') { return; }
    drawTileOvermap();
    if (_reliefView && !_reliefView.moved) { resetReliefView(); } // a view the player chose stays
}

/** The tile map is no longer on screen: nothing of it may stay over the page or on the graphics card. */
function leaveWorldMap() {
    closeWorldRelief();
    setWorldMapExpanded(false);
    hideWorldTerrainTip();
}

// ---- switch between the three looks -----------------------------------------
/** Called by drawTileOvermap. True = drawn here, the character map is not needed. */
function drawWorldMapStyle(msg, canvas) {
    let style = worldTerrainOf(msg) ? _worldMapStyle : 'glyph';
    canvas.parentElement.classList.toggle('is-scenic', style !== 'glyph');
    const relief = style === 'relief' && drawWorldRelief(msg);
    if (!relief) { closeWorldRelief(); }
    if (style === 'relief' && !relief) { style = 'painted'; }
    _worldMapShown = style;
    for (const id of WORLD_MAP_STYLES) {
        const btn = document.getElementById(`world-overmap-style-${id}`);
        if (!btn) { continue; }
        btn.classList.toggle('is-active', id === style);
        btn.setAttribute('aria-pressed', String(id === style));
    }
    const select = document.getElementById('world-overmap-kit');
    if (select) {
        const choice = getTownKit(_townPrefs.kit) ? _townPrefs.kit : 'auto';
        select.classList.toggle('hidden', style === 'glyph');
        if (!select.options.length) {
            for (const [id, name] of [['auto', T('webview.world.dioramaKitAuto')], ...TOWN_KITS.map((kit) => [kit.id, kit.names[currentLocale] || kit.names.en])]) {
                const option = document.createElement('option');
                option.value = id;
                option.textContent = name;
                select.appendChild(option);
            }
        }
        if (select.value !== choice) { select.value = choice; }
    }
    if (relief) { canvas.style.display = 'none'; return true; }
    if (style === 'glyph') { return false; }
    drawPaintedWorldMap(msg, canvas);
    return true;
}

window.addEventListener('DOMContentLoaded', () => {
    for (const id of WORLD_MAP_STYLES) { document.getElementById(`world-overmap-style-${id}`)?.addEventListener('click', () => setWorldMapStyle(id)); }
    document.getElementById('world-overmap-expand')?.addEventListener('click', () => setWorldMapExpanded(!document.getElementById('world-overmap').classList.contains('is-expanded')));
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && document.getElementById('world-overmap')?.classList.contains('is-expanded')) { e.preventDefault(); setWorldMapExpanded(false); document.getElementById('world-overmap-expand')?.focus(); }
    });
    document.getElementById('world-overmap-kit')?.addEventListener('change', (e) => { saveTownViewPrefs({ kit: e.target.value }); drawTileOvermap(); });
    const canvas = document.getElementById('world-overmap-canvas');
    if (!canvas) { return; }
    canvas.addEventListener('mousemove', (e) => {
        const t = worldTerrainOf(_tileOvermapMsg);
        if (_worldMapShown !== 'painted' || worldMapMode !== 'tile' || !t || hitTestMapOverlayMarkerHit(e.clientX, e.clientY, canvas)) { hideWorldTerrainTip(); return; }
        const rect = canvas.getBoundingClientRect();
        showWorldTerrainTip(describeWorldPoint(_tileOvermapMsg, (e.clientX - rect.left) / rect.width * t.cols, (e.clientY - rect.top) / rect.height * t.rows),
            e.clientX, e.clientY, document.getElementById('world-overmap'));
    });
    canvas.addEventListener('mouseleave', hideWorldTerrainTip);
});
