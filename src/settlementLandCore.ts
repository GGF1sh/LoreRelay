// Land around a settlement in the 3D town view, taken from the world tile map (pure, display only).
// Never saved, never sent to the GM. Same world, location and discoveries -> same land.
//
// Only biomes the player has discovered are used. Tiles in rumored or unknown regions come out as
// neutral ground, exactly like "no data", and hazards are never read here.

import { buildCartographyLayoutSpec, buildCartographyPinPositions } from './cartographyLayoutCore';
import { buildFogRegionLayout, type FogViewPayload } from './fogOfWarCore';
import { TILE_BIOME_CODES, tileGroundRegionId, tileOwnerRegionId, valueNoise, type TileOvermap } from './tileOvermapCore';
import type { WorldForge } from './worldForgeCore';

// TILE_BIOME_CODES values, spelled out because tileOvermapCore is still loading when this file is
// (existing import cycle through worldForgeCore and vehicleCore). A test compares them.
const SEA = 's';
const COAST = 'c';
const SWAMP = 'w';
/** Plain ground: unknown biome, undiscovered place, or outside the map. */
export const NEUTRAL_LAND_CODE = 'o';

/** World tiles looked at in each direction from the settlement. */
export const SURROUNDINGS_REACH = 7;
/** Cells of land drawn around the town. */
export const TOWN_LAND_PAD = 6;

export interface SettlementSurroundings {
    /** Biome code of the settlement's own region. */
    home: string;
    /** Square of biome codes centred on the settlement, side 2 * SURROUNDINGS_REACH + 1. */
    rows: string[];
    seed: number;
}

export interface SettlementTownLand {
    pad: number;
    home: string;
    /** Town plus `pad` cells on every side: biome codes ('s' = open water), spaces where the town itself is. */
    rows: string[];
}

export function buildSettlementSurroundings(input: {
    forge: WorldForge;
    overmap: TileOvermap;
    fog: FogViewPayload;
    locationId: string | undefined;
}): SettlementSurroundings | undefined {
    const { forge, overmap, fog, locationId } = input;
    const pin = buildCartographyPinPositions(forge).find((p) => p.locationId === locationId);
    const regions = buildCartographyLayoutSpec(forge).regions;
    const region = pin && regions.find((r) => r.id === pin.regionId);
    const discovered = new Set(fog.discoveredRegionIds);
    if (!pin || !region || !discovered.has(region.id)) { return undefined; }
    const home = TILE_BIOME_CODES[region.biome] ?? NEUTRAL_LAND_CODE;
    if (home === NEUTRAL_LAND_CODE) { return undefined; }

    // The map's region borders are jagged while its fog borders are smooth, so a tile inside the
    // discovered area can still belong to a hidden neighbour: its own region must be discovered too.
    const known = new Set(regions.filter((r) => discovered.has(r.id)).map((r) => TILE_BIOME_CODES[r.biome]));
    const knowsSea = known.has(COAST) || known.has(SEA);
    /** What the player knows to be on a tile. */
    const knownCode = (tx: number, ty: number, code: string): string => {
        const owner = tileOwnerRegionId(overmap, tx, ty);
        if (owner !== null) { return owner !== undefined && discovered.has(owner) ? code : NEUTRAL_LAND_CODE; }
        if (knowsSea) { return code; }
        const ground = regions.find((r) => r.id === tileGroundRegionId(overmap, tx, ty));
        if (!ground || !discovered.has(ground.id)) { return NEUTRAL_LAND_CODE; }
        // A drawn river or lake lies in the discovered region. The map's outer sea only exists because some
        // region has a coast: while that is unknown, the ground under it is shown, as in a world without one.
        return forge.geography.waterways ? code : TILE_BIOME_CODES[ground.biome] ?? NEUTRAL_LAND_CODE;
    };
    const layout = buildFogRegionLayout(forge);
    const isDiscovered = (tx: number, ty: number): boolean => {
        const left = ((tx + 0.5) / overmap.cols) * 100;
        const top = ((ty + 0.5) / overmap.rows) * 100;
        let best = '';
        let score = Infinity;
        for (const r of layout) { // same nearest-region rule as the tile map's fog
            const d = Math.hypot(r.leftPct - left, r.topPct - top) / Math.max(2, r.radiusPct || 7);
            if (d < score) { score = d; best = r.regionId; }
        }
        return discovered.has(best);
    };

    const cx = Math.min(overmap.cols - 1, Math.floor((pin.leftPct / 100) * overmap.cols));
    const cy = Math.min(overmap.rows - 1, Math.floor((pin.topPct / 100) * overmap.rows));
    const rows: string[] = [];
    for (let dy = -SURROUNDINGS_REACH; dy <= SURROUNDINGS_REACH; dy++) {
        let row = '';
        for (let dx = -SURROUNDINGS_REACH; dx <= SURROUNDINGS_REACH; dx++) {
            const code = overmap.tileRows[cy + dy]?.[cx + dx];
            if (!dx && !dy) { row += home; } else {
                row += code && isDiscovered(cx + dx, cy + dy) ? knownCode(cx + dx, cy + dy, code) : NEUTRAL_LAND_CODE;
            }
        }
        rows.push(row);
    }
    return { home, rows, seed: overmap.seed };
}

/** Which sides of a coast town the sea is on: where the town already has water, else the nearest sea tile. */
function seaSides(cells: readonly string[], around: SettlementSurroundings): Set<number> {
    const wide = cells[0].length;
    const deep = cells.length;
    const rims = [
        cells.map((row) => row[wide - 1]), [...cells[deep - 1]], cells.map((row) => row[0]), [...cells[0]],
    ];
    const sides = new Set<number>();
    rims.forEach((rim, side) => { if (rim.filter((c) => c === 'w').length >= 2) { sides.add(side); } });
    if (sides.size) { return sides; }
    let near = Infinity;
    let side = around.seed % 4;
    around.rows.forEach((row, y) => [...row].forEach((code, x) => {
        const dx = x - SURROUNDINGS_REACH;
        const dy = y - SURROUNDINGS_REACH;
        const d = Math.hypot(dx, dy);
        if (code !== SEA || d >= near) { return; }
        near = d;
        side = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 2) : (dy > 0 ? 1 : 3);
    }));
    return sides.add(side);
}

/** Spreads the surrounding world tiles over a band of cells around the town. The town's cells are never changed. */
export function buildTownLand(cells: readonly string[], around: SettlementSurroundings): SettlementTownLand {
    const pad = TOWN_LAND_PAD;
    const wide = cells[0].length;
    const deep = cells.length;
    const seaward = seaSides(cells, around);
    const rows: string[] = [];
    for (let y = -pad; y < deep + pad; y++) {
        let row = '';
        for (let x = -pad; x < wide + pad; x++) {
            const ex = Math.max(0, Math.min(wide - 1, x));
            const ey = Math.max(0, Math.min(deep - 1, y));
            const dx = x - ex;
            const dy = y - ey;
            if (!dx && !dy) { row += ' '; continue; }
            const away = Math.hypot(dx, dy);
            const drift = valueNoise(x * 0.31 + 50, y * 0.31 + 50, around.seed + 5);
            // Near the town is the town's own tile, the rim is SURROUNDINGS_REACH tiles away.
            const vx = x - (wide - 1) / 2;
            const vy = y - (deep - 1) / 2;
            const far = Math.min(1, Math.max(0, away - 1 + (drift - 0.5) * 2) / (pad - 1)) * SURROUNDINGS_REACH / Math.hypot(vx, vy);
            const code = around.rows[SURROUNDINGS_REACH + Math.round(vy * far)][SURROUNDINGS_REACH + Math.round(vx * far)];
            const side = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 2) : (dy > 0 ? 1 : 3);
            const besideWater = 'wdb'.includes(cells[ey][ex]);
            const marine = code === SEA || code === COAST;
            let water: boolean;
            if (besideWater) {
                water = marine || around.home === COAST || around.home === SEA || away < 1.6 + drift * 1.6;
            } else if (code === SEA) {
                water = away > 1 + drift;
            } else if (code === COAST) {
                water = seaward.has(side) && away > 1.8 + drift * 2.4;
            } else {
                water = code === SWAMP && away > 1.5 && drift > 0.6;
            }
            row += water ? SEA : code === SEA ? COAST : code;
        }
        rows.push(row);
    }
    return { pad, home: around.home, rows };
}
