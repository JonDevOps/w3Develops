import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { rssFeeds } from '../src/lib/rss-feeds.ts';

async function startApp(t, port) {
  const origin = `http://127.0.0.1:${port}`;
  const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', port], { stdio: 'inherit' });
  t.after(async () => {
    if (app.exitCode === null && app.signalCode === null) {
      const exited = once(app, 'exit');
      app.kill();
      await exited;
    }
  });
  for (let attempt = 0; attempt < 40; attempt++) {
    if (app.exitCode !== null || app.signalCode !== null) assert.fail('Next exited before the test could connect');
    try {
      // The timeout covers the body too, so this response isn't used further
      const response = await fetch(origin + '/news/sources.opml', { signal: AbortSignal.timeout(500) });
      await response.body?.cancel();
      return origin;
    } catch (error) {
      if (attempt === 39) throw error;
      await wait(100);
    }
  }
}

test('the OPML lists every news feed, and the Learn page has the new links', { timeout: 30_000 }, async t => {
  const origin = await startApp(t, 3223);

  // Issue #539: one OPML file with every feed the news page and roundups read
  const response = await fetch(origin + '/news/sources.opml');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/x-opml/);
  const opml = await response.text();
  assert.match(opml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<opml version="2\.0">/);
  const listed = [...opml.matchAll(/xmlUrl="([^"]+)"/g)].map(([, url]) => url.replace(/&amp;/g, '&'));
  assert.deepEqual([...new Set(listed)].sort(), [...rssFeeds].sort());
  assert.match(opml, /<outline type="rss" text="XDA Developers" title="XDA Developers" xmlUrl="https:\/\/www\.xda-developers\.com\/feed\/" \/>/);
  assert.match(opml, /<outline text="Roundup: Hardware and robotics"/);

  // Issues #542 and #577: CS50x, cloud platforms, Android and the bookmarks
  const learn = await (await fetch(origin + '/learn')).text();
  for (const expected of [
    'https://cs50.harvard.edu/x/',
    'Learn Cloud Platforms',
    'Bookmark These',
    'https://developer.android.com/courses/android-basics-compose/course',
    'https://www.twilio.com/docs',
    'https://owasp.org/',
  ]) {
    assert.ok(learn.includes(expected), `Learn page is missing ${expected}`);
  }
  assert.doesNotMatch(learn, /utm_source=chatgpt/);
});
