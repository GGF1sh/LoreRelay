// A town worked out from what the world map already says about a place (pure, no fs/vscode).
// Never saved: the same world and place always give the same town, so undo, checkpoints and world
// lines cannot disagree about it. A place with its own settlement files never comes through here.
//
// The place's description is not read: it is written for the GM and may hint at things to come.

import { SETTLEMENT_VIEW_VERSION, type SettlementTileCode, type SettlementViewSnapshot, type SettlementViewTile } from './settlementViewCore';
import type { SettlementSurroundings } from './settlementLandCore';
import { hashStringToSeed } from './tileOvermapCore';
import type { Region, WorldLocation } from './worldForgeCore';

export const TOWN_FACILITIES = [
    'inn', 'market', 'shop', 'shrine', 'forge', 'clinic', 'barracks', 'shipyard', 'warehouse', 'lighthouse', 'pier', 'well',
] as const;
export type TownFacility = (typeof TOWN_FACILITIES)[number];
/** Everything that gets a name on the map. */
export type TownLabelKey = TownFacility | 'house' | 'plaza' | 'sea' | 'river' | 'wall' | 'gate';

export interface TownFeatures {
    facilities: TownFacility[];
    water?: 'sea' | 'river';
    walled: boolean;
    homes: number;
}

type Place = Pick<WorldLocation, 'id' | 'name' | 'type' | 'population' | 'services'>;
type Land = Pick<Region, 'biome' | 'type'> | undefined;

const MAX_HOMES = 26;
const MAX_LABEL = 64;

const TILE: Partial<Record<TownLabelKey, SettlementTileCode>> = {
    inn: 'quarters', market: 'market', shop: 'market', shrine: 'shrine', forge: 'workshop', clinic: 'clinic',
    barracks: 'barracks', shipyard: 'workshop', warehouse: 'stockpile', house: 'quarters',
};

/** Service tags are free text, so each one is matched by its words. First match wins. */
const BY_SERVICE: ReadonlyArray<readonly [TownFacility, RegExp]> = [
    ['shipyard', /ship ?(wright|yard|building)|造船/i],
    ['pier', /river[_ ]landing|\b(harbou?r|docks?|pier|ferry|port)\b|船着|桟橋|渡し|码头|碼頭/i],
    ['inn', /\b(inn|tavern|lodging|lodge|hostel|hotel|rest)\b|宿|旅館|酒場|旅店|客栈|客棧/i],
    ['clinic', /\b(clinic|heal(er|ing)?|hospital|medic(al|ine)?|herbalist|apothecary|doctor)\b|診療|治療|薬|诊所|診所|醫|医/i],
    ['shrine', /\b(shrine|temple|church|chapel|altar)\b|神社|神殿|寺|教会|教會|庙|廟/i],
    ['forge', /\b(black)?smith(y|ing)?\b|\b(forge|workshop|repairs?|craft(ing)?|armou?rer)\b|鍛冶|工房|修理|铁匠|鐵匠/i],
    ['barracks', /\b(barracks?|guards?|garrison|militia)\b|兵舎|衛兵|詰所|兵营|兵營/i],
    ['warehouse', /\b(warehouse|storage|depot|granary|stockpile)\b|倉庫|仓库/i],
    ['market', /\b(market|bazaar|trade|trading|auction)\b|市場|交易|市集|集市/i],
    ['shop', /\b(shop|store|guild|library|enchanter|general|merchant|bank|appraisal)\b|店|商会|商會|ギルド|図書館/i],
];

const SEA_NAME = /\b(port|harbou?r|docks?|bay|wharf)\b|港|湊|湾|灣|ベイ|埠頭|码头|碼頭/i;
const FORT_NAME = /\b(fort|fortress|keep|citadel|castle|stronghold)\b|砦|城|要塞|堡/i;

/** A place whose own map shape this is. Ruins, dungeons and camps have none. */
export function isTownPlace(place: Pick<WorldLocation, 'type'> | undefined): boolean {
    return place?.type === 'settlement';
}

function randomFrom(seed: number): () => number {
    let s = seed;
    return () => {
        s = (s + 0x6D2B79F5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** What the town has. The picture and the line for the GM both come from here, so they agree. */
export function townFeatures(place: Place, land: Land, worldSeed: string): TownFeatures {
    const known = typeof place.population === 'number' && Number.isFinite(place.population) && place.population > 0;
    const population = known ? place.population! : [80, 160, 320, 600][hashStringToSeed(`${worldSeed}|${place.id}|people`) % 4];
    const named = new Set<TownFacility>();
    for (const service of place.services ?? []) {
        const match = BY_SERVICE.find(([, words]) => words.test(service.replace(/[_-]+/g, ' ')));
        if (match) { named.add(match[0]); }
    }
    const landing = named.delete('pier');
    if (!named.size) {
        if (population >= 100) { named.add('inn'); }
        if (population >= 200) { named.add('market'); }
        if (population >= 300) { named.add('shrine'); }
        if (population >= 450) { named.add('forge'); }
    }
    const sea = SEA_NAME.test(place.name) || land?.biome === 'sea' || land?.biome === 'coast' || land?.type === 'ocean' || named.has('shipyard');
    const water = sea ? 'sea' : landing ? 'river' : undefined;
    if (water) { named.add('pier'); }
    if (sea) { named.add('warehouse').add('lighthouse'); }
    named.add('well');
    return {
        facilities: TOWN_FACILITIES.filter((kind) => named.has(kind)),
        ...(water ? { water } : {}),
        walled: FORT_NAME.test(place.name) || population > 5000,
        homes: Math.max(5, Math.min(MAX_HOMES, Math.round(4 + Math.log2(population / 40 + 1) * 3))),
    };
}

/** Side of the town the map has water on: 0 = +x, 1 = +y, 2 = -x, 3 = -y. Without any, the front of the picture. */
export function townWaterSide(around: SettlementSurroundings | undefined): 0 | 1 | 2 | 3 {
    if (!around) { return 1; }
    const mid = (around.rows.length - 1) / 2;
    let near = Infinity;
    let side: 0 | 1 | 2 | 3 = 1;
    around.rows.forEach((row, y) => [...row].forEach((code, x) => {
        const dx = x - mid;
        const dy = y - mid;
        const far = Math.hypot(dx, dy);
        if (code !== 's' || !far || far >= near) { return; }
        near = far;
        side = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 2) : (dy > 0 ? 1 : 3);
    }));
    return side;
}

export function buildDerivedTownView(input: {
    place: Place;
    land: Land;
    worldSeed: string;
    /** Names in the player's language. The town planner recognises buildings by these words. */
    labels: Record<TownLabelKey, string>;
    waterSide?: 0 | 1 | 2 | 3;
}): SettlementViewSnapshot | undefined {
    const { place, land, worldSeed, labels, waterSide = 1 } = input;
    if (!isTownPlace(place)) { return undefined; }
    const town = townFeatures(place, land, worldSeed);
    const random = randomFrom(hashStringToSeed(`${worldSeed}|${place.id}|town`));
    const size = town.homes < 9 ? 7 : town.homes < 16 ? 8 : 9;
    const mid = Math.floor(size / 2);
    const last = size - 1;
    // Laid out with the water at the bottom, then turned to the side the map has it on.
    const turn = (x: number, y: number): [number, number] => (
        waterSide === 0 ? [y, x] : waterSide === 2 ? [last - y, x] : waterSide === 3 ? [x, last - y] : [x, y]);
    const used = new Set<string>();
    const tiles: SettlementViewTile[] = [];
    const put = (x: number, y: number, code: SettlementTileCode, key: TownLabelKey): void => {
        if (used.has(`${x},${y}`)) { return; }
        used.add(`${x},${y}`);
        const [tx, ty] = turn(x, y);
        tiles.push({ x: tx, y: ty, z: 0, code, label: labels[key].slice(0, MAX_LABEL) });
    };
    const has = (kind: TownFacility): boolean => town.facilities.includes(kind);

    put(mid, mid, 'market', 'plaza');
    put(mid + 1, mid, 'water', 'well');
    if (town.water) {
        put(mid, last, 'water', 'pier');
        for (let x = 0; x < size; x++) { put(x, last, 'water', town.water); }
        if (has('warehouse')) { put(mid - 1, last - 1, 'stockpile', 'warehouse'); }
        if (has('lighthouse')) { put(last, last - 1, 'floor', 'lighthouse'); }
        if (has('shipyard')) { put(1, last - 1, 'workshop', 'shipyard'); }
    }
    if (town.walled) {
        for (let x = 0; x < size; x++) { put(x, 0, x === mid ? 'gate' : 'wall', x === mid ? 'gate' : 'wall'); }
    }

    const placed = new Set<TownLabelKey>(['well', 'pier', ...(town.water ? ['warehouse', 'lighthouse', 'shipyard'] as const : [])]);
    const wanted: TownLabelKey[] = [
        ...town.facilities.filter((kind) => !placed.has(kind)),
        ...Array<TownLabelKey>(town.homes).fill('house'),
    ];
    const free: Array<readonly [number, number, number]> = [];
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            if (!used.has(`${x},${y}`)) { free.push([Math.hypot(x - mid, y - mid) + random() * 1.6, x, y]); }
        }
    }
    free.sort((a, b) => a[0] - b[0]);
    wanted.slice(0, free.length).forEach((key, i) => put(free[i][1], free[i][2], TILE[key] ?? 'quarters', key));

    return {
        version: SETTLEMENT_VIEW_VERSION, settlementId: place.id, name: place.name.slice(0, MAX_LABEL), layerId: 'z0',
        layers: [], width: 32, height: 32, tiles, markers: [], legend: [],
    };
}

/** One line for the GM, only for the town the player is in. */
export function townPromptLine(town: TownFeatures): string {
    const seen = [...town.facilities, ...(town.walled ? ['town wall with a gate'] : [])];
    return `Town as the player's map draws it: ${seen.join(', ')}. Other places may exist.`;
}
