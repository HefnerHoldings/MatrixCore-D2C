// Task #2792 — Whitelisted host-API som er tilgjengelig i sandbox-konteksten.
//
// Hver host-funksjon er pakket inn slik at den krever et spesifikt scope
// fra det utstedte scope-tokenet. Ingen funksjoner gir tilgang til
// `process`, `fs`, `net` eller andre Node-globaler (jf. T-N1).
//
// MVP-API:
//   matrixcore.scopes                      → string[] (read-only kopi)
//   matrixcore.installation.id             → string
//   matrixcore.installation.tenantId       → string
//   matrixcore.catalog.listProducts()      → krever scope `catalog.read`
//   matrixcore.orders.summary()            → krever scope `orders.read`
//   matrixcore.log(msg)                    → buffrer logg som returneres til admin
//
// Implementasjonene er bevisst stub-aktige: de slår opp i samme database
// som resten av plattformen, men returnerer kun et lite, sikkert subset.
// Når Steg 3 utvider extension-API-et (HTTP-utgående, kø-jobber, m.m.)
// legges nye funksjoner inn her med korresponderende scope-sjekk.

import { sql } from "drizzle-orm";
import { db } from "../../db";

export interface HostContext {
  installationId: string;
  tenantId: string;
  scopes: ReadonlySet<string>;
  logs: string[];
}

export class ScopeDeniedError extends Error {
  readonly code = "scope_denied";
  constructor(public scope: string) {
    super(`scope_denied:${scope}`);
  }
}

function requireScope(ctx: HostContext, scope: string) {
  if (!ctx.scopes.has(scope)) throw new ScopeDeniedError(scope);
}

async function listProducts(ctx: HostContext): Promise<unknown[]> {
  requireScope(ctx, "catalog.read");
  // Bruk raw SQL slik at vi ikke binder oss til en konkret tabell-struktur
  // her — sandbox-API-et skal være stabilt selv om interne tabeller endres.
  const rows = await db.execute<{ id: string; name: string }>(
    sql`SELECT id, name FROM products WHERE tenant_id = ${ctx.tenantId} LIMIT 50`,
  );
  return (rows as unknown as { rows?: unknown[] }).rows ?? (rows as unknown as unknown[]);
}

async function ordersSummary(ctx: HostContext): Promise<{ count: number }> {
  requireScope(ctx, "orders.read");
  const result = await db.execute<{ count: string }>(
    sql`SELECT COUNT(*)::text AS count FROM orders WHERE tenant_id = ${ctx.tenantId}`,
  );
  const row = ((result as unknown as { rows?: { count: string }[] }).rows ?? [])[0];
  return { count: Number(row?.count ?? 0) };
}

export function buildHostApi(ctx: HostContext): Record<string, unknown> {
  return {
    scopes: Array.from(ctx.scopes),
    installation: { id: ctx.installationId, tenantId: ctx.tenantId },
    catalog: {
      listProducts: () => listProducts(ctx),
    },
    orders: {
      summary: () => ordersSummary(ctx),
    },
    log: (msg: unknown) => {
      const text = typeof msg === "string" ? msg : JSON.stringify(msg);
      if (ctx.logs.length < 100) ctx.logs.push(text.slice(0, 1000));
    },
  };
}
