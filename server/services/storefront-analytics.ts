// Task #922 — Aggregat for per-produkt konverteringstrakt
// (View → Cart → Purchase) som drar ut tallene admin-rapporten viser i
// "Konverteringstrakt per produkt". `view_item`, `add_to_cart` og
// `begin_checkout` kommer fra `storefront_product_events` (skrevet av
// `/tracking/event`-handleren), mens `purchases` aggregeres fra
// `order_items` joinet mot `orders` for å bevare den autoritative kilden
// til faktiske kjøp.
//
// Returneres alltid som array — tom liste når ingen produkter har
// trafikk, slik at UI kan rendre tom-tilstanden uten ekstra spørringer.

import { db } from "./../db";
import { sql } from "drizzle-orm";
import {
  storefrontProductEvents,
  orderItems,
  orders,
  products as productsTable,
} from "@shared/schema";
import { ensureStorefrontProductEventsTable } from "./storefront-product-events-ensure";

const EXCLUDED_PURCHASE_STATUSES = [
  "cancelled",
  "refunded",
  "fraud_held",
  "failed",
  "woo_failed",
  "woo_failed_permanent",
];

export interface ProductFunnelRow {
  productSlug: string;
  productName: string;
  views: number;
  addToCarts: number;
  beginCheckouts: number;
  purchases: number;
  /** Andel av views som førte til legg-i-handlekurv. `null` når views = 0. */
  viewToCartRate: number | null;
  /** Andel av legg-i-handlekurv som førte til faktisk kjøp. `null` når addToCarts = 0. */
  cartToPurchaseRate: number | null;
  /** Andel av views som førte til kjøp. `null` når views = 0. */
  viewToPurchaseRate: number | null;
}

export interface ProductFunnelReport {
  days: number;
  totalViews: number;
  totalAddToCarts: number;
  totalPurchases: number;
  rows: ProductFunnelRow[];
}

export async function getProductFunnel(days: number): Promise<ProductFunnelReport> {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  // Tabellen kan mangle på fronter som ennå ikke har tatt imot et
  // tracking-event. Sørg for at den finnes før vi spør — ellers ville
  // første dashboard-load på en ny front kastet 500.
  await ensureStorefrontProductEventsTable();

  const excludedList = sql.join(EXCLUDED_PURCHASE_STATUSES.map(s => sql`${s}`), sql`, `);

  // Aggregat per produkt-slug på tvers av view_item / add_to_cart /
  // begin_checkout, slått sammen med kjøp fra order_items, og pyntet
  // med produkt-navn fra `products`-katalogen (faller tilbake til slug
  // når produktet ikke lenger finnes).
  const rows = await db.execute(sql`
    WITH ev AS (
      SELECT
        ${storefrontProductEvents.productSlug} AS slug,
        SUM(CASE WHEN ${storefrontProductEvents.eventName} = 'view_item'      THEN 1 ELSE 0 END)::int AS views,
        SUM(CASE WHEN ${storefrontProductEvents.eventName} = 'add_to_cart'    THEN 1 ELSE 0 END)::int AS add_to_carts,
        SUM(CASE WHEN ${storefrontProductEvents.eventName} = 'begin_checkout' THEN 1 ELSE 0 END)::int AS begin_checkouts
      FROM ${storefrontProductEvents}
      WHERE ${storefrontProductEvents.createdAt} >= ${startDate}
        AND ${storefrontProductEvents.productSlug} IS NOT NULL
      GROUP BY ${storefrontProductEvents.productSlug}
    ),
    pur AS (
      SELECT
        ${orderItems.productSlug} AS slug,
        COALESCE(SUM(${orderItems.quantity}), 0)::int AS purchases
      FROM ${orderItems}
      JOIN ${orders} ON ${orders.id} = ${orderItems.orderId}
      WHERE ${orders.createdAt} >= ${startDate}
        AND ${orderItems.productSlug} IS NOT NULL
        AND (${orders.status} IS NULL OR ${orders.status} NOT IN (${excludedList}))
      GROUP BY ${orderItems.productSlug}
    )
    SELECT
      COALESCE(ev.slug, pur.slug) AS product_slug,
      COALESCE(ev.views, 0)            AS views,
      COALESCE(ev.add_to_carts, 0)     AS add_to_carts,
      COALESCE(ev.begin_checkouts, 0)  AS begin_checkouts,
      COALESCE(pur.purchases, 0)       AS purchases,
      ${productsTable.name}            AS product_name
    FROM ev
    FULL OUTER JOIN pur ON ev.slug = pur.slug
    LEFT JOIN ${productsTable} ON ${productsTable.slug} = COALESCE(ev.slug, pur.slug)
    WHERE COALESCE(ev.slug, pur.slug) IS NOT NULL
    ORDER BY COALESCE(ev.views, 0) DESC, COALESCE(pur.purchases, 0) DESC
  `);

  type Row = {
    product_slug: string;
    views: number | string;
    add_to_carts: number | string;
    begin_checkouts: number | string;
    purchases: number | string;
    product_name: string | null;
  };

  const out: ProductFunnelRow[] = (rows.rows as Row[]).map((r) => {
    const views = Number(r.views) || 0;
    const addToCarts = Number(r.add_to_carts) || 0;
    const beginCheckouts = Number(r.begin_checkouts) || 0;
    const purchases = Number(r.purchases) || 0;
    return {
      productSlug: r.product_slug,
      productName: r.product_name ?? r.product_slug,
      views,
      addToCarts,
      beginCheckouts,
      purchases,
      viewToCartRate: views > 0 ? addToCarts / views : null,
      cartToPurchaseRate: addToCarts > 0 ? purchases / addToCarts : null,
      viewToPurchaseRate: views > 0 ? purchases / views : null,
    };
  });

  const totals = out.reduce(
    (acc, r) => {
      acc.views += r.views;
      acc.addToCarts += r.addToCarts;
      acc.purchases += r.purchases;
      return acc;
    },
    { views: 0, addToCarts: 0, purchases: 0 },
  );

  return {
    days,
    totalViews: totals.views,
    totalAddToCarts: totals.addToCarts,
    totalPurchases: totals.purchases,
    rows: out,
  };
}
