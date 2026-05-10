// Task #1976 — Bundles B-3: Innsikts-aggregat for kannibalisering og
// funnel-attribusjon.
//
// Brukes av admin-side `/admin/nettbutikk/bundles/innsikt` og av
// drawer-en på Bundles-tabellen. To uavhengige aggregater:
//
//   1. getCannibalizationReport(days, frontId)
//      Pr. bundle: hvor mange ordrer/omsetning som kom inn på
//      bundle-SKU vs. på komponent-SKU-er solgt enkeltvis i samme
//      periode. Kannibaliserings-prosent = bundle-units /
//      (bundle-units + standalone-units).
//
//   2. getBundleFunnel(bundleId, days)
//      Pr. komponent i bundlen: antall klikk → kurv-tillegg → kjøp,
//      koblet via session_id (cookie-sesjon). cart_add hentes fra
//      storefront_product_events (event_name='add_to_cart') og kjøp
//      fra `orders` (session_id-kolonnen).

import { sql } from "drizzle-orm";
import { db } from "../db";

export interface CannibalizationRow {
  bundleId: string;
  bundleSku: string;
  name: string;
  bundleOrders: number;
  bundleUnits: number;
  bundleRevenueOre: number;
  standaloneOrders: number;
  standaloneUnits: number;
  standaloneRevenueOre: number;
  /** units sold som bundle / (bundle + standalone). 0..1. */
  cannibalizationRate: number;
  /** Netto-bidrag = bundleRevenue − standaloneRevenue (ren signal,
   *  uten margin-justering — den ligger i front-spesifikk regnskap). */
  netContributionOre: number;
}

export interface CannibalizationReport {
  windowDays: number;
  since: string;
  frontId: string | null;
  rows: CannibalizationRow[];
}

export async function getCannibalizationReport(
  days: number,
  frontId: string | null,
): Promise<CannibalizationReport> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  // Hent alle bundles + komponentene deres. Vi gjør all aggregering i
  // SQL: én CTE for bundle-salg (sku=bundle_sku) og én for komponent-
  // salg (sku ∈ komponentene MEN sku != bundle_sku). Front-filteret
  // anvendes på `orders.front_id`.
  const result = await db.execute<{
    bundle_id: string;
    bundle_sku: string;
    name: string;
    bundle_orders: string;
    bundle_units: string;
    bundle_revenue_ore: string;
    standalone_orders: string;
    standalone_units: string;
    standalone_revenue_ore: string;
  }>(sql`
    WITH filtered_orders AS (
      -- Tidlig filter på orders (periode + front + status) slik at
      -- aggregatene under ALDRI ser rader utenfor vinduet (kritisk —
      -- LEFT JOIN på filter-kolonner ville ellers slippe gjennom alle
      -- linjer der oi finnes men o er filtrert bort).
      SELECT o.id, o.created_at, o.front_id
      FROM orders o
      WHERE o.created_at >= ${since}
        AND o.status NOT IN ('cancelled','refunded')
        ${frontId ? sql`AND o.front_id = ${frontId}` : sql``}
    ),
    bundle_sales AS (
      SELECT b.id AS bundle_id,
             b.bundle_sku,
             b.name,
             COUNT(DISTINCT oi.order_id) AS bundle_orders,
             COALESCE(SUM(oi.quantity), 0) AS bundle_units,
             COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS bundle_revenue_ore
      FROM bundles b
      LEFT JOIN order_items oi ON oi.sku = b.bundle_sku
      LEFT JOIN filtered_orders o ON o.id = oi.order_id
      WHERE oi.order_id IS NULL OR o.id IS NOT NULL
      GROUP BY b.id, b.bundle_sku, b.name
    ),
    standalone_sales AS (
      SELECT bc.bundle_id,
             COUNT(DISTINCT oi.order_id) AS standalone_orders,
             COALESCE(SUM(oi.quantity), 0) AS standalone_units,
             COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS standalone_revenue_ore
      FROM bundle_components bc
      JOIN bundles b ON b.id = bc.bundle_id
      JOIN order_items oi ON oi.sku = bc.component_sku
        AND oi.sku <> b.bundle_sku
      JOIN filtered_orders o ON o.id = oi.order_id
      GROUP BY bc.bundle_id
    )
    SELECT bs.bundle_id,
           bs.bundle_sku,
           bs.name,
           bs.bundle_orders::text,
           bs.bundle_units::text,
           bs.bundle_revenue_ore::text,
           COALESCE(ss.standalone_orders, 0)::text   AS standalone_orders,
           COALESCE(ss.standalone_units, 0)::text    AS standalone_units,
           COALESCE(ss.standalone_revenue_ore, 0)::text AS standalone_revenue_ore
    FROM bundle_sales bs
    LEFT JOIN standalone_sales ss ON ss.bundle_id = bs.bundle_id
    ORDER BY bs.bundle_revenue_ore DESC, bs.name ASC
  `);

  const rows: CannibalizationRow[] = (result.rows ?? []).map((r) => {
    const bundleUnits = Number(r.bundle_units) || 0;
    const standaloneUnits = Number(r.standalone_units) || 0;
    const bundleRev = Number(r.bundle_revenue_ore) || 0;
    const standaloneRev = Number(r.standalone_revenue_ore) || 0;
    const denom = bundleUnits + standaloneUnits;
    return {
      bundleId: r.bundle_id,
      bundleSku: r.bundle_sku,
      name: r.name,
      bundleOrders: Number(r.bundle_orders) || 0,
      bundleUnits,
      bundleRevenueOre: bundleRev,
      standaloneOrders: Number(r.standalone_orders) || 0,
      standaloneUnits,
      standaloneRevenueOre: standaloneRev,
      cannibalizationRate: denom > 0 ? bundleUnits / denom : 0,
      netContributionOre: bundleRev - standaloneRev,
    };
  });

  return {
    windowDays: days,
    since: since.toISOString(),
    frontId,
    rows,
  };
}

export interface FunnelComponentRow {
  componentSku: string;
  productId: string | null;
  clicks: number;
  /** Antall unike sesjoner med klikk på denne komponenten. */
  uniqueClickSessions: number;
  /** Sesjoner med klikk som senere fikk add_to_cart (på samme sesjon). */
  cartSessions: number;
  /** Sesjoner med klikk som senere fikk en gjennomført ordre med bundle-SKU. */
  purchaseSessions: number;
  /** clicks → cart (CTR). */
  cartRate: number;
  /** cart → purchase (CR). */
  purchaseRate: number;
  /** clicks → purchase (samlet konvertering). */
  overallRate: number;
}

export interface BundleFunnelReport {
  bundleId: string;
  bundleSku: string;
  windowDays: number;
  since: string;
  totalClicks: number;
  totalUniqueSessions: number;
  totalCartSessions: number;
  totalPurchaseSessions: number;
  components: FunnelComponentRow[];
}

export async function getBundleFunnel(
  bundleId: string,
  days: number,
): Promise<BundleFunnelReport | null> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const [bundleRow] = (await db.execute<{ bundle_sku: string }>(sql`
    SELECT bundle_sku FROM bundles WHERE id = ${bundleId} LIMIT 1
  `)).rows ?? [];
  if (!bundleRow) return null;

  // Pr. komponent: klikk-antall + unike sesjoner. Deretter LEFT JOIN
  // mot sesjoner som har et add_to_cart-event eller en ordre i samme
  // tidsvindu. Vi bruker session_id som join-key (cookie-sesjon).
  const componentRows = await db.execute<{
    component_sku: string;
    product_id: string | null;
    clicks: string;
    unique_sessions: string;
    cart_sessions: string;
    purchase_sessions: string;
  }>(sql`
    WITH clicks AS (
      SELECT component_sku,
             product_id,
             session_id,
             COUNT(*) AS click_count
      FROM bundle_component_clicks
      WHERE bundle_id = ${bundleId}
        AND created_at >= ${since}
      GROUP BY component_sku, product_id, session_id
    ),
    cart AS (
      SELECT DISTINCT session_id
      FROM storefront_product_events
      WHERE event_name = 'add_to_cart'
        AND created_at >= ${since}
        AND session_id IS NOT NULL
    ),
    purchases AS (
      SELECT DISTINCT o.session_id
      FROM orders o
      JOIN order_items oi ON oi.order_id = o.id
      WHERE oi.sku = ${bundleRow.bundle_sku}
        AND o.created_at >= ${since}
        AND o.status NOT IN ('cancelled','refunded')
        AND o.session_id IS NOT NULL
    )
    SELECT c.component_sku,
           MAX(c.product_id) AS product_id,
           SUM(c.click_count)::text AS clicks,
           COUNT(DISTINCT c.session_id)::text AS unique_sessions,
           COUNT(DISTINCT CASE WHEN cart.session_id IS NOT NULL THEN c.session_id END)::text AS cart_sessions,
           COUNT(DISTINCT CASE WHEN p.session_id IS NOT NULL THEN c.session_id END)::text AS purchase_sessions
    FROM clicks c
    LEFT JOIN cart      ON cart.session_id = c.session_id
    LEFT JOIN purchases p ON p.session_id  = c.session_id
    GROUP BY c.component_sku
    ORDER BY SUM(c.click_count) DESC
  `);

  const components: FunnelComponentRow[] = (componentRows.rows ?? []).map((r) => {
    const clicks = Number(r.clicks) || 0;
    const uniq = Number(r.unique_sessions) || 0;
    const cart = Number(r.cart_sessions) || 0;
    const purch = Number(r.purchase_sessions) || 0;
    return {
      componentSku: r.component_sku,
      productId: r.product_id,
      clicks,
      uniqueClickSessions: uniq,
      cartSessions: cart,
      purchaseSessions: purch,
      cartRate: uniq > 0 ? cart / uniq : 0,
      purchaseRate: cart > 0 ? purch / cart : 0,
      overallRate: uniq > 0 ? purch / uniq : 0,
    };
  });

  const totals = components.reduce(
    (acc, c) => ({
      clicks: acc.clicks + c.clicks,
      uniq: acc.uniq + c.uniqueClickSessions,
      cart: acc.cart + c.cartSessions,
      purch: acc.purch + c.purchaseSessions,
    }),
    { clicks: 0, uniq: 0, cart: 0, purch: 0 },
  );

  return {
    bundleId,
    bundleSku: bundleRow.bundle_sku,
    windowDays: days,
    since: since.toISOString(),
    totalClicks: totals.clicks,
    totalUniqueSessions: totals.uniq,
    totalCartSessions: totals.cart,
    totalPurchaseSessions: totals.purch,
    components,
  };
}
