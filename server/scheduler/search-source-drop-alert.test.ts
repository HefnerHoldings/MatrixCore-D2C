// Task #2081 — Wiring + ren-funksjon-tester for søke-kilde-drop-alarmen.
//
// Disse testene bruker ikke DB; de sjekker:
//   1. scheduler/index.ts importerer og kaller `processSearchSourceDropAlert`
//      i `runDailyTasks` (Promise.allSettled), og at "SearchSourceDropAlert"
//      står i `tasks`-listen så feil får riktig label i logg-meldingen.
//   2. `findDropCandidates` plukker bare kilder som overstiger
//      drop-terskelen, har nok volum, og hadde meningsfull baseline-rate.

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  findDropCandidates,
} from "./search-source-drop-alert";
import {
  DEFAULT_SEARCH_SOURCE_DROP_ALERT_CONFIG,
  searchSourceDropAlertConfigSchema,
} from "@shared/schema/admin-modules";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

nodeTest("scheduler/index.ts wirer inn processSearchSourceDropAlert", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /processSearchSourceDropAlert.*await import\("\.\/search-source-drop-alert"\)/s,
    "scheduler/index.ts må importere prosessoren",
  );
  assert.match(src, /processSearchSourceDropAlert\(\)/);
  assert.match(src, /"SearchSourceDropAlert"/);
});

nodeTest("schema-default har enabled=true og dropPct 0.5", () => {
  const parsed = searchSourceDropAlertConfigSchema.parse({});
  assert.equal(parsed.enabled, true);
  assert.equal(parsed.dropPct, 0.5);
  assert.equal(parsed.windowDays, 7);
  assert.equal(parsed.minSearches, DEFAULT_SEARCH_SOURCE_DROP_ALERT_CONFIG.minSearches);
  assert.equal(parsed.maxAlertsPerRun, DEFAULT_SEARCH_SOURCE_DROP_ALERT_CONFIG.maxAlertsPerRun);
  assert.equal(parsed.minBaselineRate, DEFAULT_SEARCH_SOURCE_DROP_ALERT_CONFIG.minBaselineRate);
});

nodeTest("findDropCandidates flagger kilde med >50 % fall", () => {
  const cfg = { ...DEFAULT_SEARCH_SOURCE_DROP_ALERT_CONFIG, minSearches: 100 };
  const baseline = [
    { source: "trending", searches: 1000, orders: 50 }, // 5 %
    { source: "direct", searches: 1000, orders: 30 },   // 3 %
  ];
  const current = [
    { source: "trending", searches: 1000, orders: 4 },   // 0.4 %  → fall ~92 %
    { source: "direct", searches: 1000, orders: 28 },    // 2.8 %  → fall ~7 %
  ];
  const out = findDropCandidates(current, baseline, cfg);
  assert.equal(out.length, 1);
  assert.equal(out[0].source, "trending");
  assert.ok(out[0].dropPct > 0.5, "drop > 50 %");
});

nodeTest("findDropCandidates ignorerer lavtrafikk-kilder", () => {
  const cfg = { ...DEFAULT_SEARCH_SOURCE_DROP_ALERT_CONFIG, minSearches: 500 };
  const out = findDropCandidates(
    [{ source: "edge", searches: 50, orders: 0 }],
    [{ source: "edge", searches: 80, orders: 8 }],
    cfg,
  );
  assert.equal(out.length, 0);
});

nodeTest("findDropCandidates ignorerer kilde uten meningsfull baseline-rate", () => {
  const cfg = {
    ...DEFAULT_SEARCH_SOURCE_DROP_ALERT_CONFIG,
    minSearches: 100,
    minBaselineRate: 0.02,
  };
  const out = findDropCandidates(
    [{ source: "weak", searches: 1000, orders: 0 }],
    [{ source: "weak", searches: 1000, orders: 5 }], // 0.5 % < 2 %
    cfg,
  );
  assert.equal(out.length, 0);
});

nodeTest("findDropCandidates ignorerer kilder uten baseline", () => {
  const cfg = { ...DEFAULT_SEARCH_SOURCE_DROP_ALERT_CONFIG, minSearches: 10 };
  const out = findDropCandidates(
    [{ source: "ny-kilde", searches: 1000, orders: 0 }],
    [],
    cfg,
  );
  assert.equal(out.length, 0);
});
