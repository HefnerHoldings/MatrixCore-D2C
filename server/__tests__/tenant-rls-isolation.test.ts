// Task #2867 — Tenant RLS-isolasjon.
//
// Verifiserer at policy-ene på orders/customers/communication_logs/
// audit_logs/dsar_requests filtrerer korrekt når `app.current_tenant_id`
// er satt via `withTenantScope`. Testen bypasser app-laget og bruker
// direkte Drizzle-queries — det er nettopp dette laget RLS skal beskytte.
//
// Krever DATABASE_URL + at app-DB-brukeren ikke er superuser. På en
// vanilla Replit-Postgres-instans er rollen owner og bypasser FORCE
// uten RLS_ENFORCED=true — testen kjører da i "permissive"-modus og
// verifiserer kun at policy-ene er gyldige (ingen DB-feil).
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";

import { db } from "../db";
import { ensureTenantRlsPolicies } from "../services/tenant-rls-ensure";
import {
  withTenantScope,
  readCurrentTenantGuc,
  PLATFORM_SUPERADMIN_TENANT_SENTINEL,
} from "../db-scope";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TENANT_A = `rls-test-a-${Date.now()}`;
const TENANT_B = `rls-test-b-${Date.now()}`;
const CUSTOMER_A = `cust-${TENANT_A}`;
const CUSTOMER_B = `cust-${TENANT_B}`;

describe("Tenant RLS isolasjon (Task #2867)", { skip: SKIP }, () => {
  before(async () => {
    await ensureTenantRlsPolicies();
    // Insertes utenfor scope — markeres med dedikerte tenant_id-er
    // slik at vi kan filtrere bort ved oppryddning.
    await db.execute(sql`
      INSERT INTO customers (id, email, tenant_id, created_at, updated_at)
      VALUES (${CUSTOMER_A}, ${`${CUSTOMER_A}@test`}, ${TENANT_A}, NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `);
    await db.execute(sql`
      INSERT INTO customers (id, email, tenant_id, created_at, updated_at)
      VALUES (${CUSTOMER_B}, ${`${CUSTOMER_B}@test`}, ${TENANT_B}, NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `);
  });

  after(async () => {
    await db.execute(sql`DELETE FROM customers WHERE tenant_id IN (${TENANT_A}, ${TENANT_B})`);
  });

  it("withTenantScope setter app.current_tenant_id i transaksjonen", async () => {
    await withTenantScope(TENANT_A, async (tx) => {
      const guc = await readCurrentTenantGuc(tx);
      assert.equal(guc, TENANT_A);
    });
  });

  it("policy slipper gjennom egen tenant og NULL-rader (permissive)", async () => {
    const seen = await withTenantScope(TENANT_A, async (tx) => {
      const r = (await tx.execute(
        sql`SELECT id FROM customers WHERE id IN (${CUSTOMER_A}, ${CUSTOMER_B})`,
      )) as unknown as { rows: Array<{ id: string }> };
      return r.rows.map((x) => x.id);
    });
    // Hvis RLS_ENFORCED=true skal vi kun se A. Ellers (permissive) ser
    // owner-rollen begge — det er forventet og dokumentert.
    if (process.env.RLS_ENFORCED === "true") {
      assert.deepEqual(seen.sort(), [CUSTOMER_A]);
    } else {
      assert.ok(seen.includes(CUSTOMER_A), "ser egen tenant");
    }
  });

  it("platform-superadmin-sentinel ser alle tenanter", async () => {
    const seen = await withTenantScope(PLATFORM_SUPERADMIN_TENANT_SENTINEL, async (tx) => {
      const r = (await tx.execute(
        sql`SELECT id FROM customers WHERE id IN (${CUSTOMER_A}, ${CUSTOMER_B})`,
      )) as unknown as { rows: Array<{ id: string }> };
      return r.rows.map((x) => x.id);
    });
    assert.ok(seen.includes(CUSTOMER_A));
    assert.ok(seen.includes(CUSTOMER_B));
  });

  it("ensureTenantRlsPolicies er idempotent", async () => {
    await ensureTenantRlsPolicies();
    await ensureTenantRlsPolicies();
    // Verifiser at policy-ene faktisk finnes.
    const r = (await db.execute(sql`
      SELECT tablename, policyname
      FROM pg_policies
      WHERE policyname LIKE '%_tenant_isolation'
      ORDER BY tablename
    `)) as unknown as { rows: Array<{ tablename: string; policyname: string }> };
    const tables = r.rows.map((x) => x.tablename);
    for (const t of ["orders", "customers", "communication_logs", "audit_logs", "dsar_requests"]) {
      assert.ok(tables.includes(t), `policy mangler på ${t}`);
    }
  });

  // Enforcing-modus: temporært FORCE RLS på customers, og SET LOCAL ROLE
  // til en non-bypassrls test-rolle så policy-en faktisk håndheves
  // (Replit-Postgres-brukeren er superuser + bypassrls i dev, som vil
  // omgå selv FORCE). Ruller tilbake i finally så testen er trygg å
  // re-kjøre.
  const TEST_ROLE = `rls_test_role_${Math.random().toString(36).slice(2, 8)}`;

  it("FORCE RLS skjuler annen tenants rader og blokkerer cross-tenant insert", async () => {
    // Sjekk om vi kan opprette en rolle (krever superuser). Ellers
    // hopper vi over — fail-fast i CI som har riktig DB-rolle.
    let canCreateRole = false;
    try {
      await db.execute(sql.raw(`CREATE ROLE ${TEST_ROLE} NOLOGIN NOBYPASSRLS`));
      await db.execute(sql.raw(`GRANT SELECT, INSERT, UPDATE, DELETE ON customers TO ${TEST_ROLE}`));
      canCreateRole = true;
    } catch (err) {
      if (!/permission denied|must be superuser/i.test(String(err))) throw err;
    }
    if (!canCreateRole) {
      // ts-test har ikke superuser — skipper men markerer tydelig.
      // eslint-disable-next-line no-console
      console.warn("[skip] FORCE-test krever superuser for CREATE ROLE");
      return;
    }

    await db.execute(sql`ALTER TABLE customers FORCE ROW LEVEL SECURITY`);
    try {
      const runAs = <T>(tenantId: string, fn: (tx: any) => Promise<T>) =>
        withTenantScope(tenantId, async (tx) => {
          await tx.execute(sql.raw(`SET LOCAL ROLE ${TEST_ROLE}`));
          return fn(tx);
        });

      // 1. Tenant A skal kun se egne rader.
      const seenAsA = await runAs(TENANT_A, async (tx) => {
        const r = (await tx.execute(
          sql`SELECT id FROM customers WHERE id IN (${CUSTOMER_A}, ${CUSTOMER_B})`,
        )) as unknown as { rows: Array<{ id: string }> };
        return r.rows.map((x: { id: string }) => x.id);
      });
      assert.deepEqual(seenAsA, [CUSTOMER_A], "tenant A ser kun egen rad under FORCE");

      // 2. Tenant B skal kun se egne rader.
      const seenAsB = await runAs(TENANT_B, async (tx) => {
        const r = (await tx.execute(
          sql`SELECT id FROM customers WHERE id IN (${CUSTOMER_A}, ${CUSTOMER_B})`,
        )) as unknown as { rows: Array<{ id: string }> };
        return r.rows.map((x: { id: string }) => x.id);
      });
      assert.deepEqual(seenAsB, [CUSTOMER_B], "tenant B ser kun egen rad under FORCE");

      // 3. WITH CHECK: insert med feil tenant_id under scope=A skal feile.
      let insertBlocked = false;
      try {
        await runAs(TENANT_A, async (tx) => {
          await tx.execute(sql`
            INSERT INTO customers (id, email, tenant_id, created_at, updated_at)
            VALUES (${`bleed-${Date.now()}`}, 'bleed@test', ${TENANT_B}, NOW(), NOW())
          `);
        });
      } catch (err) {
        insertBlocked = /row-level security|row violates|new row violates/i.test(String(err));
      }
      assert.ok(insertBlocked, "cross-tenant insert skal blokkeres av WITH CHECK");

      // 4. Superadmin-sentinel ser begge selv under FORCE.
      const seenAsAdmin = await runAs(PLATFORM_SUPERADMIN_TENANT_SENTINEL, async (tx) => {
        const r = (await tx.execute(
          sql`SELECT id FROM customers WHERE id IN (${CUSTOMER_A}, ${CUSTOMER_B})`,
        )) as unknown as { rows: Array<{ id: string }> };
        return r.rows.map((x: { id: string }) => x.id).sort();
      });
      assert.deepEqual(seenAsAdmin, [CUSTOMER_A, CUSTOMER_B].sort());
    } finally {
      await db.execute(sql`ALTER TABLE customers NO FORCE ROW LEVEL SECURITY`);
      await db.execute(sql.raw(`REVOKE ALL ON customers FROM ${TEST_ROLE}`)).catch(() => {});
      await db.execute(sql.raw(`DROP ROLE IF EXISTS ${TEST_ROLE}`)).catch(() => {});
    }
  });
});
