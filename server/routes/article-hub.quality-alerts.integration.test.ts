// Task #666 — Integrasjons-test for varsel-historikk + manuell ack i
// Article Hub-kvalitets-overvåkeren.
//
// Dekker den ikke-åpenbare logikken:
//   1) GET /api/admin/article-hub/quality-alerts returnerer rå alerts
//      av begge typer + cooldown-blokk per type med korrekt
//      `nextEligibleAt` (lastAt + cooldownHours) og `active`.
//   2) Acknowledged-rader (acknowledged_at IS NOT NULL) holdes UTE av
//      cooldown-tellingen, men beholdes i alerts-listen med
//      `acknowledgedAt` satt — slik at UI-en kan vise historikken.
//   3) POST .../:id/acknowledge er idempotent: andre kall returnerer
//      `alreadyAcknowledged: true` uten å feile.
//   4) `isInCooldown` (scheduler-helper) returnerer false når den
//      eneste kandidaten i vinduet er ack'et — dvs. manuell ack
//      nullstiller den tidsbaserte cooldown-en, samtidig som lest-
//      varsel-regresjonen fra Task #662 fortsatt holder.
//
// Krever DATABASE_URL — hopper over ellers (tilsvarende eksisterende
// integrasjon-tester).

import {
  test as nodeTest,
  before as nodeBefore,
  after as nodeAfter,
} from "node:test";
import { strict as assert } from "node:assert";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { sql } from "drizzle-orm";

import { db, pool } from "../db";
import { ensureOrbTables } from "../orb-memory";
import { isInCooldown } from "../scheduler/novelty-quality-alerts";
import { registerArticleHubRoutes } from "./article-hub";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over Article Hub varsel-test (krever Postgres).";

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

const RUN_ID = `t666_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

async function cleanup(): Promise<void> {
  await db.execute(sql`
    DELETE FROM orb_notifications
    WHERE metadata::text LIKE ${`%${RUN_ID}%`}
  `);
}

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    // Mock requireAdmin: alle requester er innloggede admins.
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin-666",
      role: "admin",
      frontId: null,
    };
    (req as Request & { user?: unknown }).user = { id: "test-admin-666" };
    next();
  });
  registerArticleHubRoutes(app);
  return app;
}

interface JsonResponse {
  status: number;
  body: Record<string, unknown>;
}

async function call(
  app: express.Express,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<JsonResponse> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body ? JSON.stringify(body) : "";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (data) headers["Content-Length"] = String(Buffer.byteLength(data));
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res) => {
          let buf = "";
          res.on("data", (c) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try {
              resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : {} });
            } catch {
              resolve({ status: res.statusCode ?? 0, body: { raw: buf } as Record<string, unknown> });
            }
          });
        },
      );
      if (data) req.write(data);
      req.end();
    });
  });
}

interface SeedOpts {
  type: "novelty_red_high" | "auto_regen_low";
  hoursAgo: number;
  observed?: number;
  threshold?: number;
  acknowledged?: boolean;
}

async function seedNotification(opts: SeedOpts): Promise<string> {
  const metadata = JSON.stringify({
    runId: RUN_ID,
    marker: RUN_ID,
    observed: opts.observed ?? 0.4,
    threshold: opts.threshold ?? 0.3,
  });
  const ackSql = opts.acknowledged ? sql`NOW()` : sql`NULL`;
  const rows = (await db.execute(sql`
    INSERT INTO orb_notifications (type, title, message, severity, read, metadata, created_at, acknowledged_at)
    VALUES (
      ${opts.type},
      ${`integration ${RUN_ID}`},
      ${`integration message ${RUN_ID}`},
      ${"warning"},
      ${false},
      ${metadata}::jsonb,
      NOW() - (${opts.hoursAgo} || ' hours')::interval,
      ${ackSql}
    )
    RETURNING id
  `)).rows as Array<{ id: string }>;
  return rows[0]!.id;
}

before(async () => {
  await ensureOrbTables();
  await cleanup();
});

after(async () => {
  await cleanup();
  await pool.end().catch(() => {});
});

test("GET /quality-alerts returnerer alerts + cooldown-blokk per type med riktig nextEligibleAt", async () => {
  await cleanup();
  // Seed: én fersk rød (1t siden), én ack'et auto-regen (3t siden).
  await seedNotification({ type: "novelty_red_high", hoursAgo: 1, observed: 0.42, threshold: 0.30 });
  await seedNotification({ type: "auto_regen_low", hoursAgo: 3, observed: 0.10, threshold: 0.50, acknowledged: true });

  const app = makeApp();
  const res = await call(app, "GET", "/api/admin/article-hub/quality-alerts");
  assert.equal(res.status, 200);

  const body = res.body as {
    alerts: Array<{ type: string; observed: number | null; threshold: number | null; acknowledgedAt: string | null }>;
    cooldown: Record<string, { active: boolean; lastTriggeredAt: string | null; nextEligibleAt: string | null; cooldownHours: number }>;
    thresholds: { redAlertPct: number; autoRegenFloor: number; cooldownHours: number };
  };

  // Begge varsler skal med (filtrert på de to typene), uavhengig av ack-status.
  const ourAlerts = body.alerts.filter((a) => a.observed === 0.42 || a.observed === 0.10);
  assert.equal(ourAlerts.length, 2, "begge seedede varsler skal returneres");
  const red = ourAlerts.find((a) => a.type === "novelty_red_high")!;
  const auto = ourAlerts.find((a) => a.type === "auto_regen_low")!;
  assert.equal(red.threshold, 0.30);
  assert.equal(auto.acknowledgedAt !== null, true, "ack'et rad må ha acknowledgedAt satt");
  assert.equal(red.acknowledgedAt, null, "ulik rad skal ikke være ack'et");

  // Cooldown: red er aktiv (uack'et, innenfor vinduet); auto_regen_low er
  // IKKE i cooldown fordi eneste rad er ack'et.
  assert.equal(body.cooldown.novelty_red_high.active, true);
  assert.equal(typeof body.cooldown.novelty_red_high.nextEligibleAt, "string");
  assert.equal(body.cooldown.auto_regen_low.active, false);
  assert.equal(body.cooldown.auto_regen_low.lastTriggeredAt, null);

  // nextEligibleAt = lastTriggeredAt + cooldownHours.
  const last = new Date(body.cooldown.novelty_red_high.lastTriggeredAt!).getTime();
  const next = new Date(body.cooldown.novelty_red_high.nextEligibleAt!).getTime();
  const expectedDelta = body.cooldown.novelty_red_high.cooldownHours * 60 * 60 * 1000;
  assert.equal(next - last, expectedDelta, "nextEligibleAt skal være lastTriggeredAt + cooldownHours");

  // thresholds-blokk skal speile pipelineSettings (default 0.30 / 0.50 hvis ikke satt).
  assert.equal(typeof body.thresholds.redAlertPct, "number");
  assert.equal(typeof body.thresholds.autoRegenFloor, "number");
  assert.equal(body.thresholds.cooldownHours, body.cooldown.novelty_red_high.cooldownHours);
});

test("POST /quality-alerts/:id/acknowledge er idempotent og nullstiller cooldown for typen", async () => {
  await cleanup();
  const id = await seedNotification({ type: "novelty_red_high", hoursAgo: 2, observed: 0.55, threshold: 0.30 });

  // Sjekk: før ack — cooldown skal være aktiv.
  assert.equal(await isInCooldown("novelty_red_high", 24), true, "før ack: cooldown skal være aktiv");

  const app = makeApp();
  const first = await call(app, "POST", `/api/admin/article-hub/quality-alerts/${id}/acknowledge`);
  assert.equal(first.status, 200);
  assert.deepEqual(
    { success: first.body.success, alreadyAcknowledged: first.body.alreadyAcknowledged, id: first.body.id },
    { success: true, alreadyAcknowledged: false, id },
  );

  // Etter ack: cooldown skal være nullstilt for typen (manuell ack-bypass).
  assert.equal(
    await isInCooldown("novelty_red_high", 24),
    false,
    "etter ack: isInCooldown må returnere false (manuell ack nullstiller cooldown)",
  );

  // Idempotent: andre kall skal returnere alreadyAcknowledged=true.
  const second = await call(app, "POST", `/api/admin/article-hub/quality-alerts/${id}/acknowledge`);
  assert.equal(second.status, 200);
  assert.equal(second.body.alreadyAcknowledged, true, "andre ack-kall må være no-op");

  // Sanity: read-flagget skal også være satt etter ack.
  const rows = (await db.execute(sql`
    SELECT read, acknowledged_at FROM orb_notifications WHERE id = ${id}
  `)).rows as Array<{ read: boolean; acknowledged_at: Date | string | null }>;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].read, true, "ack skal også markere som lest");
  assert.notEqual(rows[0].acknowledged_at, null);
});

test("POST /quality-alerts/:id/acknowledge avviser ukjent ID med 404", async () => {
  const app = makeApp();
  const res = await call(
    app,
    "POST",
    `/api/admin/article-hub/quality-alerts/00000000-0000-0000-0000-000000000666/acknowledge`,
  );
  assert.equal(res.status, 404);
});

test("POST /quality-alerts/:id/acknowledge avviser fremmed varsel-type med 400", async () => {
  await cleanup();
  // Seed en rad av en annen type (f.eks. job_failures) — ack-endepunktet
  // skal ikke kunne brukes til å nullstille cooldown for andre alarmer.
  const rows = (await db.execute(sql`
    INSERT INTO orb_notifications (type, title, message, severity, read, metadata)
    VALUES (
      ${"job_failures"},
      ${`integration ${RUN_ID}`},
      ${`integration ${RUN_ID}`},
      ${"warning"},
      ${false},
      ${JSON.stringify({ runId: RUN_ID })}::jsonb
    )
    RETURNING id
  `)).rows as Array<{ id: string }>;
  const id = rows[0]!.id;

  const app = makeApp();
  const res = await call(app, "POST", `/api/admin/article-hub/quality-alerts/${id}/acknowledge`);
  assert.equal(res.status, 400);
});
