// Refreshing the news must not use up the live server's memory (512 MB). See
// src/lib/read-feeds.ts. A local server plays the feeds; the app isn't needed.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { registerHooks } from 'node:module';
import { after, beforeEach, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { readFeeds } from '../src/lib/read-feeds.ts';

let open = 0;
let mostOpen = 0;
let requests = 0;
const names = new Set();

const item = (title, text = '') =>
  `<item><title>${title}</title><link>https://example.com/${title}</link><pubDate>${new Date().toUTCString()}</pubDate><description>${text}</description></item>`;

const server = http.createServer(async (request, response) => {
  requests++;
  mostOpen = Math.max(mostOpen, ++open);
  response.on('close', () => open--);
  names.add(request.headers['user-agent']);
  response.setHeader('Content-Type', 'application/rss+xml');
  const [, kind, id] = request.url.split('/');
  const number = Number(id);
  if (kind === 'refused') {
    response.writeHead(403).write('Go away'); // and never ends
  } else if (kind === 'slow') {
    await wait(400);
    response.end(`<rss version="2.0"><channel><title>Slow</title>${item(`slow-${number}`)}</channel></rss>`);
  } else if (kind === 'endless') {
    response.write('<rss version="2.0"><channel><title>Endless</title>');
    while (!response.destroyed) {
      response.write(item('more'));
      await wait(10);
    }
  } else {
    await wait(20);
    const text = kind === 'big' ? 'news '.repeat(400_000) : ''; // 2 MB
    response.end(`<rss version="2.0"><channel><title>Feed ${number}</title>${item(`post-${number}-with-a-long-title`, text)}</channel></rss>`);
  }
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const feeds = (kind, count) => Array.from({ length: count }, (_, i) => `http://127.0.0.1:${server.address().port}/${kind}/${i}`);

after(() => {
  server.close();
  server.closeAllConnections();
});
beforeEach(() => {
  mostOpen = requests = 0;
});

const titles = feed => feed.items.map(({ title }) => title);
const noErrors = (url, error) => assert.fail(`${url}: ${error}`);
async function noneOpen() {
  for (let i = 0; open > 0 && i < 50; i++) await wait(10);
  assert.equal(open, 0, 'requests are still open');
}

test('reads a few feeds at a time and keeps their order', async () => {
  const result = await readFeeds(feeds('feed', 40), titles, noErrors, { atOnce: 5 });
  assert.deepEqual(result, Array.from({ length: 40 }, (_, i) => `post-${i}-with-a-long-title`));
  assert.equal(mostOpen, 5);

  await readFeeds(feeds('feed', 100), titles, noErrors);
  assert.ok(mostOpen <= 12, `${mostOpen} feeds at once by default`);
  assert.deepEqual([...names], ['w3DevelopsBot/1.0 (+https://w3develops.org)']);
});

test('giving up on a feed ends its download', async () => {
  const urls = [...feeds('endless', 2), ...feeds('feed', 1), ...feeds('refused', 2)];
  const failed = [];
  const result = await readFeeds(urls, titles, url => failed.push(url), { timeout: 500 });
  assert.deepEqual(result, ['post-0-with-a-long-title']);
  assert.deepEqual(failed.sort(), [...feeds('endless', 2), ...feeds('refused', 2)].sort());
  await noneOpen();
});

test('feeds that are slow to answer do not hold up the others', async () => {
  const start = Date.now();
  const result = await readFeeds(feeds('slow', 30), titles, noErrors, { atOnce: 3, slow: 50 });
  assert.equal(result.length, 30);
  assert.ok(Date.now() - start < 2_000, `took ${Date.now() - start} ms, and 4 seconds one after the other`);
});

test('feeds that hang cannot hold up a refresh for long', async () => {
  const failed = [];
  const start = Date.now();
  await readFeeds(feeds('endless', 40), titles, url => failed.push(url), { atOnce: 4, timeout: 200, totalTimeout: 500 });
  assert.ok(Date.now() - start < 1_500, `took ${Date.now() - start} ms`);
  assert.equal(failed.length, 40);
  assert.ok(requests <= 12, `${requests} requests`);
  await noneOpen();
});

test('titles do not keep the feeds they came from in memory', async () => {
  setFlagsFromString('--expose-gc');
  const collectGarbage = runInNewContext('gc');
  const heap = async () => {
    await wait(50);
    collectGarbage();
    collectGarbage();
    return process.memoryUsage().heapUsed / 1e6;
  };
  const before = await heap();
  const result = await readFeeds(feeds('big', 30), titles, noErrors);
  const added = await heap() - before;
  assert.equal(result.length, 30);
  assert.ok(added < 15, `30 titles from 60 MB of feeds keep ${Math.round(added)} MB in memory`);
});

test('visitors who arrive during a refresh share it', async () => {
  // Loads the real news.ts, with these feeds in place of the site's
  const list = `export const rssFeeds = ${JSON.stringify(feeds('feed', 20))}, featuredFeeds = [], feedNames = {};`;
  const stubs = { 'next/cache': 'export const unstable_cache = load => load;', '@/lib/rss-feeds': list };
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (stubs[name]) return { url: `data:text/javascript,${encodeURIComponent(stubs[name])}`, shortCircuit: true };
      return next(name.startsWith('@/') ? new URL(`../src/${name.slice(2)}.ts`, import.meta.url).href : name, context);
    },
  });
  const { fetchRecentPosts } = await import('../src/lib/news.ts');
  hooks.deregister();

  const [first, second] = await Promise.all([fetchRecentPosts(), fetchRecentPosts()]);
  assert.equal(first.length, 20);
  assert.deepEqual(second, first);
  assert.equal(requests, 20, 'each feed is read once');

  await fetchRecentPosts();
  assert.equal(requests, 40, 'a later refresh reads the feeds again');
});
