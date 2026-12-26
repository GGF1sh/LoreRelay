import { getConfiguredLocale } from './i18n';
import { getTriggeredLoreLabels } from './gmPromptBuilder';
import type { CharacterProfile } from './types/Character';
import type { ParlorSession } from './parlorSessionCore';
import {
    assembleParlorUserPrompt,
    buildParlorPromptParts,
} from './parlorPromptBuilderCore';
import { loadLorebookForUi } from './lorebookLoader';
import { loadPlayerPersona } from './persona';
import { buildParlorPersonaContext } from './personaCore';
import { cardBookEntries, cardCharName, playerWord, type CardNames } from './characterCardCore';
import { selectLorebookEntries } from './lorebookMatcher';

function loreLabelsToSnippets(labels: string[]): string[] {
    const book = loadLorebookForUi(true);
    const byLabel = new Map<string, string>();
    for (const entry of book.entries) {
        if (entry.label && entry.content) {
            byLabel.set(entry.label, entry.content);
            if (entry.pinned) byLabel.set(`📌 ${entry.label}`, entry.content);
        }
    }
    return labels.map((label) => byLabel.get(label) || label).filter(Boolean);
}

export function buildParlorUserPrompt(
    character: CharacterProfile,
    session: ParlorSession,
    userMessage: string,
    maxPromptChars?: number
): string {
    const locale = getConfiguredLocale();
    // The last few lines count too: the subject is often named only once.
    const recent = session.messages.slice(-4).map((message) => message.content).join('\n');
    const hint = `${userMessage}\n${character.name}\n${recent}`;
    const loreLabels = getTriggeredLoreLabels(hint, 5, false);
    const persona = loadPlayerPersona();
    const names: CardNames = { char: cardCharName(character), user: persona.name || playerWord(locale) };
    // What the card itself says comes before the general lorebook.
    const loreSnippets = [
        ...selectLorebookEntries(cardBookEntries(character, names), hint, 8).map((entry) => entry.content ?? ''),
        ...loreLabelsToSnippets(loreLabels),
    ];
    const personaContext = buildParlorPersonaContext(persona, locale);
    const parts = buildParlorPromptParts({
        locale,
        character,
        session,
        userMessage,
        personaContext,
        loreSnippets,
        names,
        maxPromptChars,
    });
    return assembleParlorUserPrompt(parts, locale, maxPromptChars);
}
