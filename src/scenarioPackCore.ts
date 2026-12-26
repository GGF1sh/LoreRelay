// Pure helpers for bundled scenario packs (no vscode dependency).

import * as fs from 'fs';
import * as path from 'path';

/** Bundled sample packs shipped inside the extension (sample-scenarios/). */
export const BUNDLED_SAMPLE_IDS = [
    'harbor-mist',
    'lost-catacombs',
    'neon-rain',
    'debug-sandbox',
    'trade-routes',
    'scrapbound-settlement',
] as const;
export type BundledSampleId = (typeof BUNDLED_SAMPLE_IDS)[number];

export const OPTIONAL_PACK_FILES = [
    'world_forge.json',
    'world_state.json',
    'npc_registry.json',
    'world_map.layout.png',
    'game_rules.json',
    'campaign_kit.json',
    'discoveries.json',
] as const;

/** Place names for a sample map in other languages: { "en": { "worldName": "…", "<id>": { "name": "…", "description": "…" } } }. */
export const FORGE_NAMES_FILE = 'world_forge.names.json';

/** The sample's map with its names in one language. Unknown ids and languages leave it as written. */
export function localizeSampleForge(forge: unknown, names: unknown, locale: string): unknown {
    const words = isPlainObject(names) ? names[locale] : undefined;
    if (!isPlainObject(forge) || !isPlainObject(words)) { return forge; }
    const rename = (row: unknown): unknown => {
        const word = isPlainObject(row) && typeof row.id === 'string' ? words[row.id] : undefined;
        if (!isPlainObject(row) || !isPlainObject(word)) { return row; }
        return {
            ...row,
            ...(typeof word.name === 'string' ? { name: word.name } : {}),
            ...(typeof word.description === 'string' ? { description: word.description } : {}),
        };
    };
    const list = (rows: unknown): unknown => (Array.isArray(rows) ? rows.map(rename) : rows);
    const geography = isPlainObject(forge.geography) ? forge.geography : {};
    return {
        ...forge,
        meta: { ...(isPlainObject(forge.meta) ? forge.meta : {}), ...(typeof words.worldName === 'string' ? { worldName: words.worldName } : {}) },
        geography: { ...geography, regions: list(geography.regions), locations: list(geography.locations) },
        factions: list(forge.factions),
    };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function cloneJsonValue<T>(value: T): T {
    if (Array.isArray(value)) {
        return value.map((entry) => cloneJsonValue(entry)) as T;
    }
    if (isPlainObject(value)) {
        const out: Record<string, unknown> = {};
        for (const [key, entry] of Object.entries(value)) {
            if (key !== '__proto__') { out[key] = cloneJsonValue(entry); }
        }
        return out as T;
    }
    return value;
}

type WordFields = { readonly [field: string]: true | 'texts' | WordFields };

/** Everything a language overlay may word. Ids, numbers, flags, tags and rules stay as the base has them. */
const SCENARIO_WORDS: WordFields = {
    meta: { title: true, description: true },
    setup: {
        world: true, protagonist: true, tone: true, theme: true, rules: true,
        playerCharacter: {
            name: true, description: true, personality: true, scenario: true, arrivalReason: true,
            equipment: 'texts',
        },
    },
    director: {
        act: true, chapter: true, scene: true, objective: true,
        successConditions: true, failConditions: true, optionalEncounters: true,
    },
    opening: { narrative: true, summary: true, options: true, status: 'texts' },
};

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);

/** Words may replace words of the same shape, or fill in a field the base leaves out. */
function wordScenarioRecord(
    base: Record<string, unknown>,
    overlay: Record<string, unknown>,
    fields: WordFields | 'texts'
): Record<string, unknown> {
    const out: Record<string, unknown> = { ...base };
    for (const [key, value] of Object.entries(overlay)) {
        if (key === '__proto__') { continue; }
        const field = fields === 'texts' ? true : Object.prototype.hasOwnProperty.call(fields, key) ? fields[key] : undefined;
        const prev = Object.prototype.hasOwnProperty.call(out, key) ? out[key] : undefined;
        if (!field) { continue; }
        if (field !== true) {
            if (isPlainObject(value) && (prev === undefined || isPlainObject(prev))) {
                out[key] = wordScenarioRecord(prev ?? {}, value, field);
            }
        } else if (isText(value) && (prev === undefined || typeof prev === 'string')) {
            out[key] = value;
        } else if (isTextList(value) && (prev === undefined || (isTextList(prev) && prev.length === value.length))) {
            out[key] = [...value];
        }
    }
    return out;
}

/**
 * Apply an optional locale overlay embedded inside scenario.json.
 * The returned document is safe to write back as the workspace-local canonical copy.
 */
export function applyScenarioLocaleOverlay(
    scenario: Record<string, unknown>,
    locale: string
): Record<string, unknown> {
    const localized = cloneJsonValue(scenario);
    const localeTable = isPlainObject(localized.locales)
        ? localized.locales as Record<string, unknown>
        : undefined;
    delete localized.locales;
    if (!localeTable) {
        return localized;
    }

    const key = String(locale || '').trim();
    const overlay = isPlainObject(localeTable[key]) ? localeTable[key] as Record<string, unknown> : undefined;
    if (!overlay) {
        return localized;
    }
    return wordScenarioRecord(localized, overlay, SCENARIO_WORDS);
}

/** Resolve a bundled sample directory (dev checkout or packaged extension root). */
export function resolveBundledSampleDir(sampleId: string, extRoot?: string): string | undefined {
    if (!BUNDLED_SAMPLE_IDS.includes(sampleId as BundledSampleId)) {
        return undefined;
    }
    const candidates = [
        extRoot ? path.join(extRoot, 'sample-scenarios', sampleId) : undefined,
        path.join(__dirname, '..', 'sample-scenarios', sampleId),
        path.join('C:', 'AI', 'text-adventure-vsce', 'sample-scenarios', sampleId),
    ].filter((p): p is string => Boolean(p));
    for (const dir of candidates) {
        if (fs.existsSync(path.join(dir, 'scenario.json'))) {
            return dir;
        }
    }
    return undefined;
}
