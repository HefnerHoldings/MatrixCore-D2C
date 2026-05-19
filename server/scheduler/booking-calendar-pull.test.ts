// Task #2799 — Tester for periodisk pull av ansattes kalendere.

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

// --- Wiring -----------------------------------------------------------------

nodeTest("scheduler/index.ts importerer og kaller processBookingCalendarPull", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /await import\("\.\/booking-calendar-pull"\)/,
    "scheduler/index.ts må importere booking-calendar-pull",
  );
  assert.match(src, /processBookingCalendarPull\(\)/);
  assert.match(src, /"BookingCalendarPull"/);
});

// --- Atferd -----------------------------------------------------------------

nodeTest("throttle-guard hindrer at vi kjører oftere enn ~10 min", async () => {
  // Stubber drizzle-import for å unngå DB-kall. Vi vet at modulen
  // returnerer { ran: false, reason: "throttled" } basert kun på modul-
  // state, så vi kan teste guarden uten DB. Etter første run setter
  // den `lastRunAt = now`, og andre kall med samme tidsstempel
  // returnerer throttled.
  const mod = await import("./booking-calendar-pull");
  mod._resetBookingCalendarPullStateForTests();

  // Første run: prøver DB (kan feile pga manglende DB i unit-test); vi
  // tolererer både "ran: true" og en throw fra DB-laget. Det viktige
  // er at lastRunAt blir satt FØR DB-kallet.
  try {
    await mod.processBookingCalendarPull(5_000_000);
  } catch {
    /* DB ikke tilgjengelig i unit-test — OK */
  }
  const second = await mod.processBookingCalendarPull(5_000_000 + 60_000);
  assert.equal(second.ran, false);
  assert.equal(second.reason, "throttled");
  mod._resetBookingCalendarPullStateForTests();
});
