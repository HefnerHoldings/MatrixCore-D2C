import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin, requireSection, requireEditPermission, requireDeletePermission } from "../auth";
import { z } from "zod";
import { logger } from "../logger";
import { logAudit } from "../audit";
import { db } from "../db";
import { sql, eq, and, desc, gte } from "drizzle-orm";
import { orders } from "@shared/schema/orders";
import {
  auditLogs,
  PROMOTION_TRIGGER_KINDS,
  PROMOTION_APPLIES_TO,
  PROMOTION_STACK_KINDS,
  promotionAudienceRulesSchema,
  discountTiersSchema,
  type PromotionAudienceRules,
  type PromotionStackKind,
  type DiscountTier,
} from "@shared/schema";
import {
  evaluateAudienceRules,
  loadCustomerSnapshot,
  appliesToMatches,
} from "../services/promotion-segment-resolver";
import { combinePromotionsByPriority } from "../services/promotion-stack-policy";
import { computeAdvancedDiscountAmountOre, type PricingItem } from "../services/discount-advanced-pricing";
import { ipRateLimitDiscountApply } from "../middleware/ip-rate-limit";
import { createDiscountCodesBatch } from "../storage/system";
import { randomBytes } from "node:crypto";

// Task #1966 — Avanserte typer (R-4): tiered, bxgy, bundle_fixed.
const discountTypes = [
  "percentage",
  "fixed_amount",
  "free_shipping",
  "tiered",
  "bxgy",
  "bundle_fixed",
] as const;
// Task #1976 — `bundle`-scope lar admin begrense en kode til ett eller
// flere konkrete bundle-IDer (scopeIds inneholder `bundles.id`). Pipelinen
// matcher mot kurv-linjenes `bundleId` (som settes når linjen er en
// bundle-instans i checkout-payloaden).
const discountScopes = ["all", "products", "categories", "bundle"] as const;

const dateField = z.union([z.string(), z.null()]).optional().transform(v => {
  if (v === null || v === undefined || v === "") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
});

const codeShape = {
  // Task #1965 — Auto-promotions trenger ikke en menneske-tastet kode;
  // server-laget genererer en sentinel `_AUTO_<id>` for radens kode-
  // kolonne (NOT NULL i DB) når triggerKind='auto' og klient ikke
  // sender code. Code-trigger fortsetter å kreve >=2 tegn.
  code: z.string().trim().min(2, "Kode må ha minst 2 tegn").max(50, "Maks 50 tegn").optional(),
  description: z.string().max(500).nullable().optional(),
  discountType: z.enum(discountTypes).default("percentage"),
  discountValue: z.coerce.number().int().min(0).max(1000000).default(0),
  minOrderValue: z.coerce.number().int().min(0).max(10000000).nullable().optional(),
  maxUses: z.coerce.number().int().min(1).max(10000000).nullable().optional(),
  maxUsesPerCustomer: z.coerce.number().int().min(1).max(10000).nullable().optional(),
  startsAt: dateField,
  expiresAt: dateField,
  isActive: z.boolean().optional(),
  stackable: z.boolean().optional(),
  channels: z.array(z.string().max(40)).max(20).optional(),
  audience: z.string().max(100).nullable().optional(),
  frontId: z.string().max(100).nullable().optional(),
  scope: z.enum(discountScopes).default("all"),
  scopeIds: z.array(z.string().max(100)).max(500).optional(),
  // Task #1965 — Promotion-paraply (R-3).
  triggerKind: z.enum(PROMOTION_TRIGGER_KINDS).optional(),
  appliesTo: z.enum(PROMOTION_APPLIES_TO).optional(),
  priority: z.coerce.number().int().min(-1000).max(1000).optional(),
  stackWith: z.array(z.enum(PROMOTION_STACK_KINDS)).max(20).optional(),
  audienceRules: promotionAudienceRulesSchema.nullable().optional(),
  // Task #1966 — Avanserte typer (R-4).
  tiers: discountTiersSchema.nullable().optional(),
  buyQuantity: z.coerce.number().int().min(1).max(1000).nullable().optional(),
  getQuantity: z.coerce.number().int().min(1).max(1000).nullable().optional(),
  getProductIds: z.array(z.string().max(100)).max(500).optional(),
  bundleProductIds: z.array(z.string().max(100)).max(50).optional(),
  bundleTotalOre: z.coerce.number().int().min(0).max(100_000_000_00).nullable().optional(),
};

const createSchema = z.object(codeShape).superRefine((d, ctx) => {
  if ((d.triggerKind ?? "code") === "code" && !d.code) {
    ctx.addIssue({ code: "custom", path: ["code"], message: "Kode er påkrevd for kupong-trigger" });
  }
});
const updateSchema = z.object({
  ...codeShape,
  discountType: codeShape.discountType.optional(),
  discountValue: codeShape.discountValue.optional(),
});

function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, "");
}

// Defense-in-depth: enkelte klienter kan i prinsippet sende inkonsistent
// kombinasjon av scope og scopeIds (f.eks. produkt-IDer med scope=categories
// eller IDer med scope=all). Vi normaliserer payloaden — `all` ⇒ tom
// scopeIds, `products`/`categories` med tom liste avvises i UI men aksepteres
// her (= ingen restriksjon, identisk med "all" i checkout-pipeline).
function normalizeScopePayload<T extends { scope?: string; scopeIds?: string[] | undefined }>(p: T): T {
  if (!p.scope || p.scope === "all") {
    return { ...p, scopeIds: [] };
  }
  return p;
}

function clampInt(v: unknown, def: number, min: number, max: number): number {
  const n = typeof v === "string" ? Number(v) : (typeof v === "number" ? v : NaN);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

export function registerAdminDiscountCodeRoutes(app: Express) {
  app.get("/api/admin/discount-codes", requireAdmin, requireSection("salg"), async (_req, res) => {
    try {
      const codes = await storage.listDiscountCodes();
      res.json(codes);
    } catch (error) {
      logger.error("Admin", "Kunne ikke hente rabatt-koder", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente rabatt-koder" });
    }
  });

  // Top-N koder etter generert omsetning siste N dager. MÅ stå FØR
  // `/:id`-rutene så "top-by-revenue" ikke tolkes som :id.
  // NB: Filtrert til `status = 'completed'` så ranking matcher
  // UI-tekst ("flest fullførte ordre") og prosjektets standard
  // revenue-definisjon (jf. server/storage/orders.ts).
  app.get("/api/admin/discount-codes/top-by-revenue", requireAdmin, requireSection("salg"), async (req, res) => {
    try {
      const days = clampInt(req.query.days, 30, 1, 365);
      const limit = clampInt(req.query.limit, 10, 1, 50);
      const since = new Date(Date.now() - days * 86400_000);
      const rows = await db
        .select({
          code: orders.discountCode,
          uses: sql<number>`count(*)::int`.as("uses"),
          revenueOre: sql<number>`coalesce(sum(${orders.orderValue}), 0)::bigint`.as("revenue_ore"),
          discountOre: sql<number>`coalesce(sum(${orders.discountAmount}), 0)::bigint`.as("discount_ore"),
        })
        .from(orders)
        .where(and(
          sql`${orders.discountCode} is not null and ${orders.discountCode} <> ''`,
          eq(orders.status, "completed"),
          gte(orders.createdAt, since),
        ))
        .groupBy(orders.discountCode)
        .orderBy(desc(sql`coalesce(sum(${orders.orderValue}), 0)`))
        .limit(limit);
      res.json({
        days,
        rows: rows.map(r => ({
          code: r.code,
          uses: Number(r.uses ?? 0),
          revenueOre: Number(r.revenueOre ?? 0),
          discountOre: Number(r.discountOre ?? 0),
        })),
      });
    } catch (error) {
      logger.error("Admin", "Kunne ikke hente topp-koder", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente topp-koder" });
    }
  });

  // CSV-eksport av innløsninger (én rad per ordre med rabatt-kode satt).
  // MÅ stå FØR `/:id`-ruten av samme grunn som over.
  // Ekte streaming: vi paginerer (batch=2000) på (createdAt desc, id) som
  // keyset-cursor og skriver hver batch direkte til response. Ingen øvre
  // tak — hele perioden eksporteres uavhengig av størrelse. `days` lar
  // klienten velge intervall (default 365, maks "alle" via days=3650).
  app.get("/api/admin/discount-codes/export-uses-csv", requireAdmin, requireSection("salg"), async (req, res) => {
    try {
      const days = clampInt(req.query.days, 365, 1, 3650);
      const code = typeof req.query.code === "string" && req.query.code.trim()
        ? normalizeCode(req.query.code) : null;
      const since = new Date(Date.now() - days * 86400_000);
      const baseConds = [
        sql`${orders.discountCode} is not null and ${orders.discountCode} <> ''`,
        gte(orders.createdAt, since),
      ];
      if (code) baseConds.push(eq(orders.discountCode, code));

      const escape = (v: unknown) => {
        const s = v == null ? "" : String(v);
        return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const header = [
        "created_at", "order_id", "front_id",
        "discount_code", "discount_amount_ore", "order_value_ore", "email", "status",
      ].join(",");
      const filename = `rabatt-innlosninger-${code ?? "alle"}-${days}d-${new Date().toISOString().slice(0, 10)}.csv`;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.setHeader("Cache-Control", "no-store");
      // Keyset-pagination — stabilt og raskt selv ved store eksporter.
      const BATCH = 2000;
      let cursorTs: Date | null = null;
      let cursorId: string | null = null;
      res.write(`\uFEFF${header}\n`);
      for (;;) {
        const conds = [...baseConds];
        if (cursorTs && cursorId) {
          conds.push(
            sql`(${orders.createdAt}, ${orders.id}) < (${cursorTs}, ${cursorId})`,
          );
        }
        const batch = await db
          .select({
            createdAt: orders.createdAt,
            orderId: orders.id,
            frontId: orders.frontId,
            discountCode: orders.discountCode,
            discountAmount: orders.discountAmount,
            orderValue: orders.orderValue,
            email: orders.email,
            status: orders.status,
          })
          .from(orders)
          .where(and(...conds))
          .orderBy(desc(orders.createdAt), desc(orders.id))
          .limit(BATCH);
        if (batch.length === 0) break;
        const chunk = batch.map(r => [
          r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt ?? ""),
          r.orderId ?? "",
          r.frontId ?? "",
          r.discountCode ?? "",
          r.discountAmount ?? 0,
          r.orderValue ?? 0,
          r.email ?? "",
          r.status ?? "",
        ].map(escape).join(",")).join("\n");
        if (!res.write(chunk + "\n")) {
          // Backpressure: vent på drain før neste batch så vi ikke
          // bygger opp en uendelig socket-buffer ved store eksporter.
          await new Promise<void>((resolve) => res.once("drain", resolve));
        }
        const last = batch[batch.length - 1];
        cursorTs = last.createdAt instanceof Date ? last.createdAt : new Date(last.createdAt as never);
        cursorId = (last.orderId ?? null) as string | null;
        if (batch.length < BATCH) break;
      }
      res.end();
    } catch (error) {
      logger.error("Admin", "Kunne ikke eksportere rabatt-innlosninger", { error: String(error) });
      if (!res.headersSent) {
        res.status(500).json({ error: "Kunne ikke eksportere innlosninger" });
      } else {
        res.end();
      }
    }
  });

  // Task #1966 — Batch-generering. Lager N koder fra én mal (samme
  // discount-type/scope/etc) med kryptografisk tilfeldige strenger.
  // Returnerer både liste over opprettede + kollisjoner. CSV-eksport
  // er tilgjengelig via ?format=csv på samme respons.
  const batchSchema = z.object({
    template: z.object(codeShape),
    quantity: z.coerce.number().int().min(1).max(5000),
    prefix: z.string().trim().max(20).optional(),
    length: z.coerce.number().int().min(6).max(24).optional(),
    // Task #1966 — `codeTemplate` støtter mønstre som `SUMMER-{6CHAR}`
    // hvor `{6CHAR}` byttes ut med en kryptografisk-tilfeldig
    // alfanumerisk streng på N tegn. Lengden må være 4..24.
    codeTemplate: z.string().trim().max(60).optional(),
    // Task #1966 — `previewOnly`: returner de første 10 kodene UTEN
    // å skrive til DB. Lar admin se hva mønsteret produserer.
    previewOnly: z.boolean().optional(),
  });
  app.post("/api/admin/discount-codes/batch", requireAdmin, requireSection("salg"), requireEditPermission, async (req, res) => {
    try {
      const parsed = batchSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { template, quantity, prefix, length, codeTemplate, previewOnly } = parsed.data;
      const data = normalizeScopePayload(template);
      const codeLen = length ?? 10;
      const prefixUpper = prefix ? normalizeCode(prefix) : "";
      // Task #1966 — `{NCHAR}`-substitusjon. Hvis ingen template er
      // angitt faller vi tilbake til klassisk prefix+random.
      const TEMPLATE_RE = /\{(\d+)CHAR\}/g;
      function genRandomChars(n: number): string {
        const out: string[] = [];
        while (out.join("").length < n) {
          const chunk = randomBytes(Math.max(8, n)).toString("base64").replace(/[^A-Z0-9]/gi, "").toUpperCase();
          out.push(chunk);
        }
        return out.join("").slice(0, n);
      }
      function buildOne(): string | null {
        if (codeTemplate) {
          const trimmed = codeTemplate.toUpperCase();
          const replaced = trimmed.replace(TEMPLATE_RE, (_m, n: string) => {
            const cnt = Math.max(4, Math.min(24, parseInt(n, 10) || 0));
            return genRandomChars(cnt);
          });
          return replaced.slice(0, 50);
        }
        const raw = genRandomChars(codeLen);
        return (prefixUpper + raw).slice(0, Math.min(50, prefixUpper.length + codeLen));
      }
      const seen = new Set<string>();
      const codes: string[] = [];
      const attemptsMax = Math.max(quantity * 5, quantity + 100);
      for (let i = 0; i < attemptsMax && codes.length < quantity; i += 1) {
        const candidate = buildOne();
        if (!candidate || candidate.length < 6) continue;
        if (seen.has(candidate)) continue;
        seen.add(candidate);
        codes.push(candidate);
      }
      if (codes.length < quantity) {
        return res.status(500).json({ error: "Klarte ikke å generere nok unike koder" });
      }
      if (previewOnly) {
        return res.json({
          ok: true,
          preview: true,
          sample: codes.slice(0, 10),
          totalPlanned: quantity,
        });
      }
      const batchId = randomBytes(8).toString("hex");
      const insertTemplate = {
        description: data.description ?? null,
        discountType: data.discountType,
        discountValue: data.discountValue,
        minOrderValue: data.minOrderValue ?? 0,
        maxUses: data.maxUses ?? null,
        maxUsesPerCustomer: data.maxUsesPerCustomer ?? 1,
        startsAt: data.startsAt ?? null,
        expiresAt: data.expiresAt ?? null,
        isActive: data.isActive ?? true,
        stackable: data.stackable ?? false,
        channels: data.channels ?? [],
        audience: data.audience ?? null,
        frontId: data.frontId ?? null,
        scope: data.scope ?? "all",
        scopeIds: data.scopeIds ?? [],
        triggerKind: data.triggerKind ?? "code",
        appliesTo: data.appliesTo ?? "all",
        priority: data.priority ?? 0,
        stackWith: data.stackWith ?? [],
        audienceRules: (data.audienceRules ?? null) as PromotionAudienceRules | null,
        tiers: (data.tiers ?? null) as DiscountTier[] | null,
        buyQuantity: data.buyQuantity ?? null,
        getQuantity: data.getQuantity ?? null,
        getProductIds: data.getProductIds ?? [],
        bundleProductIds: data.bundleProductIds ?? [],
        bundleTotalOre: data.bundleTotalOre ?? null,
        createdByUserId: req.session.userId ?? null,
      };
      const result = await createDiscountCodesBatch({
        template: insertTemplate as never,
        codes,
        batchId,
      });
      logAudit(req, "create", "discount_code", batchId, {
        batch: true,
        requested: quantity,
        created: result.created.length,
        collisions: result.collisions.length,
      });
      if (req.query.format === "csv") {
        const lines = ["code,id,batch_id"];
        for (const c of result.created) lines.push(`${c.code},${c.id},${batchId}`);
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="rabatt-batch-${batchId}.csv"`);
        return res.send(lines.join("\n"));
      }
      res.json({
        ok: true,
        batchId,
        created: result.created,
        collisions: result.collisions,
      });
    } catch (error) {
      logger.error("Admin", "Kunne ikke generere rabatt-batch", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke generere rabatt-batch" });
    }
  });

  // Task #1966 — LTV-rapport per kode. Leser cachet aggregat fra
  // system_settings (oppdateres av runHourlyTasks). Tom liste når
  // aggregatet ennå ikke har kjørt.
  app.get("/api/admin/discount-codes/ltv-report", requireAdmin, requireSection("salg"), async (_req, res) => {
    try {
      const setting = await storage.getSystemSetting("DISCOUNT_LTV_CACHE");
      const value = (setting?.value ?? null) as { generatedAt: string; rows: unknown[] } | null;
      res.json(value ?? { generatedAt: null, rows: [] });
    } catch (error) {
      logger.error("Admin", "Kunne ikke hente LTV-rapport", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente LTV-rapport" });
    }
  });

  app.get("/api/admin/discount-codes/:id", requireAdmin, requireSection("salg"), async (req, res) => {
    try {
      const code = await storage.getDiscountCodeById(req.params.id);
      if (!code) return res.status(404).json({ error: "Rabatt-kode ikke funnet" });
      res.json(code);
    } catch (error) {
      logger.error("Admin", "Kunne ikke hente rabatt-kode", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente rabatt-kode" });
    }
  });

  // Tidsserie over innløsninger pr dag, basert på `orders.discount_code`-snapshots.
  // R-1 vil senere introdusere `discount_code_uses`-tabellen for finere
  // attribusjon, men inntil videre er ordre-snapshot eneste sannhetskilde.
  app.get("/api/admin/discount-codes/:id/usage-timeseries", requireAdmin, requireSection("salg"), async (req, res) => {
    try {
      const dc = await storage.getDiscountCodeById(req.params.id);
      if (!dc) return res.status(404).json({ error: "Rabatt-kode ikke funnet" });
      const days = clampInt(req.query.days, 30, 1, 365);
      const since = new Date(Date.now() - days * 86400_000);
      const rows = await db
        .select({
          day: sql<string>`to_char(date_trunc('day', ${orders.createdAt}), 'YYYY-MM-DD')`.as("day"),
          count: sql<number>`count(*)::int`.as("count"),
          revenueOre: sql<number>`coalesce(sum(${orders.orderValue}), 0)::bigint`.as("revenue_ore"),
          discountOre: sql<number>`coalesce(sum(${orders.discountAmount}), 0)::bigint`.as("discount_ore"),
        })
        .from(orders)
        .where(and(
          eq(orders.discountCode, dc.code),
          gte(orders.createdAt, since),
        ))
        .groupBy(sql`date_trunc('day', ${orders.createdAt})`)
        .orderBy(sql`date_trunc('day', ${orders.createdAt}) asc`);
      // Fyll inn 0-dager så kurven blir kontinuerlig.
      const map = new Map<string, { count: number; revenueOre: number; discountOre: number }>();
      for (const r of rows) {
        map.set(r.day, {
          count: Number(r.count ?? 0),
          revenueOre: Number(r.revenueOre ?? 0),
          discountOre: Number(r.discountOre ?? 0),
        });
      }
      const series: Array<{ date: string; count: number; revenueOre: number; discountOre: number }> = [];
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date(Date.now() - i * 86400_000);
        const key = d.toISOString().slice(0, 10);
        const v = map.get(key);
        series.push({ date: key, count: v?.count ?? 0, revenueOre: v?.revenueOre ?? 0, discountOre: v?.discountOre ?? 0 });
      }
      res.json({ code: dc.code, days, series });
    } catch (error) {
      logger.error("Admin", "Kunne ikke hente tidsserie for rabatt-kode", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente tidsserie" });
    }
  });

  // Audit-historikk for koden (create/update/delete fra logAudit).
  app.get("/api/admin/discount-codes/:id/audit", requireAdmin, requireSection("salg"), async (req, res) => {
    try {
      const dc = await storage.getDiscountCodeById(req.params.id);
      if (!dc) return res.status(404).json({ error: "Rabatt-kode ikke funnet" });
      const rows = await db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          createdAt: auditLogs.createdAt,
          adminUser: auditLogs.adminUser,
          details: auditLogs.details,
          ipAddress: auditLogs.ipAddress,
        })
        .from(auditLogs)
        .where(and(eq(auditLogs.entityType, "discount_code"), eq(auditLogs.entityId, dc.id)))
        .orderBy(desc(auditLogs.createdAt))
        .limit(200);
      res.json({ rows });
    } catch (error) {
      logger.error("Admin", "Kunne ikke hente audit-historikk for rabatt-kode", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente audit-historikk" });
    }
  });

  // Task #1965 — Debug: "Test mot kunde" i drawer.
  // Tar en kunde-identitet (id, e-post eller telefon) og returnerer
  // hvordan promotion-resolveren ville evaluert hver audience-regel.
  // Brukes utelukkende i admin-UI; kjører ingen mutasjoner.
  app.post("/api/admin/discount-codes/:id/test-customer", requireAdmin, requireSection("salg"), async (req, res) => {
    try {
      const dc = await storage.getDiscountCodeById(req.params.id);
      if (!dc) return res.status(404).json({ error: "Rabatt-kode ikke funnet" });
      const schema = z.object({
        customerId: z.string().max(100).nullable().optional(),
        email: z.string().max(200).nullable().optional(),
        phone: z.string().max(40).nullable().optional(),
        context: z.enum(["one_time", "subscription"]).optional(),
      });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const snapshot = await loadCustomerSnapshot({
        customerId: parsed.data.customerId ?? null,
        email: parsed.data.email ?? null,
        phone: parsed.data.phone ?? null,
      });
      const audience = evaluateAudienceRules(dc.audienceRules ?? null, snapshot);
      const ctx = parsed.data.context ?? "one_time";
      const appliesOk = appliesToMatches(dc.appliesTo, ctx);
      // Task #1965 — Trigger er per definisjon "ok" i debug-flyten:
      // 'code' fyres når kunden taster kode (vi simulerer det her), og
      // 'auto' fyres automatisk når audience+appliesTo+aktiv-vinduet
      // matcher. Drawer-panelet bruker `wouldApply` som fasit.
      const triggerOk = true;

      res.json({
        code: { id: dc.id, code: dc.code, triggerKind: dc.triggerKind ?? "code", appliesTo: dc.appliesTo ?? "all" },
        snapshot,
        audience,
        appliesTo: { context: ctx, ok: appliesOk },
        trigger: { kind: dc.triggerKind ?? "code", ok: triggerOk },
        wouldApply: audience.match && appliesOk && triggerOk && (dc.isActive === true),
        isActive: dc.isActive,
      });
    } catch (error) {
      logger.error("Admin", "Kunne ikke teste rabatt-kode mot kunde", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke teste rabatt-kode mot kunde" });
    }
  });

  // Task #1965 — Auto-promotions for en gitt kontekst.
  // Returnerer alle aktive `triggerKind='auto'`-koder som matcher
  // kunde + kontekst (engangskjøp / abo) + front. Sortert etter
  // `priority` desc så caller kan plukke høyest-rangerte. Brukes av
  // estimat-/pricing-flyten for å applisere rabatter uten kode-input.
  const autoApplicableSchema = z.object({
    frontId: z.string().max(100).nullable().optional(),
    customerId: z.string().max(100).nullable().optional(),
    email: z.string().max(200).nullable().optional(),
    phone: z.string().max(40).nullable().optional(),
    context: z.enum(["one_time", "subscription"]).default("one_time"),
    orderAmount: z.coerce.number().int().min(0).default(0),
  });
  // Task #1965 — Lett rate-limit cache for /auto-applicable per
  // (customerKey, kode-set). Hindrer at storefront-spam dunker resolver
  // og audit-logging unødvendig (samme kunde, samme kurv, gjentatte
  // kall innenfor noen få sekunder gir cached match-liste). TTL er
  // bevisst kort (5s) så live-pris-oppdatering fortsatt føles snappy.
  const autoEvalCache = new Map<string, { at: number; payload: unknown }>();
  const AUTO_EVAL_TTL_MS = 5_000;
  function autoEvalKey(p: { frontId?: string | null; customerId?: string | null; email?: string | null; phone?: string | null; orderAmount: number; context: string }) {
    return [p.frontId ?? "", p.customerId ?? "", p.email ?? "", p.phone ?? "", p.orderAmount, p.context].join("|");
  }

  app.post("/api/discount-codes/auto-applicable", async (req, res) => {
    try {
      const parsed = autoApplicableSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ ok: false, error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { frontId, customerId, email, phone, context, orderAmount } = parsed.data;
      const cacheKey = autoEvalKey({ frontId, customerId, email, phone, orderAmount, context });
      const cached = autoEvalCache.get(cacheKey);
      const nowTs = Date.now();
      if (cached && nowTs - cached.at < AUTO_EVAL_TTL_MS) {
        return res.json(cached.payload);
      }
      const all = await storage.listDiscountCodes();
      const now = Date.now();
      const candidates = all.filter((dc) => (dc.triggerKind ?? "code") === "auto"
        && dc.isActive
        && (!dc.startsAt || dc.startsAt.getTime() <= now)
        && (!dc.expiresAt || dc.expiresAt.getTime() >= now)
        && (!dc.frontId || dc.frontId === frontId)
        && appliesToMatches(dc.appliesTo, context)
        && (!dc.minOrderValue || orderAmount >= dc.minOrderValue)
        && (dc.maxUses == null || dc.usesCount < dc.maxUses));
      // Bygg kunde-snapshot én gang og bruk for alle audience-evalueringer.
      const snapshot = (customerId || email || phone)
        ? await loadCustomerSnapshot({ customerId, email, phone })
        : null;
      const audienceMatched = candidates
        .map((dc) => ({ dc, audience: evaluateAudienceRules(dc.audienceRules ?? null, snapshot) }))
        .filter((c) => c.audience.match);

      // Task #1965 — Kjør stack-matrisen så vi returnerer KUN de
      // promotions som faktisk kan kombineres (greedy etter priority
      // desc + gjensidig stackWith-opt-in). Dette gjør at storefront-
      // estimat-flyten får et deterministisk sett — samme input gir
      // alltid samme output.
      const refs = audienceMatched.map(({ dc }) => ({
        id: dc.id,
        kind: "auto" as const,
        priority: dc.priority ?? 0,
        stackWith: ((dc.stackWith ?? []) as PromotionStackKind[]),
      }));
      const winners = combinePromotionsByPriority(refs);
      const winnerIds = new Set(winners.map((w) => w.id));
      const matches = audienceMatched.filter((c) => winnerIds.has(c.dc.id));
      // Task #1980 — "nær treff": kandidater som har bestått alle
      // strukturelle filtre (aktiv, dato, front, appliesTo,
      // minOrderValue) men hvor audience-evalueringen feilet. Brukes
      // av storefront for å vise "du gikk glipp av X fordi …" uten å
      // lekke kupong-kode (sentinel `_AUTO_*`).
      const nearMisses = candidates
        .map((dc) => ({ dc, audience: evaluateAudienceRules(dc.audienceRules ?? null, snapshot) }))
        .filter((c) => !c.audience.match);
      // Task #1980 — Auto-promotions er per definisjon ikke noe
      // kunden skal kunne taste inn. Vi returnerer derfor ALLTID
      // `code: null` for alle auto-promos (ikke bare sentinel-
      // prefiksen `_AUTO_*`). Det dekker også eventuelle legacy/feil-
      // konfigurerte auto-koder med "ekte" kode-streng.
      const sanitizeCode = (_code: string | null | undefined): string | null => null;
      const payload = {
        ok: true,
        matches: matches.map(({ dc, audience }) => ({
          id: dc.id,
          code: sanitizeCode(dc.code),
          name: dc.description ?? null,
          discountType: dc.discountType,
          discountValue: dc.discountValue,
          appliesTo: dc.appliesTo ?? "all",
          priority: dc.priority ?? 0,
          stackWith: dc.stackWith ?? [],
          audience,
        })),
        nearMisses: nearMisses.map(({ dc, audience }) => ({
          id: dc.id,
          code: sanitizeCode(dc.code),
          name: dc.description ?? null,
          discountType: dc.discountType,
          discountValue: dc.discountValue,
          appliesTo: dc.appliesTo ?? "all",
          priority: dc.priority ?? 0,
          // Bare avslag-årsakene er nyttige her — pass-reglene gir
          // ingen verdi til kunden.
          reasons: audience.reasons.filter((r) => !r.ok),
        })),
      };
      autoEvalCache.set(cacheKey, { at: nowTs, payload });
      // Lett GC: hvis cachen vokser over 1000 entries, trim ut alt eldre enn TTL.
      if (autoEvalCache.size > 1000) {
        for (const [k, v] of autoEvalCache.entries()) {
          if (nowTs - v.at >= AUTO_EVAL_TTL_MS) autoEvalCache.delete(k);
        }
      }
      res.json(payload);
    } catch (error) {
      logger.error("Admin", "Kunne ikke hente auto-applicable promotions", { error: String(error) });
      res.status(500).json({ ok: false, error: "Kunne ikke hente auto-rabatter" });
    }
  });

  app.post("/api/admin/discount-codes", requireAdmin, requireSection("salg"), requireEditPermission, async (req, res) => {
    try {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const data = normalizeScopePayload(parsed.data);
      // Task #1965 — Auto-promotions: hvis triggerKind='auto' og ingen
      // code er sendt, generer en deterministisk sentinel-streng som
      // ikke kan tastes inn (prefiks `_AUTO_`). Apply-routen blokkerer
      // alle koder som starter med `_AUTO_` så kunden ikke kan trigge
      // dem manuelt.
      const triggerKind = data.triggerKind ?? "code";
      const code = data.code
        ? normalizeCode(data.code)
        : (triggerKind === "auto"
            ? `_AUTO_${Math.random().toString(36).slice(2, 10).toUpperCase()}`
            : (() => { throw new Error("Kode er påkrevd"); })());
      // Task #1963 — Etter (code, frontId)-unique må duplikat-sjekken
      // matche scope: samme kode-streng kan eksistere på flere fronter
      // OG som global, så lenge ikke (code, frontId)-paret kolliderer.
      const targetFront = data.frontId ?? null;
      const all = await storage.getDiscountCodesByCodeAnywhere(code);
      if (all.some((c) => (c.frontId ?? null) === targetFront)) {
        return res.status(409).json({ error: "Koden finnes allerede" });
      }

      const created = await storage.createDiscountCode({
        code,
        description: data.description ?? null,
        discountType: data.discountType,
        discountValue: data.discountValue,
        minOrderValue: data.minOrderValue ?? 0,
        maxUses: data.maxUses ?? null,
        maxUsesPerCustomer: data.maxUsesPerCustomer ?? 1,
        startsAt: data.startsAt ?? null,
        expiresAt: data.expiresAt ?? null,
        isActive: data.isActive ?? true,
        stackable: data.stackable ?? false,
        channels: data.channels ?? [],
        audience: data.audience ?? null,
        frontId: data.frontId ?? null,
        scope: data.scope ?? "all",
        scopeIds: data.scopeIds ?? [],
        // Task #1965 — Promotion-paraply (R-3).
        triggerKind: data.triggerKind ?? "code",
        appliesTo: data.appliesTo ?? "all",
        priority: data.priority ?? 0,
        stackWith: data.stackWith ?? [],
        audienceRules: (data.audienceRules ?? null) as PromotionAudienceRules | null,
        // Task #1966 — Avanserte typer (R-4).
        tiers: (data.tiers ?? null) as DiscountTier[] | null,
        buyQuantity: data.buyQuantity ?? null,
        getQuantity: data.getQuantity ?? null,
        getProductIds: data.getProductIds ?? [],
        bundleProductIds: data.bundleProductIds ?? [],
        bundleTotalOre: data.bundleTotalOre ?? null,
        createdByUserId: req.session.userId ?? null,
      });
      logAudit(req, "create", "discount_code", created.id, { code: created.code });
      res.json(created);
    } catch (error) {
      logger.error("Admin", "Kunne ikke opprette rabatt-kode", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette rabatt-kode" });
    }
  });

  app.put("/api/admin/discount-codes/:id", requireAdmin, requireSection("salg"), requireEditPermission, async (req, res) => {
    try {
      const parsed = updateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const existing = await storage.getDiscountCodeById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Rabatt-kode ikke funnet" });

      // Hvis scope endres til "all" må vi tømme scopeIds, ellers står
      // gamle IDer igjen og kan lekke inn i checkout-validering.
      const data = normalizeScopePayload(parsed.data);
      if (data.scope === "all" && existing.scope !== "all") {
        data.scopeIds = [];
      }
      const update: Record<string, unknown> = {};
      if (data.code !== undefined) {
        const norm = normalizeCode(data.code);
        if (norm !== existing.code) {
          // Task #1963 — Duplikat-sjekk skal matche eksisterende
          // front-scope (data.frontId hvis satt, ellers den gjeldende).
          const targetFront = data.frontId !== undefined
            ? (data.frontId ?? null)
            : (existing.frontId ?? null);
          const all = await storage.getDiscountCodesByCodeAnywhere(norm);
          if (all.some((c) => c.id !== existing.id && (c.frontId ?? null) === targetFront)) {
            return res.status(409).json({ error: "Koden finnes allerede" });
          }
          update.code = norm;
        }
      }
      if (data.description !== undefined) update.description = data.description;
      if (data.discountType !== undefined) update.discountType = data.discountType;
      if (data.discountValue !== undefined) update.discountValue = data.discountValue;
      if (data.minOrderValue !== undefined) update.minOrderValue = data.minOrderValue ?? 0;
      if (data.maxUses !== undefined) update.maxUses = data.maxUses;
      if (data.maxUsesPerCustomer !== undefined) update.maxUsesPerCustomer = data.maxUsesPerCustomer ?? 1;
      if (data.startsAt !== undefined) update.startsAt = data.startsAt;
      if (data.expiresAt !== undefined) update.expiresAt = data.expiresAt;
      if (data.isActive !== undefined) update.isActive = data.isActive;
      if (data.stackable !== undefined) update.stackable = data.stackable;
      if (data.channels !== undefined) update.channels = data.channels;
      if (data.audience !== undefined) update.audience = data.audience;
      if (data.frontId !== undefined) update.frontId = data.frontId;
      if (data.scope !== undefined) update.scope = data.scope;
      if (data.scopeIds !== undefined) update.scopeIds = data.scopeIds;
      // Task #1965 — Promotion-paraply (R-3).
      if (data.triggerKind !== undefined) update.triggerKind = data.triggerKind;
      if (data.appliesTo !== undefined) update.appliesTo = data.appliesTo;
      if (data.priority !== undefined) update.priority = data.priority;
      if (data.stackWith !== undefined) update.stackWith = data.stackWith;
      if (data.audienceRules !== undefined) update.audienceRules = data.audienceRules;
      // Task #1966 — Avanserte typer (R-4).
      if (data.tiers !== undefined) update.tiers = data.tiers;
      if (data.buyQuantity !== undefined) update.buyQuantity = data.buyQuantity;
      if (data.getQuantity !== undefined) update.getQuantity = data.getQuantity;
      if (data.getProductIds !== undefined) update.getProductIds = data.getProductIds;
      if (data.bundleProductIds !== undefined) update.bundleProductIds = data.bundleProductIds;
      if (data.bundleTotalOre !== undefined) update.bundleTotalOre = data.bundleTotalOre;

      const updated = await storage.updateDiscountCode(existing.id, update as never);
      logAudit(req, "update", "discount_code", existing.id, { code: existing.code });
      res.json(updated);
    } catch (error) {
      logger.error("Admin", "Kunne ikke oppdatere rabatt-kode", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere rabatt-kode" });
    }
  });

  // Public validate-only endepunkt: lar storefront-checkout sjekke om
  // en rabatt-kode er gyldig for kurven og vise rabattbeløpet i ordre-
  // sammendraget. Endepunktet inkrementerer ALDRI usesCount — selve
  // innløsningen skjer i ordre-finalisering via
  // storage.incrementDiscountCodeUsesAtomic() som tar maxUses-grensen
  // atomisk og ikke kan race ved samtidige requests. Dette stenger en
  // DoS-flate der en uautentisert klient kunne brukt opp en kampanje.
  const applySchema = z.object({
    code: z.string().trim().min(1).max(50),
    orderAmount: z.coerce.number().int().min(0),
    frontId: z.string().max(100).nullable().optional(),
    productIds: z.array(z.string().max(100)).max(500).optional(),
    categoryIds: z.array(z.string().max(100)).max(500).optional(),
    // Task #1976 — bundle-IDer i kurven (settes av storefront når kurv-
    // linjen tilhører en bundle-instans). Brukes for scope='bundle'.
    bundleIds: z.array(z.string().max(100)).max(500).optional(),
    // Task #1966 — items-kontekst trengs for bxgy/bundle_fixed-typene
    // (uten enhetspris kan vi ikke regne beløpet). For percentage/
    // fixed_amount er feltet valgfritt.
    items: z.array(z.object({
      productId: z.string().max(100).nullable().optional(),
      unitPriceOre: z.coerce.number().int().min(0),
      quantity: z.coerce.number().int().min(1).max(1000),
    })).max(50).optional(),
    // Task #1963 — Identifikatorer slik at apply-endepunktet kan
    // forhåndsvise et "du har allerede brukt denne koden"-avvis før
    // kunden trykker "Bestill". Selve håndhevelsen skjer fortsatt i
    // checkout-pipelinen / ordre-finalisering.
    customerId: z.string().max(100).nullable().optional(),
    email: z.string().max(200).nullable().optional(),
    phone: z.string().max(40).nullable().optional(),
    // Task #1965 — Engangskjøp vs. abo-fornyelse for `appliesTo`.
    // Default 'one_time' fordi apply-endepunktet er primært brukt
    // av storefront-checkout for engangsordre.
    context: z.enum(["one_time", "subscription"]).optional(),
  });

  app.post("/api/discount-codes/apply", ipRateLimitDiscountApply, async (req, res) => {
    try {
      const parsed = applySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ ok: false, error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { code: rawCode, orderAmount, frontId, productIds, categoryIds, bundleIds, customerId, email, phone, context, items } = parsed.data;
      const code = normalizeCode(rawCode);
      // Task #1963 — Front-scopet oppslag: eksakt front-match først,
      // global fallback. Sikrer deterministisk valg når samme kode-
      // streng eksisterer på flere fronter.
      const dc = await storage.getDiscountCodeByCode(code, frontId ?? null);
      if (!dc) return res.status(404).json({ ok: false, error: "Ukjent rabatt-kode" });

      // Task #1965 — Auto-promotions kan ALDRI tas inn via en kode-input.
      // De matches mot kurv+kunde i estimat-fasen via /auto-applicable.
      if ((dc.triggerKind ?? "code") === "auto") {
        return res.status(404).json({ ok: false, error: "Ukjent rabatt-kode" });
      }

      const now = Date.now();
      if (!dc.isActive) return res.status(400).json({ ok: false, error: "Koden er pauset" });
      if (dc.startsAt && dc.startsAt.getTime() > now) return res.status(400).json({ ok: false, error: "Koden er ikke aktiv enda" });
      if (dc.expiresAt && dc.expiresAt.getTime() < now) return res.status(400).json({ ok: false, error: "Koden er utløpt" });
      if (dc.maxUses != null && dc.usesCount >= dc.maxUses) return res.status(400).json({ ok: false, error: "Koden har nådd maks bruk" });
      if (dc.minOrderValue && orderAmount < dc.minOrderValue) {
        // Task #1963 — minOrderValue er ØRE; vis kr-beløpet i feilen
        // (var "Krever minst kr 9900" når terskelen var 99 kr).
        const minKr = Math.floor(dc.minOrderValue / 100);
        return res.status(400).json({ ok: false, error: `Krever minst kr ${minKr} i ordre` });
      }
      // Front-scope: hvis koden er bundet til en bestemt front MÅ
      // klienten oppgi samme frontId. Manglende frontId avvises slik at
      // koden ikke kan brukes på andre fronter ved å utelate feltet.
      if (dc.frontId && dc.frontId !== frontId) {
        return res.status(400).json({ ok: false, error: "Koden gjelder ikke denne fronten" });
      }
      // Task #1965 — applies_to: 'subscription' | 'one_time' | 'all'.
      // Default-konteksten her er engangskjøp.
      const ctx = context ?? "one_time";
      if (!appliesToMatches(dc.appliesTo, ctx)) {
        return res.status(400).json({
          ok: false,
          error: ctx === "subscription"
            ? "Koden gjelder kun engangskjøp"
            : "Koden gjelder kun abonnement",
          errorCode: "APPLIES_TO_MISMATCH",
        });
      }
      // Task #1965 — Audience-rules: vi har en kunde-id eller minst
      // identitet (e-post / telefon) — bygg snapshot og kjør resolveren.
      // Gjest uten identitet får evaluert mot null-snapshot.
      if (dc.audienceRules && Object.keys(dc.audienceRules).length > 0) {
        const snapshot = await loadCustomerSnapshot({
          customerId: customerId ?? null,
          email: email ?? null,
          phone: phone ?? null,
        });
        const audience = evaluateAudienceRules(dc.audienceRules, snapshot);
        if (!audience.match) {
          const failed = audience.reasons.find((r) => !r.ok);
          return res.status(400).json({
            ok: false,
            error: failed?.reason ?? "Koden gjelder ikke for deg",
            errorCode: "AUDIENCE_MISMATCH",
          });
        }
      }
      // Produkt-/kategori-scope
      const scopeIds = (dc.scopeIds ?? []) as string[];
      if (dc.scope === "products" && scopeIds.length > 0) {
        const match = (productIds ?? []).some((id) => scopeIds.includes(id));
        if (!match) return res.status(400).json({ ok: false, error: "Koden gjelder ingen av produktene i kurven" });
      }
      if (dc.scope === "categories" && scopeIds.length > 0) {
        const match = (categoryIds ?? []).some((id) => scopeIds.includes(id));
        if (!match) return res.status(400).json({ ok: false, error: "Koden gjelder ingen av kategoriene i kurven" });
      }
      // Task #1976 — Bundle-scope.
      if (dc.scope === "bundle" && scopeIds.length > 0) {
        const match = (bundleIds ?? []).some((id) => scopeIds.includes(id));
        if (!match) return res.status(400).json({ ok: false, error: "Koden gjelder ingen av bundlene i kurven" });
      }

      // Task #1963 — preview av maxUsesPerCustomer. Hvis klienten har
      // sendt med identifikatorer (innlogget kunde, eller e-post/telefon
      // fra checkout-skjemaet) sjekker vi her så feilen vises før
      // submit. Endelig håndhevelse skjer atomisk i ordre-tx-en.
      if (dc.maxUsesPerCustomer != null && dc.maxUsesPerCustomer > 0) {
        const emailNorm = email ? email.trim().toLowerCase() : null;
        const phoneNorm = phone ? phone.replace(/\D/g, "") : null;
        if (customerId || emailNorm || phoneNorm) {
          const used = await storage.countActiveDiscountCodeUsesForCustomer(dc.id, {
            customerId: customerId ?? null,
            emailNorm,
            phoneNorm,
          });
          if (used >= dc.maxUsesPerCustomer) {
            // Task #1963 — Eksplisitt feil-kode (i tillegg til streng) så
            // klienten kan vise riktig melding/UI uten å parse strenger.
            return res.status(400).json({
              ok: false,
              error: "Du har allerede brukt denne rabatt-koden",
              errorCode: "BRUKT_MAKS_PER_KUNDE",
            });
          }
        }
      }

      let discountAmount = 0;
      if (dc.discountType === "percentage") {
        discountAmount = Math.round((orderAmount * dc.discountValue) / 100);
      } else if (dc.discountType === "fixed_amount") {
        discountAmount = Math.min(dc.discountValue, orderAmount);
      } else if (dc.discountType === "tiered" || dc.discountType === "bxgy" || dc.discountType === "bundle_fixed") {
        // Task #1966 — Avanserte typer.
        const pricingItems: PricingItem[] = (items ?? []).map((it) => ({
          productId: it.productId ?? null,
          unitPriceOre: it.unitPriceOre,
          quantity: it.quantity,
        }));
        if ((dc.discountType === "bxgy" || dc.discountType === "bundle_fixed") && pricingItems.length === 0) {
          return res.status(400).json({
            ok: false,
            error: "Denne rabatten trenger detaljer om varene i kurven",
            errorCode: "ITEMS_REQUIRED",
          });
        }
        discountAmount = Math.min(orderAmount, computeAdvancedDiscountAmountOre(dc, {
          orderAmountOre: orderAmount,
          items: pricingItems,
        }));
        if (discountAmount <= 0 && dc.discountType !== "tiered") {
          return res.status(400).json({
            ok: false,
            error: "Kurven oppfyller ikke kravene for denne rabatten",
            errorCode: "ADVANCED_NOT_QUALIFIED",
          });
        }
      }

      res.json({
        ok: true,
        code: dc.code,
        discountType: dc.discountType,
        discountValue: dc.discountValue,
        discountAmount,
        freeShipping: dc.discountType === "free_shipping",
        stackable: dc.stackable,
      });
    } catch (error) {
      logger.error("Checkout", "Kunne ikke anvende rabatt-kode", { error: String(error) });
      res.status(500).json({ ok: false, error: "Kunne ikke anvende rabatt-kode" });
    }
  });

  // Task #1963 — Audit-oppslag: alle innløsninger av en gitt kode med
  // status (aktiv / refundert / kansellert), beløp og kunde-snapshot.
  // Lar admin se nøyaktig hvilke ordrer som har brukt en kode og om de
  // ble refundert (i så fall teller raden ikke lenger mot maxUses).
  app.get("/api/admin/discount-codes/:id/uses", requireAdmin, requireSection("salg"), async (req, res) => {
    try {
      const code = await storage.getDiscountCodeById(req.params.id);
      if (!code) return res.status(404).json({ error: "Rabatt-kode ikke funnet" });
      const uses = await storage.listDiscountCodeUses(code.id);
      res.json({ code: { id: code.id, code: code.code, usesCount: code.usesCount }, uses });
    } catch (error) {
      logger.error("Admin", "Kunne ikke hente rabatt-kode-bruk", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente rabatt-kode-bruk" });
    }
  });

  app.delete("/api/admin/discount-codes/:id", requireAdmin, requireSection("salg"), requireDeletePermission, async (req, res) => {
    try {
      const existing = await storage.getDiscountCodeById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Rabatt-kode ikke funnet" });
      await storage.deleteDiscountCode(existing.id);
      logAudit(req, "delete", "discount_code", existing.id, { code: existing.code });
      res.json({ success: true });
    } catch (error) {
      logger.error("Admin", "Kunne ikke slette rabatt-kode", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette rabatt-kode" });
    }
  });
}
