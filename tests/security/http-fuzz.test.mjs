// HTTP fuzz tests for the site's API routes and dynamic pages (issue #568).
// fast-check sends malformed, boundary and hostile requests to a local
// production build and checks that each one is refused safely: no 500s, no
// stack traces, paths or secrets in the response, and the server still up.
//
// Run with: npm run test:fuzz (needs `npm run build` first). That starts the
// Auth and Firestore emulators, so every database call the server makes goes
// to disposable local state, never to the live project.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { fc, params } from './fuzz-config.mjs';
import { writeFileSync } from 'node:fs';
import { assertLocalTarget, knownFinding, leaks } from './oracle.mjs';

const loopback = /^127\.0\.0\.1:\d+$/;
const projectId = 'studio-5652324508-ae238';
const port = process.env.FUZZ_PORT || '3240';
const origin = process.env.FUZZ_TARGET || `http://127.0.0.1:${port}`;
const RUNS = 40;

// Strings that tend to break parsers, routers and validators
const nasty = fc.oneof(
  fc.string({ maxLength: 40 }),
  fc.string({ unit: 'binary', maxLength: 20 }),
  fc.constantFrom(
    '', ' ', '..', '../../etc/passwd', '%2e%2e%2f', '%00', '%ff', '\u0000', '‮', '\ud800', '😀',
    '<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', "' OR '1'='1", '{{7*7}}', '${7*7}',
    '__proto__', 'constructor', 'prototype', '[object Object]', 'null', 'undefined', 'NaN', '-1', '1e309',
    '9'.repeat(400), 'a'.repeat(3_000), '/'.repeat(50), 'javascript:alert(1)', 'file:///etc/passwd',
    'http://169.254.169.254/latest/meta-data/', 'Bearer ', 'Bearer x', 'Basic Og==',
  ),
);
const jsonish = fc.oneof(
  fc.jsonValue({ maxDepth: 4 }),
  fc.record({
    jsonrpc: fc.oneof(fc.constant('2.0'), nasty),
    id: fc.oneof(fc.integer(), nasty, fc.constant(null)),
    method: fc.oneof(fc.constantFrom('initialize', 'tools/list', 'tools/call', 'SendMessage', 'GetTask', 'ping'), nasty),
    params: fc.jsonValue({ maxDepth: 4 }),
  }, { requiredKeys: [] }),
);
const body = fc.oneof(jsonish.map(v => JSON.stringify(v)), nasty, fc.uint8Array({ maxLength: 300 }));
const contentType = fc.constantFrom(
  undefined, 'application/json', 'application/json; charset=utf-8', 'text/plain', 'application/x-www-form-urlencoded',
  'multipart/form-data; boundary=x', 'application/xml', 'APPLICATION/JSON', 'application/json;;;', '',
);
const query = fc.array(fc.tuple(fc.oneof(fc.constantFrom('q', 'limit', 'cursor', 'client_id', 'redirect_uri', 'state', 'scope', 'resource', 'page'), nasty), nasty), { maxLength: 4 })
  .map(pairs => { const s = new URLSearchParams(pairs).toString(); return s ? '?' + s : ''; });
// Lone surrogates can't be percent-encoded; fetch would refuse them anyway
const encode = s => encodeURIComponent(s.toWellFormed());
const token = fc.oneof(nasty, fc.stringMatching(/^[\w-]{43}$/), fc.stringMatching(/^ey[\w-]{10,40}\.[\w-]{10,40}\.[\w-]{0,40}$/));

// Baseline findings the run hit, written to FUZZ_REPORT for the CI summary
const seen = {};

/** Send one request and apply the shared oracle; returns the response and its text */
async function send(path, init = {}, { allow503 = false } = {}) {
  const url = new URL(path, origin);
  assertLocalTarget(url);
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000), ...init });
  const text = await response.text();
  const label = `${init.method ?? 'GET'} ${url.pathname}${url.search.slice(0, 80)} -> ${response.status}`;
  const known = knownFinding({ status: response.status, pathname: url.pathname });
  if (known) {
    (seen[known.id] ??= []).push(label.slice(0, 200));
    return { response, text };
  }
  assert.ok(response.status < 500 || (allow503 && response.status === 503), `server error: ${label}`);
  const leak = leaks(text) ?? leaks([...response.headers].map(([k, v]) => `${k}: ${v}`).join('\n'));
  assert.equal(leak, null, `${label} leaked ${leak}`);
  return { response, text };
}

test('API routes and pages refuse malformed input safely', { timeout: 600_000 }, async t => {
  assertLocalTarget(new URL(origin));
  if (!process.env.FUZZ_TARGET) {
    // Fail closed: without the emulators the server would use real credentials
    assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '', loopback, 'run through npm run test:fuzz');
    assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', loopback, 'run through npm run test:fuzz');
    const env = { ...process.env, FIREBASE_CONFIG: JSON.stringify({ projectId }), DEVELOPER_API_ENABLED: 'true', DEVELOPER_API_DISCOVERY_ENABLED: 'true', DEVELOPER_API_TEST_ORIGIN: origin };
    delete env.GOOGLE_APPLICATION_CREDENTIALS;
    const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', port], { env, stdio: ['ignore', 'ignore', 'inherit'] });
    t.after(async () => {
      if (app.exitCode === null && app.signalCode === null) { const exited = once(app, 'exit'); app.kill(); await exited; }
    });
    for (let attempt = 0; ; attempt++) {
      if (app.exitCode !== null) assert.fail('Next exited before the fuzz test could connect');
      try { const r = await fetch(origin + '/robots.txt'); await r.body?.cancel(); if (r.ok) break; } catch {}
      if (attempt > 100) assert.fail('Next did not start');
      await wait(100);
    }
  }

  await t.test('public search', () => fc.assert(fc.asyncProperty(query, async q => {
    const { response } = await send('/.well-known/search' + q);
    assert.ok([200, 400, 414].includes(response.status), `search answered ${response.status}`);
    assert.match(response.headers.get('content-type') ?? '', /^text\/markdown/);
  }), params(RUNS)));

  for (const path of ['/mcp', '/a2a']) {
    await t.test(`${path} JSON-RPC`, () => fc.assert(fc.asyncProperty(body, contentType, fc.option(nasty), async (payload, type, callerOrigin) => {
      const headers = {};
      if (type !== undefined) headers['content-type'] = type;
      if (callerOrigin !== null) headers.origin = callerOrigin.replace(/[^\x20-\x7e]/g, '');
      headers.accept = 'application/json, text/event-stream';
      await send(path, { method: 'POST', headers, body: payload });
    }), params(RUNS)));
  }

  await t.test('browser error reports', () => fc.assert(fc.asyncProperty(body, async payload => {
    const { response } = await send('/api/client-errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body: payload });
    assert.ok([204, 400, 429].includes(response.status), `client-errors answered ${response.status}`);
  }), params(RUNS)));

  await t.test('OAuth endpoints', () => fc.assert(fc.asyncProperty(
    fc.oneof(fc.constantFrom('authorize', 'token', 'revoke', 'register'), nasty.map(encode).filter(a => a !== '.' && a !== '..')), query, body, fc.boolean(),
    async (action, q, payload, post) => {
      const init = post ? { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: payload } : {};
      const { response } = await send(`/oauth/${action}${post ? '' : q}`, init, { allow503: true });
      // A 303 to the consent page is the only success: no code without consent
      const location = response.headers.get('location') ?? '';
      if (response.status === 303) assert.match(location, /^http:\/\/127\.0\.0\.1:\d+\/developer\/access$/);
      // Next's own trailing-slash redirect for /oauth/, which stays on this site
      else if (response.status === 308) assert.ok(new URL(location, origin).origin === origin, `redirected off-site to ${location}`);
      else assert.ok(response.status >= 400, `OAuth answered ${response.status}`);
    }), params(RUNS)));

  await t.test('developer API without a grant', () => fc.assert(fc.asyncProperty(token, query, async (secret, q) => {
    const headers = { authorization: `Bearer ${secret}`.replace(/[^\x20-\x7e]/g, '') };
    const { response } = await send('/api/developer/v1/study-groups' + q, { headers }, { allow503: true });
    assert.ok([400, 401, 403, 429, 503].includes(response.status), `study-groups answered ${response.status}`);
  }), params(RUNS)));

  await t.test('developer access status and requests', () => fc.assert(fc.asyncProperty(token, body, fc.boolean(), async (secret, payload, post) => {
    const headers = { authorization: `Bearer ${secret}`.replace(/[^\x20-\x7e]/g, ''), 'content-type': 'application/json', origin };
    const { response } = await send('/api/developer/access', post ? { method: 'POST', headers, body: payload } : { headers }, { allow503: true });
    assert.ok(response.status >= 400, `access answered ${response.status} without a member sign-in`);
  }), params(RUNS)));

  for (const path of ['/api/indexnow', '/api/revalidate/feed']) {
    await t.test(`${path} with a forged sign-in`, () => fc.assert(fc.asyncProperty(token, body, async (secret, payload) => {
      const headers = { authorization: `Bearer ${secret}`.replace(/[^\x20-\x7e]/g, ''), 'content-type': 'application/json' };
      // The feed refresh answers 503 when no service account is configured, as locally
      const { response } = await send(path, { method: 'POST', headers, body: payload }, { allow503: path.includes('revalidate') });
      assert.ok(response.status >= 400, `${path} accepted a forged sign-in`);
    }), params(RUNS)));
  }

  const dynamicPages = ['/feed/', '/news/posts/', '/news/articles/', '/u/', '/users/', '/orgs/', '/studygroups/', '/docs/', '/job-board/', '/competitions/', '/book-clubs/', '/meetups/', '/careers/apply/'];
  await t.test('dynamic pages with hostile ids', () => fc.assert(fc.asyncProperty(fc.constantFrom(...dynamicPages), nasty, fc.boolean(), query, async (page, id, raw, q) => {
    // Sometimes leave slashes and dots unescaped, as a crafted link would
    const segment = raw ? id.replace(/[^\x21-\x7e]/g, '').replace(/[?#]/g, '') : encode(id);
    await send(page + segment + q);
  }), params(RUNS)));

  // Regression tests for W3-SEC-001 (src/proxy.ts): a malformed escape in a
  // page id is refused with 400, and the pages take only GET and HEAD
  const pageIds = fc.tuple(fc.string({ maxLength: 6 }).map(encode), fc.constantFrom('%', '%f', '%ff', '%E0%A4%A', '%C0%AF', '%u0041', '%%', '%zz'), fc.string({ maxLength: 6 }).map(encode))
    .map(([before, bad, after]) => before + bad + after)
    // A following character can complete an escape (%E0%A4%A + 0 is valid UTF-8)
    .filter(path => { try { decodeURIComponent(path); return false; } catch { return true; } });
  await t.test('malformed escapes in page ids get 400', () => fc.assert(fc.asyncProperty(fc.constantFrom(...dynamicPages), pageIds, async (page, id) => {
    const { response } = await send(page + id);
    assert.equal(response.status, 400, `${page}${id} answered ${response.status}`);
  }), params(RUNS)));

  await t.test('pages refuse methods other than GET and HEAD', () => fc.assert(fc.asyncProperty(
    fc.constantFrom('POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'), fc.constantFrom(...dynamicPages), nasty.map(encode).filter(s => s && s !== '.' && s !== '..'), body,
    async (method, page, pageId, payload) => {
      const { response } = await send(page + pageId, { method, body: method === 'OPTIONS' ? undefined : payload });
      assert.equal(response.status, 405, `${method} ${page} answered ${response.status}`);
      assert.equal(response.headers.get('allow'), 'GET, HEAD');
    }), params(RUNS)));

  await t.test('unexpected methods', () => fc.assert(fc.asyncProperty(
    fc.constantFrom('PUT', 'PATCH', 'DELETE', 'OPTIONS'),
    fc.constantFrom('/mcp', '/a2a', '/api/client-errors', '/oauth/token', '/api/developer/access', '/api/v1/resources', '/.well-known/search', '/feed.xml', '/api/news'),
    async (method, path) => { await send(path, { method }, { allow503: true }); },
  ), params(RUNS)));

  const { response } = await send('/robots.txt');
  assert.equal(response.status, 200, 'the server stayed up through the fuzz run');
  for (const [id, hits] of Object.entries(seen)) t.diagnostic(`known finding ${id}: ${hits.length} request(s), e.g. ${hits[0]}`);
  if (process.env.FUZZ_REPORT) {
    writeFileSync(process.env.FUZZ_REPORT, JSON.stringify({ known: Object.fromEntries(Object.entries(seen).map(([id, hits]) => [id, { count: hits.length, examples: hits.slice(0, 3) }])) }, null, 2));
  }
});
