// Pure game_rules normalization (no vscode/fs). Shared by load, save, and tests.

import { CHARACTER_ID_PATTERN } from './characterId';
import { readHeroStats, readStatValues, type HeroStats } from './heroStatsCore';
import { normalizeWorldPacing, type WorldPacingSettings } from './worldPacingCore';
import {
    INITIATIVE_LEVELS,
    normalizeControlFields,
    type ControlChoice,
    type ControlPreset,
    type InitiativeLevel,
    type StyleDensity,
    type StylePace,
    type StyleRatio,
    type StyleScale,
    type StyleSwitch,
} from './protagonistControlCore';

export type AiParticipationPolicy = 'always' | 'onDemand' | 'simulationOnly';
export type MerchantTravelMode = 'instant_free' | 'world_time';

/**
 * Absolute economy scarcity scale (market recovery / shock / resting price).
 * Missing/invalid → normal. Legacy 'easy'/'harsh' are accepted on input and
 * canonicalized to 'plentiful'/'scarce'.
 */
export type EconomyProfile = 'abundant' | 'plentiful' | 'normal' | 'scarce' | 'barren';

/** How fights are played. 'unset' (also when absent): an adventure from before the choice, which goes by its single settings. */
export type PlayStyle = 'unset' | ChosenPlayStyle;
/** 'stats' is 'techniques' with the protagonist's four stats. */
export type ChosenPlayStyle = 'story' | 'techniques' | 'stats';

export interface GameRules {
    /** Lies over the settings for fights, HP and MP without changing them, so going back finds them as they were. */
    playStyle?: PlayStyle;
    /** Set by the player alone. Kept while another way to play is chosen. All ordinary when absent. */
    heroStats?: HeroStats;
    narrativeMemoryMode?: 'auto' | 'review';
    /** Off when absent, so older adventures keep their prompts. */
    npcInitiative?: InitiativeLevel;
    /** Days are counted, word travels and places change while away. Off when absent. */
    worldMovesOn?: boolean;
    /** The GM points out objects worth keeping. The player can always keep one by hand. Off when absent. */
    keepsakeOffers?: boolean;
    /** Draw the town the player is in (and discovered ones) from the world map. Display, plus one line for the GM. */
    enableTownView?: boolean;
    /** The GM reports what people are to each other, for the relationship chart. Off when absent. */
    tieReports?: boolean;
    /** Fights inside the conversation: the program decides each turn, the GM tells it. */
    talkFights?: boolean;
    /** Techniques may be made beyond the usual limits. */
    techniqueLimitsOff?: boolean;
    protagonistControl?: ControlPreset;
    controlDialogue?: ControlChoice;
    controlThought?: ControlChoice;
    controlBody?: ControlChoice;
    controlDaily?: ControlChoice;
    controlRomance?: ControlChoice;
    controlDecision?: ControlChoice;
    narrativeLength?: StyleScale;
    narrativeDialogue?: StyleRatio;
    narrativeDensity?: StyleDensity;
    narrativePace?: StylePace;
    narrativeRepetition?: StyleSwitch;
    narrativeChoices?: StyleSwitch;
    narrativeChapterSummary?: StyleSwitch;
    enableRpgMechanics: boolean;
    defaultMaxHp: number;
    defaultMaxMp: number;
    diceDifficulty: string;
    skillCommentary?: boolean;
    backgroundSimulation?: boolean;
    autoLorebookGrowth?: boolean;
    enableNpcRegistry?: boolean;
    enableWorldForge?: boolean;
    enableEmergentSimulation?: boolean;
    simIntervalTurns?: number;
    enableFactionReputation?: boolean;
    enableTravelEncounters?: boolean;
    travelEncounterDensity?: 'low' | 'medium' | 'high';
    /** World-wide default economy scarcity tier. Default normal preserves legacy numbers. */
    economyProfile?: EconomyProfile;
    worldPacing?: WorldPacingSettings;
    /**
     * Per-resource-category (commodity role) tier overrides, e.g.
     * { "staple": "barren", "material": "abundant" } for a mineral-rich but
     * food-poor world. Keys are category/role strings; values are tier names.
     */
    economyResourceProfiles?: Record<string, EconomyProfile>;
    /**
     * Per-commodity-id tier overrides — the hook for custom world resources
     * (e.g. { "sakuradite": "abundant" }). Most specific; wins over category
     * and global.
     */
    economyCommodityProfiles?: Record<string, EconomyProfile>;
    /**
     * Optional fine-tune multipliers keyed by commodity id or category. Scales a
     * tier's deviation from normal (1 = as-is, >1 = more extreme, 0 = normal).
     * Clamped to [0, 3].
     */
    economyResourceModifiers?: Record<string, number>;
    enableCommerce?: boolean;
    enableCommerceUi?: boolean;
    /**
     * Story-declared combat (`turn_result.encounterOps`). When off, encounter ops
     * are ignored entirely, so a GM that emits them cannot start a battle.
     */
    enableStoryCombat?: boolean;
    /** Missing or invalid values preserve legacy zero-time, zero-cost market travel. */
    merchantTravelMode?: MerchantTravelMode;
    playerRole?: 'merchant' | 'adventurer' | 'retainer' | 'smith' | 'ruler';
    enableNpcAgency?: boolean;
    enableNpcRelationships?: boolean;
    maxNamedNpcCount?: number;
    maxMemoriesPerNpc?: number;
    enableDomainMode?: boolean;
    domainMonthDays?: number;
    domainMonthlyActions?: number;
    enableDomainAudience?: boolean;
    domainAudienceSize?: number;
    enableDomainRivals?: boolean;
    domainRivalRegionId?: string;
    enableDomainMissions?: boolean;
    domainMaxActiveMissions?: number;
    enableMassBattle?: boolean;
    enableGuildMode?: boolean;
    enableGuildRequests?: boolean;
    enableGuildParties?: boolean;
    enableRivalGuild?: boolean;
    guildWeeklyActions?: number;
    guildBoardSize?: number;
    guildMaxActiveQuests?: number;
    enableCampaignKit?: boolean;
    campaignKitId?: string;
    enableWorldObservatory?: boolean;
    enableSettlementMode?: boolean;
    enableSettlementDiorama?: boolean;
    enableVehicleSystem?: boolean;
    enableMobileBaseSystem?: boolean;
    aiParticipationPolicy?: AiParticipationPolicy;
    excludedEventIds?: string[];
}

export const DEFAULT_GAME_RULES: GameRules = {
    playStyle: 'unset',
    narrativeMemoryMode: 'auto',
    npcInitiative: 'off',
    worldMovesOn: false,
    keepsakeOffers: false,
    enableTownView: true,
    tieReports: false,
    talkFights: false,
    techniqueLimitsOff: false,
    protagonistControl: 'legacy',
    controlDialogue: 'inherit',
    controlThought: 'inherit',
    controlBody: 'inherit',
    controlDaily: 'inherit',
    controlRomance: 'inherit',
    controlDecision: 'inherit',
    narrativeLength: 'inherit',
    narrativeDialogue: 'inherit',
    narrativeDensity: 'inherit',
    narrativePace: 'inherit',
    narrativeRepetition: 'inherit',
    narrativeChoices: 'inherit',
    narrativeChapterSummary: 'inherit',
    enableRpgMechanics: true,
    defaultMaxHp: 100,
    defaultMaxMp: 50,
    diceDifficulty: 'Normal',
    skillCommentary: false,
    backgroundSimulation: false,
    autoLorebookGrowth: false,
    enableNpcRegistry: false,
    enableWorldForge: false,
    enableEmergentSimulation: false,
    simIntervalTurns: 5,
    enableFactionReputation: false,
    enableTravelEncounters: false,
    travelEncounterDensity: 'medium',
    economyProfile: 'normal',
    worldPacing: normalizeWorldPacing({}),
    enableCommerce: false,
    enableCommerceUi: false,
    enableStoryCombat: false,
    merchantTravelMode: 'instant_free',
    playerRole: 'merchant',
    enableNpcAgency: false,
    enableNpcRelationships: false,
    maxNamedNpcCount: 10,
    maxMemoriesPerNpc: 10,
    enableDomainMode: false,
    domainMonthDays: 30,
    domainMonthlyActions: 2,
    enableDomainAudience: false,
    domainAudienceSize: 3,
    enableDomainRivals: false,
    enableDomainMissions: false,
    domainMaxActiveMissions: 2,
    enableMassBattle: false,
    enableGuildMode: false,
    enableGuildRequests: false,
    enableGuildParties: false,
    enableRivalGuild: false,
    guildWeeklyActions: 2,
    guildBoardSize: 3,
    guildMaxActiveQuests: 2,
    enableCampaignKit: false,
    campaignKitId: '',
    enableWorldObservatory: false,
    enableSettlementMode: false,
    enableSettlementDiorama: false,
    enableVehicleSystem: false,
    enableMobileBaseSystem: false,
    aiParticipationPolicy: 'always',
};

const VALID_DICE = new Set(['Easy', 'Normal', 'Hard']);
const VALID_ROLES = new Set(['merchant', 'adventurer', 'retainer', 'smith', 'ruler']);
const VALID_DENSITIES = new Set(['low', 'medium', 'high']);
const VALID_ECONOMY_PROFILES = new Set<EconomyProfile>([
    'abundant', 'plentiful', 'normal', 'scarce', 'barren',
]);
/** Legacy pacing names accepted on input, canonicalized onto the 5-tier scale. */
const LEGACY_ECONOMY_PROFILE_ALIASES: Record<string, EconomyProfile> = {
    easy: 'plentiful',
    harsh: 'scarce',
};

/** Coerce a raw value to a valid tier, or undefined if it isn't one. */
function coerceEconomyTier(raw: unknown): EconomyProfile | undefined {
    if (typeof raw !== 'string') { return undefined; }
    if (VALID_ECONOMY_PROFILES.has(raw as EconomyProfile)) { return raw as EconomyProfile; }
    return LEGACY_ECONOMY_PROFILE_ALIASES[raw];
}

/** Normalize a { key: tier } map: drop invalid tiers/keys, cap entry count. */
function normalizeTierMap(raw: unknown, maxEntries = 100): Record<string, EconomyProfile> | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return undefined; }
    const out: Record<string, EconomyProfile> = {};
    let count = 0;
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (count >= maxEntries) { break; }
        const k = key.trim();
        if (!k) { continue; }
        const tier = coerceEconomyTier(value);
        if (!tier) { continue; }
        out[k] = tier;
        count++;
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** Normalize a { key: multiplier } map: keep finite numbers clamped to [0, 3]. */
function normalizeModifierMap(raw: unknown, maxEntries = 100): Record<string, number> | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return undefined; }
    const out: Record<string, number> = {};
    let count = 0;
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (count >= maxEntries) { break; }
        const k = key.trim();
        if (!k || typeof value !== 'number' || !Number.isFinite(value)) { continue; }
        out[k] = Math.max(0, Math.min(3, value));
        count++;
    }
    return Object.keys(out).length > 0 ? out : undefined;
}
const VALID_AI_PARTICIPATION_POLICIES = new Set<AiParticipationPolicy>(['always', 'onDemand', 'simulationOnly']);
const VALID_MERCHANT_TRAVEL_MODES = new Set<MerchantTravelMode>(['instant_free', 'world_time']);

/** Normalize a travel-mode boundary without enabling timed travel implicitly. */
export function normalizeMerchantTravelMode(raw: unknown): MerchantTravelMode {
    return VALID_MERCHANT_TRAVEL_MODES.has(raw as MerchantTravelMode)
        ? raw as MerchantTravelMode
        : 'instant_free';
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) { return fallback; }
    return Math.max(min, Math.min(max, Math.floor(value)));
}

function asBool(value: unknown, fallback: boolean): boolean {
    return typeof value === 'boolean' ? value : fallback;
}

function asOptionalBool(value: unknown, fallback: boolean | undefined): boolean | undefined {
    return typeof value === 'boolean' ? value : fallback;
}

function asTrimmedString(value: unknown, maxLen: number, fallback: string): string {
    if (typeof value !== 'string') { return fallback; }
    const t = value.trim();
    return t ? t.slice(0, maxLen) : fallback;
}

function asCampaignKitId(value: unknown, fallback: string): string {
    if (typeof value !== 'string') { return fallback; }
    const kitId = value.trim();
    if (!kitId) { return ''; }
    return /^[a-zA-Z0-9_-]{1,64}$/.test(kitId) ? kitId : fallback;
}

function asDomainRivalRegionId(value: unknown, fallback: string | undefined): string | undefined {
    if (typeof value !== 'string' || !CHARACTER_ID_PATTERN.test(value)) { return fallback; }
    return value;
}

export function normalizeGuildRuleFlags(rules: GameRules): GameRules {
    if (rules.enableGuildMode === true) {
        return rules;
    }
    return {
        ...rules,
        enableGuildRequests: false,
        enableGuildParties: false,
        enableRivalGuild: false,
    };
}

/**
 * Normalize raw/partial game_rules into a full GameRules object.
 * Invalid fields fall back to `base` (default: DEFAULT_GAME_RULES).
 */
export function normalizeGameRules(raw: unknown, base: GameRules = DEFAULT_GAME_RULES): GameRules {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw)
        ? raw as Record<string, unknown>
        : {};

    const diceRaw = typeof src.diceDifficulty === 'string' ? src.diceDifficulty.trim() : base.diceDifficulty;
    const diceDifficulty = VALID_DICE.has(diceRaw) ? diceRaw : base.diceDifficulty;

    const densityRaw = src.travelEncounterDensity;
    const travelEncounterDensity = VALID_DENSITIES.has(densityRaw as string)
        ? densityRaw as GameRules['travelEncounterDensity']
        : base.travelEncounterDensity;

    const economyProfile = coerceEconomyTier(src.economyProfile) ?? base.economyProfile;
    const economyResourceProfiles = normalizeTierMap(src.economyResourceProfiles)
        ?? base.economyResourceProfiles;
    const economyCommodityProfiles = normalizeTierMap(src.economyCommodityProfiles)
        ?? base.economyCommodityProfiles;
    const economyResourceModifiers = normalizeModifierMap(src.economyResourceModifiers)
        ?? base.economyResourceModifiers;

    const roleRaw = src.playerRole;
    const playerRole = VALID_ROLES.has(roleRaw as string)
        ? roleRaw as GameRules['playerRole']
        : base.playerRole;

    const aiParticipationPolicyRaw = src.aiParticipationPolicy;
    const aiParticipationPolicy = VALID_AI_PARTICIPATION_POLICIES.has(aiParticipationPolicyRaw as AiParticipationPolicy)
        ? aiParticipationPolicyRaw as AiParticipationPolicy
        : base.aiParticipationPolicy;

    // `raw` is also used as a partial save patch. An omitted field preserves an
    // already-explicit base mode, while absent/invalid loaded files remain legacy.
    const merchantTravelMode = Object.prototype.hasOwnProperty.call(src, 'merchantTravelMode')
        ? normalizeMerchantTravelMode(src.merchantTravelMode)
        : normalizeMerchantTravelMode(base.merchantTravelMode);

    let excludedEventIds = base.excludedEventIds;
    if (Array.isArray(src.excludedEventIds)) {
        excludedEventIds = src.excludedEventIds
            .filter((id) => typeof id === 'string')
            .map((id) => id.trim())
            .filter((id) => id.length > 0)
            .slice(0, 200);
    }

    const heroStats = readHeroStats(src.heroStats) ?? base.heroStats;
    const normalized: GameRules = {
        playStyle: PLAY_STYLES.find((style) => style === src.playStyle) ?? base.playStyle ?? 'unset',
        ...(heroStats ? { heroStats } : {}),
        narrativeMemoryMode: src.narrativeMemoryMode === 'review' || src.narrativeMemoryMode === 'auto'
            ? src.narrativeMemoryMode : base.narrativeMemoryMode ?? 'auto',
        npcInitiative: INITIATIVE_LEVELS.find((level) => level === src.npcInitiative) ?? base.npcInitiative ?? 'off',
        worldMovesOn: asBool(src.worldMovesOn, base.worldMovesOn ?? false),
        keepsakeOffers: asBool(src.keepsakeOffers, base.keepsakeOffers ?? false),
        enableTownView: asBool(src.enableTownView, base.enableTownView ?? true),
        tieReports: asBool(src.tieReports, base.tieReports ?? false),
        talkFights: asBool(src.talkFights, base.talkFights ?? false),
        techniqueLimitsOff: asBool(src.techniqueLimitsOff, base.techniqueLimitsOff ?? false),
        ...normalizeControlFields(src, base),
        enableRpgMechanics: asBool(src.enableRpgMechanics, base.enableRpgMechanics),
        defaultMaxHp: clampInt(src.defaultMaxHp, 1, 99999, base.defaultMaxHp),
        defaultMaxMp: clampInt(src.defaultMaxMp, 1, 99999, base.defaultMaxMp),
        diceDifficulty,
        skillCommentary: asOptionalBool(src.skillCommentary, base.skillCommentary),
        backgroundSimulation: asOptionalBool(src.backgroundSimulation, base.backgroundSimulation),
        autoLorebookGrowth: asOptionalBool(src.autoLorebookGrowth, base.autoLorebookGrowth),
        enableNpcRegistry: asOptionalBool(src.enableNpcRegistry, base.enableNpcRegistry),
        enableWorldForge: asOptionalBool(src.enableWorldForge, base.enableWorldForge),
        enableEmergentSimulation: asOptionalBool(src.enableEmergentSimulation, base.enableEmergentSimulation),
        simIntervalTurns: clampInt(src.simIntervalTurns, 1, 50, base.simIntervalTurns ?? 5),
        enableFactionReputation: asOptionalBool(src.enableFactionReputation, base.enableFactionReputation),
        enableTravelEncounters: asOptionalBool(src.enableTravelEncounters, base.enableTravelEncounters),
        travelEncounterDensity,
        economyProfile,
        worldPacing: normalizeWorldPacing(src.worldPacing, base.worldPacing),
        economyResourceProfiles,
        economyCommodityProfiles,
        economyResourceModifiers,
        enableCommerce: asOptionalBool(src.enableCommerce, base.enableCommerce),
        enableCommerceUi: asOptionalBool(src.enableCommerceUi, base.enableCommerceUi),
        enableStoryCombat: asOptionalBool(src.enableStoryCombat, base.enableStoryCombat),
        merchantTravelMode,
        playerRole,
        enableNpcAgency: asOptionalBool(src.enableNpcAgency, base.enableNpcAgency),
        enableNpcRelationships: asOptionalBool(src.enableNpcRelationships, base.enableNpcRelationships),
        maxNamedNpcCount: clampInt(src.maxNamedNpcCount, 1, 5000, base.maxNamedNpcCount ?? 10),
        maxMemoriesPerNpc: clampInt(src.maxMemoriesPerNpc, 1, 5000, base.maxMemoriesPerNpc ?? 10),
        enableDomainMode: asOptionalBool(src.enableDomainMode, base.enableDomainMode),
        domainMonthDays: clampInt(src.domainMonthDays, 1, 100, base.domainMonthDays ?? 30),
        domainMonthlyActions: clampInt(src.domainMonthlyActions, 1, 4, base.domainMonthlyActions ?? 2),
        enableDomainAudience: asOptionalBool(src.enableDomainAudience, base.enableDomainAudience),
        domainAudienceSize: clampInt(src.domainAudienceSize, 1, 4, base.domainAudienceSize ?? 3),
        enableDomainRivals: asOptionalBool(src.enableDomainRivals, base.enableDomainRivals),
        domainRivalRegionId: asDomainRivalRegionId(src.domainRivalRegionId, base.domainRivalRegionId),
        enableDomainMissions: asOptionalBool(src.enableDomainMissions, base.enableDomainMissions),
        domainMaxActiveMissions: clampInt(src.domainMaxActiveMissions, 1, 3, base.domainMaxActiveMissions ?? 2),
        enableMassBattle: asOptionalBool(src.enableMassBattle, base.enableMassBattle),
        enableGuildMode: asOptionalBool(src.enableGuildMode, base.enableGuildMode),
        enableGuildRequests: asOptionalBool(src.enableGuildRequests, base.enableGuildRequests),
        enableGuildParties: asOptionalBool(src.enableGuildParties, base.enableGuildParties),
        enableRivalGuild: asOptionalBool(src.enableRivalGuild, base.enableRivalGuild),
        guildWeeklyActions: clampInt(src.guildWeeklyActions, 1, 4, base.guildWeeklyActions ?? 2),
        guildBoardSize: clampInt(src.guildBoardSize, 1, 4, base.guildBoardSize ?? 3),
        guildMaxActiveQuests: clampInt(src.guildMaxActiveQuests, 1, 3, base.guildMaxActiveQuests ?? 2),
        enableCampaignKit: asOptionalBool(src.enableCampaignKit, base.enableCampaignKit),
        campaignKitId: asCampaignKitId(src.campaignKitId, base.campaignKitId ?? ''),
        enableWorldObservatory: asOptionalBool(src.enableWorldObservatory, base.enableWorldObservatory),
        enableSettlementMode: asOptionalBool(src.enableSettlementMode, base.enableSettlementMode),
        enableSettlementDiorama: asOptionalBool(src.enableSettlementDiorama, base.enableSettlementDiorama),
        enableVehicleSystem: asOptionalBool(src.enableVehicleSystem, base.enableVehicleSystem),
        enableMobileBaseSystem: asOptionalBool(src.enableMobileBaseSystem, base.enableMobileBaseSystem),
        aiParticipationPolicy,
        excludedEventIds,
    };

    return normalizeGuildRuleFlags(normalized);
}

const PLAY_STYLES: readonly PlayStyle[] = ['unset', 'story', 'techniques', 'stats'];
export const asChosenPlayStyle = (raw: unknown): ChosenPlayStyle => raw === 'story' || raw === 'stats' ? raw : 'techniques';

/** The rules as they work. The saved ones keep what was set for each switch. */
export function rulesInPlay(rules: GameRules): GameRules {
    if (rules.playStyle === 'story') return { ...rules, talkFights: false, enableRpgMechanics: false, enableStoryCombat: false };
    return rules.playStyle === 'techniques' || rules.playStyle === 'stats' ? { ...rules, talkFights: true } : rules;
}

/** The way to play to show: the one chosen, else the one the single settings amount to, else none. */
export function shownPlayStyle(rules: GameRules): PlayStyle {
    if (rules.playStyle && rules.playStyle !== 'unset') return rules.playStyle;
    if (rules.enableStoryCombat) return 'unset';
    return rules.talkFights ? 'techniques' : rules.enableRpgMechanics ? 'unset' : 'story';
}

/** What a new adventure starts with, whatever the folder held before: its protagonist is a new one, too. */
export const newAdventureRules = (style: ChosenPlayStyle, stats?: unknown): Partial<GameRules> => ({ playStyle: style, talkFights: true, heroStats: { base: readStatValues(style === 'stats' ? stats : undefined) } });

export type EventKind = 'domain' | 'guild' | 'audience';

export function toExcludedEventId(kind: EventKind, id: string): string {
    return `${kind}:${id}`;
}

export function isExcludedEvent(exclusions: ReadonlySet<string>, kind: EventKind, id: string): boolean {
    return exclusions.has(toExcludedEventId(kind, id));
}

export function toExclusionSet(rules?: GameRules): ReadonlySet<string> {
    return new Set(rules?.excludedEventIds ?? []);
}

export function setEventExcluded(rules: GameRules, eventId: string, excluded: boolean): GameRules {
    const list = Array.isArray(rules.excludedEventIds) ? rules.excludedEventIds : [];
    const set = new Set(list);
    if (excluded) {
        set.add(eventId);
    } else {
        set.delete(eventId);
    }
    const updatedList = Array.from(set).slice(-200);
    return { ...rules, excludedEventIds: updatedList.length > 0 ? updatedList : undefined };
}
