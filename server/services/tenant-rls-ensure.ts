// Task #2867 — Idempotent oppsett av Row-Level Security pr. tenant.
//
// Kjøres ved server-oppstart (etter `ensureMultiTenantColumns`) og er
// trygg å re-kjøre. To-faset utrulling:
//   1. RLS_ENFORCED!=='true' → policy-er opprettes, RLS aktiveres
//      ikke (alle queries går gjennom som før). Lar oss validere
//      backfill/policy-syntax i staging.
//   2. RLS_ENFORCED==='true' → ENABLE + FORCE RLS slik at alle queries
//      (også app-bruker) må sette `app.current_tenant_id`.
//
// Tabeller som dekkes (de mest sensitive):
//   - orders, customers (tenant_id finnes allerede)
//   - communication_logs, audit_logs (tenant_id legges til her, nullable)
//   - dsar_requests (tenant_id finnes allerede)
//
// Policy-mønster:
//   USING (
//        tenant_id IS NULL                                        -- legacy/global
//     OR current_setting('app.current_tenant_id', true) = '*'     -- platform admin
//     OR tenant_id = current_setting('app.current_tenant_id', true)
//   )
import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";

const RLS_TABLES = [
  "orders",
  "customers",
  "communication_logs",
  "audit_logs",
  "dsar_requests",
] as const;

export async function ensureTenantRlsPolicies(): Promise<void> {
  try {
    // 1. Sørg for at tenant_id-kolonner finnes på tabeller som mangler.
    //    audit_logs og communication_logs har dem ikke i Drizzle-schemaet
    //    (legacy). Lagrer som nullable så eksisterende inserts ikke
    //    krasjer; policy-en behandler NULL som "synlig for alle".
    await db.execute(sql`ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS tenant_id varchar`);
    await db.execute(sql`ALTER TABLE communication_logs ADD COLUMN IF NOT EXISTS tenant_id varchar`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS audit_logs_tenant_idx ON audit_logs(tenant_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS communication_logs_tenant_idx ON communication_logs(tenant_id)`);

    // 2. Indekser på tenant_id der de mangler (performance-audit fra
    //    task-steg 7).
    await db.execute(sql`CREATE INDEX IF NOT EXISTS orders_tenant_id_idx ON orders(tenant_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS customers_tenant_id_idx ON customers(tenant_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS dsar_requests_tenant_id_idx ON dsar_requests(tenant_id)`);

    // 3. Opprett policy-ene (idempotent — DROP + CREATE).
    for (const table of RLS_TABLES) {
      const policyName = `${table}_tenant_isolation`;
      await db.execute(sql.raw(`DROP POLICY IF EXISTS ${policyName} ON ${table}`));
      await db.execute(
        sql.raw(`
          CREATE POLICY ${policyName} ON ${table}
          USING (
            tenant_id IS NULL
            OR current_setting('app.current_tenant_id', true) = '*'
            OR current_setting('app.current_tenant_id', true) = ''
            OR tenant_id = current_setting('app.current_tenant_id', true)
          )
          WITH CHECK (
            tenant_id IS NULL
            OR current_setting('app.current_tenant_id', true) = '*'
            OR current_setting('app.current_tenant_id', true) = ''
            OR tenant_id = current_setting('app.current_tenant_id', true)
          )
        `),
      );
    }

    // 4. Toggle ENABLE/FORCE basert på flag.
    const enforce = process.env.RLS_ENFORCED === "true";
    for (const table of RLS_TABLES) {
      if (enforce) {
        await db.execute(sql.raw(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`));
        await db.execute(sql.raw(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`));
      } else {
        // Permissive: aktiver RLS men ikke FORCE — superuser/eier
        // bypasser policy. Lar oss validere uten å bryte prod.
        await db.execute(sql.raw(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`));
        await db.execute(sql.raw(`ALTER TABLE ${table} NO FORCE ROW LEVEL SECURITY`));
      }
    }

    logger.info("TenantRLS", "policies ensured", {
      enforce,
      tables: RLS_TABLES.length,
    });
  } catch (err) {
    // Fail-closed når RLS_ENFORCED=true: vi MÅ ikke starte admin med
    // brutt policy-state — det betyr tenant-data kan lekke fra første
    // request. I permissive mode logger vi og fortsetter (policy-en
    // har ikke begynt å håndheve enda).
    logger.error("TenantRLS", "ensureTenantRlsPolicies failed", {
      error: err instanceof Error ? err.message : String(err),
      enforce: process.env.RLS_ENFORCED === "true",
    });
    if (process.env.RLS_ENFORCED === "true") {
      throw err instanceof Error
        ? err
        : new Error(`ensureTenantRlsPolicies failed: ${String(err)}`);
    }
  }
}
