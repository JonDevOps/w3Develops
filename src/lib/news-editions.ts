// Server code only: the current news edition's headlines and briefing, for
// the news pages and their API routes. Editions change at 1am, 4am, 7am,
// 10am, 1pm, 4pm, 7pm and 10pm Pacific time (see news-schedule.ts).
import { editionPosts, type Post } from '@/lib/news';
import { generateNewsBrief, type NewsBrief } from '@/lib/news-brief';
import { currentNewsEdition, type NewsEdition } from '@/lib/news-schedule';
import { oncePerEdition } from '@/lib/once-per-edition';

export interface EditionResult<T> {
  edition: NewsEdition;
  data: T;
  /** False for an older copy shown while a refresh fails, or if many feeds were missing */
  current: boolean;
}

// Shown if a refresh can't read any feed
let lastPosts: Post[] | null = null;

/** This edition's headlines, or the last ones loaded if the feeds can't be read */
export async function loadNewsPosts(): Promise<EditionResult<Post[]>> {
  const edition = currentNewsEdition();
  try {
    const { posts, complete } = await editionPosts.get(edition.id);
    lastPosts = posts;
    return { edition, data: posts, current: complete };
  } catch (error) {
    console.warn('News feeds could not be read, showing the last posts loaded:', error);
    return { edition, data: lastPosts ?? [], current: false };
  }
}

class JevUnavailable extends Error {
  // Written out so the tests can load this file without a build
  readonly keywordBrief: NewsBrief;

  constructor(keywordBrief: NewsBrief) {
    super('Jev could not rank any headlines');
    this.keywordBrief = keywordBrief;
  }
}

// Throws when Jev ranked nothing, so a keyword-sorted brief is never kept
// for a whole edition while Jev is set up; the next visit tries again.
// Built once per edition, so Jev credits are spent once per edition, not per view.
const editionBrief = oncePerEdition('brief', async (editionId): Promise<NewsBrief> => {
  const { posts } = await editionPosts.get(editionId);
  const brief = await generateNewsBrief(posts);
  if (brief.rankedBy === 'keywords' && process.env.JEV_API_KEY) {
    throw new JevUnavailable(brief);
  }
  return brief;
});

/** This edition's briefing if it's built already; never starts building it */
export const builtNewsBrief = (): NewsBrief | undefined => editionBrief.ifLoaded(currentNewsEdition().id);

// Shown while Jev or the feeds are failing
let lastBrief: NewsBrief | null = null;

/** This edition's briefing, an older one while a refresh fails, or null if there's none at all */
export async function loadNewsBrief(): Promise<EditionResult<NewsBrief | null>> {
  const edition = currentNewsEdition();
  try {
    const brief = await editionBrief.get(edition.id);
    lastBrief = brief;
    return { edition, data: brief, current: true };
  } catch (error) {
    const fallback = lastBrief ?? (error instanceof JevUnavailable ? error.keywordBrief : null);
    console.warn('The news brief could not be refreshed:', error instanceof Error ? error.message : error);
    return { edition, data: fallback, current: false };
  }
}
