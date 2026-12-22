// Next.js must not write the pages it caches to disk (W3-SEC-003, issue
// #568). It caches a page for every id it's asked for, made up or not, and
// never removes the files, which App Hosting keeps in the server's memory.
// Run with: npm run test:security
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

test('cached pages stay off the disk', () => {
  const { experimental } = require('../../next.config.js');
  assert.equal(experimental?.isrFlushToDisk, false);
});

// The setting is experimental, and Next.js only warns about settings it
// doesn't know, so an upgrade that renames it would quietly undo the fix
test('Next.js still has the setting', () => {
  const { defaultConfig } = require('next/dist/server/config-shared');
  assert.ok('isrFlushToDisk' in defaultConfig.experimental, 'find its replacement and update next.config.js');
});
