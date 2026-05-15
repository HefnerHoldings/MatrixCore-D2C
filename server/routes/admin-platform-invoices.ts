// Task #2248 — API for plattform-fakturering. Brukes av FakturaAbo +
// FakturaDetaljDrawer + FakturaPdfMal.
//
// Auth: superadmin-only (mark-paid, run-now, PDF — sensitive financial actions).

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireSuperAdmin } from "../auth";
import { logger } from "../logger";
import {
  ensurePlatformBillingTables,
  listInvoices,
  getInvoiceWithLines,
  markInvoicePaid,
  createInvoiceForPeriod,
  previousMonthRange,
  monthStartUtc,
  renderInvoicePdf,
  getPlatformBillingConfig,
  setPlatformBillingConfig,
  PLATFORM_BILLING_ALL_TENANTS,
  type PlatformBillingConfig,
} from "../services/platform-billing";
import { resolveFrontBrand } from "../services/front-brand";
import { sendPlatformInvoiceEmail, PLATFORM_INVOICE_EMAIL_KIND } from "../services/email/platform-invoice-email";
import { db } from "../db";
import { and, desc, eq } from "drizzle-orm";
import { emailOutbox } from "@shared/schema";

const TAG = "PlatformInvoices";

function serializeInvoice(invoice: Awaited<ReturnType<typeof listInvoices>>[number]) {
  return {
    id: invoice.id,
    tenantId: invoice.tenantId,
    invoiceNumber: invoice.invoiceNumber,
    periodStart: invoice.periodStart instanceof Date ? invoice.periodStart.toISOString() : invoice.periodStart,
    periodEnd: invoice.periodEnd instanceof Date ? invoice.periodEnd.toISOString() : invoice.periodEnd,
    subtotalOre: Number(invoice.subtotalOre),
    vatOre: Number(invoice.vatOre),
    totalOre: Number(invoice.totalOre),
    currency: invoice.currency,
    status: invoice.status,
    kid: invoice.kid,
    dueAt: invoice.dueAt instanceof Date ? invoice.dueAt.toISOString() : invoice.dueAt,
    paidAt: invoice.paidAt instanceof Date ? invoice.paidAt.toISOString() : invoice.paidAt,
    paidReference: invoice.paidReference,
    notifiedAt: invoice.notifiedAt instanceof Date ? invoice.notifiedAt.toISOString() : invoice.notifiedAt,
    meta: invoice.meta ?? {},
  };
}

function serializeLine(line: NonNullable<Awaited<ReturnType<typeof getInvoiceWithLines>>>["lines"][number]) {
  return {
    id: line.id,
    invoiceId: line.invoiceId,
    kind: line.kind,
    description: line.description,
    metric: line.metric,
    quantity: line.quantity,
    unitPriceOre: Number(line.unitPriceOre),
    amountOre: Number(line.amountOre),
    vatRate: line.vatRate,
    sortOrder: line.sortOrder,
  };
}

function serializeEvent(event: NonNullable<Awaited<ReturnType<typeof getInvoiceWithLines>>>["events"][number]) {
  return {
    id: event.id,
    kind: event.kind,
    message: event.message,
    meta: event.meta ?? {},
    at: event.createdAt instanceof Date ? event.createdAt.toISOString() : event.createdAt,
  };
}

export function registerPlatformInvoiceRoutes(app: Express): void {
  app.get("/api/admin/platform/invoices", requireSuperAdmin, async (req: Request, res: Response) => {
    try {
      await ensurePlatformBillingTables();
      // ?allTenants=true ⇒ superadmin-tvers-tenant visning.
      // ?tenantId=<id> ⇒ filtrer til én tenant. Default = "default".
      const allTenants = String(req.query.allTenants ?? "").toLowerCase() === "true";
      const tenantParam = typeof req.query.tenantId === "string" ? req.query.tenantId.trim() : "";
      const tid = allTenants ? PLATFORM_BILLING_ALL_TENANTS : (tenantParam || undefined);
      const list = await listInvoices(tid);
      return res.json({ invoices: list.map(serializeInvoice) });
    } catch (err) {
      logger.error(TAG, "list failed", { err: String(err) });
      return res.status(500).json({ error: "Klarte ikke hente plattform-fakturaer" });
    }
  });

  app.get("/api/admin/platform/invoices/:id", requireSuperAdmin, async (req: Request, res: Response) => {
    try {
      const result = await getInvoiceWithLines(req.params.id);
      if (!result) return res.status(404).json({ error: "Faktura finnes ikke" });
      return res.json({
        invoice: serializeInvoice(result.invoice),
        lines: result.lines.map(serializeLine),
        events: result.events.map(serializeEvent),
      });
    } catch (err) {
      logger.error(TAG, "get failed", { err: String(err) });
      return res.status(500).json({ error: "Klarte ikke hente faktura" });
    }
  });

  app.get("/api/admin/platform/invoices/:id/pdf", requireSuperAdmin, async (req: Request, res: Response) => {
    try {
      const result = await getInvoiceWithLines(req.params.id);
      if (!result) return res.status(404).json({ error: "Faktura finnes ikke" });
      const brand = await resolveFrontBrand();
      const pdf = await renderInvoicePdf(result.invoice, result.lines, brand.brandName, brand.brandUrl);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${result.invoice.invoiceNumber}.pdf"`);
      res.setHeader("Content-Length", String(pdf.length));
      return res.end(pdf);
    } catch (err) {
      logger.error(TAG, "pdf failed", { err: String(err) });
      return res.status(500).json({ error: "Klarte ikke generere PDF" });
    }
  });

  const markPaidSchema = z.object({
    reference: z.string().trim().min(1).max(120).nullable().optional(),
  });

  app.post("/api/admin/platform/invoices/:id/mark-paid", requireSuperAdmin, async (req: Request, res: Response) => {
    const parsed = markPaidSchema.safeParse(req.body ?? {});
    const reference = parsed.success ? (parsed.data.reference ?? null) : null;
    try {
      const updated = await markInvoicePaid(req.params.id, reference);
      if (!updated) return res.status(404).json({ error: "Faktura finnes ikke" });
      return res.json({ ok: true, invoice: serializeInvoice(updated) });
    } catch (err) {
      logger.error(TAG, "mark-paid failed", { err: String(err) });
      return res.status(500).json({ error: "Klarte ikke markere faktura betalt" });
    }
  });

  const runNowSchema = z.object({
    period: z.enum(["previous", "current"]).default("previous"),
    tenantId: z.string().trim().min(1).max(64).optional(),
  });

  // Task #2249 — full plattform-billing-config (plan-pris, MVA, overforbruks-
  // priser, forbruks-tak). Brukes av FakturaAbo-skjemaet. Leser fra
  // `system_settings.platform_billing` med default-fallback.
  app.get("/api/admin/platform/billing-config", requireSuperAdmin, async (_req: Request, res: Response) => {
    try {
      const config = await getPlatformBillingConfig();
      return res.json({ config });
    } catch (err) {
      logger.error(TAG, "billing-config get failed", { err: String(err) });
      return res.status(500).json({ error: "Klarte ikke hente plattform-billing-config" });
    }
  });

  // Task #2249 — UPSERT av plan-pris og forbruks-tak. Trer i kraft for neste
  // månedsfaktura uten redeploy (planlagt scheduler-jobb leser konfig på run).
  const intLimitField = z.union([z.number().int().nonnegative(), z.null()]);
  const numberLimitField = z.union([z.number().nonnegative(), z.null()]);
  const billingConfigSchema = z.object({
    basePlanCode: z.string().trim().min(1).max(64),
    basePlanName: z.string().trim().min(1).max(120),
    basePlanPriceOre: z.number().int().nonnegative(),
    vatRate: z.number().int().min(0).max(100),
    aiOveragePerUnitOre: z.number().int().nonnegative(),
    apiOveragePerUnitOre: z.number().int().nonnegative(),
    smsOveragePerUnitOre: z.number().int().nonnegative(),
    emailOveragePerUnitOre: z.number().int().nonnegative(),
    storageOveragePerGbOre: z.number().int().nonnegative(),
    paymentDueDays: z.number().int().min(0).max(180),
    usageLimits: z.object({
      aiGenerations: intLimitField,
      apiCalls: intLimitField,
      smsSent: intLimitField,
      emailsSent: intLimitField,
      storageGb: numberLimitField,
      users: intLimitField,
    }),
  });

  app.post("/api/admin/platform/billing-config", requireSuperAdmin, async (req: Request, res: Response) => {
    const parsed = billingConfigSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
    }
    try {
      const config = await setPlatformBillingConfig(parsed.data as PlatformBillingConfig);
      return res.json({ ok: true, config });
    } catch (err) {
      logger.error(TAG, "billing-config save failed", { err: String(err) });
      return res.status(500).json({ error: "Klarte ikke lagre plattform-billing-config" });
    }
  });

  // Task #2387 — Send faktura-PDF på e-post. Brukes av FakturaPdfMal sin
  // "Send via e-post"-flyt. Kjører sekvensielt pr. mottaker så caller får
  // per-mottaker-resultat tilbake (sendt / feilet + outbox-ref).
  const recipientSchema = z.object({
    email: z.string().trim().email().max(320),
    name: z.string().trim().max(200).optional().nullable(),
    role: z.enum(["customer", "internal"]).optional(),
  });
  const sendEmailSchema = z.object({
    recipients: z.array(recipientSchema).min(1).max(20),
    continueOnError: z.boolean().optional().default(true),
    forceResend: z.boolean().optional().default(false),
  });

  app.post("/api/admin/platform/invoices/:id/send-email", requireSuperAdmin, async (req: Request, res: Response) => {
    const parsed = sendEmailSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
    }
    const { recipients, continueOnError, forceResend } = parsed.data;
    const results: Array<{ email: string; ok: boolean; outboxId: string | null; messageId: string | null; error?: string }> = [];
    for (const r of recipients) {
      try {
        const out = await sendPlatformInvoiceEmail({
          invoiceId: req.params.id,
          recipient: { email: r.email, name: r.name ?? null, role: r.role ?? "customer" },
          forceResend,
        });
        results.push(out);
        if (!out.ok && !continueOnError) break;
      } catch (err) {
        const error = String(err).slice(0, 500);
        logger.error(TAG, "send-email crashed", { invoiceId: req.params.id, email: r.email, err: error });
        results.push({ email: r.email, ok: false, outboxId: null, messageId: null, error });
        if (!continueOnError) break;
      }
    }
    const sent = results.filter((r) => r.ok).length;
    const failed = results.filter((r) => !r.ok).length;
    return res.json({ ok: failed === 0, sent, failed, results });
  });

  // Task #2387 — Hent send-historikk for en plattform-faktura. Brukes
  // til "Sist sendt"-statusen + resend-knappen i FakturaPdfMal.
  app.get("/api/admin/platform/invoices/:id/email-history", requireSuperAdmin, async (req: Request, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(emailOutbox)
        .where(and(
          eq(emailOutbox.kind, PLATFORM_INVOICE_EMAIL_KIND),
        ))
        .orderBy(desc(emailOutbox.updatedAt));
      const filtered = rows.filter((r) => {
        const meta = (r.metadata ?? {}) as { invoiceId?: string };
        return meta.invoiceId === req.params.id;
      });
      return res.json({
        history: filtered.map((r) => ({
          id: r.id,
          email: r.toEmail,
          name: r.toName,
          status: r.status,
          attemptCount: r.attemptCount ?? 0,
          lastError: r.lastError,
          messageId: r.messageId,
          sentAt: r.sentAt instanceof Date ? r.sentAt.toISOString() : r.sentAt,
          updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : r.updatedAt,
          role: ((r.metadata ?? {}) as { recipientRole?: string }).recipientRole ?? "customer",
        })),
      });
    } catch (err) {
      logger.error(TAG, "email-history failed", { err: String(err) });
      return res.status(500).json({ error: "Klarte ikke hente sende-historikk" });
    }
  });

  app.post("/api/admin/platform/invoices/run-now", requireSuperAdmin, async (req: Request, res: Response) => {
    const parsed = runNowSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "invalid_payload" });
    try {
      const now = new Date();
      const range = parsed.data.period === "current"
        ? { start: monthStartUtc(now.getUTCFullYear(), now.getUTCMonth()), end: monthStartUtc(now.getUTCFullYear(), now.getUTCMonth() + 1) }
        : previousMonthRange(now);
      const result = await createInvoiceForPeriod(range.start, range.end, { now, tenantId: parsed.data.tenantId });
      return res.json({
        ok: true,
        created: result.created,
        invoice: serializeInvoice(result.invoice),
        lines: result.lines.map(serializeLine),
      });
    } catch (err) {
      logger.error(TAG, "run-now failed", { err: String(err) });
      return res.status(500).json({ error: "Klarte ikke generere faktura" });
    }
  });
}
