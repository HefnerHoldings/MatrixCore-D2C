// Task #2492 — Admin-API for Marketplace MVP-1.
// Vendor-CRUD, KYC-godkjenning, kommisjons-regler, payout-oversikt og
// manuell payout-trigger. Alle endepunkter scopes til kallerens tenantId
// — vendor/payout/regel-mutasjoner verifiserer at ressursen tilhører
// tenant før oppdatering (IDOR-vern).

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { eq, and, desc, or, ilike, sql, isNull } from "drizzle-orm";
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
  automationRuns,
} from "@shared/schema";
import {
  retryFulfillmentSplitRow,
  markFulfillmentSplitManuallyHandled,
} from "../scheduler/fulfillment-split-retry";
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

  // -------------------------------------------------------------------
  // Task #2873 — PAYOUT-RAPPORT (CSV). Maskinlesbar variant for regnskap.
  // -------------------------------------------------------------------
  app.post("/api/admin/marketplace/payouts/:id/report.csv", requireAdmin, async (req, res) => {
    try {
      const { generatePayoutCsv } = await import("../services/marketplace/payout-csv");
      const result = await generatePayoutCsv(req.params.id, tenantIdFor(req));
      await db.update(vendorPayouts)
        .set({ reportCsvKey: result.csvKey, updatedAt: new Date() })
        .where(and(eq(vendorPayouts.id, req.params.id), eq(vendorPayouts.tenantId, tenantIdFor(req))));
      res.json({ csvKey: result.csvKey, payout: result.payout });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.get("/api/admin/marketplace/payouts/:id/report.csv", requireAdmin, async (req, res) => {
    try {
      const { buildPayoutCsvBuffer } = await import("../services/marketplace/payout-csv");
      const buf = await buildPayoutCsvBuffer(req.params.id, tenantIdFor(req));
      if (!buf) return bad(res, 404, "Ikke funnet");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="payout-${req.params.id}.csv"`);
      res.send(buf);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  // -------------------------------------------------------------------
  // Task #2873 — PAYOUT AUDIT-LOG. Read-only fra admin (vendor + app).
  // -------------------------------------------------------------------
  app.get("/api/admin/marketplace/audit", requireAdmin, async (req, res) => {
    try {
      const { listPayoutAudit } = await import("../services/marketplace/audit");
      const subjectKind = req.query.subjectKind as "vendor" | "app_developer" | undefined;
      const subjectId = typeof req.query.subjectId === "string" ? req.query.subjectId : undefined;
      const payoutId = typeof req.query.payoutId === "string" ? req.query.payoutId : undefined;
      const limit = Number(req.query.limit) || 200;
      const items = await listPayoutAudit(tenantIdFor(req), { subjectKind, subjectId, payoutId }, limit);
      res.json({ items });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  // -------------------------------------------------------------------
  // Task #2873 — KYC-status. Sjekk + manuell complete/hold-toggling.
  // -------------------------------------------------------------------
  app.get("/api/admin/marketplace/vendors/:id/kyc-status", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const vendor = await getVendor(req.params.id, tenantId);
    if (!vendor) return bad(res, 404, "Ikke funnet");
    const { checkVendorKyc } = await import("../services/marketplace/kyc-gate");
    const check = await checkVendorKyc(vendor);
    res.json({
      ok: check.ok,
      reason: check.reason ?? null,
      missing: check.missing ?? [],
      kycCompletedAt: vendor.kycCompletedAt,
      payoutHoldReason: vendor.payoutHoldReason,
    });
  });

  app.post("/api/admin/marketplace/vendors/:id/kyc-complete", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const vendor = await getVendor(req.params.id, tenantId);
    if (!vendor) return bad(res, 404, "Ikke funnet");
    const { maybeMarkVendorKycCompleted, checkVendorKyc } = await import("../services/marketplace/kyc-gate");
    await maybeMarkVendorKycCompleted(vendor.id);
    const refreshed = await getVendor(req.params.id, tenantId);
    const check = await checkVendorKyc(refreshed!);
    res.json({ vendor: refreshed, ok: check.ok, reason: check.reason ?? null });
  });

  app.post("/api/admin/marketplace/vendors/:id/payout-hold", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    if (!(await vendorBelongsToTenant(req.params.id, tenantId))) return bad(res, 404, "Ikke funnet");
    const parsed = z.object({ reason: z.string().nullable() }).safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const updated = await updateVendor(req.params.id, tenantId, { payoutHoldReason: parsed.data.reason });
    res.json(updated);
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

  // -------------------------------------------------------------------
  // Task #2997 — Utsatte fulfillment-splittinger.
  // -------------------------------------------------------------------
  // Når checkout-pipelinen committer en ordre uten å kunne kjøre
  // vendor-splittet (vendor inactive / KYC pending / payouts deaktivert)
  // skrives en intensjons-rad i `automation_runs` med
  // kind='fulfillment_split_retry'. Bakgrunnsjobben prøver på nytt; her
  // får drift se hva som henger og kan trigge en re-kjøring manuelt.
  //
  // Scope: filtrerer på request-frontId (eller globalt for super-admin
  // uten front-binding). I tillegg matcher vi `details->>'tenantId'` mot
  // requester-tenant så vi ikke lekker rader på tvers av tenants.
  app.get("/api/admin/marketplace/fulfillment-split-retries", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const frontId = req.front?.front?.id ?? null;
      const statusRaw = (req.query.status as string)?.trim();
      const allowedStatus = new Set(["pending", "failed", "completed"]);
      const status = statusRaw && allowedStatus.has(statusRaw) ? statusRaw : undefined;
      const search = (req.query.search as string)?.trim();
      const limit = Math.min(parseInt((req.query.limit as string) ?? "50", 10) || 50, 200);
      const offset = Math.max(parseInt((req.query.offset as string) ?? "0", 10) || 0, 0);

      const cond = and(
        eq(automationRuns.kind, "fulfillment_split_retry"),
        status ? eq(automationRuns.status, status) : undefined,
        frontId
          ? or(eq(automationRuns.frontId, frontId), isNull(automationRuns.frontId))
          : undefined,
        // Tenant-isolasjon via JSON-detaljene. Eldre rader uten tenantId
        // i details vises kun for super-admin uten front-binding.
        tenantId
          ? sql`(${automationRuns.details}->>'tenantId') = ${tenantId}`
          : undefined,
        search
          ? or(
              ilike(automationRuns.referenceId, `%${search}%`),
              sql`(${automationRuns.details}->>'vendorId') ILIKE ${"%" + search + "%"}`,
            )
          : undefined,
      );

      const [rows, totalRow] = await Promise.all([
        db.select().from(automationRuns).where(cond)
          .orderBy(desc(automationRuns.startedAt))
          .limit(limit).offset(offset),
        db.select({ c: sql<number>`count(*)::int` }).from(automationRuns).where(cond),
      ]);

      const items = rows.map((r) => {
        const d = (r.details ?? {}) as Record<string, unknown>;
        return {
          id: r.id,
          orderId: r.referenceId,
          status: r.status,
          attempts: typeof d.attempts === "number" ? d.attempts : 0,
          vendorId: (d.vendorId as string | undefined) ?? null,
          code: (d.code as string | undefined) ?? null,
          errorMessage: r.errorMessage,
          lastAttemptAt: (d.lastAttemptAt as string | null | undefined) ?? null,
          startedAt: r.startedAt,
          finishedAt: r.finishedAt,
          fatal: d.fatal === true,
          exhausted: d.exhausted === true,
        };
      });
      res.json({ items, total: totalRow[0]?.c ?? items.length });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  // Task #3002 — Bulk-aksjoner. Drift kan markere flere rader på en
  // gang ("Prøv på nytt valgte" / "Markér håndtert"). Vi verifiserer
  // tenant-eierskap pr. id og returnerer en outcome-liste så UI-en
  // kan vise hvilke som lyktes / feilet. Maks 100 rader pr request
  // for å unngå at en uheldig knappetrykk binder serveren lenge.
  async function loadOwnedSplitRetries(ids: string[], tenantId: string) {
    if (ids.length === 0) return [] as Array<{ id: string; details: unknown }>;
    const rows = await db.select({
      id: automationRuns.id,
      kind: automationRuns.kind,
      details: automationRuns.details,
    }).from(automationRuns).where(eq(automationRuns.kind, "fulfillment_split_retry"));
    const idSet = new Set(ids);
    return rows
      .filter((r) => idSet.has(r.id))
      .filter((r) => {
        const rowTenant = ((r.details ?? {}) as Record<string, unknown>).tenantId;
        return !rowTenant || rowTenant === tenantId;
      });
  }

  const bulkSchema = z.object({
    ids: z.array(z.string().uuid()).min(1).max(100),
  });

  // Task #3008 — Vendor-aggregat over utsatte splitter. Gir drift en
  // oversikt over hvor lenge hver vendor har hatt problemer slik at de
  // kan prioritere hvem de skal ringe først. Trend-feltet er en 24-bin
  // hourly histogram over pending+failed startedAt i de siste 24 timene
  // (eldst → nyest), egnet for en liten sparkline i UI.
  app.get("/api/admin/marketplace/fulfillment-split-retries/by-vendor", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const frontId = req.front?.front?.id ?? null;
      const now = Date.now();
      const twentyFourHoursAgo = new Date(now - 24 * 60 * 60 * 1000);

      const cond = and(
        eq(automationRuns.kind, "fulfillment_split_retry"),
        frontId
          ? or(eq(automationRuns.frontId, frontId), isNull(automationRuns.frontId))
          : undefined,
        tenantId
          ? sql`(${automationRuns.details}->>'tenantId') = ${tenantId}`
          : undefined,
        // Hent kun rader vi trenger: alt som ikke er fullført, eller alt
        // som er innenfor 24t-vinduet (for trend-bins). Et "completed"-
        // rad fra i fjor er irrelevant.
        or(
          sql`${automationRuns.status} IN ('pending','failed')`,
          sql`${automationRuns.startedAt} >= ${twentyFourHoursAgo}`,
        ),
      );

      const rows = await db.select({
        status: automationRuns.status,
        startedAt: automationRuns.startedAt,
        details: automationRuns.details,
      }).from(automationRuns).where(cond);

      type Bucket = {
        vendorId: string | null;
        pendingCount: number;
        failedCount: number;
        oldestStartedAt: Date | null;
        trend: number[]; // 24 bins, index 0 = 23-24h ago, 23 = 0-1h ago
      };
      const byVendor = new Map<string, Bucket>();
      for (const r of rows) {
        const vendorId = ((r.details ?? {}) as Record<string, unknown>).vendorId as string | undefined ?? null;
        const key = vendorId ?? "__unknown__";
        let b = byVendor.get(key);
        if (!b) {
          b = { vendorId, pendingCount: 0, failedCount: 0, oldestStartedAt: null, trend: Array(24).fill(0) };
          byVendor.set(key, b);
        }
        if (r.status === "pending" || r.status === "failed") {
          if (r.status === "pending") b.pendingCount += 1;
          else b.failedCount += 1;
          if (!b.oldestStartedAt || r.startedAt < b.oldestStartedAt) {
            b.oldestStartedAt = r.startedAt;
          }
        }
        const startedMs = new Date(r.startedAt).getTime();
        const hoursAgo = (now - startedMs) / (60 * 60 * 1000);
        if (hoursAgo >= 0 && hoursAgo < 24 && (r.status === "pending" || r.status === "failed")) {
          const binFromNow = Math.floor(hoursAgo); // 0 = sist time, 23 = 23-24t siden
          const idx = 23 - binFromNow; // venstre → eldst
          if (idx >= 0 && idx < 24) b.trend[idx] += 1;
        }
      }

      // Slå opp vendor-navn for de id-ene vi faktisk har.
      const vendorIds = Array.from(byVendor.values())
        .map((b) => b.vendorId).filter((v): v is string => !!v);
      const nameMap = new Map<string, string>();
      if (vendorIds.length > 0) {
        const vrows = await db.select({ id: vendors.id, name: vendors.name })
          .from(vendors)
          .where(and(eq(vendors.tenantId, tenantId), sql`${vendors.id} = ANY(${vendorIds})`));
        for (const v of vrows) nameMap.set(v.id, v.name);
      }

      const items = Array.from(byVendor.values())
        // Skjul rader uten åpne pending/failed (de havnet kun i 24t-vinduet
        // som "completed" — irrelevante her).
        .filter((b) => b.pendingCount + b.failedCount > 0)
        .map((b) => ({
          vendorId: b.vendorId,
          vendorName: b.vendorId ? (nameMap.get(b.vendorId) ?? null) : null,
          pendingCount: b.pendingCount,
          failedCount: b.failedCount,
          oldestStartedAt: b.oldestStartedAt ? b.oldestStartedAt.toISOString() : null,
          oldestAgeSeconds: b.oldestStartedAt
            ? Math.max(0, Math.floor((now - new Date(b.oldestStartedAt).getTime()) / 1000))
            : null,
          trend24h: b.trend,
        }))
        .sort((a, b) => {
          // Eldste utsatte først — det er den drift bør ringe.
          const aAge = a.oldestAgeSeconds ?? 0;
          const bAge = b.oldestAgeSeconds ?? 0;
          if (bAge !== aAge) return bAge - aAge;
          return (b.pendingCount + b.failedCount) - (a.pendingCount + a.failedCount);
        });

      res.json({ items, generatedAt: new Date(now).toISOString() });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.post("/api/admin/marketplace/fulfillment-split-retries/bulk-retry", requireAdmin, async (req, res) => {
    const parsed = bulkSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    try {
      const tenantId = tenantIdFor(req);
      const owned = await loadOwnedSplitRetries(parsed.data.ids, tenantId);
      const ownedIds = new Set(owned.map((r) => r.id));
      const results: Array<{ id: string; ok: boolean; outcome?: string; error?: string }> = [];
      for (const id of parsed.data.ids) {
        if (!ownedIds.has(id)) {
          results.push({ id, ok: false, error: "Ikke funnet" });
          continue;
        }
        try {
          const r = await retryFulfillmentSplitRow(id);
          if (!r) results.push({ id, ok: false, error: "Ikke funnet" });
          else results.push({ id, ok: true, outcome: r.outcome, error: r.errorMessage ?? undefined });
        } catch (err) {
          results.push({ id, ok: false, error: (err as Error).message });
        }
      }
      const summary = {
        total: results.length,
        completed: results.filter((r) => r.outcome === "completed").length,
        deferred: results.filter((r) => r.outcome === "deferred").length,
        failed: results.filter((r) => r.outcome === "failed").length,
        errors: results.filter((r) => !r.ok).length,
      };
      res.json({ results, summary });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.post("/api/admin/marketplace/fulfillment-split-retries/bulk-mark-handled", requireAdmin, async (req, res) => {
    const parsed = bulkSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    try {
      const tenantId = tenantIdFor(req);
      const actorId = (req.session?.userId as string) ?? "admin";
      const owned = await loadOwnedSplitRetries(parsed.data.ids, tenantId);
      const ownedIds = new Set(owned.map((r) => r.id));
      const results: Array<{ id: string; ok: boolean; error?: string }> = [];
      for (const id of parsed.data.ids) {
        if (!ownedIds.has(id)) {
          results.push({ id, ok: false, error: "Ikke funnet" });
          continue;
        }
        try {
          const r = await markFulfillmentSplitManuallyHandled(id, actorId);
          if (!r) results.push({ id, ok: false, error: "Ikke funnet" });
          else results.push({ id, ok: true });
        } catch (err) {
          results.push({ id, ok: false, error: (err as Error).message });
        }
      }
      const summary = {
        total: results.length,
        handled: results.filter((r) => r.ok).length,
        errors: results.filter((r) => !r.ok).length,
      };
      res.json({ results, summary });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.post("/api/admin/marketplace/fulfillment-split-retries/:id/retry", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      // Verifiser at raden tilhører kallerens tenant før vi rører den.
      const [existing] = await db.select({
        id: automationRuns.id,
        kind: automationRuns.kind,
        details: automationRuns.details,
      }).from(automationRuns).where(eq(automationRuns.id, req.params.id)).limit(1);
      if (!existing || existing.kind !== "fulfillment_split_retry") return bad(res, 404, "Ikke funnet");
      const rowTenant = ((existing.details ?? {}) as Record<string, unknown>).tenantId;
      if (rowTenant && rowTenant !== tenantId) return bad(res, 404, "Ikke funnet");

      const result = await retryFulfillmentSplitRow(req.params.id);
      if (!result) return bad(res, 404, "Ikke funnet");
      res.json(result);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });
}
