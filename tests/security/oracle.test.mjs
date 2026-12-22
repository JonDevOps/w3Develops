// Proves the fuzz gate can fail (issue #568): the target allowlist refuses
// anything off this machine, the leak checks catch real leaks without
// flagging normal pages, and the baseline only excuses what it names.
// Run with: npm run test:security
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { assertLocalTarget, knownFinding, leaks } from './oracle.mjs';

describe('target allowlist', () => {
  for (const url of ['http://127.0.0.1:3240/', 'http://localhost:3000/mcp', 'http://[::1]:8080/']) {
    test(`allows ${url}`, () => assertLocalTarget(url));
  }
  for (const url of [
    'https://w3develops.org/', 'https://www.w3develops.org/mcp', 'https://w3develops-backend-id--studio-5652324508-ae238.us-central1.hosted.app/',
    'http://169.254.169.254/latest/meta-data/', 'http://127.0.0.1.nip.io/', 'http://localhost.example.com/', 'http://10.0.0.5/',
    'http://0.0.0.0:3000/', 'file:///etc/passwd', 'ftp://127.0.0.1/',
  ]) {
    test(`refuses ${url}`, () => assert.throws(() => assertLocalTarget(url), /Refusing to fuzz/));
  }
});

describe('leak checks', () => {
  const leaked = {
    'a stack frame': 'Error: boom\n    at handler (/srv/app/.next/server/app/api/x/route.js:1:2)',
    'a server path': 'ENOENT: open /home/runner/work/w3Develops/secret.json',
    'an error class and message': '{"error":"TypeError: Cannot read properties of undefined"}',
    'a credential': '{"type":"service_account","private_key":"-----BEGIN PRIVATE KEY-----"}',
    'an emulator address': 'FIRESTORE_EMULATOR_HOST=127.0.0.1:8080',
  };
  for (const [kind, text] of Object.entries(leaked)) {
    test(`catches ${kind}`, () => assert.notEqual(leaks(text), null));
  }
  test('passes normal responses', () => {
    for (const text of ['{"error":"invalid_request"}', '# Search results\n\n- [Learn](https://w3develops.org/learn)', '<!DOCTYPE html><html><body>Not found</body></html>', '']) {
      assert.equal(leaks(text), null, text);
    }
  });
});

describe('baseline', () => {
  test('excuses only the responses an entry matches', () => {
    const entry = { id: 'W3-SEC-000', matches: ({ status, pathname }) => status === 500 && pathname === '/broken' };
    assert.equal(knownFinding({ status: 500, pathname: '/broken' }, [entry]), entry);
    assert.equal(knownFinding({ status: 500, pathname: '/feed/abc' }, [entry]), null);
    assert.equal(knownFinding({ status: 404, pathname: '/broken' }, [entry]), null);
  });
  test('no longer excuses malformed addresses, which get 400 (W3-SEC-001)', () => {
    for (const pathname of ['/feed/%ff', '/oauth/%ff']) assert.equal(knownFinding({ status: 500, pathname }), null);
  });
});
