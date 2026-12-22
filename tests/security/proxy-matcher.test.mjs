// src/proxy.ts must refuse every address with malformed percent-encoding
// (W3-SEC-001) and stay out of the way of normal ones, so the CDN keeps
// caching pages and routes get whole request bodies (issue #568).
// Run with: npm run test:security
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { config, proxy } from '../../src/proxy.ts';
import { fc, params } from './fuzz-config.mjs';

const require = createRequire(import.meta.url);
const { unstable_doesMiddlewareMatch: doesMatch } = require('next/experimental/testing/server');

const matches = url => doesMatch({ config, url: url.href });
const answer = url => proxy({ nextUrl: url });
const decodes = path => { try { decodeURIComponent(path); return true; } catch { return false; } };

const hex = fc.constantFrom(...'0123456789abcdefABCDEF');
const plain = fc.stringMatching(/^[\w.~!$&'()*+,;=:@/-]{0,12}$/);
const url = pieces => fc.array(pieces, { maxLength: 8 }).map(parts => new URL('https://w3develops.org/' + parts.join('')));

test('the proxy refuses every malformed address', async () => {
  const pieces = fc.oneof(
    plain,
    fc.tuple(hex, hex).map(([a, b]) => `%${a}${b}`),
    // Cut short, not hex, valid UTF-8, a lone surrogate, an overlong slash
    fc.constantFrom('%', '%f', '%7', '%zz', '%7z', '%25', '%C3%A9', '%F0%9F%98%80', '%ED%A0%80', '%C0%AF'),
  );
  let refused = 0;
  await fc.assert(fc.property(url(pieces), address => {
    if (decodes(address.pathname)) {
      assert.equal(answer(address), undefined, `${address.pathname} should pass`);
    } else {
      refused++;
      assert.ok(matches(address), `${address.pathname} got past the matcher`);
      assert.equal(answer(address).status, 400);
    }
  }), params(2_000));
  assert.ok(refused > 0, 'no malformed address was generated');
});

test('the proxy never runs for a normal address', async () => {
  // Letters, digits and punctuation, and escapes of ASCII characters
  const pieces = fc.oneof(plain, fc.constantFrom('%20', '%2F', '%3a', '%7E'));
  await fc.assert(fc.property(url(pieces), address => {
    assert.equal(matches(address), false, `${address.pathname} would skip the CDN cache`);
  }), params(2_000));
});

// Next.js holds up to 10 MB of each body in memory for a proxy unless told
// otherwise, so a flood of large POSTs to a malformed address would add up
test('the proxy holds almost none of a request body in memory', () => {
  const { experimental } = require('../../next.config.js');
  assert.equal(experimental?.proxyClientMaxBodySize, '1kb');
});
