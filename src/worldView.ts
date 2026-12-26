import { buildNavigationView } from './waterNavigationHost';
import { recoverWaterNavigation } from './waterNavigationStore';
import * as fs from 'fs';
import { loadCartographyAsset, cartographyAssetPath } from './cartographyAssetStore';
import { cartographyWorldKey } from './cartographyOverlayCore';
import { projectWorldPacing } from './worldPacingCore';
import * as vscode from 'vscode';
import { loadWorldForge, loadWorldForgeDocument, isWorldForgeEnabled } from './worldForge';
import { loadWorldState, isWorldStateEnabled } from './worldState';
import { generateWorldMap } from './worldMapGenerator';
import { extractHighlightRegionIds } from './npcBridgeCore';
import { pruneExpiredEvents } from './worldEventLogCore';
import type { Faction } from './worldForgeCore';
import type { FactionWorldState, RegionWorldState, GlobalEvent } from './worldStateCore';
import { loadNpcRegistry } from './npcRegistry';
import { buildNpcTtsCatalog, countNpcVoices } from './ttsProviderCore';
import { normalizeExternalProvider } from './ttsBridgeCore';
import { isLocalTtsConfigured } from './ttsBridgeRunner';
import { getEntriesByLocation } from './visualMemory';
import { loadLocationImageCandidates } from './locationImageCandidates';
import { safeImageUri } from './gameStateSync';
import { toWebviewSafeMediaRef } from './mediaPaths';
import { buildCartographyPinPositions, buildCartographyRegionLabels, buildCartographyRouteEdges } from './cartographyLayoutCore';
import { buildSettlementSurroundings } from './settlementLandCore';
import { buildTileOvermap, resolveOvermapThemeKey } from './tileOvermapCore';
import { buildWorldTerrainView } from './worldTerrainViewCore';
import { buildMapOverlayFromContext } from './mapOverlayBridge';
import { knownNpcs, withKnownNames, type KnownPerson } from './narrativePeopleCore';
import { peopleContext, registryAsRead } from './narrativePeopleHost';
import { loadDiscoveryLedger } from './discoveryLedger';
import { buildWorkspaceSettlementDiorama, resolveDioramaThemeFromOvermap, settlementDioramaEnabled } from './settlementDioramaBridge';
import { deriveTownForView } from './derivedTownHost';
import {
    buildSettlementExpansionPreviews,
    buildSettlementViewSnapshot,
    sanitizeSettlementExpansionPreviewsForWebview,
    sanitizeSettlementViewForWebview,
} from './settlementViewCore';
import type { SettlementLayerId, SettlementLayoutV1, SettlementStateV1 } from './settlementCore';
import {
    extractActiveMobileBaseSettlementId,
    loadFixedSettlementForWorldView,
} from './worldViewFixedSettlement';
import {
    buildSettlementDisplayContext,
    mapFixedLoadCodeToAvailability,
    resolveSettlementDisplayLocationId,
    retainSettlementFocus,
    validateSettlementFocusLocationId,
    type SettlementDisplayContext,
} from './worldViewSettlementFocusCore';

import { isCampaignKitPromptActive } from './gmPromptBuilderCore';
import { resolveWorldMapImagePath, resolveWorldMapLayoutPath } from './cartographyRunner';
import { getGameStatePath, getWorkspacePath } from './workspacePaths';
import type { GameState, GameStateWorld } from './types/GameState';
import {
    buildFogPayload,
    buildFogRegionLayout,
    buildLocationPinCatalog,
    maskCartographyPinsForFog,
    maskCartographyRegionLabelsForFog,
    maskCartographyRouteEdgesForFog,
    normalizeFogWorldState,
} from './fogOfWarCore';
import { listActiveMapItems } from './cartographyRevealCore';
import { buildRegionHighlightMeta, buildRegionMapFeedback, classifyDangerTier } from './mapFeedbackCore';
import { loadGameRules } from './gameRules';
import { buildCommerceDecisionSurface } from './livingWorldCommerceUiCore';
import { pickDomainForWebview } from './domainBridge';
import { pickGuildForWebview } from './guildBridge';
import { buildCampaignKitWebviewPayload } from './campaignKitBridge';
import { getCampaignKitPath } from './campaignKit';
import { livingWorldEnabled } from './livingWorldBridge';
import { readDomainFromGameState } from './domainTurnOps';
import { readGuildFromGameState } from './guildTurnOps';
import { buildMarketPriceTable, cargoWeight, initializeMarketState, transportCapacity } from './commerceCore';
import {
    resolveCommerceForge,
    ensureLivingWorldMarkets,
    getLatestEconomyTickSnapshot,
    npcRelationshipsEnabled,
} from './livingWorldBridge';
import type { CommerceForge, MarketStateMap } from './livingWorldTypes';
import {
    buildEconomyLogisticsViewModel,
    type EconomyLogisticsSnapshotSource,
} from './economyLogisticsViewCore';
import { deriveEconomyLogisticsPreview } from './economyLogisticsPreviewCore';
import { listNotableRelationships, applyIntroductionTrustBoost } from './npcRelationshipCore';
import { deepestMilestone } from './npcLifeEventsCore';
import { listPlayerBondStandings } from './playerBondCore';
import { listNpcPresence } from './npcAgencyCore';
import {
    formatWhereaboutsForDisplay,
    readNpcPlayerTrust,
    resolveWhereaboutsPrecision,
    type WhereaboutsPrecision,
} from './npcWhereaboutsTrustCore';
import { buildChronicleForWorkspace } from './chronicleLoader';
import {
    buildMobileBaseInteriorWebviewPayload,
    buildMobileBasePanelWebviewPayload,
    mobileBaseSystemEnabled,
} from './mobileBaseBridge';
import { buildVehicleGarageWebviewPayload } from './vehicleBridge';
import { buildStructureArtTarget, type StructureArtTarget } from './structureArtCore';
import { registerStructureArtTargets } from './structureArtHost';
import { resolveMobileBaseSettlementDocuments } from './settlementLocationResolveHost';
import { loadVehicleState } from './vehicleState';

let getPanelRef: (() => vscode.WebviewPanel | undefined) | undefined;
let preferredSettlementLayerId: SettlementLayerId = 'z0';

/** Ephemeral in-memory settlement preview focus (workspace-scoped, never persisted). */
let settlementFocusWorkspaceRoot: string | undefined;
let settlementFocusLocationId: string | undefined;

/** Short, path-safe identity for Webview-only logistics preferences. */
export function deriveEconomyLogisticsScopeKey(workspacePath?: string, worldName?: string, worldSeed?: string): string {
    const rawWorkspace = typeof workspacePath === 'string'
        ? workspacePath.trim().normalize('NFC').replace(/[\\/]+/g, '\\')
        : '';
    const workspace = /^[a-zA-Z]:\\$/.test(rawWorkspace)
        ? rawWorkspace.toLowerCase()
        : rawWorkspace.replace(/\\+$/, '').toLowerCase();
    const name = typeof worldName === 'string' ? worldName.trim().normalize('NFC') : '';
    const seed = typeof worldSeed === 'string' ? worldSeed.trim().normalize('NFC') : '';
    // Prefer a seed-stable identity so a user rename of worldName does not
    // orphan camera/layout localStorage. worldName only participates when no
    // seed is available.
    let source = '';
    if (workspace && seed) {
        source = `${workspace}\u0000${seed}`;
    } else if (!seed && name) {
        source = `${workspace}\u0000${name}`;
    } else if (!workspace && seed) {
        source = seed;
    } else if (workspace) {
        source = workspace;
    } else {
        return 'default';
    }
    // FNV-1a is sufficient here: this is a non-secret localStorage namespace,
    // never an authority or security boundary. Keep the emitted key compact.
    let hash = 0x811c9dc5;
    for (let index = 0; index < source.length; index++) {
        hash ^= source.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return `lr_${hash.toString(36)}`.replace(/[^a-z0-9_-]/g, '') || 'default';
}

export function initWorldView(deps: { getPanel: () => vscode.WebviewPanel | undefined }): void {
    getPanelRef = deps.getPanel;
    // Panel/workspace re-init must not inherit a prior workspace's focus.
    clearWorldSettlementFocusState();
}

export function setPreferredSettlementLayer(layerId: string): SettlementLayerId {
    const valid = new Set(['z1', 'z0', 'z-1', 'z-2']);
    preferredSettlementLayerId = valid.has(layerId) ? (layerId as SettlementLayerId) : 'z0';
    return preferredSettlementLayerId;
}

export function getPreferredSettlementLayer(): SettlementLayerId {
    return preferredSettlementLayerId;
}

/** Test/debug helper: current ephemeral focus (undefined when none). */
export function getWorldSettlementFocusLocationId(): string | undefined {
    return settlementFocusLocationId;
}

export function clearWorldSettlementFocusState(): void {
    settlementFocusWorkspaceRoot = undefined;
    settlementFocusLocationId = undefined;
}

/**
 * Set ephemeral settlement preview focus from an untrusted Webview message.
 * Does not change the player's current location. Invalid requests fail closed.
 */
export function setWorldSettlementFocus(locationId: unknown): void {
    const wsPath = getWorkspacePath();
    if (!wsPath || !isWorldForgeEnabled()) {
        return;
    }
    const forge = loadWorldForge();
    if (!forge) {
        return;
    }
    const catalog = new Set(forge.geography.locations.map((loc) => loc.id));
    const validated = validateSettlementFocusLocationId(locationId, catalog);
    if (!validated.ok) {
        // Fail closed: do not adopt arbitrary focus; keep current-location display.
        return;
    }
    // Selecting the current city pin normalizes to no preview focus.
    const current = getCurrentLocationIdFromDisk();
    if (current && validated.locationId === current) {
        clearWorldSettlementFocusState();
        pushWorldViewToWebview(current);
        return;
    }
    settlementFocusWorkspaceRoot = wsPath;
    settlementFocusLocationId = validated.locationId;
    pushWorldViewToWebview(current);
}

/** Clear ephemeral settlement preview focus and refresh World View for the real current location. */
export function clearWorldSettlementFocus(): void {
    clearWorldSettlementFocusState();
    pushWorldViewToWebview(getCurrentLocationIdFromDisk());
}

function getCurrentLocationIdFromDisk(): string | undefined {
    const snap = loadGameStateSnapshotFromDisk();
    const id = snap?.world && typeof (snap.world as { currentLocationId?: unknown }).currentLocationId === 'string'
        ? (snap.world as { currentLocationId: string }).currentLocationId
        : undefined;
    return id && id.length > 0 ? id : undefined;
}

function loadGameStateSnapshotFromDisk(): (Pick<GameState, 'world' | 'commerce'> & { domain?: unknown }) | undefined {
    const statePath = getGameStatePath();
    if (!statePath || !fs.existsSync(statePath)) { return undefined; }
    try {
        const raw = JSON.parse(fs.readFileSync(statePath, 'utf-8')) as Pick<GameState, 'world' | 'commerce'> & { domain?: unknown };
        return raw;
    } catch {
        return undefined;
    }
}

function loadWorldBlockFromDisk(): GameStateWorld | undefined {
    return loadGameStateSnapshotFromDisk()?.world;
}

function buildPlayerCommercePayload(
    commerce: GameState['commerce'] | undefined,
    commerceEnabled: boolean,
    forge?: CommerceForge
): {
    credits: number;
    food: number;
    transportId: string;
    playerRole: string;
    cargo: Array<{ commodityId: string; qty: number }>;
    transportName: string;
    cargoWeight: number | null;
    cargoCapacity: number | null;
} | null {
    if (!commerceEnabled || !commerce || typeof commerce.credits !== 'number') {
        return null;
    }
    const cargo = Array.isArray(commerce.cargo)
        ? commerce.cargo
            .filter((c) => c && typeof c.commodityId === 'string' && typeof c.qty === 'number')
            .map((c) => ({
                commodityId: c.commodityId,
                qty: Math.max(0, Math.floor(c.qty)),
            }))
            .slice(0, 24)
        : [];
    const role = typeof commerce.playerRole === 'string' && commerce.playerRole
        ? commerce.playerRole
        : 'merchant';
    const transportId = typeof commerce.transportId === 'string' ? commerce.transportId : 'wagon';
    const transport = forge?.transportKinds.find((item) => item.id === transportId);
    return {
        credits: Math.max(0, Math.floor(commerce.credits)),
        food: typeof commerce.food === 'number' ? Math.max(0, Math.floor(commerce.food)) : 30,
        transportId,
        transportName: transport?.name || transportId,
        playerRole: role,
        cargo,
        cargoWeight: forge ? cargoWeight(forge, cargo) : null,
        cargoCapacity: forge && transportCapacity(forge, transportId) > 0
            ? transportCapacity(forge, transportId)
            : null,
    };
}

export interface WorldViewFaction {
    id: string;
    name: string;
    type: string;
    power?: number;
    description?: string;
    goals?: string[];
    enemies?: string[];
    allies?: string[];
}

function serializeFaction(f: Faction): WorldViewFaction {
    const out: WorldViewFaction = { id: f.id, name: f.name, type: f.type };
    if (f.power !== undefined) { out.power = f.power; }
    if (f.description) { out.description = f.description; }
    if (f.goals && f.goals.length > 0) { out.goals = f.goals; }
    if (f.enemies && f.enemies.length > 0) { out.enemies = f.enemies; }
    if (f.allies && f.allies.length > 0) { out.allies = f.allies; }
    return out;
}

interface WorldViewMarketQuote {
    commodityId: string;
    commodityName: string;
    unitPrice: number;
    stock: number;
    priceIndex: number;
    unitWeight: number;
}

interface WorldViewMarketTable {
    locationId: string;
    locationName: string;
    quotes: WorldViewMarketQuote[];
}

interface WorldViewCommerceDecisionSurface {
    markets: ReturnType<typeof buildCommerceDecisionSurface>;
}

interface WorldViewNpcWhereaboutsEntry {
    npcId: string;
    name: string;
    locationId?: string;
    locationName: string;
    regionName?: string;
    precision: WhereaboutsPrecision;
    arrivesTurn?: number;
    inTransit?: boolean;
    agenda?: string;
    reason?: string;
}

interface WorldViewNpcWhereabouts {
    entries: WorldViewNpcWhereaboutsEntry[];
    clamped: boolean;
}

function buildLivingWorldMarketPayload(
    forge: NonNullable<ReturnType<typeof loadWorldForge>>,
    commerce: CommerceForge | undefined,
    markets: MarketStateMap | undefined
): WorldViewMarketTable[] {
    if (!commerce || !markets) { return []; }

    const locationNames = new Map(forge.geography.locations.map((loc) => [loc.id, loc.name]));
    const commodityById = new Map(commerce.commodities.map((commodity) => [commodity.id, commodity]));

    return buildMarketPriceTable(commerce, markets)
        .map((market) => ({
            locationId: market.locationId,
            locationName: locationNames.get(market.locationId) ?? market.locationId,
            quotes: market.quotes.map((quote) => ({
                commodityId: quote.commodityId,
                commodityName: commodityById.get(quote.commodityId)?.name ?? quote.commodityId,
                unitPrice: quote.unitPrice,
                stock: quote.stock,
                priceIndex: quote.priceIndex,
                unitWeight: commodityById.get(quote.commodityId)?.weight ?? 0,
            })),
        }))
        .filter((market) => market.quotes.length > 0);
}

function buildMarketFactionIds(
    forge: NonNullable<ReturnType<typeof loadWorldForge>>,
    commerce: CommerceForge,
    worldState: ReturnType<typeof loadWorldState> | undefined
): Record<string, string | undefined> {
    const out: Record<string, string | undefined> = {};
    const locationById = new Map(forge.geography.locations.map((loc) => [loc.id, loc]));
    for (const market of commerce.markets) {
        const loc = locationById.get(market.locationId);
        const regionFaction = loc?.regionId
            ? worldState?.regions?.[loc.regionId]?.controllingFaction ?? undefined
            : undefined;
        out[market.locationId] = regionFaction ?? loc?.factionControl;
    }
    return out;
}

function buildDiscoveredLocationIds(
    forge: NonNullable<ReturnType<typeof loadWorldForge>>,
    discoveredRegionIds: readonly string[]
): string[] {
    const discovered = new Set(discoveredRegionIds);
    return forge.geography.locations
        .filter((loc) => loc.regionId && discovered.has(loc.regionId))
        .map((loc) => loc.id);
}

function buildFactionReputationPayload(
    worldState: ReturnType<typeof loadWorldState> | undefined
): Record<string, number | undefined> {
    const out: Record<string, number | undefined> = {};
    for (const [factionId, state] of Object.entries(worldState?.factions ?? {})) {
        if (typeof state.playerReputation === 'number') {
            out[factionId] = state.playerReputation;
        }
    }
    return out;
}

interface WorldViewNpcBond {
    nameA: string;
    nameB: string;
    /** 'ally' | 'friend' | 'rival' | 'enemy' — raw affinity never leaves the host. */
    label: string;
    /** LW3-L: 到達した決定的な転機(sworn_allies/inseparable/estranged 等)。無ければ省略。 */
    milestone?: string;
}

/** Registered people the player has met or read of. The rest must not reach the screen, not even as a name. */
type KnownNpcs = ReadonlyMap<string, KnownPerson>;
function loadKnownNpcs(): KnownNpcs {
    return knownNpcs((loadGameStateSnapshotFromDisk() ?? {}) as Record<string, unknown>, peopleContext());
}

/** LW3: notable bonds between named NPCs the player knows of (labels only, no numbers). */
function buildNpcBondsPayload(
    registry: ReturnType<typeof loadNpcRegistry>,
    worldState: { npcRelationships?: Record<string, number>; npcMilestones?: Record<string, string[]> } | undefined,
    relationshipsEnabled: boolean,
    maxNamedNpcCount: number,
    known: KnownNpcs
): WorldViewNpcBond[] {
    if (!relationshipsEnabled || !worldState?.npcRelationships) { return []; }
    const registryLike: Record<string, { name: string; locationId?: string; factionId?: string }> = {};
    for (const [id, npc] of Object.entries(registry.npcs)) {
        registryLike[id] = { name: npc.name, locationId: npc.locationId, factionId: npc.factionId };
    }
    const milestones = worldState.npcMilestones ?? {};
    return listNotableRelationships(worldState.npcRelationships, registryLike, Number.MAX_SAFE_INTEGER, maxNamedNpcCount)
        .filter((n) => known.has(n.a) && known.has(n.b))
        .slice(0, 8)
        .map((n) => ({
            nameA: known.get(n.a)!.name,
            nameB: known.get(n.b)!.name,
            label: n.label,
            milestone: deepestMilestone(milestones, n.a, n.b),
        }));
}

function buildNpcWhereaboutsPayload(
    forge: NonNullable<ReturnType<typeof loadWorldForge>>,
    registry: ReturnType<typeof loadNpcRegistry>,
    worldState: ReturnType<typeof loadWorldState> | undefined,
    agencyEnabled: boolean,
    relationshipsEnabled: boolean,
    maxNamedNpcCount: number,
    known: KnownNpcs
): WorldViewNpcWhereabouts {
    const npcEntries = Object.entries(registry.npcs);
    let registryLike: Record<string, {
        name: string;
        locationId?: string;
        factionId?: string;
        playerTrust?: number;
        introducedBy?: string;
    }> = {};
    for (const [id, npc] of npcEntries) {
        registryLike[id] = {
            name: npc.name,
            locationId: npc.locationId,
            factionId: npc.factionId,
            playerTrust: npc.disposition?.playerTrust,
        };
    }
    // LW3-W: 紹介効果 — 盟友の信頼がペナルティ付きで伝播(whereabouts 精度に効く)
    if (relationshipsEnabled && worldState) {
        const relationships = (worldState as { npcRelationships?: Record<string, number> }).npcRelationships;
        if (relationships) {
            const factionReputation: Record<string, number> = {};
            for (const [factionId, factionState] of Object.entries(worldState.factions ?? {})) {
                if (typeof factionState.playerReputation === 'number') {
                    factionReputation[factionId] = factionState.playerReputation;
                }
            }
            registryLike = applyIntroductionTrustBoost(registryLike, relationships, factionReputation, maxNamedNpcCount);
        }
    }

    const locationNames: Record<string, string> = {};
    const locationToRegion: Record<string, string> = {};
    for (const loc of forge.geography.locations) {
        locationNames[loc.id] = loc.name;
        if (loc.regionId) {
            locationToRegion[loc.id] = loc.regionId;
        }
    }
    const regionNames: Record<string, string> = {};
    for (const reg of forge.geography.regions) {
        regionNames[reg.id] = reg.name;
    }

    const presence = listNpcPresence(
        registryLike,
        worldState?.npcPositions ?? {},
        worldState?.worldTurn ?? 0,
        agencyEnabled,
        maxNamedNpcCount
    );

    return {
        entries: presence.filter((npc) => known.has(npc.npcId)).map((npc) => {
            const trust = readNpcPlayerTrust(registryLike[npc.npcId]?.playerTrust);
            const formatted = formatWhereaboutsForDisplay(
                resolveWhereaboutsPrecision(trust),
                npc.locationId,
                npc.inTransit,
                { locationNames, regionNames, locationToRegion }
            );
            const introducerId = registryLike[npc.npcId]?.introducedBy;
            return {
                npcId: npc.npcId,
                name: known.get(npc.npcId)!.name,
                locationId: formatted.precision === 'unknown' ? undefined : npc.locationId,
                locationName: formatted.locationLabel,
                regionName: formatted.regionLabel,
                precision: formatted.precision,
                arrivesTurn: formatted.precision === 'unknown' ? undefined : npc.arrivesTurn,
                inTransit: formatted.precision === 'unknown' ? undefined : npc.inTransit,
                agenda: formatted.showAgenda ? npc.agenda : undefined,
                reason: formatted.showReason ? npc.reason : undefined,
                // LW3-W: 紹介で見えている場合は紹介者名(unknown 時は出さない)
                introducedByName: formatted.precision !== 'unknown' && introducerId ? known.get(introducerId)?.name : undefined,
            };
        }),
        clamped: known.size > presence.filter((npc) => known.has(npc.npcId)).length,
    };
}

/**
 * World Forge データを Webview の World タブへ送信する。
 * gameStateSync から呼ばれる（scenarioDirector の push パターンに倣う）。
 */
export function pushWorldViewToWebview(currentLocationId?: string): void {
    const navigationWorkspace = getWorkspacePath();
    if (navigationWorkspace) {
        try { recoverWaterNavigation(navigationWorkspace); }
        catch (e) { void getPanelRef?.()?.webview.postMessage({ type: 'waterNavigationResult', ok: false, error: String(e) }); return; }
    }
    // Refreshes such as checkpoint saves omit the location argument. Resolve all
    // location-dependent projections from the same persisted player location.
    currentLocationId ??= getCurrentLocationIdFromDisk();
    registerStructureArtTargets('', '', []);
    const panel = getPanelRef?.();
    if (!panel) { return; }

    if (!isWorldForgeEnabled()) {
        panel.webview.postMessage({ type: 'worldView', enabled: false });
        return;
    }

    const forge = loadWorldForge();
    if (!forge) {
        panel.webview.postMessage({ type: 'worldView', enabled: false });
        return;
    }

    // シミュレーション状態（有効かつファイルが存在する場合のみ）
    const simEnabled = isWorldStateEnabled();
    const worldState = simEnabled ? loadWorldState() : undefined;
    const gameRules = loadGameRules();
    const factionStates: Record<string, FactionWorldState> | undefined = worldState?.factions;
    const regionStates: Record<string, RegionWorldState> | undefined = worldState?.regions;
    const globalEvents: GlobalEvent[] | undefined = worldState?.globalEvents;
    const worldTurn: number | undefined = worldState?.worldTurn;

    const known = loadKnownNpcs();
    const npcNames = peopleContext().npcNames ?? {};
    const activeChanges = pruneExpiredEvents(
        worldState?.recentChanges ?? [],
        worldState?.worldTurn ?? 0
    ).filter((c) => (c.npcIds ?? []).every((id) => known.has(id)))
        .map((c) => c.npcIds?.length ? { ...c, message: withKnownNames(c.message, c.npcIds, known, npcNames) } : c);
    const highlightRegionIds = extractHighlightRegionIds(activeChanges);

    let worldBlock = loadWorldBlockFromDisk();
    worldBlock = normalizeFogWorldState(worldBlock, forge, currentLocationId) ?? worldBlock;
    const fog = buildFogPayload(worldBlock, forge);
    const fogDiscovered = new Set(fog.discoveredRegionIds);
    const fogRumored = new Set(fog.rumoredRegionIds);

    const worldMap = generateWorldMap(
        forge,
        currentLocationId,
        regionStates,
        factionStates,
        highlightRegionIds,
        { discovered: fogDiscovered, rumored: fogRumored }
    );
    const factions = forge.factions.map(serializeFaction);

    // Generated candidates stay presentation-only and are available even with VLM disabled.
    const imageWorkspace = getWorkspacePath();
    const generatedLocationImages = currentLocationId && imageWorkspace
        ? loadLocationImageCandidates(imageWorkspace, cartographyWorldKey(forge), currentLocationId)
            .map(e => ({ src: safeImageUri(e.imagePath) ?? '', rawImagePath: toWebviewSafeMediaRef(e.imagePath),
                description: '', worldTurn: e.worldTurn })) : [];
    const locationImages = currentLocationId
        ? [...generatedLocationImages, ...getEntriesByLocation(currentLocationId)
            .map((e) => ({
                src: safeImageUri(e.imagePath) ?? '',
                rawImagePath: toWebviewSafeMediaRef(e.imagePath),
                description: e.description,
                worldTurn: e.worldTurn,
            }))]
            .filter((e) => e.src)
            .filter((e, i, all) => all.findIndex(other => other.src === e.src) === i)
            .slice(0, 4)
        : [];

    // NPCs at current location with portrait URIs
    const registry = loadNpcRegistry();
    const MAX_NPCS_AT_LOCATION = 10;
    const npcsAtLocation = currentLocationId
        ? Object.entries(registry.npcs)
            .filter(([id, npc]) => npc.locationId === currentLocationId && known.has(id))
            .sort(([, a], [, b]) => a.name.localeCompare(b.name))
            .slice(0, MAX_NPCS_AT_LOCATION)
            .map(([id, npc]) => ({
                id,
                name: known.get(id)!.name,
                mood: npc.disposition.mood,
                playerTrust: npc.disposition.playerTrust,
                portraitUri: npc.portraitImagePath ? (safeImageUri(npc.portraitImagePath) ?? undefined) : undefined,
                hasPortrait: Boolean(npc.portraitImagePath),
                hasVoice: Boolean(npc.voice),
                voiceLabel: npc.voice?.label,
                voice: npc.voice,
                urgentNeedCount: npc.needs.filter((n) => n.urgency >= 70).length,
            }))
        : [];

    // Phase 11 TTS: push voiced-NPC catalog for Webview sender attribution (61-tts-npc.js).
    const ttsConfig = vscode.workspace.getConfiguration('textAdventure');
    const ttsExternalEnabled = ttsConfig.get<boolean>('tts.external.enabled', false);
    const ttsLocalAvailable = isLocalTtsConfigured();
    const ttsExternalProvider = normalizeExternalProvider(ttsConfig.get('tts.external.provider', ''));
    const npcTtsCatalog = buildNpcTtsCatalog(registry);
    const npcVoiceCount = countNpcVoices(registry);
    const maxNamedNpcCount = gameRules.maxNamedNpcCount ?? 10;
    const npcWhereabouts = buildNpcWhereaboutsPayload(
        forge,
        registry,
        worldState,
        gameRules.enableNpcAgency === true && gameRules.enableNpcRegistry === true,
        npcRelationshipsEnabled(gameRules),
        maxNamedNpcCount,
        known
    );
    // LW3: notable NPC-to-NPC bonds. Labels only — raw affinity numbers stay host-side (v1.27.1 leak policy).
    const npcBonds = buildNpcBondsPayload(
        registry,
        worldState as { npcRelationships?: Record<string, number> } | undefined,
        npcRelationshipsEnabled(gameRules),
        maxNamedNpcCount,
        known
    );
    // LW3-P: プレイヤー自身の絆(kind ラベルのみ。数値は送らない)。
    const playerBonds = npcRelationshipsEnabled(gameRules) && worldState
        ? listPlayerBondStandings(
            Object.fromEntries(Object.entries(registry.npcs).map(([id, npc]) => [id, {
                name: npc.name,
                playerTrust: npc.disposition?.playerTrust,
                playerRomance: npc.disposition?.playerRomance,
                playerFear: npc.disposition?.playerFear,
            }])),
            (worldState as { playerNpcMilestones?: Record<string, string[]> }).playerNpcMilestones ?? {}
        ).filter((s) => known.has(s.npcId)).map((s) => ({ name: known.get(s.npcId)!.name, kind: s.kind }))
        : [];

    const wsPath = getWorkspacePath();
    let mapAsset;
    let mapAssetError = '';
    try { mapAsset = wsPath ? loadCartographyAsset(wsPath, forge) : undefined; }
    catch (error) { mapAssetError = error instanceof Error ? error.message : String(error); }
    const worldMapImagePath = mapAsset && wsPath ? cartographyAssetPath(wsPath, mapAsset) : resolveWorldMapImagePath(wsPath);
    const worldMapLayoutPath = resolveWorldMapLayoutPath(wsPath);
    const illustratedExists = Boolean(worldMapImagePath && fs.existsSync(worldMapImagePath));
    const layoutExists = Boolean(worldMapLayoutPath && fs.existsSync(worldMapLayoutPath));
    const cartographyImagePath = illustratedExists ? worldMapImagePath : layoutExists ? worldMapLayoutPath : undefined;
    const cartographyImage = cartographyImagePath
        ? safeImageUri(cartographyImagePath) ?? null
        : null;
    const cartographyPins = maskCartographyPinsForFog(
        buildCartographyPinPositions(forge),
        forge,
        fog
    );
    const cartographyRegionLabels = maskCartographyRegionLabelsForFog(
        buildCartographyRegionLabels(forge),
        fog
    );
    const cartographyRouteEdges = maskCartographyRouteEdgesForFog(
        buildCartographyRouteEdges(forge),
        fog
    );
    const fogRegionLayout = buildFogRegionLayout(forge);
    const regionHighlightMeta = buildRegionHighlightMeta(activeChanges);
    const regionMapFeedback = buildRegionMapFeedback(
        forge,
        fog,
        activeChanges,
        regionStates,
        worldBlock?.regions
    );
    const locationPinCatalog = buildLocationPinCatalog(
        forge,
        currentLocationId ?? null,
        regionStates,
        fog,
        regionHighlightMeta
    ).map((pin) => ({
        ...pin,
        dangerTier: pin.fogVisibility === 'discovered' && pin.dangerLevel !== undefined
            ? classifyDangerTier(pin.dangerLevel)
            : pin.dangerTier,
    }));
    // Derived display data only — never persisted, never sent to the GM.
    const tileOvermap = buildTileOvermap(forge);
    const overmapThemeKey = resolveOvermapThemeKey(forge.meta.theme);
    const campaignKitActive = isCampaignKitPromptActive({
        enableCampaignKit: gameRules.enableCampaignKit === true,
        hasCampaignKitFile: Boolean(getCampaignKitPath() && fs.existsSync(getCampaignKitPath()!)),
        enableDomainMode: gameRules.enableDomainMode === true,
        enableGuildMode: gameRules.enableGuildMode === true,
        enableEmergentSimulation: gameRules.enableEmergentSimulation === true,
        enableWorldObservatory: gameRules.enableWorldObservatory === true,
        chronicleRecapInPrompt: false,
        enableCommerce: gameRules.enableCommerce === true,
        enableNpcRegistry: gameRules.enableNpcRegistry === true,
        enableNpcRelationships: gameRules.enableNpcRelationships === true,
        livingWorldEnabled: livingWorldEnabled(gameRules),
        worldStateEnabled: simEnabled,
        worldForgeEnabled: true,
        enableTravelEncounters: gameRules.enableTravelEncounters === true,
        enableSettlementMode: gameRules.enableSettlementMode === true,
        enableVehicleSystem: gameRules.enableVehicleSystem === true,
        enableMobileBaseSystem: gameRules.enableMobileBaseSystem === true,
    });
    // Vehicle first: fixed settlement ownership exclusion needs active Mobile Base settlementId.
    // Non-World-Forge workspaces return earlier (enabled:false) — singleton path unchanged for them.
    const vehicleState = gameRules.enableVehicleSystem === true ? loadVehicleState() : undefined;
    const activeMobileBaseSettlementId = extractActiveMobileBaseSettlementId(vehicleState);

    // Actual player location (game source of truth). Preview never mutates this.
    const actualCurrentLocationId = typeof currentLocationId === 'string' && currentLocationId.length > 0
        ? currentLocationId
        : undefined;

    const forgeLocationIds = new Set(forge.geography.locations.map((loc) => loc.id));
    const locationNameById = new Map(
        forge.geography.locations.map((loc) => [loc.id, loc.name || loc.id] as const)
    );

    // SLICE2: ephemeral focus retained only for this workspace + still-valid catalog id.
    const retainedFocus = retainSettlementFocus({
        focusWorkspaceRoot: settlementFocusWorkspaceRoot,
        focusLocationId: settlementFocusLocationId,
        activeWorkspaceRoot: wsPath,
        // A place that is no longer discovered (undo, another world line) is let go of, name and all.
        forgeLocationIds: gameRules.enableSettlementMode === true ? forgeLocationIds : new Set(forge.geography.locations
            .filter((loc) => loc.regionId && fog.discoveredRegionIds.includes(loc.regionId)).map((loc) => loc.id)),
        currentLocationId: actualCurrentLocationId,
    });
    if (retainedFocus !== settlementFocusLocationId) {
        settlementFocusLocationId = retainedFocus;
        if (!retainedFocus) {
            settlementFocusWorkspaceRoot = undefined;
        }
    }

    const displayResolve = resolveSettlementDisplayLocationId({
        currentLocationId: actualCurrentLocationId,
        focusedLocationId: settlementFocusLocationId,
    });
    if (displayResolve.normalizeFocusAway && settlementFocusLocationId) {
        settlementFocusLocationId = undefined;
        settlementFocusWorkspaceRoot = undefined;
    }
    const displaySettlementLocationId = displayResolve.displayLocationId;
    const settlementDisplayMode = displayResolve.mode;

    // SLICE1+2: resolve fixed settlement for display location only (current or remote preview).
    // Does not call loadSettlementState/Layout. All fixed-derived fields share this source.
    // The town picture reads the files too, so that a place that has its own is never drawn differently.
    const settlementMode = gameRules.enableSettlementMode === true;
    const townView = gameRules.enableTownView === true;
    const loadedSettlement = loadFixedSettlementForWorldView({
        enableSettlementMode: settlementMode || townView,
        workspaceRoot: wsPath,
        currentLocationId: displaySettlementLocationId,
        forgeLocationIds,
        activeMobileBaseSettlementId,
    });
    const fixedLoad = settlementMode ? loadedSettlement : { code: 'settlement_mode_off' as const };
    const settlementState: SettlementStateV1 | undefined = fixedLoad.state;
    const settlementLayout: SettlementLayoutV1 | undefined = fixedLoad.layout;
    const settlementView = settlementState
        ? buildSettlementViewSnapshot({
            state: settlementState,
            layout: settlementLayout,
            selectedLayerId: preferredSettlementLayerId,
        })
        : undefined;
    // M4c: read-only ghost previews — same resolved state/layout as settlementView.
    const settlementExpansionPreviews = settlementState
        ? buildSettlementExpansionPreviews(settlementState, settlementLayout)
        : [];
    const dioramaTheme = resolveDioramaThemeFromOvermap(overmapThemeKey, forge.meta.theme);
    const surroundings = buildSettlementSurroundings({ forge, overmap: tileOvermap, fog, locationId: displaySettlementLocationId });
    const town = townView
        ? deriveTownForView({
            forge, locationId: displaySettlementLocationId, currentLocationId: actualCurrentLocationId,
            discoveredRegionIds: fog.discoveredRegionIds, surroundings, fixed: loadedSettlement, filesAreShown: settlementMode,
        })
        : undefined;
    const ownTownView = settlementView ?? (town?.status.source === 'files' && loadedSettlement.state
        ? buildSettlementViewSnapshot({ state: loadedSettlement.state, layout: loadedSettlement.layout, selectedLayerId: 'z0' })
        : undefined);
    const settlementDiorama = buildWorkspaceSettlementDiorama(
        ownTownView ?? town?.view,
        townView ? { enableSettlementMode: true, enableSettlementDiorama: true } : gameRules,
        { theme: dioramaTheme, includeLabels: true, includeTown: true, surroundings }
    );
    const settlementDisplayContext: SettlementDisplayContext | null = settlementMode || townView
        ? buildSettlementDisplayContext({
            mode: settlementDisplayMode,
            currentLocationId: actualCurrentLocationId,
            displayLocationId: displaySettlementLocationId,
            locationNameById,
            availability: mapFixedLoadCodeToAvailability(fixedLoad.code, Boolean(settlementState)),
        })
        : null;
    const mapOverlay = buildMapOverlayFromContext({
        forge,
        fog: {
            discoveredRegionIds: fog.discoveredRegionIds,
            rumoredRegionIds: fog.rumoredRegionIds,
        },
        gameRules,
        simEnabled,
        worldState,
        registry: registryAsRead(registry, known),
        settlementState,
        campaignKitActive,
        discoveryLedger: campaignKitActive ? loadDiscoveryLedger() : undefined,
        knownNpcIds: new Set(known.keys()),
        vehicleState,
        // Map overlay / commerce / vehicles stay on actual current location — never preview focus.
        currentLocationId: actualCurrentLocationId ?? worldBlock?.currentLocationId,
    });
    const rawForgeDoc = loadWorldForgeDocument();
    const commerceForge = gameRules.enableCommerce === true && rawForgeDoc
        ? resolveCommerceForge(forge, rawForgeDoc)
        : undefined;
    const livingWorldMarkets = commerceForge && worldState
        ? buildLivingWorldMarketPayload(
            forge,
            commerceForge,
            ensureLivingWorldMarkets(commerceForge, worldState as any)
        )
        : [];
    const gameSnapshot = loadGameStateSnapshotFromDisk();
    const playerCommerce = buildPlayerCommercePayload(
        gameSnapshot?.commerce,
        gameRules.enableCommerce === true,
        commerceForge
    );
    const livingWorldDecisionSurface: WorldViewCommerceDecisionSurface | null = commerceForge && playerCommerce
        ? {
            markets: buildCommerceDecisionSurface({
                commerceForge,
                marketTables: livingWorldMarkets,
                playerCommerce,
                currentLocationId: currentLocationId ?? null,
                locations: forge.geography.locations,
                regions: forge.geography.regions,
                discoveredLocationIds: buildDiscoveredLocationIds(forge, fog.discoveredRegionIds),
                discoveredRegionIds: fog.discoveredRegionIds,
                recentChanges: activeChanges,
                marketFactionIds: buildMarketFactionIds(forge, commerceForge, worldState),
                factionReputations: gameRules.enableFactionReputation === true
                    ? buildFactionReputationPayload(worldState)
                    : undefined,
            }),
        }
        : null;
    const economyTickSnapshot = commerceForge?.resourceFlows
        ? getLatestEconomyTickSnapshot(forge.meta.worldName ?? '', commerceForge.resourceFlows)
        : undefined;
    // Cold-start: committed tick snapshot wins; otherwise pure derive from opening markets.
    let logisticsFlow = economyTickSnapshot?.economyFlow ?? null;
    let logisticsProcessing = economyTickSnapshot?.economyProcessing ?? null;
    let logisticsWorldTurn = economyTickSnapshot?.worldTurn;
    let logisticsSnapshotSource: EconomyLogisticsSnapshotSource | undefined;
    if (economyTickSnapshot?.economyFlow) {
        logisticsSnapshotSource = 'committed_tick';
    } else if (
        gameRules.enableCommerce === true
        && commerceForge?.resourceFlows
    ) {
        const openingMarkets: MarketStateMap = worldState
            ? ensureLivingWorldMarkets(commerceForge, worldState as any)
            : initializeMarketState(commerceForge);
        const preview = deriveEconomyLogisticsPreview({
            forge: commerceForge,
            definition: commerceForge.resourceFlows,
            markets: openingMarkets,
            worldTurn,
        });
        if (preview.ok) {
            logisticsFlow = preview.economyFlow;
            logisticsProcessing = preview.economyProcessing;
            logisticsWorldTurn = preview.worldTurn;
            logisticsSnapshotSource = 'derived_preview';
        }
    }
    const economyLogistics = {
        ...buildEconomyLogisticsViewModel({
        commerceEnabled: gameRules.enableCommerce === true,
        worldTurn: logisticsWorldTurn,
        commodities: commerceForge?.commodities,
        definition: commerceForge?.resourceFlows,
        flow: logisticsFlow,
        processing: logisticsProcessing,
        snapshotSource: logisticsSnapshotSource,
        }),
        // Transient Webview metadata only. The hash prevents a workspace path
        // from entering the payload or the localStorage key while still keeping
        // camera/layout preferences isolated by normalized workspace and world identity.
        scopeKey: deriveEconomyLogisticsScopeKey(wsPath, forge.meta.worldName, forge.meta.worldSeed),
    };

    // §D3: Domain Mode panel (F7 Audience / F8 Rivals / F9 Missions / F10 Battle all surface here).
    const domainState = gameRules.enableDomainMode === true && gameSnapshot
        ? readDomainFromGameState(gameSnapshot as unknown as Record<string, unknown>)
        : undefined;
    const domain = pickDomainForWebview(domainState);

    const guildState = gameRules.enableGuildMode === true && gameSnapshot
        ? readGuildFromGameState(gameSnapshot as unknown as Record<string, unknown>)
        : undefined;
    const guild = pickGuildForWebview(guildState);

    const campaignKitPayload = buildCampaignKitWebviewPayload(
        currentLocationId ?? null,
        worldTurn ?? 0,
        worldState?.questHooks
    );

    // World Observatory (§4): only compute when the feature is on — buildChronicleForWorkspace
    // re-reads state_journal.ndjson, so gate it to avoid extra I/O on every worldView push.
    const worldObservatoryEnabled = gameRules.enableWorldObservatory === true;
    const MAX_OBSERVATORY_CHRONICLE_EVENTS = 30;
    const observatoryChronicle = worldObservatoryEnabled && wsPath
        ? buildChronicleForWorkspace(wsPath)
            .flatMap((chapter) => chapter.events)
            .slice(-MAX_OBSERVATORY_CHRONICLE_EVENTS)
        : [];

    const artTargets: StructureArtTarget[] = [];
    if (settlementState && displaySettlementLocationId) artTargets.push(buildStructureArtTarget(
        'fixed:' + displaySettlementLocationId, settlementState, settlementLayout));
    const garageForArt = buildVehicleGarageWebviewPayload(actualCurrentLocationId ?? worldBlock?.currentLocationId);
    for (const vehicle of garageForArt?.vehicles || []) {
        const link = loadVehicleState()?.vehicles.find(v => v.id === vehicle.id)?.mobileBase?.settlementId;
        const resolved = wsPath && link ? resolveMobileBaseSettlementDocuments({ workspaceRoot: wsPath, activeMobileBaseSettlementId: link }) : undefined;
        artTargets.push(buildStructureArtTarget('vehicle:' + vehicle.id,
            resolved?.ok ? resolved.state : undefined, resolved?.ok ? resolved.layout : undefined, vehicle));
    }
    let navigation: ReturnType<typeof buildNavigationView> = null;
    if (wsPath && forge.geography.waterways) {
        try { navigation = buildNavigationView(wsPath, forge, fog.discoveredRegionIds); }
        catch (e) { void panel.webview.postMessage({ type: 'waterNavigationResult', ok: false, error: String(e) }); }
    }
    panel.webview.postMessage({
        type: 'worldView',
        navigation,
        enabled: true,
        structureArtTargets: wsPath ? registerStructureArtTargets(wsPath, cartographyWorldKey(forge), artTargets) : [],
        worldPacing: simEnabled ? projectWorldPacing(forge, worldState, fog.discoveredRegionIds) : null,
        worldName: forge.meta.worldName,
        theme: forge.meta.theme ?? '',
        overmapThemeKey,
        worldMap,
        cartographyImage,
        cartographyWorldKey: cartographyWorldKey(forge),
        cartographyAssetError: mapAssetError,
        cartographyMarker: {
            mode: mapAsset?.marker?.mode || 'standard',
            image: mapAsset?.marker?.image && wsPath
                ? safeImageUri(cartographyAssetPath(wsPath, { ...mapAsset, file: mapAsset.marker.image })) || null : null,
        },
        cartographyAsset: mapAsset ? { worldKey: mapAsset.worldKey, imageKey: mapAsset.imageKey, revision: mapAsset.revision,
            overlay: { ...mapAsset.overlay,
                pins: Object.fromEntries(Object.entries(mapAsset.overlay.pins).filter(([id]) => cartographyPins.some(p => p.locationId === id))),
                regions: Object.fromEntries(Object.entries(mapAsset.overlay.regions).filter(([id]) => cartographyRegionLabels.some(r => r.regionId === id))) } } : null,
        cartographySource: illustratedExists ? 'illustrated' : layoutExists ? 'layout' : null,
        cartographyPins,
        cartographyRegionLabels,
        cartographyRouteEdges,
        cartographyHasImage: Boolean(cartographyImage),
        fog,
        fogRegionLayout,
        locationPinCatalog,
        regionMapFeedback,
        highlightRegionIds: [...highlightRegionIds],
        tileOvermap,
        worldTerrain: buildWorldTerrainView(forge, tileOvermap, fog),
        worldStyleTheme: resolveDioramaThemeFromOvermap(overmapThemeKey, forge.meta.theme),
        mapOverlay,
        enableSettlementMode: gameRules.enableSettlementMode === true,
        settlementView: sanitizeSettlementViewForWebview(settlementView),
        enableSettlementDiorama: townView || settlementDioramaEnabled(gameRules),
        townView: town?.status ?? null,
        settlementDiorama: settlementDiorama ?? null,
        settlementExpansionPreviews: sanitizeSettlementExpansionPreviewsForWebview(settlementExpansionPreviews),
        settlementDisplayContext,

        factions,
        factionStates: factionStates ?? null,
        regionStates: regionStates ?? null,
        globalEvents: globalEvents ?? [],
        recentChanges: activeChanges,
        questHooks: worldState?.questHooks ?? [],
        livingWorldMarkets,
        livingWorldDecisionSurface,
        economyLogistics,
        playerCommerce,
        worldTurn: worldTurn ?? null,
        simEnabled,
        enableCommerce: gameRules.enableCommerce === true,
        enableCommerceUi: gameRules.enableCommerceUi === true,
        playerRoles: ['merchant', 'adventurer', 'retainer', 'smith', 'ruler'],
        enableFactionReputation: gameRules.enableFactionReputation === true,
        currentLocationId: currentLocationId ?? null,
        locationCount: forge.geography.locations.length,
        regionCount: forge.geography.regions.length,
        locationImages,
        npcsAtLocation,
        npcWhereabouts,
        npcBonds,
        playerBonds,
        npcTtsCatalog,
        ttsExternalEnabled,
        ttsLocalAvailable,
        ttsExternalProvider,
        npcVoiceCount,
        enableDomainMode: gameRules.enableDomainMode === true,
        enableDomainAudience: gameRules.enableDomainAudience === true,
        enableDomainRivals: gameRules.enableDomainRivals === true,
        enableDomainMissions: gameRules.enableDomainMissions === true,
        enableMassBattle: gameRules.enableMassBattle === true,
        domain: domain ?? null,
        enableGuildMode: gameRules.enableGuildMode === true,
        enableGuildRequests: gameRules.enableGuildRequests === true,
        enableGuildParties: gameRules.enableGuildParties === true,
        guild: guild ?? null,
        enableCampaignKit: campaignKitPayload.enabled,
        campaignKit: campaignKitPayload.campaignKit ?? null,
        campaignDiscoveries: campaignKitPayload.discoveries ?? null,
        campaignJobBoard: campaignKitPayload.jobBoard ?? null,
        campaignResources: campaignKitPayload.resources ?? null,
        mapItems: listActiveMapItems(worldBlock).map((item) => ({
            id: item.id,
            name: item.name,
            kind: item.kind,
            consumable: item.consumable === true,
        })),
        enableWorldObservatory: worldObservatoryEnabled,
        marketPriceHistory: worldObservatoryEnabled ? (worldState?.marketPriceHistory ?? null) : null,
        chronicle: observatoryChronicle,
        excludedEventIds: gameRules.excludedEventIds ?? [],
        enableVehicleSystem: gameRules.enableVehicleSystem === true,
        vehicleGarage: buildVehicleGarageWebviewPayload(actualCurrentLocationId ?? worldBlock?.currentLocationId),
        enableMobileBaseSystem: mobileBaseSystemEnabled(gameRules),
        mobileBasePanel: buildMobileBasePanelWebviewPayload(actualCurrentLocationId ?? worldBlock?.currentLocationId),
        mobileBaseInterior: buildMobileBaseInteriorWebviewPayload(preferredSettlementLayerId, dioramaTheme) ?? null,
    });
}
