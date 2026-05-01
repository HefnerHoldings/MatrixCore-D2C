// Task #662 — Integrasjons-test for tids-basert cooldown.
//
// Den kritiske kontrakten er: en alarm av samme type skal IKKE re-sendes
// innenfor cooldown-vinduet, selv om admin har lest (og dermed «kvittert
// ut») forrige varsel. Cooldown skal være tids-basert per type, ikke
// koblet til orb_notifications.read-flagget.
//
// Vi seedeer en orb_notifications-rad og verifiserer:
//   1) ny rad innenfor vinduet → isInCooldown = true (read=false)
//   2) ny rad innenfor vinduet → isInCooldown = true også når read=true
//   3) eldre rad enn vinduet   → isInCooldown = false
//   4) ulik type               → isInCooldown = false (uavhengig av tid)

import {
  test as nodeTest,
  before as nodeBefore,
  after as nodeAfter,
} from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";

import { db, pool } from "../db";
import { isInCooldown } from "./novelty-quality-alerts";
import { ensureOrbTables } from "../orb-memory";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over cooldown-integrasjonstest (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}
function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }

const RUN_ID = `t662_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

async function cleanup(): Promise<void> {
  await db.execute(sql`
    DELETE FROM orb_notifications
    WHERE metadata::text LIKE ${`%${RUN_ID}%`}
  `);
}

before(async () => {
  await ensureOrbTables();
  await cleanup();
});

after(async () => {
  await cleanup();
  await pool.end().catch(() => {});
});

async function seedNotification(opts: {
  type: "novelty_red_high" | "auto_regen_low";
  read: boolean;
  hoursAgo: number;
}): Promise<void> {
  const metadata = JSON.stringify({ runId: RUN_ID, marker: RUN_ID });
  await db.execute(sql`
    INSERT INTO orb_notifications (type, title, message, severity, read, metadata, created_at)
    VALUES (
      ${opts.type},
      ${`integration ${RUN_ID}`},
      ${`integration message ${RUN_ID}`},
      ${"warning"},
      ${opts.read},
      ${metadata}::jsonb,
      NOW() - (${opts.hoursAgo} || ' hours')::interval
    )
  `);
}

test("isInCooldown: ulest varsel innenfor vinduet → true", async () => {
  await cleanup();
  await seedNotification({ type: "novelty_red_high", read: false, hoursAgo: 1 });
  const inCooldown = await isInCooldown("novelty_red_high", 24);
  assert.equal(inCooldown, true);
});

test("isInCooldown: LEST varsel innenfor vinduet → true (cooldown er tids-basert, IKKE read-basert)", async () => {
  await cleanup();
  // Dette er regresjons-testen for runde-2-koderevisjonen: tidligere
  // sjekket koden `read = false`, slik at admin kunne åpne varselet
  // og umiddelbart utløse en ny dispatch ved neste daglige kjøring.
  await seedNotification({ type: "novelty_red_high", read: true, hoursAgo: 2 });
  const inCooldown = await isInCooldown("novelty_red_high", 24);
  assert.equal(inCooldown, true, "lest varsel må fortsatt blokkere ny dispatch");
});

test("isInCooldown: gammel rad utenfor vinduet → false", async () => {
  await cleanup();
  await seedNotification({ type: "novelty_red_high", read: false, hoursAgo: 48 });
  const inCooldown = await isInCooldown("novelty_red_high", 24);
  assert.equal(inCooldown, false);
});

test("isInCooldown: ulik type → false (cooldown er per type)", async () => {
  await cleanup();
  await seedNotification({ type: "novelty_red_high", read: false, hoursAgo: 1 });
  const inCooldown = await isInCooldown("auto_regen_low", 24);
  assert.equal(inCooldown, false);
});
