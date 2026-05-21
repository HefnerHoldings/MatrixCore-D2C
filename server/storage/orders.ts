import { db } from "../db";
import { eq, desc, and, gte, lte, lt, sql, count, ilike, or, inArray } from "drizzle-orm";
import {
  type Order, type InsertOrder, orders,
  type OrderItem, type InsertOrderItem, orderItems,
  type FunnelEvent, type InsertFunnelEvent, funnelEvents,
  type Customer, type InsertCustomer, type UpdateCustomer, customers,
  type CustomerAddress, type InsertCustomerAddress, customerAddresses,
  type Touchpoint, type InsertTouchpoint, touchpoints,
  type FbEventLog, type InsertFbEventLog, fbEventLog,
  type PendingConversion, type InsertPendingConversion, pendingConversions,
  type FraudProfile, type InsertFraudProfile, fraudProfiles,
  type WooSyncLog, type InsertWooSyncLog, wooSyncLog,
  type VisitorProfile, type InsertVisitorProfile, visitorProfiles,
  type AbandonedCart, type InsertAbandonedCart, abandonedCarts,
  type Session, sessions,
  pageViews,
  type OrderStatusValue,
} from "@shared/schema";

// Aksepterer en valgfri `executor` (tx eller `db`) slik at
// kallere kan kjøre INSERT inne i en eksisterende transaksjon (atomisk
// ordre + items + gavekort-debet). Default forblir `db` slik at alle
// eksisterende kallesteder oppfører seg uendret.
import type { DbOrTx } from "../services/gift-card-balance-service";

export async function createOrder(order: InsertOrder, executor: DbOrTx = db): Promise<Order> {
  const [newOrder] = await executor.insert(orders).values(order).returning();
  // Task #486 — meter ordrer per front for tenant-billing. Best-effort.
  if (newOrder?.frontId) {
    void (async () => {
      try {
        const { recordUsage } = await import("../services/tenant-billing/meters");
        await recordUsage(newOrder.frontId as string, "orders", 1);
      } catch { /* ignore */ }
    })();
  }
  return newOrder;
}

export async function createOrderItems(items: InsertOrderItem[], executor: DbOrTx = db): Promise<OrderItem[]> {
  if (items.length === 0) return [];
  return executor.insert(orderItems).values(items).returning();
}

export async function getOrderItemsByOrderId(orderId: string): Promise<OrderItem[]> {
  return db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
}

// Replace the entire order_items snapshot for one order. Used by the Woo
// webhook + backfill so the line items reflect what WooCommerce actually
// shipped (variations, multi-SKU carts, manual edits in Woo). We do
// delete-then-insert in a single transaction because matching Woo line item
// IDs to local rows would require an extra column, and this keeps analytics
// (top-products, sales trend) consistent with the Woo source of truth.
export async function replaceOrderItemsForOrder(
  orderId: string,
  items: InsertOrderItem[],
): Promise<OrderItem[]> {
  return db.transaction(async (tx) => {
    await tx.delete(orderItems).where(eq(orderItems.orderId, orderId));
    if (items.length === 0) return [];
    return tx.insert(orderItems).values(items).returning();
  });
}

// Returns ids of woo-sourced orders that have no line items snapshot yet —
// used by the one-shot backfill job to repopulate analytics-friendly history.
export async function getWooOrderIdsMissingItems(limit = 500): Promise<Array<{ id: string; wooOrderId: string }>> {
  const rows = await db.execute(sql`
    SELECT ${orders.id} AS id, ${orders.wooOrderId} AS woo_order_id
    FROM ${orders}
    LEFT JOIN ${orderItems} ON ${orderItems.orderId} = ${orders.id}
    WHERE ${orders.wooOrderId} IS NOT NULL
      AND ${orderItems.id} IS NULL
    GROUP BY ${orders.id}, ${orders.wooOrderId}
    ORDER BY ${orders.createdAt} DESC
    LIMIT ${limit}
  `);
  return (rows.rows as Array<{ id: string; woo_order_id: string }>).map(r => ({
    id: r.id,
    wooOrderId: r.woo_order_id,
  }));
}

export interface TopProductRow {
  productId: string | null;
  productName: string;
  productSlug: string | null;
  units: number;
  revenue: number;
}

// Aggregates units (SUM(quantity)) and revenue (SUM(quantity * unit_price))
// from order_items joined to orders, filtered by createdAt >= startDate and
// excluding cancelled/refunded/failed/fraud-held orders.
export async function getTopProductsBySales(
  startDate: Date,
  excludedStatuses: string[],
): Promise<TopProductRow[]> {
  const excludedList = sql.join(excludedStatuses.map(s => sql`${s}`), sql`, `);
  const rows = await db.execute(sql`
    SELECT
      ${orderItems.productId} AS product_id,
      ${orderItems.productName} AS product_name,
      ${orderItems.productSlug} AS product_slug,
      COALESCE(SUM(${orderItems.quantity}), 0)::int AS units,
      COALESCE(SUM(${orderItems.quantity} * ${orderItems.unitPrice}), 0)::int AS revenue
    FROM ${orderItems}
    JOIN ${orders} ON ${orders.id} = ${orderItems.orderId}
    WHERE ${orders.createdAt} >= ${startDate}
      AND (${orders.status} IS NULL OR ${orders.status} NOT IN (${excludedList}))
    GROUP BY ${orderItems.productId}, ${orderItems.productName}, ${orderItems.productSlug}
    ORDER BY revenue DESC
  `);
  return (rows.rows as Array<{ product_id: string | null; product_name: string; product_slug: string | null; units: number | string; revenue: number | string }>).map(r => ({
    productId: r.product_id,
    productName: r.product_name,
    productSlug: r.product_slug,
    units: Number(r.units),
    revenue: Number(r.revenue),
  }));
}

export interface ProductTrendRow {
  productId: string | null;
  productSlug: string | null;
  day: string;
  units: number;
  revenue: number;
}

export async function getProductSalesTrend(
  startDate: Date,
  excludedStatuses: string[],
): Promise<ProductTrendRow[]> {
  const excludedList = sql.join(excludedStatuses.map(s => sql`${s}`), sql`, `);
  const rows = await db.execute(sql`
    SELECT
      ${orderItems.productId} AS product_id,
      ${orderItems.productSlug} AS product_slug,
      to_char(date_trunc('day', ${orders.createdAt}), 'YYYY-MM-DD') AS day,
      COALESCE(SUM(${orderItems.quantity}), 0)::int AS units,
      COALESCE(SUM(${orderItems.quantity} * ${orderItems.unitPrice}), 0)::int AS revenue
    FROM ${orderItems}
    JOIN ${orders} ON ${orders.id} = ${orderItems.orderId}
    WHERE ${orders.createdAt} >= ${startDate}
      AND (${orders.status} IS NULL OR ${orders.status} NOT IN (${excludedList}))
    GROUP BY ${orderItems.productId}, ${orderItems.productSlug}, day
    ORDER BY day ASC
  `);
  return (rows.rows as Array<{ product_id: string | null; product_slug: string | null; day: string; units: number | string; revenue: number | string }>).map(r => ({
    productId: r.product_id,
    productSlug: r.product_slug,
    day: String(r.day),
    units: Number(r.units),
    revenue: Number(r.revenue),
  }));
}

export async function getOrders(options?: { limit?: number; startDate?: Date }): Promise<Order[]> {
  const conditions = [];
  if (options?.startDate) {
    conditions.push(gte(orders.createdAt, options.startDate));
  }
  
  const query = db.select().from(orders);
  if (conditions.length > 0) {
    return query.where(and(...conditions)).orderBy(desc(orders.createdAt)).limit(options?.limit || 100);
  }
  return query.orderBy(desc(orders.createdAt)).limit(options?.limit || 100);
}

// =====================================================================
// Admin-orderslisten — server-side paginering, søk, filter og sortering.
// Returnerer slanke rader som inneholder akkurat det Ordre-siden trenger
// for å vise "hva ble kjøpt" og "hvor kom kunden fra" uten ekstra runder.
// Holder hele kontrakten på én enkelt funksjon for å gjøre det åpenbart
// hva index-trefflisten består av.
// =====================================================================

export type AdminOrderSortBy =
  | "createdAt"
  | "orderValue"
  | "status"
  | "customer"
  | "fraudScore"
  | "displayCurrency";

export interface AdminOrderItemSummary {
  productId: string | null;
  productName: string;
  productSlug: string | null;
  sku: string | null;
  quantity: number;
  unitPrice: number;
  /** Task #1561 — primær-bilde-URL slik at admin-lister kan vise thumbnail. */
  primaryImageUrl: string | null;
}

export interface AdminOrderRow {
  id: string;
  orderNumber: string | null;
  createdAt: string;
  status: string;
  orderValue: number;
  currency: string | null;
  /** Task #829 — valutaen kunden så i kassen (orders.display_currency). */
  displayCurrency: string | null;
  phone: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  customerId: string | null;
  customerType: "new" | "returning" | "subscriber" | "unknown";
  customerTotalOrders: number;
  isRenewal: boolean;
  subscriptionId: string | null;
  sourceKind: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  fraudScore: number;
  compositeFraudScore: number | null;
  itemCount: number;
  primaryProductName: string | null;
  primaryProductSlug: string | null;
  primarySku: string | null;
  /** Task #1561 — primær-bilde-URL for ordrens første linje (matcher primaryProductName). */
  primaryImageUrl: string | null;
  items: AdminOrderItemSummary[];
  /** Task #451 — orders.kind (online/manual/draft/b2b). */
  kind: string;
  /** Task #451 — destinasjonsland for MVA-beregning. */
  countryCode: string | null;
  /** Task #1864 — tracking-firewall-status: pending/approved/rejected/null. */
  trackingGateStatus: string | null;
  /** Task #1987 — lager ordren rutes til (orders.warehouse_id). */
  warehouseId: string | null;
  /** Task #1987 — kort kode (warehouses.code) for visning i tabellen. */
  warehouseCode: string | null;
  /** Task #1987 — visningsnavn (warehouses.name). */
  warehouseName: string | null;
}

export interface ListOrdersForAdminOptions {
  limit?: number;
  offset?: number;
  search?: string;
  sortBy?: AdminOrderSortBy;
  sortDir?: "asc" | "desc";
  status?: string[];
  source?: string[];
  campaign?: string;
  dateFrom?: Date;
  dateTo?: Date;
  sku?: string;
  customerType?: "new" | "returning" | "subscriber";
  isRenewal?: boolean;
  hasSubscription?: boolean;
  /** Task #451 — filter på orders.kind (online/manual/draft/b2b). */
  kind?: string[];
  /** Task #1987 — filter på orders.warehouse_id (rutet lager). */
  warehouseId?: string[];
  /** Task #896 — filter på orders.display_currency (valutaen kunden så i kassen). */
  displayCurrency?: string[];
  // Multi-tenant scoping. Standardverdi "matrixcore" matcher schema-default
  // og eksisterende admin-rute-mønster (se admin-fraud-behavior.ts). Ruten
  // setter dette eksplisitt fra session/query slik at en framtidig multi-
  // tenant deploy ikke lekker ordrer på tvers.
  tenantId?: string;
  // Task #1861 — per-front IDOR-skoping for admin liste-spørringen. Når
  // satt, returneres kun ordrer som tilhører gitt front (eller legacy-rader
  // uten front_id). Superadmin (uten session.frontId) sender vanligvis
  // null/undefined her og ser alt.
  frontId?: string | null;
}

export interface AdminOrdersResult {
  rows: AdminOrderRow[];
  total: number;
  limit: number;
  offset: number;
}

const ALLOWED_SORT_BY: Record<AdminOrderSortBy, true> = {
  createdAt: true,
  orderValue: true,
  status: true,
  customer: true,
  fraudScore: true,
  displayCurrency: true,
};

// Bygger ORDER BY ut fra et hvitliste-sett (aldri direkte fra brukeren).
// Returnerer en SQL-fragment som kan limes inn i en raw-spørring.
function adminOrdersSortFragment(sortBy: AdminOrderSortBy, sortDir: "asc" | "desc") {
  const dir = sortDir === "asc" ? sql`ASC` : sql`DESC`;
  switch (sortBy) {
    case "orderValue":
      return sql`o.order_value ${dir} NULLS LAST, o.created_at DESC`;
    case "status":
      return sql`o.status ${dir} NULLS LAST, o.created_at DESC`;
    case "customer":
      return sql`COALESCE(NULLIF(TRIM(CONCAT_WS(' ', o.first_name, o.last_name)), ''), o.email, o.phone) ${dir} NULLS LAST, o.created_at DESC`;
    case "fraudScore":
      return sql`COALESCE(o.composite_fraud_score, o.fraud_score, 0) ${dir}, o.created_at DESC`;
    case "displayCurrency":
      return sql`o.display_currency ${dir} NULLS LAST, o.created_at DESC`;
    case "createdAt":
    default:
      return sql`o.created_at ${dir}`;
  }
}

// Bygger WHERE-fragmentene som brukes både av listOrdersForAdmin og av
// aggregat-spørringer som getOrderCurrencyBreakdown (Task #932). `skip`
// lar oss utelate enkelt-filtre — f.eks. dropper vi `displayCurrency` når
// vi teller ordrer per valuta slik at chips fortsatt viser totaler for
// valutaene som er filtrert bort.
function buildAdminOrdersWhere(
  options: ListOrdersForAdminOptions,
  skip: { displayCurrency?: boolean } = {},
): { where: ReturnType<typeof sql>[]; needsCustomerJoin: boolean } {
  const where: ReturnType<typeof sql>[] = [];

  const tenantId = options.tenantId ?? "matrixcore";
  where.push(sql`o.tenant_id = ${tenantId}`);

  // Task #1861 — per-front IDOR-skoping. Tillater også legacy-rader uten
  // front_id slik at historiske ordrer fortsatt vises (samme regel som
  // `userCanAccessFront`).
  if (options.frontId) {
    where.push(sql`(o.front_id = ${options.frontId} OR o.front_id IS NULL)`);
  }

  if (options.dateFrom) where.push(sql`o.created_at >= ${options.dateFrom}`);
  if (options.dateTo) where.push(sql`o.created_at <= ${options.dateTo}`);

  if (options.status && options.status.length > 0) {
    const list = sql.join(options.status.map(s => sql`${s}`), sql`, `);
    where.push(sql`o.status IN (${list})`);
  }

  if (options.kind && options.kind.length > 0) {
    const list = sql.join(options.kind.map(k => sql`${k}`), sql`, `);
    where.push(sql`COALESCE(o.kind, 'online') IN (${list})`);
  }

  // Task #1987 — filter på rutet lager. Spesialverdien "__none__" matcher
  // ordrer som ikke er rutet enda (warehouse_id IS NULL) slik at varehus-
  // ansvarlige kan fange opp manglende ruting.
  if (options.warehouseId && options.warehouseId.length > 0) {
    const includesNone = options.warehouseId.includes("__none__");
    const ids = options.warehouseId.filter((id) => id !== "__none__");
    const parts: ReturnType<typeof sql>[] = [];
    if (ids.length > 0) {
      const list = sql.join(ids.map((id) => sql`${id}`), sql`, `);
      parts.push(sql`o.warehouse_id IN (${list})`);
    }
    if (includesNone) parts.push(sql`o.warehouse_id IS NULL`);
    if (parts.length > 0) {
      const joined = sql.join(parts, sql` OR `);
      where.push(sql`(${joined})`);
    }
  }

  if (!skip.displayCurrency && options.displayCurrency && options.displayCurrency.length > 0) {
    const list = sql.join(
      options.displayCurrency.map(c => sql`${c.toUpperCase()}`),
      sql`, `,
    );
    where.push(sql`UPPER(o.display_currency) IN (${list})`);
  }

  if (options.source && options.source.length > 0) {
    const includesDirect = options.source.includes("direct");
    const named = options.source.filter(s => s !== "direct");
    const parts: ReturnType<typeof sql>[] = [];
    if (named.length > 0) {
      const list = sql.join(named.map(s => sql`${s}`), sql`, `);
      parts.push(sql`o.utm_source IN (${list})`);
    }
    if (includesDirect) {
      parts.push(sql`o.utm_source IS NULL OR o.utm_source = ''`);
    }
    if (parts.length > 0) {
      const joined = sql.join(parts, sql` OR `);
      where.push(sql`(${joined})`);
    }
  }

  if (options.campaign && options.campaign.trim().length > 0) {
    where.push(sql`o.utm_campaign ILIKE ${`%${options.campaign.trim()}%`}`);
  }

  if (options.isRenewal !== undefined) {
    where.push(sql`COALESCE(o.is_renewal, false) = ${options.isRenewal}`);
  }

  if (options.hasSubscription !== undefined) {
    if (options.hasSubscription) {
      where.push(sql`o.subscription_id IS NOT NULL`);
    } else {
      where.push(sql`o.subscription_id IS NULL`);
    }
  }

  if (options.customerType) {
    if (options.customerType === "new") {
      where.push(sql`COALESCE(c.total_orders, 0) <= 1`);
    } else if (options.customerType === "returning") {
      where.push(sql`COALESCE(c.total_orders, 0) > 1 AND (c.subscription_status IS NULL OR c.subscription_status NOT IN ('active','trialing'))`);
    } else if (options.customerType === "subscriber") {
      where.push(sql`(c.subscription_status IN ('active','trialing') OR o.subscription_id IS NOT NULL)`);
    }
  }

  if (options.sku && options.sku.trim().length > 0) {
    const skuLike = `%${options.sku.trim()}%`;
    where.push(sql`EXISTS (SELECT 1 FROM ${orderItems} oi WHERE oi.order_id = o.id AND (oi.sku ILIKE ${skuLike} OR oi.product_slug ILIKE ${skuLike}))`);
  }

  if (options.search && options.search.trim().length > 0) {
    const q = `%${options.search.trim()}%`;
    where.push(sql`(
      o.phone ILIKE ${q}
      OR o.email ILIKE ${q}
      OR o.first_name ILIKE ${q}
      OR o.last_name ILIKE ${q}
      OR o.woo_order_id ILIKE ${q}
      OR o.id::text ILIKE ${q}
      OR EXISTS (SELECT 1 FROM ${orderItems} oi WHERE oi.order_id = o.id AND (oi.product_name ILIKE ${q} OR oi.product_slug ILIKE ${q} OR oi.sku ILIKE ${q}))
    )`);
  }

  return { where, needsCustomerJoin: !!options.customerType };
}

export async function listOrdersForAdmin(options: ListOrdersForAdminOptions = {}): Promise<AdminOrdersResult> {
  const limit = Math.max(1, Math.min(options.limit ?? 50, 500));
  const offset = Math.max(0, options.offset ?? 0);
  const sortBy: AdminOrderSortBy = ALLOWED_SORT_BY[options.sortBy as AdminOrderSortBy] ? (options.sortBy as AdminOrderSortBy) : "createdAt";
  const sortDir = options.sortDir === "asc" ? "asc" : "desc";

  const { where, needsCustomerJoin } = buildAdminOrdersWhere(options);

  const whereClause = where.length > 0
    ? sql`WHERE ${sql.join(where, sql` AND `)}`
    : sql``;

  const orderClause = adminOrdersSortFragment(sortBy, sortDir);

  // Total uten LIMIT — ren COUNT mot orders + valgfri JOIN customers når
  // customer-type-filtre brukes (ellers droppes JOIN-kostnaden).
  const countJoin = needsCustomerJoin
    ? sql`LEFT JOIN ${customers} c ON c.id = o.customer_id`
    : sql``;

  const countRows = await db.execute(sql`
    SELECT COUNT(*)::int AS total
    FROM ${orders} o
    ${countJoin}
    ${whereClause}
  `);
  const total = Number((countRows.rows?.[0] as { total?: number | string } | undefined)?.total ?? 0);

  // Hovedspørring: alltid LEFT JOIN customers (vi trenger total_orders for
  // customerType i utdataen) og samler order_items til ett JSONB-array per
  // ordre via en LATERAL subquery for å unngå Cartesian-produkt.
  const rowsResult = await db.execute(sql`
    SELECT
      o.id,
      o.woo_order_id,
      o.created_at,
      o.status,
      o.order_value,
      o.currency,
      o.display_currency,
      o.phone,
      o.email,
      o.first_name,
      o.last_name,
      o.customer_id,
      o.utm_source,
      o.utm_medium,
      o.utm_campaign,
      o.source_kind,
      o.is_renewal,
      o.subscription_id,
      o.fraud_score,
      o.composite_fraud_score,
      o.tracking_gate_status,
      o.warehouse_id,
      wh.code AS warehouse_code,
      wh.name AS warehouse_name,
      COALESCE(o.kind, 'online') AS kind,
      o.country_code,
      COALESCE(c.total_orders, 0) AS customer_total_orders,
      c.subscription_status AS customer_subscription_status,
      COALESCE(items.item_count, 0) AS item_count,
      items.primary_product_name,
      items.primary_product_slug,
      items.primary_sku,
      COALESCE(items.items_json, '[]'::jsonb) AS items_json
    FROM ${orders} o
    LEFT JOIN ${customers} c ON c.id = o.customer_id
    LEFT JOIN warehouses wh ON wh.id = o.warehouse_id
    LEFT JOIN LATERAL (
      SELECT
        SUM(oi.quantity)::int AS item_count,
        (ARRAY_AGG(oi.product_name ORDER BY oi.created_at))[1] AS primary_product_name,
        (ARRAY_AGG(oi.product_slug ORDER BY oi.created_at))[1] AS primary_product_slug,
        (ARRAY_AGG(oi.sku ORDER BY oi.created_at))[1] AS primary_sku,
        jsonb_agg(jsonb_build_object(
          'productId', oi.product_id,
          'productName', oi.product_name,
          'productSlug', oi.product_slug,
          'sku', oi.sku,
          'quantity', oi.quantity,
          'unitPrice', oi.unit_price
        ) ORDER BY oi.created_at) AS items_json
      FROM ${orderItems} oi
      WHERE oi.order_id = o.id
    ) items ON true
    ${whereClause}
    ORDER BY ${orderClause}
    LIMIT ${limit} OFFSET ${offset}
  `);

  type Raw = {
    id: string;
    woo_order_id: string | null;
    created_at: string | Date;
    status: string | null;
    order_value: number | string | null;
    currency: string | null;
    display_currency: string | null;
    phone: string;
    email: string | null;
    first_name: string | null;
    last_name: string | null;
    customer_id: string | null;
    utm_source: string | null;
    utm_medium: string | null;
    utm_campaign: string | null;
    source_kind: string | null;
    kind: string | null;
    country_code: string | null;
    is_renewal: boolean | null;
    subscription_id: string | null;
    fraud_score: number | string | null;
    composite_fraud_score: number | string | null;
    tracking_gate_status: string | null;
    warehouse_id: string | null;
    warehouse_code: string | null;
    warehouse_name: string | null;
    customer_total_orders: number | string | null;
    customer_subscription_status: string | null;
    item_count: number | string | null;
    primary_product_name: string | null;
    primary_product_slug: string | null;
    primary_sku: string | null;
    items_json: unknown;
  };

  // Task #1561 — slå opp primær-bilde-URL for produktene som vises i
  // ordre-listen, slik at admin-tabellen kan vise thumbnail i Produkt-
  // kolonnen uten å åpne drawer per rad.
  const allProductIds: string[] = [];
  for (const r of rowsResult.rows as Raw[]) {
    if (Array.isArray(r.items_json)) {
      for (const it of r.items_json as Array<{ productId: string | null }>) {
        if (it.productId) allProductIds.push(it.productId);
      }
    }
  }
  const { getPrimaryImageMapByProductIds } = await import("../services/product-image-lookup");
  const imageMap = await getPrimaryImageMapByProductIds(allProductIds);

  const rows: AdminOrderRow[] = (rowsResult.rows as Raw[]).map((r) => {
    const items = Array.isArray(r.items_json)
      ? (r.items_json as Array<{ productId: string | null; productName: string | null; productSlug: string | null; sku: string | null; quantity: number | string | null; unitPrice: number | string | null }>)
        .map((it) => ({
          productId: it.productId ?? null,
          productName: it.productName ?? "—",
          productSlug: it.productSlug ?? null,
          sku: it.sku ?? null,
          quantity: Number(it.quantity ?? 0),
          unitPrice: Number(it.unitPrice ?? 0),
          primaryImageUrl: it.productId ? imageMap.get(it.productId) ?? null : null,
        }))
      : [];
    // Bruk første linje (samme kilde som primaryProductName) slik at
    // bilde og navn alltid samsvarer i admin-listen.
    const primaryImageUrl = items[0]?.primaryImageUrl ?? null;
    const totalOrders = Number(r.customer_total_orders ?? 0);
    const subStatus = r.customer_subscription_status;
    const customerType: AdminOrderRow["customerType"] = !r.customer_id
      ? "unknown"
      : (subStatus === "active" || subStatus === "trialing" || r.subscription_id)
        ? "subscriber"
        : totalOrders <= 1
          ? "new"
          : "returning";

    return {
      id: r.id,
      orderNumber: r.woo_order_id,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      status: r.status ?? "pending",
      orderValue: Number(r.order_value ?? 0),
      currency: r.currency,
      displayCurrency: r.display_currency,
      phone: r.phone,
      email: r.email,
      firstName: r.first_name,
      lastName: r.last_name,
      customerId: r.customer_id,
      customerType,
      customerTotalOrders: totalOrders,
      isRenewal: !!r.is_renewal,
      subscriptionId: r.subscription_id,
      sourceKind: r.source_kind,
      kind: r.kind ?? "online",
      countryCode: r.country_code,
      utmSource: r.utm_source,
      utmMedium: r.utm_medium,
      utmCampaign: r.utm_campaign,
      fraudScore: Number(r.fraud_score ?? 0),
      compositeFraudScore: r.composite_fraud_score === null || r.composite_fraud_score === undefined ? null : Number(r.composite_fraud_score),
      trackingGateStatus: r.tracking_gate_status ?? null,
      warehouseId: r.warehouse_id ?? null,
      warehouseCode: r.warehouse_code ?? null,
      warehouseName: r.warehouse_name ?? null,
      itemCount: Number(r.item_count ?? 0),
      primaryProductName: r.primary_product_name,
      primaryProductSlug: r.primary_product_slug,
      primarySku: r.primary_sku,
      primaryImageUrl,
      items,
    };
  });

  return { rows, total, limit, offset };
}

// Task #932 — antall ordrer per visningsvaluta. Speiler filtrene fra
// listOrdersForAdmin, men dropper selve `displayCurrency`-filteret slik
// at chips kan vise hvor mange ordrer hver valuta har i datasettet
// (uavhengig av om valutaen er valgt). NULL-verdier samles under en egen
// nøkkel slik at frontend kan rendre dem som "ukjent" hvis ønsket.
export interface OrderCurrencyBreakdownRow {
  currency: string | null;
  count: number;
  // Task #1442 — sum av `orders.order_value` for valutaen, uten konvertering.
  // 0 når alle rader har NULL i order_value.
  revenue: number;
}

export async function getOrderCurrencyBreakdown(
  options: ListOrdersForAdminOptions = {},
): Promise<OrderCurrencyBreakdownRow[]> {
  const { where, needsCustomerJoin } = buildAdminOrdersWhere(options, { displayCurrency: true });

  const whereClause = where.length > 0
    ? sql`WHERE ${sql.join(where, sql` AND `)}`
    : sql``;

  const join = needsCustomerJoin
    ? sql`LEFT JOIN ${customers} c ON c.id = o.customer_id`
    : sql``;

  const result = await db.execute(sql`
    SELECT
      UPPER(o.display_currency) AS currency,
      COUNT(*)::int AS count,
      COALESCE(SUM(o.order_value), 0)::bigint AS revenue
    FROM ${orders} o
    ${join}
    ${whereClause}
    GROUP BY UPPER(o.display_currency)
  `);

  return (result.rows as Array<{ currency: string | null; count: number | string | null; revenue: number | string | null }>).map((r) => ({
    currency: r.currency ?? null,
    count: Number(r.count ?? 0),
    revenue: Number(r.revenue ?? 0),
  }));
}

export async function getOrderByWooOrderId(wooOrderId: string): Promise<Order | undefined> {
  const [order] = await db.select().from(orders).where(eq(orders.wooOrderId, wooOrderId));
  return order;
}

export async function getOrderById(id: string): Promise<Order | undefined> {
  const [order] = await db.select().from(orders).where(eq(orders.id, id));
  return order;
}

// Task #1963 — Statuser som frigjør en innløst rabatt-kode (raden flyttes
// fra `active` → `refunded`/`cancelled` og koden dekrementeres). Listen
// speiler hva woo-webhook + admin-flyten faktisk bruker.
const DISCOUNT_REFUND_STATUSES: Record<string, "refunded" | "cancelled"> = {
  refunded: "refunded",
  cancelled: "cancelled",
  failed: "cancelled",
  woo_failed: "cancelled",
  woo_failed_permanent: "cancelled",
  fraud_held: "cancelled",
};

export async function updateOrderStatus(id: string, status: OrderStatusValue): Promise<Order | undefined> {
  const existing = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
  const prevStatus = existing[0]?.status;
  const [updated] = await db.update(orders).set({ status }).where(eq(orders.id, id)).returning();
  if (updated) {
    await adjustRevenueOnStatusChange(updated, prevStatus || '', status);

    // Task #1963 — refund-aware rabatt-kode-telleverk. Når ordren går
    // fra en aktiv status til en refund/cancel-status, frigjør vi
    // koden så den ikke teller mot maxUses / maxUsesPerCustomer
    // lenger. Idempotent: kjører kun for `active`-uses-rader, så
    // gjentatte kall (f.eks. Woo-webhook re-delivery) er trygge.
    const newRefundStatus = DISCOUNT_REFUND_STATUSES[status];
    const wasRefundStatus = DISCOUNT_REFUND_STATUSES[prevStatus || ""];
    if (newRefundStatus && !wasRefundStatus) {
      try {
        const { refundDiscountCodeUsesForOrder } = await import("./system");
        await refundDiscountCodeUsesForOrder(id, newRefundStatus);
      } catch (err) {
        console.error('[Storage] Failed to refund discount code uses on status change:', err);
      }
    }
  }
  return updated;
}

export interface OrderStatsResult {
  totalOrders: number;
  completedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  failedOrders: number;
  totalRevenue: number;
  pendingRevenue: number;
  averageOrderValue: number;
  ordersBySource: { source: string; count: number; revenue: number }[];
  ordersByStatus: { status: string; count: number }[];
  // Task #891 — sammenligningsgrunnlag for trend-pil i Pulse-toppen.
  // `previous` er forrige kalendervindu av samme lengde (eks: forrige 30
  // dager bak gjeldende 30 dager). Settes til null når forrige vindu
  // mangler ordrer helt — i så fall vises naken verdi i UI.
  previous: {
    totalOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    averageOrderValue: number;
  } | null;
  // %-endring vs forrige vindu. Null når sammenligning ikke er mulig
  // (forrige vindu = 0 ordre / 0 kanselleringer eller verdier mangler).
  aovDeltaPct: number | null;
  cancelledDeltaPct: number | null;
}

const EMPTY_ORDER_STATS: OrderStatsResult = {
  totalOrders: 0,
  completedOrders: 0,
  pendingOrders: 0,
  cancelledOrders: 0,
  failedOrders: 0,
  totalRevenue: 0,
  pendingRevenue: 0,
  averageOrderValue: 0,
  ordersBySource: [],
  ordersByStatus: [],
  previous: null,
  aovDeltaPct: null,
  cancelledDeltaPct: null,
};

// Speiler `computeDeltaPct` i analytics-service: returnerer null når
// sammenligning ikke kan beregnes (mangler verdi eller forrige = 0).
// Inlinet her for å unngå at storage-laget importerer service-laget.
function orderDeltaPct(current: number | null, previous: number | null): number | null {
  if (current == null || previous == null) return null;
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

// Defensiv versjon — returnerer alltid en gyldig payload selv om en enkelt
// del-spørring kaster (f.eks. ny kolonne ikke ennå migrert i en deploy).
// Tidligere versjoner kunne returnere `null` fra cachen og forårsake 500
// nedstrøms. Per-del-spørring try/catch sikrer at totalsum og kilde-/status-
// nedbryting kan svikte uavhengig.
export async function getOrderStats(days: number = 30): Promise<OrderStatsResult> {
  const safeDays = Number.isFinite(days) && days > 0 ? Math.floor(days) : 30;
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - safeDays);

  // Task #891 — forrige sammenlignbare vindu (samme lengde, rett bak gjeldende
  // vindu). Brukes til AOV- og Kanselleringer-trend i Pulse-toppen.
  const priorEndDate = startDate;
  const priorStartDate = new Date(startDate);
  priorStartDate.setDate(priorStartDate.getDate() - safeDays);

  let agg: {
    totalOrders: number;
    completedOrders: number;
    pendingOrders: number;
    cancelledOrders: number;
    failedOrders: number;
    totalRevenue: number;
    pendingRevenue: number;
  } | undefined;
  try {
    [agg] = await db.select({
      totalOrders: count(),
      completedOrders: sql<number>`count(*) filter (where ${orders.status} = 'completed')`,
      pendingOrders: sql<number>`count(*) filter (where ${orders.status} in ('pending','woo_created','processing'))`,
      cancelledOrders: sql<number>`count(*) filter (where ${orders.status} in ('cancelled','refunded','fraud_held','failed','woo_failed','woo_failed_permanent'))`,
      failedOrders: sql<number>`count(*) filter (where ${orders.status} = 'failed')`,
      totalRevenue: sql<number>`coalesce(sum(${orders.orderValue}) filter (where ${orders.status} = 'completed'), 0)`,
      pendingRevenue: sql<number>`coalesce(sum(${orders.orderValue}) filter (where ${orders.status} in ('pending','woo_created','processing')), 0)`,
    }).from(orders).where(gte(orders.createdAt, startDate));
  } catch (err: unknown) {
    console.error("[orders.getOrderStats] aggregate query failed", err);
    return { ...EMPTY_ORDER_STATS };
  }

  const completedCount = Number(agg?.completedOrders ?? 0);
  const totalRev = Number(agg?.totalRevenue ?? 0);

  // Forrige vindu: kun de feltene vi trenger til trend-pilen (totalOrders,
  // completedOrders + totalRevenue → AOV, cancelledOrders). Egen try/catch
  // slik at en feil her ikke ødelegger gjeldende periodes tall.
  let priorAgg: {
    totalOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    totalRevenue: number;
  } | undefined;
  try {
    [priorAgg] = await db.select({
      totalOrders: count(),
      completedOrders: sql<number>`count(*) filter (where ${orders.status} = 'completed')`,
      cancelledOrders: sql<number>`count(*) filter (where ${orders.status} in ('cancelled','refunded','fraud_held','failed','woo_failed','woo_failed_permanent'))`,
      totalRevenue: sql<number>`coalesce(sum(${orders.orderValue}) filter (where ${orders.status} = 'completed'), 0)`,
    }).from(orders).where(and(
      gte(orders.createdAt, priorStartDate),
      lt(orders.createdAt, priorEndDate),
    ));
  } catch (err: unknown) {
    console.error("[orders.getOrderStats] prior-window aggregate query failed", err);
  }

  let sourceRows: { source: string; count: number; revenue: number }[] = [];
  try {
    const rows = await db.select({
      source: sql<string>`coalesce(${orders.utmSource}, 'direct')`.as('source'),
      count: count(),
      revenue: sql<number>`coalesce(sum(${orders.orderValue}) filter (where ${orders.status} = 'completed'), 0)`.as('rev'),
    }).from(orders).where(gte(orders.createdAt, startDate))
      .groupBy(sql`coalesce(${orders.utmSource}, 'direct')`)
      .orderBy(sql`count(*) desc`);
    sourceRows = rows.map(r => ({ source: r.source ?? 'direct', count: Number(r.count ?? 0), revenue: Number(r.revenue ?? 0) }));
  } catch (err: unknown) {
    console.error("[orders.getOrderStats] sources query failed", err);
  }

  let statusRows: { status: string; count: number }[] = [];
  try {
    const rows = await db.select({
      status: sql<string>`coalesce(${orders.status}, 'pending')`.as('status'),
      count: count(),
    }).from(orders).where(gte(orders.createdAt, startDate))
      .groupBy(sql`coalesce(${orders.status}, 'pending')`)
      .orderBy(sql`count(*) desc`);
    statusRows = rows.map(r => ({ status: r.status ?? 'pending', count: Number(r.count ?? 0) }));
  } catch (err: unknown) {
    console.error("[orders.getOrderStats] status query failed", err);
  }

  // Trend-grunnlag: bygg `previous`-blokk og delta-prosenter (Task #891).
  // Når forrige vindu er helt tomt (totalOrders = 0) settes `previous` til
  // null slik at UI faller tilbake til naken verdi i stedet for falsk trend.
  // Cancelled-delta nullstilles særskilt når forrige vindu ikke hadde
  // kanselleringer (kan ikke dele på 0). Begge reglene er eksplisitte krav
  // i tasken: "naken verdi i stedet for falsk trend" når grunnlaget mangler.
  const priorTotalOrders = Number(priorAgg?.totalOrders ?? 0);
  const priorCompletedCount = Number(priorAgg?.completedOrders ?? 0);
  const priorTotalRev = Number(priorAgg?.totalRevenue ?? 0);
  const priorCancelled = Number(priorAgg?.cancelledOrders ?? 0);
  const priorAov = priorCompletedCount > 0 ? Math.round(priorTotalRev / priorCompletedCount) : 0;
  const currentAov = completedCount > 0 ? Math.round(totalRev / completedCount) : 0;
  const previous = priorAgg && priorTotalOrders > 0
    ? {
        totalOrders: priorTotalOrders,
        completedOrders: priorCompletedCount,
        cancelledOrders: priorCancelled,
        averageOrderValue: priorAov,
      }
    : null;
  // AOV-trend krever at både gjeldende og forrige har minst én completed
  // ordre — ellers er gjennomsnittet 0 og prosentdelta blir misvisende.
  const aovDeltaPct = previous && completedCount > 0 && priorCompletedCount > 0
    ? orderDeltaPct(currentAov, priorAov)
    : null;
  // Cancelled-trend krever at forrige vindu hadde minst én kansellering.
  // Fortegnet beholdes (positiv = flere kanselleringer); UI inverterer
  // fargene fordi færre kanselleringer er positivt.
  const cancelledDeltaPct = previous && priorCancelled > 0
    ? orderDeltaPct(Number(agg?.cancelledOrders ?? 0), priorCancelled)
    : null;

  return {
    totalOrders: Number(agg?.totalOrders ?? 0),
    completedOrders: completedCount,
    pendingOrders: Number(agg?.pendingOrders ?? 0),
    cancelledOrders: Number(agg?.cancelledOrders ?? 0),
    failedOrders: Number(agg?.failedOrders ?? 0),
    totalRevenue: totalRev,
    pendingRevenue: Number(agg?.pendingRevenue ?? 0),
    averageOrderValue: currentAov,
    ordersBySource: sourceRows,
    ordersByStatus: statusRows,
    previous,
    aovDeltaPct,
    cancelledDeltaPct,
  };
}

export async function createFunnelEvent(event: InsertFunnelEvent): Promise<FunnelEvent> {
  const [newEvent] = await db.insert(funnelEvents).values(event).returning();
  return newEvent;
}

export async function getFunnelStats(days: number = 30, opts?: { excludeAdmin?: boolean }): Promise<{
  landing: number;
  productView: number;
  checkoutStart: number;
  formPhoneEntered: number;
  formDetailsShown: number;
  formSubmitted: number;
  checkoutComplete: number;
  dropOffRates: { step: string; rate: number }[];
}> {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  // Task #361 — filtrer ut funnel-events knyttet til admin-sesjoner.
  const conditions = [gte(funnelEvents.createdAt, startDate)];
  if (opts?.excludeAdmin) {
    conditions.push(sql`(${funnelEvents.sessionId} IS NULL OR ${funnelEvents.sessionId} NOT IN (SELECT id FROM sessions WHERE is_admin = true))`);
  }

  const rows = await db.select({
    step: funnelEvents.step,
    cnt: count(),
  }).from(funnelEvents)
    .where(and(...conditions))
    .groupBy(funnelEvents.step);

  const c = (step: string) => rows.find(r => r.step === step)?.cnt ?? 0;

  const stepCounts = {
    landing: c("landing"),
    productView: c("product_view"),
    checkoutStart: c("checkout_start"),
    formPhoneEntered: c("form_phone_entered"),
    formDetailsShown: c("form_details_shown"),
    formSubmitted: c("form_submitted"),
    checkoutComplete: c("checkout_complete") + c("purchase"),
  };

  const dropOff = (from: number, to: number) => from > 0 ? Math.round((1 - to / from) * 100) : 0;

  const dropOffRates = [
    { step: "Landing → Produkt", rate: dropOff(stepCounts.landing, stepCounts.productView) },
    { step: "Produkt → Bestillingsside", rate: dropOff(stepCounts.productView, stepCounts.checkoutStart) },
    { step: "Bestillingsside → Telefon", rate: dropOff(stepCounts.checkoutStart, stepCounts.formPhoneEntered) },
    { step: "Telefon → Skjema vist", rate: dropOff(stepCounts.formPhoneEntered, stepCounts.formDetailsShown) },
    { step: "Skjema vist → Sendt", rate: dropOff(stepCounts.formDetailsShown, stepCounts.formSubmitted) },
    { step: "Sendt → Fullført kjøp", rate: dropOff(stepCounts.formSubmitted, stepCounts.checkoutComplete) },
  ];

  return { ...stepCounts, dropOffRates };
}

export interface GetCustomersOptions {
  limit?: number;
  offset?: number;
  search?: string;
  rfmSegment?: string;
  minFraudScore?: number;
  // Task #1985 (K-3) — utvidede filtre for KundeVerkstedet.
  countryCode?: string;
  tag?: string;
  subscriptionStatus?: string;
  healthMin?: number;
  healthMax?: number;
  createdFrom?: Date;
  createdTo?: Date;
  /**
   * Begrens til kunder som har minst ett abonnement på gitt front.
   * Multi-front aware via subscriptions.front_id.
   */
  frontId?: string;
  /** Returner kun ID-er istedenfor full kunde-rad. Brukes av bulk-action. */
  idsOnly?: boolean;
}

export async function getCustomers(options?: GetCustomersOptions): Promise<Customer[]> {
  const conditions = [];
  if (options?.search) {
    conditions.push(or(
      ilike(customers.phone, `%${options.search}%`),
      ilike(customers.email, `%${options.search}%`),
      ilike(customers.firstName, `%${options.search}%`),
      ilike(customers.lastName, `%${options.search}%`)
    ));
  }
  if (options?.rfmSegment) conditions.push(eq(customers.rfmSegment, options.rfmSegment));
  if (options?.minFraudScore) conditions.push(gte(customers.fraudScore, options.minFraudScore));
  if (options?.countryCode) conditions.push(eq(customers.countryCode, options.countryCode));
  if (options?.subscriptionStatus) conditions.push(eq(customers.subscriptionStatus, options.subscriptionStatus));
  if (options?.tag) {
    conditions.push(sql`${customers.tags} && ARRAY[${options.tag}]::text[]`);
  }
  if (typeof options?.healthMin === "number") conditions.push(gte(customers.healthScore, options.healthMin));
  if (typeof options?.healthMax === "number") conditions.push(lte(customers.healthScore, options.healthMax));
  if (options?.createdFrom) conditions.push(gte(customers.createdAt, options.createdFrom));
  if (options?.createdTo) conditions.push(lte(customers.createdAt, options.createdTo));
  if (options?.frontId) {
    conditions.push(sql`EXISTS (SELECT 1 FROM subscriptions s WHERE s.customer_id = ${customers.id} AND s.front_id = ${options.frontId})`);
  }

  const query = db.select().from(customers);
  const limit = options?.limit ?? 100;
  const offset = options?.offset ?? 0;
  if (conditions.length > 0) {
    return query.where(and(...conditions)).orderBy(desc(customers.lastOrderAt)).limit(limit).offset(offset);
  }
  return query.orderBy(desc(customers.lastOrderAt)).limit(limit).offset(offset);
}

export async function getCustomerById(id: string): Promise<Customer | undefined> {
  const [customer] = await db.select().from(customers).where(eq(customers.id, id));
  return customer;
}

export async function getCustomerByPhone(phone: string): Promise<Customer | undefined> {
  const [customer] = await db.select().from(customers).where(eq(customers.phone, phone));
  return customer;
}

export async function upsertCustomerByPhone(data: InsertCustomer): Promise<Customer> {
  const existing = await getCustomerByPhone(data.phone);
  if (existing) {
    const updateData: UpdateCustomer = { updatedAt: new Date() };
    if (data.email && !existing.email) updateData.email = data.email;
    if (data.firstName && !existing.firstName) updateData.firstName = data.firstName;
    if (data.lastName && !existing.lastName) updateData.lastName = data.lastName;
    updateData.totalOrders = (existing.totalOrders || 0) + 1;
    updateData.totalRevenue = (existing.totalRevenue || 0) + (data.totalRevenue || 0);
    updateData.lastOrderAt = new Date();
    updateData.lastUtmSource = data.lastUtmSource;
    updateData.lastUtmMedium = data.lastUtmMedium;
    updateData.lastUtmCampaign = data.lastUtmCampaign;
    if (!existing.firstUtmSource && data.firstUtmSource) {
      updateData.firstUtmSource = data.firstUtmSource;
      updateData.firstUtmMedium = data.firstUtmMedium;
      updateData.firstUtmCampaign = data.firstUtmCampaign;
      updateData.firstLandingPage = data.firstLandingPage;
      updateData.firstReferrer = data.firstReferrer;
    }
    const [updated] = await db.update(customers).set(updateData).where(eq(customers.id, existing.id)).returning();
    return updated;
  }
  const [created] = await db.insert(customers).values({
    ...data,
    totalOrders: 1,
    firstOrderAt: new Date(),
    lastOrderAt: new Date(),
  }).returning();
  return created;
}

export async function updateCustomer(id: string, data: UpdateCustomer): Promise<Customer | undefined> {
  const updatePayload: UpdateCustomer = { ...data, updatedAt: new Date() };
  const [updated] = await db.update(customers).set(updatePayload).where(eq(customers.id, id)).returning();
  return updated;
}

async function adjustRevenueOnStatusChange(order: Order, prevStatus: string, newStatus: string): Promise<void> {
  try {
    const customerId = order.customerId;
    if (!customerId) {
      const customer = await getCustomerByPhone(order.phone);
      if (!customer) return;
      await adjustCustomerRevenue(customer.id, order, prevStatus, newStatus);
    } else {
      await adjustCustomerRevenue(customerId, order, prevStatus, newStatus);
    }
  } catch (err) {
    console.error('[Storage] Failed to adjust customer revenue on status change:', err);
  }
}

async function adjustCustomerRevenue(customerId: string, order: Order, prevStatus: string, newStatus: string): Promise<void> {
  const completedStatuses = ['completed'];
  const wasCompleted = completedStatuses.includes(prevStatus);
  const isNowCompleted = completedStatuses.includes(newStatus);
  const orderValue = order.orderValue || 0;

  if (!wasCompleted && isNowCompleted) {
    await db.update(customers).set({
      totalRevenue: sql`GREATEST(COALESCE(${customers.totalRevenue}, 0) + ${orderValue}, 0)`,
      updatedAt: new Date(),
    }).where(eq(customers.id, customerId));
  } else if (wasCompleted && !isNowCompleted) {
    await db.update(customers).set({
      totalRevenue: sql`GREATEST(COALESCE(${customers.totalRevenue}, 0) - ${orderValue}, 0)`,
      updatedAt: new Date(),
    }).where(eq(customers.id, customerId));
  }
}

export async function getCustomerStats(): Promise<{ total: number; champions: number; loyal: number; atRisk: number; blocked: number }> {
  const [stats] = await db.select({
    total: count(),
    champions: sql<number>`count(*) filter (where ${customers.rfmSegment} = 'champion')`,
    loyal: sql<number>`count(*) filter (where ${customers.rfmSegment} = 'loyal')`,
    atRisk: sql<number>`count(*) filter (where ${customers.rfmSegment} = 'at_risk')`,
    blocked: sql<number>`count(*) filter (where ${customers.isBlocked} = true)`,
  }).from(customers);
  return {
    total: stats?.total || 0,
    champions: Number(stats?.champions || 0),
    loyal: Number(stats?.loyal || 0),
    atRisk: Number(stats?.atRisk || 0),
    blocked: Number(stats?.blocked || 0),
  };
}

export async function getCustomerAddresses(customerId: string): Promise<CustomerAddress[]> {
  return db.select().from(customerAddresses).where(eq(customerAddresses.customerId, customerId));
}

export async function upsertCustomerAddress(data: InsertCustomerAddress): Promise<CustomerAddress> {
  if (data.addressHash) {
    const [existing] = await db.select().from(customerAddresses)
      .where(and(eq(customerAddresses.addressHash, data.addressHash), eq(customerAddresses.phone, data.phone)));
    if (existing) {
      const existingNames: string[] = existing.names ? JSON.parse(existing.names) : [];
      const fullName = `${data.names || ''}`.trim();
      if (fullName && !existingNames.includes(fullName)) existingNames.push(fullName);
      const [updated] = await db.update(customerAddresses).set({
        timesUsed: (existing.timesUsed || 0) + 1,
        lastUsedAt: new Date(),
        names: JSON.stringify(existingNames),
      }).where(eq(customerAddresses.id, existing.id)).returning();
      return updated;
    }
  }
  const [created] = await db.insert(customerAddresses).values(data).returning();
  return created;
}

export async function getAddressesByHash(addressHash: string): Promise<CustomerAddress[]> {
  return db.select().from(customerAddresses).where(eq(customerAddresses.addressHash, addressHash));
}

export async function createTouchpoint(data: InsertTouchpoint): Promise<Touchpoint> {
  const [touchpoint] = await db.insert(touchpoints).values(data).returning();
  return touchpoint;
}

export async function getTouchpointsByVisitor(visitorId: string, limit?: number): Promise<Touchpoint[]> {
  return db.select().from(touchpoints)
    .where(eq(touchpoints.visitorId, visitorId))
    .orderBy(desc(touchpoints.createdAt))
    .limit(limit || 50);
}

export async function getRecentTouchpoints(limit?: number): Promise<Touchpoint[]> {
  return db.select().from(touchpoints)
    .orderBy(desc(touchpoints.createdAt))
    .limit(limit || 200);
}

export async function createFbEventLog(data: InsertFbEventLog): Promise<FbEventLog> {
  const [log] = await db.insert(fbEventLog).values(data).returning();
  return log;
}

export async function getFbEventLogs(options?: { eventName?: string; success?: boolean; limit?: number; startDate?: Date }): Promise<FbEventLog[]> {
  const conditions = [];
  if (options?.eventName) conditions.push(eq(fbEventLog.eventName, options.eventName));
  if (options?.success !== undefined) conditions.push(eq(fbEventLog.success, options.success));
  if (options?.startDate) conditions.push(gte(fbEventLog.createdAt, options.startDate));

  const query = db.select().from(fbEventLog);
  if (conditions.length > 0) {
    return query.where(and(...conditions)).orderBy(desc(fbEventLog.createdAt)).limit(options?.limit || 100);
  }
  return query.orderBy(desc(fbEventLog.createdAt)).limit(options?.limit || 100);
}

export async function getFbEmqStats(days?: number): Promise<{ eventName: string; count: number; avgParams: number; successRate: number }[]> {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - (days || 7));

  const results = await db.select({
    eventName: fbEventLog.eventName,
    count: count(),
    avgParams: sql<number>`AVG(${fbEventLog.paramCount})`,
    successCount: sql<number>`SUM(CASE WHEN ${fbEventLog.success} THEN 1 ELSE 0 END)`,
  }).from(fbEventLog)
    .where(gte(fbEventLog.createdAt, startDate))
    .groupBy(fbEventLog.eventName);

  return results.map(r => ({
    eventName: r.eventName,
    count: Number(r.count),
    avgParams: Number(r.avgParams) || 0,
    successRate: r.count > 0 ? (Number(r.successCount) / Number(r.count)) * 100 : 0,
  }));
}

export async function createPendingConversion(data: InsertPendingConversion): Promise<PendingConversion> {
  const [conv] = await db.insert(pendingConversions).values(data).returning();
  return conv;
}

export async function getPendingConversionByWooOrderId(wooOrderId: string): Promise<PendingConversion | undefined> {
  const [conv] = await db.select().from(pendingConversions).where(eq(pendingConversions.wooOrderId, wooOrderId));
  return conv;
}

export async function getPendingConversionByOrderId(orderId: string): Promise<PendingConversion | undefined> {
  const [conv] = await db.select().from(pendingConversions).where(eq(pendingConversions.orderId, orderId));
  return conv;
}

export async function updatePendingConversionStatus(id: string, status: string, extra?: Partial<PendingConversion>): Promise<PendingConversion | undefined> {
  const updateData: Record<string, unknown> = { status };
  if (status === 'fired') updateData.firedAt = new Date();
  if (status === 'cancelled') updateData.cancelledAt = new Date();
  if (extra) Object.assign(updateData, extra);
  const [updated] = await db.update(pendingConversions).set(updateData).where(eq(pendingConversions.id, id)).returning();
  return updated;
}

export async function getPendingConversions(status?: string): Promise<PendingConversion[]> {
  if (status) {
    return db.select().from(pendingConversions).where(eq(pendingConversions.status, status)).orderBy(desc(pendingConversions.createdAt));
  }
  return db.select().from(pendingConversions).orderBy(desc(pendingConversions.createdAt));
}

export async function getPendingConversionStats(since?: Date): Promise<{ pending: number; fired: number; failed: number; cancelled: number; expired: number; fraud_blocked: number; total: number; }> {
  const baseQuery = db
    .select({ status: pendingConversions.status, count: sql<number>`count(*)::int` })
    .from(pendingConversions)
    .groupBy(pendingConversions.status);

  const rows = since
    ? await baseQuery.where(gte(pendingConversions.createdAt, since))
    : await baseQuery;

  const result = { pending: 0, fired: 0, failed: 0, cancelled: 0, expired: 0, fraud_blocked: 0, total: 0 };
  for (const row of rows) {
    const key = (row.status || "") as keyof typeof result;
    if (key in result && key !== "total") {
      result[key] = Number(row.count) || 0;
    }
    result.total += Number(row.count) || 0;
  }
  return result;
}

export async function createFraudProfile(data: InsertFraudProfile): Promise<FraudProfile> {
  const [profile] = await db.insert(fraudProfiles).values(data).returning();
  return profile;
}

export async function getFraudProfiles(options?: { isActive?: boolean; limit?: number }): Promise<FraudProfile[]> {
  const conditions = [];
  if (options?.isActive !== undefined) conditions.push(eq(fraudProfiles.isActive, options.isActive));
  const query = db.select().from(fraudProfiles);
  if (conditions.length > 0) {
    return query.where(and(...conditions)).orderBy(desc(fraudProfiles.createdAt)).limit(options?.limit || 100);
  }
  return query.orderBy(desc(fraudProfiles.createdAt)).limit(options?.limit || 100);
}

export async function getFraudProfilesByPhone(phone: string): Promise<FraudProfile[]> {
  return db.select().from(fraudProfiles).where(and(eq(fraudProfiles.phone, phone), eq(fraudProfiles.isActive, true)));
}

export async function getFraudProfilesByEmail(email: string): Promise<FraudProfile[]> {
  return db.select().from(fraudProfiles).where(and(eq(fraudProfiles.email, email), eq(fraudProfiles.isActive, true)));
}

export async function getFraudProfilesByIp(ip: string): Promise<FraudProfile[]> {
  return db.select().from(fraudProfiles).where(and(eq(fraudProfiles.ipAddress, ip), eq(fraudProfiles.isActive, true)));
}

export async function getFraudProfilesByAddressHash(hash: string): Promise<FraudProfile[]> {
  return db.select().from(fraudProfiles).where(and(eq(fraudProfiles.addressHash, hash), eq(fraudProfiles.isActive, true)));
}

export async function deactivateFraudProfile(id: string): Promise<void> {
  await db.update(fraudProfiles).set({ isActive: false }).where(eq(fraudProfiles.id, id));
}

export async function createWooSyncLog(data: InsertWooSyncLog): Promise<WooSyncLog> {
  const [log] = await db.insert(wooSyncLog).values(data).returning();
  return log;
}

export async function updateWooSyncLog(id: string, data: Partial<WooSyncLog>): Promise<WooSyncLog | undefined> {
  const [updated] = await db.update(wooSyncLog).set(data).where(eq(wooSyncLog.id, id)).returning();
  return updated;
}

export async function getWooSyncLogs(limit?: number, since?: Date): Promise<WooSyncLog[]> {
  const query = db.select().from(wooSyncLog);
  if (since) {
    return query.where(gte(wooSyncLog.startedAt, since)).orderBy(desc(wooSyncLog.startedAt)).limit(limit || 50);
  }
  return query.orderBy(desc(wooSyncLog.startedAt)).limit(limit || 50);
}

export interface WooSyncTrendBucket {
  bucket: string;
  total: number;
  successful: number;
  failed: number;
}

export async function getWooSyncTrend(
  since: Date,
  granularity: "hour" | "day" = "day",
): Promise<WooSyncTrendBucket[]> {
  const truncUnit = granularity === "hour" ? sql`'hour'` : sql`'day'`;
  const result = await db.execute(sql`
    SELECT
      date_trunc(${truncUnit}, started_at) AS bucket,
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE status IN ('success', 'completed'))::int AS successful,
      COUNT(*) FILTER (WHERE status = 'failed')::int AS failed
    FROM woo_sync_log
    WHERE started_at >= ${since}
    GROUP BY bucket
    ORDER BY bucket ASC
  `);
  const rows = (result.rows ?? []) as Array<{
    bucket: Date | string;
    total: number | string;
    successful: number | string;
    failed: number | string;
  }>;
  return rows.map(r => ({
    bucket: new Date(r.bucket as any).toISOString(),
    total: Number(r.total) || 0,
    successful: Number(r.successful) || 0,
    failed: Number(r.failed) || 0,
  }));
}

export async function markOrderFraudReviewed(id: string): Promise<Order | undefined> {
  const [updated] = await db.update(orders).set({ fraudReviewed: true, fraudReviewedAt: new Date() }).where(eq(orders.id, id)).returning();
  return updated;
}

export async function updateOrderFraud(id: string, data: { fraudScore: number; fraudFlags: string; status?: string; customerId?: string }): Promise<Order | undefined> {
  const updateData: Record<string, unknown> = {
    fraudScore: data.fraudScore,
    fraudFlags: data.fraudFlags,
  };
  if (data.status) updateData.status = data.status;
  if (data.customerId) updateData.customerId = data.customerId;
  const [updated] = await db.update(orders).set(updateData).where(eq(orders.id, id)).returning();
  return updated;
}

export async function updateOrderWooStatus(id: string, wooStatus: string): Promise<Order | undefined> {
  const updateData: Record<string, unknown> = { wooStatus, wooSyncedAt: new Date() };
  if (wooStatus === "processing") {
    const [existing] = await db.select({ processingStartedAt: orders.processingStartedAt }).from(orders).where(eq(orders.id, id)).limit(1);
    if (existing && !existing.processingStartedAt) {
      updateData.processingStartedAt = new Date();
    }
  }
  const [updated] = await db.update(orders).set(updateData).where(eq(orders.id, id)).returning();
  return updated;
}

export async function updateOrderFbPurchase(id: string, firedAt: Date): Promise<Order | undefined> {
  const [updated] = await db.update(orders).set({ fbPurchaseFired: true, fbPurchaseFiredAt: firedAt }).where(eq(orders.id, id)).returning();
  return updated;
}

export async function getHighRiskOrders(minScore?: number, since?: Date): Promise<Order[]> {
  const conditions = [gte(orders.fraudScore, minScore || 31)];
  if (since) {
    conditions.push(gte(orders.createdAt, since));
  }
  return db.select().from(orders)
    .where(and(...conditions))
    .orderBy(desc(orders.createdAt));
}

export async function getOrdersByCustomerId(customerId: string): Promise<Order[]> {
  return db.select().from(orders).where(eq(orders.customerId, customerId)).orderBy(desc(orders.createdAt));
}

export async function getRecentOrdersByPhone(phone: string, hours?: number): Promise<Order[]> {
  const since = new Date();
  since.setHours(since.getHours() - (hours || 24));
  return db.select().from(orders)
    .where(and(eq(orders.phone, phone), gte(orders.createdAt, since)))
    .orderBy(desc(orders.createdAt));
}

export async function getOrdersByStatus(status: OrderStatusValue): Promise<Order[]> {
  return db.select().from(orders).where(eq(orders.status, status)).orderBy(desc(orders.createdAt));
}

export async function updateOrderWooId(id: string, wooOrderId: string): Promise<Order | undefined> {
  const [updated] = await db.update(orders).set({ wooOrderId }).where(eq(orders.id, id)).returning();
  return updated;
}

export async function incrementOrderRetryCount(id: string): Promise<void> {
  await db.execute(sql`UPDATE orders SET retry_count = COALESCE(retry_count, 0) + 1 WHERE id = ${id}`);
}

export async function upsertVisitorProfile(visitorId: string, data: Record<string, unknown>): Promise<void> {
  const existing = await db.select().from(visitorProfiles).where(eq(visitorProfiles.visitorId, visitorId)).limit(1);
  const profileData = { ...data, visitorId, updatedAt: new Date() };
  if (existing.length > 0) {
    await db.update(visitorProfiles).set(profileData).where(eq(visitorProfiles.visitorId, visitorId));
  } else {
    await db.insert(visitorProfiles).values(profileData as any);
  }
}

export async function getVisitorProfiles(limit: number, offset: number): Promise<VisitorProfile[]> {
  return db.select().from(visitorProfiles).orderBy(desc(visitorProfiles.updatedAt)).limit(limit).offset(offset);
}

// Task #361 — visitor_profiles har ingen is_admin, så vi ekskluderer
// besøkende som har minst én admin-sesjon registrert.
const adminVisitorFilter = sql`${visitorProfiles.visitorId} NOT IN (SELECT visitor_id FROM sessions WHERE is_admin = true)`;

export async function getVisitorProfileCount(opts?: { excludeAdmin?: boolean }): Promise<number> {
  const query = db.select({ count: count() }).from(visitorProfiles);
  const [result] = opts?.excludeAdmin
    ? await query.where(adminVisitorFilter)
    : await query;
  return Number(result?.count || 0);
}

export async function getVisitorProfileByVisitorId(visitorId: string): Promise<VisitorProfile | undefined> {
  const [profile] = await db.select().from(visitorProfiles).where(eq(visitorProfiles.visitorId, visitorId)).limit(1);
  return profile;
}

export async function getAdBlockerStats(opts?: { excludeAdmin?: boolean }): Promise<{ total: number; blocked: number; percentage: number }> {
  const totalQuery = db.select({ count: count() }).from(visitorProfiles);
  const [totalResult] = opts?.excludeAdmin
    ? await totalQuery.where(adminVisitorFilter)
    : await totalQuery;
  const total = Number(totalResult?.count || 0);

  const blockedQuery = db.select({ count: count() }).from(visitorProfiles);
  const [blockedResult] = opts?.excludeAdmin
    ? await blockedQuery.where(and(eq(visitorProfiles.adBlocker, true), adminVisitorFilter))
    : await blockedQuery.where(eq(visitorProfiles.adBlocker, true));
  const blocked = Number(blockedResult?.count || 0);

  const percentage = total > 0 ? Math.round((blocked / total) * 100) : 0;
  return { total, blocked, percentage };
}

export async function getVpnStats(opts?: { excludeAdmin?: boolean }): Promise<{ total: number; vpnSuspected: number; percentage: number }> {
  const totalQuery = db.select({ count: count() }).from(visitorProfiles);
  const [totalResult] = opts?.excludeAdmin
    ? await totalQuery.where(adminVisitorFilter)
    : await totalQuery;
  const total = Number(totalResult?.count || 0);

  const vpnQuery = db.select({ count: count() }).from(visitorProfiles);
  const [vpnResult] = opts?.excludeAdmin
    ? await vpnQuery.where(and(eq(visitorProfiles.vpnSuspected, true), adminVisitorFilter))
    : await vpnQuery.where(eq(visitorProfiles.vpnSuspected, true));
  const vpnSuspected = Number(vpnResult?.count || 0);

  const percentage = total > 0 ? Math.round((vpnSuspected / total) * 100) : 0;
  return { total, vpnSuspected, percentage };
}

export async function cleanupOldTrackingData(retentionDays: number = 90): Promise<{ pageViews: number; fbEvents: number; touchpoints: number; sessions: number }> {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - retentionDays);

  const pvResult = await db.delete(pageViews).where(
    sql`${pageViews.createdAt} < ${cutoffDate}`
  ).returning({ id: pageViews.id });

  const fbResult = await db.delete(fbEventLog).where(
    sql`${fbEventLog.createdAt} < ${cutoffDate}`
  ).returning({ id: fbEventLog.id });

  const tpResult = await db.delete(touchpoints).where(
    sql`${touchpoints.createdAt} < ${cutoffDate}`
  ).returning({ id: touchpoints.id });

  const sessResult = await db.delete(sessions).where(
    sql`${sessions.firstSeen} < ${cutoffDate}`
  ).returning({ id: sessions.id });

  return {
    pageViews: pvResult.length,
    fbEvents: fbResult.length,
    touchpoints: tpResult.length,
    sessions: sessResult.length,
  };
}

export async function createAbandonedCart(data: InsertAbandonedCart): Promise<AbandonedCart> {
  const [cart] = await db.insert(abandonedCarts).values(data).returning();
  return cart;
}

export async function getAbandonedCartByToken(token: string): Promise<AbandonedCart | undefined> {
  const [cart] = await db.select().from(abandonedCarts)
    .where(eq(abandonedCarts.recoveryToken, token));
  return cart;
}

export async function getAbandonedCartsByEmail(email: string): Promise<AbandonedCart[]> {
  return db.select().from(abandonedCarts)
    .where(eq(abandonedCarts.email, email))
    .orderBy(desc(abandonedCarts.createdAt));
}

export async function getCartsNeedingEmail(minutesOld: number): Promise<AbandonedCart[]> {
  const cutoff = new Date(Date.now() - minutesOld * 60 * 1000);
  return db.select().from(abandonedCarts)
    .where(and(
      eq(abandonedCarts.emailSent, false),
      eq(abandonedCarts.recovered, false),
      lte(abandonedCarts.createdAt, cutoff),
      gte(abandonedCarts.expiresAt, new Date()),
    ))
    .orderBy(abandonedCarts.createdAt);
}

export async function getCartsNeedingSms(minutesOld: number): Promise<AbandonedCart[]> {
  const cutoff = new Date(Date.now() - minutesOld * 60 * 1000);
  return db.select().from(abandonedCarts)
    .where(and(
      eq(abandonedCarts.emailSent, true),
      eq(abandonedCarts.smsSent, false),
      eq(abandonedCarts.recovered, false),
      lte(abandonedCarts.createdAt, cutoff),
      gte(abandonedCarts.expiresAt, new Date()),
    ))
    .orderBy(abandonedCarts.createdAt);
}

export async function markCartEmailSent(id: string): Promise<void> {
  await db.update(abandonedCarts)
    .set({ emailSent: true, emailSentAt: new Date() })
    .where(eq(abandonedCarts.id, id));
}

export async function markCartSmsSent(id: string): Promise<void> {
  await db.update(abandonedCarts)
    .set({ smsSent: true, smsSentAt: new Date() })
    .where(eq(abandonedCarts.id, id));
}

export async function markCartRecovered(id: string, orderId: string): Promise<void> {
  await db.update(abandonedCarts)
    .set({ recovered: true, recoveredAt: new Date(), convertedOrderId: orderId })
    .where(eq(abandonedCarts.id, id));
}

export async function getAbandonedCartStats(): Promise<{ total: number; emailSent: number; smsSent: number; recovered: number; recoveryRate: number }> {
  const [totalResult] = await db.select({ count: count() }).from(abandonedCarts);
  const [emailResult] = await db.select({ count: count() }).from(abandonedCarts).where(eq(abandonedCarts.emailSent, true));
  const [smsResult] = await db.select({ count: count() }).from(abandonedCarts).where(eq(abandonedCarts.smsSent, true));
  const [recoveredResult] = await db.select({ count: count() }).from(abandonedCarts).where(eq(abandonedCarts.recovered, true));
  const total = totalResult?.count || 0;
  const recovered = recoveredResult?.count || 0;
  return {
    total,
    emailSent: emailResult?.count || 0,
    smsSent: smsResult?.count || 0,
    recovered,
    recoveryRate: total > 0 ? Math.round((recovered / total) * 100) : 0,
  };
}

export async function getSessionsByUtmCampaign(campaignName: string, days: number = 30): Promise<Session[]> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const slug = campaignName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
  return db.select().from(sessions)
    .where(and(
      sql`lower(${sessions.utmCampaign}) like ${"%" + slug + "%"}`,
      gte(sessions.firstSeen, since),
    ));
}

export async function getOrdersByUtmContents(utmContents: string[], days: number = 30): Promise<Order[]> {
  if (utmContents.length === 0) return [];
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return db.select().from(orders)
    .where(and(
      inArray(orders.utmContent, utmContents),
      gte(orders.createdAt, since),
    ));
}
