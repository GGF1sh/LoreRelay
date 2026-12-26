import { parseWaterways, type Waterways } from './waterwayCore';
import type { LocationVehicleAccess } from './vehicleCore';
import { normalizeWorldGenesisExperience, type WorldGenesisExperience } from './worldGenesisExperienceCore';
import { parseLocationVehicleAccess } from './vehicleCore';
import { parseFactionFoodSupply, type FactionFoodSupply } from './worldPacingCore';

export type GenerationMethod = 'manual' | 'ai-generated';
export type RegionType = 'wilderness' | 'urban' | 'dungeon' | 'ruins' | 'ocean' | 'mountains' | 'forest' | 'other';
export type RegionBiome = 'forest' | 'desert' | 'mountain' | 'sea' | 'coast' | 'city' | 'plains' | 'swamp' | 'wasteland' | 'ruins' | 'dungeon' | 'underground' | 'snow' | 'volcanic' | 'other';
/** Genre-flavored region hazards (radiation zones, infested districts, …). Display + GM flavor; optional. */
export type RegionHazard = 'radiation' | 'toxic' | 'infested' | 'quarantine' | 'anomaly' | 'haunted' | 'storm' | 'corrupted';
export type LocationType = 'settlement' | 'dungeon' | 'landmark' | 'ruins' | 'wilderness' | 'other';
export type FactionType = 'hostile' | 'neutral' | 'friendly' | 'player-faction';

/** Parse aliases kept so older previews and provenance still round-trip. */
export const WORLD_CONNECTION_DENSITIES = ['sparse', 'normal', 'dense'] as const;
export type WorldConnectionDensityAlias = (typeof WORLD_CONNECTION_DENSITIES)[number];
/** Stellaris-style hyperlane multiplier. `0.5` sparse … `1` default … `2.5` dense. */
export type WorldConnectionDensity = number;

export const WORLD_CONNECTION_DENSITY_MIN = 0.5;
export const WORLD_CONNECTION_DENSITY_MAX = 2.5;
export const WORLD_CONNECTION_DENSITY_STEP = 0.25;
export const WORLD_CONNECTION_DENSITY_DEFAULT = 1;

const WORLD_CONNECTION_DENSITY_ALIASES: Record<WorldConnectionDensityAlias, number> = {
    sparse: 0.5,
    normal: 1,
    dense: 2,
};

/** Missing or unknown values become `1` (default local hyperlanes). */
export function normalizeWorldConnectionDensity(value: unknown): WorldConnectionDensity {
    if (value === 'sparse' || value === 'normal' || value === 'dense') {
        return WORLD_CONNECTION_DENSITY_ALIASES[value];
    }
    const numeric = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
    if (!Number.isFinite(numeric)) {
        return WORLD_CONNECTION_DENSITY_DEFAULT;
    }
    const clamped = Math.min(WORLD_CONNECTION_DENSITY_MAX, Math.max(WORLD_CONNECTION_DENSITY_MIN, numeric));
    return Math.round(clamped / WORLD_CONNECTION_DENSITY_STEP) * WORLD_CONNECTION_DENSITY_STEP;
}

export interface WorldGenProvenance {
    experience?: WorldGenesisExperience;
    presetId: string;
    presetVersion: number;
    resolvedFrom: 'explicit' | 'genre' | 'theme-keyword' | 'default';
    regionCount: number;
    factionCount: number;
    npcCount: number;
    connectionDensity?: WorldConnectionDensity;
}

export interface WorldForgeMeta {
    worldName: string;
    worldSeed?: string;
    theme?: string;
    generatedAt?: string;
    generationMethod?: GenerationMethod;
    generationProvenance?: WorldGenProvenance;
}

export interface Region {
    id: string;
    name: string;
    type: RegionType;
    climate?: string;
    dangerLevel?: number;
    description?: string;
    connectedTo?: string[];
    resourceNodes?: string[];
    imagePromptHint?: string;
    x?: number;
    y?: number;
    biome?: RegionBiome;
    hazard?: RegionHazard;
}

export interface WorldLocation {
    id: string;
    name: string;
    regionId?: string;
    type: LocationType;
    population?: number;
    factionControl?: string;
    description?: string;
    services?: string[];
    vehicleAccess?: LocationVehicleAccess;
    imagePromptHint?: string;
}

export interface FactionResources {
    food?: number;
    weapons?: number;
    mana?: number;
    [key: string]: number | undefined;
}

export interface Faction {
    foodSupply?: FactionFoodSupply;
    id: string;
    name: string;
    type: FactionType;
    power?: number;
    resources?: FactionResources;
    goals?: string[];
    enemies?: string[];
    allies?: string[];
    description?: string;
}

export interface LoreHistoryEntry {
    era?: string;
    yearsBefore?: number;
    event: string;
}

export interface InitialNpc {
    id: string;
    name: string;
    role?: string;
    locationId?: string;
    factionId?: string;
    description?: string;
}

export interface WorldGeography {
    waterways?: Waterways;
    regions: Region[];
    locations: WorldLocation[];
}

export type MapItemDefKind = 'map' | 'rumor' | 'informant';

/** Optional scenario-defined map/rumor items (Cartography C9). */
export interface MapItemDef {
    id: string;
    name: string;
    kind: MapItemDefKind;
    revealsRegionIds?: string[];
    strength?: 'discovered' | 'rumored';
    consumable?: boolean;
    description?: string;
}

export interface WorldForge {
    format: string;
    meta: WorldForgeMeta;
    geography: WorldGeography;
    factions: Faction[];
    loreHistory: LoreHistoryEntry[];
    initialNpcs: InitialNpc[];
    /** Optional static map item catalog for scenarios. */
    mapItems?: MapItemDef[];
}

// --- パーサーユーティリティ ---

function asString(v: unknown, fallback = ''): string {
    return typeof v === 'string' ? v.trim() : fallback;
}

function asId(v: unknown): string {
    const s = asString(v);
    return /^[a-zA-Z0-9_-]{1,64}$/.test(s) ? s : '';
}

function asNumber(v: unknown): number | undefined {
    return typeof v === 'number' && !Number.isNaN(v) ? v : undefined;
}

function asMapCoord(v: unknown): number | undefined {
    if (typeof v !== 'number' || !Number.isFinite(v)) { return undefined; }
    return Math.max(0, Math.min(1000, Math.round(v)));
}

function parseWorldGenProvenance(raw: unknown): WorldGenProvenance | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return undefined; }
    const r = raw as Record<string, unknown>;
    const presetId = asId(r.presetId);
    const presetVersion = asNumber(r.presetVersion);
    const regionCount = asNumber(r.regionCount);
    const factionCount = asNumber(r.factionCount);
    const npcCount = asNumber(r.npcCount);
    const resolvedFrom = r.resolvedFrom;
    if (!presetId
        || !Number.isInteger(presetVersion) || presetVersion! < 1
        || !Number.isInteger(regionCount) || regionCount! < 3 || regionCount! > 12
        || !Number.isInteger(factionCount) || factionCount! < 2 || factionCount! > 6
        || !Number.isInteger(npcCount) || npcCount! < 2 || npcCount! > 20
        || (resolvedFrom !== 'explicit'
            && resolvedFrom !== 'genre'
            && resolvedFrom !== 'theme-keyword'
            && resolvedFrom !== 'default')) {
        return undefined;
    }
    return {
        presetId,
        presetVersion: presetVersion!,
        resolvedFrom,
        regionCount: regionCount!,
        factionCount: factionCount!,
        npcCount: npcCount!,
        ...(normalizeWorldGenesisExperience(r.experience) ? { experience: normalizeWorldGenesisExperience(r.experience) } : {}),
        ...(r.connectionDensity !== undefined
            ? { connectionDensity: normalizeWorldConnectionDensity(r.connectionDensity) }
            : {}),
    };
}

function asStringArray(v: unknown): string[] {
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => (x as string).trim()) : [];
}

const MAX_PARSE_REGIONS = 50;
const MAX_PARSE_LOCATIONS = 200;
const MAX_PARSE_FACTIONS = 20;
const MAX_PARSE_NPCS = 100;
const MAX_PARSE_LORE = 50;

const VALID_REGION_TYPES = new Set<RegionType>(['wilderness', 'urban', 'dungeon', 'ruins', 'ocean', 'mountains', 'forest', 'other']);
const VALID_REGION_BIOMES = new Set<RegionBiome>([
    'forest', 'desert', 'mountain', 'sea', 'coast', 'city', 'plains', 'swamp',
    'wasteland', 'ruins', 'dungeon', 'underground', 'snow', 'volcanic', 'other',
]);
const VALID_LOCATION_TYPES = new Set<LocationType>(['settlement', 'dungeon', 'landmark', 'ruins', 'wilderness', 'other']);
/** What hand-written worlds call a place people live in. */
const TOWN_WORDS = new Set(['town', 'village', 'city', 'port']);
export const VALID_REGION_HAZARDS = new Set<RegionHazard>([
    'radiation', 'toxic', 'infested', 'quarantine', 'anomaly', 'haunted', 'storm', 'corrupted',
]);
const VALID_FACTION_TYPES = new Set<FactionType>(['hostile', 'neutral', 'friendly', 'player-faction']);

export function inferRegionBiomeFromType(type: RegionType): RegionBiome {
    switch (type) {
        case 'forest': return 'forest';
        case 'mountains': return 'mountain';
        case 'ocean': return 'sea';
        case 'urban': return 'city';
        case 'ruins': return 'ruins';
        case 'dungeon': return 'dungeon';
        case 'wilderness': return 'plains';
        default: return 'other';
    }
}

function parseRegion(raw: unknown): Region | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return undefined; }
    const r = raw as Record<string, unknown>;
    const id = asId(r.id);
    const name = asString(r.name);
    if (!id || !name) { return undefined; }
    const region: Region = {
        id,
        name,
        type: VALID_REGION_TYPES.has(r.type as RegionType) ? (r.type as RegionType) : 'other'
    };
    if (r.climate) { region.climate = asString(r.climate); }
    if (r.dangerLevel !== undefined) {
        const dl = asNumber(r.dangerLevel);
        if (dl !== undefined) { region.dangerLevel = Math.max(0, Math.min(10, dl)); }
    }
    if (r.description) { region.description = asString(r.description); }
    if (r.connectedTo) { region.connectedTo = asStringArray(r.connectedTo); }
    if (r.resourceNodes) { region.resourceNodes = asStringArray(r.resourceNodes); }
    if (r.imagePromptHint) { region.imagePromptHint = asString(r.imagePromptHint); }
    const x = asMapCoord(r.x);
    const y = asMapCoord(r.y);
    if (x !== undefined) { region.x = x; }
    if (y !== undefined) { region.y = y; }
    if (r.biome !== undefined) {
        region.biome = VALID_REGION_BIOMES.has(r.biome as RegionBiome)
            ? (r.biome as RegionBiome)
            : inferRegionBiomeFromType(region.type);
    }
    if (r.hazard !== undefined && VALID_REGION_HAZARDS.has(r.hazard as RegionHazard)) {
        region.hazard = r.hazard as RegionHazard;
    }
    return region;
}

function parseWorldLocation(raw: unknown): WorldLocation | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return undefined; }
    const r = raw as Record<string, unknown>;
    const id = asId(r.id);
    const name = asString(r.name);
    if (!id || !name) { return undefined; }
    const loc: WorldLocation = {
        id,
        name,
        type: VALID_LOCATION_TYPES.has(r.type as LocationType) ? (r.type as LocationType)
            : TOWN_WORDS.has(asString(r.type).toLowerCase()) ? 'settlement' : 'other'
    };
    if (r.regionId) {
        const regionId = asId(r.regionId);
        if (regionId) { loc.regionId = regionId; }
    }
    if (r.population !== undefined) { loc.population = asNumber(r.population); }
    if (r.factionControl) {
        const factionId = asId(r.factionControl);
        if (factionId) { loc.factionControl = factionId; }
    }
    if (r.description) { loc.description = asString(r.description); }
    if (r.services) { loc.services = asStringArray(r.services); }
    const vehicleAccess = parseLocationVehicleAccess(r.vehicleAccess);
    if (vehicleAccess) { loc.vehicleAccess = vehicleAccess; }
    if (r.imagePromptHint) { loc.imagePromptHint = asString(r.imagePromptHint); }
    return loc;
}

function parseFaction(raw: unknown): Faction | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return undefined; }
    const r = raw as Record<string, unknown>;
    const id = asId(r.id);
    const name = asString(r.name);
    if (!id || !name) { return undefined; }
    const faction: Faction = {
        id,
        name,
        type: VALID_FACTION_TYPES.has(r.type as FactionType) ? (r.type as FactionType) : 'neutral'
    };
    const foodSupply = parseFactionFoodSupply(r.foodSupply);
    if (foodSupply) faction.foodSupply = foodSupply;
    if (r.power !== undefined) {
        const pw = asNumber(r.power);
        if (pw !== undefined) { faction.power = Math.max(0, Math.min(100, pw)); }
    }
    if (r.goals) { faction.goals = asStringArray(r.goals); }
    if (r.enemies) { faction.enemies = asStringArray(r.enemies); }
    if (r.allies) { faction.allies = asStringArray(r.allies); }
    if (r.description) { faction.description = asString(r.description); }
    if (r.resources && typeof r.resources === 'object' && !Array.isArray(r.resources)) {
        const res: FactionResources = {};
        for (const [k, v] of Object.entries(r.resources as Record<string, unknown>)) {
            if (typeof v === 'number') { res[k] = v; }
        }
        faction.resources = res;
    }
    return faction;
}

function parseLoreHistory(raw: unknown): LoreHistoryEntry[] {
    if (!Array.isArray(raw)) { return []; }
    return raw.filter((x) => x && typeof x === 'object' && !Array.isArray(x))
        .map((x) => {
            const r = x as Record<string, unknown>;
            const event = asString(r.event);
            if (!event) { return null; }
            const entry: LoreHistoryEntry = { event };
            if (r.era) { entry.era = asString(r.era); }
            if (r.yearsBefore !== undefined) { entry.yearsBefore = asNumber(r.yearsBefore); }
            return entry;
        })
        .filter((x): x is LoreHistoryEntry => x !== null);
}

function parseInitialNpc(raw: unknown): InitialNpc | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return undefined; }
    const r = raw as Record<string, unknown>;
    const id = asId(r.id);
    const name = asString(r.name);
    if (!id || !name) { return undefined; }
    const npc: InitialNpc = { id, name };
    if (r.role) { npc.role = asString(r.role); }
    if (r.locationId) {
        const locationId = asId(r.locationId);
        if (locationId) { npc.locationId = locationId; }
    }
    if (r.factionId) {
        const factionId = asId(r.factionId);
        if (factionId) { npc.factionId = factionId; }
    }
    if (r.description) { npc.description = asString(r.description); }
    return npc;
}

function parseMapItemDef(raw: unknown): MapItemDef | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return undefined; }
    const r = raw as Record<string, unknown>;
    const id = asId(r.id);
    const name = asString(r.name);
    if (!id || !name) { return undefined; }
    const kind: MapItemDefKind = r.kind === 'rumor' || r.kind === 'informant' ? r.kind : 'map';
    const item: MapItemDef = { id, name, kind };
    if (Array.isArray(r.revealsRegionIds)) {
        item.revealsRegionIds = r.revealsRegionIds
            .filter((x): x is string => typeof x === 'string' && asId(x) === x)
            .slice(0, 10);
    }
    if (r.strength === 'discovered' || r.strength === 'rumored') {
        item.strength = r.strength;
    }
    if (r.consumable === true) { item.consumable = true; }
    if (r.description) { item.description = asString(r.description).slice(0, 400); }
    return item;
}

export function parseWorldForge(raw: unknown): WorldForge | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return undefined; }
    const doc = raw as Record<string, unknown>;

    const metaRaw = doc.meta as Record<string, unknown> | undefined;
    const worldName = metaRaw ? asString(metaRaw.worldName) : '';
    if (!worldName) { return undefined; }

    const meta: WorldForgeMeta = { worldName };
    if (metaRaw) {
        if (metaRaw.worldSeed) { meta.worldSeed = asString(metaRaw.worldSeed); }
        if (metaRaw.theme) { meta.theme = asString(metaRaw.theme); }
        if (metaRaw.generatedAt) { meta.generatedAt = asString(metaRaw.generatedAt); }
        if (metaRaw.generationMethod === 'manual' || metaRaw.generationMethod === 'ai-generated') {
            meta.generationMethod = metaRaw.generationMethod;
        }
        const generationProvenance = parseWorldGenProvenance(metaRaw.generationProvenance);
        if (generationProvenance) { meta.generationProvenance = generationProvenance; }
    }

    const geoRaw = doc.geography as Record<string, unknown> | undefined;
    const geography: WorldGeography = {
        regions: Array.isArray(geoRaw?.regions)
            ? geoRaw!.regions.slice(0, MAX_PARSE_REGIONS).map(parseRegion).filter((x): x is Region => x !== undefined)
            : [],
        locations: Array.isArray(geoRaw?.locations)
            ? geoRaw!.locations.slice(0, MAX_PARSE_LOCATIONS).map(parseWorldLocation).filter((x): x is WorldLocation => x !== undefined)
            : []
    };

    if (geoRaw?.waterways !== undefined) geography.waterways = parseWaterways(geoRaw.waterways, new Set(geography.locations.map(l => l.id)), new Set(geography.regions.map(r => r.id)));

    const factions = Array.isArray(doc.factions)
        ? doc.factions.slice(0, MAX_PARSE_FACTIONS).map(parseFaction).filter((x): x is Faction => x !== undefined)
        : [];
    const commerce = doc.commerce as { commodities?: Array<{ id?: string; role?: string }>; markets?: Array<{ locationId?: string; commodityIds?: string[] }> } | undefined;
    for (const f of factions) if (f.foodSupply) {
        const s = f.foodSupply;
        if (!commerce || !Array.isArray(commerce.commodities) || !Array.isArray(commerce.markets)
            || !commerce.commodities.some(c => c?.id === s.commodityId && c.role === 'staple')
            || !commerce.markets.some(m => m?.locationId === s.marketLocationId && Array.isArray(m.commodityIds) && m.commodityIds.includes(s.commodityId))) delete f.foodSupply;
    }

    const loreRaw = doc.loreHistory;
    const loreHistory = parseLoreHistory(Array.isArray(loreRaw) ? loreRaw.slice(0, MAX_PARSE_LORE) : loreRaw);

    return {
        format: asString(doc.format, 'lorerelay-world-forge/1.0'),
        meta,
        geography,
        factions,
        loreHistory,
        initialNpcs: Array.isArray(doc.initialNpcs)
            ? doc.initialNpcs.slice(0, MAX_PARSE_NPCS).map(parseInitialNpc).filter((x): x is InitialNpc => x !== undefined)
            : [],
        mapItems: Array.isArray(doc.mapItems)
            ? doc.mapItems.slice(0, 20).map(parseMapItemDef).filter((x): x is MapItemDef => x !== undefined)
            : undefined,
    };
}
