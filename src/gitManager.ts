import * as vscode from 'vscode';
import * as path from 'path';
import { PROFILE_MEMO_JOURNAL_FILE } from './profileMemoJournal';
import { spawn } from 'child_process';
import { getWorkspacePath, writeJsonAtomic } from './workspacePaths';
import {
    clearTurnResultRawHashAuthorityForEpochChange,
    getGameEntryHistory,
    replaceHistoryFromDisk,
    sendCurrentState,
} from './gameStateSync';
import { CHECKPOINT_MUTABLE_LEDGER_FILES } from './checkpointSnapshot';
import { resetGmBridgeSessions } from './gmBridgeRunner';
import { sendCheckpointList } from './checkpointHandlers';
import * as fs from 'fs';
import {
    clearCanonicalAcceptedTurnWitness,
    runAcceptedTurnTimelineRestoreTransaction,
} from './acceptedTurnReplayGuard';

function runGit(args: string[], cwd: string): Promise<{ stdout: string, stderr: string, code: number }> {
    return new Promise((resolve) => {
        const child = spawn('git', args, { cwd, shell: false });
        let stdout = '';
        let stderr = '';
        child.stdout?.setEncoding('utf8').on('data', d => stdout += d);
        child.stderr?.setEncoding('utf8').on('data', d => stderr += d);
        child.on('close', code => {
            resolve({ stdout, stderr, code: code ?? 1 });
        });
        child.on('error', err => {
            resolve({ stdout: '', stderr: err.message, code: 1 });
        });
    });
}

/** Workspace-appropriate defaults: excludes noise/regenerable files, keeps narrative + media so branches stay complete. */
const GITIGNORE_DEFAULT = [
    'node_modules/',
    '.env',
    '*.tmp',
    'game_state.invalid.latest.json',
    '.text-adventure/runtime/',
    '.vscode/'
].join('\n') + '\n';

// In-memory guard so we don't re-prompt on every turn within the same session
// after a decline; the persisted gitAutoCommitInterval=0 update (below) is
// what actually prevents ensureGitInit from being reached again.
let initConsentAsked = false;

async function ensureRuntimeAuthorityIgnored(cwd: string): Promise<boolean> {
    const ignorePath = path.join(cwd, '.gitignore');
    const ignoreLine = '.text-adventure/runtime/';
    if (!fs.existsSync(ignorePath)) {
        fs.writeFileSync(ignorePath, GITIGNORE_DEFAULT);
        return true;
    }
    const text = fs.readFileSync(ignorePath, 'utf-8');
    if (!text.split(/\r?\n/).includes(ignoreLine)) {
        fs.appendFileSync(ignorePath, `${text.endsWith('\n') ? '' : '\n'}${ignoreLine}\n`, 'utf-8');
    }
    return true;
}

async function hasTrackedRuntimeAuthority(cwd: string): Promise<boolean> {
    if (!fs.existsSync(path.join(cwd, '.git'))) {
        return false;
    }
    const tracked = await runGit(['ls-files', '--', '.text-adventure/runtime'], cwd);
    return tracked.stdout.trim().length > 0;
}

async function runTimelineGitRestore(
    cwd: string,
    reason: string,
    restoreMutation: () => Promise<void>
): Promise<boolean> {
    await ensureRuntimeAuthorityIgnored(cwd);
    if (await hasTrackedRuntimeAuthority(cwd)) {
        vscode.window.showErrorMessage('LoreRelay: Git Timeline has tracked replay runtime authority; refusing timeline mutation until repaired.');
        return false;
    }
    const result = await runAcceptedTurnTimelineRestoreTransaction(cwd, reason, async () => {
        clearTurnResultRawHashAuthorityForEpochChange();
        await restoreMutation();
        // Memory still holds the other timeline. Saved now, it would write that story into this one.
        replaceHistoryFromDisk();
        clearCanonicalAcceptedTurnWitness(cwd);
        return true;
    });
    if ('kind' in result) {
        vscode.window.showErrorMessage(`LoreRelay: ${result.reason ?? 'Replay timeline restore preparation failed.'}`);
        return false;
    }
    return true;
}

async function promptGitInitConsent(cwd: string): Promise<boolean> {
    const choice = await vscode.window.showWarningMessage(
        `LoreRelay: Enable Git Timeline for this workspace?\n\n${cwd}\n\nThis runs "git init" here (if not already a Git repo) and auto-commits your game state after each turn, so you can branch back to earlier moments in the story later. It only touches this workspace folder, not the LoreRelay extension itself. You can disable it anytime via the "textAdventure.gitAutoCommitInterval" setting (0 = off).`,
        { modal: true },
        'Enable Git Timeline',
        'Not Now'
    );
    return choice === 'Enable Git Timeline';
}

export async function ensureGitInit(): Promise<boolean> {
    const cwd = getWorkspacePath();
    if (!cwd) return false;

    const gitDir = path.join(cwd, '.git');
    if (fs.existsSync(gitDir)) {
        await ensureRuntimeAuthorityIgnored(cwd);
        return true;
    }

    if (initConsentAsked) {
        // Already asked (and declined) once this session; the config update
        // below should short-circuit callers before we get here again, but
        // avoid nagging if that update didn't stick for some reason.
        return false;
    }
    initConsentAsked = true;

    const consent = await promptGitInitConsent(cwd);
    if (!consent) {
        try {
            await vscode.workspace.getConfiguration('textAdventure')
                .update('gitAutoCommitInterval', 0, vscode.ConfigurationTarget.Workspace);
        } catch {
            // Best-effort; if it can't be persisted, initConsentAsked still
            // prevents re-prompting for the rest of this session.
        }
        return false;
    }

    const { code, stderr } = await runGit(['init'], cwd);
    if (code !== 0) {
        vscode.window.showErrorMessage(`LoreRelay: Git Timeline could not be enabled. Is Git installed? ${stderr.trim()}`);
    } else {
        // Nothing else is added here: the first turn commits the story files, the rest of the folder is the player's.
        await ensureRuntimeAuthorityIgnored(cwd);
        vscode.window.showInformationMessage(
            'LoreRelay: Git Timeline enabled for this workspace. Disable anytime via the "textAdventure.gitAutoCommitInterval" setting.'
        );
    }
    return code === 0;
}

/** What makes up a moment of the story. Everything else in the folder is left to the player. */
const timelinePaths = (): string[] => [
    'game_state.json',
    'game_history.json',
    'party.json',
    'characters',
    PROFILE_MEMO_JOURNAL_FILE,
    'dice_ledger.json',
    'world_forge.json',
    'state_journal.ndjson',
    'sagas',
    ...CHECKPOINT_MUTABLE_LEDGER_FILES,
];
/** What commits made before 1.93 held as well. One of these missing there means that it did not exist yet. */
const HELD_BEFORE_1_93 = ['characters', 'world_state.json', 'npc_registry.json'];
/** Written into every commit that holds all of timelinePaths(). Older commits held fewer files. */
const COMPLETE_TRAILER = 'LoreRelay-Timeline: 2';
const entryTrailer = (entryId: string) => `LoreRelay-Entry: ${entryId}`;

const listed = (output: string): string[] => output.split('\0').filter(Boolean);

type Reply = { id: string; content: string };

function latestGmTurn(): { index: number; id: string; reply: Reply } | undefined {
    const turns = getGameEntryHistory().filter(e => e.role === 'gm');
    const reply = turns[turns.length - 1];
    return reply ? { index: turns.length, id: reply.id, reply } : undefined;
}

export function latestGmTurnId(): string | undefined {
    return latestGmTurn()?.id;
}

/**
 * An accepted reply reaches the history a moment after the GM is done. Waits until it is there, so that the
 * commit holds the turn it is named after. Undefined = no new turn appeared.
 */
export async function waitForSavedTurn(previousId: string | undefined, tries = 20): Promise<{ index: number; id: string } | undefined> {
    for (let i = 0; i < tries; i++) {
        await sendCurrentState();
        const latest = latestGmTurn();
        if (latest && latest.id !== previousId) return latest;
        await new Promise(resolve => setTimeout(resolve, 150));
    }
    return undefined;
}

/** After an undo the next reply gets the same ID again, and a reply can be edited, so the text decides too. */
async function holdsReply(cwd: string, commit: string, reply: Reply, anyText = false): Promise<boolean> {
    const last = await lastGmEntryIn(cwd, commit);
    return last?.id === reply.id && (anyText || last.content === reply.content);
}

async function findEntryCommit(cwd: string, reply: Reply, anyText = false): Promise<string> {
    const entryId = reply.id;
    const log = await runGit(['log', '--fixed-strings', `--grep=${entryTrailer(entryId)}`, '--format=%H%x00%B%x01'], cwd);
    for (const row of log.stdout.split('\x01')) {
        const [hash, body = ''] = row.trim().split('\0');
        if (body.split(/\r?\n/).includes(entryTrailer(entryId)) && await holdsReply(cwd, hash, reply, anyText)) return hash;
    }
    return '';
}

/** Commits the story files as they are now. True also when there was nothing to commit. */
async function commitTimeline(cwd: string, subject: string, entryId?: string): Promise<boolean> {
    const paths = timelinePaths();
    const tracked = new Set(listed((await runGit(['ls-files', '-z', '--', ...paths], cwd)).stdout)
        .map(file => paths.find(p => file === p || file.startsWith(`${p}/`)) ?? file));
    const present = paths.filter(p => fs.existsSync(path.join(cwd, p)));
    // One ignored path would make "git add" refuse all of them.
    const ignored = new Set(present.length
        ? listed((await runGit(['check-ignore', '-z', '--', ...present], cwd)).stdout) : []);
    const files = [...new Set([...tracked, ...present.filter(p => !ignored.has(p))])];
    if (files.length === 0) return true;
    const added = await runGit(['add', '-A', '--', ...files], cwd);
    if (added.code !== 0) {
        console.error('[LoreRelay] Git Timeline could not add the story files:', added.stderr);
        return false;
    }
    const staged = await runGit(['diff', '--cached', '--quiet', '--', ...files], cwd);
    if (staged.code === 0 && !entryId) return true;
    const identity = (await runGit(['config', 'user.email'], cwd)).stdout.trim()
        ? [] : ['-c', 'user.name=LoreRelay', '-c', 'user.email=lorerelay@localhost'];
    const trailers = [COMPLETE_TRAILER, ...(entryId ? [entryTrailer(entryId)] : [])].join('\n');
    // --only: whatever else the player has staged stays staged and out of this commit.
    const { code, stderr } = staged.code === 0
        ? await runGit([...identity, 'commit', '--allow-empty', '--only', '-m', subject, '-m', trailers], cwd)
        : await runGit([...identity, 'commit', '-m', subject, '-m', trailers, '--only', '--', ...files], cwd);
    if (code !== 0) console.error('[LoreRelay] Git Timeline could not commit:', stderr);
    return code === 0;
}

export async function commitTurn(turnIndex: number, entryId?: string): Promise<boolean> {
    const cwd = getWorkspacePath();
    if (!cwd) return false;

    const ok = await ensureGitInit();
    if (!ok) return false;
    const reply = entryId ? getGameEntryHistory().find(e => e.id === entryId) : undefined;
    return commitTimeline(cwd, `Turn ${turnIndex}`, reply && !(await findEntryCommit(cwd, reply)) ? reply.id : undefined);
}

/** Changes made since the last turn belong to this timeline. They are kept here, not carried over or lost. */
async function saveBeforeLeaving(cwd: string): Promise<boolean> {
    const latest = latestGmTurn();
    const saved = latest && !(await findEntryCommit(cwd, latest.reply)) && await holdsReply(cwd, '', latest.reply)
        ? await commitTimeline(cwd, `Turn ${latest.index}`, latest.id)
        : await commitTimeline(cwd, 'Saved before changing timelines');
    if (!saved) {
        vscode.window.showErrorMessage('LoreRelay: Could not save the current timeline to Git, so it was not left.');
    }
    return saved;
}

/** Last GM entry of game_state.json in a commit, or on disk when commit is empty. */
async function lastGmEntryIn(cwd: string, commit: string): Promise<{ id: string; content: unknown } | undefined> {
    try {
        const raw = commit ? (await runGit(['show', `${commit}:./game_state.json`], cwd)).stdout
            : fs.readFileSync(path.join(cwd, 'game_state.json'), 'utf8');
        const entries: unknown = JSON.parse(raw).entries;
        const last = Array.isArray(entries) ? entries.filter(e => e?.role === 'gm').pop() : undefined;
        return typeof last?.id === 'string' ? { id: last.id, content: last.content } : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Commits made before 1.93 carry no entry ID, and their number can be one off or repeated after an undo.
 * They count only when the state inside ends with the turn that was asked for.
 */
async function findTurnCommit(cwd: string, reply: Reply, turnIndex: number, edited: boolean): Promise<string> {
    const exact = await findEntryCommit(cwd, reply) || (edited ? await findEntryCommit(cwd, reply, true) : '');
    if (exact) return exact;
    for (const index of [turnIndex, turnIndex - 1, turnIndex + 1]) {
        const log = await runGit(['log', '--grep', `^Turn ${index}$`, '--format=%H', '-n', '5'], cwd);
        for (const hash of log.stdout.split('\n').map(line => line.trim()).filter(Boolean)) {
            if (await holdsReply(cwd, hash, reply, edited)) return hash;
        }
    }
    return '';
}

/** Files a checkout of target would overwrite although Git has no copy of what is in them now. */
async function filesAtRisk(cwd: string, target: string): Promise<string[]> {
    const edited = new Set([
        ...listed((await runGit(['diff', '--name-only', '-z', '--relative', 'HEAD'], cwd)).stdout),
        ...listed((await runGit(['diff', '--cached', '--name-only', '-z', '--relative', 'HEAD'], cwd)).stdout),
    ]);
    const differing = listed((await runGit(['diff', '--name-only', '-z', '--relative', '--no-renames', 'HEAD', target], cwd)).stdout);
    const added = listed((await runGit(['diff', '--name-only', '-z', '--relative', '--no-renames', '--diff-filter=A', 'HEAD', target], cwd)).stdout);
    return [...new Set([...differing.filter(file => edited.has(file)), ...added.filter(file => fs.existsSync(path.join(cwd, file)))])];
}

/**
 * Chapters are made from the oldest entries. The first one that tells what is still in the history was written later,
 * and so were all after it. They leave the list, their files stay.
 */
function dropLaterChapters(cwd: string): void {
    try {
        const read = (file: string): unknown => JSON.parse(fs.readFileSync(path.join(cwd, file), 'utf8'));
        const ids = (entries: unknown): string[] => Array.isArray(entries) ? entries.map(e => e?.id).filter(id => typeof id === 'string') : [];
        const index = read('sagas/index.json') as { chapters?: string[] };
        const current = new Set(ids(read('game_history.json')));
        const later = (index.chapters ?? []).findIndex(chapter => {
            const log = `sagas/verbatim/${path.basename(chapter)}.json`;
            return fs.existsSync(path.join(cwd, log)) && ids(read(log)).some(id => current.has(id));
        });
        if (later >= 0) writeJsonAtomic(path.join(cwd, 'sagas/index.json'), { ...index, chapters: index.chapters!.slice(0, later) });
    } catch (error) {
        console.error('[LoreRelay] Later chapters were not taken off the list:', error);
    }
}

/** Saves the current timeline and moves to target. checkoutArgs = arguments of "git checkout". */
async function changeTimeline(cwd: string, reason: string, target: string, checkoutArgs: string[]): Promise<boolean> {
    if (!(await saveBeforeLeaving(cwd))) return false;
    // Checked before the replay epoch turns: a checkout that fails afterwards needs a manual repair.
    const risk = await filesAtRisk(cwd, target);
    if (risk.length > 0) {
        vscode.window.showWarningMessage(
            `LoreRelay: Changing timelines would overwrite files with changes that are not in Git: ${risk.slice(0, 5).join(', ')}. Commit or move them first.`
        );
        return false;
    }
    // Git's own answer to whether the checkout can work. -n changes nothing.
    await runGit(['update-index', '-q', '--refresh'], cwd);
    const possible = await runGit(['read-tree', '-n', '-u', '-m', 'HEAD', target], cwd);
    if (possible.code !== 0) {
        vscode.window.showWarningMessage(`LoreRelay: Git cannot change timelines now, nothing was changed. ${possible.stderr.trim().slice(0, 300)}`);
        return false;
    }
    const left = (await runGit(['rev-parse', 'HEAD'], cwd)).stdout.trim();
    const complete = (await runGit(['log', '-1', '--format=%B', target], cwd)).stdout.split(/\r?\n/).includes(COMPLETE_TRAILER);
    const changed = await runTimelineGitRestore(cwd, reason, async () => {
        const { code, stderr } = await runGit(['checkout', ...checkoutArgs], cwd);
        if (code !== 0) {
            throw new Error(`Failed to change timeline. ${stderr}`);
        }
        if (complete) return;
        // An older commit never held these files. Without a past version, the present one is kept, not removed.
        const missing = listed((await runGit(['diff', '--name-only', '-z', '--relative', '--no-renames', '--diff-filter=A', 'HEAD', left, '--',
            'state_journal.ndjson', 'sagas', ...CHECKPOINT_MUTABLE_LEDGER_FILES], cwd)).stdout)
            .filter(file => !HELD_BEFORE_1_93.some(held => file === held || file.startsWith(`${held}/`)));
        if (missing.length > 0) await runGit(['checkout', left, '--', ...missing], cwd);
        if (missing.includes('sagas/index.json')) dropLaterChapters(cwd);
    });
    if (!changed) return false;
    // A GM session that is continued, and the open screen, would go on with the other timeline.
    resetGmBridgeSessions();
    await sendCurrentState(0, true);
    sendCheckpointList();
    return true;
}

export async function branchFromTurn(turnId: string): Promise<boolean> {
    const cwd = getWorkspacePath();
    if (!cwd) return false;

    if (!fs.existsSync(path.join(cwd, '.git'))) {
        vscode.window.showWarningMessage(
            'LoreRelay: Git Timeline is not enabled for this workspace yet. Play a turn to be prompted to enable it, or check the "textAdventure.gitAutoCommitInterval" setting.'
        );
        return false;
    }

    const history = getGameEntryHistory();
    const entryIndex = history.findIndex(e => e.id === turnId);
    if (entryIndex === -1) {
        vscode.window.showErrorMessage(`LoreRelay: Cannot find turn with ID ${turnId}`);
        return false;
    }

    // The branch starts at the last GM reply up to this entry.
    const turns = history.slice(0, entryIndex + 1).filter(e => e.role === 'gm');
    const turnIndex = turns.length;
    const isLatest = turnIndex > 0 && turns[turnIndex - 1].id === latestGmTurn()?.id;
    if (isLatest && !(await saveBeforeLeaving(cwd))) return false;
    const hash = turnIndex > 0 ? await findTurnCommit(cwd, turns[turnIndex - 1], turnIndex, Boolean(turns[turnIndex - 1].editedAt)) : '';
    if (!hash) {
        vscode.window.showErrorMessage(`LoreRelay: Cannot find commit for Turn ${turnIndex}`);
        return false;
    }
    const branchName = `timeline/turn_${turnIndex}_${Date.now()}`;
    if (!(await changeTimeline(cwd, 'git-branch-from-turn', hash, ['-b', branchName, hash]))) {
        return false;
    }

    vscode.window.showInformationMessage(`LoreRelay: Branched to ${branchName} at Turn ${turnIndex}`);
    return true;
}

export interface GitTimelineBranch {
    name: string;
    isCurrent: boolean;
}

export interface GitTimelineStatus {
    enabled: boolean;
    currentBranch: string;
    branches: GitTimelineBranch[];
}

const MAX_TIMELINE_BRANCHES = 20;
/** Only branches created by branchFromTurn() are ever offered for switching. */
const TIMELINE_BRANCH_RE = /^timeline\/[a-zA-Z0-9_.-]{1,120}$/;

/** Read-only: current branch + recent timeline/* branches, for the Webview panel. */
export async function getGitTimelineStatus(): Promise<GitTimelineStatus> {
    const cwd = getWorkspacePath();
    if (!cwd || !fs.existsSync(path.join(cwd, '.git'))) {
        return { enabled: false, currentBranch: '', branches: [] };
    }

    const currentRes = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
    const currentBranch = currentRes.stdout.trim();

    const listRes = await runGit(
        ['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads/timeline/'],
        cwd
    );
    const branches: GitTimelineBranch[] = listRes.stdout
        .split('\n')
        .map(l => l.trim())
        .filter(name => TIMELINE_BRANCH_RE.test(name))
        .slice(0, MAX_TIMELINE_BRANCHES)
        .map(name => ({ name, isCurrent: name === currentBranch }));

    return { enabled: true, currentBranch, branches };
}

/**
 * Checks out an existing `timeline/*` branch. What changed since the last turn is saved on the
 * current branch first. Refuses to run if the target isn't a real, already-existing timeline branch.
 */
export async function switchToBranch(branchName: string): Promise<boolean> {
    if (!TIMELINE_BRANCH_RE.test(branchName)) {
        vscode.window.showErrorMessage('LoreRelay: Invalid branch name.');
        return false;
    }

    const cwd = getWorkspacePath();
    if (!cwd) return false;

    if (!fs.existsSync(path.join(cwd, '.git'))) {
        vscode.window.showWarningMessage('LoreRelay: Git Timeline is not enabled for this workspace.');
        return false;
    }

    const exists = await runGit(['rev-parse', '--verify', '--quiet', `refs/heads/${branchName}`], cwd);
    if (exists.code !== 0) {
        vscode.window.showErrorMessage(`LoreRelay: Branch "${branchName}" no longer exists.`);
        return false;
    }
    return changeTimeline(cwd, 'git-switch-timeline-branch', branchName, [branchName]);
}
