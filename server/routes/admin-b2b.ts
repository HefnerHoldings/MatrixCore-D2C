// Task #2297 — Admin-API for B2B-funksjonalitet.
//
// Alle by-id-endepunkter scopes til kallerens tenantId (jf. tenant-scope-
// middleware). Mutasjoner verifiserer at ressursen tilhører tenant før
// oppdatering — uten dette kunne en admin på tenant A endre/slette en
// ressurs på tenant B (IDOR).

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, eq, desc, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  contractPricingAgreements,
  businessAccounts,
  customers,
  insertBusinessAccountSchema,
  insertBusinessUserSchema,
  insertContractPricingAgreementSchema,
  contractTierSchema,
  B2B_QUOTE_STATUSES,
} from "@shared/schema";
import {
  listBusinessAccounts,
  getBusinessAccount,
  createBusinessAccount,
  updateBusinessAccount,
  deleteBusinessAccount,
  listBusinessUsers,
  addBusinessUser,
  updateBusinessUser,
  removeBusinessUser,
} from "../services/b2b/business-accounts";
import {
  runCreditCheck,
  getOutstandingBalanceOre,
  listCreditChecks,
  getLatestCreditCheck,
} from "../services/b2b/credit";
import { listConfiguredProviders, isProviderAllowedForRuntime, runtimeReadyForTenant } from "../services/b2b/credit-providers";
import {
  b2bCreditProviderConfig,
  insertB2bCreditProviderConfigSchema,
  CREDIT_CHECK_PROVIDERS,
} from "@shared/schema";
import {
  createQuote,
  sendQuote,
  acceptQuote,
  rejectQuote,
  listQuotes,
  getQuoteWithLines,
} from "../services/b2b/quotes";
import {
  listApprovalsForAdmin,
  decideApproval,
  createOrderForApprovedApproval,
} from "../services/b2b/purchase-approvals";
import { resolvePrice } from "../services/b2b/price-resolver";
import {
  buildDunningActions,
  actionsToCollectionsCsv,
  actionsToPartnerCsv,
  INKASSO_PARTNER_FORMATS,
  type InkassoPartnerFormat,
  type PartnerCollectionsRow,
} from "../services/b2b/dunning";
import { getRunStatuses } from "../scheduler/run-status";
import { ensureB2BTables } from "../services/b2b-ensure";

function rowCount(res: unknown): number {
  return (res as { rowCount?: number | null })?.rowCount ?? 0;
}

function tenantIdFor(req: Request): string {
  // tenant-scope-middleware setter req.tenantContext (typed globalt i
  // server/middleware/tenant-scope.ts). Faller tilbake på session.tenantId
  // for legacy single-tenant før middleware er på plass.
  const ctx = req.tenantContext;
  return ctx?.tenantId ?? req.session?.tenantId ?? "default";
}

function bad(res: Response, status: number, error: string, details?: unknown) {
  return res.status(status).json({ error, details });
}

// Task #2412 — `priceListBelongsToTenant`/`assignmentBelongsToTenant`
// fjernet sammen med legacy `b2b_price_lists*`-tabellene.

async function businessAccountBelongsToTenant(id: string, tenantId: string): Promise<boolean> {
  const rows = await db.select({ id: businessAccounts.id }).from(businessAccounts)
    .where(and(eq(businessAccounts.id, id), eq(businessAccounts.tenantId, tenantId))).limit(1);
  return rows.length > 0;
}

async function customerBelongsToTenant(id: string, tenantId: string): Promise<boolean> {
  // customers.tenant_id kan være NULL på legacy-rader (multi-tenant-bootstrap
  // backfiller, men gamle rader kan ennå ikke ha rukket det). Aksepter både
  // eksplisitt match og NULL → faller tilbake på single-tenant default.
  const rows = await db.select({ id: customers.id, tenantId: customers.tenantId }).from(customers)
    .where(eq(customers.id, id)).limit(1);
  if (rows.length === 0) return false;
  const ct = rows[0].tenantId;
  return ct === null || ct === tenantId;
}

async function contractBelongsToTenant(id: string, tenantId: string): Promise<boolean> {
  const rows = await db.select({ id: contractPricingAgreements.id })
    .from(contractPricingAgreements)
    .where(and(eq(contractPricingAgreements.id, id), eq(contractPricingAgreements.tenantId, tenantId))).limit(1);
  return rows.length > 0;
}

export function registerAdminB2BRoutes(app: Express) {
  // Sikre at tabellene finnes — fail-safe for prod-noder uten db:push.
  ensureB2BTables().catch((err) => logger.warn("[admin-b2b/ensure] " + (err as Error).message));

  // -------------------------------------------------------------------
  // BUSINESS ACCOUNTS
  // -------------------------------------------------------------------
  app.get("/api/admin/b2b/business-accounts", requireAdmin, async (req, res) => {
    try {
      const rows = await listBusinessAccounts(tenantIdFor(req));
      res.json({ items: rows });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.post("/api/admin/b2b/business-accounts", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const parsed = insertBusinessAccountSchema.safeParse({ ...req.body, tenantId });
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    try {
      const row = await createBusinessAccount(parsed.data);
      res.status(201).json(row);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.get("/api/admin/b2b/business-accounts/:id", requireAdmin, async (req, res) => {
    const row = await getBusinessAccount(req.params.id, tenantIdFor(req));
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  app.patch("/api/admin/b2b/business-accounts/:id", requireAdmin, async (req, res) => {
    const parsed = insertBusinessAccountSchema.partial().safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const row = await updateBusinessAccount(req.params.id, tenantIdFor(req), parsed.data);
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  app.delete("/api/admin/b2b/business-accounts/:id", requireAdmin, async (req, res) => {
    const ok = await deleteBusinessAccount(req.params.id, tenantIdFor(req));
    if (!ok) return bad(res, 404, "Ikke funnet");
    res.status(204).end();
  });

  app.get("/api/admin/b2b/business-accounts/:id/users", requireAdmin, async (req, res) => {
    const rows = await listBusinessUsers(req.params.id, tenantIdFor(req));
    res.json({ items: rows });
  });

  app.post("/api/admin/b2b/business-accounts/:id/users", requireAdmin, async (req, res) => {
    const parsed = insertBusinessUserSchema.safeParse({
      ...req.body,
      businessAccountId: req.params.id,
    });
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const tenantId = tenantIdFor(req);
    // Eierskaps-validering: kunden som tilknyttes må også tilhøre samme
    // tenant som bedriftskontoen. Bedriftskonto-eierskapet sjekkes inni
    // addBusinessUser via tenantId-parameteren.
    if (!(await customerBelongsToTenant(parsed.data.customerId, tenantId))) {
      return bad(res, 403, "customerId tilhører ikke din tenant");
    }
    try {
      const row = await addBusinessUser(parsed.data, tenantId);
      if (!row) return bad(res, 404, "Bedriftskonto ikke funnet");
      res.status(201).json(row);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.patch("/api/admin/b2b/business-users/:id", requireAdmin, async (req, res) => {
    const parsed = insertBusinessUserSchema.partial().safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const row = await updateBusinessUser(req.params.id, tenantIdFor(req), parsed.data);
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  app.delete("/api/admin/b2b/business-users/:id", requireAdmin, async (req, res) => {
    const ok = await removeBusinessUser(req.params.id, tenantIdFor(req));
    if (!ok) return bad(res, 404, "Ikke funnet");
    res.status(204).end();
  });

  app.post("/api/admin/b2b/business-accounts/:id/credit-check", requireAdmin, async (req, res) => {
    // Verifiser at kontoen tilhører tenant før vi kjører kreditt-sjekk.
    const account = await getBusinessAccount(req.params.id, tenantIdFor(req));
    if (!account) return bad(res, 404, "Ikke funnet");
    const body = z.object({
      provider: z.enum(CREDIT_CHECK_PROVIDERS).optional(),
      forceRefresh: z.boolean().optional(),
    }).safeParse(req.body ?? {});
    if (!body.success) return bad(res, 400, "Ugyldig payload", body.error.flatten());
    if (body.data.provider && !isProviderAllowedForRuntime(body.data.provider)) {
      // Hindrer at admin trigger fabrikkerte score i prod via override.
      return bad(res, 400, `Provider '${body.data.provider}' er ikke tilgjengelig i dette miljøet`);
    }
    try {
      const result = await runCreditCheck({
        businessAccountId: req.params.id,
        forceProvider: body.data.provider ?? null,
        forceRefresh: body.data.forceRefresh ?? false,
        requestedByUserId: req.session?.userId ?? null,
        ipAddress: req.ip ?? null,
      });
      res.json(result);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.get("/api/admin/b2b/business-accounts/:id/credit-status", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const account = await getBusinessAccount(req.params.id, tenantId);
      if (!account) return bad(res, 404, "Ikke funnet");
      const [outstanding, latest] = await Promise.all([
        getOutstandingBalanceOre(req.params.id),
        getLatestCreditCheck(req.params.id),
      ]);
      res.json({
        businessAccountId: req.params.id,
        creditLimitOre: account.creditLimitOre,
        outstandingOre: outstanding,
        remainingOre: Math.max(0, account.creditLimitOre - outstanding),
        currency: account.creditCurrency,
        paymentTermsDays: account.paymentTermsDays,
        status: account.status,
        latestCheck: latest ? {
          provider: latest.provider,
          score: latest.score,
          riskBand: latest.riskBand,
          recommendedLimitOre: latest.recommendedLimitOre,
          status: latest.status,
          checkedAt: latest.checkedAt,
          expiresAt: latest.expiresAt,
          errorMessage: latest.errorMessage,
        } : null,
      });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  // Historikk for én bedriftskonto. Brukes av admin-UI for tidslinje.
  app.get("/api/admin/b2b/business-accounts/:id/credit-history", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const account = await getBusinessAccount(req.params.id, tenantId);
      if (!account) return bad(res, 404, "Ikke funnet");
      const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? "25"), 10) || 25));
      const items = await listCreditChecks(req.params.id, tenantId, limit);
      res.json({ items });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  // -------------------------------------------------------------------
  // CREDIT PROVIDERS — kataloger + tenant-config (Task #2377)
  // -------------------------------------------------------------------
  app.get("/api/admin/b2b/credit-providers", requireAdmin, async (req, res) => {
    // Task #2600 — `runtimeReady` reflekterer om providerens adapter
    // faktisk har credentials i runtime (env-vars + ev. tenant-config),
    // ikke bare om `credentialsSecretRef` er satt.
    const ready = await runtimeReadyForTenant(tenantIdFor(req));
    res.json({
      items: listConfiguredProviders().map((p) => ({
        key: p.key,
        displayName: p.displayName,
        defaultCacheSeconds: p.defaultCacheSeconds(),
        runtimeReady: ready[p.key] ?? false,
      })),
      anyRuntimeReady: Object.values(ready).some(Boolean),
    });
  });

  app.get("/api/admin/b2b/credit-provider-config", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const [rows, ready] = await Promise.all([
      db.select().from(b2bCreditProviderConfig)
        .where(eq(b2bCreditProviderConfig.tenantId, tenantId))
        .orderBy(desc(b2bCreditProviderConfig.isDefault), desc(b2bCreditProviderConfig.updatedAt)),
      runtimeReadyForTenant(tenantId),
    ]);
    // Task #2600 — autoritativ `runtimeReady` pr. rad og samlet flagg
    // slik at UI-banneret ikke trenger å gjette ut fra secretRef alene.
    const items = rows.map((r) => ({ ...r, runtimeReady: ready[r.provider as keyof typeof ready] ?? false }));
    res.json({ items, runtimeReady: ready, anyRuntimeReady: Object.values(ready).some(Boolean) });
  });

  app.put("/api/admin/b2b/credit-provider-config/:provider", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const providerParse = z.enum(CREDIT_CHECK_PROVIDERS).safeParse(req.params.provider);
    if (!providerParse.success) return bad(res, 400, "Ukjent provider");
    const provider = providerParse.data;
    const parsed = insertB2bCreditProviderConfigSchema.partial().safeParse({
      ...req.body,
      tenantId,
      provider,
    });
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const data = parsed.data;
    try {
      // Ved isDefault=true: nullstill alle andre defaults for tenant.
      if (data.isDefault) {
        await db.update(b2bCreditProviderConfig)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(and(
            eq(b2bCreditProviderConfig.tenantId, tenantId),
            // ulik provider — vi setter den nye til true under
          ));
      }
      const [existing] = await db.select().from(b2bCreditProviderConfig)
        .where(and(
          eq(b2bCreditProviderConfig.tenantId, tenantId),
          eq(b2bCreditProviderConfig.provider, provider),
        )).limit(1);
      let row;
      if (existing) {
        const [updated] = await db.update(b2bCreditProviderConfig)
          .set({
            isDefault: data.isDefault ?? existing.isDefault,
            credentialsSecretRef: data.credentialsSecretRef ?? existing.credentialsSecretRef,
            settings: data.settings ?? existing.settings,
            cacheTtlSeconds: data.cacheTtlSeconds ?? existing.cacheTtlSeconds,
            updatedAt: new Date(),
          })
          .where(eq(b2bCreditProviderConfig.id, existing.id))
          .returning();
        row = updated;
      } else {
        const [inserted] = await db.insert(b2bCreditProviderConfig).values({
          tenantId,
          provider,
          isDefault: data.isDefault ?? false,
          credentialsSecretRef: data.credentialsSecretRef ?? null,
          settings: (data.settings as Record<string, unknown> | undefined) ?? {},
          cacheTtlSeconds: data.cacheTtlSeconds ?? 60 * 60 * 24 * 30,
        }).returning();
        row = inserted;
      }
      res.json(row);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.delete("/api/admin/b2b/credit-provider-config/:provider", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const providerParse = z.enum(CREDIT_CHECK_PROVIDERS).safeParse(req.params.provider);
    if (!providerParse.success) return bad(res, 400, "Ukjent provider");
    const result = await db.delete(b2bCreditProviderConfig)
      .where(and(
        eq(b2bCreditProviderConfig.tenantId, tenantId),
        eq(b2bCreditProviderConfig.provider, providerParse.data),
      ));
    if (rowCount(result) === 0) return bad(res, 404, "Ikke funnet");
    res.status(204).end();
  });

  // -------------------------------------------------------------------
  // Task #2412 — PRICE LISTS-rutene er fjernet sammen med legacy
  // `b2b_price_lists*`-tabellene. Bruk `/api/admin/unified-pricing/*`.
  // -------------------------------------------------------------------
  /* PRICE LISTS-blokk fjernet (Task #2412)
  app.get("/api/admin/b2b/price-lists", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const rows = await db.select().from(b2bPriceLists).where(eq(b2bPriceLists.tenantId, tenantId)).orderBy(desc(b2bPriceLists.createdAt));
    res.json({ items: rows });
  });

  app.post("/api/admin/b2b/price-lists", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const parsed = insertB2bPriceListSchema.safeParse({ ...req.body, tenantId });
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const [row] = await db.insert(b2bPriceLists).values(parsed.data).returning();
    res.status(201).json(row);
  });

  app.patch("/api/admin/b2b/price-lists/:id", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const parsed = insertB2bPriceListSchema.partial().safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const { tenantId: _ignore, ...safe } = parsed.data;
    const [row] = await db.update(b2bPriceLists)
      .set({ ...safe, updatedAt: new Date() })
      .where(and(eq(b2bPriceLists.id, req.params.id), eq(b2bPriceLists.tenantId, tenantId)))
      .returning();
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  app.delete("/api/admin/b2b/price-lists/:id", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const result = await db.delete(b2bPriceLists)
      .where(and(eq(b2bPriceLists.id, req.params.id), eq(b2bPriceLists.tenantId, tenantId)));
    if (rowCount(result) === 0) return bad(res, 404, "Ikke funnet");
    res.status(204).end();
  });

  app.get("/api/admin/b2b/price-lists/:id/items", requireAdmin, async (req, res) => {
    if (!(await priceListBelongsToTenant(req.params.id, tenantIdFor(req)))) return bad(res, 404, "Ikke funnet");
    const rows = await db.select().from(b2bPriceListItems).where(eq(b2bPriceListItems.priceListId, req.params.id));
    res.json({ items: rows });
  });

  // PUT: erstatt alle linjer i pris-arket atomært.
  app.put("/api/admin/b2b/price-lists/:id/items", requireAdmin, async (req, res) => {
    if (!(await priceListBelongsToTenant(req.params.id, tenantIdFor(req)))) return bad(res, 404, "Ikke funnet");
    const itemSchema = insertB2bPriceListItemSchema.omit({ priceListId: true });
    const parsed = z.array(itemSchema).safeParse(req.body?.items ?? []);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    try {
      await db.transaction(async (tx) => {
        await tx.delete(b2bPriceListItems).where(eq(b2bPriceListItems.priceListId, req.params.id));
        if (parsed.data.length > 0) {
          await tx.insert(b2bPriceListItems).values(parsed.data.map((i) => ({ ...i, priceListId: req.params.id })));
        }
      });
      const items = await db.select().from(b2bPriceListItems).where(eq(b2bPriceListItems.priceListId, req.params.id));
      res.json({ items });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.post("/api/admin/b2b/price-lists/:id/assignments", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    if (!(await priceListBelongsToTenant(req.params.id, tenantId))) return bad(res, 404, "Ikke funnet");
    const parsed = insertCustomerPriceListAssignmentSchema.safeParse({
      ...req.body,
      priceListId: req.params.id,
    });
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    // Eierskaps-validering: customerId/businessAccountId må tilhøre samme
    // tenant som prislisten — ellers kunne en admin på tenant A binde sin
    // prisliste til en kunde i tenant B.
    if (parsed.data.customerId
        && !(await customerBelongsToTenant(parsed.data.customerId, tenantId))) {
      return bad(res, 403, "customerId tilhører ikke din tenant");
    }
    if (parsed.data.businessAccountId
        && !(await businessAccountBelongsToTenant(parsed.data.businessAccountId, tenantId))) {
      return bad(res, 403, "businessAccountId tilhører ikke din tenant");
    }
    const [row] = await db.insert(customerPriceListAssignments).values(parsed.data).returning();
    res.status(201).json(row);
  });

  app.delete("/api/admin/b2b/price-list-assignments/:id", requireAdmin, async (_req, res) => {
    res.status(404).end();
  });
  PRICE LISTS-blokk slutt */

  app.post("/api/admin/b2b/price-resolver/preview", requireAdmin, async (req, res) => {
    const schema = z.object({
      productId: z.string().min(1),
      variantId: z.string().nullable().optional(),
      quantity: z.number().int().positive(),
      currency: z.string().optional(),
      customerId: z.string().nullable().optional(),
      businessAccountId: z.string().nullable().optional(),
      segmentKeys: z.array(z.string()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    try {
      const result = await resolvePrice({ tenantId: tenantIdFor(req), ...parsed.data });
      res.json({ resolved: result });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  // -------------------------------------------------------------------
  // QUOTES
  // -------------------------------------------------------------------
  app.get("/api/admin/b2b/quotes", requireAdmin, async (req, res) => {
    const status = (B2B_QUOTE_STATUSES as readonly string[]).includes(String(req.query.status ?? ""))
      ? (req.query.status as typeof B2B_QUOTE_STATUSES[number])
      : undefined;
    const rows = await listQuotes({ tenantId: tenantIdFor(req), status, limit: 200 });
    res.json({ items: rows });
  });

  app.post("/api/admin/b2b/quotes", requireAdmin, async (req, res) => {
    const lineSchema = z.object({
      productId: z.string().nullable().optional(),
      variantId: z.string().nullable().optional(),
      description: z.string().min(1),
      sku: z.string().nullable().optional(),
      quantity: z.number().int().positive(),
      unitPriceOre: z.number().int().nonnegative(),
      discountOre: z.number().int().nonnegative().optional(),
      vatRate: z.number().int().min(0).max(100).optional(),
    });
    const schema = z.object({
      businessAccountId: z.string().nullable().optional(),
      customerId: z.string().nullable().optional(),
      currency: z.string().optional(),
      validUntil: z.string().datetime().nullable().optional(),
      notesInternal: z.string().nullable().optional(),
      notesCustomer: z.string().nullable().optional(),
      lines: z.array(lineSchema).min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const tenantId = tenantIdFor(req);
    // Verifiser eierskap på tvers av tenant — kalleren kan ikke knytte
    // tilbud til en bedriftskonto eller kunde fra annen tenant.
    if (parsed.data.businessAccountId
        && !(await businessAccountBelongsToTenant(parsed.data.businessAccountId, tenantId))) {
      return bad(res, 403, "businessAccountId tilhører ikke din tenant");
    }
    if (parsed.data.customerId
        && !(await customerBelongsToTenant(parsed.data.customerId, tenantId))) {
      return bad(res, 403, "customerId tilhører ikke din tenant");
    }
    try {
      const result = await createQuote({
        tenantId,
        businessAccountId: parsed.data.businessAccountId ?? null,
        customerId: parsed.data.customerId ?? null,
        currency: parsed.data.currency,
        validUntil: parsed.data.validUntil ? new Date(parsed.data.validUntil) : null,
        notesInternal: parsed.data.notesInternal ?? null,
        notesCustomer: parsed.data.notesCustomer ?? null,
        createdByUserId: req.session?.userId ?? null,
        lines: parsed.data.lines,
      });
      res.status(201).json(result);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.get("/api/admin/b2b/quotes/:id", requireAdmin, async (req, res) => {
    const result = await getQuoteWithLines(req.params.id, tenantIdFor(req));
    if (!result) return bad(res, 404, "Ikke funnet");
    res.json(result);
  });

  // -------------------------------------------------------------------
  // RFQ (Task #2441)
  // -------------------------------------------------------------------
  app.get("/api/admin/b2b/rfq", requireAdmin, async (req, res) => {
    try {
      const { listRfqs } = await import("../services/b2b/rfq");
      const RFQ_STATUS_VALUES = ["new", "in_review", "quoted", "won", "lost", "expired"] as const;
      type RfqStatus = typeof RFQ_STATUS_VALUES[number];
      const rawStatus = req.query.status ? String(req.query.status) : undefined;
      const status: RfqStatus | undefined = rawStatus && (RFQ_STATUS_VALUES as readonly string[]).includes(rawStatus)
        ? (rawStatus as RfqStatus)
        : undefined;
      const rows = await listRfqs({
        tenantId: tenantIdFor(req),
        status,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      });
      res.json({ items: rows });
    } catch (err) {
      logger.error("admin-b2b/rfq list feilet", { err: (err as Error).message });
      res.status(500).json({ error: "Internal error" });
    }
  });

  app.post("/api/admin/b2b/rfq", requireAdmin, async (req, res) => {
    try {
      const { createRfq } = await import("../services/b2b/rfq");
      const schema = z.object({
        businessAccountId: z.string().nullish(),
        customerId: z.string().nullish(),
        contactName: z.string().nullish(),
        contactEmail: z.string().email().nullish(),
        contactPhone: z.string().nullish(),
        currency: z.string().length(3).optional(),
        message: z.string().nullish(),
        lines: z.array(z.object({
          productId: z.string().nullish(),
          variantId: z.string().nullish(),
          description: z.string().min(1),
          sku: z.string().nullish(),
          quantity: z.number().int().positive(),
          targetUnitPriceOre: z.number().int().nonnegative().nullish(),
          notes: z.string().nullish(),
        })).min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return bad(res, 400, "Ugyldig body");
      const tenantId = tenantIdFor(req);
      // Tenant-scoping: nekt at admin på tenant A oppretter RFQ med
      // business_account/customer fra tenant B.
      if (parsed.data.businessAccountId) {
        const ok = await businessAccountBelongsToTenant(parsed.data.businessAccountId, tenantId);
        if (!ok) return bad(res, 403, "Bedriftskonto tilhører ikke denne tenanten");
      }
      if (parsed.data.customerId) {
        const ok = await customerBelongsToTenant(parsed.data.customerId, tenantId);
        if (!ok) return bad(res, 403, "Kunde tilhører ikke denne tenanten");
      }
      const result = await createRfq({
        tenantId,
        ...parsed.data,
        source: "admin",
        actorUserId: req.session?.userId ?? null,
      });
      res.json({ rfq: result.rfq, lines: result.lines });
    } catch (err) {
      logger.error("admin-b2b/rfq create feilet", { err: (err as Error).message });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get("/api/admin/b2b/rfq/:id", requireAdmin, async (req, res) => {
    const { getRfqWithLines } = await import("../services/b2b/rfq");
    const detail = await getRfqWithLines(req.params.id, tenantIdFor(req));
    if (!detail) return bad(res, 404, "Ikke funnet");
    res.json(detail);
  });

  app.patch("/api/admin/b2b/rfq/:id/status", requireAdmin, async (req, res) => {
    const { updateRfqStatus } = await import("../services/b2b/rfq");
    const schema = z.object({
      status: z.enum(["new", "in_review", "quoted", "won", "lost", "expired"]),
      assignedToUserId: z.string().nullish(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig body");
    const row = await updateRfqStatus({
      rfqId: req.params.id,
      tenantId: tenantIdFor(req),
      status: parsed.data.status,
      assignedToUserId: parsed.data.assignedToUserId,
      actorUserId: req.session?.userId ?? null,
    });
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  app.post("/api/admin/b2b/rfq/:id/convert-to-quote", requireAdmin, async (req, res) => {
    try {
      const { convertRfqToQuote } = await import("../services/b2b/rfq");
      const schema = z.object({
        validUntil: z.string().datetime().nullish(),
        notesInternal: z.string().nullish(),
        notesCustomer: z.string().nullish(),
        pricedLines: z.array(z.object({
          rfqLineId: z.string().min(1),
          unitPriceOre: z.number().int().nonnegative(),
          discountOre: z.number().int().nonnegative().optional(),
          vatRate: z.number().int().min(0).max(100).optional(),
        })).min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return bad(res, 400, "Ugyldig body");
      const result = await convertRfqToQuote({
        rfqId: req.params.id,
        tenantId: tenantIdFor(req),
        validUntil: parsed.data.validUntil ? new Date(parsed.data.validUntil) : null,
        notesInternal: parsed.data.notesInternal,
        notesCustomer: parsed.data.notesCustomer,
        pricedLines: parsed.data.pricedLines,
        createdByUserId: req.session?.userId ?? null,
      });
      if (!result) return bad(res, 404, "Ikke funnet");
      res.json(result);
    } catch (err) {
      logger.error("admin-b2b/rfq convert feilet", { err: (err as Error).message });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Send tilbud via e-post (med PDF) — bruker eksisterende quote.
  app.post("/api/admin/b2b/quotes/:id/email", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const detail = await getQuoteWithLines(req.params.id, tenantId);
      if (!detail) return bad(res, 404, "Ikke funnet");
      const { sendQuoteEmail } = await import("../services/b2b/quote-email");
      const schema = z.object({ toEmail: z.string().email(), toName: z.string().nullish(), attachPdf: z.boolean().optional() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return bad(res, 400, "Ugyldig body");
      let acct: { name: string; orgNumber: string | null } | null = null;
      if (detail.quote.businessAccountId) {
        const a = await getBusinessAccount(detail.quote.businessAccountId, tenantId);
        if (a) acct = { name: a.name, orgNumber: a.orgNumber };
      }
      const portalUrl = detail.quote.publicToken
        ? `${process.env.STOREFRONT_PUBLIC_URL ?? ""}/portal/quotes/${detail.quote.publicToken}`
        : null;
      // Task #2497 — Per-tenant branding på utsendt PDF.
      const { loadQuoteBrandingForTenant } = await import("../services/b2b/quote-pdf");
      const branding = await loadQuoteBrandingForTenant(tenantId);
      const result = await sendQuoteEmail({
        quote: detail.quote,
        lines: detail.lines,
        toEmail: parsed.data.toEmail,
        toName: parsed.data.toName,
        businessAccount: acct,
        publicPortalUrl: portalUrl,
        attachPdf: parsed.data.attachPdf,
        branding,
      });
      res.json(result);
    } catch (err) {
      logger.error("admin-b2b/quotes email feilet", { err: (err as Error).message });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post("/api/admin/b2b/quotes/:id/convert-to-order", requireAdmin, async (req, res) => {
    try {
      const { convertQuoteToOrder } = await import("../services/b2b/quote-conversion");
      const schema = z.object({ purchaseOrderRef: z.string().nullish() });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) return bad(res, 400, "Ugyldig body");
      const result = await convertQuoteToOrder({
        quoteId: req.params.id,
        tenantId: tenantIdFor(req),
        purchaseOrderRef: parsed.data.purchaseOrderRef,
        actorUserId: req.session?.userId ?? null,
      });
      res.json(result);
    } catch (err) {
      logger.error("admin-b2b/quotes convert-to-order feilet", { err: (err as Error).message });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post("/api/admin/b2b/quotes/:id/send", requireAdmin, async (req, res) => {
    const row = await sendQuote(req.params.id, tenantIdFor(req));
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  app.post("/api/admin/b2b/quotes/:id/accept", requireAdmin, async (req, res) => {
    const row = await acceptQuote(req.params.id, tenantIdFor(req), { convertedOrderId: req.body?.convertedOrderId ?? null });
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  app.post("/api/admin/b2b/quotes/:id/reject", requireAdmin, async (req, res) => {
    const row = await rejectQuote(req.params.id, tenantIdFor(req));
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  // -------------------------------------------------------------------
  // PURCHASE APPROVALS
  // -------------------------------------------------------------------
  app.get("/api/admin/b2b/approvals", requireAdmin, async (req, res) => {
    try {
      // Task #2551 — returner pending + nylig avgjorte slik at admin-UI
      // kan vise ordre-lenke for approved-rader hvor order_id er satt.
      const rows = await listApprovalsForAdmin(tenantIdFor(req));
      res.json({ items: rows });
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  // Task #2551 — manuell retry når auto-konvertering feilet
  // (status='approved' men order_id er null).
  app.post("/api/admin/b2b/approvals/:id/create-order", requireAdmin, async (req, res) => {
    try {
      const row = await createOrderForApprovedApproval({
        approvalId: req.params.id,
        tenantId: tenantIdFor(req),
      });
      if (!row) return bad(res, 404, "Ikke funnet, ikke approved, eller har allerede ordre");
      res.json(row);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  app.post("/api/admin/b2b/approvals/:id/decision", requireAdmin, async (req, res) => {
    // UI-en sender enten { approve: boolean } eller { decision: "approve"|"reject" }.
    // decidedByCustomerId er valgfri — defaulter til admin-brukerens userId for
    // sporing i audit-feltet (admin-override).
    const schema = z.object({
      approve: z.boolean().optional(),
      decision: z.enum(["approve", "reject"]).optional(),
      decidedByCustomerId: z.string().min(1).optional(),
      comment: z.string().optional(),
    }).refine((d) => d.approve !== undefined || d.decision !== undefined, {
      message: "Mangler approve eller decision",
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const approve = parsed.data.approve ?? parsed.data.decision === "approve";
    const decidedBy = parsed.data.decidedByCustomerId ?? req.session?.userId ?? "system";
    const row = await decideApproval({
      approvalId: req.params.id,
      tenantId: tenantIdFor(req),
      decidedByCustomerId: decidedBy,
      approve,
      comment: parsed.data.comment,
    });
    if (!row) return bad(res, 404, "Ikke funnet eller allerede behandlet");
    res.json(row);
  });

  // -------------------------------------------------------------------
  // CONTRACT PRICING AGREEMENTS
  // -------------------------------------------------------------------
  app.get("/api/admin/b2b/contract-pricing", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const rows = await db.select().from(contractPricingAgreements)
      .where(eq(contractPricingAgreements.tenantId, tenantId))
      .orderBy(desc(contractPricingAgreements.createdAt));
    res.json({ items: rows });
  });

  app.post("/api/admin/b2b/contract-pricing", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const parsed = insertContractPricingAgreementSchema.safeParse({ ...req.body, tenantId });
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const tiers = z.array(contractTierSchema).safeParse(parsed.data.tiers ?? []);
    if (!tiers.success) return bad(res, 400, "Ugyldige volum-trinn", tiers.error.flatten());
    // Eierskap: bedriftskontoen MÅ tilhøre kallerens tenant — ellers
    // kunne en admin på tenant A binde en kontrakts-pris til tenant B.
    if (parsed.data.businessAccountId
        && !(await businessAccountBelongsToTenant(parsed.data.businessAccountId, tenantId))) {
      return bad(res, 403, "businessAccountId tilhører ikke din tenant");
    }
    const [row] = await db.insert(contractPricingAgreements).values(parsed.data).returning();
    res.status(201).json(row);
  });

  app.patch("/api/admin/b2b/contract-pricing/:id", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    if (!(await contractBelongsToTenant(req.params.id, tenantId))) return bad(res, 404, "Ikke funnet");
    const parsed = insertContractPricingAgreementSchema.partial().safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    if (parsed.data.tiers) {
      const tiers = z.array(contractTierSchema).safeParse(parsed.data.tiers);
      if (!tiers.success) return bad(res, 400, "Ugyldige volum-trinn", tiers.error.flatten());
    }
    const { tenantId: _ignore, ...safe } = parsed.data;
    const [row] = await db.update(contractPricingAgreements)
      .set({ ...safe, updatedAt: new Date() })
      .where(and(eq(contractPricingAgreements.id, req.params.id), eq(contractPricingAgreements.tenantId, tenantId)))
      .returning();
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  // -------------------------------------------------------------------
  // DUNNING (forfalls-pipeline)
  // -------------------------------------------------------------------
  app.get("/api/admin/b2b/dunning", requireAdmin, async (req, res) => {
    const actions = await buildDunningActions(tenantIdFor(req));
    // Task #2509 — eksponer siste-kjøring av `b2b_dunning_tick`-jobben
    // så admin kan se om automatikken faktisk har gått.
    const [jobStatus] = getRunStatuses(["b2b_dunning_tick"]);
    res.json({
      items: actions,
      summary: {
        step1: actions.filter((a) => a.step === 1).length,
        step2: actions.filter((a) => a.step === 2).length,
        step3: actions.filter((a) => a.step === 3).length,
        collections: actions.filter((a) => a.step === "collections").length,
      },
      jobStatus,
    });
  });

  app.get("/api/admin/b2b/dunning/collections.csv", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const actions = await buildDunningActions(tenantId);
    // Task #2874 — partner-spesifikt format via ?format=kredinor|lindorff|
    // sergel|visma. Default = legacy "generic" så eksisterende kallere
    // ikke brytes.
    const formatRaw = typeof req.query.format === "string" ? req.query.format.toLowerCase() : "generic";
    const format: InkassoPartnerFormat = (INKASSO_PARTNER_FORMATS as readonly string[]).includes(formatRaw)
      ? (formatRaw as InkassoPartnerFormat)
      : "generic";

    let csv: string;
    if (format === "generic") {
      csv = actionsToCollectionsCsv(actions);
    } else {
      // Berik action-radene med kunde-/bedrifts-/faktura-data så CSV-en
      // blir umiddelbart importerbar hos byrået. Vi gjør én batch-spørring
      // pr tabell for å unngå N+1.
      const collectionActions = actions.filter((a) => a.step === "collections");
      const customerIds = Array.from(new Set(collectionActions.map((a) => a.customerId).filter((v): v is string => !!v)));
      const accountIds = Array.from(new Set(collectionActions.map((a) => a.businessAccountId).filter((v): v is string => !!v)));
      const orderIds = collectionActions.map((a) => a.orderId);

      const [customerRows, accountRows, orderRows] = await Promise.all([
        customerIds.length > 0
          ? db.execute<{ id: string; email: string | null; phone: string | null; first_name: string | null; last_name: string | null }>(sql`
              SELECT id, email, phone, first_name, last_name
              FROM customers WHERE id IN ${sql.raw(`(${customerIds.map((id) => `'${id.replace(/'/g, "''")}'`).join(",")})`)}
            `).then((r) => r.rows ?? [])
          : Promise.resolve([]),
        accountIds.length > 0
          ? db.select({
              id: businessAccounts.id,
              name: businessAccounts.name,
              orgNumber: businessAccounts.orgNumber,
              countryCode: businessAccounts.countryCode,
              billingEmail: businessAccounts.billingEmail,
              billingAddress: businessAccounts.billingAddress,
            }).from(businessAccounts).where(inArray(businessAccounts.id, accountIds))
          : Promise.resolve([]),
        orderIds.length > 0
          ? db.execute<{ id: string; invoice_due_date: Date | null; created_at: Date | null }>(sql`
              SELECT id, invoice_due_date, created_at FROM orders
              WHERE id IN ${sql.raw(`(${orderIds.map((id) => `'${id.replace(/'/g, "''")}'`).join(",")})`)}
            `).then((r) => r.rows ?? [])
          : Promise.resolve([]),
      ]);

      const customerById = new Map(customerRows.map((c) => [c.id, c]));
      const accountById = new Map(accountRows.map((a) => [a.id, a]));
      const orderById = new Map(orderRows.map((o) => [o.id, o]));

      const enriched: PartnerCollectionsRow[] = collectionActions.map((a) => {
        const c = a.customerId ? customerById.get(a.customerId) : null;
        const acc = a.businessAccountId ? accountById.get(a.businessAccountId) : null;
        const order = orderById.get(a.orderId);
        const addr = (acc?.billingAddress as Record<string, unknown> | null) ?? {};
        const customerName = acc?.name
          ?? (c ? `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || null : null);
        return {
          ...a,
          lookup: {
            customerId: a.customerId,
            businessAccountId: a.businessAccountId,
            orgNumber: acc?.orgNumber ?? null,
            customerName,
            email: acc?.billingEmail ?? c?.email ?? null,
            phone: c?.phone ?? null,
            address: typeof addr.street === "string" ? addr.street : (typeof addr.address === "string" ? addr.address : null),
            postalCode: typeof addr.postalCode === "string" ? addr.postalCode : (typeof addr.zip === "string" ? addr.zip : null),
            city: typeof addr.city === "string" ? addr.city : null,
            countryCode: acc?.countryCode ?? "NO",
            invoiceDate: order?.created_at ? new Date(order.created_at).toISOString().slice(0, 10) : null,
            dueDate: order?.invoice_due_date ? new Date(order.invoice_due_date).toISOString().slice(0, 10) : null,
          },
        };
      });
      csv = actionsToPartnerCsv(enriched, format);
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    const suffix = format === "generic" ? "" : `-${format}`;
    res.setHeader("Content-Disposition", `attachment; filename="inkasso${suffix}-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  });
}
