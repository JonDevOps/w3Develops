// What the fuzz tests treat as a failure beyond the status code, and the
// target allowlist that keeps them off the live site (issue #568).

// Fuzz traffic may only go to this machine. Anything else fails closed,
// whatever FUZZ_TARGET says: no live, staging or third-party hosts.
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function assertLocalTarget(url) {
  const target = new URL(url);
  if (!['http:', 'https:'].includes(target.protocol) || !LOCAL_HOSTS.has(target.hostname)) {
    throw new Error(`Refusing to fuzz ${target.origin}: only 127.0.0.1, localhost and [::1] are allowed`);
  }
}

// Signs that an error leaked internals to the caller
const LEAKS = [
  ['a stack frame', /\bat (?:async )?[\w$.<>[\] ]+ \((?:file:\/\/|\/|node:|webpack)[^)]*:\d+:\d+\)/],
  ['a stack frame', /^\s*at (?:file:\/\/|\/|node:internal)/m],
  ['a server path', /(?:\/Users\/|\/home\/runner\/|\/workspace\/|webpack-internal:|\/\.next\/server\/)/],
  ['a dependency path', /node_modules\/(?!next\/dist\/client)/],
  ['an error class and message', /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|FirebaseError|FirestoreError): /],
  ['a credential', /-----BEGIN [A-Z ]*PRIVATE KEY-----|"private_key"\s*:|GOOGLE_APPLICATION_CREDENTIALS/],
  ['an emulator address', /FIRESTORE_EMULATOR_HOST|FIREBASE_AUTH_EMULATOR_HOST/],
];

/** The first kind of leak found in text, or null */
export function leaks(text) {
  for (const [kind, pattern] of LEAKS) if (pattern.test(text)) return kind;
  return null;
}

// The baseline: confirmed findings that are triaged and tracked, so the fuzz
// gate reports them without failing. Each entry is in
// docs/SECURITY_TESTING.md under "Known findings". Anything not listed here
// fails the run. Remove an entry when its fix lands.
const decodes = path => { try { decodeURIComponent(path); return true; } catch { return false; } };
export const KNOWN_FINDINGS = [
  {
    id: 'W3-SEC-001',
    severity: 'low',
    // src/proxy.ts answers 400 for the pages; /oauth stays outside the proxy,
    // which would read every request body into memory first
    summary: 'An /oauth path with malformed percent-encoding (like /oauth/%ff) answers 500 instead of 400',
    matches: ({ status, pathname }) => status === 500 && pathname.startsWith('/oauth/') && !decodes(pathname),
  },
];

/** The baseline entry a response falls under, or null */
export function knownFinding(response) {
  return KNOWN_FINDINGS.find(finding => finding.matches(response)) ?? null;
}
