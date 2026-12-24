// Takes over, once, what the former Git Timeline kept: the end of each of its branches. Only reads from Git, and writes
// nothing into .git. No vscode.
import * as fs from 'fs';
import * as path from 'path';
import { spawn } from 'child_process';
import { STORY_PATHS, isStoryFile, messagesOf, type StoryFiles } from './worldLineStoreCore';

export interface GitStory { branch: string; main: boolean; files: StoryFiles }
const MAX_BRANCHES = 20;
const BRANCH = /^timeline\/[a-zA-Z0-9_.-]{1,120}$/;
/** Commits made before 1.93 held only some of the files, and these for certain. */
const COMPLETE = 'LoreRelay-Timeline: 2';
/** What they may lack without it having been absent. Without a past version the present one is used, as before. */
const MAY_LACK = ['state_journal.ndjson', 'sagas', 'vehicle_state.json', 'settlement_state.json', 'settlement_layout.json', 'discoveries.json', 'campaign_resources.json'];

/**
 * Chapters are made from the oldest messages. The first one that tells what this story still has in its log was written
 * later, and so were all after it. They leave the list.
 */
function dropLaterChapters(files: StoryFiles): void {
    try {
        const json = (name: string): any => JSON.parse(files.get(name)?.toString('utf8') ?? 'null');
        const index = json('sagas/index.json'), now = new Set(messagesOf(files).map(e => e.id));
        const later = (index?.chapters ?? []).findIndex((c: unknown) => {
            const told = json(`sagas/verbatim/${path.posix.basename(String(c))}.json`);
            return Array.isArray(told) && told.some(e => now.has(e?.id));
        });
        if (later >= 0) files.set('sagas/index.json', Buffer.from(JSON.stringify({ ...index, chapters: index.chapters.slice(0, later) }, null, 2)));
    } catch { files.delete('sagas/index.json'); }
}

function git(args: string[], cwd: string, input?: string): Promise<{ out: Buffer; ok: boolean }> {
    return new Promise((resolve) => {
        const child = spawn('git', ['--no-optional-locks', ...args], { cwd, shell: false }), chunks: Buffer[] = [];
        child.stdout.on('data', (d: Buffer) => chunks.push(d));
        child.stderr.resume();
        child.stdin.on('error', () => undefined);
        child.on('close', code => resolve({ out: Buffer.concat(chunks), ok: code === 0 }));
        child.on('error', () => resolve({ out: Buffer.alloc(0), ok: false }));
        child.stdin.end(input ?? '');
    });
}

async function filesOf(cwd: string, ref: string): Promise<StoryFiles | undefined> {
    const tree = await git(['ls-tree', '-r', '-z', ref, '--', ...STORY_PATHS], cwd);
    if (!tree.ok) return undefined;
    const wanted = tree.out.toString('utf8').split('\0').map(row => /^100\d{3} blob ([a-f0-9]{40,64})\t(.+)$/s.exec(row))
        .filter((m): m is RegExpExecArray => m !== null && isStoryFile(m[2])).map(m => ({ blob: m[1], name: m[2] }));
    if (!wanted.some(w => w.name === 'game_state.json')) return undefined;
    const { out, ok } = await git(['cat-file', '--batch'], cwd, wanted.map(w => w.blob + '\n').join(''));
    if (!ok) return undefined;
    const files: StoryFiles = new Map();
    let at = 0;
    for (const { name } of wanted) {
        const end = out.indexOf(10, at), size = Number(/ blob (\d+)$/.exec(out.toString('utf8', at, end))?.[1]);
        if (end < 0 || !Number.isInteger(size) || end + 1 + size > out.length) return undefined;
        files.set(name, Buffer.from(out.subarray(end + 1, end + 1 + size)));
        at = end + size + 2;
    }
    return files;
}

/** The ends of the branches other than the one checked out, whose story is the one in the folder. Undefined without a usable Git. */
export async function readGitTimeline(cwd: string, present: StoryFiles): Promise<{ onSideBranch: boolean; stories: GitStory[] } | undefined> {
    if (!fs.existsSync(path.join(cwd, '.git'))) return undefined;
    const refs = await git(['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads/timeline/', 'refs/heads/master', 'refs/heads/main'], cwd);
    if (!refs.ok) return undefined;
    const head = (await git(['rev-parse', '--abbrev-ref', 'HEAD'], cwd)).out.toString('utf8').trim();
    const names = refs.out.toString('utf8').split('\n').map(l => l.trim()).filter(n => n === 'master' || n === 'main' || BRANCH.test(n));
    // Without a side branch there never was a second story, and the folder may be under the player's own version control.
    if (!names.some(n => BRANCH.test(n))) return { onSideBranch: false, stories: [] };
    const stories: GitStory[] = [];
    for (const branch of names.filter(n => n !== head)) {
        const main = !BRANCH.test(branch);
        if (!main && stories.length >= MAX_BRANCHES) continue;
        if (main && (await git(['log', '-1', '-E', '--grep=^Turn [0-9]+$', '--format=%H', branch], cwd)).out.length === 0) continue;
        const files = await filesOf(cwd, 'refs/heads/' + branch);
        if (!files) continue;
        const complete = (await git(['log', '-1', '--format=%B', 'refs/heads/' + branch], cwd)).out.toString('utf8').split(/\r?\n/).includes(COMPLETE);
        if (!complete) {
            const had = files.has('sagas/index.json');
            for (const [name, data] of present) if (!files.has(name) && MAY_LACK.some(p => name === p || name.startsWith(p + '/'))) files.set(name, data);
            if (!had && files.has('sagas/index.json')) dropLaterChapters(files);
        }
        stories.push({ branch, main, files });
    }
    return { onSideBranch: BRANCH.test(head), stories };
}
