import * as vscode from 'vscode';
import * as path from 'path';
import { isFightScene } from './narrativeMemoryCore';
import { PROFILE_MEMO_JOURNAL_FILE } from './profileMemoJournal';
import { spawn } from 'child_process';
import { getWorkspacePath } from './workspacePaths';
import {
    getGameEntryHistory,
    sendCurrentState,
} from './gameStateSync';
import { CHECKPOINT_MUTABLE_LEDGER_FILES } from './checkpointSnapshot';
import * as fs from 'fs';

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
/** Written into every commit that holds all of timelinePaths(). Older commits held fewer files. */
const COMPLETE_TRAILER = 'LoreRelay-Timeline: 2';
const entryTrailer = (entryId: string) => `LoreRelay-Entry: ${entryId}`;

const listed = (output: string): string[] => output.split('\0').filter(Boolean);

type Reply = { id: string; content: string };

function latestGmTurn(): { index: number; id: string; reply: Reply } | undefined {
    const turns = getGameEntryHistory().filter(e => e.role === 'gm' && !isFightScene(e.id));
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
