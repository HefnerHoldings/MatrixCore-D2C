// Admin-API for fakturaer. Listing, detalj, manuell utstedelse, kreditering,
// avskrivning, restkontroll. Bruker requireAdmin.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { eq, desc, sql, and, inArray } from "drizzle-orm";
import {
  invoices, invoiceExtra, invoiceLedger, invoiceArchive, customers, fronts, orders,
} from "@shared/schema";
import { requireAdmin, userCanAccessFront, currentSessionFrontId } from "../auth";
import { logAdminAccess } from "../admin-audit";
import {
  issueInvoice, markInvoicePaid, creditInvoice, writeoffInvoice,
  flagOverdueInvoices, getRestkontroll,
} from "../services/billing/invoice-service";
import { finalizeInvoiceRecovery } from "../scheduler/invoice-finalize-recovery";
import { signedArchiveUrl } from "../services/billing/archive";
import { logger } from "../logger";

const TAG = "BillingAdmin";

// Task #332: hjelper — last fakturaen + sjekk at innlogget admin har
// tilgang til ressursens front før vi gjør noe annet.
async function loadInvoiceWithAccessCheck(req: Request, res: Response, id: string) {
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, id));
  if (!inv) {
    res.status(404).json({ error: "not found" });
    return null;
  }
  if (!userCanAccessFront(req, inv.frontId ?? null)) {
    res.status(403).json({ error: "front_mismatch" });
    void logAdminAccess(req, {
      outcome: "denied",
      reason: "front_mismatch",
      resourceType: "invoice",
      resourceId: inv.id,
      details: { resourceFrontId: inv.frontId ?? null },
    });
    return null;
  }
  return inv;
}

export function registerBillingAdminRoutes(app: Express): void {
  // GET /api/admin/billing/invoices — list med filtre
  app.get("/api/admin/billing/invoices", requireAdmin, async (req: Request, res: Response) => {
    try {
      const status = (req.query.status as string | undefined)?.split(",").filter(Boolean);
      const frontIdQuery = req.query.frontId as string | undefined;
      const search = req.query.q as string | undefined;
      const limit = Math.min(parseInt((req.query.limit as string) ?? "100", 10), 500);
      // Task #451 — filter på invoices.kind + EU-OSS-merking
      const kindFilter = (req.query.kind as string | undefined)?.split(",").filter(Boolean);
      const ossOnly = req.query.oss === "true" || req.query.oss === "1";
      const b2bOnly = req.query.b2b === "true" || req.query.b2b === "1";

      // Task #332: tving frontId-filter til admin-brukerens front hvis
      // hen er bundet (ikke superadmin uten frontId).
      const sessionFrontId = currentSessionFrontId(req);
      let effectiveFrontId = frontIdQuery;
      if (sessionFrontId) {
        if (frontIdQuery && frontIdQuery !== sessionFrontId) {
          res.status(403).json({ error: "front_mismatch" });
          void logAdminAccess(req, {
            outcome: "denied",
            reason: "front_mismatch",
            resourceType: "invoice_list",
            details: { sessionFrontId, requestedFrontId: frontIdQuery },
          });
          return;
        }
        effectiveFrontId = sessionFrontId;
      }

      const conds = [];
      if (status && status.length > 0) conds.push(inArray(invoices.status, status));
      if (effectiveFrontId) conds.push(eq(invoices.frontId, effectiveFrontId));
      if (search) conds.push(sql`${invoices.invoiceNumber} ILIKE ${`%${search}%`}`);
      if (kindFilter && kindFilter.length > 0) {
        conds.push(inArray(invoices.kind, kindFilter));
      }
      if (ossOnly) {
        conds.push(sql`${invoices.ossScheme} IS NOT NULL AND ${invoices.ossScheme} <> 'none'`);
      }
      if (b2bOnly) {
        conds.push(sql`${invoices.customerType} = 'b2b'`);
      }
      const rows = await db.select({
        invoice: invoices,
        extra: invoiceExtra,
      })
        .from(invoices)
        .leftJoin(invoiceExtra, eq(invoiceExtra.invoiceId, invoices.id))
        .where(conds.length > 0 ? and(...conds) : undefined)
        .orderBy(desc(invoices.issuedAt))
        .limit(limit);

      res.json({ invoices: rows });
    } catch (err: unknown) {
      logger.error(TAG, "list failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // GET /api/admin/billing/invoices/:id — detalj
  app.get("/api/admin/billing/invoices/:id", requireAdmin, async (req, res) => {
    try {
      const inv = await loadInvoiceWithAccessCheck(req, res, req.params.id);
      if (!inv) return;
      const [extra] = await db.select().from(invoiceExtra).where(eq(invoiceExtra.invoiceId, inv.id));
      const ledger = await db.select().from(invoiceLedger)
        .where(eq(invoiceLedger.invoiceId, inv.id))
        .orderBy(desc(invoiceLedger.occurredAt));
      const [archive] = await db.select().from(invoiceArchive).where(eq(invoiceArchive.invoiceId, inv.id));
      let pdfDownloadUrl: string | null = null;
      if (archive?.pdfPath && archive.pdfHash) {
        try { pdfDownloadUrl = await signedArchiveUrl(archive.pdfPath, 900); } catch { /* ignore */ }
      }
      res.json({ invoice: inv, extra, ledger, archive, pdfDownloadUrl });
    } catch (err: unknown) {
      res.status(500).json({ error: String(err) });
    }
  });

  // POST /api/admin/billing/invoices/issue — utsted manuelt for ordre
  const issueSchema = z.object({ orderId: z.string() });
  app.post("/api/admin/billing/invoices/issue", requireAdmin, async (req, res) => {
    try {
      const body = issueSchema.parse(req.body);
      // Task #332: sjekk at admin har tilgang til ordrens front før vi
      // skriver ut faktura.
      const [order] = await db.select().from(orders).where(eq(orders.id, body.orderId)).limit(1);
      if (!order) { res.status(404).json({ error: "order not found" }); return; }
      if (!userCanAccessFront(req, order.frontId ?? null)) {
        res.status(403).json({ error: "front_mismatch" });
        void logAdminAccess(req, {
          outcome: "denied",
          reason: "front_mismatch",
          resourceType: "order",
          resourceId: order.id,
          details: { resourceFrontId: order.frontId ?? null, action: "issue_invoice" },
        });
        return;
      }
      const result = await issueInvoice(body.orderId);
      res.json(result);
    } catch (err: unknown) {
      logger.error(TAG, "issue failed", { error: String(err) });
      res.status(400).json({ error: String(err) });
    }
  });

  // POST /api/admin/billing/invoices/:id/pay — manuell registrering
  const paySchema = z.object({ amount: z.number().int().positive().optional(), reference: z.string().optional() });
  app.post("/api/admin/billing/invoices/:id/pay", requireAdmin, async (req, res) => {
    try {
      const body = paySchema.parse(req.body ?? {});
      const existing = await loadInvoiceWithAccessCheck(req, res, req.params.id);
      if (!existing) return;
      const inv = await markInvoicePaid(req.params.id, body.amount, body.reference);
      res.json({ invoice: inv });
    } catch (err: unknown) {
      res.status(400).json({ error: String(err) });
    }
  });

  // POST /api/admin/billing/invoices/:id/credit — kreditnota
  const creditSchema = z.object({ reason: z.string().optional() });
  app.post("/api/admin/billing/invoices/:id/credit", requireAdmin, async (req, res) => {
    try {
      const body = creditSchema.parse(req.body ?? {});
      const existing = await loadInvoiceWithAccessCheck(req, res, req.params.id);
      if (!existing) return;
      const credit = await creditInvoice(req.params.id, body.reason);
      res.json({ creditNote: credit });
    } catch (err: unknown) {
      res.status(400).json({ error: String(err) });
    }
  });

  // POST /api/admin/billing/invoices/:id/writeoff — tap på fordring
  const writeoffSchema = z.object({ amount: z.number().int().positive().optional() });
  app.post("/api/admin/billing/invoices/:id/writeoff", requireAdmin, async (req, res) => {
    try {
      const body = writeoffSchema.parse(req.body ?? {});
      const existing = await loadInvoiceWithAccessCheck(req, res, req.params.id);
      if (!existing) return;
      await writeoffInvoice(req.params.id, body.amount);
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(400).json({ error: String(err) });
    }
  });

  // POST /api/admin/billing/overdue/flag — kjør overdue-cron manuelt
  app.post("/api/admin/billing/overdue/flag", requireAdmin, async (_req, res) => {
    try {
      const count = await flagOverdueInvoices();
      res.json({ flagged: count });
    } catch (err: unknown) {
      res.status(500).json({ error: String(err) });
    }
  });

  // GET /api/admin/billing/restkontroll
  app.get("/api/admin/billing/restkontroll", requireAdmin, async (_req, res) => {
    try {
      const rows = await getRestkontroll();
      res.json({ rows });
    } catch (err: unknown) {
      res.status(500).json({ error: String(err) });
    }
  });

  // POST /api/admin/billing/invoices/:id/finalize — Task #2993
  // Manuell re-kjøring av Fase B (PDF + e-post) for én faktura.
  // Idempotent: kaller regenerateAndArchiveInvoicePdf (brukes av inkasso-flush)
  // og sendOrderEmail (unik constraint hindrer dobbelsending).
  app.post("/api/admin/billing/invoices/:id/finalize", requireAdmin, async (req, res) => {
    try {
      const inv = await loadInvoiceWithAccessCheck(req, res, req.params.id);
      if (!inv) return;

      void logAdminAccess(req, {
        outcome: "success",
        resourceType: "invoice",
        resourceId: inv.id,
        details: { action: "manual_finalize", invoiceNumber: inv.invoiceNumber },
      });

      const result = await finalizeInvoiceRecovery(inv.id);
      logger.info(TAG, "Manuell finalize kjørt", {
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        ...result,
      });
      res.json({ ok: true, ...result });
    } catch (err: unknown) {
      logger.error(TAG, "Manuell finalize feilet", { error: String(err) });
      res.status(400).json({ error: String(err) });
    }
  });
}
