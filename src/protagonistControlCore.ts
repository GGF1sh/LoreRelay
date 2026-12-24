export const CONTROL_PRESETS = ['legacy', 'manual', 'standard', 'novel'] as const;
export const CONTROL_CHOICES = ['inherit', 'allow', 'forbid'] as const;
export const STYLE_SCALES = ['inherit', 'short', 'medium', 'long'] as const;
export const STYLE_RATIOS = ['inherit', 'low', 'medium', 'high'] as const;
export const STYLE_DENSITY = ['inherit', 'light', 'medium', 'dense'] as const;
export const STYLE_PACE = ['inherit', 'slow', 'steady', 'fast'] as const;
export const STYLE_SWITCH = ['inherit', 'on', 'off'] as const;

export type ControlPreset = typeof CONTROL_PRESETS[number];
export type ControlChoice = typeof CONTROL_CHOICES[number];
export type StyleScale = typeof STYLE_SCALES[number];
export type StyleRatio = typeof STYLE_RATIOS[number];
export type StyleDensity = typeof STYLE_DENSITY[number];
export type StylePace = typeof STYLE_PACE[number];
export type StyleSwitch = typeof STYLE_SWITCH[number];

export interface ProtagonistControlRules {
    protagonistControl?: unknown;
    controlDialogue?: unknown;
    controlThought?: unknown;
    controlBody?: unknown;
    controlDaily?: unknown;
    controlRomance?: unknown;
    controlDecision?: unknown;
    narrativeLength?: unknown;
    narrativeDialogue?: unknown;
    narrativeDensity?: unknown;
    narrativePace?: unknown;
    narrativeRepetition?: unknown;
    narrativeChoices?: unknown;
    narrativeChapterSummary?: unknown;
}

interface ControlFlags {
    dialogue: boolean;
    thought: boolean;
    body: boolean;
    daily: boolean;
    romance: boolean;
    decision: boolean;
}

export interface NormalizedControlFields {
    protagonistControl: ControlPreset;
    controlDialogue: ControlChoice;
    controlThought: ControlChoice;
    controlBody: ControlChoice;
    controlDaily: ControlChoice;
    controlRomance: ControlChoice;
    controlDecision: ControlChoice;
    narrativeLength: StyleScale;
    narrativeDialogue: StyleRatio;
    narrativeDensity: StyleDensity;
    narrativePace: StylePace;
    narrativeRepetition: StyleSwitch;
    narrativeChoices: StyleSwitch;
    narrativeChapterSummary: StyleSwitch;
}

/** How often people act first: letters and visits from others, short talk among companions. */
export const INITIATIVE_LEVELS = ['off', 'subtle', 'normal', 'frequent'] as const;
export type InitiativeLevel = typeof INITIATIVE_LEVELS[number];

const PRESET_FLAGS: Record<Exclude<ControlPreset, 'legacy'>, ControlFlags> = {
    manual: { dialogue: false, thought: false, body: false, daily: false, romance: false, decision: false },
    standard: { dialogue: false, thought: false, body: true, daily: true, romance: false, decision: false },
    novel: { dialogue: true, thought: true, body: true, daily: true, romance: false, decision: false },
};

const one = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(value as T) ? value as T : fallback;

export function normalizeControlFields(src: Record<string, unknown>, base: ProtagonistControlRules): NormalizedControlFields {
    const pick = <T extends string>(key: keyof ProtagonistControlRules, allowed: readonly T[], fallback: T): T =>
        one(Object.prototype.hasOwnProperty.call(src, key) ? src[key] : base[key], allowed, fallback);
    return {
        protagonistControl: pick('protagonistControl', CONTROL_PRESETS, 'legacy'),
        controlDialogue: pick('controlDialogue', CONTROL_CHOICES, 'inherit'),
        controlThought: pick('controlThought', CONTROL_CHOICES, 'inherit'),
        controlBody: pick('controlBody', CONTROL_CHOICES, 'inherit'),
        controlDaily: pick('controlDaily', CONTROL_CHOICES, 'inherit'),
        controlRomance: pick('controlRomance', CONTROL_CHOICES, 'inherit'),
        controlDecision: pick('controlDecision', CONTROL_CHOICES, 'inherit'),
        narrativeLength: pick('narrativeLength', STYLE_SCALES, 'inherit'),
        narrativeDialogue: pick('narrativeDialogue', STYLE_RATIOS, 'inherit'),
        narrativeDensity: pick('narrativeDensity', STYLE_DENSITY, 'inherit'),
        narrativePace: pick('narrativePace', STYLE_PACE, 'inherit'),
        narrativeRepetition: pick('narrativeRepetition', STYLE_SWITCH, 'inherit'),
        narrativeChoices: pick('narrativeChoices', STYLE_SWITCH, 'inherit'),
        narrativeChapterSummary: pick('narrativeChapterSummary', STYLE_SWITCH, 'inherit'),
    };
}

export function resolvedControl(rules: ProtagonistControlRules): { preset: ControlPreset } & ControlFlags {
    const preset = one(rules.protagonistControl, CONTROL_PRESETS, 'legacy');
    const flags: ControlFlags = preset === 'legacy'
        ? { dialogue: false, thought: false, body: false, daily: false, romance: false, decision: false }
        : { ...PRESET_FLAGS[preset] };
    const apply = (key: keyof ControlFlags, choice: unknown) => {
        const value = one(choice, CONTROL_CHOICES, 'inherit');
        if (value === 'allow') flags[key] = true;
        if (value === 'forbid') flags[key] = false;
    };
    apply('dialogue', rules.controlDialogue);
    apply('thought', rules.controlThought);
    apply('body', rules.controlBody);
    apply('daily', rules.controlDaily);
    apply('romance', rules.controlRomance);
    apply('decision', rules.controlDecision);
    return { preset, ...flags };
}

/** Empty for an old adventure that never chose a preset or a style. */
export function narrativeGuidance(rules: ProtagonistControlRules): string {
    const control = resolvedControl(rules);
    const lines: string[] = [];
    if (control.preset !== 'legacy') {
        const allow = (name: string, on: boolean) => `${name}: ${on ? 'may complete' : 'do not invent'}`;
        lines.push(`Protagonist control: ${[
            allow('dialogue', control.dialogue),
            allow('inner thought', control.thought),
            allow('light body reaction', control.body),
            allow('ordinary action', control.daily),
            allow('romance', control.romance),
            allow('important decision', control.decision),
        ].join('; ')}`);
        if (!control.dialogue) {
            lines.push('Do not write quoted lines for the protagonist beyond what the player entered; describe reactions of others and stop for the player.');
        }
        lines.push('Manual control describes only the stated act and unavoidable results. Standard control may add ordinary action and light body reaction. Novel control may also complete dialogue and inner thought.');
        lines.push('Trade, contracts, and promises keep the existing host settlement in every preset. Narration never grants money, items, trust, movement, or time.');
    }
    const stated = (value: unknown, allowed: readonly string[]) =>
        typeof value === 'string' && allowed.includes(value) && value !== 'inherit' ? value : undefined;
    const style = [
        ['length', stated(rules.narrativeLength, STYLE_SCALES)],
        ['dialogue ratio', stated(rules.narrativeDialogue, STYLE_RATIOS)],
        ['description density', stated(rules.narrativeDensity, STYLE_DENSITY)],
        ['pace', stated(rules.narrativePace, STYLE_PACE)],
        ['repetition suppression', stated(rules.narrativeRepetition, STYLE_SWITCH)],
        ['choices', stated(rules.narrativeChoices, STYLE_SWITCH)],
        ['chapter summary', stated(rules.narrativeChapterSummary, STYLE_SWITCH)],
    ].filter((pair): pair is [string, string] => typeof pair[1] === 'string');
    if (style.length) lines.push(`Narrative style: ${style.map(([name, value]) => `${name}=${value}`).join(', ')}.`);
    return lines.join('\n');
}

export interface ConsistencyWarning {
    id: string;
    evidence: string;
    choices: ['correct', 'register', 'ignore'];
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Direct attribution only. A name that is the tail of a longer name does not match. */
function directlyAttributedQuotes(narration: string, name: string): string[] {
    const token = escapeRegExp(name);
    const boundary = '(?<![\\p{L}\\p{N}ー々〆ヶ])';
    const patterns = [
        new RegExp(`${boundary}${token}は「([^」]{1,80})」`, 'gu'),
        new RegExp(`${boundary}${token}が「([^」]{1,80})」`, 'gu'),
        new RegExp(`${boundary}${token}「([^」]{1,80})」`, 'gu'),
        new RegExp(`「([^」]{1,80})」と${token}(?:は|が)`, 'gu'),
    ];
    const quotes: string[] = [];
    for (const pattern of patterns) {
        for (const match of narration.matchAll(pattern)) {
            if (match[1]) quotes.push(match[1]);
        }
    }
    return quotes;
}

export function findConsistencyWarnings(input: {
    narration: string;
    playerAction: string;
    rules: ProtagonistControlRules;
    corrections?: { id?: string; quote?: string; content?: string; approval?: string }[];
    entries?: { content?: string }[];
    /** Names of player-controlled party characters. Empty names are ignored. */
    protagonistNames?: readonly string[];
}): ConsistencyWarning[] {
    const narration = input.narration || '';
    const playerAction = input.playerAction || '';
    const warnings: ConsistencyWarning[] = [];
    const control = resolvedControl(input.rules);
    if (control.preset !== 'legacy' && !control.dialogue) {
        const names: string[] = [];
        const seen = new Set<string>();
        const pushName = (name: string) => {
            const trimmed = name.trim();
            if (!trimmed || seen.has(trimmed)) return;
            seen.add(trimmed);
            names.push(trimmed);
        };
        pushName('あなた');
        if (Array.isArray(input.protagonistNames)) {
            for (const name of input.protagonistNames) {
                if (typeof name === 'string') pushName(name);
            }
        }
        let invented: string | undefined;
        for (const name of names) {
            for (const quote of directlyAttributedQuotes(narration, name)) {
                if (!playerAction.includes(quote)) {
                    invented = quote;
                    break;
                }
            }
            if (invented) break;
        }
        if (invented) {
            warnings.push({
                id: 'control-dialogue',
                evidence: `主人公の台詞「${invented}」はプレイヤーの入力にありません。台詞の補完は許可されていません。`,
                choices: ['correct', 'register', 'ignore'],
            });
        }
    }
    const visible = (input.entries ?? []).map(entry => entry.content || '').join('\n');
    for (const correction of input.corrections ?? []) {
        const quote = (correction.quote || '').trim();
        if (correction.approval !== 'accepted' || quote.length < 4 || quote === correction.content) continue;
        if (!narration.includes(quote) || !visible.includes(quote)) continue;
        const id = typeof correction.id === 'string' ? correction.id.replace(/[^\w-]/g, '').slice(0, 40) : '';
        warnings.push({
            id: `correction-${id || 'visible'}`,
            evidence: id
                ? `保存済みの訂正 ${id} の引用が、新しい描写に再び出ています。`
                : '保存済みの訂正の引用が、新しい描写に再び出ています。',
            choices: ['correct', 'register', 'ignore'],
        });
    }
    return warnings;
}
