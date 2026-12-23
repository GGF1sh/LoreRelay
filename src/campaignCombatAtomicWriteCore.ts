/** Pure FS atomic JSON write (no vscode). */
import * as fs from 'fs';
import * as path from 'path';

export const RENAME_RETRY_ATTEMPTS = 5;
export const RENAME_RETRY_BASE_MS = 12;

export function renameWithRetrySync(tmp: string, filePath: string): void {
    let lastError: unknown;
    for (let attempt = 0; attempt < RENAME_RETRY_ATTEMPTS; attempt++) {
        try {
            fs.renameSync(tmp, filePath);
            return;
        } catch (e) {
            lastError = e;
            if (attempt + 1 >= RENAME_RETRY_ATTEMPTS) {
                break;
            }
            const deadline = Date.now() + RENAME_RETRY_BASE_MS * (attempt + 1);
            while (Date.now() < deadline) {
                // brief spin for Windows EPERM / transient locks
            }
        }
    }
    try {
        if (fs.existsSync(tmp)) {
            fs.unlinkSync(tmp);
        }
    } catch {
        // ignore cleanup failure
    }
    throw lastError;
}

export function writeJsonAtomicNoVscode(filePath: string, data: unknown): void {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    renameWithRetrySync(tmp, filePath);
}
