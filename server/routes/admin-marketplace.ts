// Task #2492 — Admin-API for Marketplace MVP-1.
// Vendor-CRUD, KYC-godkjenning, kommisjons-regler, payout-oversikt og
// manuell payout-trigger. Alle endepunkter scopes til kallerens tenantId
// — vendor/payout/regel-mutasjoner verifiserer at ressursen tilhører
// tenant før oppdatering (IDOR-vern).

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { eq, and, desc } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  insertVendorSchema,
  insertVendorUserSchema,
  insertVendorKycDocSchema,
  insertVendorCommissionRuleSchema,
  vendors,
  vendorUsers,
  vendorPayouts,
  VENDOR_STATUSES,
} from "@shared/schema";
import {
  listVendors,
  getVendor,
  createVendor,
  updateVendor,
  setVendorStatus,
  setStripeAccount,
  listVendorUsers,
  inviteVendorUser,
  listKycDocs,
  uploadKycDoc,
  reviewKycDoc,
  listPendingKyc,
  listCommissionRules,
  upsertCommissionRule,
  deleteCommissionRule,
} from "../services/marketplace/vendors";
import {
  aggregateVendorPayouts,
  triggerVendorPayout,
  listPayouts,
  getPayoutWithLines,
} from "../services/marketplace/payouts";
import {
  createExpressAccount,
  fetchAccountStatus,
} from "../services/marketplace/stripe-connect";
import { ensureMarketplaceTables } from "../services/marketplace/ensure-tables";

function tenantIdFor(req: Request): string {
  const ctx = req.tenantContext;
  return ctx?.tenantId ?? req.session?.tenantId ?? "default";
}

function bad(res: Response, status: number, error: string, details?: unknown) {
  return res.status(status).json({ error, details });
}

async function vendorBelongsToTenant(id: string, tenantId: string): Promise<boolean> {
  const rows = await db.select({ id: vendors.id }).from(vendors)
    .where(and(eq(vendors.id, id), eq(vendors.tenantId, tenantId))).limit(1);
  return rows.length > 0;
}

export function registerAdminMarketplaceRoutes(app: Express) {
  ensureMarketplaceTables().catch((err) =>
    logger.warn("admin-marketplace/ensure", "" + (err as Error).message),
  );

  // -------------------------------------------------------------------
  // VENDORS
  // -------------------------------------------------------------------
  app.get("/api/admin/marketplace/vendors", requireAdmin, async (req, res) => {
    try {
      const items = await listVendors(tenantIdFor(req));
      res.json({ items });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.post("/api/admin/marketplace/vendors", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const parsed = insertVendorSchema.safeParse({ ...req.body, tenantId });
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    try {
      const row = await createVendor(parsed.data);
      res.status(201).json(row);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.get("/api/admin/marketplace/vendors/:id", requireAdmin, async (req, res) => {
    const row = await getVendor(req.params.id, tenantIdFor(req));
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  app.patch("/api/admin/marketplace/vendors/:id", requireAdmin, async (req, res) => {
    const parsed = insertVendorSchema.partial().safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const row = await updateVendor(req.params.id, tenantIdFor(req), parsed.data);
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  app.post("/api/admin/marketplace/vendors/:id/status", requireAdmin, async (req, res) => {
    const parsed = z.object({
      status: z.enum(VENDOR_STATUSES),
      rejectedReason: z.string().optional().nullable(),
    }).safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const row = await setVendorStatus(req.params.id, tenantIdFor(req), parsed.data.status, parsed.data.rejectedReason ?? null);
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  // -------------------------------------------------------------------
  // STRIPE CONNECT — onboarding-link + status-refresh.
  // -------------------------------------------------------------------
  app.post("/api/admin/marketplace/vendors/:id/stripe/onboarding", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const vendor = await getVendor(req.params.id, tenantId);
    if (!vendor) return bad(res, 404, "Ikke funnet");
    if (!vendor.contactEmail) return bad(res, 400, "Vendor mangler contact_email");
    const baseUrl = (req.headers.origin as string) || `${req.protocol}://${req.get("host")}`;
    try {
      const result = await createExpressAccount(
        { vendorId: vendor.id, email: vendor.contactEmail, countryCode: vendor.countryCode, businessName: vendor.name },
        `${baseUrl}/admin/nettbutikk/marketplace?stripe=ok&vendor=${vendor.id}`,
        `${baseUrl}/admin/nettbutikk/marketplace?stripe=refresh&vendor=${vendor.id}`,
      );
      await setStripeAccount(vendor.id, tenantId, {
        stripeAccountId: result.stripeAccountId,
        chargesEnabled: result.mock,
        payoutsEnabled: result.mock,
      });
      res.json({ onboardingUrl: result.onboardingUrl, stripeAccountId: result.stripeAccountId, mock: result.mock });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.post("/api/admin/marketplace/vendors/:id/stripe/refresh", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const vendor = await getVendor(req.params.id, tenantId);
    if (!vendor) return bad(res, 404, "Ikke funnet");
    if (!vendor.stripeAccountId) return bad(res, 400, "Ingen Stripe-konto for vendor");
    try {
      const status = await fetchAccountStatus(vendor.stripeAccountId);
      const updated = await setStripeAccount(vendor.id, tenantId, {
        stripeAccountId: vendor.stripeAccountId,
        chargesEnabled: status.chargesEnabled,
        payoutsEnabled: status.payoutsEnabled,
      });
      res.json(updated);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  // -------------------------------------------------------------------
  // VENDOR USERS (invite-flow).
  // -------------------------------------------------------------------
  app.get("/api/admin/marketplace/vendors/:id/users", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    if (!(await vendorBelongsToTenant(req.params.id, tenantId))) return bad(res, 404, "Ikke funnet");
    const items = await listVendorUsers(req.params.id);
    res.json({ items });
  });

  app.post("/api/admin/marketplace/vendors/:id/users", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    if (!(await vendorBelongsToTenant(req.params.id, tenantId))) return bad(res, 404, "Ikke funnet");
    const parsed = insertVendorUserSchema.safeParse({ ...req.body, vendorId: req.params.id });
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    try {
      const result = await inviteVendorUser(req.params.id, parsed.data.email, parsed.data.role);
      // I prod ville vi sendt invite-mail via Resend her. MVP-1: returner token i payload.
      res.status(201).json({
        user: result.user,
        inviteToken: result.inviteToken,
        inviteUrl: `/vendor/aktiver/${result.inviteToken}`,
      });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  // -------------------------------------------------------------------
  // KYC.
  // -------------------------------------------------------------------
  app.get("/api/admin/marketplace/kyc/pending", requireAdmin, async (req, res) => {
    const items = await listPendingKyc(tenantIdFor(req));
    res.json({ items });
  });

  app.get("/api/admin/marketplace/vendors/:id/kyc", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    if (!(await vendorBelongsToTenant(req.params.id, tenantId))) return bad(res, 404, "Ikke funnet");
    const items = await listKycDocs(req.params.id);
    res.json({ items });
  });

  app.post("/api/admin/marketplace/vendors/:id/kyc", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    if (!(await vendorBelongsToTenant(req.params.id, tenantId))) return bad(res, 404, "Ikke funnet");
    const parsed = insertVendorKycDocSchema.safeParse({ ...req.body, vendorId: req.params.id });
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    try {
      const row = await uploadKycDoc({
        ...parsed.data,
        status: parsed.data.status ?? "uploaded",
        contentType: parsed.data.contentType ?? null,
        sizeBytes: parsed.data.sizeBytes ?? null,
      } as Parameters<typeof uploadKycDoc>[0]);
      res.status(201).json(row);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.post("/api/admin/marketplace/kyc/:docId/review", requireAdmin, async (req, res) => {
    const parsed = z.object({
      decision: z.enum(["approved", "rejected"]),
      note: z.string().optional().nullable(),
    }).safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    // Tenant-isolasjon: doc → vendor → tenant. Hindrer cross-tenant
    // mutasjon (IDOR) selv om docId-gjetting skulle være mulig.
    const tenantId = tenantIdFor(req);
    const { vendorKycDocs } = await import("@shared/schema");
    const docRows = await db.select({ vendorId: vendorKycDocs.vendorId })
      .from(vendorKycDocs).where(eq(vendorKycDocs.id, req.params.docId)).limit(1);
    if (!docRows[0]) return bad(res, 404, "Ikke funnet");
    if (!(await vendorBelongsToTenant(docRows[0].vendorId, tenantId))) return bad(res, 404, "Ikke funnet");
    const reviewerId = (req.session?.userId as string) ?? "system";
    const row = await reviewKycDoc(req.params.docId, parsed.data.decision, reviewerId, parsed.data.note ?? null);
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  // -------------------------------------------------------------------
  // COMMISSION RULES.
  // -------------------------------------------------------------------
  app.get("/api/admin/marketplace/commission-rules", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const vendorId = typeof req.query.vendorId === "string" ? req.query.vendorId : undefined;
    if (vendorId && !(await vendorBelongsToTenant(vendorId, tenantId))) return bad(res, 404, "Ikke funnet");
    const items = await listCommissionRules(tenantId, vendorId);
    res.json({ items });
  });

  app.post("/api/admin/marketplace/commission-rules", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const parsed = insertVendorCommissionRuleSchema.safeParse({ ...req.body, tenantId });
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    if (!(await vendorBelongsToTenant(parsed.data.vendorId, tenantId))) return bad(res, 404, "Vendor ikke funnet");
    try {
      const row = await upsertCommissionRule(parsed.data);
      res.status(201).json(row);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.delete("/api/admin/marketplace/commission-rules/:id", requireAdmin, async (req, res) => {
    const ok = await deleteCommissionRule(req.params.id, tenantIdFor(req));
    if (!ok) return bad(res, 404, "Ikke funnet");
    res.status(204).end();
  });

  // -------------------------------------------------------------------
  // PAYOUTS.
  // -------------------------------------------------------------------
  app.get("/api/admin/marketplace/payouts", requireAdmin, async (req, res) => {
    const vendorId = typeof req.query.vendorId === "string" ? req.query.vendorId : undefined;
    const items = await listPayouts(tenantIdFor(req), vendorId);
    res.json({ items });
  });

  app.get("/api/admin/marketplace/payouts/:id", requireAdmin, async (req, res) => {
    const data = await getPayoutWithLines(req.params.id, tenantIdFor(req));
    if (!data) return bad(res, 404, "Ikke funnet");
    res.json(data);
  });

  app.post("/api/admin/marketplace/payouts/aggregate", requireAdmin, async (req, res) => {
    const parsed = z.object({
      periodStart: z.string(),
      periodEnd: z.string(),
    }).safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const triggeredBy = (req.session?.userId as string) ?? "admin";
    try {
      const result = await aggregateVendorPayouts({
        tenantId: tenantIdFor(req),
        periodStart: new Date(parsed.data.periodStart),
        periodEnd: new Date(parsed.data.periodEnd),
        triggeredBy,
      });
      res.json(result);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.post("/api/admin/marketplace/payouts/:id/trigger", requireAdmin, async (req, res) => {
    const triggeredBy = (req.session?.userId as string) ?? "admin";
    try {
      const row = await triggerVendorPayout(req.params.id, tenantIdFor(req), triggeredBy);
      if (!row) return bad(res, 404, "Ikke funnet");
      res.json(row);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  // -------------------------------------------------------------------
  // PAYOUT-RAPPORT (PDF). Generer eller hent signert URL.
  // -------------------------------------------------------------------
  app.post("/api/admin/marketplace/payouts/:id/report", requireAdmin, async (req, res) => {
    try {
      const { generatePayoutReport } = await import("../services/marketplace/payout-pdf");
      const result = await generatePayoutReport(req.params.id, tenantIdFor(req));
      res.json({ pdfKey: result.pdfKey, payout: result.payout });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.get("/api/admin/marketplace/payouts/:id/report", requireAdmin, async (req, res) => {
    try {
      const { getPayoutReportUrl } = await import("../services/marketplace/payout-pdf");
      const url = await getPayoutReportUrl(req.params.id, tenantIdFor(req));
      if (!url) return bad(res, 404, "Rapport ikke generert");
      res.json({ url });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.post("/api/admin/marketplace/reports/monthly", requireAdmin, async (req, res) => {
    const parsed = z.object({
      periodStart: z.string(),
      periodEnd: z.string(),
    }).safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    try {
      const { generateMonthlyReports } = await import("../services/marketplace/payout-pdf");
      const result = await generateMonthlyReports(
        tenantIdFor(req),
        new Date(parsed.data.periodStart),
        new Date(parsed.data.periodEnd),
      );
      res.json(result);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });
}
