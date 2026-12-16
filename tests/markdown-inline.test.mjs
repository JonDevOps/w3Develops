import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INLINE } from '../src/components/articles/markdown-inline.ts';

const tokens = s => [...s.matchAll(INLINE)].map(m => m[0]);

test('inline Markdown matching stays fast on adversarial input (CodeQL js/redos)', () => {
  for (const s of ['**' + '[a](b)'.repeat(400), '**' + '[a](https://x.y)'.repeat(400), '*'.repeat(5000), '['.repeat(5000)]) {
    const start = performance.now();
    tokens(s);
    assert.ok(performance.now() - start < 100, `took too long for input of length ${s.length}`);
  }
});

test('bold, italic and code still match, including links inside bold', () => {
  assert.deepEqual(tokens('a **bold** b *it* c `x`'), ['**bold**', '*it*', '`x`']);
  assert.deepEqual(tokens('**see [docs](/docs/start) now**'), ['**see [docs](/docs/start) now**']);
});

test('only https and same-site links become links', () => {
  assert.deepEqual(tokens('[ok](https://example.com/a)'), ['[ok](https://example.com/a)']);
  assert.deepEqual(tokens('[ok](/learn/path)'), ['[ok](/learn/path)']);
  for (const bad of ['[x](javascript:alert(1))', '[x](http://example.com)', '[x](//evil.example)', '[x](/\\evil.example)', '[x](/a\\b)', '[x](data:text/html,hi)']) {
    assert.deepEqual(tokens(bad), [], bad);
  }
});
