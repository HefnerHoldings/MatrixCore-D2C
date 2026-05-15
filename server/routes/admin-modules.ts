// Task #337 — CRUD-endepunkt for de syv admin-sidene som tidligere
// rendret hardkodede arrays. Hver ressurs er scoped på `frontId` og
// returnerer paginert listeresultat for storage-tunge sider.
import type { Express, Request, Response } from "express";
import { and, desc, eq, gte, ilike, isNull, or, sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { z } from "zod";
// Task #655 — Forhåndsvis rapport-output før admin lagrer.
import {
  generateReportPreview,
  REPORT_DATA_SOURCES,
} from "../scheduler/report-definitions-runner";
import {
  listCommissions as listAffiliateCommissions,
  listPayouts as listAffiliatePayouts,
  createPayoutForPeriod as createAffiliatePayout,
  markPayout as markAffiliatePayout,
  ensurePartnerConfig as ensureAffiliateConfig,
} from "../services/affiliate-commission-service";
import { customers } from "@shared/schema";
import {
  loyaltyPrograms,
  loyaltyRewards,
  loyaltyTierConfigs,
  affiliateCommissions,
  affiliatePartnerConfigs,
  affiliatePayouts,
  partners,
  insertLoyaltyProgramSchema,
  insertLoyaltyRewardSchema,
  insertLoyaltyTierConfigSchema,
  insertAffiliatePartnerConfigSchema,
  insertAffiliatePayoutSchema,
  contentPipelines,
  insertContentPipelineSchema,
  smsFlows,
  smsFlowSteps,
  insertSmsFlowSchema,
  insertSmsFlowStepSchema,
  reportDefinitions,
  insertReportDefinitionSchema,
  giftCardDesigns,
  insertGiftCardDesignSchema,
  giftCardReminderSettings,
  insertGiftCardReminderSettingsSchema,
  DEFAULT_GIFT_CARD_REMINDER_THRESHOLDS,
  DEFAULT_GIFT_CARD_REMINDER_SUBJECT,
  DEFAULT_GIFT_CARD_REMINDER_HTML,
  DEFAULT_GIFT_CARD_REMINDER_TEXT,
  discountDefinitions,
  insertDiscountDefinitionSchema,
  sourceHealthChecks,
  insertSourceHealthCheckSchema,
  snippetDefinitions,
  insertSnippetDefinitionSchema,
  // Task #636 — automation runtime (flows + run-history).
  automationFlows,
  automationRuns,
  insertAutomationFlowSchema,
  systemSettings,
  SYSTEM_SETTING_KEYS,
  giftCardReminderEconomicsSchema,
  DEFAULT_GIFT_CARD_REMINDER_ECONOMICS,
} from "@shared/schema";

// Cache for /api/snippets/active — 5 minutter pr. host (Task #394).
type SnippetCacheEntry = {
  expiresAt: number;
  payload: Array<{ id: string; name: string; provider: string; location: string; payload: string }>;
};
const snippetActiveCache = new Map<string, SnippetCacheEntry>();
const SNIPPET_CACHE_MS = 5 * 60 * 1000;

function invalidateSnippetCache(): void {
  snippetActiveCache.clear();
}

// Hjelper: hent gjeldende front-id fra request (kan være null = global).
function getFrontId(req: Request): string | null {
  return req.front?.front?.id ?? null;
}

// Task #793 — IDOR-vakt for front-scopede ressurser. GET-listene filtrerer
// allerede på frontId med fallback til globale NULL-rader, men PATCH/DELETE
// må verifisere at den faktiske raden tilhører requester-fronten før vi
// muterer/sletter — ellers kan en admin med kjent UUID skrive på tvers av
// fronter. Returnerer 404 ved mismatch (ikke 403) for å ikke lekke
// eksistens. Globale rader (frontId IS NULL) krever en eksplisitt
// super-admin uten front-binding for mutasjon.
async function loadOwnedRow<T extends { id: string; frontId: string | null }>(
  req: Request,
  table: any,
  idCol: any,
): Promise<T | null> {
  const id = req.params.id;
  if (!id) return null;
  const [row] = (await db.select().from(table).where(eq(idCol, id)).limit(1)) as T[];
  if (!row) return null;
  const frontId = getFrontId(req);
  if (frontId && row.frontId === frontId) return row;
  if (!frontId && !row.frontId) return row;
  return null;
}

// Hjelper: fjerner frontId fra patch-payload slik at klienten ikke kan
// flytte en rad mellom fronter via en oppdatering.
function stripFrontId<T extends Record<string, unknown>>(data: T): Omit<T, "frontId"> {
  const { frontId: _ignored, ...rest } = data;
  return rest;
}

// Task #793 — Tving server-utledet frontId for POST/preview. Front-bundne
// admins kan ikke spoofe `body.frontId` for å skrive på en annen front:
// hvis requester har en frontId vinner alltid den. Kun "super-admin"
// uten front-binding (getFrontId === null) kan eksplisitt sette frontId
// i payload (typisk for global seeding eller cross-front verktøy).
function resolveFrontIdForWrite(req: Request, body: Record<string, unknown>): string | null {
  const requesterFrontId = getFrontId(req);
  if (requesterFrontId) return requesterFrontId;
  const bodyFrontId = typeof body?.frontId === "string" ? body.frontId : null;
  return bodyFrontId;
}

// Hjelper: parser pagineringsparametre. Standard 25/side iht. spec.
function parsePagination(req: Request): { page: number; pageSize: number; offset: number } {
  const page = Math.max(1, parseInt((req.query.page as string) ?? "1", 10) || 1);
  const pageSize = Math.min(200, Math.max(1, parseInt((req.query.pageSize as string) ?? "25", 10) || 25));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

// Hjelper: standard logge- og feilrespons.
function fail(res: Response, scope: string, err: unknown, status = 500): void {
  const msg = err instanceof Error ? err.message : String(err);
  logger.error("AdminModules", `${scope}: ${msg}`);
  res.status(status).json({ error: msg });
}

export function registerAdminModulesRoutes(app: Express): void {
  // =================================================================
  // 1. LOJALITETSPROGRAM — programs + rewards
  // =================================================================
  app.get("/api/admin/loyalty/programs", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const search = (req.query.search as string)?.trim();
      const { page, pageSize, offset } = parsePagination(req);

      const cond = and(
        frontId ? or(eq(loyaltyPrograms.frontId, frontId), isNull(loyaltyPrograms.frontId)) : undefined,
        search ? ilike(loyaltyPrograms.name, `%${search}%`) : undefined,
      );

      const [rows, totalRow] = await Promise.all([
        db.select().from(loyaltyPrograms).where(cond).orderBy(desc(loyaltyPrograms.createdAt)).limit(pageSize).offset(offset),
        db.select({ c: sql<number>`count(*)::int` }).from(loyaltyPrograms).where(cond),
      ]);
      res.json({ rows, page, pageSize, total: totalRow[0]?.c ?? 0 });
    } catch (err) { fail(res, "GET loyalty/programs", err); }
  });

  app.post("/api/admin/loyalty/programs", requireAdmin, async (req, res) => {
    try {
      const parsed = insertLoyaltyProgramSchema.safeParse({ ...req.body, frontId: resolveFrontIdForWrite(req, req.body) });
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(loyaltyPrograms).values(parsed.data).returning();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST loyalty/programs", err); }
  });

  app.patch("/api/admin/loyalty/programs/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedRow<typeof loyaltyPrograms.$inferSelect>(req, loyaltyPrograms, loyaltyPrograms.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      const parsed = insertLoyaltyProgramSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.update(loyaltyPrograms).set({ ...stripFrontId(parsed.data), updatedAt: new Date() }).where(eq(loyaltyPrograms.id, owned.id)).returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json(row);
    } catch (err) { fail(res, "PATCH loyalty/programs", err); }
  });

  app.delete("/api/admin/loyalty/programs/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedRow<typeof loyaltyPrograms.$inferSelect>(req, loyaltyPrograms, loyaltyPrograms.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      await db.delete(loyaltyRewards).where(eq(loyaltyRewards.programId, owned.id));
      await db.delete(loyaltyPrograms).where(eq(loyaltyPrograms.id, owned.id));
      res.status(204).end();
    } catch (err) { fail(res, "DELETE loyalty/programs", err); }
  });

  app.get("/api/admin/loyalty/rewards", requireAdmin, async (req, res) => {
    try {
      // Task #793 — Belønninger må alltid scopes via et eid program for å
      // ikke lekke andre fronters belønninger. Krever en `programId` som
      // requester faktisk eier (eller globale rader for super-admin).
      const programId = (req.query.programId as string | undefined)?.trim();
      if (!programId) return res.status(400).json({ error: "programId er påkrevd" });
      if (!(await assertProgramOwned(req, programId))) {
        return res.status(404).json({ error: "Ikke funnet" });
      }
      const rows = await db.select().from(loyaltyRewards).where(eq(loyaltyRewards.programId, programId)).orderBy(desc(loyaltyRewards.createdAt));
      res.json({ rows });
    } catch (err) { fail(res, "GET loyalty/rewards", err); }
  });

  // Task #793 — Bekreft at et loyalty_program tilhører requester-fronten.
  // Brukes for loyalty_rewards (uten egen frontId) for å hindre IDOR.
  async function assertProgramOwned(req: Request, programId: string): Promise<boolean> {
    const [program] = await db.select().from(loyaltyPrograms).where(eq(loyaltyPrograms.id, programId)).limit(1);
    if (!program) return false;
    const frontId = getFrontId(req);
    if (frontId && program.frontId === frontId) return true;
    if (!frontId && !program.frontId) return true;
    return false;
  }

  app.post("/api/admin/loyalty/rewards", requireAdmin, async (req, res) => {
    try {
      const parsed = insertLoyaltyRewardSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      if (!(await assertProgramOwned(req, parsed.data.programId))) {
        return res.status(404).json({ error: "Ikke funnet" });
      }
      const [row] = await db.insert(loyaltyRewards).values(parsed.data).returning();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST loyalty/rewards", err); }
  });

  app.patch("/api/admin/loyalty/rewards/:id", requireAdmin, async (req, res) => {
    try {
      const [reward] = await db.select().from(loyaltyRewards).where(eq(loyaltyRewards.id, req.params.id)).limit(1);
      if (!reward || !(await assertProgramOwned(req, reward.programId))) {
        return res.status(404).json({ error: "Ikke funnet" });
      }
      const parsed = insertLoyaltyRewardSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      // programId kan ikke flyttes — låses til rad-eier.
      const { programId: _ignoreProgramId, ...patchData } = parsed.data as Record<string, unknown>;
      const [row] = await db.update(loyaltyRewards).set(patchData).where(eq(loyaltyRewards.id, reward.id)).returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json(row);
    } catch (err) { fail(res, "PATCH loyalty/rewards", err); }
  });

  app.delete("/api/admin/loyalty/rewards/:id", requireAdmin, async (req, res) => {
    try {
      const [reward] = await db.select().from(loyaltyRewards).where(eq(loyaltyRewards.id, req.params.id)).limit(1);
      if (!reward || !(await assertProgramOwned(req, reward.programId))) {
        return res.status(404).json({ error: "Ikke funnet" });
      }
      await db.delete(loyaltyRewards).where(eq(loyaltyRewards.id, reward.id));
      res.status(204).end();
    } catch (err) { fail(res, "DELETE loyalty/rewards", err); }
  });

  // -----------------------------------------------------------------
  // 1b. LOJALITETS-TIER-KONFIG (Task #453) — poeng-baserte nivåer per
  // program. Adskilt fra `loyalty_tiers` i orders.ts som er bundet til
  // abonnementsplaner og teller fornyelses-sykluser.
  // -----------------------------------------------------------------
  app.get("/api/admin/loyalty/tier-configs", requireAdmin, async (req, res) => {
    try {
      const programId = (req.query.programId as string) || undefined;
      const cond = programId ? eq(loyaltyTierConfigs.programId, programId) : undefined;
      const rows = await db
        .select()
        .from(loyaltyTierConfigs)
        .where(cond)
        .orderBy(loyaltyTierConfigs.programId, loyaltyTierConfigs.sequence);
      res.json({ rows });
    } catch (err) { fail(res, "GET loyalty/tier-configs", err); }
  });

  app.post("/api/admin/loyalty/tier-configs", requireAdmin, async (req, res) => {
    try {
      const parsed = insertLoyaltyTierConfigSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(loyaltyTierConfigs).values(parsed.data).returning();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST loyalty/tier-configs", err); }
  });

  app.patch("/api/admin/loyalty/tier-configs/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertLoyaltyTierConfigSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db
        .update(loyaltyTierConfigs)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(loyaltyTierConfigs.id, req.params.id))
        .returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json(row);
    } catch (err) { fail(res, "PATCH loyalty/tier-configs", err); }
  });

  app.get("/api/admin/loyalty/customers/:customerId/ledger", requireAdmin, async (req, res) => {
    try {
      const customerId = req.params.customerId;
      const limit = Math.min(500, Math.max(1, parseInt((req.query.limit as string) ?? "100", 10) || 100));
      const loyaltySvc = await import("../services/loyalty-service");
      const { loyaltyPointsLedger } = await import("@shared/schema");
      const { users } = await import("@shared/schema/core");
      const safeLimit = Math.min(200, Math.max(1, limit));
      const [snapshot, ledger] = await Promise.all([
        loyaltySvc.getCustomerSnapshot(customerId),
        // Task #1080 — left-join users for å vise hvilken admin som
        // utførte hver manuell justering ("Justert av <navn>").
        db
          .select({
            id: loyaltyPointsLedger.id,
            programId: loyaltyPointsLedger.programId,
            customerId: loyaltyPointsLedger.customerId,
            eventKind: loyaltyPointsLedger.eventKind,
            points: loyaltyPointsLedger.points,
            balanceAfter: loyaltyPointsLedger.balanceAfter,
            orderId: loyaltyPointsLedger.orderId,
            referralId: loyaltyPointsLedger.referralId,
            rewardId: loyaltyPointsLedger.rewardId,
            note: loyaltyPointsLedger.note,
            adminUserId: loyaltyPointsLedger.adminUserId,
            adminUserName: sql<string | null>`coalesce(${users.displayName}, ${users.username})`,
            createdAt: loyaltyPointsLedger.createdAt,
          })
          .from(loyaltyPointsLedger)
          .leftJoin(users, eq(users.id, loyaltyPointsLedger.adminUserId))
          .where(eq(loyaltyPointsLedger.customerId, customerId))
          .orderBy(desc(loyaltyPointsLedger.createdAt))
          .limit(safeLimit),
      ]);
      res.json({
        balance: snapshot.pointsBalance,
        lifetimePoints: snapshot.lifetimePoints,
        currentTier: snapshot.tier,
        nextTier: snapshot.nextTier,
        history: ledger,
      });
    } catch (err) { fail(res, "GET loyalty/customers/:id/ledger", err); }
  });

  app.post("/api/admin/loyalty/customers/:customerId/adjust", requireAdmin, async (req, res) => {
    try {
      const customerId = req.params.customerId;
      const points = Number(req.body?.points);
      const note = String(req.body?.note ?? "").trim();
      if (!Number.isFinite(points) || Math.trunc(points) === 0) {
        return res.status(400).json({ error: "Poeng må være et heltall ulik 0" });
      }
      if (!note) {
        return res.status(400).json({ error: "Notat er påkrevd for manuelle justeringer" });
      }
      const loyaltySvc = await import("../services/loyalty-service");
      const result = await loyaltySvc.manualAdjust({
        customerId,
        points: Math.trunc(points),
        note,
        adminUserId: req.user?.id ?? null,
      });
      res.json({
        success: true,
        balanceAfter: result.balanceAfter,
        ledgerId: result.ledger.id,
      });
    } catch (err) { fail(res, "POST loyalty/customers/:id/adjust", err, 400); }
  });

  app.delete("/api/admin/loyalty/tier-configs/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(loyaltyTierConfigs).where(eq(loyaltyTierConfigs.id, req.params.id));
      res.status(204).end();
    } catch (err) { fail(res, "DELETE loyalty/tier-configs", err); }
  });

  // -----------------------------------------------------------------
  // 1c. AFFILIATES (Task #453) — admin → marked → affiliates: kommisjon
  // per partner per periode + utbetalings-flyt med fakturagrunnlag.
  // -----------------------------------------------------------------

  app.get("/api/admin/affiliates/partners", requireAdmin, async (_req, res) => {
    try {
      const rows = await db
        .select({ id: partners.id, name: partners.name, email: partners.email, isActive: partners.isActive, utmSources: partners.utmSources })
        .from(partners)
        .orderBy(partners.name);
      // Hent eller initialiser config for hver partner — gir front-endet en
      // "always-defined" rad å redigere mot.
      const configs = await db.select().from(affiliatePartnerConfigs);
      const configByPartner = new Map(configs.map((c) => [c.partnerId, c]));
      res.json({
        rows: rows.map((p) => ({
          ...p,
          config: configByPartner.get(p.id) ?? null,
        })),
      });
    } catch (err) { fail(res, "GET affiliates/partners", err); }
  });

  app.put("/api/admin/affiliates/configs/:partnerId", requireAdmin, async (req, res) => {
    try {
      const parsed = insertAffiliatePartnerConfigSchema.partial().safeParse({ ...req.body, partnerId: req.params.partnerId });
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const existing = await ensureAffiliateConfig(req.params.partnerId);
      const [row] = await db
        .update(affiliatePartnerConfigs)
        .set({ ...parsed.data, partnerId: req.params.partnerId, updatedAt: new Date() })
        .where(eq(affiliatePartnerConfigs.id, existing.id))
        .returning();
      res.json(row);
    } catch (err) { fail(res, "PUT affiliates/configs", err); }
  });

  app.get("/api/admin/affiliates/commissions", requireAdmin, async (req, res) => {
    try {
      const rows = await listAffiliateCommissions({
        partnerId: (req.query.partnerId as string) || undefined,
        period: (req.query.period as string) || undefined,
        status: (req.query.status as string) || undefined,
        reviewState: (req.query.reviewState as string) || undefined,
        limit: Number.parseInt((req.query.limit as string) || "200", 10),
      });
      res.json({ rows });
    } catch (err) { fail(res, "GET affiliates/commissions", err); }
  });

  app.get("/api/admin/affiliates/payouts", requireAdmin, async (req, res) => {
    try {
      const rows = await listAffiliatePayouts({
        partnerId: (req.query.partnerId as string) || undefined,
        status: (req.query.status as string) || undefined,
      });
      res.json({ rows });
    } catch (err) { fail(res, "GET affiliates/payouts", err); }
  });

  app.post("/api/admin/affiliates/payouts", requireAdmin, async (req, res) => {
    try {
      const partnerId = String(req.body.partnerId ?? "");
      const period = String(req.body.period ?? "");
      if (!partnerId || !/^\d{4}-\d{2}$/.test(period)) {
        return res.status(400).json({ error: "partnerId og period (YYYY-MM) er påkrevd" });
      }
      const result = await createAffiliatePayout({
        partnerId,
        period,
        invoiceNumber: req.body.invoiceNumber ?? null,
        notes: req.body.notes ?? null,
      });
      if (!result.payout) {
        return res.status(409).json({ error: "Ingen åpne kommisjoner i denne perioden", included: 0 });
      }
      res.status(201).json(result);
    } catch (err) { fail(res, "POST affiliates/payouts", err); }
  });

  // Task #2117 — Manuell gjennomgang av flagged kommisjoner. Admin kan
  // klarere (cleared) eller avvise (rejected) en flagget kommisjon. En
  // klarering går til "approved" så den blir inkludert i neste payout;
  // avvisning går til "void". Skriver audit-spor på begge.
  app.patch("/api/admin/affiliates/commissions/:id", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        action: z.enum(["clear", "reject", "approve"]),
        note: z.string().max(500).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [existing] = await db
        .select()
        .from(affiliateCommissions)
        .where(eq(affiliateCommissions.id, req.params.id))
        .limit(1);
      if (!existing) return res.status(404).json({ error: "not_found" });
      if (existing.status === "paid" || existing.status === "included") {
        return res.status(409).json({ error: "locked", message: "Kommisjonen er allerede inkludert/utbetalt" });
      }
      const next = parsed.data.action === "reject"
        ? { status: "void" as const, reviewState: "rejected" as const }
        : parsed.data.action === "clear"
          ? { status: "approved" as const, reviewState: "cleared" as const }
          : { status: "approved" as const, reviewState: existing.reviewState };
      const [row] = await db
        .update(affiliateCommissions)
        .set({
          status: next.status,
          reviewState: next.reviewState,
          note: parsed.data.note ?? existing.note,
          updatedAt: new Date(),
        })
        .where(eq(affiliateCommissions.id, existing.id))
        .returning();
      const userId = (req as Request).user?.id ?? "unknown";
      await (await import("../audit")).logAuditSystem({
        actor: `admin:${userId}`,
        action: `affiliate.commission.${parsed.data.action}`,
        entityType: "affiliate_commission",
        entityId: existing.id,
        details: {
          previousStatus: existing.status,
          previousReviewState: existing.reviewState,
          nextStatus: row.status,
          nextReviewState: row.reviewState,
          note: parsed.data.note ?? null,
        },
      });
      res.json(row);
    } catch (err) { fail(res, "PATCH affiliates/commissions", err); }
  });

  app.patch("/api/admin/affiliates/payouts/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertAffiliatePayoutSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const updated = await markAffiliatePayout({
        payoutId: req.params.id,
        status: (parsed.data.status ?? "draft") as any,
        invoiceNumber: parsed.data.invoiceNumber ?? undefined,
        recipientName: parsed.data.recipientName ?? undefined,
        orgNumber: parsed.data.orgNumber ?? undefined,
        personalNumber: parsed.data.personalNumber ?? undefined,
        bankAccount: parsed.data.bankAccount ?? undefined,
        notes: parsed.data.notes ?? undefined,
      });
      res.json(updated);
    } catch (err) { fail(res, "PATCH affiliates/payouts", err); }
  });

  // =================================================================
  // 2. CONTENT PIPELINES
  // =================================================================
  app.get("/api/admin/content/pipelines", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const search = (req.query.search as string)?.trim();
      const { page, pageSize, offset } = parsePagination(req);
      const cond = and(
        frontId ? or(eq(contentPipelines.frontId, frontId), isNull(contentPipelines.frontId)) : undefined,
        search ? ilike(contentPipelines.name, `%${search}%`) : undefined,
      );
      const [rows, totalRow] = await Promise.all([
        db.select().from(contentPipelines).where(cond).orderBy(desc(contentPipelines.createdAt)).limit(pageSize).offset(offset),
        db.select({ c: sql<number>`count(*)::int` }).from(contentPipelines).where(cond),
      ]);
      res.json({ rows, page, pageSize, total: totalRow[0]?.c ?? 0 });
    } catch (err) { fail(res, "GET content/pipelines", err); }
  });

  app.post("/api/admin/content/pipelines", requireAdmin, async (req, res) => {
    try {
      const parsed = insertContentPipelineSchema.safeParse({ ...req.body, frontId: resolveFrontIdForWrite(req, req.body) });
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(contentPipelines).values(parsed.data).returning();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST content/pipelines", err); }
  });

  app.patch("/api/admin/content/pipelines/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedRow<typeof contentPipelines.$inferSelect>(req, contentPipelines, contentPipelines.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      const parsed = insertContentPipelineSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.update(contentPipelines).set({ ...stripFrontId(parsed.data), updatedAt: new Date() }).where(eq(contentPipelines.id, owned.id)).returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json(row);
    } catch (err) { fail(res, "PATCH content/pipelines", err); }
  });

  app.delete("/api/admin/content/pipelines/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedRow<typeof contentPipelines.$inferSelect>(req, contentPipelines, contentPipelines.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      await db.delete(contentPipelines).where(eq(contentPipelines.id, owned.id));
      res.status(204).end();
    } catch (err) { fail(res, "DELETE content/pipelines", err); }
  });

  // =================================================================
  // 3. SMS FLOWS — flows + steps + Twilio status
  // =================================================================
  app.get("/api/admin/sms/twilio-status", requireAdmin, async (_req, res) => {
    try {
      const { probeConnector } = await import("../lib/replit-connector");
      const probe = await probeConnector("twilio");
      if (probe.kind !== "ok") return res.json({ connected: false, reason: probe.detail });
      const settings = probe.settings;
      const connected = !!(settings.account_sid && settings.api_key);
      res.json({ connected, accountSid: connected ? settings.account_sid : undefined });
    } catch (err) {
      res.json({ connected: false, reason: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get("/api/admin/sms/flows", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const search = (req.query.search as string)?.trim();
      const { page, pageSize, offset } = parsePagination(req);
      const cond = and(
        frontId ? or(eq(smsFlows.frontId, frontId), isNull(smsFlows.frontId)) : undefined,
        search ? ilike(smsFlows.name, `%${search}%`) : undefined,
      );
      const [rows, totalRow] = await Promise.all([
        db.select().from(smsFlows).where(cond).orderBy(desc(smsFlows.createdAt)).limit(pageSize).offset(offset),
        db.select({ c: sql<number>`count(*)::int` }).from(smsFlows).where(cond),
      ]);
      res.json({ rows, page, pageSize, total: totalRow[0]?.c ?? 0 });
    } catch (err) { fail(res, "GET sms/flows", err); }
  });

  app.post("/api/admin/sms/flows", requireAdmin, async (req, res) => {
    try {
      const parsed = insertSmsFlowSchema.safeParse({ ...req.body, frontId: resolveFrontIdForWrite(req, req.body) });
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(smsFlows).values(parsed.data).returning();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST sms/flows", err); }
  });

  // Task #793 — Bekreft at en sms_flow tilhører requester-fronten. Brukes
  // for sms_flow_steps (uten egen frontId) for å hindre IDOR.
  async function assertFlowOwned(req: Request, flowId: string): Promise<typeof smsFlows.$inferSelect | null> {
    const [flow] = await db.select().from(smsFlows).where(eq(smsFlows.id, flowId)).limit(1);
    if (!flow) return null;
    const frontId = getFrontId(req);
    if (frontId && flow.frontId === frontId) return flow;
    if (!frontId && !flow.frontId) return flow;
    return null;
  }

  app.patch("/api/admin/sms/flows/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedRow<typeof smsFlows.$inferSelect>(req, smsFlows, smsFlows.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      const parsed = insertSmsFlowSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.update(smsFlows).set({ ...stripFrontId(parsed.data), updatedAt: new Date() }).where(eq(smsFlows.id, owned.id)).returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json(row);
    } catch (err) { fail(res, "PATCH sms/flows", err); }
  });

  app.delete("/api/admin/sms/flows/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedRow<typeof smsFlows.$inferSelect>(req, smsFlows, smsFlows.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      await db.delete(smsFlowSteps).where(eq(smsFlowSteps.flowId, owned.id));
      await db.delete(smsFlows).where(eq(smsFlows.id, owned.id));
      res.status(204).end();
    } catch (err) { fail(res, "DELETE sms/flows", err); }
  });

  app.get("/api/admin/sms/flows/:id/steps", requireAdmin, async (req, res) => {
    try {
      const owned = await assertFlowOwned(req, req.params.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      const rows = await db.select().from(smsFlowSteps).where(eq(smsFlowSteps.flowId, owned.id)).orderBy(smsFlowSteps.stepOrder);
      res.json({ rows });
    } catch (err) { fail(res, "GET sms/flows/steps", err); }
  });

  app.post("/api/admin/sms/flows/:id/steps", requireAdmin, async (req, res) => {
    try {
      const owned = await assertFlowOwned(req, req.params.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      const parsed = insertSmsFlowStepSchema.safeParse({ ...req.body, flowId: owned.id });
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(smsFlowSteps).values(parsed.data).returning();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST sms/flows/steps", err); }
  });

  app.delete("/api/admin/sms/steps/:id", requireAdmin, async (req, res) => {
    try {
      const [step] = await db.select().from(smsFlowSteps).where(eq(smsFlowSteps.id, req.params.id)).limit(1);
      if (!step || !(await assertFlowOwned(req, step.flowId))) {
        return res.status(404).json({ error: "Ikke funnet" });
      }
      await db.delete(smsFlowSteps).where(eq(smsFlowSteps.id, step.id));
      res.status(204).end();
    } catch (err) { fail(res, "DELETE sms/steps", err); }
  });

  // =================================================================
  // 4. REPORT DEFINITIONS (planlagte rapporter — egen fra AI-rapporter)
  // =================================================================
  // Task #653 — kolonne-manifest for RapportBygger-drawer-en. Plasseres
  // FØR /:id-rutene slik at den ikke blir tolket som en id.
  app.get("/api/admin/report-definitions/columns", requireAdmin, async (_req, res) => {
    try {
      const { getReportColumnsManifest } = await import("../scheduler/report-definitions-runner");
      res.json({ rows: getReportColumnsManifest() });
    } catch (err) { fail(res, "GET report-definitions/columns", err); }
  });

  app.get("/api/admin/report-definitions", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const search = (req.query.search as string)?.trim();
      const { page, pageSize, offset } = parsePagination(req);
      const cond = and(
        frontId ? or(eq(reportDefinitions.frontId, frontId), isNull(reportDefinitions.frontId)) : undefined,
        search ? ilike(reportDefinitions.name, `%${search}%`) : undefined,
      );
      const [rows, totalRow] = await Promise.all([
        db.select().from(reportDefinitions).where(cond).orderBy(desc(reportDefinitions.createdAt)).limit(pageSize).offset(offset),
        db.select({ c: sql<number>`count(*)::int` }).from(reportDefinitions).where(cond),
      ]);
      res.json({ rows, page, pageSize, total: totalRow[0]?.c ?? 0 });
    } catch (err) { fail(res, "GET report-definitions", err); }
  });

  app.post("/api/admin/report-definitions", requireAdmin, async (req, res) => {
    try {
      const parsed = insertReportDefinitionSchema.safeParse({ ...req.body, frontId: resolveFrontIdForWrite(req, req.body) });
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(reportDefinitions).values(parsed.data).returning();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST report-definitions", err); }
  });

  app.patch("/api/admin/report-definitions/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedRow<typeof reportDefinitions.$inferSelect>(req, reportDefinitions, reportDefinitions.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      const parsed = insertReportDefinitionSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.update(reportDefinitions).set({ ...stripFrontId(parsed.data), updatedAt: new Date() }).where(eq(reportDefinitions.id, owned.id)).returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json(row);
    } catch (err) { fail(res, "PATCH report-definitions", err); }
  });

  app.delete("/api/admin/report-definitions/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedRow<typeof reportDefinitions.$inferSelect>(req, reportDefinitions, reportDefinitions.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      await db.delete(reportDefinitions).where(eq(reportDefinitions.id, owned.id));
      res.status(204).end();
    } catch (err) { fail(res, "DELETE report-definitions", err); }
  });

  // Task #655 — Forhåndsvis rapport-output før lagring/utsending.
  // Body: { dataSource, filters?, format?, name? } → returnerer 5–10
  // sample-rader pluss CSV-tekst, HTML-tabell eller PDF (base64) i tråd
  // med valgt format. Bruker SAMME row-generator som scheduleren slik
  // at preview matcher det som faktisk blir sendt på neste tick.
  app.post("/api/admin/report-definitions/preview", requireAdmin, async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const dataSource = typeof body.dataSource === "string" ? body.dataSource : "";
      if (!dataSource) {
        return res.status(400).json({
          error: `Mangler dataSource. Støttede verdier: ${REPORT_DATA_SOURCES.join(", ")}.`,
        });
      }
      if (!(REPORT_DATA_SOURCES as readonly string[]).includes(dataSource)) {
        return res.status(400).json({
          error: `Ukjent datakilde: "${dataSource}". Støttede verdier: ${REPORT_DATA_SOURCES.join(", ")}.`,
        });
      }
      const limitRaw = typeof body.limit === "number" ? body.limit : Number(body.limit);
      const limit = Number.isFinite(limitRaw) ? limitRaw : undefined;
      const result = await generateReportPreview({
        dataSource,
        filters: body.filters,
        frontId: resolveFrontIdForWrite(req, body),
        format: typeof body.format === "string" ? body.format : undefined,
        name: typeof body.name === "string" ? body.name : undefined,
        limit,
      });
      res.json(result);
    } catch (err) {
      fail(res, "POST report-definitions/preview", err);
    }
  });

  // =================================================================
  // 4b. AUTOMATION FLOWS + AUTOMATION RUNS  (Task #636)
  // =================================================================
  // Disse driver AutomatiseringsBygger-siden og status-pillene i de
  // tre andre admin-modulene (SmsFlows, InnholdsAutomatikk, RapportBygger).
  // Run-history skrives av server/services/automation/run-history.ts og
  // leses kun her — endepunktet er ren read-modell.
  app.get("/api/admin/automation/flows", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const search = (req.query.search as string)?.trim();
      const { page, pageSize, offset } = parsePagination(req);
      const cond = and(
        frontId ? or(eq(automationFlows.frontId, frontId), isNull(automationFlows.frontId)) : undefined,
        search ? ilike(automationFlows.name, `%${search}%`) : undefined,
      );
      const [rows, totalRow] = await Promise.all([
        db.select().from(automationFlows).where(cond).orderBy(desc(automationFlows.createdAt)).limit(pageSize).offset(offset),
        db.select({ c: sql<number>`count(*)::int` }).from(automationFlows).where(cond),
      ]);
      // Task #1314 — Berik flow-listen med `currentFailureStreak` slik at
      // UI-en kan vise samme streak-tall som Orb-varselet uten å åpne
      // kjørings-loggen. Vi henter de ~20 nyeste runs per flow i parallel
      // (pageSize er typisk 25, så ≤25 små indekserte queries) og kjører
      // de gjennom samme `computeFailureStreak`-helper som
      // automation-runner-en bruker — UI og notifikasjon må alltid være
      // enige om streak-tellingen.
      const STREAK_WINDOW = 20;
      const { computeFailureStreak } = await import("../services/automation/failure-streak");
      const streakByFlow = new Map<string, number>();
      await Promise.all(rows.map(async (f) => {
        const recent = await db
          .select({ id: automationRuns.id, status: automationRuns.status })
          .from(automationRuns)
          .where(and(
            eq(automationRuns.kind, "automation_flow"),
            eq(automationRuns.referenceId, f.id),
          ))
          .orderBy(desc(automationRuns.startedAt))
          .limit(STREAK_WINDOW);
        streakByFlow.set(f.id, computeFailureStreak(recent.map((r) => ({ id: r.id, status: r.status }))));
      }));
      const enriched = rows.map((r) => ({ ...r, currentFailureStreak: streakByFlow.get(r.id) ?? 0 }));
      res.json({ rows: enriched, page, pageSize, total: totalRow[0]?.c ?? 0 });
    } catch (err) { fail(res, "GET automation/flows", err); }
  });

  app.post("/api/admin/automation/flows", requireAdmin, async (req, res) => {
    try {
      const parsed = insertAutomationFlowSchema.safeParse({ ...req.body, frontId: resolveFrontIdForWrite(req, req.body) });
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(automationFlows).values(parsed.data).returning();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST automation/flows", err); }
  });

  // Task #636 — Front-scoping for write/execute. GET-listen filtrerer
  // allerede på frontId (med fallback til globale NULL-rader); det
  // samme scoping-kravet må håndheves på PATCH/DELETE/run for å
  // unngå IDOR mellom fronter (kjent UUID = full skriving/sletting/
  // kjøring uten dette). Vi henter raden først, sammenligner mot
  // requester-frontId, og returnerer 404 (samme som "ikke-funnet")
  // for å ikke lekke eksistens.
  async function loadOwnedFlow(req: import("express").Request): Promise<typeof automationFlows.$inferSelect | null> {
    const id = req.params.id;
    if (!id) return null;
    const [row] = await db.select().from(automationFlows).where(eq(automationFlows.id, id)).limit(1);
    if (!row) return null;
    const frontId = getFrontId(req);
    // Globale rader (frontId IS NULL) er lesbare av alle fronter, men
    // skal IKKE kunne muteres/kjøres uten en eksplisitt match — vi
    // krever at requester har en frontId og at den matcher rad-frontId.
    if (frontId && row.frontId === frontId) return row;
    if (!frontId && !row.frontId) return row; // super-admin uten front-binding kan håndtere globale rader
    return null;
  }

  app.patch("/api/admin/automation/flows/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedFlow(req);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      const parsed = insertAutomationFlowSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      // frontId er bevisst utelatt fra patch-data — den er bundet til
      // raden ved opprettelse og kan ikke flyttes mellom fronter.
      const { frontId: _ignoredFrontId, ...patchData } = parsed.data as Record<string, unknown>;
      const [row] = await db.update(automationFlows).set({ ...patchData, updatedAt: new Date() }).where(eq(automationFlows.id, owned.id)).returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json(row);
    } catch (err) { fail(res, "PATCH automation/flows", err); }
  });

  app.delete("/api/admin/automation/flows/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedFlow(req);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      await db.delete(automationFlows).where(eq(automationFlows.id, owned.id));
      res.status(204).end();
    } catch (err) { fail(res, "DELETE automation/flows", err); }
  });

  // "Kjør nå"-knapp i AutomatiseringsBygger.
  app.post("/api/admin/automation/flows/:id/run", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedFlow(req);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      const { runAutomationFlowNow } = await import("../scheduler/automation-flows-runner");
      const result = await runAutomationFlowNow(owned.id);
      if (!result.ok) return res.status(400).json(result);
      res.json(result);
    } catch (err) { fail(res, "POST automation/flows/run", err); }
  });

  // Run-history. `kind` og `referenceId` er query-filter slik at
  // status-pillene kan hente "siste run" for én spesifikk konfig-rad.
  // Task #678 — i tillegg støtter endepunktet `status` (whitelisted),
  // `since` (ISO timestamp, oversettes til startedAt >= since) og
  // `offset` slik at Kjørings-logg-fanen kan paginere ut over de første
  // 50 og filtrere på "Bare feilede" / "Siste 24 t" / "Siste 7 dager".
  app.get("/api/admin/automation/runs", requireAdmin, async (req, res) => {
    try {
      const kind = (req.query.kind as string)?.trim();
      const referenceId = (req.query.referenceId as string)?.trim();
      const frontId = getFrontId(req);
      const limit = Math.min(parseInt((req.query.limit as string) ?? "50", 10) || 50, 200);
      const offset = Math.max(parseInt((req.query.offset as string) ?? "0", 10) || 0, 0);
      const statusRaw = (req.query.status as string)?.trim();
      const allowedStatus = new Set(["running", "completed", "failed", "skipped"]);
      const status = statusRaw && allowedStatus.has(statusRaw) ? statusRaw : undefined;
      const sinceRaw = (req.query.since as string)?.trim();
      let sinceDate: Date | undefined;
      if (sinceRaw) {
        const d = new Date(sinceRaw);
        if (!Number.isNaN(d.getTime())) sinceDate = d;
      }
      const cond = and(
        kind ? eq(automationRuns.kind, kind) : undefined,
        referenceId ? eq(automationRuns.referenceId, referenceId) : undefined,
        status ? eq(automationRuns.status, status) : undefined,
        sinceDate ? gte(automationRuns.startedAt, sinceDate) : undefined,
        frontId ? or(eq(automationRuns.frontId, frontId), isNull(automationRuns.frontId)) : undefined,
      );
      const [rows, totalRow] = await Promise.all([
        db.select().from(automationRuns).where(cond)
          .orderBy(desc(automationRuns.startedAt))
          .limit(limit)
          .offset(offset),
        db.select({ c: sql<number>`count(*)::int` }).from(automationRuns).where(cond),
      ]);
      res.json({ rows, total: totalRow[0]?.c ?? rows.length });
    } catch (err) { fail(res, "GET automation/runs", err); }
  });

  // =================================================================
  // 5. GIFT CARD DESIGNS
  // =================================================================
  app.get("/api/admin/gift-cards/designs", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const search = (req.query.search as string)?.trim();
      const { page, pageSize, offset } = parsePagination(req);
      const cond = and(
        frontId ? or(eq(giftCardDesigns.frontId, frontId), isNull(giftCardDesigns.frontId)) : undefined,
        search ? ilike(giftCardDesigns.name, `%${search}%`) : undefined,
      );
      const [rows, totalRow] = await Promise.all([
        db.select().from(giftCardDesigns).where(cond).orderBy(desc(giftCardDesigns.createdAt)).limit(pageSize).offset(offset),
        db.select({ c: sql<number>`count(*)::int` }).from(giftCardDesigns).where(cond),
      ]);
      res.json({ rows, page, pageSize, total: totalRow[0]?.c ?? 0 });
    } catch (err) { fail(res, "GET gift-cards/designs", err); }
  });

  app.post("/api/admin/gift-cards/designs", requireAdmin, async (req, res) => {
    try {
      const parsed = insertGiftCardDesignSchema.safeParse({ ...req.body, frontId: resolveFrontIdForWrite(req, req.body) });
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(giftCardDesigns).values(parsed.data).returning();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST gift-cards/designs", err); }
  });

  app.patch("/api/admin/gift-cards/designs/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedRow<typeof giftCardDesigns.$inferSelect>(req, giftCardDesigns, giftCardDesigns.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      const parsed = insertGiftCardDesignSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.update(giftCardDesigns).set(stripFrontId(parsed.data)).where(eq(giftCardDesigns.id, owned.id)).returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json(row);
    } catch (err) { fail(res, "PATCH gift-cards/designs", err); }
  });

  app.delete("/api/admin/gift-cards/designs/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedRow<typeof giftCardDesigns.$inferSelect>(req, giftCardDesigns, giftCardDesigns.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      await db.delete(giftCardDesigns).where(eq(giftCardDesigns.id, owned.id));
      res.status(204).end();
    } catch (err) { fail(res, "DELETE gift-cards/designs", err); }
  });

  // =================================================================
  // 5b'. GIFT CARD REMINDER SETTINGS — Task #946
  // Eier-styrt påminnelses-tekst og terskler. Én rad per (front_id NULL =
  // global default). GET returnerer effektiv konfig (fronten sin egen rad
  // hvis den finnes, ellers global default, ellers built-in defaults).
  // =================================================================
  const reminderSettingsBodySchema = z.object({
    thresholdsDays: z.array(z.number().int().min(1).max(3650)).max(20),
    subjectTemplate: z.string().min(1).max(500),
    bodyHtmlTemplate: z.string().min(1).max(20000),
    bodyTextTemplate: z.string().min(1).max(20000),
    isActive: z.boolean().optional(),
  });

  app.get("/api/admin/gift-cards/reminder-settings", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const cond = frontId
        ? or(eq(giftCardReminderSettings.frontId, frontId), isNull(giftCardReminderSettings.frontId))
        : isNull(giftCardReminderSettings.frontId);
      const rows = await db.select().from(giftCardReminderSettings).where(cond);
      // Foretrekk eksakt-match over global default
      rows.sort((a, b) => {
        if (a.frontId === frontId && b.frontId !== frontId) return -1;
        if (b.frontId === frontId && a.frontId !== frontId) return 1;
        return 0;
      });
      const row = rows[0] ?? null;
      const effective = {
        frontId: row?.frontId ?? frontId ?? null,
        thresholdsDays: row?.thresholdsDays?.length
          ? row.thresholdsDays
          : [...DEFAULT_GIFT_CARD_REMINDER_THRESHOLDS],
        subjectTemplate: row?.subjectTemplate ?? DEFAULT_GIFT_CARD_REMINDER_SUBJECT,
        bodyHtmlTemplate: row?.bodyHtmlTemplate ?? DEFAULT_GIFT_CARD_REMINDER_HTML,
        bodyTextTemplate: row?.bodyTextTemplate ?? DEFAULT_GIFT_CARD_REMINDER_TEXT,
        isActive: row?.isActive ?? true,
      };
      res.json({
        row,
        effective,
        defaults: {
          thresholdsDays: [...DEFAULT_GIFT_CARD_REMINDER_THRESHOLDS],
          subjectTemplate: DEFAULT_GIFT_CARD_REMINDER_SUBJECT,
          bodyHtmlTemplate: DEFAULT_GIFT_CARD_REMINDER_HTML,
          bodyTextTemplate: DEFAULT_GIFT_CARD_REMINDER_TEXT,
        },
        // Variabler tilgjengelige for templates (vises i UI som hjelpe-tekst).
        variables: ["kortKode", "saldo", "utløpsdato", "dagerIgjen", "mottakerNavn"],
      });
    } catch (err) { fail(res, "GET gift-cards/reminder-settings", err); }
  });

  // PUT upserter raden for nåværende front (eller global hvis super-admin
  // uten front-binding). Vi unngår å bruke insertGiftCardReminderSettingsSchema
  // direkte i body-validation siden vi setter frontId server-side.
  app.put("/api/admin/gift-cards/reminder-settings", requireAdmin, async (req, res) => {
    try {
      const parsed = reminderSettingsBodySchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const frontId = getFrontId(req);
      const values = {
        frontId,
        thresholdsDays: parsed.data.thresholdsDays,
        subjectTemplate: parsed.data.subjectTemplate,
        bodyHtmlTemplate: parsed.data.bodyHtmlTemplate,
        bodyTextTemplate: parsed.data.bodyTextTemplate,
        isActive: parsed.data.isActive ?? true,
      };
      // Sjekk om vi allerede har en rad — manuelt upsert siden frontId
      // kan være NULL og vi ikke vil stole utelukkende på unique-indexet.
      const cond = frontId
        ? eq(giftCardReminderSettings.frontId, frontId)
        : isNull(giftCardReminderSettings.frontId);
      const existing = await db.select().from(giftCardReminderSettings).where(cond).limit(1);
      let row;
      if (existing[0]) {
        [row] = await db
          .update(giftCardReminderSettings)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(giftCardReminderSettings.id, existing[0].id))
          .returning();
      } else {
        [row] = await db.insert(giftCardReminderSettings).values(values).returning();
      }
      // Valider med insert-schema for å fange feil tidlig (logge-vennlig).
      const validated = insertGiftCardReminderSettingsSchema.partial().safeParse(values);
      if (!validated.success) {
        logger.warn("AdminModules", "reminder-settings persistert med rar payload", {
          err: validated.error.flatten(),
        });
      }
      res.json(row);
    } catch (err) { fail(res, "PUT gift-cards/reminder-settings", err); }
  });

  // DELETE fjerner front-overstyringen og lar global default ta over igjen.
  app.delete("/api/admin/gift-cards/reminder-settings", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const cond = frontId
        ? eq(giftCardReminderSettings.frontId, frontId)
        : isNull(giftCardReminderSettings.frontId);
      await db.delete(giftCardReminderSettings).where(cond);
      res.status(204).end();
    } catch (err) { fail(res, "DELETE gift-cards/reminder-settings", err); }
  });

  // =================================================================
  // 5b. GIFT CARD BALANCES
  // Multi-front: kortene scopes IKKE på frontId; alle admin-brukere kan se
  // hele kortporteføljen siden kort kan brukes på tvers av butikkene.
  // =================================================================
  app.get("/api/admin/gift-cards", requireAdmin, async (req, res) => {
    try {
      const { listAllCards } = await import("../services/gift-card-balance-service");
      const { page, pageSize, offset } = parsePagination(req);
      const search = (req.query.search as string)?.trim() || undefined;
      const status = (req.query.status as string)?.trim() as
        | "active" | "blocked" | "exhausted" | "expired" | "voided" | undefined;
      const result = await listAllCards({ search, status, limit: pageSize, offset });
      res.json({ rows: result.rows, page, pageSize, total: result.total });
    } catch (err) { fail(res, "GET gift-cards", err); }
  });

  app.get("/api/admin/gift-cards/:id/transactions", requireAdmin, async (req, res) => {
    try {
      const { listTransactionsForCard } = await import("../services/gift-card-balance-service");
      const rows = await listTransactionsForCard(req.params.id);
      res.json({ rows });
    } catch (err) { fail(res, "GET gift-cards/transactions", err); }
  });

  // liability-rapport på dedikert path med månedlig
  // breakdown inkludert utløpte kort. Beholder /liability som alias for
  // bakoverkompatibilitet med tidligere admin-UI.
  const liabilityHandler = async (_req: Request, res: Response) => {
    try {
      const { buildLiabilityReport } = await import("../services/gift-card-balance-service");
      const report = await buildLiabilityReport();
      res.json(report);
    } catch (err) { fail(res, "GET gift-cards/liability-report", err); }
  };
  app.get("/api/admin/gift-cards/liability-report", requireAdmin, liabilityHandler);
  app.get("/api/admin/gift-cards/liability", requireAdmin, liabilityHandler);

  const issueGiftCardSchema = z.object({
    amountOre: z.number().int().min(1).max(1_000_000_000),
    issuedFrontId: z.string().uuid().nullish(),
    customerId: z.string().uuid().nullish(),
    recipientEmail: z.string().email().nullish(),
    recipientName: z.string().min(1).max(120).nullish(),
    designId: z.string().uuid().nullish(),
    expiresAt: z.string().datetime().nullish(),
    note: z.string().max(500).nullish(),
    frontScope: z.enum(["global", "fronts"]).optional(),
    frontIds: z.array(z.string().min(1)).optional(),
    issueSource: z.string().min(1).max(64).nullish(),
    sourceId: z.string().min(1).max(128).nullish(),
    metadata: z.record(z.unknown()).optional(),
  });

  app.post("/api/admin/gift-cards", requireAdmin, async (req, res) => {
    try {
      const parsed = issueGiftCardSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const { issueGiftCard, GiftCardError } = await import("../services/gift-card-balance-service");
      try {
  // Auto-bind customerId fra recipientEmail når admin
        // ikke valgte en konkret kunde. Dette gjør at kortet straks
        // dukker opp på Min side hvis mottakeren har en eksisterende
        // konto, og lar e-post-fallback-en i listCardsForCustomerOrEmail
        // dekke resten.
        let resolvedCustomerId = parsed.data.customerId ?? null;
        if (!resolvedCustomerId && parsed.data.recipientEmail) {
          const normalized = parsed.data.recipientEmail.trim().toLowerCase();
          const [match] = await db
            .select({ id: customers.id })
            .from(customers)
            .where(sql`lower(${customers.email}) = ${normalized}`)
            .limit(1);
          if (match) resolvedCustomerId = match.id;
        }
        const card = await issueGiftCard({
          amountOre: parsed.data.amountOre,
          issuedFrontId: parsed.data.issuedFrontId ?? getFrontId(req),
          customerId: resolvedCustomerId,
          recipientEmail: parsed.data.recipientEmail ?? null,
          recipientName: parsed.data.recipientName ?? null,
          designId: parsed.data.designId ?? null,
          expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : undefined,
          note: parsed.data.note ?? null,
          performedBy: req.session.userId ?? null,
          frontScope: parsed.data.frontScope,
          frontIds: parsed.data.frontIds,
          issueSource: parsed.data.issueSource ?? null,
          sourceId: parsed.data.sourceId ?? null,
          metadata: parsed.data.metadata,
        });
  // Send koden til mottakers e-post når den er satt.
        // Non-fatal: utstedelse skal ikke rulles tilbake hvis Resend
        // er nede; admin ser kortet og kan resende manuelt.
        if (parsed.data.recipientEmail) {
          try {
            const { sendGiftCardIssuedEmail } = await import("../services/gift-card-email");
            await sendGiftCardIssuedEmail({
              card,
              recipientEmail: parsed.data.recipientEmail,
            });
          } catch (mailErr) {
            logger.warn(
              "AdminGiftCards",
              `Sending av gavekort-epost feilet for kort ${card.code}`,
              { error: mailErr instanceof Error ? mailErr.message : String(mailErr) },
            );
          }
        }
        res.status(201).json(card);
      } catch (err) {
        if (err instanceof GiftCardError) {
          return res.status(400).json({ error: err.message, reason: err.reason });
        }
        throw err;
      }
    } catch (err) { fail(res, "POST gift-cards", err); }
  });

  const adjustSchema = z.object({
    deltaOre: z.number().int(),
    note: z.string().min(1).max(500),
  });
  app.post("/api/admin/gift-cards/:id/adjust", requireAdmin, async (req, res) => {
    try {
      const parsed = adjustSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const { adjustGiftCard, GiftCardError } = await import("../services/gift-card-balance-service");
      try {
        const card = await adjustGiftCard({
          giftCardId: req.params.id,
          deltaOre: parsed.data.deltaOre,
          note: parsed.data.note,
          performedBy: req.session.userId ?? null,
        });
        res.json(card);
      } catch (err) {
        if (err instanceof GiftCardError) {
          return res.status(400).json({ error: err.message, reason: err.reason });
        }
        throw err;
      }
    } catch (err) { fail(res, "POST gift-cards/adjust", err); }
  });

  // Status er begrenset til reaktiverbare overganger; varig annullering
  // går via /void slik at audit-sporet er entydig.
  const statusSchema = z.object({
    status: z.enum(["active", "blocked"]),
    note: z.string().max(500).nullish(),
  });
  app.post("/api/admin/gift-cards/:id/status", requireAdmin, async (req, res) => {
    try {
      const parsed = statusSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const { setGiftCardStatus, GiftCardError } = await import("../services/gift-card-balance-service");
      try {
        const card = await setGiftCardStatus(
          req.params.id,
          parsed.data.status,
          { performedBy: req.session.userId ?? null, note: parsed.data.note ?? null },
        );
        res.json(card);
      } catch (err) {
        if (err instanceof GiftCardError) {
          return res.status(400).json({ error: err.message, reason: err.reason });
        }
        throw err;
      }
    } catch (err) { fail(res, "POST gift-cards/status", err); }
  });

  // Refusjon — legger penger TILBAKE på kortet og logger som kind=refund
  // (i motsetning til adjust). Brukes når en ordre refunderes eller kunden
  // skal få tilbake et tidligere uttrekk. orderId/note dokumenterer hvorfor.
  const refundSchema = z.object({
    amountOre: z.number().int().positive(),
    orderId: z.string().uuid().nullish(),
    note: z.string().max(500).nullish(),
  });
  app.post("/api/admin/gift-cards/:id/refund", requireAdmin, async (req, res) => {
    try {
      const parsed = refundSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const { refundGiftCard, GiftCardError } = await import("../services/gift-card-balance-service");
      try {
        const result = await refundGiftCard({
          giftCardId: req.params.id,
          amountOre: parsed.data.amountOre,
          orderId: parsed.data.orderId ?? null,
          note: parsed.data.note ?? null,
          performedBy: req.session.userId ?? null,
        });
        res.json(result);
      } catch (err) {
        if (err instanceof GiftCardError) {
          return res.status(400).json({ error: err.message, reason: err.reason });
        }
        throw err;
      }
    } catch (err) { fail(res, "POST gift-cards/refund", err); }
  });

  // Permanent annullering — saldo nullstilles, status=voided, audit-spor beholdes.
  const voidSchema = z.object({ note: z.string().min(1).max(500) });
  app.post("/api/admin/gift-cards/:id/void", requireAdmin, async (req, res) => {
    try {
      const parsed = voidSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const { voidGiftCard, GiftCardError } = await import("../services/gift-card-balance-service");
      try {
        const card = await voidGiftCard(req.params.id, {
          performedBy: req.session.userId ?? null,
          note: parsed.data.note,
        });
        res.json(card);
      } catch (err) {
        if (err instanceof GiftCardError) {
          return res.status(400).json({ error: err.message, reason: err.reason });
        }
        throw err;
      }
    } catch (err) { fail(res, "POST gift-cards/void", err); }
  });

  // -----------------------------------------------------------------
  // Task #947 — Påminnelses-rapport.
  // Returnerer per terskel (og valgfritt per front): utsendt, levert,
  // åpnet og brukt-før-utløp + konvertering. "Brukt før utløp" = en
  // redeem-transaksjon på samme kort etter sentAt og før expiresAt
  // (eller fortsatt aktiv hvis kortet ikke har en utløpsdato).
  // -----------------------------------------------------------------
  app.get("/api/admin/gift-cards/reminders/report", requireAdmin, async (req, res) => {
    try {
      await (await import("../services/gift-card-balance-ensure")).ensureGiftCardBalanceTables();
      const requesterFrontId = getFrontId(req);
      const explicitFrontId = (req.query.frontId as string)?.trim() || null;
      // Front-bundne admins ser kun egen front. Super-admin (uten front)
      // kan filtrere via ?frontId=… for å sammenligne, eller utelate for
      // å se aggregat på tvers.
      const filterFrontId = requesterFrontId ?? explicitFrontId;

      // Task #1445 — Hent estimert kostnad pr e-post fra system_settings.
      // Default = Resend Pro-rate (~0.44 øre / e-post). Eier kan overstyre
      // ved å oppdatere `gift_card_reminder_economics`-nøkkelen.
      const [econRow] = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.key, SYSTEM_SETTING_KEYS.GIFT_CARD_REMINDER_ECONOMICS))
        .limit(1);
      const econParsed = giftCardReminderEconomicsSchema.safeParse(econRow?.value ?? {});
      const economics = econParsed.success ? econParsed.data : DEFAULT_GIFT_CARD_REMINDER_ECONOMICS;
      const costPerEmailOre = economics.costPerEmailOre;

      const perThresholdRows = await db.execute(sql`
        SELECT
          e.threshold_days AS threshold_days,
          e.front_id       AS front_id,
          COUNT(*)::int    AS sent,
          COUNT(e.delivered_at)::int AS delivered,
          COUNT(e.opened_at)::int    AS opened,
          COUNT(e.bounced_at)::int   AS bounced,
          COUNT(*) FILTER (WHERE COALESCE(redeem_sum.total, 0) > 0)::int AS used_before_expiry,
          COALESCE(SUM(redeem_sum.total), 0)::bigint AS revenue_ore
        FROM gift_card_reminder_events e
        LEFT JOIN LATERAL (
          SELECT COALESCE(SUM(-t.amount_ore), 0)::bigint AS total
          FROM gift_card_transactions t
          WHERE t.gift_card_id = e.gift_card_id
            AND t.kind = 'redeem'
            AND t.created_at >= e.sent_at
            AND (e.expires_at IS NULL OR t.created_at <= e.expires_at)
        ) redeem_sum ON TRUE
        ${filterFrontId ? sql`WHERE e.front_id = ${filterFrontId}` : sql``}
        GROUP BY e.threshold_days, e.front_id
        ORDER BY e.threshold_days DESC, e.front_id NULLS LAST
      `);

      type Row = {
        threshold_days: number;
        front_id: string | null;
        sent: number;
        delivered: number;
        opened: number;
        bounced: number;
        used_before_expiry: number;
        revenue_ore: string | number;
      };
      // Beriker hver rad med kostnad / inntekt-vunnet / ROI / kostnad-pr-
      // konvertering så klienten slipper å gjøre regnestykket selv.
      const enrich = <T extends { sent: number; usedBeforeExpiry: number; revenueOre: number }>(t: T) => {
        const costOre = t.sent * costPerEmailOre;
        const profitOre = t.revenueOre - costOre;
        const roi = costOre > 0 ? t.revenueOre / costOre - 1 : null;
        const costPerConversionOre = t.usedBeforeExpiry > 0 ? costOre / t.usedBeforeExpiry : null;
        const avgRevenuePerConversionOre = t.usedBeforeExpiry > 0 ? t.revenueOre / t.usedBeforeExpiry : null;
        const breakEvenConversions = avgRevenuePerConversionOre && avgRevenuePerConversionOre > 0
          ? costOre / avgRevenuePerConversionOre
          : null;
        return {
          ...t,
          costOre,
          profitOre,
          roi,
          costPerConversionOre,
          avgRevenuePerConversionOre,
          breakEvenConversions,
        };
      };

      const rows = (perThresholdRows.rows as unknown as Row[]).map((r) => enrich({
        thresholdDays: Number(r.threshold_days),
        frontId: r.front_id ?? null,
        sent: Number(r.sent ?? 0),
        delivered: Number(r.delivered ?? 0),
        opened: Number(r.opened ?? 0),
        bounced: Number(r.bounced ?? 0),
        usedBeforeExpiry: Number(r.used_before_expiry ?? 0),
        revenueOre: Number(r.revenue_ore ?? 0),
        openRate: Number(r.sent) > 0 ? Number(r.opened) / Number(r.sent) : 0,
        conversionRate: Number(r.sent) > 0 ? Number(r.used_before_expiry) / Number(r.sent) : 0,
      }));

      // Aggregat per terskel på tvers av fronter — gjør UI-en enklere
      // når super-admin ikke filtrerer.
      const byThresholdMap = new Map<number, {
        thresholdDays: number;
        sent: number; delivered: number; opened: number; bounced: number;
        usedBeforeExpiry: number; revenueOre: number;
      }>();
      for (const r of rows) {
        const cur = byThresholdMap.get(r.thresholdDays) ?? {
          thresholdDays: r.thresholdDays,
          sent: 0, delivered: 0, opened: 0, bounced: 0, usedBeforeExpiry: 0, revenueOre: 0,
        };
        cur.sent += r.sent;
        cur.delivered += r.delivered;
        cur.opened += r.opened;
        cur.bounced += r.bounced;
        cur.usedBeforeExpiry += r.usedBeforeExpiry;
        cur.revenueOre += r.revenueOre;
        byThresholdMap.set(r.thresholdDays, cur);
      }
      const byThreshold = Array.from(byThresholdMap.values())
        .map((t) => enrich({
          ...t,
          openRate: t.sent > 0 ? t.opened / t.sent : 0,
          conversionRate: t.sent > 0 ? t.usedBeforeExpiry / t.sent : 0,
        }))
        .sort((a, b) => b.thresholdDays - a.thresholdDays);

      res.json({
        frontFilter: filterFrontId,
        economics: { costPerEmailOre },
        byThreshold,
        byThresholdAndFront: rows,
      });
    } catch (err) { fail(res, "GET gift-cards/reminders/report", err); }
  });

  // =================================================================
  // 6. DISCOUNT DEFINITIONS
  // =================================================================
  app.get("/api/admin/discounts", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const search = (req.query.search as string)?.trim();
      const { page, pageSize, offset } = parsePagination(req);
      const cond = and(
        frontId ? or(eq(discountDefinitions.frontId, frontId), isNull(discountDefinitions.frontId)) : undefined,
        search ? or(ilike(discountDefinitions.code, `%${search}%`)) : undefined,
      );
      const [rows, totalRow] = await Promise.all([
        db.select().from(discountDefinitions).where(cond).orderBy(desc(discountDefinitions.createdAt)).limit(pageSize).offset(offset),
        db.select({ c: sql<number>`count(*)::int` }).from(discountDefinitions).where(cond),
      ]);
      res.json({ rows, page, pageSize, total: totalRow[0]?.c ?? 0 });
    } catch (err) { fail(res, "GET discounts", err); }
  });

  app.post("/api/admin/discounts", requireAdmin, async (req, res) => {
    try {
      const parsed = insertDiscountDefinitionSchema.safeParse({ ...req.body, frontId: resolveFrontIdForWrite(req, req.body) });
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(discountDefinitions).values(parsed.data).returning();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST discounts", err); }
  });

  app.patch("/api/admin/discounts/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedRow<typeof discountDefinitions.$inferSelect>(req, discountDefinitions, discountDefinitions.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      const parsed = insertDiscountDefinitionSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.update(discountDefinitions).set({ ...stripFrontId(parsed.data), updatedAt: new Date() }).where(eq(discountDefinitions.id, owned.id)).returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json(row);
    } catch (err) { fail(res, "PATCH discounts", err); }
  });

  app.delete("/api/admin/discounts/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedRow<typeof discountDefinitions.$inferSelect>(req, discountDefinitions, discountDefinitions.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      await db.delete(discountDefinitions).where(eq(discountDefinitions.id, owned.id));
      res.status(204).end();
    } catch (err) { fail(res, "DELETE discounts", err); }
  });

  // =================================================================
  // 7. SOURCE HEALTH CHECKS — /api/admin/sources/:id/health
  // =================================================================
  // Task #793 — `source_health_checks` har ingen `frontId`-kolonne og det
  // finnes ingen `sources`-tabell å scope mot. Disse er per design global-
  // admin-data (status pr ekstern integrasjon — Twilio, Resend, GA4 osv.)
  // og er gated av `requireAdmin`. Hvis flerklient-fronter senere får egne
  // kilder må vi legge til frontId her og endre helsesjekkeren tilsvarende.
  app.get("/api/admin/sources/:sourceId/health", requireAdmin, async (req, res) => {
    try {
      const rows = await db.select().from(sourceHealthChecks).where(eq(sourceHealthChecks.sourceId, req.params.sourceId)).orderBy(desc(sourceHealthChecks.lastRunAt));
      res.json({ rows });
    } catch (err) { fail(res, "GET sources/health", err); }
  });

  app.post("/api/admin/sources/:sourceId/health", requireAdmin, async (req, res) => {
    try {
      const parsed = insertSourceHealthCheckSchema.safeParse({ ...req.body, sourceId: req.params.sourceId });
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(sourceHealthChecks).values(parsed.data).returning();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST sources/health", err); }
  });

  app.delete("/api/admin/sources/health/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(sourceHealthChecks).where(eq(sourceHealthChecks.id, req.params.id));
      res.status(204).end();
    } catch (err) { fail(res, "DELETE sources/health", err); }
  });

  // Task #393 — aggregert helse-status pr kilde + manuell test-nå.
  app.get("/api/admin/sources/health-summary", requireAdmin, async (_req, res) => {
    try {
      const { getSourceHealthSummary } = await import("../jobs/source-health-check");
      const rows = await getSourceHealthSummary();
      res.json({ rows });
    } catch (err) { fail(res, "GET sources/health-summary", err); }
  });

  app.post("/api/admin/sources/:sourceId/health/test-now", requireAdmin, async (req, res) => {
    try {
      const { runSourceHealthCheckForId } = await import("../jobs/source-health-check");
      const result = await runSourceHealthCheckForId(req.params.sourceId);
      res.json(result);
    } catch (err) { fail(res, "POST sources/health/test-now", err); }
  });

  // =================================================================
  // 8. SPORINGS-SNIPPETS — admin CRUD + public live-injection (Task #394)
  // =================================================================
  app.get("/api/admin/snippets", requireAdmin, async (req, res) => {
    try {
      const frontIdParam = (req.query.frontId as string | undefined)?.trim();
      const search = (req.query.search as string)?.trim();
      const { page, pageSize, offset } = parsePagination(req);
      const requestedFrontId = frontIdParam ?? getFrontId(req);
      const cond = and(
        requestedFrontId
          ? or(eq(snippetDefinitions.frontId, requestedFrontId), isNull(snippetDefinitions.frontId))
          : undefined,
        search ? ilike(snippetDefinitions.name, `%${search}%`) : undefined,
      );
      const [rows, totalRow] = await Promise.all([
        db.select().from(snippetDefinitions).where(cond).orderBy(desc(snippetDefinitions.createdAt)).limit(pageSize).offset(offset),
        db.select({ c: sql<number>`count(*)::int` }).from(snippetDefinitions).where(cond),
      ]);
      const activeCount = rows.filter((r) => r.isActive).length;
      res.json({ rows, page, pageSize, total: totalRow[0]?.c ?? 0, activeCount });
    } catch (err) { fail(res, "GET snippets", err); }
  });

  app.post("/api/admin/snippets", requireAdmin, async (req, res) => {
    try {
      const body = { ...req.body, frontId: resolveFrontIdForWrite(req, req.body) };
      const parsed = insertSnippetDefinitionSchema.safeParse(body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(snippetDefinitions).values(parsed.data).returning();
      invalidateSnippetCache();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST snippets", err); }
  });

  app.patch("/api/admin/snippets/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedRow<typeof snippetDefinitions.$inferSelect>(req, snippetDefinitions, snippetDefinitions.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      const parsed = insertSnippetDefinitionSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.update(snippetDefinitions)
        .set({ ...stripFrontId(parsed.data), updatedAt: new Date() })
        .where(eq(snippetDefinitions.id, owned.id))
        .returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      invalidateSnippetCache();
      res.json(row);
    } catch (err) { fail(res, "PATCH snippets", err); }
  });

  app.delete("/api/admin/snippets/:id", requireAdmin, async (req, res) => {
    try {
      const owned = await loadOwnedRow<typeof snippetDefinitions.$inferSelect>(req, snippetDefinitions, snippetDefinitions.id);
      if (!owned) return res.status(404).json({ error: "Ikke funnet" });
      await db.delete(snippetDefinitions).where(eq(snippetDefinitions.id, owned.id));
      invalidateSnippetCache();
      res.status(204).end();
    } catch (err) { fail(res, "DELETE snippets", err); }
  });

  // Public endpoint — frontend henter dette ved sidelast for live-injection.
  // Cache 5 min per host. Returnerer kun aktive snippets.
  app.get("/api/snippets/active", async (req, res) => {
    try {
      const hostParam = ((req.query.host as string | undefined) ?? req.headers.host ?? "")
        .toString()
        .toLowerCase()
        .split(":")[0]
        .trim();
      const cacheKey = hostParam || "__no_host__";
      const cached = snippetActiveCache.get(cacheKey);
      const now = Date.now();
      if (cached && cached.expiresAt > now) {
        res.set("Cache-Control", "public, max-age=300");
        return res.json({ snippets: cached.payload });
      }
      const frontId = req.front?.front?.id ?? null;
      const cond = frontId
        ? and(
            eq(snippetDefinitions.isActive, true),
            or(eq(snippetDefinitions.frontId, frontId), isNull(snippetDefinitions.frontId)),
          )
        : eq(snippetDefinitions.isActive, true);
      const rows = await db.select({
        id: snippetDefinitions.id,
        name: snippetDefinitions.name,
        provider: snippetDefinitions.provider,
        location: snippetDefinitions.location,
        payload: snippetDefinitions.payload,
      }).from(snippetDefinitions).where(cond);
      snippetActiveCache.set(cacheKey, { expiresAt: now + SNIPPET_CACHE_MS, payload: rows });
      res.set("Cache-Control", "public, max-age=300");
      res.json({ snippets: rows });
    } catch (err) { fail(res, "GET snippets/active", err); }
  });

  // Task #2390 — Tilkoblings-detaljer for KildeDetalj-siden. Resolver
  // sourceId-konvensjonen `site-<id>` / `conn-<id>` (samme som
  // source-health-check.ts) og returnerer ekte metadata fra `sites`
  // eller `ad_platform_connections`.
  app.get("/api/admin/sources/:sourceId/connection-detail", requireAdmin, async (req, res) => {
    try {
      // Sites og ad_platform_connections er global infrastruktur uten
      // front-/tenant-kolonner. Vi krever derfor en global admin (uten
      // front-binding) for å hindre at en front-bundet admin enumererer
      // andre tenants' kobling-IDer (IDOR). Samme policy som
      // `loadOwnedRow`-globale-rader: kun super-admin uten front.
      if (getFrontId(req) !== null) {
        return res.status(404).json({ error: "Not found" });
      }
      const sourceId = String(req.params.sourceId || "");
      if (sourceId.startsWith("site-")) {
        const id = sourceId.slice(5);
        const { sites } = await import("@shared/schema/system");
        const [row] = await db.select().from(sites).where(eq(sites.id, id)).limit(1);
        if (!row) return res.status(404).json({ error: "Site not found" });
        return res.json({
          kind: "site",
          id: row.id,
          name: row.displayName ?? row.name,
          siteType: row.siteType,
          baseUrl: row.baseUrl,
          isActive: row.isActive,
          themeColor: row.themeColor,
          stripeEnabled: row.stripeEnabled,
          hasWooCredentials: Boolean(row.wooConsumerKey && row.wooConsumerSecret),
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        });
      }
      if (sourceId.startsWith("conn-")) {
        const id = sourceId.slice(5);
        const { adPlatformConnections } = await import("@shared/schema/marketing");
        const [row] = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.id, id)).limit(1);
        if (!row) return res.status(404).json({ error: "Connection not found" });
        return res.json({
          kind: "connection",
          id: row.id,
          platform: row.platform,
          accountId: row.accountId,
          accountName: row.accountName,
          status: row.status,
          syncFrequency: row.syncFrequency,
          lastSyncAt: row.lastSyncAt,
          lastSuccessfulSync: row.lastSuccessfulSync,
          consecutiveErrors: row.consecutiveErrors ?? 0,
          tokenExpiresAt: row.tokenExpiresAt,
          syncError: row.syncError,
          hasAccessToken: Boolean(row.accessToken),
          hasRefreshToken: Boolean(row.refreshToken),
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        });
      }
      return res.status(400).json({ error: "Unknown source-id format. Expected site-<id> or conn-<id>." });
    } catch (err) { fail(res, "GET source connection-detail", err); }
  });

  // Task #2390 — Engangs backfill av WooCommerce-ordrelinjer for ordre
  // som er importert uten linje-detaljer. Returnerer wooSyncLog-id som
  // klienten kan polle via /api/admin/woo-sync-log.
  app.post("/api/admin/woo/backfill-order-items", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        limit: z.number().int().min(1).max(5000).optional(),
      });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid request", details: parsed.error.issues });
      }
      const limit = parsed.data.limit ?? 200;
      const { backfillWooOrderItems } = await import("../woocommerce");
      // Fire-and-forget; jobben skriver til wooSyncLog underveis. Klient
      // kan poll'e /api/admin/woo-sync-log for fremdrift.
      void backfillWooOrderItems({ limit }).catch((err) =>
        logger.error("WooBackfill", "backfill failed", { err: String(err) }),
      );
      res.status(202).json({ status: "started", limit });
    } catch (err) { fail(res, "POST woo/backfill-order-items", err); }
  });
}
