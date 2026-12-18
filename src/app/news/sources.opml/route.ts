import { feedNames, feedsByTopic, otherFeeds } from '@/lib/rss-feeds';
import { POST_TOPICS } from '@/lib/post-topics';
import { SITE_NAME, SITE_URL } from '@/lib/site-pages';

// Every RSS feed the news page and the scheduled news roundups read, as an
// OPML file anyone can import into a feed reader (issue #539). It's built
// from src/lib/rss-feeds.ts, the same list the roundups use, so it can't
// drift: one group per roundup topic, then the feeds only the news page shows.

export const dynamic = 'force-static';

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The publisher's name when we know it, otherwise the feed's host */
const feedTitle = (url: string) => feedNames[url] ?? new URL(url).hostname.replace(/^(www|feeds?|rss)\./, '');

const outline = (url: string) =>
  `      <outline type="rss" text="${escape(feedTitle(url))}" title="${escape(feedTitle(url))}" xmlUrl="${escape(url)}" />`;

const group = (title: string, urls: readonly string[]) =>
  `    <outline text="${escape(title)}" title="${escape(title)}">\n${urls.map(outline).join('\n')}\n    </outline>`;

function buildSourcesOpml(): string {
  const roundupFeeds = new Set(Object.values(feedsByTopic).flat());
  const roundupGroups = POST_TOPICS
    .filter(topic => topic.id in feedsByTopic)
    .map(topic => group(`Roundup: ${topic.label}`, feedsByTopic[topic.id as keyof typeof feedsByTopic]));
  const newsPageOnly = [...new Set(otherFeeds)].filter(url => !roundupFeeds.has(url));

  return `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head>
    <title>${escape(`${SITE_NAME} news sources`)}</title>
    <ownerName>${escape(SITE_NAME)}</ownerName>
    <docs>http://opml.org/spec2.opml</docs>
  </head>
  <body>
${[...roundupGroups, group('News page only', newsPageOnly)].join('\n')}
  </body>
</opml>
`;
}

export function GET() {
  return new Response(buildSourcesOpml(), {
    headers: {
      'Content-Type': 'text/x-opml; charset=utf-8',
      'Content-Disposition': 'inline; filename="w3develops-news-sources.opml"',
      Link: `<${SITE_URL}/news>; rel="related"`,
    },
  });
}
