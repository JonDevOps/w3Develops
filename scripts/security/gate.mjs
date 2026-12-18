// The merge gate for scanner reports (issue #568): exits 1 when a report has
// findings at or above the blocking level. Lower findings are reported in the
// summary but do not block. See docs/SECURITY_TESTING.md, "Gate policy".
//
//   node scripts/security/gate.mjs semgrep reports/semgrep.json
//   node scripts/security/gate.mjs npm-audit reports/npm-audit.json [more.json]
//   node scripts/security/gate.mjs zap reports/zap.json
import { existsSync, readFileSync } from 'node:fs';

const [tool, ...files] = process.argv.slice(2);
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const blocking = [];

for (const file of files) {
  if (!existsSync(file)) {
    blocking.push(`${file} is missing, so the scan did not finish`);
    continue;
  }
  const report = read(file);
  if (tool === 'semgrep') {
    for (const r of report.results ?? []) {
      if (r.extra?.severity === 'ERROR') blocking.push(`${r.check_id} at ${r.path}:${r.start?.line}`);
    }
    if ((report.results ?? []).length === 0 && (report.paths?.scanned ?? []).length === 0) blocking.push('Semgrep scanned no files');
  } else if (tool === 'npm-audit') {
    if (report.error) blocking.push(`${file}: npm audit failed (${report.error.code ?? 'error'})`);
    for (const [name, v] of Object.entries(report.vulnerabilities ?? {})) {
      if (v.severity === 'high' || v.severity === 'critical') blocking.push(`${name} (${v.severity}) in ${file}`);
    }
  } else if (tool === 'zap') {
    for (const site of report.site ?? []) {
      for (const alert of site.alerts ?? []) {
        if (alert.riskcode === '3') blocking.push(`${alert.name} (ZAP rule ${alert.pluginid})`);
      }
    }
  } else {
    console.error(`Unknown tool ${tool}`);
    process.exit(2);
  }
}

if (blocking.length) {
  console.error(`${tool}: ${blocking.length} blocking finding(s):`);
  for (const line of blocking) console.error(`  - ${line}`);
  process.exit(1);
}
console.log(`${tool}: no blocking findings`);
