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
  storefrontArticleEvents,
  orderItems,
  orders,
  products as productsTable,
  articles as articlesTable,
} from "@shared/schema";
import { ensureStorefrontProductEventsTable } from "./storefront-product-events-ensure";
import { ensureStorefrontArticleEventsTable } from "./storefront-article-events-ensure";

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

// Task #1411 — Scroll-engasjement per produkt. Aggregerer
// `view_item_scroll_50` / `view_item_scroll_90` mot `view_item` fra
// `storefront_product_events` slik at innholds-teamet kan se hvor
// stor andel av produkt-besøkene som leste til 50 % og 90 %.
export interface ProductScrollRow {
  productSlug: string;
  productName: string;
  views: number;
  scroll50: number;
  scroll90: number;
  /** Andel av views som nådde 50 %. `null` når views = 0. */
  scroll50Rate: number | null;
  /** Andel av views som nådde 90 %. `null` når views = 0. */
  scroll90Rate: number | null;
}

export interface ProductScrollReport {
  days: number;
  totalViews: number;
  totalScroll50: number;
  totalScroll90: number;
  rows: ProductScrollRow[];
}

export async function getProductScrollEngagement(
  days: number,
  opts?: { from?: Date; to?: Date },
): Promise<ProductScrollReport> {
  // Eksplisitt fra/til vinner over `days` slik at admin kan filtrere
  // på dato-intervall (Done #2). Faller tilbake til `days` når UI ikke
  // sender datoer (initial load, eldre lenker).
  const endDate = opts?.to ?? new Date();
  const startDate = opts?.from ?? (() => {
    const d = new Date(endDate);
    d.setDate(d.getDate() - days);
    return d;
  })();

  await ensureStorefrontProductEventsTable();

  const rows = await db.execute(sql`
    WITH ev AS (
      SELECT
        ${storefrontProductEvents.productSlug} AS slug,
        SUM(CASE WHEN ${storefrontProductEvents.eventName} = 'view_item'             THEN 1 ELSE 0 END)::int AS views,
        SUM(CASE WHEN ${storefrontProductEvents.eventName} = 'view_item_scroll_50'   THEN 1 ELSE 0 END)::int AS scroll_50,
        SUM(CASE WHEN ${storefrontProductEvents.eventName} = 'view_item_scroll_90'   THEN 1 ELSE 0 END)::int AS scroll_90
      FROM ${storefrontProductEvents}
      WHERE ${storefrontProductEvents.createdAt} >= ${startDate}
        AND ${storefrontProductEvents.createdAt} <  ${endDate}
        AND ${storefrontProductEvents.productSlug} IS NOT NULL
        AND ${storefrontProductEvents.eventName} IN (
          'view_item', 'view_item_scroll_50', 'view_item_scroll_90'
        )
      GROUP BY ${storefrontProductEvents.productSlug}
    )
    SELECT
      ev.slug                AS product_slug,
      ev.views               AS views,
      ev.scroll_50           AS scroll_50,
      ev.scroll_90           AS scroll_90,
      ${productsTable.name}  AS product_name
    FROM ev
    LEFT JOIN ${productsTable} ON ${productsTable.slug} = ev.slug
    WHERE ev.views > 0 OR ev.scroll_50 > 0 OR ev.scroll_90 > 0
    ORDER BY ev.views DESC, ev.scroll_90 DESC
  `);

  type Row = {
    product_slug: string;
    views: number | string;
    scroll_50: number | string;
    scroll_90: number | string;
    product_name: string | null;
  };

  const out: ProductScrollRow[] = (rows.rows as Row[]).map((r) => {
    const views = Number(r.views) || 0;
    const scroll50 = Number(r.scroll_50) || 0;
    const scroll90 = Number(r.scroll_90) || 0;
    return {
      productSlug: r.product_slug,
      productName: r.product_name ?? r.product_slug,
      views,
      scroll50,
      scroll90,
      scroll50Rate: views > 0 ? scroll50 / views : null,
      scroll90Rate: views > 0 ? scroll90 / views : null,
    };
  });

  const totals = out.reduce(
    (acc, r) => {
      acc.views += r.views;
      acc.scroll50 += r.scroll50;
      acc.scroll90 += r.scroll90;
      return acc;
    },
    { views: 0, scroll50: 0, scroll90: 0 },
  );

  return {
    days,
    totalViews: totals.views,
    totalScroll50: totals.scroll50,
    totalScroll90: totals.scroll90,
    rows: out,
  };
}

// Task #1514 — Scroll-engasjement per artikkel. Aggregerer
// `view_article_scroll_50` / `view_article_scroll_90` mot `view_article`
// fra `storefront_article_events` slik at innholds-teamet kan se hvor
// stor andel av leserne som rullet til 50 % og 90 % av en artikkel.
// Speiler `getProductScrollEngagement` over for konsistent UI.
export interface ArticleScrollRow {
  articleSlug: string;
  articleTitle: string;
  views: number;
  scroll50: number;
  scroll90: number;
  /** Andel av views som nådde 50 %. `null` når views = 0. */
  scroll50Rate: number | null;
  /** Andel av views som nådde 90 %. `null` når views = 0. */
  scroll90Rate: number | null;
}

export interface ArticleScrollReport {
  days: number;
  totalViews: number;
  totalScroll50: number;
  totalScroll90: number;
  rows: ArticleScrollRow[];
}

export async function getArticleScrollEngagement(
  days: number,
  opts?: { from?: Date; to?: Date },
): Promise<ArticleScrollReport> {
  const endDate = opts?.to ?? new Date();
  const startDate = opts?.from ?? (() => {
    const d = new Date(endDate);
    d.setDate(d.getDate() - days);
    return d;
  })();

  await ensureStorefrontArticleEventsTable();

  const rows = await db.execute(sql`
    WITH ev AS (
      SELECT
        ${storefrontArticleEvents.articleSlug} AS slug,
        SUM(CASE WHEN ${storefrontArticleEvents.eventName} = 'view_article'             THEN 1 ELSE 0 END)::int AS views,
        SUM(CASE WHEN ${storefrontArticleEvents.eventName} = 'view_article_scroll_50'   THEN 1 ELSE 0 END)::int AS scroll_50,
        SUM(CASE WHEN ${storefrontArticleEvents.eventName} = 'view_article_scroll_90'   THEN 1 ELSE 0 END)::int AS scroll_90
      FROM ${storefrontArticleEvents}
      WHERE ${storefrontArticleEvents.createdAt} >= ${startDate}
        AND ${storefrontArticleEvents.createdAt} <  ${endDate}
        AND ${storefrontArticleEvents.articleSlug} IS NOT NULL
        AND ${storefrontArticleEvents.eventName} IN (
          'view_article', 'view_article_scroll_50', 'view_article_scroll_90'
        )
      GROUP BY ${storefrontArticleEvents.articleSlug}
    )
    SELECT
      ev.slug                AS article_slug,
      ev.views               AS views,
      ev.scroll_50           AS scroll_50,
      ev.scroll_90           AS scroll_90,
      ${articlesTable.title} AS article_title
    FROM ev
    LEFT JOIN ${articlesTable} ON ${articlesTable.slug} = ev.slug
    WHERE ev.views > 0 OR ev.scroll_50 > 0 OR ev.scroll_90 > 0
    ORDER BY ev.views DESC, ev.scroll_90 DESC
  `);

  type Row = {
    article_slug: string;
    views: number | string;
    scroll_50: number | string;
    scroll_90: number | string;
    article_title: string | null;
  };

  const out: ArticleScrollRow[] = (rows.rows as Row[]).map((r) => {
    const views = Number(r.views) || 0;
    const scroll50 = Number(r.scroll_50) || 0;
    const scroll90 = Number(r.scroll_90) || 0;
    return {
      articleSlug: r.article_slug,
      articleTitle: r.article_title ?? r.article_slug,
      views,
      scroll50,
      scroll90,
      scroll50Rate: views > 0 ? scroll50 / views : null,
      scroll90Rate: views > 0 ? scroll90 / views : null,
    };
  });

  const totals = out.reduce(
    (acc, r) => {
      acc.views += r.views;
      acc.scroll50 += r.scroll50;
      acc.scroll90 += r.scroll90;
      return acc;
    },
    { views: 0, scroll50: 0, scroll90: 0 },
  );

  return {
    days,
    totalViews: totals.views,
    totalScroll50: totals.scroll50,
    totalScroll90: totals.scroll90,
    rows: out,
  };
}
