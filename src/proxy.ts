import type { NextRequest } from 'next/server';

// Answers 400 for an address with malformed percent-encoding, like /feed/%ff
// (W3-SEC-001 in docs/SECURITY_TESTING.md). Next.js would otherwise fail to
// decode the id in the path and answer 500.
//
// The matcher picks out paths with a % that doesn't start a plain ASCII
// escape, which covers every malformed one. Normal addresses must never match:
// App Hosting's CDN doesn't cache pages that a proxy covers, and Next.js hands
// a matched route only the first 1 KB of the body (proxyClientMaxBodySize in
// next.config.js). It ends in [^]* because .* gets slow on a long path with an
// encoded newline.
export const config = {
  matcher: ['/(.*%(?![0-7][0-9A-Fa-f])[^]*)'],
};

export function proxy(request: NextRequest) {
  try {
    decodeURIComponent(request.nextUrl.pathname);
  } catch {
    return new Response('Bad request: the address has malformed percent-encoding\n', {
      status: 400,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
}
