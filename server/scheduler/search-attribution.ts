// Task #2014 (SS-4) — Nattlig søke-attribusjons-jobb.
//
// For ordre opprettet siste 24 t (uten attribution_source satt):
//   1) Finn siste `search_click` for samme visitor_hash eller
//      customer_id, der det klikkede produkt-slug-et matcher en
//      av ordrens linjer, og klikket skjedde innen 30 dager før
//      ordren ble opprettet.
//   2) Marker ordren med:
//        attribution_source = 'site_search'
//        attribution_meta   = { search_query, query_id, product_slug,
//                                days_to_purchase, clicked_at }
//
// Idempotent via WHERE attribution_source IS NULL — én rad oppdateres
// maks én gang. Hver kjøring loggføres i `automation_runs`
// (kind=`search_attribution`) slik at admin kan inspisere fra
// `/admin/jobs/run-status`.

import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { recordRunError, recordRunSuccess } from "./run-status";
import { ensureOrdersSearchAttributionColumns } from "../services/orders-search-attribution-ensure";
import { ensureSearchAnalyticsEventsTable } from "../services/search-analytics-events-ensure";

const TAG = "SearchAttribution";
const RUN_NAME = "search_attribution";

export const SEARCH_ATTRIBUTION_LOOKBACK_DAYS_DEFAULT = 30;
export const SEARCH_ATTRIBUTION_ORDER_WINDOW_HOURS_DEFAULT = 24;

export interface SearchAttributionResult {
  scanned: number;
  attributed: number;
  failed: number;
}

export async function runSearchAttribution(opts?: {
  /** Hvor langt tilbake i tid vi leter etter klikk (default 30 dager). */
  lookbackDays?: number;
  /** Hvor mange timer tilbake vi henter ordre å attribuere (default 24 t). */
  orderWindowHours?: number;
}): Promise<SearchAttributionResult> {
  const lookbackDays = Math.max(
    1,
    Math.floor(opts?.lookbackDays ?? SEARCH_ATTRIBUTION_LOOKBACK_DAYS_DEFAULT),
  );
  const orderWindowHours = Math.max(
    1,
    Math.floor(opts?.orderWindowHours ?? SEARCH_ATTRIBUTION_ORDER_WINDOW_HOURS_DEFAULT),
  );

  await ensureOrdersSearchAttributionColumns();
  await ensureSearchAnalyticsEventsTable();

  // Hent ordre vi skal vurdere — ny enough at relaterte søk-klikk
  // fortsatt er innen lookbackDays-vinduet, og uten attribusjon.
  const orderRows = await db.execute<
    {
      id: string;
      customer_id: string | null;
      visitor_id: string | null;
      created_at: string;
    } & Record<string, unknown>
  >(sql`
    SELECT id, customer_id, visitor_id, created_at
    FROM orders
    WHERE attribution_source IS NULL
      AND created_at >= NOW() - (${orderWindowHours} || ' hours')::interval
    ORDER BY created_at DESC
    LIMIT 5000
  `);

  let attributed = 0;
  let failed = 0;
  for (const order of orderRows.rows) {
    try {
      // Finn beste matchende search_click — samme visitor eller customer,
      // samme produkt-slug som en av ordrens linjer, klikket innen
      // [created_at - lookbackDays, created_at].
      const match = await db.execute<
        {
          query_text: string;
          query_id: string | null;
          product_slug: string;
          created_at: string;
        } & Record<string, unknown>
      >(sql`
        SELECT s.query_text, s.query_id, s.product_slug, s.created_at, s.source
        FROM search_analytics_events s
        INNER JOIN order_items oi ON oi.product_slug = s.product_slug
        WHERE oi.order_id = ${order.id}
          AND s.event_name = 'search_click'
          AND s.product_slug IS NOT NULL
          AND s.created_at <= ${order.created_at}::timestamp
          AND s.created_at >= ${order.created_at}::timestamp - (${lookbackDays} || ' days')::interval
          AND (
            (${order.customer_id ?? null}::varchar IS NOT NULL AND s.customer_id = ${order.customer_id ?? null}::varchar)
            OR (${order.visitor_id ?? null}::text IS NOT NULL AND s.visitor_hash = ${order.visitor_id ?? null}::text)
          )
        ORDER BY s.created_at DESC
        LIMIT 1
      `);
      const m = match.rows[0];
      if (!m) continue;

      const clickedAt = new Date(String(m.created_at));
      const orderedAt = new Date(String(order.created_at));
      const daysToPurchase = Math.max(
        0,
        Math.floor((orderedAt.getTime() - clickedAt.getTime()) / (1000 * 60 * 60 * 24)),
      );

      const meta = {
        search_query: m.query_text,
        query_id: m.query_id ?? null,
        product_slug: m.product_slug,
        days_to_purchase: daysToPurchase,
        clicked_at: clickedAt.toISOString(),
        // Task #2068 — Lagre kilden for søke-klikket (`trending`,
        // `suggest`, `direct`, …) slik at admin-rapporten kan
        // beregne konvertering pr. trending-widget.
        search_source: (m as { source?: string | null }).source ?? null,
      };

      await db.execute(sql`
        UPDATE orders
        SET attribution_source = 'site_search',
            attribution_meta = ${JSON.stringify(meta)}::jsonb
        WHERE id = ${order.id}
          AND attribution_source IS NULL
      `);
      attributed += 1;
    } catch (err) {
      failed += 1;
      logger.warn(TAG, "Failed to attribute order", {
        orderId: order.id,
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { scanned: orderRows.rows.length, attributed, failed };
}

/**
 * Kjøres fra `runDailyTasks`. Wrapper rundt `runSearchAttribution` som
 * loggfører i automation_runs / `recordRunSuccess`/`recordRunError`.
 */
export async function processSearchAttribution(): Promise<SearchAttributionResult> {
  try {
    const result = await runSearchAttribution();
    recordRunSuccess(
      RUN_NAME,
      `scanned=${result.scanned} attributed=${result.attributed} failed=${result.failed}`,
    );
    if (result.attributed > 0) {
      logger.info(
        TAG,
        `attribuerte ${result.attributed}/${result.scanned} ordre til site_search`,
      );
    }
    return result;
  } catch (err) {
    recordRunError(RUN_NAME, err instanceof Error ? err.message : String(err));
    logger.error(TAG, "processSearchAttribution feilet", {
      err: err instanceof Error ? err.message : String(err),
    });
    return { scanned: 0, attributed: 0, failed: 0 };
  }
}
