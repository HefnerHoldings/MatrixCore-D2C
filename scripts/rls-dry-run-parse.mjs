#!/usr/bin/env node
// Task #3099 — Parser for rls-dry-run.sh.
//
// Leser test-output-loggen, grupperer Postgres RLS-feil ("row-level
// security", "permission denied for row", "new row violates row-level
// security") og forsøker å koble hver feil til en rute / fil basert på
// stack-trace-konteksten. Skriver en kort menneskelig rapport til stdout.
//
// Bruk:
//   node scripts/rls-dry-run-parse.mjs <log-fil> <test-exit-kode>

import fs from "node:fs";
import path from "node:path";

const [, , logPath, exitArg] = process.argv;
if (!logPath) {
  console.error("Mangler argument: <log-fil>");
  process.exit(2);
}
if (!fs.existsSync(logPath)) {
  console.error(`Fant ikke logg: ${logPath}`);
  process.exit(2);
}
const exitCode = Number.parseInt(exitArg ?? "0", 10) || 0;
const content = fs.readFileSync(logPath, "utf8");
const lines = content.split(/\r?\n/);

const RLS_PATTERN =
  /(row-level security|permission denied for row|new row violates row-level security|policy for relation)/i;
const ROUTE_PATTERN = /server\/(routes|services|middleware|scheduler)\/([^\s:)"']+)/;
const TEST_FILE_PATTERN = /server\/__tests__\/[^\s:)"']+\.test\.ts/;
const ASSERT_FAIL_PATTERN = /^\s*(not ok|FAIL|✘|✖|×|Error:|AssertionError)/;

const violations = [];
for (let i = 0; i < lines.length; i += 1) {
  const line = lines[i];
  if (!RLS_PATTERN.test(line)) continue;
  // Slå sammen et lite vindu rundt feilen for context-utdrag.
  const start = Math.max(0, i - 8);
  const end = Math.min(lines.length, i + 8);
  const window = lines.slice(start, end).join("\n");
  const routeMatch = window.match(ROUTE_PATTERN);
  const testMatch = window.match(TEST_FILE_PATTERN);
  violations.push({
    line: i + 1,
    excerpt: line.trim().slice(0, 240),
    route: routeMatch ? `server/${routeMatch[1]}/${routeMatch[2]}` : null,
    test: testMatch ? testMatch[0] : null,
  });
}

// Tell test-failures totalt (groft estimat — vi har ikke et felles test-
// rapporterings-format på tvers av node:test/Vitest, så vi rapporterer
// antall linjer som ser ut som assertion-feil).
const assertionFailures = lines.filter((l) => ASSERT_FAIL_PATTERN.test(l)).length;

// Dedupe på (route + test).
const groupedMap = new Map();
for (const v of violations) {
  const key = `${v.route ?? "?"}::${v.test ?? "?"}`;
  if (!groupedMap.has(key)) groupedMap.set(key, { ...v, count: 0 });
  groupedMap.get(key).count += 1;
}
const grouped = Array.from(groupedMap.values()).sort((a, b) => b.count - a.count);

const report = [];
report.push(`# RLS dry-run rapport`);
report.push(`Logg: ${path.relative(process.cwd(), logPath)}`);
report.push(`Test-exit: ${exitCode}`);
report.push(`Assertion-/feil-linjer i logg: ${assertionFailures}`);
report.push(`Postgres RLS-feil i logg: ${violations.length}`);
report.push("");

if (violations.length === 0 && exitCode === 0) {
  report.push("Ingen RLS-blokkering oppdaget. Hele test-suiten passerte under");
  report.push("FORCE ROW LEVEL SECURITY — trygt å sette RLS_ENFORCED=true i");
  report.push("staging og overvåke 24t før prod-utrulling.");
} else if (violations.length === 0 && exitCode !== 0) {
  report.push("Tester feilet, men ingen Postgres RLS-feil ble funnet i loggen.");
  report.push("Sannsynligvis en urelatert regresjon — sjekk loggen direkte:");
  report.push(`  tail -n 200 ${logPath}`);
} else {
  report.push("Glemt-scope-kandidater (rute X mangler withTenantScope):");
  report.push("");
  for (const g of grouped) {
    const route = g.route ?? "(rute ikke identifisert i stack)";
    const test = g.test ? ` — fanget i ${g.test}` : "";
    report.push(`  • ${route}${test}  [${g.count}x]`);
    report.push(`      "${g.excerpt}"`);
  }
  report.push("");
  report.push("Anbefalt fiks pr. funn:");
  report.push("  1. Identifiser route-handleren som gjør queryen.");
  report.push("  2. Pakk DB-kallet i withTenantScope(req.tenantContext.tenantId, tx => …)");
  report.push("     fra server/db-scope.ts.");
  report.push("  3. For INSERT/UPDATE: sørg for at tenant_id-kolonnen settes");
  report.push("     til samme verdi som GUC-en (WITH CHECK krever match).");
  report.push("  4. Kjør dry-run-en på nytt til loggen er ren.");
}

console.log(report.join("\n"));
