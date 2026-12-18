// Property-based tests for the validators that member input goes through
// before it is shown or stored (issue #568). Each property runs against
// generated malformed, boundary and hostile strings; see fuzz-config.mjs for
// seeds and run counts. Run with: node --test tests/security/properties.test.mjs
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { fc, params } from './fuzz-config.mjs';
import { INLINE } from '../../src/components/articles/markdown-inline.ts';
import { MENTION_PATTERN, splitMentions } from '../../src/lib/mentions.ts';
import { conversationIdFor, isAdultAt } from '../../src/lib/messages.ts';
import { ORG_SLUG_PATTERN } from '../../src/lib/organizations.ts';
import { TOPIC_PATTERN } from '../../src/lib/member-posts.ts';

// Strings built from the pieces that make Markdown links and mentions
// interesting, mixed with arbitrary Unicode, so the generator reaches the
// edge cases far more often than random text would
const fragments = [
  '[', ']', '(', ')', '](', '](/', '](//', '](/\\', '](https://', '](http://',
  'javascript:', 'JaVaScRiPt:', 'data:text/html,', 'vbscript:', '\\', '/', '//',
  ' ', '\t', '\n', '%0a', '&#x6a;', '`', '*', '**', '@', '.', '_', 'a', 'Z9',
  'example.com', '<script>', '"', "'", '\u0000', '‮', '😀',
];
const hostile = fc.array(fc.oneof(fc.constantFrom(...fragments), fc.string({ maxLength: 4 }), fc.string({ unit: 'binary', maxLength: 3 })), { maxLength: 40 })
  .map(parts => parts.join(''));

describe('article Markdown links', () => {
  // Markdown.tsx renders every link token as <a href>; the href is the part in
  // parentheses, exactly as it extracts it
  const hrefs = (pattern, text) => [...text.matchAll(pattern)]
    .map(m => m[0].match(/^\[([^\]]+)\]\(([^)]+)\)$/)?.[2])
    .filter(href => href !== undefined);
  // Whole links with hostile targets, inside hostile text: random fragments
  // alone rarely line up into [label](target)
  const target = fc.tuple(
    fc.constantFrom('', 'https://', '/', '//', '/\\', '\\', 'http://', 'javascript:', 'JaVaScRiPt:', ' javascript:', 'data:text/html,', 'vbscript:', 'mailto:'),
    fc.oneof(fc.constantFrom('', 'example.com', 'evil.com/x', 'alert(1', '%0a', '\\evil.com', ' x', 'a\tb'), fc.string({ maxLength: 8 })),
  ).map(([start, rest]) => start + rest);
  const link = fc.tuple(hostile, fc.string({ minLength: 1, maxLength: 8 }), target, hostile)
    .map(([before, label, href, after]) => `${before}[${label}](${href})${after}`);
  const text = fc.oneof(hostile, link);
  const safeTargets = pattern => fc.property(text, text => {
    for (const href of hrefs(pattern, text)) {
      assert.match(href, /^(?:https:\/\/|\/(?![/\\]))/, `unsafe target ${JSON.stringify(href)}`);
      assert.doesNotMatch(href, /[\s\\]/, `whitespace or backslash in ${JSON.stringify(href)}`);
      assert.doesNotMatch(href, /^[a-z][a-z0-9+.-]*:(?!\/\/)/i, `script-like scheme in ${JSON.stringify(href)}`);
    }
  });

  test('every link target is https:// or a same-site path', async () => {
    await fc.assert(safeTargets(INLINE), params(2_000));
  });

  // Proves this property can fail: each weakened copy of the pattern lets
  // through a link the real one refuses, and the generator must find it
  for (const [name, weakened] of [
    ['any scheme', INLINE.source.replace('(?:https:\\/\\/|', '(?:[a-z]+:|')],
    ['protocol-relative //host', INLINE.source.replace('\\/(?![/\\\\])', '\\/')],
    ['backslashes', INLINE.source.replace('[^)\\s\\\\]*', '[^)\\s]*')],
  ]) {
    test(`catches a pattern that allows ${name}`, async () => {
      assert.notEqual(weakened, INLINE.source, 'the weakened pattern must differ');
      await assert.rejects(fc.assert(safeTargets(new RegExp(weakened, 'g')), params(2_000)), /Property failed/,
        `the property missed a pattern that allows ${name}`);
    });
  }

  test('matching stays fast on long hostile input', async () => {
    await fc.assert(fc.property(fc.constantFrom(...fragments), fc.integer({ min: 1_000, max: 5_000 }), (piece, times) => {
      const started = performance.now();
      [...piece.repeat(times).matchAll(INLINE)];
      assert.ok(performance.now() - started < 250, `${times} x ${JSON.stringify(piece)} took too long`);
    }), params(60));
  });
});

describe('@mentions', () => {
  test('splitting keeps every character, in order', async () => {
    await fc.assert(fc.property(hostile, text => {
      const rebuilt = splitMentions(text).map(p => 'username' in p ? '@' + p.username : p.text).join('');
      assert.equal(rebuilt, text);
    }), params(2_000));
  });

  test('a mention is always a valid username', async () => {
    await fc.assert(fc.property(hostile, text => {
      for (const part of splitMentions(text)) {
        if ('username' in part) assert.match(part.username, /^[A-Za-z0-9]{3,24}$/);
      }
    }), params(2_000));
  });

  test('email addresses are not mentions', async () => {
    const local = fc.stringMatching(/^[A-Za-z0-9._]{1,20}$/);
    const domain = fc.domain();
    await fc.assert(fc.property(local, domain, (name, host) => {
      assert.deepEqual([...`write to ${name}@${host} today`.matchAll(MENTION_PATTERN)], []);
    }), params(500));
  });
});

describe('direct messages', () => {
  test('both members get the same conversation id', async () => {
    await fc.assert(fc.property(fc.string(), fc.string(), (a, b) => {
      assert.equal(conversationIdFor(a, b), conversationIdFor(b, a));
    }), params(1_000));
  });

  test('once 18, a member stays 18', async () => {
    const millis = fc.integer({ min: -4e12, max: 4e12 });
    await fc.assert(fc.property(millis, millis, fc.nat(4e12), (birth, now, later) => {
      if (isAdultAt(birth, now)) assert.ok(isAdultAt(birth, now + later));
    }), params(1_000));
  });
});

describe('ids that end up in URLs and document paths', () => {
  for (const [name, pattern] of [['organization slug', ORG_SLUG_PATTERN], ['post topic', TOPIC_PATTERN]]) {
    test(`an accepted ${name} needs no escaping and cannot climb a path`, async () => {
      const candidate = fc.oneof(hostile, fc.stringMatching(pattern));
      await fc.assert(fc.property(candidate, value => {
        if (!pattern.test(value)) return;
        assert.equal(encodeURIComponent(value), value);
        assert.ok(value !== '.' && value !== '..' && !value.includes('/'));
      }), params(1_000));
    });
  }
});
