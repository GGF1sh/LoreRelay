/** While a connected GM writes, its reply is refused if the saved story changed under it. So changes wait, or are turned down. */

let current: symbol | undefined;
let later: (() => void)[] = [];
let tell: (waiting: boolean) => void = () => undefined;

export const replyWaiting = (): boolean => current !== undefined;
export function onReplyWait(listener: (waiting: boolean) => void): void { tell = listener; }

/** Starts a wait. The function that ends it may come late or twice: it never ends the wait of another turn. */
export function beginReplyWait(): () => void {
    const own = Symbol('reply');
    current = own;
    notify();
    return () => { if (current === own) endReplyWait(); };
}

/** Ends whatever wait there is: the reply came, failed, ran out of time or was canceled. */
export function endReplyWait(): void {
    if (!current) return;
    current = undefined;
    const ready = later; later = [];
    for (const write of ready) attempt(write);
    notify();
}

/** For what is saved without the player, such as a finished picture: now, or as soon as the reply is in. */
export function whenReplyIsIn(write: () => void): void {
    if (current) later.push(write); else write();
}

function notify(): void { attempt(() => tell(replyWaiting())); }
function attempt(run: () => void): void {
    try { run(); } catch (error) { console.error('[replyWait]', error); }
}

/** What the page can ask for that rewrites the files the reply is checked against, or breaks the wait off. Everything else that
 *  does so already answers "busy" through the mutation gate, such as undo, checkpoints, world lines, techniques and keepsakes. */
const LOSES_THE_REPLY = new Set([
    'editEntry', 'toggleExcludeEntry', 'updateSummary',
    'updateGameRules', 'newAdventurePlayStyle', 'excludeEvent', 'genesisApplyProfile',
    'acceptQuest', 'acceptCampaignJob', 'livingWorldDirectTrade', 'livingWorldMarketDebug', 'livingWorldSetPlayerRole',
    'observerWorldTick', 'bulkAdvanceWorldSim', 'retryFailedTransactions', 'setNpcPortrait', 'requestNpcPortraitLink',
    'generateWorldForge', 'applyWorldGenesis', 'loadScenario', 'loadBundledScenario',
    'startParlor', 'startInWorld', 'switchExperienceProfile', 'promoteParlor',
]);
export const losesTheReply = (type: unknown): boolean => replyWaiting() && typeof type === 'string' && LOSES_THE_REPLY.has(type);
