// Turns the security workflow's reports into one Markdown summary (issue
// #568), for the job summary and the security-summary artifact. It reads
// only what the scanners wrote and prints rule ids, locations and short
// advice: never secret values (Gitleaks runs with --redact), headers or
// response bodies.
//
//   node scripts/security/summarize.mjs reports > reports/summary.md
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'reports';
const path = name => join(dir, name);
const json = name => { try { return JSON.parse(readFileSync(path(name), 'utf8')); } catch { return null; } };
const clean = (text, max = 140) => String(text ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim().slice(0, max);
const firstSentence = text => clean(String(text ?? '').split(/(?<=\.)\s/)[0]);
const jobs = (() => { try { return JSON.parse(process.env.RESULTS ?? '{}'); } catch { return {}; } })();
const result = job => jobs[job]?.result ?? 'not run';
const icon = job => ({ success: '✅', failure: '❌', cancelled: '⚪', skipped: '⚪' })[result(job)] ?? '⚪';

const rows = [];
const details = [];

// Secrets
const gitleaks = json('gitleaks.sarif');
const leaks = gitleaks?.runs?.flatMap(run => run.results ?? []) ?? null;
rows.push([`${icon('secrets')} Secrets (Gitleaks)`, leaks === null ? 'no report' : `${leaks.length} finding(s)`, 'any new finding']);
if (leaks?.length) {
  details.push('### Secrets', '', 'Values are redacted. Rotate any real credential first, then remove it from the code.', '');
  for (const r of leaks.slice(0, 50)) {
    const loc = r.locations?.[0]?.physicalLocation;
    details.push(`- \`${clean(r.ruleId, 60)}\` in ${clean(loc?.artifactLocation?.uri, 100)}:${loc?.region?.startLine ?? '?'}`);
  }
  details.push('');
}

// Code
const semgrep = json('semgrep.json');
if (semgrep) {
  const bySeverity = {};
  for (const r of semgrep.results ?? []) bySeverity[r.extra?.severity] = (bySeverity[r.extra?.severity] ?? 0) + 1;
  const counts = Object.entries(bySeverity).map(([s, n]) => `${n} ${s.toLowerCase()}`).join(', ') || 'no findings';
  rows.push([`${icon('code')} Code (Semgrep CE)`, `${counts}; ${semgrep.paths?.scanned?.length ?? 0} files`, 'ERROR findings']);
  if (semgrep.results?.length) {
    details.push('### Code', '');
    for (const r of semgrep.results.slice(0, 50)) {
      details.push(`- **${clean(r.extra?.severity, 10)}** \`${clean(r.check_id.split('.').pop(), 80)}\` at ${clean(r.path, 100)}:${r.start?.line}: ${firstSentence(r.extra?.message)}`);
    }
    details.push('');
  }
} else rows.push([`${icon('code')} Code (Semgrep CE)`, 'no report', 'ERROR findings']);

// Dependencies
const audits = [['site', json('npm-audit.json')], ['functions', json('npm-audit-functions.json')]];
const auditText = audits.map(([name, a]) => {
  if (!a?.metadata) return `${name}: no report`;
  const v = a.metadata.vulnerabilities;
  return `${name}: ${v.critical} critical, ${v.high} high, ${v.moderate} moderate, ${v.low} low`;
}).join('; ');
rows.push([`${icon('dependencies')} Dependencies (npm audit, shipped code)`, auditText, 'high or critical']);
for (const [name, a] of audits) {
  const listed = Object.entries(a?.vulnerabilities ?? {});
  if (!listed.length) continue;
  details.push(`### Dependencies (${name})`, '');
  for (const [pkg, v] of listed.slice(0, 30)) {
    details.push(`- **${clean(v.severity, 10)}** ${clean(pkg, 60)}: ${v.fixAvailable ? 'a fix is available (`npm audit fix` or a Dependabot update)' : 'no fix yet; check whether the code path is reachable'}`);
  }
  details.push('');
}

// Fuzz
const fuzz = json('fuzz.json');
const known = Object.entries(fuzz?.known ?? {});
rows.push([`${icon('dynamic')} Fuzz (fast-check, local build)`, fuzz ? (known.length ? `baseline findings hit: ${known.map(([id, k]) => `${id} (${k.count})`).join(', ')}` : 'no baseline findings hit') : 'no report', 'any new failure']);
if (existsSync(path('fuzz.log'))) {
  const failures = readFileSync(path('fuzz.log'), 'utf8').split('\n').filter(line => /Counterexample|\[cause\]|server error|leaked/.test(line));
  if (failures.length) {
    details.push('### Fuzz failures', '', 'Replay a failure locally with the printed seed: `FUZZ_SEED=<seed> npm run test:fuzz`.', '');
    for (const line of failures.slice(0, 20)) details.push(`- ${clean(line, 200)}`);
    details.push('');
  }
}

// Schemathesis
const suites = existsSync(dir) ? readdirSync(dir).filter(name => name.startsWith('schemathesis-')) : [];
const schemaText = suites.map(name => {
  const file = readdirSync(path(name)).find(f => f.endsWith('.xml'));
  if (!file) return `${name.slice(13)}: no report`;
  const xml = readFileSync(join(dir, name, file), 'utf8');
  const tests = [...xml.matchAll(/<testcase\b[^>]*name="([^"]*)"/g)].length;
  const failed = [...xml.matchAll(/<testcase\b[^>]*name="([^"]*)"[^>]*>\s*<(?:failure|error)\b[^>]*message="([^"]*)"/g)];
  if (failed.length) {
    details.push(`### Schemathesis (${name.slice(13)})`, '');
    for (const [, test, message] of failed.slice(0, 20)) details.push(`- ${clean(test, 80)}: ${clean(message, 160)}`);
    details.push('');
  }
  return `${name.slice(13)}: ${tests - failed.length}/${tests} operations pass`;
}).join('; ');
rows.push([`${icon('dynamic')} API schemas (Schemathesis, local build)`, schemaText || 'no report', 'any failure']);

// ZAP
const zap = json('zap.json');
const alerts = zap?.site?.flatMap(site => site.alerts ?? []) ?? null;
const risk = { 3: 'High', 2: 'Medium', 1: 'Low', 0: 'Info' };
if (alerts) {
  const byRisk = {};
  for (const a of alerts) byRisk[risk[a.riskcode]] = (byRisk[risk[a.riskcode]] ?? 0) + 1;
  rows.push([`${icon('dynamic')} Passive scan (ZAP baseline, local build)`, Object.entries(byRisk).map(([r, n]) => `${n} ${r.toLowerCase()}`).join(', ') || 'no alerts', 'High alerts']);
  if (alerts.length) {
    details.push('### ZAP alerts', '', 'Triage each alert; add a reasoned line to `.zap/rules.tsv` only for confirmed false positives.', '');
    for (const a of [...alerts].sort((x, y) => y.riskcode - x.riskcode).slice(0, 40)) {
      const url = clean(a.instances?.[0]?.uri, 100);
      details.push(`- **${risk[a.riskcode]}** ${clean(a.name, 80)} (rule ${clean(a.pluginid, 10)}, ${a.instances?.length ?? 0} URL(s), e.g. ${url}): ${firstSentence(String(a.solution ?? '').replace(/<[^>]+>/g, ' '))}`);
    }
    details.push('');
  }
} else rows.push([`${icon('dynamic')} Passive scan (ZAP baseline, local build)`, 'no report', 'High alerts']);

const out = [
  '## Security checks',
  '',
  `Depth: **${process.env.DEPTH ?? 'quick'}**. Every dynamic check ran against a local build with the Firebase emulators; nothing was sent to the live site.`,
  '',
  '| Check | Result | Blocks the merge on |',
  '| --- | --- | --- |',
  ...rows.map(r => `| ${r.join(' | ')} |`),
  '',
  ...details,
  '### Run locally',
  '',
  'See docs/SECURITY_TESTING.md. In short: `npm run test:security`, `npm run build && npm run test:fuzz`, `npm run security:dynamic` (needs Docker), and `npm run test:rules`.',
];
console.log(out.join('\n'));
