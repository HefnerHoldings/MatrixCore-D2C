// Task #2998 + #2999 — Tester for vendor-varsel- og påminnelse-grenen i
// fulfillment-split-retry.
//
// Vi dekker (uten å sette opp full DB):
//   1. Terskelen for initial varsling er LAVERE enn total retry-horisont,
//      slik at varselet rekker å sendes mens raden fortsatt er pending
//      (ellers ville raden blitt markert 'failed' før vi nådde
//      varslings-betingelsen).
//   2. Påminnelse-terskelen + initial-terskel + minst én påminnelse må også
//      få plass innenfor retry-horisonten, ellers blir påminnelsen aldri
//      sendt før raden gir opp.
//   3. Hard-tak `MAX_VENDOR_NOTIFICATIONS` er > 1 (så vi faktisk sender
//      påminnelser) og rimelig (ikke spam).
//   4. Claim-en av sende-retten er gjort konkurrans-sikkert via et
//      atomisk UPDATE som inkrementerer `vendorNotificationCount` kun når
//      DB-en fortsatt har forventet teller. To parallelle scheduler-tikker
//      kan derfor ikke begge sende e-post for samme rad.
//   5. Scheduler/index.ts wirer fortsatt jobben.

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  VENDOR_NOTIFY_AFTER_MS,
  VENDOR_REMINDER_AFTER_MS,
  MAX_VENDOR_NOTIFICATIONS,
} from "./fulfillment-split-retry";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

const SOURCE = readFileSync(
  path.join(ROOT, "server/scheduler/fulfillment-split-retry.ts"),
  "utf8",
);

// MAX_ATTEMPTS * quick-tick (5 min) = total retry-horisont.
const QUICK_TICK_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 12;
const TOTAL_RETRY_HORIZON_MS = MAX_ATTEMPTS * QUICK_TICK_MS;

nodeTest("vendor-varsel-terskelen er lavere enn total retry-horisont", () => {
  assert.ok(
    VENDOR_NOTIFY_AFTER_MS < TOTAL_RETRY_HORIZON_MS,
    `VENDOR_NOTIFY_AFTER_MS (${VENDOR_NOTIFY_AFTER_MS} ms) må være lavere enn ` +
      `MAX_ATTEMPTS * quick-tick (${TOTAL_RETRY_HORIZON_MS} ms), ellers rekker ` +
      `raden å bli markert 'failed' før varsel sendes.`,
  );
  // Sanity: ikke 0 eller negativ — vi vil ikke spamme på første tikk.
  assert.ok(VENDOR_NOTIFY_AFTER_MS >= 5 * 60 * 1000);
});

nodeTest("påminnelse rekkes innenfor retry-horisonten", () => {
  // Initial + minst én påminnelse må få plass før raden gir opp, ellers
  // er Task #2999 ineffektiv.
  assert.ok(
    VENDOR_NOTIFY_AFTER_MS + VENDOR_REMINDER_AFTER_MS < TOTAL_RETRY_HORIZON_MS,
    `Initial (${VENDOR_NOTIFY_AFTER_MS} ms) + reminder-gap ` +
      `(${VENDOR_REMINDER_AFTER_MS} ms) må være lavere enn retry-horisont ` +
      `(${TOTAL_RETRY_HORIZON_MS} ms).`,
  );
  // Gap-en må være positiv så vi ikke sender to mailer på samme tikk.
  assert.ok(VENDOR_REMINDER_AFTER_MS >= 5 * 60 * 1000);
});

nodeTest("MAX_VENDOR_NOTIFICATIONS tillater påminnelser uten å spamme", () => {
  assert.ok(MAX_VENDOR_NOTIFICATIONS >= 2,
    "Må være >= 2 for at påminnelse i det hele tatt kan sendes.");
  assert.ok(MAX_VENDOR_NOTIFICATIONS <= 5,
    "Mer enn 5 utsendelser pr. ordre er sannsynligvis spam.");
});

nodeTest("claim-en av vendor-varsel er konkurrans-sikker (atomisk UPDATE)", () => {
  // Vi krever at koden inneholder en betinget UPDATE som inkrementerer
  // `vendorNotificationCount` kun når den fortsatt matcher forventet
  // verdi i DB-en, og RETURNer id slik at vi vet om vi vant claim-en.
  // Dette er det som hindrer to parallelle tikker fra å begge sende
  // e-post for samme rad (både for initial og påminnelse).
  assert.match(SOURCE, /UPDATE\s+\$\{automationRuns\}/);
  assert.match(SOURCE, /'vendorNotificationCount'/);
  assert.match(SOURCE, /'vendorLastNotifiedAt'/);
  assert.match(SOURCE, /RETURNING\s+id/);
  // Selve send-kallet skal stå INNE i `if (claimed)`-grenen.
  const claimIdx = SOURCE.indexOf("if (claimed)");
  const sendIdx = SOURCE.indexOf("notifyVendorOfBlockedOrder({");
  assert.ok(claimIdx > 0 && sendIdx > claimIdx,
    "send-kallet må ligge inne i `if (claimed)`-grenen så bare vinneren sender.");
  // Bakoverkompat: vi må fortsatt behandle eldre rader som mangler `count`
  // (kun har `vendorNotifiedAt`) som om count = 1.
  assert.match(SOURCE, /vendorNotifiedAt.*IS NOT NULL[\s\S]{0,80}THEN 1/);
});

nodeTest("communication_logs får forskjellig type for initial vs påminnelse", () => {
  // sendGenericEmail logger med `type` til communication_logs — vi bruker
  // forskjellige type-strenger så drift kan skille mellom utsendelsene.
  assert.match(SOURCE, /"vendor_fulfillment_blocked"/);
  assert.match(SOURCE, /"vendor_fulfillment_reminder"/);
});

nodeTest("scheduler/index.ts importerer og kaller processFulfillmentSplitRetry", () => {
  const idx = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    idx,
    /processFulfillmentSplitRetry.*await import\("\.\/fulfillment-split-retry"\)/s,
  );
  assert.match(idx, /processFulfillmentSplitRetry\(\)/);
});

// Task #3001 — Driftskø-alarmen for vendor-split backlog skal:
//   1. Aggregere pr. vendor-id (gruppere på details->>'vendorId').
//   2. Telle pending uansett alder + failed innen rullerende vindu.
//   3. Bruke vendor-id som entityKey så dedup-vinduet treffer pr. vendor.
//   4. Deep-linke til Marketplace (Utsatte splitter-fanen).
//   5. Være listet i AlertKind-unionen og ALERT_KIND_LABELS.
const ALERTS_SRC = readFileSync(
  path.join(ROOT, "server/services/notifications/driftsko-alerts.ts"),
  "utf8",
);

nodeTest("fulfillment_split_backlog er registrert som AlertKind", () => {
  assert.match(ALERTS_SRC, /"fulfillment_split_backlog"/);
  assert.match(ALERTS_SRC, /fulfillment_split_backlog:\s*"Vendor-split hoper seg opp"/);
});

nodeTest("findFulfillmentSplitBacklog aggregerer pr. vendor (filtrert til fulfillment_split_retry)", () => {
  assert.match(ALERTS_SRC, /async function findFulfillmentSplitBacklog\(/);
  assert.match(ALERTS_SRC, /kind\s*=\s*'fulfillment_split_retry'/);
  // Aggregeringen skjer pr. vendor-id — uansett om vi bøtter i SQL eller JS,
  // må vendor-id-feltet fra `details` være med i utvalget.
  assert.match(ALERTS_SRC, /details->>'vendorId'/);
});

nodeTest("processDriftskoAlerts wirer fulfillment_split_backlog-scan", () => {
  assert.match(ALERTS_SRC, /fulfillmentSplitBacklogEnabled/);
  assert.match(ALERTS_SRC, /findFulfillmentSplitBacklog\(/);
});

// Task #3009 — driftsko-varsel for vendor-backlog skal:
//   1. Ha en aldersterskel (default 24t) i tillegg til pending/failed-tellerne.
//   2. Støtte per-tenant overrides for terskelene.
//   3. Dedupe maks 1 varsel pr. vendor pr. døgn (24t = 1440 min), uavhengig
//      av det globale 30-min dedup-vinduet.
//   4. Deep-linke til "Utsatte splitter"-fanen MED vendor-id pre-utfylt.
//   5. Aggregere pr. (tenant, vendor) så samme vendor-id i to tenants ikke
//      kolliderer i dedup-tabellen.
nodeTest("#3009: aldersterskel finnes som konfigurerbar setting", () => {
  assert.match(ALERTS_SRC, /fulfillmentSplitBacklogOldestPendingMinutes/);
  // Default = 24t = 1440 min. Tillat enten `24 * 60` eller `1440`.
  assert.match(ALERTS_SRC, /fulfillmentSplitBacklogOldestPendingMinutes[\s\S]{0,200}default\((?:24\s*\*\s*60|1440)\)/);
});

nodeTest("#3009: per-tenant overrides finnes i thresholds-schemaet", () => {
  assert.match(ALERTS_SRC, /fulfillmentSplitBacklogPerTenant/);
  // Schemaet må eksponere alle fire feltene som overstyrbare pr. tenant.
  assert.match(ALERTS_SRC, /pendingThreshold:\s*z\.number/);
  assert.match(ALERTS_SRC, /failedThreshold:\s*z\.number/);
  assert.match(ALERTS_SRC, /oldestPendingMinutes:\s*z\.number/);
});

nodeTest("#3009: dedup-vinduet er 24t (1440 min) for vendor-backlog", () => {
  // Konstanten må eksistere og være 24 * 60 / 1440.
  assert.match(
    ALERTS_SRC,
    /FULFILLMENT_SPLIT_BACKLOG_DEDUP_MINUTES\s*=\s*(?:24\s*\*\s*60|1440)/,
  );
  // Kandidatene må sette `dedupWindowMinutesOverride` slik at dispatch-
  // loopen faktisk bruker 24t-vinduet i stedet for settings.dedupWindowMinutes.
  assert.match(
    ALERTS_SRC,
    /dedupWindowMinutesOverride:\s*FULFILLMENT_SPLIT_BACKLOG_DEDUP_MINUTES/,
  );
  // Dispatch-loopen MÅ respektere overriden.
  assert.match(
    ALERTS_SRC,
    /candidate\.dedupWindowMinutesOverride\s*\?\?\s*settings\.dedupWindowMinutes/,
  );
});

nodeTest("#3009: deep-link inneholder vendor-id som pre-utfylt filter", () => {
  // buildFulfillmentSplitBacklogLink må peke til Utsatte splitter-fanen
  // med vendor-id som query-parameter.
  assert.match(ALERTS_SRC, /buildFulfillmentSplitBacklogLink/);
  assert.match(
    ALERTS_SRC,
    /\/admin\/nettbutikk\/marketplace\?tab=splitter&vendor=/,
  );
});

nodeTest("#3009: Marketplace-frontend leser ?tab= og ?vendor= og sender til SplitRetriesTab", () => {
  const marketplaceSrc = readFileSync(
    path.join(ROOT, "client/src/pages/admin/_shell/nettbutikk/Marketplace.tsx"),
    "utf8",
  );
  assert.match(marketplaceSrc, /readInitialUrlState/);
  assert.match(marketplaceSrc, /params\.get\("tab"\)/);
  assert.match(marketplaceSrc, /params\.get\("vendor"\)/);
  // SplitRetriesTab må akseptere initialVendor og pre-fylle søket.
  assert.match(marketplaceSrc, /SplitRetriesTab\s+initialVendor=\{initialVendor\}/);
  assert.match(marketplaceSrc, /initialVendor\s*\?\?\s*""/);
});
