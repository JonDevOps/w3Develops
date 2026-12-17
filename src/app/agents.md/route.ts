import { PUBLIC_MCP_PATH, PUBLIC_MCP_TOOL } from '@/lib/public-mcp-metadata';
import { PUBLIC_SEARCH_DOC, PUBLIC_SEARCH_URL, SEARCH_QUERY_MAX } from '@/lib/public-search';
import { SITE_NAME, SITE_URL } from '@/lib/site-pages';
import { discoveryEnabled } from '@/lib/developer-api/config';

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
- **Read any public page.** [llms.txt](${SITE_URL}/llms.txt) lists the site's sections, and [home.md](${SITE_URL}/home.md) is the homepage in Markdown.

## What your person does themselves

- **Signing up, signing in, joining a group, posting and messaging.** There's no API for these, and agents can't create accounts. Send your person the link, such as ${SITE_URL}/signup or a group's page, and let them finish in their browser.
${discoveryEnabled() ? `- **Reading the study-group directory through the API.** A member requests developer API access, a maintainer approves it, and then the ${SITE_NAME} CLI asks the member for consent in their browser. [How access works](${SITE_URL}/auth.md)\n` : ''}
## Please

- Never ask your person for their ${SITE_NAME} password, and don't sign in for them.
- Search results and listings don't say whether a group or event has room. Check its page and let your person decide.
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
