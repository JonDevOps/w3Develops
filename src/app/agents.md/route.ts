import { PUBLIC_MCP_PATH, PUBLIC_MCP_TOOL } from '@/lib/public-mcp-metadata';
import { PUBLIC_SEARCH_DOC, PUBLIC_SEARCH_URL, SEARCH_QUERY_MAX } from '@/lib/public-search';
import { SITE_NAME, SITE_URL } from '@/lib/site-pages';
import { consentPath, discoveryEnabled, scope } from '@/lib/developer-api/config';

// Instructions a member can hand to their own AI agent (issue #564), linked
// from the homepage. It only describes what already exists: public search,
// the MCP server, the Agent Skill, the public API and the consent-based
// developer API. Anything that changes an account stays with the person.

// The developer API is advertised only while its runtime flag is on (like
// /auth.md), so this is built per request, not at deploy time
export const dynamic = 'force-dynamic';

const SKILL_URL = `${SITE_URL}/.well-known/agent-skills/find-w3develops-learning/SKILL.md`;

function buildAgentInstructions(): string {
  return `# Instructions for AI agents

You're helping someone use ${SITE_NAME} (${SITE_URL}), a free developer community with remote study groups, group projects, mentorship and events. This page says what you can do for them, and what they need to do themselves.

## What you can do without signing in

- **Search public learning resources and guides:** \`GET ${PUBLIC_SEARCH_URL}?q={keywords}\`, with 1 to ${SEARCH_QUERY_MAX} characters of keywords. Results are Markdown links with short descriptions. [How search works](${PUBLIC_SEARCH_DOC})
- **Connect over MCP:** add \`${SITE_URL}${PUBLIC_MCP_PATH}\` as a Streamable HTTP server and call the read-only \`${PUBLIC_MCP_TOOL}\` tool. [Server card](${SITE_URL}${PUBLIC_MCP_PATH}/server-card)
- **Use the Agent Skill:** [find-w3develops-learning](${SKILL_URL})
- **Call the public API:** \`GET ${SITE_URL}/api/v1/resources\`, described by [the OpenAPI file](${SITE_URL}/openapi.json)
- **Search from a terminal:** [CLI setup](${SITE_URL}/developers#cli) shows how to run a public search with Node.js 24 or later. Ask before downloading or installing software on the person's computer.
- **Read any public page.** [llms.txt](${SITE_URL}/llms.txt) lists the site's sections, and [home.md](${SITE_URL}/home.md) is the homepage in Markdown.

## Help someone sign in

If the person asks, open [Sign in](${SITE_URL}/login) or [Create an account](${SITE_URL}/signup) in their browser and hand control back to them. They complete registration, sign in and decide what to approve.

A signed-in browser can change account settings and send messages. Never ask for or use their password, verification codes, session cookies or access tokens.
${discoveryEnabled() ? `
## Read the study-group directory with permission

1. The member must [request developer access](${SITE_URL}${consentPath}) and get approval from a maintainer.
2. If the approved member asks for a directory lookup, run \`w3develops study-groups\` with the installed CLI or \`node packages/cli/w3develops.mjs study-groups\` from the official repository root on their computer. Pause while they sign in and choose **Allow access** or **Decline** in their browser.
3. If they approve, use the returned JSON summaries for the requested lookup. The CLI gets read-only \`${scope}\` access. If they decline or the request times out, stop.

[How access works](${SITE_URL}/auth.md)
` : ''}
## Account actions

- To join a group, post or send a message, give the person the relevant page and let them complete the action.
- Check the group's or event's page for current availability before suggesting it.
- Follow the site's [content-use policy](${SITE_URL}/robots.txt) and the [Code of Conduct](${SITE_URL}/code-of-conduct).
`;
}

export function GET() {
  return new Response(buildAgentInstructions(), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
