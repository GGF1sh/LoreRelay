/** Calls that overlap share the run already in progress. The next call after it ends starts a new one. */
export function singleFlight<T>(run: () => Promise<T>): () => Promise<T> {
    let current: Promise<T> | undefined;
    return () => {
        if (!current) {
            current = run().finally(() => { current = undefined; });
        }
        return current;
    };
}
