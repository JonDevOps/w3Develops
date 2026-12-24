import { oncePerEdition } from '@/lib/once-per-edition';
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
// feeds again, and its copy is dropped when the next one starts.
const MAX_POST_AGE_DAYS = 3;

// Some feeds pad titles with line breaks and indentation
const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

export interface EditionPosts {
  /** Newest first */
  posts: Post[];
  /** False when so many feeds failed that it's worth trying again soon */
  complete: boolean;
}

/** Reads every RSS feed in rssFeeds for the last 3 days of posts. Feeds that fail are skipped. */
async function readRecentPosts(): Promise<EditionPosts> {
  const cutoff = Date.now() - MAX_POST_AGE_DAYS * 24 * 60 * 60 * 1000;
  let failed = 0;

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
    failed++;
    const reason = tidy(error instanceof Error ? error.message : String(error));
    console.warn(`Failed to fetch or parse RSS feed: ${feedUrl} (${reason})`);
  });

  posts.sort((a, b) => new Date(b.isoDate).getTime() - new Date(a.isoDate).getTime());
  return { posts, complete: failed <= rssFeeds.length / 3 };
}

/**
 * The posts for one news edition (see news-schedule.ts). Every feed is read
 * once per edition, and the news page, the brief and their API routes share
 * the result. Fails when no feed could be read, so an empty list is never kept.
 */
export const editionPosts = oncePerEdition('posts', async editionId => {
  const result = await readRecentPosts();
  if (result.posts.length === 0) {
    throw new Error(`None of the news feeds could be read for the ${editionId} edition`);
  }
  return result;
}, ({ complete }) => complete);
