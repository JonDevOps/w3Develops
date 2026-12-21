// src/proxy.ts must cover every page with an id in its path (W3-SEC-001),
// and nothing that takes a request body (issue #568). This keeps its matcher
// in step with src/app as pages are added.
// Run with: npm run test:security
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const app = new URL('../../src/app/', import.meta.url).pathname;
const proxy = readFileSync(new URL('../../src/proxy.ts', import.meta.url), 'utf8');
const matcher = [...proxy.matchAll(/'(\/[^']+)'/g)].map(m => m[1]).filter(p => p.includes(':path'));

// Every folder under src/app that is a dynamic segment, as the path before it
function dynamicRoutes(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = join(dir, entry.name);
    if (entry.name.startsWith('[')) found.push('/' + relative(app, dir).split(sep).filter(Boolean).join('/'));
    else found.push(...dynamicRoutes(full));
  }
  return found;
}
// Routes that read a body or a form, which the proxy would buffer
const outside = new Set(['/oauth']);

test('the proxy matches every page with an id in its path', () => {
  const pages = dynamicRoutes(app).filter(p => !outside.has(p)).sort();
  const covered = matcher.map(p => p.replace(/\/:path[+*]$/, '')).sort();
  assert.deepEqual(covered, pages);
});

test('the proxy leaves out routes that take a body', () => {
  for (const pattern of matcher) {
    assert.doesNotMatch(pattern, /^\/(?:api|mcp|a2a|oauth|\.well-known)(?:\/|$)/, pattern);
  }
});
