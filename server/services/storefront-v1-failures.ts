// Task #590 — Recorder for /api/storefront/v1 write failures.
//
// Hver av de tre rad-skapende v1-handlerne (`/checkout/submit`, `/consent`,
// `/reviews`) kaller `recordStorefrontV1WriteFailure(...)` når en feil
// (eksepsjon eller ikke-suksess HTTP-status fra forwardet legacy-handler)
// inntreffer. Vi:
//   1. Logger en strukturert `storefront_v1.write_failed`-rad via
//      `logger.error` slik at on-call kan grep'e den i prod-loggen.
//   2. Persisterer en kort rad i `storefront_v1_write_failures` så
//      admin-flaten kan vise siste N feil uten log-aggregator.
//
// DB-skrivet er best-effort — om det selv feiler logger vi det og lar
// originalfeilen passere uendret (vi vil ALDRI gjøre en ekstra prod-
// feilsituasjon verre).
import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  storefrontV1WriteFailures,
  STOREFRONT_V1_WRITE_FAILURES_DDL,
} from "@shared/schema/storefront-v1-failures";

let tableReady: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = db
      .execute(STOREFRONT_V1_WRITE_FAILURES_DDL)
      .then(() => undefined)
      .catch((err) => {
        tableReady = null;
        throw err;
      });
  }
  return tableReady;
}

export interface RecordWriteFailureInput {
  route: string;
  frontSlug?: string | null;
  httpStatus?: number | null;
  err?: unknown;
  reason?: string;
}

function extractSqlState(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const code = (err as { code?: unknown }).code;
  if (typeof code === "string" && code.length > 0) return code;
  return null;
}

function extractReason(err: unknown, fallback?: string): string {
  if (err instanceof Error && err.message) return err.message.slice(0, 500);
  if (typeof err === "string" && err.length > 0) return err.slice(0, 500);
  if (err && typeof err === "object") {
    const msg = (err as { error?: unknown; message?: unknown }).error
      ?? (err as { message?: unknown }).message;
    if (typeof msg === "string" && msg.length > 0) return msg.slice(0, 500);
  }
  return (fallback ?? "unknown").slice(0, 500);
}

export async function recordStorefrontV1WriteFailure(
  input: RecordWriteFailureInput,
): Promise<void> {
  const sqlState = extractSqlState(input.err);
  const reason = extractReason(input.err, input.reason);
  const httpStatus = input.httpStatus != null ? String(input.httpStatus) : null;
  const frontSlug = input.frontSlug ?? null;

  // Strukturert logg-linje — typen `storefront_v1.write_failed` lar
  // alarmer plukke opp dette uten regex-matching på fri tekst.
  logger.error("StorefrontV1", "storefront_v1.write_failed", {
    route: input.route,
    frontSlug,
    sqlState,
    httpStatus,
    reason,
  });

  try {
    await ensureTable();
    await db.insert(storefrontV1WriteFailures).values({
      route: input.route,
      frontSlug,
      sqlState,
      httpStatus,
      reason,
    });
  } catch (persistErr) {
    logger.warn("StorefrontV1", "kunne ikke persistere write-failure", {
      error: persistErr instanceof Error ? persistErr.message : String(persistErr),
      route: input.route,
    });
  }
}

export interface ListWriteFailuresOptions {
  limit?: number;
}

export async function listRecentStorefrontV1WriteFailures(
  opts: ListWriteFailuresOptions = {},
): Promise<Array<{
  id: string;
  occurredAt: string;
  route: string;
  frontSlug: string | null;
  sqlState: string | null;
  httpStatus: string | null;
  reason: string;
}>> {
  const limit = Math.max(1, Math.min(500, opts.limit ?? 100));
  await ensureTable();
  const rows = await db.execute<{
    id: string;
    occurred_at: Date | string;
    route: string;
    front_slug: string | null;
    sql_state: string | null;
    http_status: string | null;
    reason: string;
  }>(sql`
    SELECT id, occurred_at, route, front_slug, sql_state, http_status, reason
    FROM storefront_v1_write_failures
    ORDER BY occurred_at DESC
    LIMIT ${limit}
  `);
  const data = (rows as unknown as { rows?: unknown[] }).rows ?? (rows as unknown as unknown[]);
  return (data as Array<{
    id: string;
    occurred_at: Date | string;
    route: string;
    front_slug: string | null;
    sql_state: string | null;
    http_status: string | null;
    reason: string;
  }>).map((r) => ({
    id: r.id,
    occurredAt: r.occurred_at instanceof Date ? r.occurred_at.toISOString() : String(r.occurred_at),
    route: r.route,
    frontSlug: r.front_slug,
    sqlState: r.sql_state,
    httpStatus: r.http_status,
    reason: r.reason,
  }));
}
