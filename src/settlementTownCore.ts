// Settlement town plan: turns the sanitized settlement view into lots, roads and water for the
// kit-drawn town view (pure, no Three.js/fs/DOM). Display only: never saved, never sent to the GM.
//
// Real layouts are a handful of points on a small grid, so the plan spreads them out, gives each
// building a lot with a free side to face, and links the lots with roads. A view that already
// describes every tile ("dense") keeps its own roads and lot sizes.

import { inferTileCode, type SettlementTileCode, type SettlementViewMarkerKind, type SettlementViewSnapshot } from './settlementViewCore';
import { buildTownLand, type SettlementSurroundings, type SettlementTownLand } from './settlementLandCore';
import { hashStringToSeed } from './tileOvermapCore';

export const SETTLEMENT_BUILDING_TYPES = [
    'house', 'inn', 'shop', 'market', 'warehouse', 'workshop',
    'tower', 'shrine', 'clinic', 'barracks', 'ruins',
] as const;
export type SettlementBuildingType = (typeof SETTLEMENT_BUILDING_TYPES)[number];

/** Lot a kit draws each type in: [depth, width], measured with the front facing +x. */
export const SETTLEMENT_BUILDING_LOTS: Record<SettlementBuildingType, readonly [number, number]> = {
    house: [2, 2], inn: [3, 3], shop: [3, 2], market: [1, 3], warehouse: [4, 2], workshop: [3, 2],
    tower: [2, 2], shrine: [3, 3], clinic: [2, 2], barracks: [3, 2], ruins: [2, 2],
};

/**
 * Ground codes used in `cells` rows:
 * `.` grass, `p` paving, `r` dirt road, `w` water, `d` pier, `b` bridge, `x` wall, `G` gate, `h` hazard.
 */
export type SettlementTownCell = '.' | 'p' | 'r' | 'w' | 'd' | 'b' | 'x' | 'G' | 'h';

export interface SettlementTownBuilding {
    id: string;
    type: SettlementBuildingType;
    /** Lot: top-left cell and size in cells. */
    x: number;
    y: number;
    w: number;
    d: number;
    /** Side the front faces: 0 = +x, 1 = +y, 2 = -x, 3 = -y. */
    front: 0 | 1 | 2 | 3;
    variant: number;
    label: string;
    /** Tower beside water: a lighthouse. */
    beacon?: true;
}

export interface SettlementTownMarker {
    id: string;
    x: number;
    y: number;
    kind: SettlementViewMarkerKind;
    label: string;
}

export interface SettlementTownPlan {
    width: number;
    depth: number;
    cells: string[];
    buildings: SettlementTownBuilding[];
    wells: Array<{ x: number; y: number; label: string }>;
    markers: SettlementTownMarker[];
    /** Built-up area the camera should frame (cells, inclusive). */
    focus: { x0: number; y0: number; x1: number; y1: number };
    /** Land around the town from the world map. Absent = neutral ground, no band. */
    land?: SettlementTownLand;
    revision: string;
}

export const MAX_TOWN_SIZE = 32;
export const MAX_TOWN_BUILDINGS = 80;
export const MAX_TOWN_MARKERS = 80;
const MAX_TOWN_LABEL = 48;
const PAD = 2;
const SPREAD_TARGET = 27;

// Specific names first: a "Harbor Guard Barracks" is a barracks, a furniture workshop is a workshop.
const TYPE_BY_LABEL: ReadonlyArray<readonly [SettlementBuildingType, RegExp]> = [
    ['tower', /灯台|燈台|灯塔|燈塔|塔|櫓|見張り台|望楼|\b(lighthouse|tower|watchtower|beacon|belfry)\b/i],
    ['shrine', /神社|神殿|寺|祠|祭壇|教会|教會|聖堂|礼拝堂|鐘つき堂|庙|廟|\b(shrine|temple|altar|church|chapel|abbey|monastery)\b/i],
    ['inn', /宿屋|旅館|旅籠|宿場|旅店|客栈|客棧|\b(inn|tavern|lodge|hostel|hotel|guest ?house|travell?er)\b/i],
    ['clinic', /診療|医療|病院|薬局|诊所|診所|\b(clinic|hospital|medical|healer|apothecary|infirmary)\b/i],
    ['barracks', /兵舎|詰所|番所|衛兵|兵营|兵營|\b(barracks?|garrison|guard ?house|guard post)\b/i],
    ['workshop', /工房|鍛冶|造船|製材|整備|修理場|作業場|铁匠|鐵匠|\b(workshop|forge|smithy?|blacksmith|craft|shipyard|mill|smelter|foundry|tannery)\b/i],
    ['warehouse', /倉庫|物資庫|貯蔵庫|蔵|納屋|仓库|\b(warehouse|stockpile|depot|storehouse|granary|barn|armou?ry)\b/i],
    ['market', /市場|朝市|露店|屋台|交易所|集市|市集|\b(market|bazaar|stalls?)\b/i],
    ['shop', /店|茶屋|喫茶|酒場|食堂|商会|茶館|\b(shop|caf[eé]|tea ?house|restaurant|guild|customs)\b/i],
    ['house', /民家|住宅|居住|長屋|屋敷|宿舎|\b(house|home|cabin|cottage|quarters|housing|dwelling|hut)\b/i],
];

const TYPE_BY_CODE: Partial<Record<SettlementTileCode, SettlementBuildingType>> = {
    market: 'market', workshop: 'workshop', stockpile: 'warehouse', quarters: 'house',
    clinic: 'clinic', barracks: 'barracks', shrine: 'shrine', ruins: 'ruins',
};

const PIER = /桟橋|埠頭|船着|码头|碼頭|\b(pier|docks?|wharf|jetty|berth|slip|ferry|landing)\b/i;
const BRIDGE = /橋|桥|\bbridge\b/i;
const PLAZA = /広場|岸壁|中庭|广场|廣場|\b(plaza|square|quay|yard|court|courtyard)\b/i;
const PATH = /道|通り|小路|\b(path|road|street|lane|avenue|boardwalk|trail|alley)\b/i;
/** "Road to the lighthouse" is a road, whatever it leads to. */
const PATH_NAME = /(道|通り|路)$|\b(path|road|street|lane|avenue|trail|alley)$/i;
const GREEN = /庭|畑|草|原|\b(clearing|garden|fields?|park|meadow|grove)\b/i;
const SEA = /海|港|湾|湖|灣|\b(harbou?r|sea|ocean|bay|lagoon|lake|deep)\b/i;
/** "River Mill" is a mill beside a river; "Mill Pond" is water. */
const WATER_NAME = /(水|海|川|河|池|湖|湾|港)$|\b(water|river|stream|canal|pond|lake|sea|ocean|bay|lagoon|harbou?r)$/i;
const WELL = /井戸|泉|水井|\bwell\b/i;
const PLAIN = new Set(['', 'Floor', 'Wall', 'Empty']);

/** The one place that decides which building a tile becomes. Anything unrecognised is a house. */
export function settlementBuildingType(code: SettlementTileCode, label: string): SettlementBuildingType {
    if (code === 'ruins') { return 'ruins'; }
    for (const [type, pattern] of TYPE_BY_LABEL) {
        if (pattern.test(label)) { return type; }
    }
    return TYPE_BY_CODE[code] ?? 'house';
}

type Role = 'empty' | 'building' | 'pier' | 'bridge' | 'plaza' | 'path' | 'water' | 'well' | 'wall' | 'gate' | 'hazard';

function roleOf(code: SettlementTileCode, label: string): Role {
    switch (code) {
        case 'empty': return 'empty';
        case 'wall': return 'wall';
        case 'gate': return 'gate';
        case 'hazard': return 'hazard';
        case 'water':
            if (WELL.test(label)) { return 'well'; }
            if (PIER.test(label)) { return 'pier'; }
            return !WATER_NAME.test(label) && TYPE_BY_LABEL.some(([, p]) => p.test(label)) ? 'building' : 'water';
        case 'market':
            // The view core also files plain squares under "market".
            return PLAZA.test(label) && !TYPE_BY_LABEL.some(([, p]) => p.test(label)) ? 'plaza' : 'building';
        case 'floor':
            if (PLAIN.has(label)) { return 'plaza'; }
            if (PATH_NAME.test(label)) { return 'path'; }
            if (TYPE_BY_LABEL.some(([, p]) => p.test(label))) { return 'building'; }
            if (PIER.test(label)) { return 'pier'; }
            if (BRIDGE.test(label)) { return 'bridge'; }
            if (PLAZA.test(label)) { return 'plaza'; }
            if (PATH.test(label)) { return 'path'; }
            return GREEN.test(label) ? 'empty' : 'building';
        default: return 'building';
    }
}

interface Site { x: number; y: number; role: Role; code: SettlementTileCode; label: string }

const STEP: ReadonlyArray<readonly [number, number]> = [[1, 0], [0, 1], [-1, 0], [0, -1]];
/** Fronts turned to the default camera (+x, +y) read better than ones turned away. */
const FRONT_BIAS = [0, 0.3, 1.5, 1.8];

function lotScale(type: SettlementBuildingType, w: number, d: number, front: number): number {
    const [deep, wide] = SETTLEMENT_BUILDING_LOTS[type];
    return front % 2 ? Math.min(d / deep, w / wide) : Math.min(w / deep, d / wide);
}

class Plan {
    readonly cells: SettlementTownCell[][];
    readonly lot: number[][];
    readonly buildings: SettlementTownBuilding[] = [];
    readonly wells: Array<{ x: number; y: number; label: string }> = [];

    constructor(readonly width: number, readonly depth: number) {
        this.cells = Array.from({ length: depth }, () => Array<SettlementTownCell>(width).fill('.'));
        this.lot = Array.from({ length: depth }, () => Array<number>(width).fill(-1));
    }
    inside(x: number, y: number): boolean { return x >= 0 && y >= 0 && x < this.width && y < this.depth; }
    get(x: number, y: number): SettlementTownCell | undefined { return this.inside(x, y) ? this.cells[y][x] : undefined; }
    set(x: number, y: number, cell: SettlementTownCell): void { if (this.inside(x, y)) { this.cells[y][x] = cell; } }
    fill(x: number, y: number, w: number, d: number, cell: SettlementTownCell): void {
        for (let j = y; j < y + d; j++) { for (let i = x; i < x + w; i++) { this.set(i, j, cell); } }
    }
    /** Cells right outside one side of a lot, `gap` cells away. */
    side(x: number, y: number, w: number, d: number, front: number, gap = 1): Array<[number, number]> {
        const out: Array<[number, number]> = [];
        if (front % 2) {
            const j = front === 1 ? y + d - 1 + gap : y - gap;
            for (let i = x; i < x + w; i++) { out.push([i, j]); }
        } else {
            const i = front === 0 ? x + w - 1 + gap : x - gap;
            for (let j = y; j < y + d; j++) { out.push([i, j]); }
        }
        return out;
    }
    addBuilding(type: SettlementBuildingType, x: number, y: number, w: number, d: number, front: number, label: string): void {
        if (this.buildings.length >= MAX_TOWN_BUILDINGS) { return; }
        const id = `b${this.buildings.length}`;
        const building: SettlementTownBuilding = {
            id, type, x, y, w, d, front: front as 0 | 1 | 2 | 3,
            variant: hashStringToSeed(`${label}:${x},${y}`) % 4,
            label: label.slice(0, MAX_TOWN_LABEL),
        };
        for (let j = y; j < y + d; j++) {
            for (let i = x; i < x + w; i++) {
                if (this.inside(i, j)) { this.lot[j][i] = this.buildings.length; }
            }
        }
        this.buildings.push(building);
    }
    walkable(x: number, y: number): boolean {
        const cell = this.get(x, y);
        return cell !== undefined && this.lot[y][x] < 0 && cell !== 'w' && cell !== 'x' && cell !== 'h';
    }
}

/** Splits a same-place area into lots no larger than its type's own lot. */
function placeDenseBuildings(plan: Plan, sites: Map<string, Site>): void {
    const used = new Set<string>();
    const same = (a: Site, x: number, y: number): boolean => {
        const b = sites.get(`${x},${y}`);
        return !!b && !used.has(`${x},${y}`) && b.role === 'building' && b.label === a.label && b.code === a.code;
    };
    for (const site of sites.values()) {
        if (site.role !== 'building' || used.has(`${site.x},${site.y}`)) { continue; }
        const type = settlementBuildingType(site.code, site.label);
        const [deep, wide] = SETTLEMENT_BUILDING_LOTS[type];
        const grow = (maxW: number, maxD: number): [number, number] => {
            let w = 1;
            while (w < maxW && same(site, site.x + w, site.y)) { w++; }
            let d = 1;
            const rowFits = (y: number): boolean => {
                for (let i = 0; i < w; i++) { if (!same(site, site.x + i, y)) { return false; } }
                return true;
            };
            while (d < maxD && rowFits(site.y + d)) { d++; }
            return [w, d];
        };
        const a = grow(deep, wide);
        const b = grow(wide, deep);
        const [w, d] = b[0] * b[1] > a[0] * a[1] ? b : a;
        // A thin strip left over beside a building of the same place stays a yard; a separate small house does not.
        const leftover = [0, 1, 2, 3].some((side) => plan.side(site.x, site.y, w, d, side).some(([x, y]) => {
            const next = sites.get(`${x},${y}`);
            return used.has(`${x},${y}`) && next?.label === site.label && next.code === site.code;
        }));
        for (let j = 0; j < d; j++) { for (let i = 0; i < w; i++) { used.add(`${site.x + i},${site.y + j}`); } }
        if (leftover && Math.min(w, d) < Math.min(deep, wide)) { continue; }

        let front = 0;
        let best = -Infinity;
        for (let f = 0; f < 4; f++) {
            let gap = 4;
            for (let g = 3; g >= 1; g--) {
                if (plan.side(site.x, site.y, w, d, f, g).some(([x, y]) => 'prdb'.includes(plan.get(x, y) ?? '-'))) { gap = g; }
            }
            const score = lotScale(type, w, d, f) * 6 - gap - FRONT_BIAS[f];
            if (score > best) { best = score; front = f; }
        }
        plan.addBuilding(type, site.x, site.y, w, d, front, site.label);
    }
}

/** One site per named place: the view paints a floor apron, with the same label, around markets and workshops. */
function collectSparseSites(tiles: Site[]): Site[] {
    const out: Site[] = [];
    const groups = new Map<string, Site[]>();
    for (const tile of tiles) {
        if (tile.role !== 'building') { out.push(tile); continue; }
        const group = groups.get(tile.label);
        if (group) { group.push(tile); } else { groups.set(tile.label, [tile]); }
    }
    for (const group of groups.values()) {
        const solid = group.filter((t) => t.code !== 'floor');
        if (solid.length) { out.push(...solid); continue; }
        // Only these two are painted with an apron; any other name on plain floor is one place per tile.
        const painted = inferTileCode(group[0].label);
        if (painted !== 'market' && painted !== 'workshop') { out.push(...group); continue; }
        // Its centre tile was painted over by a neighbour; the place still exists.
        const cx = group.reduce((s, t) => s + t.x, 0) / group.length;
        const cy = group.reduce((s, t) => s + t.y, 0) / group.length;
        out.push(group.reduce((a, b) => (Math.hypot(a.x - cx, a.y - cy) <= Math.hypot(b.x - cx, b.y - cy) ? a : b)));
    }
    return out;
}

function layGround(plan: Plan, sites: Site[], at: Map<string, Site>, f: number, minX: number, minY: number, spanX: number, spanY: number): void {
    const wet = (s: Site | undefined): boolean => s?.role === 'water' || (s?.role === 'pier' && (s.code === 'water'
        || STEP.some(([a, b]) => at.get(`${s.x + a},${s.y + b}`)?.code === 'water')));
    const mid = Math.floor(f / 2);
    const px = (x: number): number => (x - minX) * f + PAD;
    const py = (y: number): number => (y - minY) * f + PAD;

    for (const s of sites) {
        const x = px(s.x);
        const y = py(s.y);
        if (wet(s)) {
            plan.fill(x, y, f, f, 'w');
            // Water reaches the rim of the model from its nearest side when nothing stands between.
            const gaps = [spanX - 1 - (s.x - minX), spanY - 1 - (s.y - minY), s.x - minX, s.y - minY];
            const near = Math.min(...gaps);
            for (let k = 0; k < 4; k++) {
                if (gaps[k] !== near || (near > 0 && !SEA.test(s.label))) { continue; }
                const [a, b] = STEP[k];
                let open = true;
                for (let n = 1; n <= near; n++) {
                    const other = at.get(`${s.x + a * n},${s.y + b * n}`);
                    if (other && !wet(other)) { open = false; }
                }
                if (!open) { continue; }
                for (let n = 1; n <= near * f + PAD; n++) {
                    for (let i = 0; i < f; i++) {
                        plan.set(a ? (a > 0 ? x + f - 1 + n : x - n) : x + i, b ? (b > 0 ? y + f - 1 + n : y - n) : y + i, 'w');
                    }
                }
                if (near > 0) { break; }
            }
        } else if (s.role === 'plaza') {
            plan.fill(x, y, f, f, 'p');
        } else if (s.role === 'hazard') {
            plan.fill(x, y, f, f, 'h');
        } else if (s.role === 'path' || s.role === 'pier') {
            plan.set(x + mid, y + mid, 'r');
        }
    }
    // Rim corners: water that reaches both sides fills the corner between them.
    for (const [cx, cy, a, b] of [[0, 0, 1, 1], [plan.width - PAD, 0, -1, 1], [0, plan.depth - PAD, 1, -1], [plan.width - PAD, plan.depth - PAD, -1, -1]]) {
        const besideX = plan.get(a > 0 ? PAD : cx - 1, b > 0 ? 0 : plan.depth - 1);
        const besideY = plan.get(a > 0 ? 0 : plan.width - 1, b > 0 ? PAD : cy - 1);
        if (besideX === 'w' && besideY === 'w') { plan.fill(cx, cy, PAD, PAD, 'w'); }
    }

    // Walls and gates: a line through the points, one cell thick.
    const isWall = (s: Site | undefined): boolean => s?.role === 'wall' || s?.role === 'gate';
    const siteAt = (x: number, y: number): Site | undefined => at.get(`${x},${y}`);
    for (const s of sites) {
        // A gate noted just inside a wall opens that wall.
        const beside = s.role === 'gate' ? STEP.filter(([a, b]) => isWall(siteAt(s.x + a, s.y + b))) : [];
        if (beside.length !== 1) { continue; }
        const [a, b] = beside[0];
        const wall = siteAt(s.x + a, s.y + b)!;
        if (isWall(siteAt(wall.x + b, wall.y + a)) && isWall(siteAt(wall.x - b, wall.y - a))) {
            wall.role = 'gate';
            s.role = 'path';
        }
    }
    for (const s of sites) {
        if (!isWall(s)) { continue; }
        const x = px(s.x) + mid;
        const y = py(s.y) + mid;
        const wallTo = (dx: number, dy: number, n: number): void => {
            for (let i = 1; i <= n; i++) {
                if (plan.get(x + dx * i, y + dy * i) !== 'G') { plan.set(x + dx * i, y + dy * i, 'x'); }
            }
        };
        plan.set(x, y, s.role === 'gate' ? 'G' : 'x');
        let linked = false;
        for (const [a, b] of STEP) {
            if (isWall(at.get(`${s.x + a},${s.y + b}`))) { linked = true; wallTo(a, b, Math.ceil(f / 2)); }
        }
        for (const [a, b] of [[1, 1], [-1, 1]] as const) {
            if (!isWall(siteAt(s.x + a, s.y + b)) || isWall(siteAt(s.x + a, s.y)) || isWall(siteAt(s.x, s.y + b))) { continue; }
            const viaX = !siteAt(s.x + a, s.y);
            if (!viaX && siteAt(s.x, s.y + b)) { continue; }
            linked = true;
            wallTo(viaX ? a : 0, viaX ? 0 : b, f);
            for (let i = 1; i < f; i++) { plan.set(viaX ? x + a * f : x + a * i, viaX ? y + b * i : y + b * f, 'x'); }
        }
        if (!linked && f > 1) {
            const alongY = Math.min(s.x - minX, spanX - 1 - (s.x - minX)) < Math.min(s.y - minY, spanY - 1 - (s.y - minY));
            wallTo(alongY ? 0 : 1, alongY ? 1 : 0, 1);
            wallTo(alongY ? 0 : -1, alongY ? -1 : 0, 1);
        }
    }
    // Piers run from the shore into the water, through the middle of their own water.
    for (const s of sites) {
        if (s.role !== 'pier' || !wet(s)) { continue; }
        const x = px(s.x) + mid;
        const y = py(s.y) + mid;
        const reach = STEP.map(([a, b]) => {
            let n = 1;
            while (n <= f * 2 && plan.get(x + a * n, y + b * n) === 'w') { n++; }
            return plan.get(x + a * n, y + b * n) === undefined || n > f * 2 ? Infinity : n;
        });
        const k = reach.indexOf(Math.min(...reach));
        plan.set(x, y, 'd');
        if (Number.isFinite(reach[k])) {
            const [a, b] = STEP[k];
            for (let n = 1; n < reach[k]; n++) { plan.set(x + a * n, y + b * n, 'd'); }
            for (let n = 1; n <= mid; n++) { if (plan.get(x - a * n, y - b * n) === 'w') { plan.set(x - a * n, y - b * n, 'd'); } }
        }
    }
}

interface MarketSpot { x: number; y: number; label: string }

function placeSparseBuildings(plan: Plan, sites: Site[], f: number, minX: number, minY: number): { doors: Array<[number, number]>; markets: MarketSpot[] } {
    const owner = Array.from({ length: plan.depth }, () => Array<number>(plan.width).fill(-1));
    const spots = sites.filter((s) => s.role === 'building' || s.role === 'well');
    spots.forEach((s, i) => {
        for (let j = 0; j < f; j++) { for (let k = 0; k < f; k++) { owner[(s.y - minY) * f + PAD + j][(s.x - minX) * f + PAD + k] = i; } }
    });
    const kept = new Set<string>(); // doorsteps other lots must leave open
    const doors: Array<[number, number]> = [];
    const markets: MarketSpot[] = [];
    const mid = (f - 1) / 2;
    spots.forEach((s, i) => {
        const bx = (s.x - minX) * f + PAD;
        const by = (s.y - minY) * f + PAD;
        if (s.role === 'well') {
            plan.fill(bx, by, f, f, 'p');
            plan.wells.push({ x: bx + Math.floor(f / 2), y: by + Math.floor(f / 2), label: s.label.slice(0, MAX_TOWN_LABEL) });
            return;
        }
        const type = settlementBuildingType(s.code, s.label);
        const isMarket = type === 'market';
        const taste = hashStringToSeed(s.label);
        const deep = SETTLEMENT_BUILDING_LOTS[type][0];
        const wide = isMarket ? 2 + (taste % 2) : SETTLEMENT_BUILDING_LOTS[type][1]; // a row of two or three stalls
        const free = (x: number, y: number): boolean => plan.inside(x, y) && plan.lot[y][x] < 0
            && (owner[y][x] === i || owner[y][x] < 0) && '.pr'.includes(plan.cells[y][x]);
        let best: { x: number; y: number; w: number; d: number; front: number; score: number } | undefined;
        // Its own ground is always enough for one cell, unless a wall or water took it: then the nearest gap.
        const squeeze = (): typeof best => {
            for (const blocked of [kept, new Set<string>()]) {
                let near: typeof best;
                for (let y = 0; y < plan.depth; y++) {
                    for (let x = 0; x < plan.width; x++) {
                        const off = Math.hypot(x - bx - mid, y - by - mid);
                        if ((!near || off < -near.score) && free(x, y) && !blocked.has(`${x},${y}`)) {
                            const front = [0, 1, 2, 3].find((k) => plan.side(x, y, 1, 1, k).some(([a, b]) => plan.walkable(a, b))) ?? 0;
                            near = { x, y, w: 1, d: 1, front, score: -off };
                        }
                    }
                }
                if (near) { return near; }
            }
            return undefined;
        };
        for (let front = 0; front < 4; front++) {
            const maxW = front % 2 ? wide : deep;
            const maxD = front % 2 ? deep : wide;
            for (let w = 1; w <= maxW; w++) {
                for (let d = 1; d <= maxD; d++) {
                    for (let y = by - d + 1; y < by + f; y++) {
                        for (let x = bx - w + 1; x < bx + f; x++) {
                            let ok = true;
                            for (let j = y; ok && j < y + d; j++) {
                                for (let k = x; ok && k < x + w; k++) { ok = free(k, j) && !kept.has(`${k},${j}`); }
                            }
                            if (!ok) { continue; }
                            const step = plan.side(x, y, w, d, front);
                            const open = step.filter(([a, b]) => plan.walkable(a, b)).length / step.length;
                            const own = step.filter(([a, b]) => plan.inside(a, b) && (owner[b][a] === i || owner[b][a] < 0)).length / step.length;
                            // Stalls line the back edge of their square, so the square in front stays open.
                            const back = isMarket ? STEP[front].map((v) => -v * mid) : [0, 0];
                            const off = Math.hypot(x + (w - 1) / 2 - bx - mid - back[0], y + (d - 1) / 2 - by - mid - back[1])
                                - (isMarket && front === taste % 5 % 2 ? 1 : 0);
                            const size = isMarket ? (front % 2 ? w : d) / wide : Math.min(1, lotScale(type, w, d, front));
                            const score = size * 10 + open * 3 + own * 3
                                - off * 1.2 - FRONT_BIAS[front] * 0.6 - w * d * 0.05;
                            if (!best || score > best.score) { best = { x, y, w, d, front, score }; }
                        }
                    }
                }
            }
        }
        best = best ?? squeeze();
        if (!best) { return; }
        if (isMarket) { plan.fill(bx, by, f, f, 'p'); markets.push({ x: bx + mid, y: by + mid, label: s.label }); }
        plan.addBuilding(type, best.x, best.y, best.w, best.d, best.front, s.label);
        const step = plan.side(best.x, best.y, best.w, best.d, best.front).filter(([a, b]) => plan.walkable(a, b));
        // Never a cell some other place still has to stand on.
        for (const [a, b] of step) { if (owner[b][a] < 0 || owner[b][a] === i) { kept.add(`${a},${b}`); } }
        if (step.length) { doors.push(step[Math.floor(step.length / 2)]); }
    });
    return { doors, markets };
}

/** A market spills into the streets: single and double stalls on free ground, right at a road, facing it. */
function placeStreetStalls(plan: Plan, markets: readonly MarketSpot[]): void {
    for (const market of markets) {
        const seed = hashStringToSeed(`${market.label}:street`);
        for (const n of seed % 3 === 0 ? [1, 2] : seed % 3 === 1 ? [1, 1] : [2, 1]) {
            let best: { x: number; y: number; w: number; d: number; front: number; far: number } | undefined;
            for (let front = 0; front < 4; front++) {
                const [w, d] = front % 2 ? [n, 1] : [1, n];
                for (let y = PAD; y <= plan.depth - PAD - d; y++) {
                    for (let x = PAD; x <= plan.width - PAD - w; x++) {
                        const far = Math.hypot(x - market.x, y - market.y) + FRONT_BIAS[front] + (hashStringToSeed(`${seed}:${x},${y}`) % 100) / 50;
                        if (far > 8 || (best && far >= best.far)) { continue; }
                        const own = Array.from({ length: n }, (_, i): [number, number] => (front % 2 ? [x + i, y] : [x, y + i]));
                        const clear = own.every(([a, b]) => plan.get(a, b) === '.' && plan.lot[b][a] < 0
                            && STEP.every(([dx, dy]) => !plan.inside(a + dx, b + dy) || plan.lot[b + dy][a + dx] < 0));
                        if (!clear || !plan.side(x, y, w, d, front).every(([a, b]) => 'pr'.includes(plan.get(a, b) ?? '-'))) { continue; }
                        best = { x, y, w, d, front, far };
                    }
                }
            }
            if (best) { plan.addBuilding('market', best.x, best.y, best.w, best.d, best.front, market.label); }
        }
    }
}

/** Links every doorstep and gate into one road net; crosses water only where it has to. */
function layRoads(plan: Plan, doors: Array<[number, number]>): void {
    const starts = [...doors, ...plan.wells.map((w): [number, number] => [w.x, w.y])];
    for (let y = 0; y < plan.depth; y++) {
        for (let x = 0; x < plan.width; x++) { if (plan.cells[y][x] === 'G' || plan.cells[y][x] === 'd') { starts.push([x, y]); } }
    }
    if (starts.length < 2) { return; }
    const cx = plan.width / 2;
    const cy = plan.depth / 2;
    starts.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy) || a[1] - b[1] || a[0] - b[0]);
    const road: SettlementTownCell = plan.buildings.length >= 10 ? 'p' : 'r';
    const net = new Set<number>();
    const key = (x: number, y: number): number => y * plan.width + x;
    const pave = (x: number, y: number): void => {
        net.add(key(x, y));
        const cell = plan.cells[y][x];
        if (cell === '.' || cell === 'r') { plan.cells[y][x] = road; } else if (cell === 'w') { plan.cells[y][x] = 'b'; }
    };
    const cost = (x: number, y: number): number => {
        if (!plan.inside(x, y) || plan.lot[y][x] >= 0) { return Infinity; }
        switch (plan.cells[y][x]) {
            case 'x': case 'h': return Infinity;
            case 'w': return 12;
            case '.': return (x < PAD || y < PAD || x >= plan.width - PAD || y >= plan.depth - PAD) ? 2 : 1;
            default: return 0.4;
        }
    };
    pave(starts[0][0], starts[0][1]);
    for (const [sx, sy] of starts.slice(1)) {
        const dist = new Map<number, number>([[key(sx, sy), 0]]);
        const from = new Map<number, number>();
        const open: Array<[number, number, number]> = [[0, sx, sy]];
        const done = new Set<number>();
        while (open.length) {
            let m = 0;
            for (let i = 1; i < open.length; i++) { if (open[i][0] < open[m][0]) { m = i; } }
            const [c, x, y] = open.splice(m, 1)[0];
            const here = key(x, y);
            if (done.has(here)) { continue; }
            done.add(here);
            if (net.has(here)) {
                for (let k: number | undefined = here; k !== undefined; k = from.get(k)) { pave(k % plan.width, Math.floor(k / plan.width)); }
                break;
            }
            for (const [a, b] of STEP) {
                const next = c + cost(x + a, y + b);
                const there = key(x + a, y + b);
                if (!Number.isFinite(next) || next >= (dist.get(there) ?? Infinity)) { continue; }
                dist.set(there, next);
                from.set(there, here);
                open.push([next, x + a, y + b]);
            }
        }
    }
}

function placeMarkers(
    plan: Plan,
    markers: SettlementTownMarker[],
    toCell: (x: number, y: number) => [number, number]
): SettlementTownMarker[] {
    const taken = new Set<string>();
    const out: SettlementTownMarker[] = [];
    for (const m of markers.slice(0, MAX_TOWN_MARKERS)) {
        const [mx, my] = toCell(m.x, m.y);
        let best: [number, number] | undefined;
        let far = Infinity;
        for (let y = 0; y < plan.depth; y++) {
            for (let x = 0; x < plan.width; x++) {
                const d = Math.hypot(x - mx, y - my) + ('prdb'.includes(plan.cells[y][x]) ? 0 : 0.5);
                if (d < far && plan.walkable(x, y) && !taken.has(`${x},${y}`)) { far = d; best = [x, y]; }
            }
        }
        if (!best) { continue; }
        taken.add(`${best[0]},${best[1]}`);
        out.push({ ...m, label: m.label.slice(0, MAX_TOWN_LABEL), x: best[0], y: best[1] });
    }
    return out;
}

export function buildSettlementTownPlan(
    view: SettlementViewSnapshot,
    surroundings?: SettlementSurroundings
): SettlementTownPlan | undefined {
    const tiles: Site[] = view.tiles
        .filter((t) => t.x >= 0 && t.y >= 0 && t.x < MAX_TOWN_SIZE && t.y < MAX_TOWN_SIZE)
        .map((t) => ({ x: t.x, y: t.y, code: t.code, label: t.label, role: roleOf(t.code, t.label) }));
    if (!tiles.length) { return undefined; }

    let plan: Plan;
    let toCell: (x: number, y: number) => [number, number] = (x, y) => [x, y];
    if (tiles.length >= view.width * view.height * 0.6) {
        plan = new Plan(Math.min(MAX_TOWN_SIZE, view.width), Math.min(MAX_TOWN_SIZE, view.height));
        const at = new Map(tiles.map((t) => [`${t.x},${t.y}`, t]));
        const ground: Partial<Record<Role, SettlementTownCell>> = {
            plaza: 'p', path: 'r', water: 'w', pier: 'd', bridge: 'b', wall: 'x', gate: 'G', hazard: 'h',
        };
        for (const t of tiles) {
            const cell = ground[t.role];
            if (cell) { plan.set(t.x, t.y, cell); }
            if (t.role === 'well') { plan.wells.push({ x: t.x, y: t.y, label: t.label.slice(0, MAX_TOWN_LABEL) }); }
        }
        placeDenseBuildings(plan, at);
    } else {
        const sites = collectSparseSites(tiles);
        const xs = sites.map((s) => s.x);
        const ys = sites.map((s) => s.y);
        const minX = Math.min(...xs);
        const minY = Math.min(...ys);
        const spanX = Math.max(...xs) - minX + 1;
        const spanY = Math.max(...ys) - minY + 1;
        const f = Math.max(1, Math.min(3, Math.floor(SPREAD_TARGET / Math.max(spanX, spanY))));
        const pad = PAD * 2;
        plan = new Plan(Math.min(MAX_TOWN_SIZE + pad, spanX * f + pad), Math.min(MAX_TOWN_SIZE + pad, spanY * f + pad));
        const at = new Map(sites.map((s) => [`${s.x},${s.y}`, s]));
        layGround(plan, sites, at, f, minX, minY, spanX, spanY);
        const { doors, markets } = placeSparseBuildings(plan, sites, f, minX, minY);
        layRoads(plan, doors);
        placeStreetStalls(plan, markets);
        toCell = (x, y) => [
            Math.max(0, Math.min(spanX - 1, x - minX)) * f + PAD + Math.floor(f / 2),
            Math.max(0, Math.min(spanY - 1, y - minY)) * f + PAD + Math.floor(f / 2),
        ];
    }

    for (const b of plan.buildings) {
        if (b.type !== 'tower') { continue; }
        for (let y = b.y - 2; y < b.y + b.d + 2; y++) {
            for (let x = b.x - 2; x < b.x + b.w + 2; x++) { if (plan.get(x, y) === 'w') { b.beacon = true; } }
        }
    }

    const markers = placeMarkers(plan, view.markers.map((m) => ({ id: m.id, x: m.x, y: m.y, kind: m.kind, label: m.label })), toCell);
    const focus = { x0: plan.width, y0: plan.depth, x1: -1, y1: -1 };
    const see = (x: number, y: number): void => {
        focus.x0 = Math.min(focus.x0, x); focus.y0 = Math.min(focus.y0, y);
        focus.x1 = Math.max(focus.x1, x); focus.y1 = Math.max(focus.y1, y);
    };
    for (const b of plan.buildings) { see(b.x, b.y); see(b.x + b.w - 1, b.y + b.d - 1); }
    for (const w of plan.wells) { see(w.x, w.y); }
    plan.cells.forEach((row, y) => row.forEach((cell, x) => { if ('xGdb'.includes(cell)) { see(x, y); } }));
    if (focus.x1 < 0) { Object.assign(focus, { x0: 0, y0: 0, x1: plan.width - 1, y1: plan.depth - 1 }); }

    const cells = plan.cells.map((row) => row.join(''));
    const body = {
        width: plan.width,
        depth: plan.depth,
        cells,
        buildings: plan.buildings,
        wells: plan.wells,
        markers,
        focus,
        ...(surroundings ? { land: buildTownLand(cells, surroundings) } : {}),
    };
    return { ...body, revision: `t${hashStringToSeed(JSON.stringify(body)).toString(36)}` };
}
