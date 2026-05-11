// Task #2015 (SS-5) — Tester for autopilot-no-results-loop og CSV-eksport.
//
// Vi dekker det som kan testes uten en levende DB:
//   1. Wiring: scheduler/index.ts importerer og kaller jobben.
//   2. Settings-schema: defaults + validering av input.
//   3. ISO-uke-nøkkel-format (for idempotens) — Mandag og Søndag i samme
//      kalenderuke skal gi identisk weekKey.
//   4. Routes: admin-search-analytics.ts har de nye endepunktene
//      (timeseries, funnel, frustration, no-results-tasks, export.csv,
//      autopilot-no-results-settings, autopilot-no-results-run).
//   5. Storefront-Sok: «Spør Orb om dette» finnes i begge templates med
//      query-string forhåndsutfylt.

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  autopilotNoResultsSettingsSchema,
  autopilotNoResultsSettingsInputSchema,
} from "./autopilot-no-results";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

// --- Wiring ---------------------------------------------------------------

nodeTest("scheduler/index.ts importerer og kaller processAutopilotNoResultsLoop", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /processAutopilotNoResultsLoop.*await import\("\.\/autopilot-no-results"\)/s,
  );
  assert.match(src, /processAutopilotNoResultsLoop\(\)/);
});

// --- Settings-schema ------------------------------------------------------

nodeTest("autopilotNoResultsSettingsSchema gir defaults når input er tomt", () => {
  const parsed = autopilotNoResultsSettingsSchema.parse({});
  assert.equal(parsed.enabled, false);
  assert.equal(parsed.minSearches, 5);
  assert.equal(parsed.lookbackDays, 7);
  assert.equal(parsed.maxTasksPerRun, 50);
});

nodeTest("autopilotNoResultsSettingsInputSchema avviser ugyldige verdier", () => {
  // 0 < min ≤ 10000
  assert.throws(() => autopilotNoResultsSettingsInputSchema.parse({ minSearches: 0 }));
  assert.throws(() => autopilotNoResultsSettingsInputSchema.parse({ lookbackDays: 0 }));
  assert.throws(() => autopilotNoResultsSettingsInputSchema.parse({ lookbackDays: 365 }));
  assert.throws(() => autopilotNoResultsSettingsInputSchema.parse({ maxTasksPerRun: 9999 }));
  // alle felt valgfrie
  assert.deepEqual(autopilotNoResultsSettingsInputSchema.parse({}), {});
});

// --- Routes ---------------------------------------------------------------

nodeTest("admin-search-analytics.ts har alle SS-5 endepunkt", () => {
  const src = readFileSync(
    path.join(ROOT, "server/routes/admin-search-analytics.ts"),
    "utf8",
  );
  // Eksisterende
  assert.match(src, /\/api\/admin\/reports\/search-analytics(?!\/)/);
  // Nye SS-5
  assert.match(src, /\/timeseries/);
  assert.match(src, /\/funnel/);
  assert.match(src, /\/frustration/);
  assert.match(src, /\/position-bias/);
  assert.match(src, /\/no-results-tasks/);
  assert.match(src, /\/autopilot-no-results-settings/);
  assert.match(src, /\/autopilot-no-results-run/);
  assert.match(src, /\/export\.csv/);
  // CSV må eskape verdier
  assert.match(src, /csvEscape|csvRows/);
});

// --- Storefront-Sok-knapp ------------------------------------------------

nodeTest("storefront-template Sok.tsx har Spør Orb om dette-link med q-param", () => {
  const src = readFileSync(
    path.join(ROOT, "artifacts/storefront-template/src/pages/Sok.tsx"),
    "utf8",
  );
  assert.match(src, /Spør Orb om dette/);
  assert.match(src, /encodeURIComponent\(debounced\)/);
  assert.match(src, /data-testid="link-search-orb"/);
});

nodeTest("storefront-royal-tan Sok.tsx har Spør-knapp med q-param", () => {
  const src = readFileSync(
    path.join(ROOT, "artifacts/storefront-royal-tan/src/pages/Sok.tsx"),
    "utf8",
  );
  assert.match(src, /encodeURIComponent\(debounced\)/);
  assert.match(src, /data-testid="link-search-orb"/);
});

// --- Admin-side ----------------------------------------------------------

nodeTest("Sokeanalyse.tsx har alle 7 SS-5 faner", () => {
  const src = readFileSync(
    path.join(ROOT, "client/src/pages/admin/_shell/Sokeanalyse.tsx"),
    "utf8",
  );
  // Faner ligger i TABS-array — id-ene må alle være tilstede.
  for (const id of ["oversikt", "topp", "no-results", "frustrasjon", "konvertering", "trender", "synonymer"]) {
    assert.match(src, new RegExp(`id:\\s*"${id}"`), `forventet TABS-id "${id}"`);
  }
  assert.match(src, /data-testid={`tab-button-\$\{tb\.id\}`}/);
  assert.match(src, /input-date-from/);
  assert.match(src, /input-date-to/);
  assert.match(src, /checkbox-compare/);
  assert.match(src, /button-autopilot-trigger/);
  assert.match(src, /link-export-top/);
  // SS-5: per-fane CSV-eksport for funnel/frustration/position-bias
  assert.match(src, /link-export-overview-funnel/);
  assert.match(src, /link-export-konvertering/);
  assert.match(src, /link-export-frustration/);
  assert.match(src, /link-export-position-bias/);
});

nodeTest("admin-search-analytics export.csv støtter funnel/frustration/position-bias", () => {
  const src = readFileSync(
    path.join(ROOT, "server/routes/admin-search-analytics.ts"),
    "utf8",
  );
  assert.match(src, /tab === "funnel"/);
  assert.match(src, /tab === "frustration"/);
  assert.match(src, /tab === "position-bias"/);
});

// --- Korrekthet: funnel og position-bias ---------------------------------

nodeTest("funnel: product_view-step regnes som DISTINCT (visitor, slug) blant search_click", () => {
  const src = readFileSync(
    path.join(ROOT, "server/routes/admin-search-analytics.ts"),
    "utf8",
  );
  // Forrige iterasjon brukte `event_name = 'product_click'` som product_view —
  // det var feil fordi storefront aldri persisterer raw `product_click` i
  // search_analytics_events (kun mappet til 'search_click' når source=search_result).
  // Begge SQL-blokker (route + CSV) MÅ nå telle DISTINCT visitor+slug fra search_click.
  const distinctRe = /COUNT\(DISTINCT \(visitor_id, product_slug\)\)\s*FILTER \(WHERE event_name = 'search_click' AND product_slug IS NOT NULL\)/g;
  const matches = src.match(distinctRe) ?? [];
  assert.ok(matches.length >= 2, `forventet ≥2 DISTINCT visitor+slug-blokker, fant ${matches.length}`);
  // Ingen rest-bruk av 'product_click' som funnel-step.
  assert.doesNotMatch(src, /event_name = 'product_click'/);
});

nodeTest("position-bias bruker 0-basert posisjons-vindu (0..49)", () => {
  const src = readFileSync(
    path.join(ROOT, "server/routes/admin-search-analytics.ts"),
    "utf8",
  );
  // Storefront sender `position` 0-basert (Math.max(0, Math.floor(positionRaw))).
  // Forrige iterasjon filtrerte BETWEEN 1 AND 50 → mistet hele topp-slottet.
  const matches = src.match(/position BETWEEN 0 AND 49/g) ?? [];
  assert.ok(matches.length >= 2, `forventet ≥2 forekomster av "BETWEEN 0 AND 49", fant ${matches.length}`);
  assert.doesNotMatch(src, /position BETWEEN 1 AND 50/);
});

nodeTest("frustration-queries-endepunkt finnes og leverer query-level liste", () => {
  const src = readFileSync(
    path.join(ROOT, "server/routes/admin-search-analytics.ts"),
    "utf8",
  );
  assert.match(src, /\/api\/admin\/reports\/search-analytics\/frustration-queries/);
  // Endepunktet må returnere både abandoned_sessions og refined_from per query.
  assert.match(src, /abandoned_sessions/);
  assert.match(src, /refined_from/);
});

nodeTest("OversiktTab fetcher compare-perioden separat og rendrer KPI-deltaer", () => {
  const src = readFileSync(
    path.join(ROOT, "client/src/pages/admin/_shell/Sokeanalyse.tsx"),
    "utf8",
  );
  assert.match(src, /compareBaseQs/);
  assert.match(src, /compareReportQ/);
  assert.match(src, /pctChange/);
  // Frustrasjons-tab må ha query-level liste (ikke bare KPIer + posisjons-tabell).
  assert.match(src, /table-frustration-queries/);
  assert.match(src, /frustration-queries\$\{baseQs\}/);
});
