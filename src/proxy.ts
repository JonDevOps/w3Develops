import { NextResponse, type NextRequest } from 'next/server';

// Runs before the pages with an id in their path (W3-SEC-001 in
// docs/SECURITY_TESTING.md):
// - A path with malformed percent-encoding, like /feed/%ff, gets 400. Next.js
//   would otherwise fail to decode the id and answer 500.
// - Only GET and HEAD reach these pages; other methods get 405. None of them
//   takes a form or a server action.
//
// Only these page paths are matched. Next.js copies the body of every request
// a proxy matches into memory first, and hands the route only that copy.
// next.config.js cuts the copy to 1 KB (proxyClientMaxBodySize), so a route
// that takes a body must never be matched here: it would lose the rest. The
// API routes (/mcp, /a2a, /oauth, /api) cap their bodies themselves.
// tests/security/proxy-matcher.test.mjs checks this list against src/app.
export const config = {
  matcher: [
    '/book-clubs/:path+',
    '/careers/apply/:path+',
    '/competitions/:path+',
    '/docs/:path*',
    '/feed/:path+',
    '/groupprojects/:path+',
    '/job-board/:path+',
    '/meetups/:path+',
    '/mentorships/:path+',
    '/news/articles/:path+',
    '/news/posts/:path+',
    '/orgs/:path+',
    '/pairings/:path+',
    '/studygroups/:path+',
    '/tutorships/:path+',
    '/u/:path+',
    '/users/:path+',
  ],
};

const plain = (status: number, text: string, headers: Record<string, string> = {}) =>
  new NextResponse(text + '\n', {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });

export function proxy(request: NextRequest) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return plain(405, 'Method not allowed', { Allow: 'GET, HEAD' });
  }
  try {
    decodeURIComponent(request.nextUrl.pathname);
  } catch {
    return plain(400, 'Bad request: the address has malformed percent-encoding');
  }
  return NextResponse.next();
}
