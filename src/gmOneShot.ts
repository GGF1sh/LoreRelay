import { getGmProvider } from './workspacePaths';
import { generateText } from './llmClient';
import { runConnectedGmChat } from './gmConnectionHost';
import { isConnectedGm } from './gmStatusCore';
import { noteGmFailure } from './gmStatus';
import { currentGmStatus } from './gmChooser';

export const LANGUAGE_NAMES = { ja: 'Japanese', en: 'English', 'zh-CN': 'Simplified Chinese', 'zh-TW': 'Traditional Chinese' };

/** The other GMs only take whole turns. */
export function canAskGmOnce(): boolean {
    const provider = getGmProvider();
    return isConnectedGm(provider) || provider === 'ollama' || provider === 'koboldcpp' || provider === 'openrouter';
}

/** One question to the chosen GM outside the story. Undefined when it cannot answer; the reason is noted. */
export async function askGmOnce(systemPrompt: string, userPrompt: string): Promise<string | undefined> {
    const provider = getGmProvider();
    if (isConnectedGm(provider)) {
        const answer = await runConnectedGmChat(`${systemPrompt}\n\n${userPrompt}`, provider);
        return answer.ok ? answer.text : undefined;
    }
    if (provider === 'ollama' || provider === 'koboldcpp' || provider === 'openrouter') {
        const reply = await generateText(systemPrompt, userPrompt, { temperature: 0.7, maxTokens: 800 });
        if (!reply) { noteGmFailure('unknown'); return undefined; }
        return reply;
    }
    noteGmFailure(currentGmStatus().state === 'unset' ? 'unset' : 'cannot');
    return undefined;
}
