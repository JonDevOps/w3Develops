# Security and fuzz testing

How w3develops.org tests itself for security problems (issue #568): what
runs, when, against what, what blocks a merge, and how to read and act on
the results. Everything here is free: open-source tools on GitHub's hosted
runners, which cost nothing for this public repository.

To report a vulnerability, follow [SECURITY.md](../.github/SECURITY.md)
instead of opening an issue.

## What runs

The [Security workflow](../.github/workflows/security.yml) runs on every pull
request and push to `main` (quick), every Monday at 06:17 UTC (deep), and on
demand from the Actions tab (deep by default).

| Check | Tool | Quick (PRs, pushes) | Deep (weekly, manual) | Blocks on |
| --- | --- | --- | --- | --- |
| Secrets | [Gitleaks](https://github.com/gitleaks/gitleaks) 8.30.1, redacted | new commits only | all history | any finding not in the baseline |
| Code | [Semgrep CE](https://github.com/semgrep/semgrep) 1.188.0 (JavaScript, TypeScript, React, Next.js and GitHub Actions rules) | whole repo | whole repo | ERROR findings |
| Dependencies | `npm audit` on both lockfiles, shipped code only | yes | yes | high or critical advisories |
| Validators | fast-check property tests (`tests/security/properties.test.mjs`) | 60 to 2,000 cases each | same | any failure |
| HTTP fuzz | fast-check against a local build (`tests/security/http-fuzz.test.mjs`) | 40 cases per property | 1,000 | any failure not in the baseline |
| API schemas | [Schemathesis](https://github.com/schemathesis/schemathesis) 4.35.2 on `/openapi.json` and the developer API spec | 25 examples | 200 | any failure |
| Firestore and Storage rules | fast-check in the emulators (`tests/rules/fuzz.test.mjs`) | runs in CI with `npm run test:rules` | same | any failure |

The passive [ZAP](https://www.zaproxy.org/) scan of the same local build is
its own workflow, [ZAP baseline](../.github/workflows/zap.yml): weekly, on
demand, and on pull requests that change `next.config.*`, `apphosting.yaml`
or `tests/security/`. It fails on high-severity alerts, and its plan is
`tests/security/zap.yaml`.

Each job has a timeout, the workflow cancels superseded runs, the token is
read-only, actions are pinned to commits, and scanner images are pinned to
digests. Pull requests from forks run the same checks with no secrets: none
of the jobs uses one.

## Isolation: nothing touches the live site

- **Local targets only.** The fuzz tests and Schemathesis only ever target
  `127.0.0.1`, as does the ZAP workflow. `tests/security/oracle.mjs` refuses any other host,
  whatever `FUZZ_TARGET` says, and `tests/security/oracle.test.mjs` proves it
  refuses the live site, App Hosting, cloud metadata addresses and look-alike
  hosts. There is no setting for a staging target; add one only with an
  isolated staging project holding synthetic data, and extend the allowlist
  and its tests in the same change.
- **Disposable data.** The dynamic checks run inside
  `firebase emulators:exec`, and the server starts with
  `FIREBASE_CONFIG` pointing the Admin SDK at the emulators, without
  `GOOGLE_APPLICATION_CREDENTIALS`. Every database call lands in a throwaway
  emulator. The scripts refuse to start if the emulator addresses aren't
  loopback.
- **No real side effects.** No production credentials exist in the
  workflow. Sign-ins the fuzzer sends are forged and fail. The browser error
  endpoint only logs to the job's console. The server may still fetch the
  public RSS feeds it reads during a normal build.
- **Cloudflare is untouched.** Nothing here changes or bypasses the edge;
  the live site's protections stay as they are.

## Run it locally

You need Node 24, Java 21 (for the emulators) and, for the scanner images,
Docker.

```bash
npm run test:security                      # validator properties and gate self-tests, about a second
npm run build && npm run test:fuzz         # HTTP fuzz against the build, about 20 seconds
FUZZ_RUNS=1000 npm run test:fuzz           # as deep as the weekly run, about 2 minutes
FUZZ_SEED=12345 npm run test:fuzz          # replay a failure with the seed it printed
npm run test:api-schemas                   # Schemathesis (Docker)
npm run test:rules                         # rules tests, including the rules fuzz
gitleaks git --redact --config .gitleaks.toml .   # secrets, if you have Gitleaks
```

The emulators use ports 8080 (Firestore), 9099 (Auth) and 4400 to 4500. If
another project's emulator holds them, stop it or run with a temporary
`firebase.json` that moves the ports.

## Reports

Each job uploads its raw reports as an artifact, kept for 30 days:
`security-secrets` (SARIF), `security-code` (JSON and SARIF),
`security-dependencies` (JSON) and `security-dynamic` (fuzz JSON and log,
Schemathesis JUnit). The ZAP workflow uploads `zap-baseline-report`. The `security-summary`
artifact and the run's summary page combine them into one Markdown table
with each finding's severity, location and suggested fix.

Reports hold rule ids, file locations, local URLs and advice. Gitleaks runs
with `--redact`, and the summary never copies headers, bodies or evidence
strings. Even so, discuss a confirmed vulnerability privately (see
SECURITY.md), not in a public issue.

To read a failure:

1. Open the failed job's log for the exact case. fast-check prints the seed,
   the path and the smallest input that fails.
2. Reproduce it locally with the command above (`FUZZ_SEED=...` for a fuzz
   failure).
3. Fix the cause and keep the failing input as a regression case, or, if it
   is a false positive or an accepted risk, add it to the baseline with a
   reason, as described next.

## Gate policy and baseline

A check blocks a merge only for a new, deterministic problem or a confirmed
high or critical finding. Everything else is reported. Known items are
listed in reviewed files, each with its reason:

- **Gitleaks:** `.gitleaks.toml` allowlists values that are public by design
  and still in the code (the Firebase web config, the IndexNow key, the
  canary signing key id, the Brave verification token, the Cloudflare Web
  Analytics site token, localStorage key names). `.gitleaksignore` lists
  one-off historical findings by fingerprint. A real leak is never
  allowlisted: rotate it, then remove it.
- **Semgrep:** ERROR blocks; WARNING and INFO are reported only.
- **npm audit:** high and critical in shipped dependencies block;
  development-only tools and lower severities are left to Dependabot.
- **HTTP fuzz:** `KNOWN_FINDINGS` in `tests/security/oracle.mjs`. The run
  reports how often it hit each one, and the entry comes out when its fix
  lands.
- **ZAP:** high-severity alerts block, in the ZAP workflow (see
  `tests/security/summarize-zap.mjs`).

### Proof that the gate can fail

- `tests/security/properties.test.mjs` runs the Markdown link property
  against three deliberately weakened copies of the link pattern and
  requires each to be caught. These mutation checks caught two weaknesses in
  this suite while it was being written.
- `tests/security/oracle.test.mjs` feeds the leak checks real-looking leaks
  and normal pages, and the baseline both a known and an unknown 500.
- `tests/rules/fuzz.test.mjs` started as a failing test against the old
  feedback rule (see W3-SEC-002 below) and passes with the fix.
- Gitleaks with this repository's config exits 1 on a planted fake GitHub
  token or unknown key.
- To see the fuzz gate fail locally, delete `src/proxy.ts`, rebuild and run
  `npm run test:fuzz`: the malformed-escape property fails on the first page.

## Coverage

| Area | Covered by |
| --- | --- |
| Public search, MCP and A2A endpoints | HTTP fuzz: hostile query strings, bodies, content types and origins |
| OAuth (`/oauth/*`) and the developer API | HTTP fuzz (forged tokens, malformed forms), Schemathesis (unauthenticated requests), `tests/developer-api.test.mjs` (signed-in flow) |
| Sign-in protected endpoints (`/api/indexnow`, `/api/revalidate/feed`, `/api/developer/access`) | HTTP fuzz with forged and malformed sign-ins |
| Browser error reports (`/api/client-errors`) | HTTP fuzz |
| Dynamic pages (feed posts, profiles, groups, docs and others) | HTTP fuzz with hostile ids, raw and encoded, malformed escapes and other methods; property tests of the proxy's matcher (`tests/security/proxy-matcher.test.mjs`) |
| Member content shown on the site | Property tests: Markdown links, @mentions, slugs and topics |
| Firestore and Storage rules | 272 example tests plus the rules fuzz: anonymous writes, unnamed collections, server-only collections, other members' profiles and feedback, email on profiles, uploads |
| Headers and page responses | ZAP baseline, plus the existing CSP and Onion-Location tests |
| Secrets, code patterns, dependencies | Gitleaks, Semgrep CE, npm audit |

### Not covered, and why

- **RESTler.** It learns request sequences for stateful APIs that create and
  read back resources. The site's HTTP APIs are read-only or take a single
  bounded request, so Schemathesis and the fast-check fuzzer cover them at a
  fraction of the setup (RESTler needs .NET and a compile step).
- **Trivy.** Its added value over `npm audit` and Semgrep is container and
  infrastructure-as-code scanning, and this repository has no Dockerfiles,
  Terraform or Kubernetes files. Scanning the lockfiles twice would only
  duplicate `npm audit` and Dependabot.
- **Active ZAP scans.** Only the passive baseline runs. An active scan would
  need a target built for it, and the live site is never scanned.
- **Cloud Functions.** The one callable function (`setModerator`) is
  admin-only and validates its input. The rest are Firestore triggers and
  schedules that no visitor can call directly; their writes go through the
  rules covered above.
- **Signed-in API fuzzing.** The fuzzer has no valid member sign-in or
  developer token, so it tests the refusal paths. The signed-in developer
  API flow is covered by `tests/developer-api.test.mjs`.

## Known findings

| Id | Severity | Status | Finding |
| --- | --- | --- | --- |
| W3-SEC-001 | Low | Fixed | Any dynamic path with malformed percent-encoding, like `/feed/%ff` or `/oauth/%ff`, answered 500 instead of 400, on the live site too: Next.js fails to decode the route parameter before page code runs. `src/proxy.ts` now answers 400. It runs only for paths with a `%` that doesn't start a plain ASCII escape, so normal pages never go through it: App Hosting's CDN [doesn't cache pages that a proxy covers](https://firebase.google.com/docs/app-hosting/optimize-cache). Next.js also copies the body of every request a proxy matches into memory first, so `next.config.js` cuts that copy from 10 MB to 1 KB. Regression tests: the HTTP fuzz (malformed escapes get 400) and `tests/security/proxy-matcher.test.mjs`. |
| W3-SEC-002 | Low | Fixed in `firestore.rules` | Feedback documents used `allow write`, so any signed-in member who knew another member's feedback id could overwrite it. Now feedback can only be created. Rules deploy separately from the site, so the fix is live only after `firebase deploy --only firestore:rules`. Regression test: `tests/rules/fuzz.test.mjs`. |
| W3-SEC-003 | Medium | Fixed | Pages with `generateStaticParams` (study groups, meetups, jobs, competitions, book clubs, profiles, news posts, docs and others, 12 page types in all) cache a rendering for every id requested, including ids that don't exist. Next.js also wrote each one to disk, about 38 KB in 5 or 6 files per id, and it never removes the files. [App Hosting keeps them in the instance's memory](https://firebase.google.com/docs/app-hosting/configure-server-caching) (512 MB by default), so a stream of made-up ids could make an instance run out and restart. `next.config.js` now sets `experimental.isrFlushToDisk: false`, Google's documented fix, which keeps the cache in memory only, up to 50 MB. On a standalone build, 300 made-up addresses left no files instead of 1,460, the server's memory stopped growing after about 2,000, and real pages still came from the cache. Regression test: `tests/security/isr-cache.test.mjs`. |
| W3-SEC-004 | Info | Accepted | Git history from late 2025 holds a `firebase-debug.log` with a Cloud Workstations access token that expired on 2025-11-03. The file is now ignored by git. |
| W3-SEC-005 | Info | Mitigated at the edge | An HTTP `TRACE` request to a route handler (like `/mcp`, `/a2a` or `/oauth/token`) or a file in `public/` (like `/robots.txt`) answers 500 from a local build: Node's fetch library refuses to build a request with that method, so Next.js fails before any route code runs. The live site answers `TRACE` with 405 at the edge, so it never reaches the app. Found by Schemathesis, which `tests/security/schemathesis.toml` now tells to skip `TRACE`. It skips `QUERY` too: Next.js refuses methods it doesn't know with 400 before any route code runs, which is safe but not the 405 that Schemathesis expects. The other undeclared methods are still checked. |
