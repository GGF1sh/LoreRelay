export interface QuickstartIdea {
    theme: string; seed: string; characterName: string; characterDescription: string; scenarioTitle: string; scenarioObjective: string;
}

/** The GM's answer as an adventure, or undefined when any part of it is missing. */
export function readQuickstartReply(reply: string): QuickstartIdea | undefined {
    let data: Record<string, unknown>;
    try { data = JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)) as Record<string, unknown>; }
    catch { return undefined; }
    if (!data || typeof data !== 'object') { return undefined; }
    const text = (key: string) => (typeof data[key] === 'string' ? (data[key] as string).trim() : '');
    const idea = {
        theme: text('theme') || 'custom', seed: text('seed'), characterName: text('characterName'),
        characterDescription: text('characterDescription'), scenarioTitle: text('scenarioTitle'), scenarioObjective: text('scenarioObjective'),
    };
    return Object.values(idea).every(Boolean) ? idea : undefined;
}
