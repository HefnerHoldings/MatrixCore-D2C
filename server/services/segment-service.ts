import { db } from "../db";
import {
  orders, customers, audienceSegments, audienceSegmentMembers, audienceSyncRuns,
  // Task #1998 (S-2) — utvidede tabeller for snapshots og "Brukt i".
  audienceSegmentDailySizeSnapshots, marketingFlows, adCampaigns,
} from "@shared/schema";
import { eq, and, sql, desc, isNull, inArray } from "drizzle-orm";
import crypto from "crypto";

const sha256Hash = (val: string) => crypto.createHash("sha256").update(val.trim().toLowerCase()).digest("hex");

type FieldSource = "order" | "customer" | "behavior" | "funnel" | "ml" | "purchase";

interface FieldDef {
  source: FieldSource;
  column: string;
}

const FIELD_MAP: Record<string, FieldDef> = {
  phone: { source: "order", column: "phone" },
  email: { source: "order", column: "email" },
  city: { source: "order", column: "city" },
  order_value: { source: "order", column: "order_value" },
  created_at: { source: "order", column: "created_at" },
  utm_source: { source: "order", column: "utm_source" },
  utm_medium: { source: "order", column: "utm_medium" },
  utm_campaign: { source: "order", column: "utm_campaign" },
  fraud_score: { source: "order", column: "fraud_score" },
  status: { source: "order", column: "status" },

  subscription_status: { source: "customer", column: "subscription_status" },
  subscription_duration_days: { source: "customer", column: "subscription_duration_days" },
  total_renewals: { source: "customer", column: "total_renewals" },
  clv: { source: "customer", column: "clv" },
  rfm_segment: { source: "customer", column: "rfm_segment" },
  total_orders: { source: "customer", column: "total_orders" },
  total_revenue: { source: "customer", column: "total_revenue" },
  first_utm_source: { source: "customer", column: "first_utm_source" },
  // Task #1998 (S-2 / K-1) — nye kundefelter.
  tags: { source: "customer", column: "tags" },
  nps_score: { source: "customer", column: "nps_score" },
  health_score: { source: "customer", column: "health_score" },
  lifetime_loyalty_tier: { source: "customer", column: "lifetime_loyalty_tier" },
  org_number: { source: "customer", column: "org_number" },
  company_name: { source: "customer", column: "company_name" },
  customer_type: { source: "customer", column: "customer_type" },
  // Task #1998 (S-2) — kohort-måned (YYYY-MM) avledet av customers.created_at.
  cohort_registration_month: { source: "customer", column: "cohort_registration_month" },
  // Task #1985 (K-3) — nye felter for segment-bygger.
  predicted_next_order_at: { source: "customer", column: "predicted_next_order_at" },
  country_code: { source: "customer", column: "country_code" },

  max_scroll_depth: { source: "behavior", column: "max_scroll_depth" },
  cta_click_count: { source: "behavior", column: "cta_click_count" },
  visit_count: { source: "behavior", column: "visit_count" },
  reached_product_scroll_50: { source: "behavior", column: "reached_product_scroll_50" },
  reached_product_scroll_90: { source: "behavior", column: "reached_product_scroll_90" },

  funnel_step: { source: "funnel", column: "step" },

  visitor_cluster: { source: "ml", column: "visitor_cluster" },
  conversion_probability: { source: "ml", column: "conversion_probability" },

  // Task #1998 (S-2) — produkt-/kategori-kjøp og prediksjoner. Disse er
  // "purchase"-felter som kompileres til EXISTS-subqueries mot order_items.
  // Verdien er en kommaseparert liste av slugs/kategori-id.
  purchased_product: { source: "purchase", column: "product_slug" },
  purchased_category: { source: "purchase", column: "category_id" },
  // Predikert neste-ordre — resolves som customers.next_payment_date innen N dager.
  predicted_next_order_within_days: { source: "customer", column: "next_payment_date" },
};

const ORDER_COLUMNS: Record<string, any> = {
  phone: orders.phone,
  email: orders.email,
  city: orders.city,
  order_value: orders.orderValue,
  created_at: orders.createdAt,
  utm_source: orders.utmSource,
  utm_medium: orders.utmMedium,
  utm_campaign: orders.utmCampaign,
  fraud_score: orders.fraudScore,
  status: orders.status,
};

const CUSTOMER_COLUMNS: Record<string, any> = {
  subscription_status: customers.subscriptionStatus,
  subscription_duration_days: customers.subscriptionDurationDays,
  total_renewals: customers.totalRenewals,
  clv: customers.clv,
  rfm_segment: customers.rfmSegment,
  total_orders: customers.totalOrders,
  total_revenue: customers.totalRevenue,
  first_utm_source: customers.firstUtmSource,
  // Task #1998 (S-2 / K-1) — utvidede kundefelter.
  tags: customers.tags,
  nps_score: customers.npsScore,
  health_score: customers.healthScore,
  lifetime_loyalty_tier: customers.lifetimeLoyaltyTier,
  org_number: customers.orgNumber,
  company_name: customers.companyName,
  customer_type: customers.customerType,
  // Task #1998 (S-2) — kohort-måned utledes som TO_CHAR(c.created_at,'YYYY-MM').
  cohort_registration_month: sql`TO_CHAR(c.created_at, 'YYYY-MM')`,
  next_payment_date: customers.nextPaymentDate,
  // Task #1985 (K-3) — nye kundefelter.
  predicted_next_order_at: customers.predictedNextOrderAt,
  country_code: customers.countryCode,
};

const ALLOWED_OPERATORS = new Set([
  "equals", "not_equals", "contains", "greater_than", "less_than", "in_last_days",
  "is_not_null", "in_list", "not_in_list", "is_true", "is_false",
  // Task #1998 (S-2) — nye operatorer.
  "between", "array_contains_any", "array_contains_none", "in_next_days",
  // Task #1985 (K-3) — nye operatorer.
  "greater_than_or_equal", "less_than_or_equal", "is_null",
  "array_includes", "array_excludes",
]);

interface SegmentQuery {
  conditions: ReturnType<typeof sql>[];
  needsCustomerJoin: boolean;
  behaviorConditions: ReturnType<typeof sql>[];
  funnelConditions: ReturnType<typeof sql>[];
  mlConditions: ReturnType<typeof sql>[];
  matchMode: "all" | "any";
}

type ClusterRule = { field: string; operator: string; value: string };
// Task #1998 (S-2) — `negate` reverserer hele klyngen (NOT-operator). Segment-
// eksklusjon ligger på rules-nivå (`excludeSegmentIds`).
type ClusterDef = { mode: "AND" | "OR"; conditions: ClusterRule[]; negate?: boolean };
type ClusteredRules = {
  clusters: ClusterDef[];
  outerMode?: "AND" | "OR";
  excludeSegmentIds?: string[];
};

function isClusteredRules(rules: any): rules is ClusteredRules {
  return rules && Array.isArray(rules.clusters);
}

/**
 * Kompilerer nestede `{clusters:[{mode,conditions}], outerMode}` til
 * EKTE grupperte SQL-uttrykk — `(A AND B) OR (C AND D)` blir til
 * `((A AND B) OR (C AND D))`, ikke en flat approksimasjon. Dette
 * eliminerer "stille feil tolkning" som arkitekt-review pekte på.
 *
 * Behavior/funnel/ml-felt eksponeres ikke i SegmentBygger-UI-et og
 * støttes derfor ikke gjennom denne kompileringspathen — clustered
 * regler er begrenset til order/customer-kolonner som lever i WHERE-
 * leddet og kan grupperes ekte med parenteser.
 */
function parseClusteredRules(rules: ClusteredRules): SegmentQuery {
  const result: SegmentQuery = {
    conditions: [],
    needsCustomerJoin: false,
    behaviorConditions: [],
    funnelConditions: [],
    mlConditions: [],
    matchMode: "all",
  };

  const outerMode = rules.outerMode === "AND" ? "AND" : "OR";
  const clusterExprs: ReturnType<typeof sql>[] = [];

  for (const cluster of rules.clusters || []) {
    const innerJoiner = cluster.mode === "OR" ? sql` OR ` : sql` AND `;
    const clauseExprs: ReturnType<typeof sql>[] = [];

    for (const c of cluster.conditions || []) {
      const fieldDef = FIELD_MAP[c.field];
      if (!fieldDef || !ALLOWED_OPERATORS.has(c.operator)) continue;
      const val = String(c.value || "");

      if (fieldDef.source === "order") {
        const col = ORDER_COLUMNS[fieldDef.column];
        if (!col) continue;
        const cond = applyOperator(sql`${col}`, c.operator, val, fieldDef);
        if (cond) clauseExprs.push(cond);
      } else if (fieldDef.source === "customer") {
        result.needsCustomerJoin = true;
        const col = CUSTOMER_COLUMNS[fieldDef.column];
        if (!col) continue;
        // Spesialhåndtering: predicted_next_order_within_days bruker en
        // "innen N dager"-semantikk på customers.next_payment_date.
        if (c.field === "predicted_next_order_within_days") {
          const cond = applyOperator(sql`${col}`, "in_next_days", val, fieldDef);
          if (cond) clauseExprs.push(cond);
        } else {
          const cond = applyOperator(sql`${col}`, c.operator, val, fieldDef);
          if (cond) clauseExprs.push(cond);
        }
      } else if (fieldDef.source === "purchase") {
        // Task #1998 (S-2) — purchased_product/purchased_category kompileres
        // til EXISTS-subquery mot order_items, joinet på customers.phone via
        // orders.phone. Verdien er kommaseparert.
        const items = val.split(",").map((s) => s.trim()).filter(Boolean);
        if (items.length === 0) continue;
        const placeholders = items.map((it) => sql`${it}`);
        const list = sql.join(placeholders, sql`, `);
        if (fieldDef.column === "product_slug") {
          // EXISTS gjenbruker `orders`-aliaset i hovedspørringen.
          clauseExprs.push(sql`EXISTS (
            SELECT 1 FROM order_items oi_p
            JOIN orders o_p ON o_p.id = oi_p.order_id
            WHERE o_p.phone = orders.phone
              AND oi_p.product_slug IN (${list})
          )`);
        } else if (fieldDef.column === "category_id") {
          clauseExprs.push(sql`EXISTS (
            SELECT 1 FROM order_items oi_c
            JOIN orders o_c ON o_c.id = oi_c.order_id
            JOIN product_category_assignments pca ON pca.product_id = oi_c.product_id
            WHERE o_c.phone = orders.phone
              AND pca.category_id IN (${list})
          )`);
        }
      }
      // behavior/funnel/ml hoppes over — ikke eksponert via klynge-UI.
    }

    let clusterExpr: ReturnType<typeof sql> | null = null;
    if (clauseExprs.length === 1) {
      clusterExpr = clauseExprs[0];
    } else if (clauseExprs.length > 1) {
      clusterExpr = sql`(${sql.join(clauseExprs, innerJoiner)})`;
    }
    if (!clusterExpr) continue;
    // Task #1998 (S-2) — `negate=true` snur hele klyngen til NOT(…).
    if (cluster.negate) clusterExpr = sql`NOT (${clusterExpr})`;
    clusterExprs.push(clusterExpr);
  }

  if (clusterExprs.length === 1) {
    result.conditions = [clusterExprs[0]];
  } else if (clusterExprs.length > 1) {
    const outerJoiner = outerMode === "OR" ? sql` OR ` : sql` AND `;
    result.conditions = [sql`(${sql.join(clusterExprs, outerJoiner)})`];
  }

  // Task #1998 (S-2) — segment-eksklusjon: trekk fra alle som er medlem av
  // de oppgitte segmentene (materialiserte). Realiseres som NOT EXISTS mot
  // audience_segment_members og legges på som ekstra WHERE-uttrykk.
  if (Array.isArray(rules.excludeSegmentIds) && rules.excludeSegmentIds.length > 0) {
    const ids = rules.excludeSegmentIds.filter((s: any) => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s));
    if (ids.length > 0) {
      const placeholders = ids.map((id: string) => sql`${id}`);
      result.conditions.push(sql`NOT EXISTS (
        SELECT 1 FROM audience_segment_members asm
        JOIN customers c_excl ON c_excl.id = asm.customer_id
        WHERE asm.segment_id IN (${sql.join(placeholders, sql`, `)})
          AND c_excl.phone = orders.phone
      )`);
    }
  }

  return result;
}

function applyOperator(colExpr: ReturnType<typeof sql>, operator: string, value: string, fieldDef?: FieldDef): ReturnType<typeof sql> | null {
  switch (operator) {
    case "equals": return sql`${colExpr} = ${value}`;
    case "not_equals": return sql`${colExpr} != ${value}`;
    case "contains": return sql`${colExpr} ILIKE ${"%" + value + "%"}`;
    case "greater_than": return sql`${colExpr} > ${parseFloat(value) || 0}`;
    case "less_than": return sql`${colExpr} < ${parseFloat(value) || 0}`;
    case "greater_than_or_equal": return sql`${colExpr} >= ${parseFloat(value) || 0}`;
    case "less_than_or_equal": return sql`${colExpr} <= ${parseFloat(value) || 0}`;
    case "in_last_days": {
      const d = Math.max(1, Math.min(3650, parseInt(value) || 30));
      return sql`${colExpr} >= NOW() - make_interval(days => ${d})`;
    }
    // Task #1998 (S-2) — speilbilde for fremtidige tidspunkter (predicted next order).
    case "in_next_days": {
      const d = Math.max(1, Math.min(3650, parseInt(value) || 30));
      return sql`${colExpr} IS NOT NULL AND ${colExpr} <= NOW() + make_interval(days => ${d}) AND ${colExpr} >= NOW()`;
    }
    case "is_not_null": return sql`${colExpr} IS NOT NULL AND ${colExpr} != ''`;
    case "is_null": return sql`${colExpr} IS NULL`;
    case "array_includes": {
      const items = value.split(",").map(s => s.trim()).filter(Boolean);
      if (items.length === 0) return null;
      const placeholders = items.map(item => sql`${item}`);
      return sql`${colExpr} && ARRAY[${sql.join(placeholders, sql`, `)}]::text[]`;
    }
    case "array_excludes": {
      const items = value.split(",").map(s => s.trim()).filter(Boolean);
      if (items.length === 0) return null;
      const placeholders = items.map(item => sql`${item}`);
      return sql`(${colExpr} IS NULL OR NOT (${colExpr} && ARRAY[${sql.join(placeholders, sql`, `)}]::text[]))`;
    }
    case "is_true": return sql`${colExpr} IS TRUE`;
    case "is_false": return sql`${colExpr} IS NOT TRUE`;
    case "in_list": {
      const items = value.split(",").map(s => s.trim()).filter(Boolean);
      if (items.length === 0) return null;
      const placeholders = items.map(item => sql`${item}`);
      return sql`${colExpr} IN (${sql.join(placeholders, sql`, `)})`;
    }
    case "not_in_list": {
      const items = value.split(",").map(s => s.trim()).filter(Boolean);
      if (items.length === 0) return null;
      const placeholders = items.map(item => sql`${item}`);
      return sql`(${colExpr} IS NULL OR ${colExpr} NOT IN (${sql.join(placeholders, sql`, `)}))`;
    }
    // Task #1998 (S-2) — `between` tar "min,max" og inkluderer begge endene.
    case "between": {
      const parts = value.split(",").map((s) => s.trim());
      const min = parseFloat(parts[0] || "");
      const max = parseFloat(parts[1] || "");
      if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
      return sql`${colExpr} BETWEEN ${min} AND ${max}`;
    }
    // Task #1998 (S-2) — array-operatorer for tags TEXT[]. Bruker `&&`
    // (overlap) hhv. NOT && (disjunkt). Krever array-felt; for skalære
    // felter faller vi tilbake til in_list/not_in_list.
    case "array_contains_any": {
      const items = value.split(",").map((s) => s.trim()).filter(Boolean);
      if (items.length === 0) return null;
      const isArrayCol = fieldDef?.column === "tags";
      if (isArrayCol) {
        const placeholders = items.map((it) => sql`${it}`);
        return sql`${colExpr} && ARRAY[${sql.join(placeholders, sql`, `)}]::text[]`;
      }
      const placeholders = items.map((it) => sql`${it}`);
      return sql`${colExpr} IN (${sql.join(placeholders, sql`, `)})`;
    }
    case "array_contains_none": {
      const items = value.split(",").map((s) => s.trim()).filter(Boolean);
      if (items.length === 0) return null;
      const isArrayCol = fieldDef?.column === "tags";
      if (isArrayCol) {
        const placeholders = items.map((it) => sql`${it}`);
        return sql`(${colExpr} IS NULL OR NOT (${colExpr} && ARRAY[${sql.join(placeholders, sql`, `)}]::text[]))`;
      }
      const placeholders = items.map((it) => sql`${it}`);
      return sql`(${colExpr} IS NULL OR ${colExpr} NOT IN (${sql.join(placeholders, sql`, `)}))`;
    }
    default: return null;
  }
}

function parseSegmentRules(rulesInput: any): SegmentQuery {
  // Clustered shape kompileres direkte til grupperte SQL-uttrykk for å
  // bevare ekte boolsk semantikk (`(A AND B) OR (C AND D)`).
  if (isClusteredRules(rulesInput)) {
    return parseClusteredRules(rulesInput);
  }

  const rules: any = rulesInput;

  const result: SegmentQuery = {
    conditions: [],
    needsCustomerJoin: false,
    behaviorConditions: [],
    funnelConditions: [],
    mlConditions: [],
    matchMode: rules?.match === "any" ? "any" : "all",
  };

  if (!rules || !Array.isArray(rules.conditions) || rules.conditions.length === 0) return result;

  for (const c of rules.conditions) {
    const fieldDef = FIELD_MAP[c.field];
    if (!fieldDef || !ALLOWED_OPERATORS.has(c.operator)) continue;
    const val = String(c.value || "");

    if (fieldDef.source === "order") {
      const col = ORDER_COLUMNS[fieldDef.column];
      if (!col) continue;
      const cond = applyOperator(sql`${col}`, c.operator, val, fieldDef);
      if (cond) result.conditions.push(cond);
    } else if (fieldDef.source === "customer") {
      result.needsCustomerJoin = true;
      const col = CUSTOMER_COLUMNS[fieldDef.column];
      if (!col) continue;
      const cond = applyOperator(sql`${col}`, c.operator, val, fieldDef);
      if (cond) result.conditions.push(cond);
    } else if (fieldDef.source === "behavior") {
      const BEHAVIOR_COLUMNS: Record<string, ReturnType<typeof sql>> = {
        max_scroll_depth: sql`tp_agg.max_scroll`,
        cta_click_count: sql`tp_agg.total_cta_clicks`,
        visit_count: sql`tp_agg.visit_cnt`,
        reached_product_scroll_50: sql`tp_agg.reached_product_scroll_50`,
        reached_product_scroll_90: sql`tp_agg.reached_product_scroll_90`,
      };
      const col = BEHAVIOR_COLUMNS[fieldDef.column];
      if (!col) continue;
      const cond = applyOperator(col, c.operator, val);
      if (cond) result.behaviorConditions.push(cond);
    } else if (fieldDef.source === "funnel") {
      const cond = applyOperator(sql`fe_agg.last_step`, c.operator, val);
      if (cond) result.funnelConditions.push(cond);
    } else if (fieldDef.source === "ml") {
      const ML_COLUMNS: Record<string, ReturnType<typeof sql>> = {
        visitor_cluster: sql`dp_agg.visitor_cluster`,
        conversion_probability: sql`dp_agg.conversion_prob`,
      };
      const col = ML_COLUMNS[fieldDef.column];
      if (!col) continue;
      const cond = applyOperator(col, c.operator, val);
      if (cond) result.mlConditions.push(cond);
    }
  }

  return result;
}

function buildAdvancedSegmentSQL(parsed: SegmentQuery, selectFields: ReturnType<typeof sql>, groupByFields: ReturnType<typeof sql>): ReturnType<typeof sql> {
  const joins: ReturnType<typeof sql>[] = [];
  const havingConditions: ReturnType<typeof sql>[] = [];
  const whereConditions = [...parsed.conditions];

  if (parsed.needsCustomerJoin) {
    joins.push(sql`LEFT JOIN customers c ON orders.phone = c.phone`);
  }

  if (parsed.behaviorConditions.length > 0) {
    joins.push(sql`LEFT JOIN LATERAL (
      SELECT
        COALESCE(MAX(t.scroll_depth_max), 0) AS max_scroll,
        COALESCE(SUM(t.cta_click_count), 0) AS total_cta_clicks,
        COUNT(DISTINCT t.session_id) AS visit_cnt,
        COALESCE(MAX(CASE WHEN t.page ~* '/produkt/[a-z0-9][a-z0-9-]*' THEN t.scroll_depth_max END), 0) AS product_max_scroll,
        (COALESCE(MAX(CASE WHEN t.page ~* '/produkt/[a-z0-9][a-z0-9-]*' THEN t.scroll_depth_max END), 0) >= 50) AS reached_product_scroll_50,
        (COALESCE(MAX(CASE WHEN t.page ~* '/produkt/[a-z0-9][a-z0-9-]*' THEN t.scroll_depth_max END), 0) >= 90) AS reached_product_scroll_90
      FROM touchpoints t
      WHERE t.visitor_id = orders.visitor_id
    ) tp_agg ON true`);
    havingConditions.push(...parsed.behaviorConditions);
  }

  if (parsed.funnelConditions.length > 0) {
    joins.push(sql`LEFT JOIN LATERAL (
      SELECT fe.step AS last_step
      FROM funnel_events fe
      WHERE fe.visitor_id = orders.visitor_id
      ORDER BY fe.created_at DESC
      LIMIT 1
    ) fe_agg ON true`);
    havingConditions.push(...parsed.funnelConditions);
  }

  if (parsed.mlConditions.length > 0) {
    joins.push(sql`LEFT JOIN LATERAL (
      SELECT dp.visitor_cluster, dp.conversion_probability AS conversion_prob
      FROM dropout_profiles dp
      WHERE dp.visitor_id = orders.visitor_id
      ORDER BY dp.created_at DESC
      LIMIT 1
    ) dp_agg ON true`);
    havingConditions.push(...parsed.mlConditions);
  }

  const joinClause = joins.length > 0 ? sql.join(joins, sql` `) : sql``;

  let whereClause = sql``;
  let havingClause = sql``;

  if (parsed.matchMode === "any" && whereConditions.length > 0 && havingConditions.length > 0) {
    const allConditions = [...whereConditions, ...havingConditions];
    havingClause = sql`HAVING ${sql.join(allConditions, sql` OR `)}`;
  } else {
    if (whereConditions.length > 0) {
      const joiner = parsed.matchMode === "any" ? sql` OR ` : sql` AND `;
      whereClause = sql`WHERE ${sql.join(whereConditions, joiner)}`;
    }
    if (havingConditions.length > 0) {
      const joiner = parsed.matchMode === "any" ? sql` OR ` : sql` AND `;
      havingClause = sql`HAVING ${sql.join(havingConditions, joiner)}`;
    }
  }

  return sql`SELECT ${selectFields} FROM orders ${joinClause} ${whereClause} GROUP BY ${groupByFields} ${havingClause}`;
}

function buildSegmentCondition(rules: any): ReturnType<typeof sql> | null {
  const parsed = parseSegmentRules(rules);
  const hasAdvanced = parsed.needsCustomerJoin || parsed.behaviorConditions.length > 0 || parsed.funnelConditions.length > 0 || parsed.mlConditions.length > 0;

  if (hasAdvanced) return null;
  if (parsed.conditions.length === 0) return null;

  if (parsed.matchMode === "any") {
    return sql.join(parsed.conditions, sql` OR `);
  }
  return and(...parsed.conditions) ?? null;
}

export async function estimateSegmentSize(rules: any): Promise<number> {
  try {
    const parsed = parseSegmentRules(rules);
    const hasAdvanced = parsed.needsCustomerJoin || parsed.behaviorConditions.length > 0 || parsed.funnelConditions.length > 0 || parsed.mlConditions.length > 0;

    if (!hasAdvanced) {
      const condition = buildSegmentCondition(rules);
      const baseQuery = db
        .select({ cnt: sql<number>`COUNT(DISTINCT ${orders.phone})` })
        .from(orders);
      const result = condition
        ? await baseQuery.where(condition)
        : await baseQuery;
      return Number(result[0]?.cnt) || 0;
    }

    const querySql = buildAdvancedSegmentSQL(parsed, sql`orders.phone`, sql`orders.phone`);
    const wrappedSql = sql`SELECT COUNT(*) AS total FROM (${querySql}) sub`;
    const result = await db.execute(wrappedSql);
    const rows = (result as any).rows || result;
    return Number(rows?.[0]?.total) || 0;
  } catch (e) {
    console.error("estimateSegmentSize error:", e);
    return 0;
  }
}

export async function querySegmentCustomers(rules: any, includeCustomerValue = false): Promise<any[]> {
  try {
    const parsed = parseSegmentRules(rules);
    const hasAdvanced = parsed.needsCustomerJoin || parsed.behaviorConditions.length > 0 || parsed.funnelConditions.length > 0 || parsed.mlConditions.length > 0;

    if (!hasAdvanced) {
      const condition = buildSegmentCondition(rules);
      if (includeCustomerValue) {
        const baseQuery = db
          .select({
            phone: orders.phone,
            email: orders.email,
            firstName: orders.firstName,
            lastName: orders.lastName,
            city: orders.city,
            orderCount: sql<number>`COUNT(*)`,
            totalRevenue: sql<number>`SUM(${orders.orderValue})`,
            clv: sql<number>`COALESCE((SELECT c.clv FROM customers c WHERE c.phone = ${orders.phone} LIMIT 1), 0)`,
          })
          .from(orders)
          .groupBy(orders.phone, orders.email, orders.firstName, orders.lastName, orders.city);
        const result = condition
          ? await baseQuery.where(condition)
          : await baseQuery;
        return result;
      }
      const baseQuery = db
        .select({
          phone: orders.phone,
          email: orders.email,
          firstName: orders.firstName,
          lastName: orders.lastName,
          city: orders.city,
          orderCount: sql<number>`COUNT(*)`,
          totalRevenue: sql<number>`SUM(${orders.orderValue})`,
        })
        .from(orders)
        .groupBy(orders.phone, orders.email, orders.firstName, orders.lastName, orders.city);
      const result = condition
        ? await baseQuery.where(condition)
        : await baseQuery;
      return result;
    }

    if (!parsed.needsCustomerJoin && includeCustomerValue) {
      parsed.needsCustomerJoin = true;
    }

    const selectFieldsSql = includeCustomerValue && parsed.needsCustomerJoin
      ? sql`orders.phone, orders.email, orders.first_name, orders.last_name, orders.city, orders.zip_code, COUNT(*) AS order_count, SUM(orders.order_value) AS total_revenue, COALESCE(c.clv, 0) AS clv`
      : sql`orders.phone, orders.email, orders.first_name, orders.last_name, orders.city, orders.zip_code, COUNT(*) AS order_count, SUM(orders.order_value) AS total_revenue`;
    const groupByFieldsSql = includeCustomerValue && parsed.needsCustomerJoin
      ? sql`orders.phone, orders.email, orders.first_name, orders.last_name, orders.city, orders.zip_code, c.clv`
      : sql`orders.phone, orders.email, orders.first_name, orders.last_name, orders.city, orders.zip_code`;

    const querySql = buildAdvancedSegmentSQL(parsed, selectFieldsSql, groupByFieldsSql);
    const result = await db.execute(querySql);
    const rows = (result as any).rows || result;
    return (rows as any[]).map(r => ({
      phone: r.phone,
      email: r.email,
      firstName: r.first_name,
      lastName: r.last_name,
      city: r.city,
      zipCode: r.zip_code,
      orderCount: Number(r.order_count) || 0,
      totalRevenue: Number(r.total_revenue) || 0,
      ...(includeCustomerValue ? { clv: Number(r.clv) || 0 } : {}),
    }));
  } catch (e) {
    console.error("querySegmentCustomers error:", e);
    return [];
  }
}

export async function previewSegment(segmentId: string) {
  const [segment] = await db.select().from(audienceSegments).where(eq(audienceSegments.id, segmentId)).limit(1);
  if (!segment) return null;
  const segCustomers = await querySegmentCustomers(segment.rules as any, segment.includeCustomerValue ?? false);
  const hashedPreview = segCustomers.slice(0, 10).map(c => ({
    phoneMasked: c.phone ? c.phone.replace(/(\d{2})\d{4}(\d{2})/, "$1****$2") : null,
    emailMasked: c.email ? c.email.replace(/(.{2}).+(@.+)/, "$1***$2") : null,
    phoneHash: c.phone ? sha256Hash(c.phone) : null,
    emailHash: c.email ? sha256Hash(c.email) : null,
    orders: c.orderCount,
    revenue: c.totalRevenue,
    clv: c.clv ?? undefined,
  }));
  const first = segCustomers[0];
  const sampleRecipient = first ? {
    firstName: first.firstName ?? null,
    lastName: first.lastName ?? null,
    email: first.email ?? null,
  } : null;
  return {
    segmentName: segment.name,
    totalMatched: segCustomers.length,
    preview: hashedPreview,
    sampleRecipient,
  };
}

/**
 * Task #2000 (S-4) — Refaktorert til å støtte både legacy-strenger
 * (`meta` | `google` | `both`) og nye kanaler (`klaviyo` | `tiktok` |
 * `snapchat` | `pinterest`) via en felles `SegmentChannelAdapter`.
 *
 * Når `platform === "both"` synces til Meta + Google. For en spesifikk
 * kanal bruker vi adapter-registret i `segment-channels/`.
 */
export async function syncSegment(segmentId: string, platform: string) {
  // Adapter-basert path for de nye kanalene + alle enkelt-kanal-syncer.
  // `platform === "both"` faller fortsatt gjennom til legacy-laget.
  const { isAudienceChannel } = await import("./segment-channels");
  if (platform !== "both" && isAudienceChannel(platform)) {
    return syncSegmentViaAdapter(segmentId, platform as any);
  }

  const [segment] = await db.select().from(audienceSegments).where(eq(audienceSegments.id, segmentId)).limit(1);
  if (!segment) return null;

  const audienceName = `${segment.name} - ${new Date().toISOString().split("T")[0]}`;
  const [run] = await db.insert(audienceSyncRuns).values({
    segmentId: segment.id,
    platform,
    status: "running",
    audienceName,
  }).returning();

  const includeValue = segment.includeCustomerValue ?? false;
  const isLookalike = segment.segmentType === "lookalike_seed";
  const segCustomers = await querySegmentCustomers(segment.rules as any, includeValue);
  const userDataList = segCustomers.map(c => ({
    email: c.email || "",
    phone: c.phone || "",
    firstName: c.firstName || "",
    lastName: c.lastName || "",
    zipCode: c.zipCode || "",
    city: c.city || "",
    country: "NO",
    value: includeValue ? (c.clv || 0) : undefined,
  })).filter(u => u.email || u.phone);

  let remoteAudienceId: string | null = null;
  let exported = 0;
  const errors: string[] = [];
  let googleJobResourceName: string | null = null;

  if (platform === "meta" || platform === "both") {
    try {
      console.log(`[sync] Meta: uploading ${userDataList.length} users to audience "${audienceName}"`);
      const { createCustomAudience, uploadCustomAudienceUsers, createLookalikeAudience } = await import("../meta-ads");
      let metaAudienceId = segment.remoteMetaAudienceId;
      if (!metaAudienceId) {
        const audience = await createCustomAudience(audienceName, segment.description || "");
        metaAudienceId = audience.id;
        await db.update(audienceSegments).set({ remoteMetaAudienceId: metaAudienceId }).where(eq(audienceSegments.id, segment.id));
        console.log(`[sync] Meta: created new Custom Audience ${metaAudienceId}`);
      }
      if (metaAudienceId) {
        remoteAudienceId = metaAudienceId;
        const result = await uploadCustomAudienceUsers(metaAudienceId, userDataList, includeValue);
        exported += result.numReceived || 0;
        console.log(`[sync] Meta audience ${metaAudienceId}: ${result.numReceived}/${userDataList.length} users uploaded, invalidEntries=${result.numInvalidEntries || 0}`);

        if (isLookalike && !segment.remoteLookalikeAudienceId) {
          try {
            const lookalikeRatio = (segment.lookalikePercentage || 1) / 100;
            const lookalike = await createLookalikeAudience(
              metaAudienceId,
              `${segment.name} - Lookalike ${segment.lookalikePercentage || 1}%`,
              lookalikeRatio,
              "NO"
            );
            await db.update(audienceSegments).set({
              remoteLookalikeAudienceId: lookalike.id,
            }).where(eq(audienceSegments.id, segment.id));
            console.log(`[sync] Created Meta Lookalike audience: ${lookalike.id}`);
          } catch (err: any) {
            console.warn(`[sync] Lookalike creation failed: ${err.message}`);
            errors.push(`Meta Lookalike: ${err.message}`);
          }
        }
      }
    } catch (err: any) {
      const isAuthError = /token|auth|permission|oauth/i.test(err.message);
      console.error(`[sync] Meta upload ${isAuthError ? "AUTH " : ""}error:`, err.message);
      if (isAuthError) {
        errors.push(`Meta auth error (token may be expired/invalid): ${err.message}`);
      } else {
        errors.push(`Meta: ${err.message}`);
      }
    }
  }

  if (platform === "google" || platform === "both") {
    try {
      console.log(`[sync] Google: uploading ${userDataList.length} users to audience "${audienceName}"`);
      const { createCustomerMatchAudience, uploadCustomerMatchList, hashUserDataForCustomerMatch } = await import("../google-ads");
      let googleResourceName = segment.remoteGoogleAudienceId;
      if (!googleResourceName) {
        const audience = await createCustomerMatchAudience(audienceName);
        googleResourceName = audience.userListResourceName;
        await db.update(audienceSegments).set({ remoteGoogleAudienceId: googleResourceName }).where(eq(audienceSegments.id, segment.id));
        console.log(`[sync] Google: created new Customer Match List ${googleResourceName}`);
      }
      if (googleResourceName) {
        const hashedUsers = userDataList.map(u => hashUserDataForCustomerMatch({
          email: u.email, phone: u.phone,
          firstName: u.firstName, lastName: u.lastName,
          zipCode: u.zipCode, countryCode: u.country,
        }));
        const clvValues = includeValue ? userDataList.map(u => u.value || 0) : undefined;
        const uploadResult = await uploadCustomerMatchList(googleResourceName, hashedUsers, clvValues);
        googleJobResourceName = uploadResult.jobResourceName;
        exported += userDataList.length;
        console.log(`[sync] Google audience ${googleResourceName}: ${userDataList.length} users queued, jobResourceName=${googleJobResourceName}`);
      }
    } catch (err: any) {
      const isAuthError = /oauth|token|auth|permission|credentials/i.test(err.message);
      console.error(`[sync] Google upload ${isAuthError ? "AUTH " : ""}error:`, err.message);
      if (isAuthError) {
        errors.push(`Google auth error (OAuth token may need refresh): ${err.message}`);
      } else {
        errors.push(`Google: ${err.message}`);
      }
    }
  }

  const syncStatus = errors.length > 0 ? (exported > 0 ? "partial" : "failed") : (googleJobResourceName ? "running" : "completed");

  await db.update(audienceSyncRuns).set({
    status: syncStatus,
    audienceId: remoteAudienceId,
    matchedUsers: segCustomers.length,
    exportedUsers: exported,
    errorMessage: errors.length > 0 ? errors.join("; ") : null,
    remoteJobResourceName: googleJobResourceName,
    completedAt: syncStatus === "running" ? null : new Date(),
  }).where(eq(audienceSyncRuns.id, run.id));

  await db.update(audienceSegments).set({
    lastSyncAt: new Date(),
    estimatedSize: segCustomers.length,
    updatedAt: new Date(),
  }).where(eq(audienceSegments.id, segment.id));

  try {
    const { dropoutProfiles } = await import("@shared/schema");
    const segmentRules = segment.rules as any;
    if (segmentRules?.hypothesis_category) {
      await db.update(dropoutProfiles).set({
        treatmentDelivered: segment.name,
        treatmentPlatform: platform,
      }).where(
        and(
          eq(dropoutProfiles.hypothesisCategory, segmentRules.hypothesis_category),
          isNull(dropoutProfiles.treatmentDelivered)
        )
      );
    }
  } catch {}

  console.log(`[Segment Sync] ${segment.name}: status=${syncStatus}, exported=${exported}/${segCustomers.length}, platform=${platform}`);

  return {
    runId: run.id,
    matched: segCustomers.length,
    exported,
    platform,
    status: syncStatus,
    errors: errors.length > 0 ? errors : undefined,
    remoteAudienceId,
  };
}

/**
 * Task #1999 (S-3) — CSV-eksport av segment-medlemmer.
 *
 * Endringer mot tidligere implementasjon:
 *  - Henter ALLTID fra `audience_segment_members` når segmentet har
 *    materialiserte/frosne medlemmer (csv_import-segmenter har f.eks.
 *    rules `{type:"csv_import"}` uten conditions, og rule-basert query
 *    ville ellers truffet hele kundebasen — alvorlig privacy-bug).
 *    Faller bare tilbake til regel-basert query for "live"-segmenter
 *    uten materialiserte medlemmer.
 *  - Støtter `format: "hashed" | "plaintext"`. Plaintext er gated på
 *    marketing-consent i `consent_log` (siste isCurrent-rad pr. kunde):
 *    kunder uten eksplisitt marketing=true filtreres ut.
 *  - Krever eksplisitt `purpose` (audit-strengen som lagres i
 *    `data_export_audit`) — anropet i route-laget velger en default
 *    hvis ikke admin oppgir egen.
 */
export async function exportSegmentCsv(
  segmentId: string,
  opts: { format?: "hashed" | "plaintext"; purpose?: string } = {},
) {
  const format = opts.format === "plaintext" ? "plaintext" : "hashed";

  const [segment] = await db.select().from(audienceSegments).where(eq(audienceSegments.id, segmentId)).limit(1);
  if (!segment) return null;

  // Bruk materialiserte medlemmer som kanonisk kilde — dette dekker
  // både frosne segmenter, csv_import-segmenter og recompute-cachen.
  const memberRows = await db
    .select({
      id: customers.id,
      email: customers.email,
      phone: customers.phone,
      firstName: customers.firstName,
      lastName: customers.lastName,
      clv: customers.clv,
    })
    .from(audienceSegmentMembers)
    .innerJoin(customers, eq(audienceSegmentMembers.customerId, customers.id))
    .where(eq(audienceSegmentMembers.segmentId, segmentId));

  // Fallback for ekte live-segmenter som aldri har blitt materialisert.
  let customerRows: Array<{ id?: string; email?: string | null; phone?: string | null; firstName?: string | null; lastName?: string | null; clv?: number | null }> = memberRows;
  if (memberRows.length === 0 && segment.computationMode !== "frozen" && segment.computationMode !== "materialized") {
    const ruleRows = await querySegmentCustomers(segment.rules as any, segment.includeCustomerValue ?? false);
    customerRows = ruleRows;
  }

  // Consent-gating for plaintext: kun kunder med marketing=true i
  // siste current consent-rad får levere ut PII i klartekst.
  if (format === "plaintext" && customerRows.length > 0) {
    const ids = customerRows.map((c) => c.id).filter((v): v is string => Boolean(v));
    if (ids.length > 0) {
      const consentRows = await db.execute(sql`
        SELECT customer_id, purposes
        FROM consent_log
        WHERE is_current = true AND customer_id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
      `);
      const allow = new Set<string>();
      for (const r of ((consentRows as any).rows ?? [])) {
        const p = (r.purposes ?? {}) as Record<string, unknown>;
        if (p.marketing === true) allow.add(String(r.customer_id));
      }
      customerRows = customerRows.filter((c) => c.id && allow.has(c.id));
    } else {
      customerRows = [];
    }
  }

  const sha256 = (val: string) => crypto.createHash("sha256").update(val.trim().toLowerCase()).digest("hex");
  const normalizePhone = (phone: string) => {
    let p = phone.replace(/[\s\-().]/g, "");
    if (p.startsWith("00")) p = "+" + p.slice(2);
    if (!p.startsWith("+")) {
      if (/^\d{8}$/.test(p)) p = "+47" + p;
      else if (p.startsWith("47") && p.length === 10) p = "+" + p;
    }
    return p;
  };

  const headers = format === "plaintext"
    ? ["email", "phone", "first_name", "last_name"]
    : ["hashed_email", "hashed_phone"];
  if (segment.includeCustomerValue) headers.push("ltv");

  const escape = (v: string) => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;

  const csvLines = [headers.join(",")];
  for (const c of customerRows) {
    const row: string[] = [];
    if (format === "plaintext") {
      row.push(escape(c.email ?? ""));
      row.push(escape(c.phone ? normalizePhone(c.phone) : ""));
      row.push(escape(c.firstName ?? ""));
      row.push(escape(c.lastName ?? ""));
    } else {
      row.push(c.email ? sha256(c.email) : "");
      row.push(c.phone ? sha256(normalizePhone(c.phone)) : "");
    }
    if (segment.includeCustomerValue) row.push(String(c.clv ?? 0));
    csvLines.push(row.join(","));
  }

  const csvContent = csvLines.join("\n");
  const filename = `segment_${segment.name.replace(/[^a-z0-9]/gi, "_").toLowerCase()}_${format}_${new Date().toISOString().split("T")[0]}.csv`;

  console.log(`[CSV Export] Segment "${segment.name}" (${format}): ${customerRows.length} rows exported. Purpose: ${opts.purpose ?? "—"}`);

  return { csvContent, filename, rowCount: customerRows.length, format, purpose: opts.purpose ?? null };
}

export function getDefaultSegments() {
  return [
    {
      name: "Mangel: Sosial bevis",
      description: "Avhoppere som manglet sosiale bevis (anmeldelser, testimonials, influencer-innhold)",
      rules: {
        type: "dropout_hypothesis",
        hypothesis_category: "sosial_bevis",
        recommended_ad_angle: "Vis kundeanmeldelser, influencer-resultater og antall fornøyde kunder",
        recommended_landing_variant: "sosial_bevis",
        conditions: [{ field: "hypothesis_category", operator: "equals", value: "sosial_bevis" }],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Mangel: Pris-usikkerhet",
      description: "Avhoppere som var usikre på pris/verdi-forholdet",
      rules: {
        type: "dropout_hypothesis",
        hypothesis_category: "pris_usikkerhet",
        recommended_ad_angle: "Fremhev verdi per dag, sammenlign med alternativer, vis ingredienskvalitet",
        recommended_landing_variant: "pris_usikkerhet",
        conditions: [{ field: "hypothesis_category", operator: "equals", value: "pris_usikkerhet" }],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Mangel: Troverdighet",
      description: "Avhoppere som manglet tillit til merke eller produkt",
      rules: {
        type: "dropout_hypothesis",
        hypothesis_category: "troverdighet",
        recommended_ad_angle: "Vis vitenskapelig dokumentasjon, EU-godkjenning, produksjonsfasiliteter",
        recommended_landing_variant: "troverdighet",
        conditions: [{ field: "hypothesis_category", operator: "equals", value: "troverdighet" }],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Mangel: Resultat-tvil",
      description: "Avhoppere som tvilte på om produktet faktisk virker",
      rules: {
        type: "dropout_hypothesis",
        hypothesis_category: "resultat_tvil",
        recommended_ad_angle: "Før/etter-historier, tidslinjer for resultater, vitenskapelig mekanisme",
        recommended_landing_variant: "resultat_tvil",
        conditions: [{ field: "hypothesis_category", operator: "equals", value: "resultat_tvil" }],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Mangel: Praktisk info",
      description: "Avhoppere som manglet praktisk informasjon (dosering, levering, abonnement)",
      rules: {
        type: "dropout_hypothesis",
        hypothesis_category: "praktisk_info",
        recommended_ad_angle: "Enkel daglig rutine, rask levering, fleksibelt abonnement",
        recommended_landing_variant: "praktisk_info",
        conditions: [{ field: "hypothesis_category", operator: "equals", value: "praktisk_info" }],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Mangel: Generell",
      description: "Avhoppere uten spesifikk identifisert mangel",
      rules: {
        type: "dropout_hypothesis",
        hypothesis_category: "generell",
        recommended_ad_angle: "Generell merkevarebygging med sterkeste USP-er og bred appell",
        recommended_landing_variant: "generell",
        conditions: [{ field: "hypothesis_category", operator: "equals", value: "generell" }],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Adferd: Hot leads",
      description: "Besøkende med høy kjøpsintensjon (besøkt bestillingsside, CTA-klikk, lang tid)",
      rules: {
        type: "behavior_segment",
        behavior: "hot_leads",
        recommended_ad_angle: "Direkte CTA, tidsbegrenset tilbud, enkel bestillingsprosess",
        recommended_landing_variant: "hot_leads",
        conditions: [
          { field: "status", operator: "equals", value: "pending" },
          { field: "created_at", operator: "in_last_days", value: "7" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Adferd: Warm leads",
      description: "Besøkende med moderat interesse (flere sidevisninger, scroll, men ingen bestilling)",
      rules: {
        type: "behavior_segment",
        behavior: "warm_leads",
        recommended_ad_angle: "Utdypende innhold, ingredienshistorie, sosiale bevis",
        recommended_landing_variant: "warm_leads",
        conditions: [
          { field: "created_at", operator: "in_last_days", value: "14" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Adferd: Returnerende",
      description: "Besøkende som har kommet tilbake etter dropout, men ikke konvertert ennå",
      rules: {
        type: "behavior_segment",
        behavior: "returning",
        recommended_ad_angle: "Velkommen tilbake, forsterket verdiargument, begrenset tilbud",
        recommended_landing_variant: "returning",
        conditions: [
          { field: "created_at", operator: "in_last_days", value: "30" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Adferd: Konverterte",
      description: "Kunder som har kjøpt — for lookalike-audiences og upsell",
      rules: {
        type: "behavior_segment",
        behavior: "converted",
        recommended_ad_angle: "Abonnement-fordeler, tilleggsprodukter, del-opplevelsen",
        recommended_landing_variant: "converted",
        conditions: [
          { field: "status", operator: "equals", value: "woo_created" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "weekly",
    },
    {
      name: "Aktive langvarige abonnenter → Lookalike",
      description: "Abonnenter med aktiv status i over 90 dager — brukes som seed for lookalike-publikum med kundeverdi",
      rules: {
        conditions: [
          { field: "subscription_status", operator: "equals", value: "active" },
          { field: "subscription_duration_days", operator: "greater_than", value: "90" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
      segmentType: "lookalike_seed",
      includeCustomerValue: true,
      lookalikePercentage: 2,
    },
    {
      name: "Nylig kansellert → Win-back",
      description: "Abonnenter som kansellerte tidlig (under 60 dager) — win-back med forsterket verdiargument",
      rules: {
        conditions: [
          { field: "subscription_status", operator: "equals", value: "cancelled" },
          { field: "subscription_duration_days", operator: "less_than", value: "60" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Langvarig kansellert → Win-back",
      description: "Tidligere lojale abonnenter (over 120 dager) som sluttet — win-back med lojalitetsbudskap",
      rules: {
        conditions: [
          { field: "subscription_status", operator: "equals", value: "cancelled" },
          { field: "subscription_duration_days", operator: "greater_than", value: "120" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Checkout-forlatt",
      description: "Besøkende som startet checkout men ikke fullførte ordre siste 30 dager",
      rules: {
        conditions: [
          { field: "funnel_step", operator: "equals", value: "checkout_start" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Høy-engasjement ikke-kjøpere",
      description: "Besøkende med dypt engasjement (scroll > 70%, CTA-klikk, flere besøk) men ingen kjøp",
      rules: {
        conditions: [
          { field: "max_scroll_depth", operator: "greater_than", value: "70" },
          { field: "cta_click_count", operator: "greater_than", value: "0" },
          { field: "visit_count", operator: "greater_than", value: "1" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Engasjerte produktlesere (≥50% scroll)",
      description: "Besøkende som har scrollet minst 50% ned på en produkt-side — primær zielgruppe for retargeting med utdypende innhold",
      rules: {
        conditions: [
          { field: "reached_product_scroll_50", operator: "is_true", value: "" },
          { field: "created_at", operator: "in_last_days", value: "30" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Dyptlesende interesserte (≥90% scroll)",
      description: "Besøkende som leste hele produkt-siden — sterkeste intensjons-signalet uten kjøp; egnet for tidsbegrenset tilbud",
      rules: {
        conditions: [
          { field: "reached_product_scroll_90", operator: "is_true", value: "" },
          { field: "created_at", operator: "in_last_days", value: "30" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Glansere — ekskluder fra retargeting",
      description: "Besøkende som ikke nådde 50% scroll på noen produkt-side. Brukes som ekskluderings-publikum så retargeting-budsjett ikke kastes på lite engasjerte profiler",
      rules: {
        conditions: [
          { field: "reached_product_scroll_50", operator: "is_false", value: "" },
          { field: "created_at", operator: "in_last_days", value: "30" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
    {
      name: "Champions → Verdibasert lookalike",
      description: "RFM Champions-kunder brukt som seed for verdibasert lookalike-publikum",
      rules: {
        conditions: [
          { field: "rfm_segment", operator: "equals", value: "champion" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "weekly",
      segmentType: "lookalike_seed",
      includeCustomerValue: true,
      lookalikePercentage: 1,
    },
    {
      name: "Høy LTV → Lookalike",
      description: "Kunder med høy livstidsverdi (CLV > 2000 kr) som seed for lookalike-publikum",
      rules: {
        conditions: [
          { field: "clv", operator: "greater_than", value: "2000" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "weekly",
      segmentType: "lookalike_seed",
      includeCustomerValue: true,
      lookalikePercentage: 2,
    },
    {
      name: "Churn-risiko",
      description: "Aktive abonnenter i tidlig fase (≤ 2 fornyelser) med høy sannsynlighet for å kansellere",
      rules: {
        conditions: [
          { field: "subscription_status", operator: "equals", value: "active" },
          { field: "total_renewals", operator: "less_than_or_equal", value: "2" },
        ],
        match: "all",
      },
      platforms: ["meta", "google"],
      syncFrequency: "daily",
    },
  ];
}

export async function seedDefaultSegments() {
  const defaultSegments = getDefaultSegments();

  const created = [];
  for (const seg of defaultSegments) {
    const existing = await db.select().from(audienceSegments)
      .where(eq(audienceSegments.name, seg.name)).limit(1);
    if (existing.length > 0) {
      created.push({ ...existing[0], _skipped: true });
      continue;
    }
    const estimated = await estimateSegmentSize(seg.rules);
    const insertValues: any = {
      name: seg.name,
      description: seg.description,
      rules: seg.rules,
      platforms: seg.platforms,
      syncFrequency: seg.syncFrequency,
      estimatedSize: estimated,
      isActive: true,
    };
    if ((seg as any).segmentType) insertValues.segmentType = (seg as any).segmentType;
    if ((seg as any).includeCustomerValue) insertValues.includeCustomerValue = (seg as any).includeCustomerValue;
    if ((seg as any).lookalikePercentage) insertValues.lookalikePercentage = (seg as any).lookalikePercentage;
    const [inserted] = await db.insert(audienceSegments).values(insertValues).returning();
    created.push(inserted);
  }

  return {
    total: created.length,
    segments: created,
    message: `${created.filter((c: any) => !c._skipped).length} nye segmenter opprettet, ${created.filter((c: any) => c._skipped).length} allerede eksisterende`,
  };
}

// ============================================================================
// Task #1998 (S-2) — Builder-løft: nye helpers for sampling-estimat,
// test-mot-kunde, overlap-matrise, snapshot-skriving, "Brukt i"-oppslag.
// ============================================================================

const SAMPLE_THRESHOLD = 50_000;

/**
 * Sampling-basert estimat for store baser. Når orders-tabellen overstiger
 * `SAMPLE_THRESHOLD` rader bruker vi `TABLESAMPLE SYSTEM (sample %)` for
 * å få et raskt estimat med kjent feilmargin. Returnerer både `count` og
 * `sampled` slik at UI kan vise "≈ 4 200 (estimert fra 5 % sample)".
 */
export async function estimateSegmentSizeWithMode(
  rules: any,
  mode: "exact" | "sample" = "exact",
): Promise<{ count: number; sampled: boolean; samplePercent?: number }> {
  if (mode === "exact") {
    const n = await estimateSegmentSize(rules);
    return { count: n, sampled: false };
  }
  try {
    const baseRow = await db.execute(sql`SELECT COUNT(*)::bigint AS n FROM orders`);
    const baseN = Number((baseRow as any).rows?.[0]?.n ?? 0);
    if (baseN < SAMPLE_THRESHOLD) {
      const n = await estimateSegmentSize(rules);
      return { count: n, sampled: false };
    }
    const samplePercent = baseN > 1_000_000 ? 1 : 5;
    const parsed = parseSegmentRules(rules);
    const condition = buildSegmentCondition(rules);
    if (parsed.needsCustomerJoin || parsed.behaviorConditions.length || parsed.funnelConditions.length || parsed.mlConditions.length) {
      // Avanserte regler kan ikke trivielt sample-es — fall back til eksakt.
      const n = await estimateSegmentSize(rules);
      return { count: n, sampled: false };
    }
    const where = condition ? sql`WHERE ${condition}` : sql``;
    const result = await db.execute(sql`
      SELECT COUNT(DISTINCT phone)::bigint AS n
      FROM orders TABLESAMPLE SYSTEM (${samplePercent})
      ${where}
    `);
    const sampled = Number((result as any).rows?.[0]?.n ?? 0);
    const scaled = Math.round((sampled * 100) / samplePercent);
    return { count: scaled, sampled: true, samplePercent };
  } catch (e) {
    console.error("estimateSegmentSizeWithMode fallback:", e);
    const n = await estimateSegmentSize(rules);
    return { count: n, sampled: false };
  }
}

/**
 * Test-mot-kunde — evaluerer hver klynge og hver klausul mot ÉN kunde,
 * og returnerer per-regel pass/fail slik at admin ser presist hvorfor
 * kunden faller utenfor. Bruker en filtrert spørring (orders.phone =
 * kundens phone) — én rundtur per klausul kan bli mange på store
 * regelsett, men det er greit for et debug-verktøy.
 */
export async function testCustomerAgainstRules(
  customerId: string,
  rules: any,
): Promise<{
  customer: { id: string; phone: string | null; email: string | null; firstName: string | null; lastName: string | null } | null;
  matches: boolean;
  clusters: Array<{
    index: number;
    mode: "AND" | "OR";
    negate: boolean;
    matched: boolean;
    conditions: Array<{ field: string; operator: string; value: string; matched: boolean }>;
  }>;
}> {
  const [c] = await db.select().from(customers).where(eq(customers.id, customerId)).limit(1);
  if (!c) return { customer: null, matches: false, clusters: [] };

  const customerInfo = {
    id: c.id, phone: c.phone, email: c.email,
    firstName: (c as any).firstName ?? null, lastName: (c as any).lastName ?? null,
  };

  // Helper — kjør én klausul mot kunden via samme regelparser.
  const evalSingleClause = async (clause: any): Promise<boolean> => {
    if (!c.phone) return false;
    const subRules: ClusteredRules = {
      clusters: [{ mode: "AND", conditions: [clause] }],
      outerMode: "AND",
    };
    const parsed = parseClusteredRules(subRules);
    if (parsed.conditions.length === 0) return false;
    const cond = parsed.conditions[0];
    const joins: ReturnType<typeof sql>[] = [sql`LEFT JOIN customers c ON orders.phone = c.phone`];
    const where = sql`orders.phone = ${c.phone} AND (${cond})`;
    const querySql = sql`SELECT 1 FROM orders ${sql.join(joins, sql` `)} WHERE ${where} LIMIT 1`;
    const result = await db.execute(querySql);
    return ((result as any).rows ?? result).length > 0;
  };

  const clusterResults: any[] = [];
  if (!isClusteredRules(rules)) {
    return { customer: customerInfo, matches: false, clusters: [] };
  }
  for (let i = 0; i < (rules.clusters || []).length; i++) {
    const cluster = rules.clusters[i];
    const condResults: any[] = [];
    for (const cond of cluster.conditions || []) {
      const ok = await evalSingleClause(cond).catch(() => false);
      condResults.push({ field: cond.field, operator: cond.operator, value: cond.value, matched: ok });
    }
    let clusterOk = cluster.mode === "OR"
      ? condResults.some((r) => r.matched)
      : condResults.every((r) => r.matched);
    if (cluster.negate) clusterOk = !clusterOk;
    clusterResults.push({
      index: i, mode: cluster.mode, negate: !!cluster.negate,
      matched: clusterOk, conditions: condResults,
    });
  }
  const outerMode = (rules as any).outerMode === "AND" ? "AND" : "OR";
  const matches = outerMode === "AND"
    ? clusterResults.every((c) => c.matched)
    : clusterResults.some((c) => c.matched);

  return { customer: customerInfo, matches, clusters: clusterResults };
}

/**
 * Beregner overlapp mellom segmenter (Jaccard-likhet) basert på
 * `audience_segment_members`. For hver par returneres antall delte
 * medlemmer og Jaccard-indeks. Avgrenses til segmenter med materialiserte
 * medlemmer (ellers gir det 0 % alle veier).
 */
export async function getSegmentOverlap(segmentIds: string[]): Promise<{
  segments: Array<{ id: string; name: string; memberCount: number }>;
  pairs: Array<{ a: string; b: string; intersection: number; jaccard: number }>;
}> {
  if (segmentIds.length === 0) return { segments: [], pairs: [] };
  const segs = await db.select().from(audienceSegments).where(inArray(audienceSegments.id, segmentIds));
  const meta = segs.map((s) => ({ id: s.id, name: s.name, memberCount: s.memberCount ?? 0 }));
  const pairs: Array<{ a: string; b: string; intersection: number; jaccard: number }> = [];
  for (let i = 0; i < segmentIds.length; i++) {
    for (let j = i + 1; j < segmentIds.length; j++) {
      const a = segmentIds[i];
      const b = segmentIds[j];
      const result = await db.execute(sql`
        WITH a AS (SELECT customer_id FROM audience_segment_members WHERE segment_id = ${a}),
             b AS (SELECT customer_id FROM audience_segment_members WHERE segment_id = ${b}),
             ai AS (SELECT COUNT(*)::int AS n FROM a INNER JOIN b USING (customer_id)),
             au AS (SELECT COUNT(*)::int AS n FROM (SELECT customer_id FROM a UNION SELECT customer_id FROM b) u)
        SELECT (SELECT n FROM ai) AS inter, (SELECT n FROM au) AS uni
      `);
      const row = (result as any).rows?.[0] ?? {};
      const inter = Number(row.inter ?? 0);
      const uni = Number(row.uni ?? 0);
      pairs.push({ a, b, intersection: inter, jaccard: uni > 0 ? inter / uni : 0 });
    }
  }
  return { segments: meta, pairs };
}

/**
 * Skriv en størrelses-snapshot for et segment. Kalles av recompute-jobb
 * og av manuell "Beregn nå". Skriver bare hvis tellingen har endret seg
 * eller hvis siste snapshot er > 6 timer gammel — unngår spam.
 */
export async function recordSegmentSizeSnapshot(segmentId: string, memberCount: number): Promise<void> {
  try {
    const [last] = await db
      .select()
      .from(audienceSegmentDailySizeSnapshots)
      .where(eq(audienceSegmentDailySizeSnapshots.segmentId, segmentId))
      .orderBy(desc(audienceSegmentDailySizeSnapshots.createdAt))
      .limit(1);
    const now = Date.now();
    const lastTs = last?.createdAt ? new Date(last.createdAt).getTime() : 0;
    const stale = now - lastTs > 6 * 60 * 60 * 1000;
    if (last && last.memberCount === memberCount && !stale) return;
    const today = new Date().toISOString().slice(0, 10);
    await db
      .insert(audienceSegmentDailySizeSnapshots)
      .values({ segmentId, memberCount, day: today })
      .onConflictDoUpdate({
        target: [audienceSegmentDailySizeSnapshots.segmentId, audienceSegmentDailySizeSnapshots.day],
        set: { memberCount },
      });
  } catch (e) {
    console.error("recordSegmentSizeSnapshot error:", e);
  }
}

export async function listSegmentSizeSnapshots(segmentId: string, limit = 30) {
  return db
    .select()
    .from(audienceSegmentDailySizeSnapshots)
    .where(eq(audienceSegmentDailySizeSnapshots.segmentId, segmentId))
    .orderBy(desc(audienceSegmentDailySizeSnapshots.createdAt))
    .limit(limit);
}

/**
 * Beregn drift-flagg for ALLE segmenter i én batch — siste 2 snapshots
 * per segment, returner change-andel. Driver listesidens flagg.
 */
export async function getSegmentDriftFlags(): Promise<Record<string, { latest: number; previous: number; deltaPct: number }>> {
  const result = await db.execute(sql`
    WITH ranked AS (
      SELECT segment_id, member_count, created_at,
             ROW_NUMBER() OVER (PARTITION BY segment_id ORDER BY created_at DESC) AS rn
      FROM audience_segment_size_snapshots
      WHERE created_at >= NOW() - interval '7 days'
    )
    SELECT segment_id,
           MAX(CASE WHEN rn = 1 THEN member_count END) AS latest,
           MAX(CASE WHEN rn = 2 THEN member_count END) AS previous
    FROM ranked
    WHERE rn <= 2
    GROUP BY segment_id
  `);
  const rows = (result as any).rows ?? result;
  const out: Record<string, { latest: number; previous: number; deltaPct: number }> = {};
  for (const r of rows as any[]) {
    const latest = Number(r.latest ?? 0);
    const previous = Number(r.previous ?? 0);
    if (!previous) continue;
    const deltaPct = ((latest - previous) / previous) * 100;
    out[r.segment_id] = { latest, previous, deltaPct };
  }
  return out;
}

/**
 * "Brukt i" — hvilke ad-kampanjer og marketing-flows refererer dette
 * segmentet. Kampanjer matches via target_audience.audience_segment_id,
 * flows via et JSON-søk i definition->'nodes'->>'audience_segment_id'.
 */
export async function getSegmentUsage(segmentId: string): Promise<{
  campaigns: Array<{ id: string; name: string; status: string }>;
  flows: Array<{ id: string; name: string; status: string }>;
}> {
  const camps = await db.execute(sql`
    SELECT id, name, status FROM ad_campaigns
    WHERE target_audience->>'audienceSegmentId' = ${segmentId}
       OR target_audience->>'audience_segment_id' = ${segmentId}
    LIMIT 50
  `);
  const flows = await db.execute(sql`
    SELECT id, name, status FROM marketing_flows
    WHERE definition::text ILIKE ${"%" + segmentId + "%"}
    LIMIT 50
  `);
  const cRows = ((camps as any).rows ?? camps) as any[];
  const fRows = ((flows as any).rows ?? flows) as any[];
  return {
    campaigns: cRows.map((r) => ({ id: r.id, name: r.name, status: r.status })),
    flows: fRows.map((r) => ({ id: r.id, name: r.name, status: r.status })),
  };
}

/**
 * Bulk-sync — kjør syncSegment for flere segmenter parallelt (max 4
 * samtidig for å skåne Meta/Google rate limits). Returnerer per-segment
 * status.
 */
export async function bulkSyncSegments(segmentIds: string[], platform: string): Promise<Array<{ segmentId: string; ok: boolean; error?: string }>> {
  const out: Array<{ segmentId: string; ok: boolean; error?: string }> = [];
  const concurrency = 4;
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, segmentIds.length) }, async () => {
      while (cursor < segmentIds.length) {
        const i = cursor++;
        const id = segmentIds[i];
        try {
          await syncSegment(id, platform);
          out.push({ segmentId: id, ok: true });
        } catch (e: any) {
          out.push({ segmentId: id, ok: false, error: e?.message ?? String(e) });
        }
      }
    }),
  );
  return out;
}
// ----------------------------------------------------------------------------
// Task #2000 (S-4) — Adapter-basert sync for nye kanaler.
// ----------------------------------------------------------------------------
async function syncSegmentViaAdapter(segmentId: string, channel: string) {
  const { getChannelAdapter } = await import("./segment-channels");
  const adapter = getChannelAdapter(channel);
  if (!adapter) throw new Error(`Ukjent kanal: ${channel}`);

  const [segment] = await db.select().from(audienceSegments).where(eq(audienceSegments.id, segmentId)).limit(1);
  if (!segment) return null;

  const audienceName = `${segment.name} - ${new Date().toISOString().split("T")[0]}`;
  const [run] = await db.insert(audienceSyncRuns).values({
    segmentId: segment.id,
    platform: channel,
    status: "running",
    audienceName,
  }).returning();

  const includeValue = segment.includeCustomerValue ?? false;
  const isLookalike = segment.segmentType === "lookalike_seed";
  const segCustomers = await querySegmentCustomers(segment.rules as any, includeValue);
  const members = segCustomers.map(c => ({
    email: c.email || "",
    phone: c.phone || "",
    firstName: c.firstName || "",
    lastName: c.lastName || "",
    zipCode: c.zipCode || "",
    city: c.city || "",
    country: "NO",
    value: includeValue ? (c.clv || 0) : undefined,
  })).filter(u => u.email || u.phone);

  let remoteAudienceId: string | null = (segment as any)[adapter.remoteIdField] ?? null;
  let exported = 0;
  let remoteJobResourceName: string | null = null;
  const errors: string[] = [];

  try {
    if (!adapter.isConfigured()) {
      throw new Error(`${adapter.displayName}: mangler env-credentials — sett tilhørende API-nøkler i Secrets`);
    }
    if (!remoteAudienceId) {
      const created = await adapter.createAudience({
        name: audienceName,
        description: segment.description || "",
        isLookalike,
        lookalikeRatio: (segment.lookalikePercentage ?? 1) / 100,
      });
      remoteAudienceId = created.remoteAudienceId;
      const update: any = { [adapter.remoteIdField]: remoteAudienceId };
      if (created.remoteLookalikeAudienceId) update.remoteLookalikeAudienceId = created.remoteLookalikeAudienceId;
      await db.update(audienceSegments).set(update).where(eq(audienceSegments.id, segment.id));
      console.log(`[sync:${channel}] opprettet remote audience ${remoteAudienceId}`);
    }
    const upload = await adapter.uploadMembers({
      remoteAudienceId: remoteAudienceId!,
      members,
      includeValue,
    });
    exported = upload.exported;
    remoteJobResourceName = upload.remoteJobResourceName ?? null;
    console.log(`[sync:${channel}] uploaded ${exported}/${members.length} medlemmer`);
  } catch (err: any) {
    const isAuthError = /token|auth|permission|oauth|credentials|api[_ ]?key|mangler/i.test(String(err?.message ?? ""));
    console.error(`[sync:${channel}] ${isAuthError ? "AUTH " : ""}error:`, err?.message);
    errors.push(`${adapter.displayName}: ${err?.message ?? String(err)}`);
  }

  const status = errors.length > 0 ? (exported > 0 ? "partial" : "failed") : (remoteJobResourceName ? "running" : "completed");

  await db.update(audienceSyncRuns).set({
    status,
    audienceId: remoteAudienceId,
    matchedUsers: segCustomers.length,
    exportedUsers: exported,
    errorMessage: errors.length > 0 ? errors.join("; ") : null,
    remoteJobResourceName,
    completedAt: status === "running" ? null : new Date(),
  }).where(eq(audienceSyncRuns.id, run.id));

  await db.update(audienceSegments).set({
    lastSyncAt: new Date(),
    estimatedSize: segCustomers.length,
    updatedAt: new Date(),
  }).where(eq(audienceSegments.id, segment.id));

  return {
    runId: run.id,
    matched: segCustomers.length,
    exported,
    platform: channel,
    status,
    errors: errors.length > 0 ? errors : undefined,
    remoteAudienceId,
  };
}
