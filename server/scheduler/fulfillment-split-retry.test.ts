// Task #2998 — Tester for vendor-varsel-grenen i fulfillment-split-retry.
//
// Vi dekker (uten å sette opp full DB):
//   1. Terskelen for varsling er LAVERE enn total retry-horisont, slik
//      at varselet rekker å sendes mens raden fortsatt er pending
//      (ellers ville raden blitt markert 'failed' før vi nådde
//      varslings-betingelsen).
//   2. Claim-en av sende-retten er gjort konkurrans-sikkert via et
//      atomisk UPDATE som kun lykkes når `details.vendorNotifiedAt`
//      fortsatt er NULL i DB-en. To parallelle scheduler-tikker kan
//      derfor ikke begge sende e-post for samme (vendor, ordre).
//   3. Scheduler/index.ts wirer fortsatt jobben.

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { VENDOR_NOTIFY_AFTER_MS } from "./fulfillment-split-retry";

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

nodeTest("claim-en av vendor-varsel er konkurrans-sikker (atomisk UPDATE)", () => {
  // Vi krever at koden inneholder en betinget UPDATE som kun matcher
  // når vendorNotifiedAt fortsatt er NULL og RETURNer id slik at vi
  // vet om vi vant claim-en. Dette er det som hindrer to parallelle
  // tikker fra å begge sende e-post for samme rad.
  assert.match(SOURCE, /UPDATE\s+\$\{automationRuns\}/);
  assert.match(SOURCE, /->>\s*'vendorNotifiedAt'\)\s+IS\s+NULL/);
  assert.match(SOURCE, /RETURNING\s+id/);
  // Selve send-kallet skal stå INNE i `if (claimed)`-grenen.
  const claimIdx = SOURCE.indexOf("if (claimed)");
  const sendIdx = SOURCE.indexOf("notifyVendorOfBlockedOrder({");
  assert.ok(claimIdx > 0 && sendIdx > claimIdx,
    "send-kallet må ligge inne i `if (claimed)`-grenen så bare vinneren sender.");
});

nodeTest("scheduler/index.ts importerer og kaller processFulfillmentSplitRetry", () => {
  const idx = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    idx,
    /processFulfillmentSplitRetry.*await import\("\.\/fulfillment-split-retry"\)/s,
  );
  assert.match(idx, /processFulfillmentSplitRetry\(\)/);
});
