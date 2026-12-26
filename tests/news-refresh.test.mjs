// Refreshing the news must not use up the live server's memory. See
// src/lib/read-feeds.ts and once-per-edition.ts. A local server plays the
// feeds; only the last test needs a build.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { registerHooks } from 'node:module';
import { after, beforeEach, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { readFeeds } from '../src/lib/read-feeds.ts';
import { formatDay } from '../src/lib/timezones.ts';

let open = 0;
let mostOpen = 0;
let requests = 0;
let jevRequests = 0;
let refused = 0; // how many of the feeds in feeds('feed', …) refuse
const names = new Set();

const item = (title, text = '') =>
  `<item><title>${title}</title><link>https://example.com/${title}</link><pubDate>${new Date().toUTCString()}</pubDate><description>${text}</description></item>`;

const server = http.createServer(async (request, response) => {
  if (request.url === '/jev') {
    jevRequests++;
    response.end(JSON.stringify({ answers: { topic: { choice: 'ai' }, importance: { score: 1 } } }));
    return;
  }
  requests++;
  mostOpen = Math.max(mostOpen, ++open);
  response.on('close', () => open--);
  names.add(request.headers['user-agent']);
  response.setHeader('Content-Type', 'application/rss+xml');
  const [, kind, id] = request.url.split('/');
  const number = Number(id);
  if (kind === 'refused' || (kind === 'feed' && number < refused)) {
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
  mostOpen = requests = jevRequests = refused = 0;
});

const titles = feed => feed.items.map(({ title }) => title);
const noErrors = (url, error) => assert.fail(`${url}: ${error}`);
async function noneOpen() {
  for (let i = 0; open > 0 && i < 50; i++) await wait(10);
  assert.equal(open, 0, 'requests are still open');
}

test('reads a few feeds at a time and keeps their order', async () => {
  const slow = 30_000; // so a busy computer doesn't make these count as slow
  const result = await readFeeds(feeds('feed', 40), titles, noErrors, { atOnce: 5, slow });
  assert.deepEqual(result, Array.from({ length: 40 }, (_, i) => `post-${i}-with-a-long-title`));
  assert.equal(mostOpen, 5);

  await readFeeds(feeds('feed', 100), titles, noErrors, { slow });
  assert.ok(mostOpen <= 12, `${mostOpen} feeds at once by default`);
  assert.deepEqual([...names], ['w3DevelopsBot/1.0 (+https://w3develops.org)']);
});

test('giving up on a feed ends its download', async () => {
  const urls = [...feeds('endless', 2), ...feeds('feed', 1), ...feeds('refused', 2)];
  const failed = [];
  const result = await readFeeds(urls, titles, url => failed.push(url), { timeout: 1_000 });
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
  // Three rounds of 4, and sometimes a few more in the last millisecond
  assert.ok(requests <= 16, `${requests} requests`);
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

// Loads the real news code twice, because Next gives pages and API routes
// their own copy. The site's feeds are replaced by 20 local ones.
async function loadNewsCode() {
  const list = `export const rssFeeds = ${JSON.stringify(feeds('feed', 20))}, featuredFeeds = [], feedNames = {};`;
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name === '@/lib/rss-feeds') return { url: `data:text/javascript,${encodeURIComponent(list)}`, shortCircuit: true };
      if (!name.startsWith('@/')) return next(name, context);
      return next(new URL(`../src/${name.slice(2)}.ts${new URL(context.parentURL).search}`, import.meta.url).href, context);
    },
  });
  const page = await import('../src/lib/news-editions.ts?page');
  const api = await import('../src/lib/news-editions.ts?api');
  hooks.deregister();
  assert.notEqual(page.loadNewsPosts, api.loadNewsPosts);
  return { page, api };
}
const HOUR = 60 * 60 * 1000;

test('pages and API routes read the feeds once per edition', async t => {
  delete process.env.JEV_API_KEY;
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { page, api } = await loadNewsCode();
  assert.equal(page.builtNewsBrief(), undefined);

  const [news, brief] = await Promise.all([page.loadNewsPosts(), api.loadNewsBrief(), api.loadNewsPosts()]);
  assert.equal(news.data.length, 20);
  assert.equal(news.current, true);
  assert.equal(brief.data.highlights.length, 3);
  assert.equal((await page.loadNewsBrief()).data, brief.data, 'the brief is built once too');
  assert.equal(page.builtNewsBrief(), brief.data);
  assert.equal(requests, 20, 'each feed is read once');

  t.mock.timers.tick(5 * HOUR); // editions last three hours, or four when clocks go back
  assert.equal(page.builtNewsBrief(), undefined);
  await api.loadNewsPosts();
  assert.equal(requests, 40, 'the next edition reads the feeds again');
});

test('a refresh that went wrong is not kept for the whole edition', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 24 * HOUR });
  const { page } = await loadNewsCode();
  refused = 10;
  const partial = await page.loadNewsPosts();
  assert.equal(partial.data.length, 10);
  assert.equal(partial.current, false);
  await page.loadNewsPosts();
  assert.equal(requests, 40, 'the next visitor tries again');

  refused = 0;
  t.mock.timers.tick(4 * 60 * 1000);
  assert.equal((await page.loadNewsPosts()).data.length, 10);
  assert.equal(requests, 40, 'and then nobody for five minutes');
  t.mock.timers.tick(2 * 60 * 1000);
  const complete = await page.loadNewsPosts();
  assert.equal(complete.data.length, 20);
  assert.equal(complete.current, true);

  // When no feed can be read, the last headlines stay and the next visitor tries again
  refused = 20;
  t.mock.timers.tick(5 * HOUR);
  const old = await page.loadNewsPosts();
  assert.deepEqual(old.data, complete.data);
  assert.equal(old.current, false);
  refused = 0;
  assert.equal((await page.loadNewsPosts()).current, true);
});

test('the brief is dated with the day it is where the visitor lives', () => {
  const written = new Date('2026-12-26T02:30:00Z');
  assert.equal(formatDay(written, 'America/Los_Angeles'), 'Friday, December 25, 2026');
  assert.equal(formatDay(written, 'Asia/Tokyo'), 'Saturday, December 26, 2026');
});

test('the brief page shows a finished brief but never starts one', { timeout: 30_000 }, async t => {
  // The real site, with this file's server playing every feed and Jev
  const { port } = server.address();
  const standIns = `
    import http from 'node:http';
    import https from 'node:https';
    let feed = 0;
    https.get = ({ signal }, done) => http.get({ host: '127.0.0.1', port: ${port}, path: '/feed/' + feed++, signal }, done);
    const { fetch } = globalThis;
    globalThis.fetch = (url, options) => fetch(String(url).includes('typesafe.ai') ? 'http://127.0.0.1:${port}/jev' : url, options);`;
  const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '3231'], {
    env: { ...process.env, JEV_API_KEY: 'test', NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(standIns)}` },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  t.after(() => app.kill());
  let output = '';
  app.stdout.on('data', chunk => { output += chunk; });
  while (!output.includes('Ready')) await wait(100);
  const read = async path => (await fetch(`http://127.0.0.1:3231${path}`)).text();
  const openBriefPage = async () => {
    const html = await read('/news/ai-community-brief');
    await wait(300); // long enough to see anything it started
    return html;
  };

  assert.match(await openBriefPage(), /Reading through today/);
  assert.equal(requests, 0, 'the brief page read the feeds');

  const posts = JSON.parse(await read('/api/news'));
  assert.equal(requests, posts.length);
  const unfinished = await openBriefPage();
  assert.equal(jevRequests, 0, 'the brief page asked Jev');
  assert.match(unfinished, /Reading through today/);

  // What the visitor's browser asks for
  const brief = JSON.parse(await read('/api/news/brief'));
  assert.equal(brief.rankedBy, 'jev');
  assert.equal(jevRequests, 15);
  const finished = await openBriefPage();
  assert.ok(finished.includes(brief.stateOfTheCommunity));
  // The day in UTC; the visitor's browser turns it into their own (ZonedText)
  assert.ok(finished.includes(formatDay(new Date(brief.generatedAt), 'UTC')));
  assert.equal(jevRequests, 15, 'the brief is built once');
  assert.equal(requests, posts.length, 'the feeds are read once');
});
