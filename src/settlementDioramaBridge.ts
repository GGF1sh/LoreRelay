// Settlement Mode M5: host bridge from sanitized settlementView → diorama snapshot (no GM prompt).

import {
    buildSettlementDioramaSnapshot,
    type SettlementDioramaSnapshot,
    type SettlementDioramaTheme,
} from './settlementDioramaCore';
import type { SettlementViewSnapshot } from './settlementViewCore';
import type { SettlementSurroundings } from './settlementLandCore';
import type { OvermapThemeKey } from './tileOvermapCore';

export type SettlementDioramaRuleFlags = {
    enableSettlementMode?: boolean;
    enableSettlementDiorama?: boolean;
};

export function settlementDioramaEnabled(rules: SettlementDioramaRuleFlags | undefined): boolean {
    return rules?.enableSettlementMode === true && rules?.enableSettlementDiorama === true;
}

const OVERMAP_TO_DIORAMA_THEME: Partial<Record<OvermapThemeKey, SettlementDioramaTheme>> = {
    postapoc: 'postapoc',
    fantasy: 'fantasy',
    scifi: 'scifi',
    horror: 'horror',
    oriental: 'eastern',
    steampunk: 'industrial',
    cyberpunk: 'cyberpunk',
    zombie: 'zombie',
    modern: 'default',
};

const CHINESE_THEME_WORDS = ['wuxia', 'xianxia', 'chinese', 'china', '中華', '中华', '武侠', '武俠', '仙侠', '仙俠'];
// 'edo' is intentionally absent: it matches unrelated words such as 'freedom'.
const JAPANESE_THEME_WORDS = ['samurai', 'sengoku', 'japan', '和風', '戦国', '江戸'];
const GOTHIC_THEME_WORDS = ['dark-fantasy', 'dark fantasy', 'gothic', 'ダークファンタジー', 'ゴシック', '黑暗奇幻'];

function themeHasWord(theme: string | undefined, words: readonly string[]): boolean {
    if (!theme) { return false; }
    const raw = theme.toLowerCase();
    return words.some((word) => raw.includes(word.toLowerCase()));
}

export function resolveDioramaThemeFromOvermap(
    overmapThemeKey: OvermapThemeKey | undefined,
    worldTheme?: string,
): SettlementDioramaTheme {
    if (!overmapThemeKey) { return 'default'; }
    if (overmapThemeKey === 'oriental' || overmapThemeKey === 'fantasy') {
        if (themeHasWord(worldTheme, CHINESE_THEME_WORDS)) { return 'chinese'; }
        if (themeHasWord(worldTheme, JAPANESE_THEME_WORDS)) { return 'eastern'; }
        if (overmapThemeKey === 'fantasy' && themeHasWord(worldTheme, GOTHIC_THEME_WORDS)) { return 'gothic'; }
    }
    return OVERMAP_TO_DIORAMA_THEME[overmapThemeKey] ?? 'default';
}

export function buildWorkspaceSettlementDiorama(
    view: SettlementViewSnapshot | undefined,
    rules: SettlementDioramaRuleFlags | undefined,
    options?: { theme?: SettlementDioramaTheme; includeLabels?: boolean; includeTown?: boolean; surroundings?: SettlementSurroundings }
): SettlementDioramaSnapshot | undefined {
    if (!settlementDioramaEnabled(rules) || !view) {
        return undefined;
    }
    return buildSettlementDioramaSnapshot({
        view,
        options: {
            theme: options?.theme,
            includeLabels: options?.includeLabels ?? true,
            includeTown: options?.includeTown === true,
            surroundings: options?.surroundings,
        },
    });
}