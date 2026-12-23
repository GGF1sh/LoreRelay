// World map terrain for the painted 2D and the 3D map (pure, display only: never saved, never sent to the GM).
//
// The character map darkens unknown land in the webview. These two views draw real scenery, so land the
// player does not know is left out here, before it is sent: no biome, no road, no hazard, no region id.

import type { FogViewPayload } from './fogOfWarCore';
import { tileOwnerRegionId, type TileOvermap } from './tileOvermapCore';
import type { RegionHazard } from './worldForgeCore';

/** Land the player knows nothing about. */
export const UNKNOWN_TERRAIN_CODE = '?';
/** Open water belongs to no region; it is known this many tiles out from known land. */
const SEA_VIEW_TILES = 4;

export interface WorldTerrainView {
    cols: number;
    rows: number;
    seed: number;
    /** Biome codes as in TileOvermap, or UNKNOWN_TERRAIN_CODE. */
    codes: string[];
    /** One character per tile: ' ' = no region, else index into `regions` + 48. */
    owners: string[];
    /** Only regions the player has discovered or heard of. */
    regions: Array<{ id: string; rumored: boolean }>;
    roads: Array<[number, number]>;
    /** Discovered regions only. */
    hazards: Array<{ hazard: RegionHazard; tiles: Array<[number, number]> }>;
}

export function buildWorldTerrainView(overmap: TileOvermap, fog: FogViewPayload): WorldTerrainView {
    const { cols, rows, seed } = overmap;
    const discovered = new Set(fog.discoveredRegionIds);
    const rumored = new Set(fog.rumoredRegionIds);
    const regions: WorldTerrainView['regions'] = [];
    const indexById = new Map<string, number>();
    const ownerAt = (x: number, y: number) => tileOwnerRegionId(overmap, x, y);
    const isKnown = (id: string | null | undefined): id is string => Boolean(id) && (discovered.has(id as string) || rumored.has(id as string));

    const nearKnownLand = (x: number, y: number): boolean => {
        for (let dy = -SEA_VIEW_TILES; dy <= SEA_VIEW_TILES; dy++) {
            for (let dx = -SEA_VIEW_TILES; dx <= SEA_VIEW_TILES; dx++) {
                if (dx * dx + dy * dy > SEA_VIEW_TILES * SEA_VIEW_TILES) { continue; }
                const id = ownerAt(x + dx, y + dy);
                if (id && discovered.has(id)) { return true; }
            }
        }
        return false;
    };

    const codes: string[] = [];
    const owners: string[] = [];
    for (let y = 0; y < rows; y++) {
        let codeRow = '';
        let ownerRow = '';
        for (let x = 0; x < cols; x++) {
            const id = ownerAt(x, y);
            if (isKnown(id)) {
                let index = indexById.get(id);
                if (index === undefined) {
                    index = regions.length;
                    indexById.set(id, index);
                    regions.push({ id, rumored: !discovered.has(id) });
                }
                codeRow += overmap.tileRows[y][x];
                ownerRow += String.fromCharCode(48 + index);
            } else {
                codeRow += id === null && nearKnownLand(x, y) ? overmap.tileRows[y][x] : UNKNOWN_TERRAIN_CODE;
                ownerRow += ' ';
            }
        }
        codes.push(codeRow);
        owners.push(ownerRow);
    }
    const drawn = ([x, y]: [number, number]) => codes[y]?.[x] !== undefined && codes[y][x] !== UNKNOWN_TERRAIN_CODE;
    return {
        cols, rows, seed, codes, owners, regions,
        roads: overmap.roads.filter(drawn),
        hazards: overmap.hazards
            .map(({ hazard, tiles }) => ({ hazard, tiles: tiles.filter(([x, y]) => { const id = ownerAt(x, y); return Boolean(id) && discovered.has(id as string); }) }))
            .filter(({ tiles }) => tiles.length > 0),
    };
}
