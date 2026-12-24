// Server code only: keeps what was loaded for a news edition (see
// news-schedule.ts) in memory, for every page and API route. Next bundles
// those separately, so a module variable or unstable_cache would give each
// its own copy, and each would read all the news feeds again.

interface Kept {
  editionId: string;
  loading: Promise<unknown>;
  loaded?: unknown;
  retryAt: number;
}

const runtime = globalThis as typeof globalThis & {
  w3DevelopsNewsEdition?: Map<string, Kept>;
};
const kept = runtime.w3DevelopsNewsEdition ??= new Map();

// As long as RETRY_SOON lets the CDN keep a response
const RETRY_MS = 5 * 60 * 1000;

/**
 * Loads something the first time an edition needs it, and gives everyone else
 * the same copy, including visitors who arrive while it's loading. If it
 * failed, or `isComplete` says something is missing, the next visitor tries
 * again. If it's still missing something then, that copy stays for five minutes.
 */
export function oncePerEdition<T>(
  name: string,
  load: (editionId: string) => Promise<T>,
  isComplete: (value: T) => boolean = () => true,
) {
  const current = (editionId: string): Kept | undefined => {
    const entry = kept.get(name);
    return entry?.editionId === editionId ? entry : undefined;
  };

  const get = (editionId: string): Promise<T> => {
    const existing = current(editionId);
    if (existing && Date.now() < existing.retryAt) return existing.loading as Promise<T>;

    const loading = load(editionId);
    const entry: Kept = { editionId, loading, retryAt: Infinity };
    kept.set(name, entry);
    loading.then(
      result => {
        entry.loaded = result;
        if (!isComplete(result)) entry.retryAt = existing ? Date.now() + RETRY_MS : 0;
      },
      () => { entry.retryAt = 0; },
    );
    return loading;
  };

  /** The edition's copy if it's loaded already; never starts loading it */
  const ifLoaded = (editionId: string) => current(editionId)?.loaded as T | undefined;

  return { get, ifLoaded };
}
