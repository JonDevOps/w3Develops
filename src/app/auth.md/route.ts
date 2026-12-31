import {
  clientId, consentPath, discoveryEnabled, issuer, json, privateHeaders, scope,
  studyGroupsMetadataPath, studyGroupsResource, tokenLifetime,
} from '@/lib/developer-api/config';

export const dynamic = 'force-dynamic';

export function GET() {
  if (!discoveryEnabled()) return json({ error: 'not_found' }, 404);

  const origin = issuer();
  const content = [
    '# auth.md',
    '',
    'The w3Develops developer API uses an approved OAuth client and member consent. Automated account creation and agent self-registration are unavailable.',
    '',
    '## Request access',
    '',
    `An existing member can sign in and [request developer API access](${origin}${consentPath}). A maintainer must approve the request before the member can authorize the client.`,
    '',
    '## Authorize the CLI',
    '',
    `An approved member can run the CLI or ask a local agent to run it on the same computer. Follow [CLI setup](${origin}/developers#cli) to try a public search first.`,
    '',
    '- From the repository root, run \`node packages/cli/w3develops.mjs study-groups\`.',
    '- With the installed command, run \`w3develops study-groups\`.',
    '',
    `If the registered w3Develops CLI (client ID \`${clientId}\`) cannot open the browser, the member can open the link printed in the terminal on that computer.`,
    '',
    'The member signs in privately and chooses **Allow access** or **Decline**. The agent must wait for that choice. Never share passwords, verification codes, cookies or tokens with the agent.',
    '',
    `After approval, the CLI uses OAuth authorization code with S256 PKCE for the read-only \`${scope}\` scope. It prints a page of study-group summaries as JSON and requests token revocation when finished. If the member declines or the request times out, stop without retrying.`,
    '',
    `- [OAuth authorization server metadata](${origin}/.well-known/oauth-authorization-server)`,
    `- [OAuth protected resource metadata](${origin}${studyGroupsMetadataPath})`,
    `- [Protected study-group directory](${studyGroupsResource()})`,
    '',
    `The CLI uses a bearer token that expires after ${tokenLifetime / 60} minutes. Members can revoke access from the [developer access page](${origin}${consentPath}).`,
    '',
  ].join('\n');

  return new Response(content, {
    headers: { ...privateHeaders, 'Content-Type': 'text/markdown; charset=utf-8' },
  });
}
