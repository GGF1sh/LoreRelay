import * as fs from 'fs';
import { getGameRulesPath, loadGameRules, saveGameRules } from './gameRules';
import { newAdventureRules, shownPlayStyle, type ChosenPlayStyle, type GameRules } from './gameRulesCore';
import { keepLiftedStats, readHeroStats, statsInPlay } from './heroStatsCore';
import { getGameEntryHistory } from './gameStateSync';
import { fightAtHandNow } from './techniquesHost';
import { getWorkspacePath } from './workspacePaths';

/** While blows are exchanged, or until the story has taken up how they ended, the way to play stays as it is. */
export function playStyleHeld(next: unknown, battleRunning: boolean): boolean {
    const rules = loadGameRules();
    return next !== (rules.playStyle ?? 'unset') && next !== shownPlayStyle(rules) && (battleRunning || fightAtHandNow());
}

/** The protagonist's stats stay as they are just as long. */
export function heroStatsHeld(next: GameRules['heroStats']): boolean {
    const { heroStats, techniqueLimitsOff } = loadGameRules(), now = (s: GameRules['heroStats']) => JSON.stringify(statsInPlay(s, techniqueLimitsOff === true));
    return now(next) !== now(heroStats) && fightAtHandNow();
}

/** The stats as they are to be saved: what was set beyond the limits is kept while the limits are on. */
export function heroStatsToSave(next: GameRules['heroStats']): GameRules['heroStats'] {
    const { heroStats, techniqueLimitsOff } = loadGameRules(), read = readHeroStats(next);
    return read && techniqueLimitsOff !== true ? { base: keepLiftedStats(heroStats, read.base) } : next;
}

/** Rules written before there was a choice: that adventure goes on as it did until its player chooses. */
function rulesFromBefore(): boolean {
    const file = getGameRulesPath();
    if (!file || !fs.existsSync(file)) return false;
    try { return !('playStyle' in JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { return true; }
}

/** `shown`: the choice was on screen when the player went on. `touched`: the player picked it. */
export interface PlayStyleChoice { shown: boolean; touched: boolean; /** The stats set beside it, for 'stats'. */ stats?: unknown }

/** What was chosen on the start screen, recorded as the adventure begins. A story under way changes only when its player picked a way and
 *  went on from there; a choice nobody saw only fills a gap. False when a fight holds it. */
export function beginWithPlayStyle(style: ChosenPlayStyle, { shown, touched, stats }: PlayStyleChoice, battleRunning: boolean): boolean {
    if (!getWorkspacePath()) return true;
    const underWay = getGameEntryHistory().length > 0;
    if (underWay) { if (!shown || !touched) return true; }
    else if (!shown && !touched && ((loadGameRules().playStyle ?? 'unset') !== 'unset' || rulesFromBefore())) return true;
    if (playStyleHeld(style, battleRunning)) return false;
    const { heroStats, ...rules } = newAdventureRules(style, stats);
    // The protagonist of a story under way keeps the stats, unless new ones were just set.
    if (!underWay) saveGameRules({ ...rules, heroStats });
    else if (style !== 'stats' || stats === undefined) saveGameRules(rules);
    else if (heroStatsHeld(heroStats)) return false;
    else saveGameRules({ ...rules, heroStats: heroStatsToSave(heroStats) });
    return true;
}
