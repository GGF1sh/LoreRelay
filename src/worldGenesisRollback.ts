import * as fs from 'fs';
import * as path from 'path';

/** Snapshot only files written by world adoption, including their backup slots. */
export function captureWorldGenesisRollback(workspace: string): () => void {
    return captureRollback(workspace, ['world_forge.json', 'npc_registry.json', 'world_state.json', 'game_rules.json'], 'World adoption');
}

/** Keeps the files and their backup slots as they are now. The function returned puts all of them back, or throws naming those it could not.
 *  With `rescueFolder`, what was there is also written to that folder first, for the player to find should putting back fail. */
export function captureRollback(workspace: string, files: string[], label: string, rescueFolder?: string): () => void {
    const snapshot = files.flatMap(name => [name, `${name}.bak`]).map(name => {
        const target = path.join(workspace, name);
        return { target, bytes: fs.existsSync(target) ? fs.readFileSync(target) : undefined };
    });
    // Folders the new files will bring with them.
    const folders = new Set<string>();
    for (const { target } of snapshot) for (let dir = path.dirname(target); dir.length > workspace.length && !fs.existsSync(dir); dir = path.dirname(dir)) folders.add(dir);
    if (rescueFolder) {
        fs.mkdirSync(rescueFolder, { recursive: true });
        for (const { target, bytes } of snapshot) {
            if (!bytes) continue;
            const copy = path.join(rescueFolder, path.relative(workspace, target));
            fs.mkdirSync(path.dirname(copy), { recursive: true });
            fs.writeFileSync(copy, bytes);
        }
    }
    return () => {
        const failures: string[] = [];
        for (const { target, bytes } of snapshot) {
            try {
                const current = fs.existsSync(target) ? fs.readFileSync(target) : undefined;
                // A read-only file that never changed does not need rewriting.
                if (bytes === undefined && current === undefined || bytes && current?.equals(bytes)) continue;
                if (bytes === undefined) fs.unlinkSync(target);
                else fs.writeFileSync(target, bytes);
            } catch (error) { failures.push(`${path.basename(target)}: ${String(error)}`); }
        }
        for (const dir of [...folders].sort((a, b) => b.length - a.length)) try { fs.rmdirSync(dir); } catch { /* not made, or in use */ }
        if (failures.length) throw new Error(`${label} rollback failed: ${failures.join('; ')}`);
    };
}
