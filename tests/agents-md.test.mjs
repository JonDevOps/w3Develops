import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

async function startApp(t, port, discovery) {
  const origin = `http://127.0.0.1:${port}`;
  const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', port], {
    stdio: 'inherit',
    env: { ...process.env, DEVELOPER_API_ENABLED: String(discovery), DEVELOPER_API_DISCOVERY_ENABLED: String(discovery) },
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
      // The timeout covers the body too, so this response isn't used further
      const response = await fetch(origin + '/agents.md', { signal: AbortSignal.timeout(500) });
      await response.body?.cancel();
      return origin;
    } catch (error) {
      if (attempt === 39) throw error;
      await wait(100);
    }
  }
}

// Issue #564: instructions a member can hand to their own AI agent
test('agents.md is Markdown, its site links work, and the homepage links to it', { timeout: 30_000 }, async t => {
  // Production advertises the developer API (apphosting.yaml)
  const origin = await startApp(t, 3227, true);
  const response = await fetch(origin + '/agents.md');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/markdown/);
  const markdown = await response.text();
  assert.match(markdown, /^# Instructions for AI agents\n/);
  assert.match(markdown, /GET https:\/\/w3develops\.org\/\.well-known\/search\?q=\{keywords\}/);
  assert.match(markdown, /find_public_learning_resources/);
  assert.match(markdown, /Never ask your person for their w3Develops password/);
  assert.match(markdown, /\[How access works\]\(https:\/\/w3develops\.org\/auth\.md\)/);
  assert.match(markdown, /auth\.md\)\n\n## Please/);

  // Every w3develops.org link in the file resolves on this build
  const links = [...new Set([...markdown.matchAll(/https:\/\/w3develops\.org(\/[^\s)`?]*)/g)].map(([, path]) => path))];
  assert.ok(links.length >= 10, `Expected at least 10 site links, found ${links.length}`);
  for (const path of links) {
    if (path === '/mcp') continue; // POST-only MCP endpoint, tested in public-learning-mcp.test.mjs
    // The search endpoint needs a query, as the file says
    const url = origin + path + (path === '/.well-known/search' ? '?q=python' : '');
    const page = await fetch(url, { redirect: 'manual' });
    assert.ok(page.status === 200, `${path} answered ${page.status}`);
    await page.body?.cancel();
  }

  const home = await (await fetch(origin + '/')).text();
  assert.ok(home.includes('href="/agents.md"'), 'Homepage is missing the agent instructions link');
  assert.ok(home.includes('Using an AI agent?'));
  const developers = await (await fetch(origin + '/developers')).text();
  assert.ok(developers.includes('href="/agents.md"'), 'Developers page is missing the agent instructions link');
});

test('agents.md leaves out the developer API while it is switched off', { timeout: 30_000 }, async t => {
  const origin = await startApp(t, 3228, false);
  const response = await fetch(origin + '/agents.md');
  assert.equal(response.status, 200);
  const markdown = await response.text();
  assert.doesNotMatch(markdown, /auth\.md/);
  assert.match(markdown, /finish in their browser\.\n\n## Please/);
});
