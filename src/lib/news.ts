import { unstable_cache } from 'next/cache';
import { readFeeds } from '@/lib/read-feeds';
import { featuredFeeds, feedNames, rssFeeds } from '@/lib/rss-feeds';

export interface Post {
  title: string;
  link: string;
  isoDate: string;
  source: string;
  /** From a feed the news page pins to the top */
  featured?: boolean;
}

// Only recent posts are shown. Posts are never stored: each edition reads the
// feeds again, and the cached copy expires with the edition.
const MAX_POST_AGE_DAYS = 3;

// Some feeds pad titles with line breaks and indentation
const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

async function readRecentPosts(): Promise<Post[]> {
  const cutoff = Date.now() - MAX_POST_AGE_DAYS * 24 * 60 * 60 * 1000;

  const posts = await readFeeds(rssFeeds, (feed, feedUrl) => (feed.items ?? [])
    .filter(item => {
      if (!item.isoDate) return false;
      return new Date(item.isoDate).getTime() > cutoff && item.title && item.link;
    })
    .map((item): Post => ({
      title: tidy(item.title!),
      link: item.link!,
      isoDate: item.isoDate!,
      // Extract a clean source name from the feed title or URL
      source: feedNames[feedUrl] ?? (tidy(feed.title ?? '') || new URL(feedUrl).hostname.replace(/^www\./, '')),
      ...(featuredFeeds.includes(feedUrl) && { featured: true }),
    })), (feedUrl, error) => {
    const reason = tidy(error instanceof Error ? error.message : String(error));
    console.warn(`Failed to fetch or parse RSS feed: ${feedUrl} (${reason})`);
  });

  // Newest first
  return posts.sort((a, b) => new Date(b.isoDate).getTime() - new Date(a.isoDate).getTime());
}

// Next can bundle the page and API separately, so the refresh that's running
// is kept where both find it
const newsRuntime = globalThis as typeof globalThis & {
  w3DevelopsNewsRefresh?: Promise<Post[]>;
};

/**
 * Fetches every RSS feed in rssFeeds and returns the last 3 days of posts,
 * newest first. Feeds that fail are skipped. Visitors who arrive while the
 * feeds are being read share that refresh instead of each starting their own.
 */
export function fetchRecentPosts(): Promise<Post[]> {
  return newsRuntime.w3DevelopsNewsRefresh ??= readRecentPosts().finally(() => {
    newsRuntime.w3DevelopsNewsRefresh = undefined;
  });
}

// Editions last three hours (four on the night clocks go back), so an entry
// is never this old while its edition is still showing
const EDITION_CACHE_SECONDS = 6 * 60 * 60;

/**
 * The posts for one news edition (see news-schedule.ts). Every feed is read
 * once per edition, and the feed and the brief share the result. Throws when
 * no feed could be read, so an empty list is never cached.
 */
export const getEditionPosts = unstable_cache(
  async (editionId: string): Promise<Post[]> => {
    const posts = await fetchRecentPosts();
    if (posts.length === 0) {
      throw new Error(`None of the news feeds could be read for the ${editionId} edition`);
    }
    return posts;
  },
  ['news-edition-posts'],
  { revalidate: EDITION_CACHE_SECONDS },
);
