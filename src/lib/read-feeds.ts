// Reads RSS feeds without using up the server's memory. The news page has
// almost 100 feeds, and reading them all at once took over 200 MB of the live
// server's 512, so it kept running out and restarting. This file imports
// nothing from the app, so the tests can load it.
import { setTimeout as delay } from 'node:timers/promises';
import Parser from 'rss-parser';

type ParsedFeed = Awaited<ReturnType<Parser['parseURL']>>;

// More at once is a little faster, but needs more memory
const FEEDS_AT_ONCE = 12;

// A feed that is slow to answer needs hardly any memory while we wait, so
// after this long the next one starts too
const SLOW_FEED_MS = 1_000;

// The first visitor after each refresh time waits for the feeds. Working ones
// answer within about 2 seconds; this cuts off ones that hang.
const FEED_TIMEOUT_MS = 6_000;

// If many hang, the feeds that are left are skipped after this long
const TOTAL_TIMEOUT_MS = 12_000;

// The same name the roundups' reader gives (functions/src/news-post.ts). Some
// publishers, like TechCrunch, refuse the parser's default name.
const USER_AGENT = 'w3DevelopsBot/1.0 (+https://w3develops.org)';

async function readFeed(url: string, timeout: number): Promise<ParsedFeed> {
  // When rss-parser gives up on a feed it only stops waiting: the download
  // goes on, and a refused request stays open. Aborting ends both.
  const request = new AbortController();
  const parser = new Parser({
    timeout,
    headers: { 'User-Agent': USER_AGENT },
    requestOptions: { signal: request.signal },
  });
  try {
    return await parser.parseURL(url);
  } finally {
    request.abort();
  }
}

/**
 * Reads the feeds a few at a time and returns what `pick` takes from each one,
 * in the order of `urls`. Feeds that fail are left out and go to `onError`.
 */
export async function readFeeds<T>(
  urls: string[],
  pick: (feed: ParsedFeed, url: string) => T[],
  onError: (url: string, error: unknown) => void,
  { atOnce = FEEDS_AT_ONCE, slow = SLOW_FEED_MS, timeout = FEED_TIMEOUT_MS, totalTimeout = TOTAL_TIMEOUT_MS } = {},
): Promise<T[]> {
  const deadline = Date.now() + totalTimeout;

  const read = async (url: string): Promise<T[]> => {
    try {
      const timeLeft = deadline - Date.now();
      if (timeLeft <= 0) throw new Error('Skipped: the other feeds took too long');
      // A title cut out of a feed can keep the whole feed in memory for as
      // long as it's used, so keep copies instead
      return structuredClone(pick(await readFeed(url, Math.min(timeout, timeLeft)), url));
    } catch (error) {
      onError(url, error);
      return [];
    }
  };

  const reads: Promise<T[]>[] = [];
  const readNext = async () => {
    while (reads.length < urls.length) {
      const started = read(urls[reads.length]);
      reads.push(started);
      await Promise.race([started, delay(slow, undefined, { ref: false })]);
    }
  };
  await Promise.all(Array.from({ length: atOnce }, readNext));
  return (await Promise.all(reads)).flat();
}
