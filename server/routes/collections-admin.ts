// Collections / inkasso / matching admin-routes (T6).

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { requireAdmin } from "../auth";
import {
  unmatchedPayments,
  invoices,
  invoiceExtra,
  invoiceLedger,
  invoiceReminders,
  paymentMatches,
  customers,
  customerDocuments,
  customerConsents,
  termsVersions,
  orderFingerprints,
  shipments,
  orders,
} from "@shared/schema";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  manualMatchPayment,
  runMatchingForAllUnmatched,
} from "../services/billing/payment-matching";
import {
  listOverdueInvoices,
  listReadyForHandoff,
  runInkassoTick,
} from "../services/billing/inkasso";
import { runHandoff } from "../services/billing/riverty-export";
import {
  listFinalFailedInkassoRemindersForUi,
  requeueFinalFailedInkassoReminder,
  listFinalFailedSmsRemindersForUi,
  requeueFinalFailedSmsReminder,
} from "../jobs/invoice-reminders";
import { streamCaseFile, caseFileFilename } from "../services/billing/case-file";
import { buildIdentityGraphForCustomer, customersByNode } from "../services/billing/identity-graph";
import { logger } from "../logger";

const TAG = "CollectionsAdmin";

const matchSchema = z.object({
  paymentId: z.string().min(1),
  invoiceId: z.string().min(1),
  amountOverride: z.number().int().positive().optional(),
  note: z.string().max(500).optional(),
});

const reviewActionSchema = z.object({
  reason: z.string().max(500).optional(),
});

function adminUsername(req: Request): string {
  const user = (req as Request & { adminUser?: { username?: string } }).adminUser;
  return user?.username ?? "admin";
}

export function registerCollectionsAdminRoutes(app: Express) {
  // ----- Auto-match alle ubehandlede innbetalinger (manuell trigger) -----
  app.post("/api/admin/collections/auto-match", requireAdmin, async (_req, res) => {
    try {
      const result = await runMatchingForAllUnmatched();
      res.json({ ok: true, ...result });
    } catch (error: unknown) {
      logger.error(TAG, "auto-match feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke kjøre auto-match" });
    }
  });

  // ----- Manuell match -----
  app.post("/api/admin/collections/match", requireAdmin, async (req, res) => {
    const parsed = matchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Ugyldige felt", details: parsed.error.flatten() });
    try {
      const result = await manualMatchPayment({ ...parsed.data, matchedBy: adminUsername(req) });
      res.json({ ok: true, result });
    } catch (error: unknown) {
      logger.error(TAG, "manuell match feilet", { error: String(error) });
      res.status(400).json({ error: error instanceof Error ? error.message : "Kunne ikke matche" });
    }
  });

  // ----- Ubehandlede innbetalinger (manual-matching UI) -----
  app.get("/api/admin/collections/unmatched", requireAdmin, async (_req, res) => {
    const rows = await db
      .select()
      .from(unmatchedPayments)
      .where(isNull(unmatchedPayments.matchedInvoiceId))
      .orderBy(desc(unmatchedPayments.valueDate))
      .limit(500);
    res.json({ rows });
  });

  // Match-kandidater for én innbetaling: åpne fakturaer + relevans-score.
  app.get("/api/admin/collections/match-candidates/:paymentId", requireAdmin, async (req, res) => {
    const [payment] = await db
      .select()
      .from(unmatchedPayments)
      .where(eq(unmatchedPayments.id, req.params.paymentId))
      .limit(1);
    if (!payment) return res.status(404).json({ error: "Innbetaling finnes ikke" });

    const candidates = await db.execute(sql`
      SELECT i.id AS "invoiceId",
             i.invoice_number AS "invoiceNumber",
             i.amount,
             i.due_at AS "dueAt",
             i.status,
             ix.kid,
             COALESCE(SUM(l.amount), 0)::bigint AS outstanding,
             c.first_name AS "firstName",
             c.last_name AS "lastName",
             c.phone
      FROM invoices i
      LEFT JOIN invoice_extra ix ON ix.invoice_id = i.id
      LEFT JOIN invoice_ledger l ON l.invoice_id = i.id
      LEFT JOIN customers c ON c.id = i.customer_id
      WHERE i.status IN ('issued', 'overdue', 'reminder_sent')
        AND i.paid_at IS NULL
      GROUP BY i.id, ix.kid, c.first_name, c.last_name, c.phone
      HAVING COALESCE(SUM(l.amount), 0) > 0
      ORDER BY ABS(COALESCE(SUM(l.amount), 0) - ${payment.amount}) ASC
      LIMIT 20
    `);
    res.json({ payment, candidates: candidates.rows });
  });

  // ----- Inkasso: tick (manuell trigger), oversikt, handoff -----
  app.get("/api/admin/collections/overdue", requireAdmin, async (req, res) => {
    const minDays = req.query.minDays ? Math.max(1, Number(req.query.minDays)) : 1;
    const items = await listOverdueInvoices(minDays);
    res.json({ items });
  });

  app.get("/api/admin/collections/ready-for-handoff", requireAdmin, async (_req, res) => {
    const items = await listReadyForHandoff();
    res.json({ items });
  });

  app.post("/api/admin/collections/inkasso-tick", requireAdmin, async (_req, res) => {
    try {
      const result = await runInkassoTick();
      res.json({ ok: true, ...result });
    } catch (error: unknown) {
      logger.error(TAG, "inkasso-tick feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke kjøre inkasso-tick" });
    }
  });

  // Task #1149 — Inkasso-rader som flush-jobben har gitt opp
  // (kind='inkasso_notice', emailMessageId IS NULL, retryCount >= MAX).
  // Speiler /api/admin/communication-log?permanentlyFailed=1 for AI win-back,
  // men for lovpålagt §9-varsel-flyten (egne tabeller).
  app.get("/api/admin/collections/inkasso-final-failed", requireAdmin, async (req, res) => {
    try {
      const limitRaw = typeof req.query.limit === "string" ? Number(req.query.limit) : 100;
      const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, limitRaw), 500) : 100;
      const items = await listFinalFailedInkassoRemindersForUi({ limit });
      res.json({ items, total: items.length });
    } catch (error: unknown) {
      logger.error(TAG, "inkasso-final-failed list feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente gitt-opp-rader" });
    }
  });

  // Task #1149 — Manuell "Prøv igjen" for gitt-opp inkasso-rad. Speiler
  // /api/admin/communication-log/:id/requeue. Resetter retryCount=0 og
  // nextRetryAt=null så `processInvoiceRemindersFlush` plukker raden opp
  // ved neste kjøring (cron eller manuell inkasso-tick).
  app.post("/api/admin/collections/inkasso-reminders/:id/requeue", requireAdmin, async (req, res) => {
    try {
      const updated = await requeueFinalFailedInkassoReminder(req.params.id);
      if (!updated) {
        res.status(400).json({
          error: "Kan kun re-trigge inkasso-rader som er permanent feilet (retryCount >= 3 og emailMessageId mangler).",
        });
        return;
      }
      logger.info(TAG, "manual requeue inkasso final-failed", { id: updated.id, by: adminUsername(req) });
      res.json({ ok: true, id: updated.id, retryCount: updated.retryCount });
    } catch (error: unknown) {
      logger.error(TAG, "inkasso requeue feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke re-trigge raden" });
    }
  });

  // Task #1153 — SMS-purringer (kind='reminder_1', channel='sms') som
  // flush-jobben har gitt opp (retryCount >= MAX). Speiler
  // /api/admin/collections/inkasso-final-failed for inkasso-varsel,
  // men for vennlig SMS-purring som er like usynlig når den gir opp.
  app.get("/api/admin/collections/sms-final-failed", requireAdmin, async (req, res) => {
    try {
      const limitRaw = typeof req.query.limit === "string" ? Number(req.query.limit) : 100;
      const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, limitRaw), 500) : 100;
      const items = await listFinalFailedSmsRemindersForUi({ limit });
      res.json({ items, total: items.length });
    } catch (error: unknown) {
      logger.error(TAG, "sms-final-failed list feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente gitt-opp-rader" });
    }
  });

  // Task #1153 — Manuell "Prøv igjen" for SMS-purring som har gitt opp.
  app.post("/api/admin/collections/sms-reminders/:id/requeue", requireAdmin, async (req, res) => {
    try {
      const updated = await requeueFinalFailedSmsReminder(req.params.id);
      if (!updated) {
        res.status(400).json({
          error: "Kan kun re-trigge SMS-purringer som er permanent feilet (retryCount >= 3, kind='reminder_1', channel='sms').",
        });
        return;
      }
      logger.info(TAG, "manual requeue sms final-failed", { id: updated.id, by: adminUsername(req) });
      res.json({ ok: true, id: updated.id, retryCount: updated.retryCount });
    } catch (error: unknown) {
      logger.error(TAG, "sms requeue feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke re-trigge raden" });
    }
  });

  app.post("/api/admin/collections/handoff", requireAdmin, async (_req, res) => {
    try {
      const result = await runHandoff();
      res.json({ ok: true, ...result });
    } catch (error: unknown) {
      logger.error(TAG, "handoff feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke kjøre handoff" });
    }
  });

  // ----- Kunde-360 datakilder -----
  app.get("/api/admin/customers/:id/identity-graph", requireAdmin, async (req, res) => {
    try {
      const graph = await buildIdentityGraphForCustomer(req.params.id);
      res.json(graph);
    } catch (error: unknown) {
      logger.error(TAG, "identity-graph feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke bygge graf" });
    }
  });

  app.get("/api/admin/identity-nodes/:nodeId/customers", requireAdmin, async (req, res) => {
    const rows = await customersByNode(req.params.nodeId);
    res.json({ rows });
  });

  app.get("/api/admin/customers/:id/documents", requireAdmin, async (req, res) => {
    const docs = await db
      .select()
      .from(customerDocuments)
      .where(eq(customerDocuments.customerId, req.params.id))
      .orderBy(desc(customerDocuments.createdAt))
      .limit(200);
    res.json({ documents: docs });
  });

  app.get("/api/admin/customers/:id/consents", requireAdmin, async (req, res) => {
    const consents = await db
      .select()
      .from(customerConsents)
      .where(eq(customerConsents.customerId, req.params.id))
      .orderBy(desc(customerConsents.createdAt))
      .limit(200);

    const versionIds = Array.from(new Set(consents.map((c) => c.termsVersionId).filter((x): x is string => !!x)));
    const versions = versionIds.length > 0
      ? await db.select().from(termsVersions).where(inArray(termsVersions.id, versionIds))
      : [];
    const vMap = new Map(versions.map((v) => [v.id, v]));

    res.json({
      consents: consents.map((c) => ({ ...c, terms: c.termsVersionId ? vMap.get(c.termsVersionId) ?? null : null })),
    });
  });

  app.get("/api/admin/customers/:id/fingerprints", requireAdmin, async (req, res) => {
    const orderRows = await db
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.customerId, req.params.id))
      .orderBy(desc(orders.createdAt))
      .limit(50);
    const orderIds = orderRows.map((o) => o.id);
    if (orderIds.length === 0) return res.json({ fingerprints: [] });

    const fps = await db
      .select()
      .from(orderFingerprints)
      .where(inArray(orderFingerprints.orderId, orderIds));
    res.json({ fingerprints: fps });
  });

  app.get("/api/admin/customers/:id/shipments", requireAdmin, async (req, res) => {
    const orderRows = await db
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.customerId, req.params.id))
      .orderBy(desc(orders.createdAt))
      .limit(50);
    const orderIds = orderRows.map((o) => o.id);
    if (orderIds.length === 0) return res.json({ shipments: [] });

    const ships = await db
      .select()
      .from(shipments)
      .where(inArray(shipments.orderId, orderIds))
      .orderBy(desc(shipments.createdAt));
    res.json({ shipments: ships });
  });

  app.get("/api/admin/customers/:id/reskontro", requireAdmin, async (req, res) => {
    const customerId = req.params.id;
    const rows = await db.execute(sql`
      SELECT i.id AS "invoiceId",
             i.invoice_number AS "invoiceNumber",
             i.status,
             i.amount,
             i.due_at AS "dueAt",
             i.issued_at AS "issuedAt",
             i.paid_at AS "paidAt",
             COALESCE(SUM(l.amount), 0)::bigint AS outstanding,
             GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - COALESCE(i.due_at, i.issued_at, NOW()))) / 86400))::int AS "ageDays"
      FROM invoices i
      LEFT JOIN invoice_ledger l ON l.invoice_id = i.id
      WHERE i.customer_id = ${customerId}
      GROUP BY i.id
      ORDER BY i.due_at ASC NULLS LAST
    `);
    const open = rows.rows.filter((r) => Number((r as Record<string, unknown>).outstanding ?? 0) > 0);
    const totalOpen = open.reduce((s, r) => s + Number((r as Record<string, unknown>).outstanding ?? 0), 0);
    res.json({ rows: rows.rows, totals: { openCount: open.length, openAmount: totalOpen } });
  });

  // ----- Saksmappe-eksport -----
  app.get("/api/admin/customers/:id/case-file", requireAdmin, async (req, res) => {
    const filename = caseFileFilename({ customerId: req.params.id });
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    try {
      await streamCaseFile(res, { customerId: req.params.id });
    } catch (error: unknown) {
      logger.error(TAG, "case-file customer feilet", { error: String(error) });
      if (!res.headersSent) res.status(500).json({ error: "Kunne ikke generere saksmappe" });
    }
  });

  app.get("/api/admin/orders/:id/case-file", requireAdmin, async (req, res) => {
    const filename = caseFileFilename({ orderId: req.params.id });
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    try {
      await streamCaseFile(res, { orderId: req.params.id });
    } catch (error: unknown) {
      logger.error(TAG, "case-file order feilet", { error: String(error) });
      if (!res.headersSent) res.status(500).json({ error: "Kunne ikke generere saksmappe" });
    }
  });

  // ----- Review-kø (tracking-gate pending) -----
  // Task #326 — server-side filtre på adferds-score og signatur-treff slik at
  // saksbehandlerne kan jobbe seg gjennom høy-risiko-ordrene først uten å
  // måtte scrolle gjennom hele køen. `minBehaviorScore` matcher
  // `composite_fraud_score >= n` (nullverdier ekskluderes), `hasSignature=1`
  // krever minst én oppføring i `signature_match_ids`. Når et filter er aktivt
  // sorterer vi synkende på composite-score så de mest suspekte havner øverst;
  // ellers beholder vi "eldst først"-rekkefølgen som review-køen alltid har
  // hatt. Vi returnerer også `total` (antall i hele køen) i tillegg til antall
  // som matcher slik at chip-labels kan vise begge tall.
    app.get("/api/admin/review/queue", requireAdmin, async (req, res) => {
      const minScoreRaw = typeof req.query.minBehaviorScore === "string" ? req.query.minBehaviorScore : "";
      const minScore = minScoreRaw ? Number.parseInt(minScoreRaw, 10) : NaN;
      const hasMinScore = Number.isFinite(minScore) && minScore > 0;
      const hasSignatureRaw = typeof req.query.hasSignature === "string" ? req.query.hasSignature : "";
      const hasSignatureFilter = hasSignatureRaw === "1" || hasSignatureRaw === "true";

      const conditions = [eq(orders.trackingGateStatus, "pending_review")];
      if (hasMinScore) {
        conditions.push(sql`${orders.compositeFraudScore} >= ${minScore}`);
      }
      if (hasSignatureFilter) {
        conditions.push(sql`array_length(${orders.signatureMatchIds}, 1) >= 1`);
      }

      const filtersActive = hasMinScore || hasSignatureFilter;
      // NULLS LAST ved synkende score-sortering — uten dette ville Postgres
      // putte ordre med null composite-score øverst, hvilket er rart når
      // saksbehandleren prøver å se "høyest score først".
      const orderClause = filtersActive
        ? [sql`${orders.compositeFraudScore} DESC NULLS LAST`, asc(orders.createdAt)]
        : [asc(orders.createdAt)];

      const [rows, matchedRow, totalRow] = await Promise.all([
        db
          .select()
          .from(orders)
          .where(and(...conditions))
          .orderBy(...orderClause)
          .limit(200),
        // `matched` må telle hele filter-treffet, ikke bare de 200 vi viser i
        // UI-en — ellers blir chip-labels og "Viser X av Y" feil ved høyt
        // volum (jf. Task #326 sin "antall i chip-label").
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(orders)
          .where(and(...conditions)),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(orders)
          .where(eq(orders.trackingGateStatus, "pending_review")),
      ]);

      const matched = Number(matchedRow[0]?.count ?? 0);
      const total = Number(totalRow[0]?.count ?? 0);

      res.json({
        orders: rows,
        total,
        matched,
        filters: {
          minBehaviorScore: hasMinScore ? minScore : null,
          hasSignature: hasSignatureFilter,
        },
      });
    });

  app.post("/api/admin/review/orders/:id/approve", requireAdmin, async (req, res) => {
    const id = req.params.id;
    const username = adminUsername(req);
    const [updated] = await db
      .update(orders)
      .set({
        trackingGateStatus: "approved",
        trackingApprovedBy: username,
        fraudReviewed: true,
        fraudReviewedBy: username,
        fraudReviewedAt: new Date(),
        
      })
      .where(eq(orders.id, id))
      .returning();
    if (!updated) return res.status(404).json({ error: "Ordre finnes ikke" });
    logger.info(TAG, `Review approve ${id} av ${username}`);
    res.json({ ok: true, status: "approved", order: updated });
  });

  app.post("/api/admin/review/orders/:id/reject", requireAdmin, async (req, res) => {
    const parsed = reviewActionSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "Ugyldig grunn" });
    const id = req.params.id;
    const username = adminUsername(req);
    const [updated] = await db
      .update(orders)
      .set({
        trackingGateStatus: "rejected",
        status: "cancelled",
        fraudReviewed: true,
        fraudReviewedBy: username,
        fraudReviewedAt: new Date(),
        
      })
      .where(eq(orders.id, id))
      .returning();
    if (!updated) return res.status(404).json({ error: "Ordre finnes ikke" });
    logger.info(TAG, `Review reject ${id} av ${username} (grunn: ${parsed.data.reason ?? "—"})`);
    res.json({ ok: true, status: "rejected", order: updated });
  });
}
