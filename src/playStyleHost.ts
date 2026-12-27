import * as fs from 'fs';
import { getGameRulesPath, loadGameRules, saveGameRules } from './gameRules';
import { newAdventureRules, shownPlayStyle, type ChosenPlayStyle } from './gameRulesCore';
import { getGameEntryHistory } from './gameStateSync';
import { fightAtHandNow } from './techniquesHost';
import { getWorkspacePath } from './workspacePaths';

/** While blows are exchanged, or until the story has taken up how they ended, the way to play stays as it is. */
export function playStyleHeld(next: unknown, battleRunning: boolean): boolean {
    const rules = loadGameRules();
    return next !== (rules.playStyle ?? 'unset') && next !== shownPlayStyle(rules) && (battleRunning || fightAtHandNow());
}

/** Rules written before there was a choice: that adventure goes on as it did until its player chooses. */
function rulesFromBefore(): boolean {
    const file = getGameRulesPath();
    if (!file || !fs.existsSync(file)) return false;
    try { return !('playStyle' in JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { return true; }
}

/** `shown`: the choice was on screen when the player went on. `touched`: the player picked it. */
export interface PlayStyleChoice { shown: boolean; touched: boolean }

/** What was chosen on the start screen, recorded as the adventure begins. A story under way changes only when its player picked a way and
 *  went on from there; a choice nobody saw only fills a gap. False when a fight holds it. */
export function beginWithPlayStyle(style: ChosenPlayStyle, { shown, touched }: PlayStyleChoice, battleRunning: boolean): boolean {
    if (!getWorkspacePath()) return true;
    if (getGameEntryHistory().length > 0) { if (!shown || !touched) return true; }
    else if (!shown && !touched && ((loadGameRules().playStyle ?? 'unset') !== 'unset' || rulesFromBefore())) return true;
    if (playStyleHeld(style, battleRunning)) return false;
    saveGameRules(newAdventureRules(style));
    return true;
}
