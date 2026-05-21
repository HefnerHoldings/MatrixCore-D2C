// Admin-API for refusjoner / RMA — Task #739.
//
// Erstatter den gamle proxien som leste fra `orders` (status in
// cancelled/refunded/failed). Eksponerer:
//   - GET    /api/admin/refunds            — listing m/ filtre
//   - GET    /api/admin/refunds/stats      — KPI-aggregat
//   - GET    /api/admin/refunds/:id        — detalj inkl. linjer + ordre
//   - POST   /api/admin/refunds            — opprett refusjon (full eller partial)
//   - PATCH  /api/admin/refunds/:id        — godkjenn / avslå / mark received&restock / mark done
//
// Per-front isolering: ikke-superadmin admins ser kun rader for sin egen
// frontId. Alle muterende kall skriver én rad i `audit_logs` via
// `logAudit()` (hvem opprettet/godkjente/avslo).
//
// Lager-tilbakeføring: når status patches til 'received' med restock=true,
// lager vi én `stock_adjustments`-rad per linje (delta = +qty, reason =
// 'rma_return') og oppdaterer `stock_per_warehouse` og `product_inventory`.
// Vi reuser samme UPSERT-mønster som `applyStockMovement()` i
// `routes/inventory-v2.ts`.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import crypto from "crypto";
import { db } from "../db";
import { eq, desc, and, inArray, sql } from "drizzle-orm";
import {
  refunds,
  refundLineItems,
  orders,
  orderItems,
  customers,
  fronts,
  stockAdjustments,
  warehouses,
  returnInspection,
  refundIdempotencyKeys,
} from "@shared/schema";
import { payments } from "@shared/schema/payments";
import { requireAdmin, userCanAccessFront, currentSessionFrontId } from "../auth";
import { logger } from "../logger";
import { logAudit } from "../audit";

// RR-3: brukes til å avbryte tx-en ved idempotency-key-race uten å
// lekke en halvferdig refund. Catches utenfor tx-en.
class IdempotencyRaceError extends Error {
  constructor() {
    super("idempotency_race");
    this.name = "IdempotencyRaceError";
  }
}
import { logOrderEvent } from "../services/order-events";
import { ensureRefundsTables } from "../services/refunds-ensure";
import { ensureInventoryExtTables } from "../services/inventory-ext-ensure";
import { ensureReturnInspectionTables } from "../services/return-inspection-ensure";
import { findReadyInspectionForOrder } from "../services/return-inspection-service";
import { getReturnPolicy } from "../services/return-policy";
import { refundDiscountCodeUsesForOrder } from "../storage/system";
// Task #1883 — refund-restocking muterer product_inventory; vi må
// bumpe storefront-list-cachen så fronten ser oppdaterte lager-tall.
import { invalidateStorefrontProductsCache } from "../storage/storefront";
import { sendOrderEmail, type EmailAttachment } from "../services/email/dispatcher";
import { buildSingleAmountVar } from "../email";
import { getRateAtDate } from "../storage/i18n";
import {
  buildRefundBreakdownHtml,
  generateRefundReceiptPdf,
  type RefundReceiptInput,
} from "../services/email/refund-receipt";

const TAG = "RefundsAdmin";

// Lovlige enum-verdier — speiler kommentaren i `shared/schema/billing.ts`.
const REFUND_REASONS = [
  "damaged",
  "wrong_item",
  "not_as_described",
  "late_delivery",
  "duplicate",
  "fraudulent",
  "requested_by_customer",
  "other",
] as const;
const REFUND_STATUSES = ["open", "approved", "rejected", "received", "done"] as const;
const REFUND_TYPES = ["full", "partial"] as const;

type RefundReason = (typeof REFUND_REASONS)[number];
type RefundStatus = (typeof REFUND_STATUSES)[number];

function adminUserName(req: Request): string {
  const u = (req as Request & { user?: { username?: string; email?: string } }).user;
  return u?.username ?? u?.email ?? req.session?.userId ?? "admin";
}

// Bygger conds-array for front-isolering: superadmin uten frontId ser
// alt; alle andre admin ser kun rader for sin egen frontId (samt
// historiske rader uten frontId for bakoverkompatibilitet).
function frontIsolationConds(req: Request) {
  const userFrontId = currentSessionFrontId(req);
  const role = req.session?.role;
  if (role === "superadmin" && !userFrontId) return [];
  if (!userFrontId) return [];
  // Kun rader for samme front, eller legacy NULL.
  return [sql`(${refunds.frontId} = ${userFrontId} OR ${refunds.frontId} IS NULL)`];
}

// =====================================================================
// Stock-tilbakeføring ved RMA-mottak.
// =====================================================================
//
// Speiler `applyStockMovement` fra `routes/inventory-v2.ts` men er
// invertert til en tilbakeføring (delta > 0). Returnerer ID-en på
// `stock_adjustments`-raden så kalleren kan lagre den i
// `refund_line_items.stockAdjustmentId` for full audit-sporbarhet.
async function restockLine(opts: {
  warehouseId: string | null;
  sku: string;
  quantity: number;
  refundId: string;
  performedBy: string;
}): Promise<string> {
  const { warehouseId, sku, quantity, refundId, performedBy } = opts;
  const delta = Math.abs(quantity); // tilbakeføring = positivt delta

  // Task #2969 — Hele restock-mutasjonen pakkes i én transaksjon med
  // `SELECT … FOR UPDATE` på `product_inventory`-raden så to parallelle
  // RMA-returer for samme SKU ikke kan lese samme `before_qty`-snapshot
  // og skrive forskjøvet audit-logg. UPSERT-en på stock_per_warehouse
  // er allerede atomisk pr. (warehouse_id, sku), men den ligger i samme
  // transaksjon her for å gi en konsistent commit-grense.
  const restockRow = await db.transaction(async (tx) => {
    if (warehouseId) {
      await tx.execute(sql`
        INSERT INTO stock_per_warehouse (warehouse_id, sku, quantity, reserved, updated_at)
        VALUES (${warehouseId}, ${sku}, GREATEST(0, ${delta}), 0, NOW())
        ON CONFLICT (warehouse_id, sku)
        DO UPDATE SET
          quantity = GREATEST(0, stock_per_warehouse.quantity + ${delta}),
          updated_at = NOW()
      `);
    }

    // Speil totalen i product_inventory så lager-alerts og decrement-
    // flyten alltid har riktig sum. Vi rører kun rader der
    // manage_stock=true. Task #1887 — bumper `version` og logger til
    // `inventory_event` med før/etter-snapshot. Task #2969 — `before_row`
    // tar `FOR UPDATE` slik at parallelle restocks serialiseres.
    const restockResult = (await tx.execute<{
      before_qty: number | string | null;
      before_version: number | string | null;
      after_qty: number | string | null;
      after_version: number | string | null;
    }>(sql`
      WITH before_row AS (
        SELECT stock_quantity, version
        FROM product_inventory
        WHERE sku = ${sku} AND manage_stock = true
        FOR UPDATE
      ),
      upd AS (
        UPDATE product_inventory
        SET stock_quantity = GREATEST(0, stock_quantity + ${delta}),
            stock_status = CASE
              WHEN GREATEST(0, stock_quantity + ${delta}) > 0 THEN 'instock'
              ELSE stock_status
            END,
            version = version + 1,
            updated_at = NOW()
        WHERE sku = ${sku} AND manage_stock = true
        RETURNING stock_quantity AS new_qty, version AS new_version
      )
      SELECT
        before_row.stock_quantity AS before_qty,
        before_row.version       AS before_version,
        upd.new_qty              AS after_qty,
        upd.new_version          AS after_version
      FROM before_row
      LEFT JOIN upd ON true
    `)) as unknown as { rows: Array<{
      before_qty: number | string | null;
      before_version: number | string | null;
      after_qty: number | string | null;
      after_version: number | string | null;
    }> };
    const row = restockResult.rows?.[0];
    if (row && row.after_qty != null) {
      try {
        await tx.execute(sql`
          INSERT INTO inventory_event
            (actor, sku, warehouse_id, delta, before_qty, after_qty, before_version, after_version, reason, reference, notes)
          VALUES
            (${performedBy}, ${sku}, ${warehouseId}, ${delta},
             ${Number(row.before_qty)}, ${Number(row.after_qty)},
             ${Number(row.before_version)}, ${Number(row.after_version)},
             ${"rma_return"}, ${`refund:${refundId}`}, NULL)
        `);
      } catch (logErr) {
        logger.error(TAG, "inventory_event insert failed (rma_return)", { sku, refundId, error: String(logErr) });
      }
    }
    return row ?? null;
  });
  // Hold `restockRow` tilgjengelig for nedstrøms-kode som logger
  // før/etter-tilstanden i en separat audit-tabell.
  void restockRow;

  const [adj] = await db.insert(stockAdjustments).values({
    warehouseId,
    sku,
    delta,
    reason: "rma_return",
    reference: `refund:${refundId}`,
    notes: null,
    performedBy,
  }).returning({ id: stockAdjustments.id });

  // Task #1883 — refund-restocking endret product_inventory ovenfor.
  // Bump storefront-list-cachen så fronten ser nye lager-tall innen
  // TTL-vinduet (samme mønster som inventory-service.restoreStockForOrder).
  invalidateStorefrontProductsCache();

  return adj.id;
}

// =====================================================================
// Express-registrering
// =====================================================================

export function registerRefundsAdminRoutes(app: Express): void {
  // -------------------------------------------------------------------
  // GET /api/admin/refunds — liste m/ filtre status, reason, frontId.
  // -------------------------------------------------------------------
  app.get("/api/admin/refunds", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureRefundsTables();

      const status = (req.query.status as string | undefined)?.split(",").filter(Boolean);
      const reason = (req.query.reason as string | undefined)?.split(",").filter(Boolean);
      const frontIdQ = req.query.frontId as string | undefined;
      // Task #1576 — filtrer på PSP-metode. `provider` matcher
      // payments.provider (vipps, klarna, stripe, …), mens `bnplMethod`
      // matcher metadata.bnplMethod (vipps_senere, klarna_pay_later,
      // klarna_pay_over_time, klarna_pay_now). Begge er CSV-lister og
      // kombineres med OR — en refusjon vises hvis seneste betaling
      // treffer minst én av de valgte verdiene.
      const providerFilter = (req.query.provider as string | undefined)?.split(",").filter(Boolean);
      const bnplMethodFilter = (req.query.bnplMethod as string | undefined)?.split(",").filter(Boolean);
      const limit = Math.min(parseInt((req.query.limit as string) ?? "200", 10), 500);

      const conds = frontIsolationConds(req);
      if (status && status.length > 0) conds.push(inArray(refunds.status, status));
      if (reason && reason.length > 0) conds.push(inArray(refunds.reason, reason));
      if (frontIdQ) conds.push(eq(refunds.frontId, frontIdQ));

      // Task #1576 — PSP-metode-filteret må gjelde *før* limit, ellers
      // mister vi treff når matchende refusjoner faller utenfor de
      // første N usorterte radene. Vi finner derfor matchende
      // orderIds via en DISTINCT ON-spørring som plukker seneste
      // betaling pr. ordre (samme semantikk som enrichment-loopen
      // lenger ned), filtrerer på provider/bnplMethod, og legger inn
      // resultat-settet som en `IN`-clause på refunds.orderId.
      const methodFilterActive =
        (providerFilter && providerFilter.length > 0) ||
        (bnplMethodFilter && bnplMethodFilter.length > 0);
      if (methodFilterActive) {
        try {
          const providersSql = providerFilter && providerFilter.length > 0
            ? sql`${sql.join(providerFilter.map((v) => sql`${v}`), sql`, `)}`
            : null;
          const bnplSql = bnplMethodFilter && bnplMethodFilter.length > 0
            ? sql`${sql.join(bnplMethodFilter.map((v) => sql`${v}`), sql`, `)}`
            : null;
          // Bygg WHERE: provider IN (...) OR bnplMethod IN (...).
          const whereParts: ReturnType<typeof sql>[] = [];
          if (providersSql) whereParts.push(sql`provider IN (${providersSql})`);
          if (bnplSql) whereParts.push(sql`(metadata->>'bnplMethod') IN (${bnplSql})`);
          const whereSql = whereParts.length === 1
            ? whereParts[0]
            : sql`(${whereParts[0]}) OR (${whereParts[1]})`;
          const matchedRows = (await db.execute(sql`
            SELECT order_id FROM (
              SELECT DISTINCT ON (order_id)
                order_id, provider, metadata
              FROM payments
              WHERE order_id IS NOT NULL
              ORDER BY order_id, created_at DESC
            ) latest
            WHERE ${whereSql}
          `)).rows as Array<{ order_id: string | null }>;
          const matchedIds = matchedRows
            .map((r) => r.order_id)
            .filter((x): x is string => !!x);
          if (matchedIds.length === 0) {
            res.json({ refunds: [] });
            return;
          }
          conds.push(inArray(refunds.orderId, matchedIds));
        } catch (err: unknown) {
          logger.error(TAG, "method filter resolution failed", { error: String(err) });
          res.status(500).json({ error: String(err) });
          return;
        }
      }

      const rows = await db
        .select({
          refund: refunds,
          order: orders,
          customer: customers,
          front: fronts,
        })
        .from(refunds)
        .leftJoin(orders, eq(orders.id, refunds.orderId))
        .leftJoin(customers, eq(customers.id, refunds.customerId))
        .leftJoin(fronts, eq(fronts.id, refunds.frontId))
        .where(conds.length > 0 ? and(...conds) : undefined)
        .orderBy(desc(refunds.createdAt))
        .limit(limit);

      // Task #1366 — beriker hver refusjon med PSP-metode (provider +
      // bnplMethod). Lar UI-et skille Vipps Senere fra vanlig Vipps og
      // fra Klarna-variantene. Henter siste betaling pr. ordre, sortert
      // på createdAt så seneste forsøk vinner ved retries.
      const orderIds = Array.from(
        new Set(rows.map((r) => r.refund.orderId).filter((x): x is string => !!x)),
      );
      const paymentByOrder = new Map<string, { provider: string; bnplMethod: string | null }>();
      if (orderIds.length > 0) {
        try {
          const payRows = await db
            .select({
              orderId: payments.orderId,
              provider: payments.provider,
              metadata: payments.metadata,
              createdAt: payments.createdAt,
            })
            .from(payments)
            .where(inArray(payments.orderId, orderIds))
            .orderBy(desc(payments.createdAt));
          for (const p of payRows) {
            if (!p.orderId || paymentByOrder.has(p.orderId)) continue;
            const md = (p.metadata ?? {}) as Record<string, unknown>;
            const bnplMethodRaw = md?.bnplMethod;
            const bnplMethod = typeof bnplMethodRaw === "string" ? bnplMethodRaw : null;
            paymentByOrder.set(p.orderId, { provider: p.provider, bnplMethod });
          }
        } catch (err: unknown) {
          logger.warn(TAG, "payment enrichment failed", { error: String(err) });
        }
      }

      const enriched = rows.map((r) => ({
        ...r,
        payment: r.refund.orderId ? paymentByOrder.get(r.refund.orderId) ?? null : null,
      }));

      // Task #1576 — selve metode-filtreringen er allerede gjort i
      // hovedspørringen via inArray(refunds.orderId, matchedIds), så
      // her trenger vi bare å returnere det berikede settet.
      res.json({ refunds: enriched });
    } catch (err: unknown) {
      logger.error(TAG, "list failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // -------------------------------------------------------------------
  // GET /api/admin/refunds/stats — KPI-aggregat (count + sum per status).
  // -------------------------------------------------------------------
  app.get("/api/admin/refunds/stats", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureRefundsTables();

      const conds = frontIsolationConds(req);
      const where = conds.length > 0 ? and(...conds) : undefined;

      const totalRows = await db
        .select({
          status: refunds.status,
          reason: refunds.reason,
          count: sql<number>`count(*)::int`,
          sumOre: sql<number>`coalesce(sum(${refunds.amountOre}), 0)::bigint`,
        })
        .from(refunds)
        .where(where)
        .groupBy(refunds.status, refunds.reason);

      const byStatus: Record<string, { count: number; sumOre: number }> = {};
      const byReason: Record<string, { count: number; sumOre: number }> = {};
      let totalCount = 0;
      let totalOre = 0;
      for (const r of totalRows) {
        const c = Number(r.count);
        const s = Number(r.sumOre);
        totalCount += c;
        totalOre += s;
        byStatus[r.status] = byStatus[r.status] ?? { count: 0, sumOre: 0 };
        byStatus[r.status].count += c;
        byStatus[r.status].sumOre += s;
        byReason[r.reason] = byReason[r.reason] ?? { count: 0, sumOre: 0 };
        byReason[r.reason].count += c;
        byReason[r.reason].sumOre += s;
      }

      res.json({ totalCount, totalOre, byStatus, byReason });
    } catch (err: unknown) {
      logger.error(TAG, "stats failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // -------------------------------------------------------------------
  // GET /api/admin/refunds/:id — detalj inkl. linjer + ordre + kunde.
  // -------------------------------------------------------------------
  app.get("/api/admin/refunds/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureRefundsTables();
      const [row] = await db.select().from(refunds).where(eq(refunds.id, req.params.id)).limit(1);
      if (!row) { res.status(404).json({ error: "not found" }); return; }
      if (!userCanAccessFront(req, row.frontId ?? null)) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }
      const [order] = await db.select().from(orders).where(eq(orders.id, row.orderId)).limit(1);
      const customer = row.customerId
        ? (await db.select().from(customers).where(eq(customers.id, row.customerId)).limit(1))[0] ?? null
        : null;
      const lines = await db.select().from(refundLineItems).where(eq(refundLineItems.refundId, row.id));
      res.json({ refund: row, order, customer, lines });
    } catch (err: unknown) {
      logger.error(TAG, "detail failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // -------------------------------------------------------------------
  // POST /api/admin/refunds — opprett refusjon (full eller partial).
  // -------------------------------------------------------------------
  const createSchema = z.object({
    orderId: z.string().min(1),
    type: z.enum(REFUND_TYPES).default("full"),
    amountOre: z.number().int().min(0).optional(),
    reason: z.enum(REFUND_REASONS).default("other"),
    reasonText: z.string().max(2000).nullish(),
    adminNote: z.string().max(2000).nullish(),
    lines: z.array(z.object({
      orderItemId: z.string().min(1),
      quantity: z.number().int().positive(),
      warehouseId: z.string().nullish(),
    })).optional(),
  });

  app.post("/api/admin/refunds", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureRefundsTables();
      await ensureReturnInspectionTables();

      // Task #2005 (RR-3) — Idempotency-Key er obligatorisk for å hindre
      // dobbel PSP-refund ved retry/dobbeltklikk. Cacher (key, endpoint,
      // request_hash) → respons i 24t (konfigurerbart).
      const idemKey = (req.headers["idempotency-key"] as string | undefined)?.trim();
      if (!idemKey) {
        res.status(400).json({ error: "missing_idempotency_key", message: "Idempotency-Key header er påkrevd" });
        return;
      }
      const endpoint = "POST /api/admin/refunds";
      const requestHash = crypto
        .createHash("sha256")
        .update(JSON.stringify(req.body ?? {}))
        .digest("hex");

      // Sjekk cache — returner samme respons hvis ikke utløpt.
      try {
        const [cached] = await db
          .select()
          .from(refundIdempotencyKeys)
          .where(
            and(
              eq(refundIdempotencyKeys.idempotencyKey, idemKey),
              eq(refundIdempotencyKeys.endpoint, endpoint),
            ),
          )
          .limit(1);
        if (cached) {
          if (cached.expiresAt.getTime() < Date.now()) {
            await db
              .delete(refundIdempotencyKeys)
              .where(eq(refundIdempotencyKeys.id, cached.id));
          } else if (cached.requestHash !== requestHash) {
            res.status(409).json({
              error: "idempotency_key_conflict",
              message: "Idempotency-Key gjenbrukt med ulik request-payload",
            });
            return;
          } else {
            res.status(cached.responseStatus).json(cached.responseBody);
            return;
          }
        }
      } catch (err: unknown) {
        logger.warn(TAG, "idempotency cache read failed", { error: String(err) });
      }

      const parsed = createSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig request", details: parsed.error.format() });
        return;
      }
      const data = parsed.data;

      const [order] = await db.select().from(orders).where(eq(orders.id, data.orderId)).limit(1);
      if (!order) { res.status(404).json({ error: "Ordre finnes ikke" }); return; }
      if (!userCanAccessFront(req, order.frontId ?? null)) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }

      // Task #2005 (RR-3) — Hard-gate: krever en `return_inspection`-rad
      // med `calculated_refund_ore` for ordren. Returnerer 409 ellers.
      // Unntak: refusjons-årsaker som IKKE krever fysisk retur (duplicate,
      // fraudulent, late_delivery uten retur) kan bypasses ved å sende
      // `bypassInspection: true` i body — krever at admin har explicit
      // begrunnelse i adminNote/reasonText.
      const bypassInspection =
        req.body?.bypassInspection === true &&
        (data.reason === "duplicate" || data.reason === "fraudulent" || data.reason === "late_delivery");
      if (!bypassInspection) {
        const inspection = await findReadyInspectionForOrder(data.orderId);
        if (!inspection) {
          res.status(409).json({
            error: "inspection_required",
            message:
              "Refusjon kan ikke kreditteres uten gjennomført tilstandskontroll. Registrer inspeksjonen under Retur → Inspeksjon først.",
          });
          return;
        }
        if (inspection.status === "disputed") {
          res.status(409).json({
            error: "inspection_disputed",
            message: "Inspeksjonen er markert som tvist (skadet retur). Løs tvisten før refund.",
          });
          return;
        }
        if (inspection.calculatedRefundOre <= 0 && data.reason !== "damaged") {
          res.status(409).json({
            error: "inspection_calculated_refund_zero",
            message: "Tilstandskontrollen beregnet 0 i refund. Bruk overstyring kun ved behov.",
          });
          return;
        }
        // Lagre referanse til inspeksjonen i request-objektet for senere bruk.
        (req as Request & { _rr3Inspection?: typeof inspection })._rr3Inspection = inspection;
      }

      // Beregn beløp:
      //  - full uten amountOre  -> hele ordrens orderValue (i øre).
      //  - partial uten lines    -> 400.
      //  - partial m/ lines      -> sum av (quantity * unitPrice) per linje.
      let amountOre = data.amountOre ?? 0;
      let lineRows: Array<{
        orderItemId: string;
        sku: string | null;
        productName: string;
        quantity: number;
        unitPriceOre: number;
        lineAmountOre: number;
        warehouseId: string | null;
      }> = [];

      if (data.type === "partial") {
        if (!data.lines || data.lines.length === 0) {
          res.status(400).json({ error: "Partial refund krever minst én linje" });
          return;
        }
        const itemIds = data.lines.map((l) => l.orderItemId);
        const items = await db.select().from(orderItems).where(inArray(orderItems.id, itemIds));
        const itemMap = new Map(items.map((i) => [i.id, i]));
        for (const l of data.lines) {
          const it = itemMap.get(l.orderItemId);
          if (!it) {
            res.status(400).json({ error: `order_item ${l.orderItemId} ikke funnet` });
            return;
          }
          if (it.orderId !== data.orderId) {
            res.status(400).json({ error: `order_item ${l.orderItemId} tilhører ikke ordre ${data.orderId}` });
            return;
          }
          if (l.quantity > it.quantity) {
            res.status(400).json({ error: `Kan ikke returnere ${l.quantity} av ${it.productName} (kun ${it.quantity} kjøpt)` });
            return;
          }
          const lineAmount = (it.unitPrice ?? 0) * l.quantity;
          lineRows.push({
            orderItemId: it.id,
            sku: it.sku,
            productName: it.productName,
            quantity: l.quantity,
            unitPriceOre: it.unitPrice ?? 0,
            lineAmountOre: lineAmount,
            warehouseId: l.warehouseId ?? null,
          });
        }
        if (!data.amountOre) {
          amountOre = lineRows.reduce((s, l) => s + l.lineAmountOre, 0);
        }
      } else if (data.type === "full") {
        if (!data.amountOre) {
          // orders.orderValue er allerede i øre i denne kodebasen.
          amountOre = Number(order.orderValue ?? 0);
        }
      }

      const adminUser = adminUserName(req);
      const inspectionRef = (req as Request & { _rr3Inspection?: { id: string; calculatedRefundOre: number; conditionCode: string } })._rr3Inspection ?? null;

      // Task #2005 (RR-3) — wrap insert + line-items + idempotency-cache
      // i én transaksjon så vi ikke får orphaned refunds hvis cache-skrivingen feiler.
      const ttlHours = (await getReturnPolicy()).refundIdempotencyTtlHours;
      const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

      const created = await db.transaction(async (tx) => {
        const [r] = await tx.insert(refunds).values({
          orderId: data.orderId,
          frontId: order.frontId ?? null,
          customerId: order.customerId ?? null,
          type: data.type,
          amountOre,
          currency: "NOK",
          reason: data.reason,
          reasonText: data.reasonText ?? null,
          status: "open",
          createdBy: adminUser,
          adminNote: data.adminNote ?? null,
        }).returning();

        if (lineRows.length > 0) {
          await tx.insert(refundLineItems).values(
            lineRows.map((l) => ({
              refundId: r.id,
              orderItemId: l.orderItemId,
              sku: l.sku,
              productName: l.productName,
              quantity: l.quantity,
              unitPriceOre: l.unitPriceOre,
              lineAmountOre: l.lineAmountOre,
              warehouseId: l.warehouseId,
            })),
          );
        }

        // RR-3: skriv idempotency-recorden FØRST i tx så en parallell
        // request på samme key kolliderer på UNIQUE-indeksen og kastes
        // ut før vi rekker å lage en duplikat-refund. onConflictDoNothing
        // gjør at vi heller fortsetter med kollisjonen og lar concurrency-
        // sjekken under fange opp.
        const [idemRow] = await tx
          .insert(refundIdempotencyKeys)
          .values({
            idempotencyKey: idemKey,
            endpoint,
            requestHash,
            responseStatus: 201,
            responseBody: {} as Record<string, unknown>,
            createdBy: adminUser,
            expiresAt,
          })
          .onConflictDoNothing({
            target: [refundIdempotencyKeys.idempotencyKey, refundIdempotencyKeys.endpoint],
          })
          .returning();
        if (!idemRow) {
          // Annen request stjal nøkkelen mens vi var i tx — abort.
          throw new IdempotencyRaceError();
        }
        // Oppdater body med faktisk refund-id når den finnes.
        await tx
          .update(refundIdempotencyKeys)
          .set({ responseBody: { refund: r, inspectionId: inspectionRef?.id ?? null } })
          .where(eq(refundIdempotencyKeys.id, idemRow.id));
        return r;
      });

      await logAudit(req, "refund.created", "refund", created.id, {
        orderId: data.orderId,
        type: data.type,
        amountOre,
        reason: data.reason,
        lineCount: lineRows.length,
        inspectionId: inspectionRef?.id ?? null,
        bypassInspection,
      });

      // Task #1861 — ordre-sentrert audit-spor: hver refusjon som
      // utstedes mot en ordre logges som `refund_issued` i
      // `order_events` slik at OrdreDetalj-tidslinjen viser hvem som
      // opprettet refusjonen, beløp i øre og hvilken type (full/partial).
      await logOrderEvent(req, {
        orderId: data.orderId,
        kind: "refund_issued",
        payload: {
          refundId: created.id,
          type: data.type,
          amountOre,
          currency: created.currency,
          reason: data.reason,
          lineCount: lineRows.length,
        },
      }).catch(() => undefined);

      res.status(201).json({ refund: created, inspectionId: inspectionRef?.id ?? null });
    } catch (err: unknown) {
      if (err instanceof IdempotencyRaceError) {
        // Annen samtidig request vant kappløpet — peker klienten
        // på cached respons. Sjekk en gang til om det nå finnes en
        // cached entry med matchende hash.
        try {
          const idemKey = (req.headers["idempotency-key"] as string | undefined)?.trim() ?? "";
          const endpoint = "POST /api/admin/refunds";
          const requestHash = crypto
            .createHash("sha256")
            .update(JSON.stringify(req.body ?? {}))
            .digest("hex");
          const [cached] = await db
            .select()
            .from(refundIdempotencyKeys)
            .where(
              and(
                eq(refundIdempotencyKeys.idempotencyKey, idemKey),
                eq(refundIdempotencyKeys.endpoint, endpoint),
              ),
            )
            .limit(1);
          if (cached && cached.requestHash === requestHash) {
            res.status(cached.responseStatus).json(cached.responseBody);
            return;
          }
        } catch {
          // ignore
        }
        res.status(409).json({ error: "idempotency_race", message: "Samtidig request — prøv igjen om et øyeblikk." });
        return;
      }
      logger.error(TAG, "create failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // -------------------------------------------------------------------
  // PATCH /api/admin/refunds/:id — approve / reject / receive&restock /
  // mark_done / set psp-ref.
  // -------------------------------------------------------------------
  const patchSchema = z.object({
    action: z.enum(["approve", "reject", "receive_restock", "mark_done", "set_psp_reference"]),
    rejectionReason: z.string().max(2000).optional(),
    adminNote: z.string().max(2000).optional(),
    pspRefundReference: z.string().max(200).optional(),
    // For receive_restock: hvilket warehouse varene legges tilbake på
    // dersom linjene ikke har det forhåndsutfylt.
    defaultWarehouseId: z.string().nullish(),
    // For receive_restock: hvis false, marker mottatt men ikke restock.
    restock: z.boolean().default(true),
  });

  app.patch("/api/admin/refunds/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureRefundsTables();
      // Kreves for restock-flyten — `stock_adjustments`/`stock_per_warehouse`
      // bygges av `ensureInventoryExtTables()` på fersk DB.
      await ensureInventoryExtTables();

      const parsed = patchSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig request", details: parsed.error.format() });
        return;
      }
      const data = parsed.data;

      const [row] = await db.select().from(refunds).where(eq(refunds.id, req.params.id)).limit(1);
      if (!row) { res.status(404).json({ error: "not found" }); return; }
      if (!userCanAccessFront(req, row.frontId ?? null)) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }

      const adminUser = adminUserName(req);
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (data.adminNote !== undefined) updates.adminNote = data.adminNote;

      if (data.action === "approve") {
        if (row.status !== "open") {
          res.status(409).json({ error: `Kan ikke godkjenne — status er '${row.status}'` });
          return;
        }
        updates.status = "approved";
        updates.approvedBy = adminUser;
        updates.approvedAt = new Date();
      } else if (data.action === "reject") {
        if (row.status !== "open" && row.status !== "approved") {
          res.status(409).json({ error: `Kan ikke avslå — status er '${row.status}'` });
          return;
        }
        updates.status = "rejected";
        updates.rejectedAt = new Date();
        updates.rejectionReason = data.rejectionReason ?? data.adminNote ?? null;
      } else if (data.action === "receive_restock") {
        if (row.status !== "approved" && row.status !== "open") {
          res.status(409).json({ error: `Kan ikke motta — status er '${row.status}'` });
          return;
        }
        updates.status = "received";
        updates.receivedAt = new Date();

        // Task #2005 (RR-3) — Restock SKAL kun skje når inspeksjonen sa
        // tilstanden er 'as_new'. For 'used'/'damaged'/'incomplete'
        // settes restocked=false uavhengig av request.
        let allowRestock = data.restock;
        try {
          const insp = await findReadyInspectionForOrder(row.orderId);
          if (insp && insp.conditionCode !== "as_new") {
            allowRestock = false;
          }
        } catch (err: unknown) {
          logger.warn(TAG, "inspection lookup failed for restock-gate", { refundId: row.id, error: String(err) });
        }
        updates.restocked = allowRestock;

        if (allowRestock) {
          // Hent linjer og tilbakefør én og én. Hvis linjen ikke har
          // warehouseId, fall tilbake til defaultWarehouseId, så til
          // første default-warehouse i systemet.
          const lines = await db.select().from(refundLineItems).where(eq(refundLineItems.refundId, row.id));
          let fallbackWh: string | null = data.defaultWarehouseId ?? null;
          if (!fallbackWh) {
            const [defWh] = await db.select({ id: warehouses.id }).from(warehouses).where(eq(warehouses.isDefault, true)).limit(1);
            fallbackWh = defWh?.id ?? null;
          }

          for (const line of lines) {
            if (!line.sku) continue; // ingen SKU → kan ikke tilbakeføre
            const wh = line.warehouseId ?? fallbackWh;
            try {
              const adjId = await restockLine({
                warehouseId: wh,
                sku: line.sku,
                quantity: line.quantity,
                refundId: row.id,
                performedBy: adminUser,
              });
              await db.update(refundLineItems)
                .set({ warehouseId: wh, stockAdjustmentId: adjId })
                .where(eq(refundLineItems.id, line.id));
            } catch (err: unknown) {
              logger.error(TAG, "restock line failed", {
                refundId: row.id,
                lineId: line.id,
                sku: line.sku,
                error: String(err),
              });
            }
          }
        }
      } else if (data.action === "mark_done") {
        if (row.status === "rejected") {
          res.status(409).json({ error: "Avslått refusjon kan ikke ferdigstilles" });
          return;
        }
        updates.status = "done";
        // Task #2006 (RR-4) — refund-saken er ferdig. Hvis den
        // tilhørende ordren er første-leverans i et abo OG flagget
        // pendingFirstDeliveryWithdrawal er satt → kanseller sub-en
        // umiddelbart. No-op ellers.
        try {
          const { cancelSubscriptionIfPendingFirstDeliveryWithdrawal } =
            await import("../services/return-first-delivery-cancel");
          await cancelSubscriptionIfPendingFirstDeliveryWithdrawal(row.orderId);
        } catch (err: unknown) {
          logger.warn(TAG, "first-delivery cancel failed", { refundId: row.id, error: String(err) });
        }
      } else if (data.action === "set_psp_reference") {
        if (!data.pspRefundReference) {
          res.status(400).json({ error: "pspRefundReference mangler" });
          return;
        }
        updates.pspRefundReference = data.pspRefundReference;
        updates.pspRefundedAt = new Date();
      }

      // Task #2005 (RR-3) — Side-effekter når PSP bekrefter refunden:
      // dekrement rabattkode-bruk, oppdater kundens totalRevenue, marker
      // inspeksjonen som ferdig. Wrap i transaksjon: alt eller ingenting.
      if (data.action === "set_psp_reference") {
        try {
          await db.transaction(async (tx) => {
            // Frigjør rabatt-kode-bruken så koden ikke "lekker" en bruk.
            await refundDiscountCodeUsesForOrder(row.orderId, "refunded", tx);
            // Trekk refund-beløp fra customer.total_revenue (lagret i øre).
            if (row.customerId) {
              await tx.execute(sql`
                UPDATE customers
                SET total_revenue = GREATEST(0, COALESCE(total_revenue, 0) - ${Number(row.amountOre ?? 0)})
                WHERE id = ${row.customerId}
              `);
            }
            // Marker inspeksjonen som ferdig-refundert.
            await tx
              .update(returnInspection)
              .set({ status: "ready_for_refund", updatedAt: new Date() })
              .where(eq(returnInspection.orderId, row.orderId));
          });
        } catch (err: unknown) {
          logger.error(TAG, "side-effects on set_psp_reference failed", { refundId: row.id, error: String(err) });
        }
      }

      const [updated] = await db.update(refunds).set(updates).where(eq(refunds.id, row.id)).returning();

      await logAudit(req, `refund.${data.action}`, "refund", row.id, {
        previousStatus: row.status,
        newStatus: updated.status,
        rejectionReason: data.rejectionReason,
        pspRefundReference: data.pspRefundReference,
        restock: data.action === "receive_restock" ? data.restock : undefined,
      });

      // Task #1861 — ordre-tidslinje: hver refusjons-status-overgang
      // (approve/reject/receive_restock/mark_done/set_psp_reference)
      // logges som `status_changed` mot ordren slik at admin-er ser når
      // og av hvem en refusjon ble godkjent, mottatt eller avsluttet.
      // Vi logger kun når status faktisk endret seg (set_psp_reference
      // beholder samme status, men er fortsatt en sensitive mutasjon
      // og logges også for sporbarhet).
      if (row.status !== updated.status || data.action === "set_psp_reference") {
        await logOrderEvent(req, {
          orderId: updated.orderId,
          kind: "status_changed",
          payload: {
            entity: "refund",
            refundId: row.id,
            action: data.action,
            previousStatus: row.status,
            newStatus: updated.status,
            pspRefundReference: data.pspRefundReference,
            restock: data.action === "receive_restock" ? data.restock : undefined,
            rejectionReason: data.action === "reject" ? (data.rejectionReason ?? null) : undefined,
          },
        }).catch(() => undefined);
      }

      // -----------------------------------------------------------------
      // Task #1093 — kunde-varsel per action. Speiler mønsteret fra
      // `withdrawals-admin.ts`: vi mapper hver action til en mal-kind,
      // formatterer beløpet i ordrens displayCurrency via
      // `buildSingleAmountVar` og overlater idempotens + per-front-mal-
      // arv til `EmailDispatcher`. Feil i e-post-sendingen skal aldri
      // velte selve PATCH-en — vi logger og fortsetter.
      // -----------------------------------------------------------------
      let emailKind: "refund_approved" | "refund_rejected" | "refund_received" | "refund_receipt" | null = null;
      if (data.action === "approve") emailKind = "refund_approved";
      else if (data.action === "reject") emailKind = "refund_rejected";
      else if (data.action === "receive_restock") emailKind = "refund_received";
      else if (data.action === "mark_done") emailKind = "refund_receipt";

      if (emailKind) {
        try {
          const [order] = await db.select().from(orders).where(eq(orders.id, updated.orderId)).limit(1);
          const baseCcy = order?.currency ?? updated.currency ?? "NOK";
          const displayCcy = order?.displayCurrency ?? null;
          const displayLocale = order?.displayLocale ?? "nb-NO";
          const amountMinor = Number(updated.amountOre ?? 0);
          const refundAmountPlain = (amountMinor / 100).toLocaleString("nb-NO", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          });
          let refundAmountFormatted = `kr ${refundAmountPlain}`;
          try {
            refundAmountFormatted = await buildSingleAmountVar({
              amountMinor,
              orderCurrency: baseCcy,
              displayCurrency: displayCcy,
              locale: displayLocale,
            });
          } catch (err: unknown) {
            logger.warn(TAG, "refundAmountFormatted build failed", { refundId: row.id, error: String(err) });
          }

          const variables: Record<string, string> = {
            refundAmount: refundAmountPlain,
            refundAmountFormatted,
            refundReference: updated.pspRefundReference ?? "",
          };
          if (emailKind === "refund_rejected") {
            variables.rejectionReason =
              data.rejectionReason
              ?? data.adminNote
              ?? updated.rejectionReason
              ?? "Saken oppfyller ikke vilkårene for refusjon.";
          }

          // Task #1619 — for refusjons-kvitteringen (mark_done) bygger vi
          // linje-for-linje + total i begge valutaer ("kr 698 ≈ €60,72")
          // og legger ved en PDF-kvittering. Bruker samme rateId
          // (`kursPaaOrdreDato`) som ordre-detalj-drawer-en og refusjons-
          // modalen — dvs. kursen som var aktiv på orders.created_at.
          // For andre kinds (approve/reject/received) holder vi den
          // eksisterende enkle `refundAmountFormatted`-variabelen.
          const attachments: EmailAttachment[] = [];
          if (emailKind === "refund_receipt") {
            let rateAtOrderDate: number | null = null;
            const baseUpper = baseCcy.toUpperCase();
            const displayUpper = (displayCcy ?? "").toUpperCase();
            if (
              order?.createdAt &&
              displayCcy &&
              baseUpper &&
              baseUpper !== displayUpper
            ) {
              try {
                const orderDateStr = order.createdAt.toISOString().slice(0, 10);
                const rateRow = await getRateAtDate(baseUpper, displayUpper, orderDateStr);
                if (rateRow) {
                  const n = Number(rateRow.rate);
                  if (Number.isFinite(n) && n > 0) rateAtOrderDate = n;
                }
              } catch (err: unknown) {
                logger.warn(TAG, "rateAtOrderDate lookup failed", { refundId: row.id, error: String(err) });
              }
            }

            const dbLines = await db.select().from(refundLineItems).where(eq(refundLineItems.refundId, row.id));
            const receiptInput: RefundReceiptInput = {
              orderNumber: order?.wooOrderId ?? updated.orderId,
              refundReference: updated.pspRefundReference ?? null,
              lines: dbLines.map((l) => ({
                productName: l.productName,
                quantity: l.quantity,
                lineAmountOre: Number(l.lineAmountOre ?? 0),
              })),
              totalAmountOre: amountMinor,
              baseCurrency: baseUpper || "NOK",
              displayCurrency: displayCcy,
              rateAtOrderDate,
              locale: displayLocale,
            };

            variables.refundBreakdownHtml = buildRefundBreakdownHtml(receiptInput);

            try {
              const pdfBuffer = await generateRefundReceiptPdf({
                ...receiptInput,
                customerName: order?.customerName ?? null,
                orderDate: order?.createdAt ?? null,
              });
              const safeOrderRef = (order?.wooOrderId ?? updated.orderId).toString().replace(/[^a-zA-Z0-9_-]/g, "_");
              attachments.push({
                kind: "other",
                pdf: pdfBuffer,
                filename: `refusjons-kvittering-${safeOrderRef}.pdf`,
                metadata: { refundId: updated.id },
              });
            } catch (err: unknown) {
              logger.warn(TAG, "refund receipt PDF generation failed", { refundId: row.id, error: String(err) });
            }
          } else {
            // For andre kinds: la malen rendre tom streng dersom den
            // refererer variabelen (default-malen til refund_receipt
            // gjør det, men en admin kan ha kopiert den til andre kinds).
            variables.refundBreakdownHtml = "";
          }

          await sendOrderEmail({
            kind: emailKind,
            orderId: updated.orderId,
            variables,
            attachments: attachments.length > 0 ? attachments : undefined,
          });
        } catch (err: unknown) {
          logger.error(TAG, `${emailKind} email failed`, { refundId: row.id, error: String(err) });
        }
      }

      res.json({ refund: updated });
    } catch (err: unknown) {
      logger.error(TAG, "patch failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });
}
