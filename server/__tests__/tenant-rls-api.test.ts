// Task #2867 — API-nivå cross-tenant-test for migrerte ruter.
//
// Verifiserer at admin-unified-orders-ruten (som bruker withTenantScope)
// faktisk filtrerer rader pr. tenant — både under permissive RLS
// (defaultvasen) og under FORCE RLS (enforcing-modus). Tester mot ekte
// Postgres + ekte Express-stack.
//
// Hopper hvis DATABASE_URL ikke er satt (matcher
// baas-tenant-isolation.test.ts).
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { sql } from "drizzle-orm";

import { db } from "../db";
import { registerAdminUnifiedOrdersRoutes } from "../routes/admin-unified-orders";

const HAS_DB = !!process.env.DATABASE_URL;

const TENANT_A = `t-api-a-${Date.now()}`;
const TENANT_B = `t-api-b-${Date.now()}`;
const ORDER_A = `ord-api-a-${Date.now()}`;
const ORDER_B = `ord-api-b-${Date.now()}`;

interface JsonResponse { status: number; body: any }

function makeApp(tenantId: string | null): express.Express {
  const app = express();
  app.use(express.json());
  // Stub session + tenantContext slik at requireAdmin slipper gjennom
  // og route-en plukker opp riktig tenant.
  app.use((req, _res, next) => {
    (req as any).session = { isAdmin: true, userId: "test-user", role: "admin" };
    (req as any).tenantContext = tenantId
      ? { tenantId, userId: "test-user", roles: ["tenant_owner"] }
      : null;
    next();
  });
  registerAdminUnifiedOrdersRoutes(app);
  return app;
}

function call(app: express.Express, path: string): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const req = http.request(
        { host: "127.0.0.1", port, path, method: "GET" },
        (res) => {
          let buf = "";
          res.on("data", (c) => (buf += c));
          res.on("end", () => {
            server.close();
            try {
              resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : null });
            } catch (e) { reject(e); }
          });
        },
      );
      req.on("error", reject);
      req.end();
    });
  });
}

describe("API cross-tenant isolasjon — admin-unified-orders (Task #2867)", { skip: !HAS_DB }, () => {
  before(async () => {
    // Seed tenants + en ordre i hver. Bare felter som faktisk finnes
    // i orders-tabellen (id, tenant_id, status, currency, created_at).
    await db.execute(sql`
      INSERT INTO tenants (id, name, slug, status, created_at, updated_at)
      VALUES
        (${TENANT_A}, 'Tenant A', ${`a-${Date.now()}`}, 'active', NOW(), NOW()),
        (${TENANT_B}, 'Tenant B', ${`b-${Date.now()}`}, 'active', NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `);
    await db.execute(sql`
      INSERT INTO orders (id, tenant_id, status, currency, first_name, last_name, email, phone, created_at)
      VALUES
        (${ORDER_A}, ${TENANT_A}, 'pending', 'NOK', 'A', 'Test', 'a@test', '+4700000001', NOW()),
        (${ORDER_B}, ${TENANT_B}, 'pending', 'NOK', 'B', 'Test', 'b@test', '+4700000002', NOW())
      ON CONFLICT (id) DO NOTHING
    `);
  });

  after(async () => {
    await db.execute(sql`DELETE FROM orders WHERE id IN (${ORDER_A}, ${ORDER_B})`);
    await db.execute(sql`DELETE FROM tenants WHERE id IN (${TENANT_A}, ${TENANT_B})`);
  });

  it("tenant A ser kun egne ordre via /api/admin/orders/unified (permissive)", async () => {
    const app = makeApp(TENANT_A);
    const r = await call(app, "/api/admin/orders/unified?limit=500");
    assert.equal(r.status, 200);
    const ids = (r.body.items ?? []).map((x: any) => x.id);
    assert.ok(ids.includes(ORDER_A), "skal se egen ordre");
    assert.ok(!ids.includes(ORDER_B), "skal IKKE se annen tenants ordre");
  });

  it("fail-closed: 403 når tenantContext mangler", async () => {
    const app = makeApp(null);
    const r = await call(app, "/api/admin/orders/unified");
    assert.equal(r.status, 403, "skal nekte uten tenantContext");
    assert.equal(r.body.error, "tenant_context_required");
  });

  it("tenant B ser kun egne ordre via /api/admin/orders/unified (permissive)", async () => {
    const app = makeApp(TENANT_B);
    const r = await call(app, "/api/admin/orders/unified?limit=500");
    assert.equal(r.status, 200);
    const ids = (r.body.items ?? []).map((x: any) => x.id);
    assert.ok(ids.includes(ORDER_B), "skal se egen ordre");
    assert.ok(!ids.includes(ORDER_A), "skal IKKE se annen tenants ordre");
  });

  it("FORCE RLS + non-bypass-rolle: cross-tenant er fortsatt skjult selv om koden 'glemte' WHERE", async () => {
    // Test at policyen ville fanget et bug der koden glemmer å
    // filtrere på tenant_id. Vi simulerer det ved å query'e direkte i
    // en withTenantScope-blokk uten WHERE.
    const { withTenantScope } = await import("../db-scope");

    // Krever superuser for å lage rolle — hopper ellers (samme mønster
    // som rls-isolation-testen).
    const role = `rls_api_test_${Math.random().toString(36).slice(2, 8)}`;
    let canCreate = false;
    try {
      await db.execute(sql.raw(`CREATE ROLE ${role} NOLOGIN NOBYPASSRLS`));
      await db.execute(sql.raw(`GRANT SELECT ON orders TO ${role}`));
      canCreate = true;
    } catch (err) {
      if (!/permission denied|must be superuser/i.test(String(err))) throw err;
    }
    if (!canCreate) {
      // eslint-disable-next-line no-console
      console.warn("[skip] FORCE-API-test krever superuser");
      return;
    }

    await db.execute(sql`ALTER TABLE orders FORCE ROW LEVEL SECURITY`);
    try {
      // Inni scope=A, query ALLE orders uten WHERE — RLS skal kun
      // returnere tenant A sine.
      const seenAsA = await withTenantScope(TENANT_A, async (tx) => {
        await tx.execute(sql.raw(`SET LOCAL ROLE ${role}`));
        const r = (await tx.execute(
          sql`SELECT id, tenant_id FROM orders WHERE id IN (${ORDER_A}, ${ORDER_B})`,
        )) as unknown as { rows: Array<{ id: string; tenant_id: string }> };
        return r.rows.map((x) => x.id);
      });
      assert.deepEqual(seenAsA, [ORDER_A], "RLS skal hindre cross-tenant selv uten WHERE");
    } finally {
      await db.execute(sql`ALTER TABLE orders NO FORCE ROW LEVEL SECURITY`);
      await db.execute(sql.raw(`REVOKE ALL ON orders FROM ${role}`)).catch(() => {});
      await db.execute(sql.raw(`DROP ROLE IF EXISTS ${role}`)).catch(() => {});
    }
  });
});
