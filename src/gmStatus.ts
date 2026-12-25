import * as vscode from 'vscode';
import { countsAgainstConnection, type GmFailure, type GmFailureKind, type GmLastTurn } from './gmStatusCore';

const LAST_KEY = 'gm.lastTurn';
let memento: vscode.Memento | undefined;
let last: GmLastTurn | undefined;
let waiting: GmFailure | undefined;
let recent: GmFailureKind | undefined;

export function initializeGmStatus(store: vscode.Memento): void {
    memento = store;
    last = store.get<GmLastTurn>(LAST_KEY);
}
export const lastGmTurn = (): GmLastTurn | undefined => last;

export function noteGmFailure(kind: GmFailureKind, detail?: string): void {
    waiting = { kind, ...(detail ? { detail } : {}) };
    recent = kind;
}
export function clearGmFailure(): void { waiting = undefined; recent = undefined; }
/** A failure was noted, but no gmEnd has carried it to the page yet. */
export const gmFailureWaiting = (): boolean => waiting !== undefined;

/** The body of a gmEnd message. A failed one carries the reason noted since the last. */
export function turnEnd(success: boolean): { success: boolean; failure?: GmFailure } {
    const failure = waiting;
    waiting = undefined;
    return { success, ...(!success && failure ? { failure } : {}) };
}

export function recordGmTurn(provider: string, ok: boolean): void {
    if (!ok && !countsAgainstConnection(recent)) { return; }
    last = { provider, ok };
    void memento?.update(LAST_KEY, last);
}
