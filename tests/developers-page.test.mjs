import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

async function startApp(t, port, pilot, discovery) {
  const origin = `http://127.0.0.1:${port}`;
  const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', port], {
    stdio: 'inherit',
    env: {
      ...process.env,
      DEVELOPER_API_ENABLED: String(pilot),
      DEVELOPER_API_DISCOVERY_ENABLED: String(discovery),
    },
  });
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
      const page = await fetch(origin + '/developers', { signal: AbortSignal.timeout(500) });
      assert.equal(page.status, 200);
      return { origin, html: await page.text() };
    } catch (error) {
      if (attempt === 39) throw error;
      await wait(100);
    }
  }
}

test('the Developers page links to usable public tools when the pilot is off', { timeout: 30_000 }, async t => {
  const { origin, html } = await startApp(t, 3219, false, false);
  assert.match(html, /<h1[^>]*>Developers<\/h1>/);
  assert.ok(html.includes('id="cli"'));
  assert.ok(html.includes('Copy setup') && html.includes('Copy search'));
  assert.ok(html.includes('https://github.com/w3develops/w3Develops.git w3develops-cli'));
  assert.ok(html.includes('git sparse-checkout set packages/cli'));
  assert.ok(html.includes('node packages/cli/w3develops.mjs search &quot;JavaScript study groups&quot; --json'));
  for (const route of [
    '/api/v1/resources',
    '/.well-known/search?q=study%20groups',
    '/openapi.json',
    '/.well-known/api-catalog',
    '/mcp/server-card',
    '/.well-known/agent-skills/find-w3develops-learning/SKILL.md',
    '/.well-known/agent-card.json',
  ]) {
    assert.ok(html.includes(`href="${route}"`), `Missing portal link to ${route}`);
    const response = await fetch(origin + route);
    assert.equal(response.status, 200, route);
    if (route.startsWith('/.well-known/search?')) {
      assert.match(await response.text(), /w3develops\.org\/docs\/guides\/study-groups/);
    } else {
      await response.body?.cancel();
    }
  }
  assert.match(html, /https:\/\/w3develops\.org\/mcp/);
  assert.doesNotMatch(html, /href="\/mcp"/);
  assert.doesNotMatch(html, /href="\/developer\/access"|href="\/auth\.md"|w3develops(?:\.mjs)? study-groups/);

  const contributorDocs = await fetch(origin + '/docs/contributing/overview');
  assert.equal(contributorDocs.status, 200);
  assert.match(await contributorDocs.text(), /href="\/developers"[^>]*>Developer resources/);
});

test('the Developers page reflects the pilot and discovery runtime flags', { timeout: 30_000 }, async t => {
  await t.test('intake only', async t => {
    const { html } = await startApp(t, 3220, true, false);
    assert.match(html, /href="\/developer\/access"/);
    assert.doesNotMatch(html, /href="\/auth\.md"|href="\/api\/developer\/v1\/openapi\.json"|w3develops(?:\.mjs)? study-groups/);
  });

  await t.test('intake and discovery', async t => {
    const { origin, html } = await startApp(t, 3221, true, true);
    assert.match(html, /<code>w3develops study-groups<\/code>/);
    assert.ok(html.includes('node packages/cli/w3develops.mjs study-groups'));
    for (const route of ['/developer/access', '/auth.md', '/api/developer/v1/openapi.json']) {
      assert.ok(html.includes(`href="${route}"`), `Missing portal link to ${route}`);
      const response = await fetch(origin + route);
      assert.equal(response.status, 200, route);
      await response.body?.cancel();
    }
  });
});
