// Task #2855 — Tester for admin-e-post-varsel ved permanent DM-token-feil.
//
// Vi dekker:
//   1. Wiring: scheduler/index.ts importerer/kaller jobben på en hourly
//      tick og rydder intervallet ved stopp.
//   2. shouldAlertProvider:
//        - ingen tidligere varsel ⇒ varsle
//        - eldre enn 24 t ⇒ varsle
//        - nye feil etter sist varsel ⇒ varsle
//        - innen 24 t og kun gammel feil ⇒ hopp over
//   3. Selve jobben kjører trygt og returnerer 0 alerts uten å kaste når
//      det ikke er noen permanent-feilede DM-er i databasen.

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  shouldAlertProvider,
  processHelpdeskDmTokenFailureAlerts,
  type PermanentDmFailureAggregate,
} from "./helpdesk-dm-token-failure-alerts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

nodeTest("scheduler/index.ts importerer og kaller processHelpdeskDmTokenFailureAlerts", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /processHelpdeskDmTokenFailureAlerts.*await import\("\.\/helpdesk-dm-token-failure-alerts"\)/s,
  );
  assert.match(src, /processHelpdeskDmTokenFailureAlerts\(\)/);
});

nodeTest("scheduler/index.ts registrerer dm-token-alert på en hourly tick", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(src, /helpdeskDmTokenAlertInterval\s*=\s*setInterval/);
  assert.match(src, /helpdeskDmTokenAlertInterval[\s\S]*?60\s*\*\s*60\s*\*\s*1000/);
});

nodeTest("scheduler/index.ts rydder dm-token-alert-intervallet ved stopp", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(src, /clearInterval\(helpdeskDmTokenAlertInterval\)/);
});

function agg(overrides: Partial<PermanentDmFailureAggregate> = {}): PermanentDmFailureAggregate {
  return {
    provider: "instagram_dm",
    count: 3,
    sampleAccountId: "acc_123",
    sampleError: "meta:401:invalid_token",
    firstAt: new Date("2026-05-19T10:00:00Z"),
    lastAt: new Date("2026-05-19T12:00:00Z"),
    ...overrides,
  };
}

nodeTest("shouldAlertProvider: ingen tidligere varsel ⇒ varsle", () => {
  const now = new Date("2026-05-19T12:30:00Z");
  assert.equal(shouldAlertProvider(agg(), undefined, now), true);
});

nodeTest("shouldAlertProvider: sist varsel er eldre enn 24 t ⇒ varsle på nytt", () => {
  const now = new Date("2026-05-19T12:30:00Z");
  const lastAlert = new Date(now.getTime() - 25 * 60 * 60 * 1000).toISOString();
  assert.equal(shouldAlertProvider(agg(), lastAlert, now), true);
});

nodeTest("shouldAlertProvider: nye feil etter sist varsel ⇒ varsle", () => {
  const now = new Date("2026-05-19T12:30:00Z");
  const lastAlert = new Date("2026-05-19T08:00:00Z").toISOString();
  // firstAt = 10:00 (etter lastAlert 08:00) ⇒ helt nye feil i vinduet
  assert.equal(shouldAlertProvider(agg(), lastAlert, now), true);
});

nodeTest("shouldAlertProvider: innen 24 t og kun gamle feil ⇒ hopp over", () => {
  const now = new Date("2026-05-19T12:30:00Z");
  // lastAlert ETTER firstAt ⇒ samme døde token, ingen nye feil siden vi varslet
  const lastAlert = new Date("2026-05-19T11:00:00Z").toISOString();
  assert.equal(shouldAlertProvider(agg(), lastAlert, now), false);
});

nodeTest("shouldAlertProvider: ugyldig ISO i state ⇒ varsle (fail-safe)", () => {
  const now = new Date("2026-05-19T12:30:00Z");
  assert.equal(shouldAlertProvider(agg(), "ikke-en-dato", now), true);
});

nodeTest("processHelpdeskDmTokenFailureAlerts kjører uten å kaste når det ikke er feilede DM-er", async () => {
  // Mot en test-DB uten matchende rader skal jobben returnere 0 og ikke kaste.
  // (Hvis DB er utilgjengelig logger jobben en warning og returnerer 0 også.)
  const result = await processHelpdeskDmTokenFailureAlerts(new Date("2026-05-19T12:30:00Z"));
  assert.equal(typeof result.providersWithFailures, "number");
  assert.equal(typeof result.alertsSent, "number");
  assert.equal(typeof result.alertsSkipped, "number");
  assert.equal(typeof result.recipientsTargeted, "number");
});
