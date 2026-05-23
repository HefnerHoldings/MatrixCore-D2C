// Task #2867 — Tenant-aware DB-scope-wrapper.
//
// Eksisterende rute-lag må manuelt huske `WHERE tenant_id = ?` på hver
// query — risiko for kryss-tenant-lekkasje. `withTenantScope(tenantId,
// fn)` kjører callbacken i en transaksjon med `SET LOCAL
// app.current_tenant_id` slik at Postgres RLS-policy treffer (se
// `migrations/0048_tenant_rls_foundation.sql`).
//
// To bruks-modus:
//   1. `withTenantScope(tenantId, async (tx) => { ... })` — explicit
//      transaksjon. Bruker `tx` (Drizzle PgTransaction) for alle queries.
//   2. `runWithTenantContext(tenantId, async () => { ... })` — alias
//      som returnerer void/T og bare wrapper.
//
// Når RLS_ENFORCED!=='true' fungerer wrappperen som no-op for sikkerhet
// (vi setter fortsatt GUC, men policies er i permissive-mode og
// blokkerer ikke). Det lar oss skipre i staging før prod.
import { sql } from "drizzle-orm";
import { db } from "./db";
import type { PgTransaction } from "drizzle-orm/pg-core";
import { logger } from "./logger";
// Task #3099 — Telemetri-alarm når Postgres avviser en query pga.
// RLS-policy. Statisk import er trygt fordi rls-violation-alerts kun
// avhenger av driftsko-alerts (dispatchAdHocAlert) og logger — ingen
// av dem importerer db-scope tilbake.
import { reportRlsViolation } from "./services/notifications/rls-violation-alerts";

export const RLS_ENFORCED = process.env.RLS_ENFORCED === "true";

// Sentinel for platform-superadmin (kan lese alle tenanter). Når denne
// settes som GUC matcher policy-ene `current_setting() = '*'` og
// returnerer alle rader.
export const PLATFORM_SUPERADMIN_TENANT_SENTINEL = "*";

type Tx = PgTransaction<any, any, any>;

/**
 * Kjør `fn` i en transaksjon der `app.current_tenant_id` er satt til
 * `tenantId`. Postgres RLS-policy på orders/customers/communication_logs/
 * audit_logs/dsar_requests bruker denne GUC-en for å filtrere rader.
 *
 * `tenantId === '*'` betyr platform-superadmin (alle tenanter synlig).
 */
export async function withTenantScope<T>(
  tenantId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (!tenantId) throw new Error("withTenantScope: tenantId kreves");
  try {
    return await db.transaction(async (tx) => {
      // SET LOCAL gjelder kun denne transaksjonen og rulles tilbake
      // automatisk når den committes/rulles tilbake. Ingen lekkasje
      // mellom pool-klienter.
      await tx.execute(sql`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`);
      return fn(tx);
    });
  } catch (err) {
    // Task #3099 — Hvis Postgres avviste med "row-level security"-feil
    // dispatcher vi en drift-alarm før vi kaster videre. Fail-safe:
    // reportRlsViolation sluker egne feil.
    void reportRlsViolation(err, { tenantId });
    throw err;
  }
}

/**
 * Tynn wrapper rundt `withTenantScope` for kall som ikke trenger
 * transaksjons-handle direkte (typisk single-statement reads).
 */
export async function runWithTenantContext<T>(
  tenantId: string,
  fn: () => Promise<T>,
): Promise<T> {
  return withTenantScope(tenantId, async () => fn());
}

/**
 * Wrapper rundt `withTenantScope` som henter tenant fra `req.tenantContext`.
 * Platform-superadmin (rolle `platform_super_admin`) får sentinel-scope
 * slik at de ser alle tenanter. Returnerer null hvis ingen kontekst — i
 * så fall skal route-en svare 403, ikke kjøre uten scope.
 */
export async function withRequestTenantScope<T>(
  req: { tenantContext?: { tenantId?: string | null; roles?: string[] } | null },
  fn: (tx: Tx) => Promise<T>,
): Promise<T | { _denied: true; reason: "no_tenant_context" }> {
  const ctx = req.tenantContext ?? null;
  const isSuper = ctx?.roles?.includes("platform_super_admin") ?? false;
  if (isSuper) return withTenantScope(PLATFORM_SUPERADMIN_TENANT_SENTINEL, fn);
  if (!ctx?.tenantId) return { _denied: true, reason: "no_tenant_context" };
  return withTenantScope(ctx.tenantId, fn);
}

/**
 * Hjelper for å verifisere — fra DB-laget — at en gitt query faktisk
 * filtrerer på tenant. Brukes av integrasjons-testene i
 * `server/__tests__/tenant-rls-isolation.test.ts`.
 */
export async function readCurrentTenantGuc(tx: Tx): Promise<string | null> {
  const rows = (await tx.execute(
    sql`SELECT current_setting('app.current_tenant_id', true) AS tenant_id`,
  )) as unknown as { rows?: Array<{ tenant_id: string | null }> };
  return rows.rows?.[0]?.tenant_id ?? null;
}

/**
 * Logg en advarsel hvis en route forsøker å bruke `db` direkte uten
 * scope mens RLS er enforcing. Stub som kan utvides — i dag bare en
 * one-liner som dev-feedback. Brukes av migrerte ruter for å fange
 * regresjoner.
 */
export function warnUnscopedQueryInProd(routeName: string): void {
  if (!RLS_ENFORCED) return;
  logger.warn("DbScope", "unscoped query under RLS_ENFORCED", { route: routeName });
}
