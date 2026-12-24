// Server code only: keeps what was loaded for a news edition (see
// news-schedule.ts) in memory, for every page and API route. Next bundles
// those separately, so a module variable or unstable_cache would give each
// its own copy, and each would read all the news feeds again.

interface Kept {
  editionId: string;
  value: Promise<unknown>;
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
 * the same copy, including visitors who arrive while it's loading. The next
 * visitor tries again if it failed, or after five minutes if `isComplete`
 * says something was missing.
 */
export function oncePerEdition<T>(
  name: string,
  load: (editionId: string) => Promise<T>,
  isComplete: (value: T) => boolean = () => true,
) {
  /** Whether it's loaded, or being loaded, for this edition */
  const has = (editionId: string): boolean => {
    const current = kept.get(name);
    return current?.editionId === editionId && Date.now() < current.retryAt;
  };

  const get = (editionId: string): Promise<T> => {
    if (has(editionId)) return kept.get(name)!.value as Promise<T>;
    const value = load(editionId);
    const entry: Kept = { editionId, value, retryAt: Infinity };
    kept.set(name, entry);
    value.then(
      result => { if (!isComplete(result)) entry.retryAt = Date.now() + RETRY_MS; },
      () => { entry.retryAt = 0; },
    );
    return value;
  };

  return { get, has };
}
