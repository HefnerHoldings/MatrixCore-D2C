// Task #2014 (SS-4) — Wiring-tester for søke-attribusjons-jobben.
//
// Vi sjekker uten DB at:
//   1. scheduler/index.ts importerer og kaller `processSearchAttribution`
//      i `runDailyTasks` (Promise.allSettled).
//   2. "SearchAttribution"-label står i `tasks`-listen så feilet kjøring
//      får riktig label i logg-meldingen.
//   3. Jobben loggfører i `automation_runs` med kind=`search_attribution`
//      via `recordRunSuccess`/`recordRunError`.

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

nodeTest("scheduler/index.ts importerer processSearchAttribution", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /processSearchAttribution.*await import\("\.\/search-attribution"\)/s,
    "scheduler/index.ts må importere prosessoren",
  );
  assert.match(src, /processSearchAttribution\(\)/);
  assert.match(src, /"SearchAttribution"/);
});

nodeTest("search-attribution.ts bruker recordRunSuccess/recordRunError", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/search-attribution.ts"), "utf8");
  assert.match(src, /recordRunSuccess\(\s*RUN_NAME/);
  assert.match(src, /recordRunError\(\s*RUN_NAME/);
  assert.match(src, /RUN_NAME\s*=\s*"search_attribution"/);
});

nodeTest("search-attribution.ts setter attribution_source = 'site_search'", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/search-attribution.ts"), "utf8");
  assert.match(src, /attribution_source\s*=\s*'site_search'/);
  assert.match(src, /attribution_source\s+IS\s+NULL/);
  assert.match(src, /days_to_purchase/);
  assert.match(src, /search_query/);
});

nodeTest("orders-search-attribution-ensure.ts er idempotent", () => {
  const src = readFileSync(
    path.join(ROOT, "server/services/orders-search-attribution-ensure.ts"),
    "utf8",
  );
  assert.match(src, /ADD COLUMN IF NOT EXISTS attribution_source/);
  assert.match(src, /ADD COLUMN IF NOT EXISTS attribution_meta/);
  assert.match(src, /CREATE INDEX IF NOT EXISTS orders_attribution_source_idx/);
});
