// Task #2005 (RR-3) — Admin-API for tilstandskontroll (return_inspection)
// og return_policies-CRUD. Hard-gater PSP-refund: POST /api/admin/refunds
// avviser med 409 hvis det ikke finnes en `return_inspection` med
// `calculatedRefundOre` for ordren.
//
// Endepunkter:
//   GET    /api/admin/return-inspection            — kø: ankomne returer
//   GET    /api/admin/return-inspection/:id        — detalj for én sak
//   POST   /api/admin/return-inspection/preview    — beregn refund (preview)
//   POST   /api/admin/return-inspection            — opprett/oppdater inspeksjon
//                                                     (idempotent på withdrawalRequestId)
//   POST   /api/admin/return-inspection/:id/finalize — sett 'ready_for_refund'
//   GET    /api/admin/return-policies              — liste regler
//   PUT    /api/admin/return-policies              — upsert regel
//   DELETE /api/admin/return-policies/:id          — deaktiver regel
//   GET    /api/admin/return-policy/settings       — hent system-policy
//   PATCH  /api/admin/return-policy/settings       — oppdater system-policy

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { eq, sql, and, inArray, desc } from "drizzle-orm";
import {
  returnInspection,
  returnPolicies,
  withdrawalRequests,
  orders,
  customers,
} from "@shared/schema";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { logAudit } from "../audit";
import { ensureReturnInspectionTables } from "../services/return-inspection-ensure";
import { ensureReturnFundament } from "../services/return-fraud-ensure";
import {
  calculateRefundForInspection,
  resolveBaseAmountForRequest,
  type ConditionCode,
} from "../services/return-inspection-service";
import {
  getReturnPolicy,
  updateReturnPolicy,
  returnPolicyInputSchema,
} from "../services/return-policy";

const TAG = "ReturnInspectionAdmin";

const CONDITION_CODES = ["as_new", "used", "damaged", "incomplete"] as const;

function adminUserName(req: Request): string {
  const u = (req as Request & { user?: { username?: string; email?: string } }).user;
  return u?.username ?? u?.email ?? req.session?.userId ?? "admin";
}

export function registerReturnInspectionRoutes(app: Express): void {
  // -------------------------------------------------------------------
  // GET /api/admin/return-inspection — kø (returer som har ankommet
  // lager: status='received'/'in_transit' i withdrawal_requests, eller
  // som har en eksisterende inspeksjon i 'received_inspecting').
  // -------------------------------------------------------------------
  app.get("/api/admin/return-inspection", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureReturnFundament();
      await ensureReturnInspectionTables();

      const onlyOpen = (req.query.onlyOpen as string | undefined) !== "false";

      const rows = await db
        .select({
          request: withdrawalRequests,
          order: orders,
          customer: customers,
        })
        .from(withdrawalRequests)
        .leftJoin(orders, eq(orders.id, withdrawalRequests.orderId))
        .leftJoin(customers, eq(customers.id, withdrawalRequests.customerId))
        // RR-3: kun returer som faktisk har ankommet lager kvalifiserer
        // for inspeksjon. 'approved'/'in_transit' er enda ikke fysisk
        // mottatt — vi nekter inspeksjon på disse for å hindre at lager
        // ferdigstiller en sak før varen er sjekket inn.
        .where(eq(withdrawalRequests.status, "received"))
        .orderBy(desc(withdrawalRequests.receivedAt))
        .limit(200);

      const requestIds = rows.map((r) => r.request.id);
      const inspections =
        requestIds.length > 0
          ? await db
              .select()
              .from(returnInspection)
              .where(inArray(returnInspection.withdrawalRequestId, requestIds))
          : [];
      const insMap = new Map(inspections.map((i) => [i.withdrawalRequestId, i]));

      const enriched = rows
        .map((r) => ({
          ...r,
          inspection: insMap.get(r.request.id) ?? null,
        }))
        .filter((r) =>
          onlyOpen
            ? !r.inspection || r.inspection.status !== "ready_for_refund"
            : true,
        );

      res.json({ items: enriched });
    } catch (err: unknown) {
      logger.error(TAG, "list failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // -------------------------------------------------------------------
  // GET /api/admin/return-inspection/:id — detalj.
  // -------------------------------------------------------------------
  app.get("/api/admin/return-inspection/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureReturnInspectionTables();
      const [insp] = await db
        .select()
        .from(returnInspection)
        .where(eq(returnInspection.id, req.params.id))
        .limit(1);
      if (!insp) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      const [request] = await db
        .select()
        .from(withdrawalRequests)
        .where(eq(withdrawalRequests.id, insp.withdrawalRequestId))
        .limit(1);
      const [order] = request
        ? await db.select().from(orders).where(eq(orders.id, request.orderId)).limit(1)
        : [];
      res.json({ inspection: insp, request: request ?? null, order: order ?? null });
    } catch (err: unknown) {
      logger.error(TAG, "detail failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // -------------------------------------------------------------------
  // POST /api/admin/return-inspection/preview — beregn refund uten å
  // lagre. Brukes av inspector-skjermen for live-preview.
  // -------------------------------------------------------------------
  const previewSchema = z.object({
    withdrawalRequestId: z.string().min(1),
    conditionCode: z.enum(CONDITION_CODES),
    productCategory: z.string().nullish(),
    manualRestockingFeeOre: z.number().int().min(0).nullish(),
  });

  app.post("/api/admin/return-inspection/preview", requireAdmin, async (req: Request, res: Response) => {
    try {
      const parsed = previewSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "invalid", details: parsed.error.format() });
        return;
      }
      const base = await resolveBaseAmountForRequest(parsed.data.withdrawalRequestId);
      if (!base) {
        res.status(404).json({ error: "withdrawal_request_not_found" });
        return;
      }
      const calc = await calculateRefundForInspection({
        baseAmountOre: base.baseAmountOre,
        orderTotalOre: base.orderTotalOre,
        conditionCode: parsed.data.conditionCode as ConditionCode,
        productCategory: parsed.data.productCategory ?? null,
        manualRestockingFeeOre: parsed.data.manualRestockingFeeOre ?? null,
      });
      res.json({ preview: calc, orderId: base.orderId });
    } catch (err: unknown) {
      logger.error(TAG, "preview failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // -------------------------------------------------------------------
  // POST /api/admin/return-inspection — opprett/oppdater inspeksjon.
  // Idempotent på withdrawalRequestId (UNIQUE-index).
  // -------------------------------------------------------------------
  const upsertSchema = z.object({
    withdrawalRequestId: z.string().min(1),
    conditionCode: z.enum(CONDITION_CODES),
    photos: z.array(z.string().min(1)).max(20).optional(),
    notes: z.string().max(4000).nullish(),
    productCategory: z.string().nullish(),
    manualRestockingFeeOre: z.number().int().min(0).nullish(),
    finalize: z.boolean().default(false),
  });

  app.post("/api/admin/return-inspection", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureReturnFundament();
      await ensureReturnInspectionTables();
      const parsed = upsertSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "invalid", details: parsed.error.format() });
        return;
      }
      const data = parsed.data;
      const base = await resolveBaseAmountForRequest(data.withdrawalRequestId);
      if (!base) {
        res.status(404).json({ error: "withdrawal_request_not_found" });
        return;
      }

      // RR-3: precondition — returen MÅ være registrert som mottatt på
      // lager før vi tillater inspeksjon. Hindrer at lager ferdigstiller
      // en sak basert på bilder før varen faktisk er sjekket inn.
      const [reqRow] = await db
        .select({ status: withdrawalRequests.status })
        .from(withdrawalRequests)
        .where(eq(withdrawalRequests.id, data.withdrawalRequestId))
        .limit(1);
      if (!reqRow || reqRow.status !== "received") {
        res.status(409).json({
          error: "return_not_received",
          message: "Returen er ikke registrert som mottatt på lager. Marker den som mottatt før inspeksjon.",
        });
        return;
      }

      const calc = await calculateRefundForInspection({
        baseAmountOre: base.baseAmountOre,
        orderTotalOre: base.orderTotalOre,
        conditionCode: data.conditionCode as ConditionCode,
        productCategory: data.productCategory ?? null,
        manualRestockingFeeOre: data.manualRestockingFeeOre ?? null,
      });

      const inspector = adminUserName(req);
      const photoEntries = (data.photos ?? []).map((url) => ({
        url,
        uploadedAt: new Date().toISOString(),
      }));

      const status = data.finalize
        ? data.conditionCode === "damaged"
          ? "disputed"
          : "ready_for_refund"
        : "received_inspecting";

      // Idempotent upsert via UNIQUE(withdrawal_request_id).
      const [row] = await db
        .insert(returnInspection)
        .values({
          withdrawalRequestId: data.withdrawalRequestId,
          orderId: base.orderId,
          conditionCode: data.conditionCode,
          inspectorId: inspector,
          photos: photoEntries,
          notes: data.notes ?? null,
          restockingFeeOre: calc.restockingFeeOre,
          calculatedRefundOre: calc.calculatedRefundOre,
          returnShippingDeductionOre: calc.returnShippingDeductionOre,
          status,
          inspectedAt: data.finalize ? new Date() : null,
          policySnapshot: calc.appliedPolicy,
        })
        .onConflictDoUpdate({
          target: returnInspection.withdrawalRequestId,
          set: {
            conditionCode: data.conditionCode,
            inspectorId: inspector,
            photos: photoEntries,
            notes: data.notes ?? null,
            restockingFeeOre: calc.restockingFeeOre,
            calculatedRefundOre: calc.calculatedRefundOre,
            returnShippingDeductionOre: calc.returnShippingDeductionOre,
            status,
            inspectedAt: data.finalize ? new Date() : sql`return_inspection.inspected_at`,
            policySnapshot: calc.appliedPolicy,
            updatedAt: new Date(),
          },
        })
        .returning();

      // Ved 'damaged' + finalize: opprett support-tråd for manuell tvist.
      if (data.finalize && data.conditionCode === "damaged" && !row.disputeThreadId) {
        try {
          const result = (await db.execute<{ id: string }>(sql`
            INSERT INTO support_threads (front_id, customer_id, channel, subject, status, priority, sla_category, metadata)
            SELECT
              wr.front_id,
              wr.customer_id,
              'rma',
              ${`Tvist: skadet retur for ordre ${base.orderId}`},
              'open',
              'high',
              'refusjon',
              jsonb_build_object('source', 'return_inspection', 'inspectionId', ${row.id}, 'orderId', ${base.orderId})
            FROM withdrawal_requests wr
            WHERE wr.id = ${data.withdrawalRequestId}
            RETURNING id
          `)) as unknown as { rows: Array<{ id: string }> };
          const threadId = result.rows?.[0]?.id;
          if (threadId) {
            await db
              .update(returnInspection)
              .set({ disputeThreadId: threadId, updatedAt: new Date() })
              .where(eq(returnInspection.id, row.id));
            row.disputeThreadId = threadId;
          }
        } catch (err: unknown) {
          logger.warn(TAG, "support thread creation failed", { inspectionId: row.id, error: String(err) });
        }
      }

      await logAudit(req, "return_inspection.upsert", "return_inspection", row.id, {
        withdrawalRequestId: data.withdrawalRequestId,
        conditionCode: data.conditionCode,
        calculatedRefundOre: calc.calculatedRefundOre,
        finalized: data.finalize,
        status,
      });

      res.status(201).json({ inspection: row, calculation: calc });
    } catch (err: unknown) {
      logger.error(TAG, "upsert failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // -------------------------------------------------------------------
  // POST /api/admin/return-inspection/:id/finalize — flagg som klar
  // for refund (eller disputed for damaged).
  // -------------------------------------------------------------------
  app.post("/api/admin/return-inspection/:id/finalize", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureReturnInspectionTables();
      const [insp] = await db
        .select()
        .from(returnInspection)
        .where(eq(returnInspection.id, req.params.id))
        .limit(1);
      if (!insp) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      const status = insp.conditionCode === "damaged" ? "disputed" : "ready_for_refund";
      const [updated] = await db
        .update(returnInspection)
        .set({ status, inspectedAt: new Date(), updatedAt: new Date() })
        .where(eq(returnInspection.id, insp.id))
        .returning();
      await logAudit(req, "return_inspection.finalize", "return_inspection", insp.id, {
        previousStatus: insp.status,
        newStatus: status,
      });
      res.json({ inspection: updated });
    } catch (err: unknown) {
      logger.error(TAG, "finalize failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // -------------------------------------------------------------------
  // GET /api/admin/return-policies — list policy-rader.
  // -------------------------------------------------------------------
  app.get("/api/admin/return-policies", requireAdmin, async (_req: Request, res: Response) => {
    try {
      await ensureReturnInspectionTables();
      const rows = await db
        .select()
        .from(returnPolicies)
        .orderBy(returnPolicies.conditionCode, returnPolicies.productCategory);
      res.json({ policies: rows });
    } catch (err: unknown) {
      logger.error(TAG, "policies list failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // -------------------------------------------------------------------
  // PUT /api/admin/return-policies — upsert regel
  // (på (conditionCode, productCategory)).
  // -------------------------------------------------------------------
  const policyUpsertSchema = z.object({
    conditionCode: z.enum(CONDITION_CODES),
    productCategory: z.string().nullish(),
    restockingFeePct: z.number().int().min(0).max(100),
    refundPct: z.number().int().min(0).max(100),
    active: z.boolean().default(true),
  });

  app.put("/api/admin/return-policies", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureReturnInspectionTables();
      const parsed = policyUpsertSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "invalid", details: parsed.error.format() });
        return;
      }
      const data = parsed.data;
      const updatedBy = adminUserName(req);

      // Manuell upsert via raw SQL for å håndtere COALESCE-unique-index.
      const result = (await db.execute<{ id: string }>(sql`
        INSERT INTO return_policies
          (condition_code, product_category, restocking_fee_pct, refund_pct, active, updated_by, updated_at)
        VALUES
          (${data.conditionCode}, ${data.productCategory ?? null}, ${data.restockingFeePct}, ${data.refundPct}, ${data.active}, ${updatedBy}, NOW())
        ON CONFLICT (condition_code, COALESCE(product_category, '__default__'))
        DO UPDATE SET
          restocking_fee_pct = EXCLUDED.restocking_fee_pct,
          refund_pct         = EXCLUDED.refund_pct,
          active             = EXCLUDED.active,
          updated_by         = EXCLUDED.updated_by,
          updated_at         = NOW()
        RETURNING id
      `)) as unknown as { rows: Array<{ id: string }> };

      await logAudit(req, "return_policy.upsert", "return_policy", result.rows?.[0]?.id ?? "?", data);
      res.json({ ok: true, id: result.rows?.[0]?.id ?? null });
    } catch (err: unknown) {
      logger.error(TAG, "policy upsert failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  app.delete("/api/admin/return-policies/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureReturnInspectionTables();
      await db
        .update(returnPolicies)
        .set({ active: false, updatedAt: new Date(), updatedBy: adminUserName(req) })
        .where(eq(returnPolicies.id, req.params.id));
      await logAudit(req, "return_policy.deactivate", "return_policy", req.params.id, {});
      res.json({ ok: true });
    } catch (err: unknown) {
      logger.error(TAG, "policy deactivate failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // -------------------------------------------------------------------
  // GET/PATCH /api/admin/return-policy/settings — system_settings.
  // -------------------------------------------------------------------
  app.get("/api/admin/return-policy/settings", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const settings = await getReturnPolicy();
      res.json({ settings });
    } catch (err: unknown) {
      logger.error(TAG, "settings get failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  app.patch("/api/admin/return-policy/settings", requireAdmin, async (req: Request, res: Response) => {
    try {
      const parsed = returnPolicyInputSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "invalid", details: parsed.error.format() });
        return;
      }
      const updated = await updateReturnPolicy(parsed.data, adminUserName(req));
      await logAudit(req, "return_policy.settings_update", "system_setting", "return_policy", parsed.data);
      res.json({ settings: updated });
    } catch (err: unknown) {
      logger.error(TAG, "settings patch failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });
}
