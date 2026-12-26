// Decides what the town picture is drawn from: the place's own settlement files, or the world map.

import { buildDerivedTownView, isTownPlace, townFeatures, townPromptLine, townWaterSide, type TownLabelKey } from './derivedTownCore';
import { t } from './i18n';
import type { SettlementSurroundings } from './settlementLandCore';
import type { SettlementViewSnapshot } from './settlementViewCore';
import type { WorldForge, WorldLocation } from './worldForgeCore';
import { isSettlementHonestlyAbsent, loadFixedSettlementForWorldView, type FixedSettlementWorldViewLoad } from './worldViewFixedSettlement';

/** Why no town is drawn: the Webview has a sentence for each. */
export type TownViewReason = 'no_place' | 'not_town' | 'undiscovered' | 'broken';

export interface TownViewStatus {
    source: 'files' | 'map' | null;
    reason?: TownViewReason;
}

const LABEL_KEYS: readonly TownLabelKey[] = [
    'inn', 'market', 'shop', 'shrine', 'forge', 'clinic', 'barracks', 'shipyard', 'warehouse', 'lighthouse',
    'pier', 'well', 'house', 'plaza', 'sea', 'river', 'wall', 'gate',
];

export function townLabels(): Record<TownLabelKey, string> {
    return Object.fromEntries(LABEL_KEYS.map((key) => [key, t(`extension.town.${key}`)])) as Record<TownLabelKey, string>;
}

function worldSeedOf(forge: WorldForge): string {
    return forge.meta.worldSeed || forge.meta.worldName;
}

function regionOf(forge: WorldForge, place: WorldLocation) {
    return forge.geography.regions.find((region) => region.id === place.regionId);
}

/** The town at one place, worked out from the map. Nothing for a place the player has not discovered. */
export function deriveTownForView(input: {
    forge: WorldForge;
    locationId: string | undefined;
    currentLocationId: string | undefined;
    discoveredRegionIds: readonly string[];
    surroundings: SettlementSurroundings | undefined;
    fixed: FixedSettlementWorldViewLoad;
    /** Settlement management already shows the files of every place on the map. */
    filesAreShown: boolean;
}): { view?: SettlementViewSnapshot; status: TownViewStatus } {
    const { forge, locationId, fixed } = input;
    if (fixed.state && input.filesAreShown) { return { status: { source: 'files' } }; }
    const place = forge.geography.locations.find((location) => location.id === locationId);
    if (!place) { return { status: { source: null, reason: 'no_place' } }; }
    if (place.id !== input.currentLocationId && !(place.regionId && input.discoveredRegionIds.includes(place.regionId))) {
        return { status: { source: null, reason: 'undiscovered' } };
    }
    if (fixed.state) { return { status: { source: 'files' } }; }
    if (!isSettlementHonestlyAbsent(fixed)) { return { status: { source: null, reason: 'broken' } }; }
    if (!isTownPlace(place)) { return { status: { source: null, reason: 'not_town' } }; }
    const view = buildDerivedTownView({
        place, land: regionOf(forge, place), worldSeed: worldSeedOf(forge),
        labels: townLabels(), waterSide: townWaterSide(input.surroundings),
    });
    return { view, status: { source: 'map' } };
}

/** What the drawn town has, for the GM. Empty when the picture comes from the place's own files, or there is none. */
export function currentTownPromptLine(input: {
    forge: WorldForge;
    place: WorldLocation;
    workspaceRoot: string | undefined;
    activeMobileBaseSettlementId?: string;
}): string {
    const { forge, place } = input;
    if (!isTownPlace(place)) { return ''; }
    const fixed = loadFixedSettlementForWorldView({
        enableSettlementMode: true,
        workspaceRoot: input.workspaceRoot,
        currentLocationId: place.id,
        forgeLocationIds: new Set(forge.geography.locations.map((location) => location.id)),
        activeMobileBaseSettlementId: input.activeMobileBaseSettlementId,
    });
    if (!isSettlementHonestlyAbsent(fixed)) { return ''; }
    return townPromptLine(townFeatures(place, regionOf(forge, place), worldSeedOf(forge)));
}
