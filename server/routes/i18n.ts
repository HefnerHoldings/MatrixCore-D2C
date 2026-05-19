// Task #821 — API for valuta og locale.
//
// Admin-endepunkter (krever requireAdmin + front-scope-sjekk via
// userCanAccessFront — front-bundne admins kan ikke nå andre fronters
// data ved å bare gjette UUID):
//   GET    /api/admin/i18n/fronts/:frontId/config
//   PUT    /api/admin/i18n/fronts/:frontId/config
//   GET    /api/admin/i18n/fronts/:frontId/strings?locale=...
//   PUT    /api/admin/i18n/fronts/:frontId/strings    (upsert én rad)
//   DELETE /api/admin/i18n/strings/:id                (krever eierskap)
//   GET    /api/admin/i18n/rates
//   POST   /api/admin/i18n/rates                      (manuell override, superadmin)
//   POST   /api/admin/i18n/rates/sync                 (kjør ECB-sync nå, superadmin)
//
// `:frontId === 'global'` er bare lov for superadmin (uten egen frontId).
// Kursene er globale (deles av alle fronter), så POST/sync er begrenset til
// superadmin for å unngå at en front-bundet admin flytter priser på andre
// fronter.
//
// `:frontId === 'global'` er bare lov for superadmin (uten egen frontId).
//
// Storefront-endepunkter (offentlige, krever req.front fra middleware):
//   GET    /api/storefront/v1/i18n?locale=...
//   GET    /api/storefront/v1/locales
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireAdmin, requireSuperAdmin, userCanAccessFront } from "../auth";
import { asyncHandler } from "./shared";
import * as store from "../storage/i18n";
import { syncEcbRates, ensureFreshEcbRates } from "../services/currency-service";
import {
  frontLocaleConfigSchema,
  insertCurrencyRateSchema,
  DEFAULT_I18N_STRINGS,
  SUPPORTED_CURRENCIES,
  SUPPORTED_LOCALES,
  type SupportedLocale,
  brandbooks,
  brandRules,
} from "@shared/schema";
import { logger } from "../logger";
import { logAudit } from "../audit";
import type { FrontContext } from "../services/front-resolver";
import { callAI } from "../ai-provider";
import { db } from "../db";
import { eq, and, gte, sql } from "drizzle-orm";
import { extractToneRules } from "../engines/brandbook-engine";
import { auditLogs } from "@shared/schema";
import { getEffectiveLimits, currentPeriod } from "../services/tenant-billing/plans";

const TAG = "I18n";

const upsertStringSchema = z.object({
  locale: z.enum(SUPPORTED_LOCALES),
  key: z.string().min(1).max(200),
  value: z.string().max(2000),
});

// Felles guard: returnerer true hvis innlogget admin har lov å se/endre
// ressurs på den angitte frontId. Sender 403 og returnerer false ellers.
// `'global'` (frontId=NULL) krever superadmin (ingen sesjon-frontId).
function assertFrontAccess(req: Request, res: Response, frontIdParam: string): boolean {
  if (frontIdParam === "global") {
    if (req.session.role === "superadmin" && !req.session.frontId) return true;
    res.status(403).json({ error: "forbidden", reason: "global_strings_require_superadmin" });
    return false;
  }
  if (!userCanAccessFront(req, frontIdParam)) {
    res.status(403).json({ error: "forbidden", reason: "front_scope_mismatch" });
    return false;
  }
  return true;
}

export function registerI18nRoutes(app: Express): void {
  // ---- per-front locale-config -----------------------------------------
  app.get("/api/admin/i18n/fronts/:frontId/config", requireAdmin, asyncHandler(async (req, res) => {
    if (!assertFrontAccess(req, res, req.params.frontId)) return;
    const config = await store.getFrontLocaleConfig(req.params.frontId);
    res.json(config);
  }));

  app.put("/api/admin/i18n/fronts/:frontId/config", requireAdmin, asyncHandler(async (req, res) => {
    if (!assertFrontAccess(req, res, req.params.frontId)) return;
    const parsed = frontLocaleConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    const userId = req.session?.userId ?? null;
    const row = await store.setFrontLocaleConfig(req.params.frontId, parsed.data, userId);
    await logAudit(req, "update", "front_locales", req.params.frontId, parsed.data as Record<string, unknown>).catch(() => undefined);
    res.json(row);
  }));

  // ---- i18n_strings ----------------------------------------------------
  app.get("/api/admin/i18n/fronts/:frontId/strings", requireAdmin, asyncHandler(async (req, res) => {
    if (!assertFrontAccess(req, res, req.params.frontId)) return;
    const locale = typeof req.query.locale === "string" ? req.query.locale : undefined;
    const useGlobal = req.params.frontId === "global";
    const rows = await store.listI18nStrings(useGlobal ? null : req.params.frontId, locale);
    res.json(rows);
  }));

  app.put("/api/admin/i18n/fronts/:frontId/strings", requireAdmin, asyncHandler(async (req, res) => {
    if (!assertFrontAccess(req, res, req.params.frontId)) return;
    const parsed = upsertStringSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    const userId = req.session?.userId ?? null;
    const useGlobal = req.params.frontId === "global";
    const row = await store.upsertI18nString({
      frontId: useGlobal ? null : req.params.frontId,
      locale: parsed.data.locale,
      key: parsed.data.key,
      value: parsed.data.value,
      updatedBy: userId,
    });
    await logAudit(req, "upsert", "i18n_strings", row.id, { locale: row.locale, key: row.key }).catch(() => undefined);
    res.json(row);
  }));

  // Task #927 — bulk-eksport: alle (locale, key) for valgt scope. Brukes
  // av admin-UI til CSV-nedlasting og som baseline for diff-preview før
  // import.
  app.get("/api/admin/i18n/fronts/:frontId/strings/all", requireAdmin, asyncHandler(async (req, res) => {
    if (!assertFrontAccess(req, res, req.params.frontId)) return;
    const useGlobal = req.params.frontId === "global";
    const rows = await store.listI18nStrings(useGlobal ? null : req.params.frontId);
    res.json(rows);
  }));

  // Task #927 — bulk-import. Body: { rows: [{locale, key, value}] }.
  // Tom value sletter eksisterende override (faller tilbake til DEFAULT).
  const bulkImportSchema = z.object({
    rows: z.array(z.object({
      locale: z.enum(SUPPORTED_LOCALES),
      key: z.string().min(1).max(200),
      value: z.string().max(2000),
    })).max(5000),
  });
  app.post("/api/admin/i18n/fronts/:frontId/strings/bulk", requireAdmin, asyncHandler(async (req, res) => {
    if (!assertFrontAccess(req, res, req.params.frontId)) return;
    const parsed = bulkImportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    const userId = req.session?.userId ?? null;
    const useGlobal = req.params.frontId === "global";
    const result = await store.bulkApplyI18nStrings(
      useGlobal ? null : req.params.frontId,
      parsed.data.rows,
      userId,
    );
    await logAudit(req, "bulk_import", "i18n_strings", req.params.frontId, {
      upserted: result.upserted, deleted: result.deleted, skipped: result.skipped,
    }).catch(() => undefined);
    res.json(result);
  }));

  // ---- AI-oversettelse av tomme språk-felt -----------------------------
  // Task #928 — admin kan be AI om en oversettelse fra default-katalogen
  // (kilde-locale, typisk nb-NO eller en-GB) til valgt locale. Returnerer
  // bare forslaget — admin må lagre via PUT-endepunktet over.
  //
  // To moduser:
  //   * { items: [{ key, sourceText }], ... } — bulk
  //   * { key, sourceText, ... }              — én rad
  // Brand-tone hentes fra første brandbook med tone-regler (best-effort,
  // skip ved feil). frontId scope-sjekkes for IDOR-vern. AI-token-bruken
  // måles via callAI(frontId)-meteren slik at den vises i AI-rapporten.
  const translateItemSchema = z.object({
    key: z.string().min(1).max(200),
    sourceText: z.string().min(1).max(2000),
  });
  const translateRequestSchema = z.object({
    frontId: z.string().min(1),
    sourceLocale: z.enum(SUPPORTED_LOCALES),
    targetLocale: z.enum(SUPPORTED_LOCALES),
    items: z.array(translateItemSchema).min(1).max(200).optional(),
    key: z.string().min(1).max(200).optional(),
    sourceText: z.string().min(1).max(2000).optional(),
  }).refine(
    (data) => Array.isArray(data.items) || (typeof data.key === "string" && typeof data.sourceText === "string"),
    { message: "either items[] or {key,sourceText} required" },
  );

  app.post("/api/admin/i18n/translate", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = translateRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    const { frontId, sourceLocale, targetLocale } = parsed.data;
    if (!assertFrontAccess(req, res, frontId)) return;
    if (sourceLocale === targetLocale) {
      return res.status(400).json({ error: "validation_failed", details: { _errors: ["source_equals_target"] } });
    }

    const items = parsed.data.items ?? [{ key: parsed.data.key!, sourceText: parsed.data.sourceText! }];

    // Best-effort brand-tone-kontekst. Hvis brandbook eller regler
    // mangler, kjører vi uten — oversettelsen blir bare litt mer nøytral.
    let toneContext = "";
    try {
      const [book] = await db.select().from(brandbooks).limit(1);
      if (book) {
        const rules = await db.select().from(brandRules).where(eq(brandRules.brandbookId, book.id));
        const tones = extractToneRules(rules);
        const useWords = tones.find((t) => t.type === "tone_words")?.words ?? [];
        const avoidWords = tones.find((t) => t.type === "avoid_words")?.words ?? [];
        const voice = tones.find((t) => t.type === "voice")?.words ?? [];
        const parts: string[] = [];
        if (useWords.length) parts.push(`Foretrukne ord: ${useWords.join(", ")}.`);
        if (avoidWords.length) parts.push(`Unngå disse ordene: ${avoidWords.join(", ")}.`);
        if (voice.length) parts.push(`Stemme/stil: ${voice.join(" ")}.`);
        if (parts.length) toneContext = `\nMerkevare-tone (Brandbook):\n${parts.join("\n")}`;
      }
    } catch (err: unknown) {
      logger.warn(TAG, "brandbook tone-load feilet", { error: err instanceof Error ? err.message : String(err) });
    }

    // Én AI-kall per request — vi ber om JSON med samme nøkler tilbake.
    // Bevarer placeholders som {currency}, {price} osv. uoversatt.
    const payload = items.map((it) => ({ key: it.key, source: it.sourceText }));
    const systemPrompt =
      `Du er en profesjonell oversetter for en e-handelsbutikk. Oversett UI-strenger fra ${sourceLocale} til ${targetLocale}. ` +
      `Bevar alle placeholders i krøllparenteser uendret (f.eks. {currency}, {price}). Bevar tegnsetting og stor/liten bokstav. ` +
      `Behold lengden så nær originalen som mulig — dette er knapper og labels.${toneContext}\n` +
      `Svar KUN med gyldig JSON på formen {"translations":[{"key":"...","value":"..."}]}, ingen ekstra tekst.`;
    const userPrompt = JSON.stringify({ items: payload });

    let aiResult;
    try {
      aiResult = await callAI({
        maxTokens: Math.min(4096, 256 + items.length * 120),
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
        temperature: 0.2,
        frontId: frontId === "global" ? null : frontId,
      });
    } catch (err: unknown) {
      logger.warn(TAG, "AI-oversettelse feilet", { error: err instanceof Error ? err.message : String(err) });
      return res.status(502).json({ error: "ai_unavailable", message: err instanceof Error ? err.message : "AI-tjenesten er ikke tilgjengelig." });
    }

    const jsonMatch = aiResult.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      logger.warn(TAG, "AI-oversettelse: kunne ikke parse svar", { sample: aiResult.text.slice(0, 200) });
      return res.status(502).json({ error: "ai_parse_failed" });
    }
    let parsedJson: { translations?: Array<{ key: string; value: string }> };
    try {
      parsedJson = JSON.parse(jsonMatch[0]);
    } catch {
      return res.status(502).json({ error: "ai_parse_failed" });
    }
    const map = new Map<string, string>();
    for (const t of parsedJson.translations ?? []) {
      if (typeof t?.key === "string" && typeof t?.value === "string") {
        map.set(t.key, t.value);
      }
    }
    const translations = items.map((it) => ({
      key: it.key,
      value: map.get(it.key) ?? "",
    }));

    await logAudit(req, "ai_translate", "i18n_strings", frontId, {
      sourceLocale, targetLocale, count: items.length, provider: aiResult.provider,
      inputTokens: aiResult.inputTokens, outputTokens: aiResult.outputTokens,
    }).catch(() => undefined);

    res.json({
      translations,
      provider: aiResult.provider,
      inputTokens: aiResult.inputTokens,
      outputTokens: aiResult.outputTokens,
    });
  }));

  // Task #1440 — månedstotal for AI-oversettelser. Aggregerer audit-rader
  // (action='ai_translate', entity_id=frontId) for inneværende måned (UTC)
  // og estimerer NOK-kostnad fra plan-overage-raten (per 1 000 tokens, øre).
  // Brukes av Språk-fanen til å vise forbruket før admin kjører bulk-knappen.
  app.get("/api/admin/i18n/translate-usage/:frontId", requireAdmin, asyncHandler(async (req, res) => {
    if (!assertFrontAccess(req, res, req.params.frontId)) return;
    const period = currentPeriod();
    // Start of current UTC month
    const now = new Date();
    const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const [agg] = await db
      .select({
        callCount: sql<number>`count(*)::int`,
        inputTokens: sql<number>`coalesce(sum(((${auditLogs.details})->>'inputTokens')::int), 0)::int`,
        outputTokens: sql<number>`coalesce(sum(((${auditLogs.details})->>'outputTokens')::int), 0)::int`,
        rowCount: sql<number>`coalesce(sum(((${auditLogs.details})->>'count')::int), 0)::int`,
      })
      .from(auditLogs)
      .where(and(
        eq(auditLogs.action, "ai_translate"),
        eq(auditLogs.entityType, "i18n_strings"),
        eq(auditLogs.entityId, req.params.frontId),
        gte(auditLogs.createdAt, startOfMonth),
      ));
    const inputTokens = Number(agg?.inputTokens ?? 0);
    const outputTokens = Number(agg?.outputTokens ?? 0);
    const totalTokens = inputTokens + outputTokens;
    let unitOrePer1k = 0;
    if (req.params.frontId !== "global") {
      try {
        const eff = await getEffectiveLimits(req.params.frontId);
        unitOrePer1k = eff?.plan.overageRates.ai_tokens ?? 0;
      } catch (err: unknown) {
        logger.warn(TAG, "getEffectiveLimits feilet for translate-usage", { error: err instanceof Error ? err.message : String(err) });
      }
    }
    const costOre = Math.ceil(totalTokens / 1000) * unitOrePer1k;
    res.json({
      period,
      callCount: Number(agg?.callCount ?? 0),
      rowCount: Number(agg?.rowCount ?? 0),
      inputTokens,
      outputTokens,
      totalTokens,
      unitOrePer1000Tokens: unitOrePer1k,
      estimatedCostNok: costOre / 100,
    });
  }));

  app.delete("/api/admin/i18n/strings/:id", requireAdmin, asyncHandler(async (req, res) => {
    // Sjekk eierskap først — IDOR-vern.
    const existing = await store.getI18nStringById(req.params.id);
    if (!existing) return res.status(404).json({ error: "not_found" });
    if (existing.frontId == null) {
      // Global rad — kun superadmin uten egen frontId.
      if (req.session.role !== "superadmin" || req.session.frontId) {
        return res.status(403).json({ error: "forbidden", reason: "global_strings_require_superadmin" });
      }
    } else if (!userCanAccessFront(req, existing.frontId)) {
      return res.status(403).json({ error: "forbidden", reason: "front_scope_mismatch" });
    }
    const ok = await store.deleteI18nString(req.params.id);
    await logAudit(req, "delete", "i18n_strings", req.params.id, { locale: existing.locale, key: existing.key }).catch(() => undefined);
    res.json({ ok });
  }));

  // ---- currency_rates --------------------------------------------------
  // Kursene er globale (én tabell deles av alle fronter). Listen er trygg
  // å lese for alle admins; manuell skriv loggføres med bruker + IP og
  // er begrenset til superadmin.
  app.get("/api/admin/i18n/rates", requireAdmin, asyncHandler(async (req, res) => {
    const base = typeof req.query.base === "string" ? req.query.base : undefined;
    const rows = await store.listLatestRates(base);
    res.json(rows);
  }));

  // Task #942 — Read-only historikk over alle ECB/manual-rader for revisjon.
  // Filtrerbar på base, quote og dato-intervall (effectiveDate). Returnerer
  // JSON som default; `?format=csv` gir et regnskaps-vennlig CSV-utdrag.
  // Alle admins kan lese (kursene er globale og ikke sensitive); endringer
  // er fortsatt begrenset til superadmin via POST /rates.
  const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  // Task #1439 — `include_orders=true` beriker hver rad med valid_until
  // (neste-kurs-dato for samme par), antall berørte ordrer og en liste av
  // ordrenummer. Brukes både av JSON-responsen (for "Vis ordre"-aksjonen i
  // admin-UI som filtrerer ordrelisten) og av CSV-eksporten (ekstra kolonner
  // for revisjon).
  const truthy = z.union([z.literal("true"), z.literal("1"), z.literal("yes")])
    .transform(() => true)
    .or(z.union([z.literal("false"), z.literal("0"), z.literal("no"), z.literal(""), z.undefined()]).transform(() => false));
  const ratesHistoryQuerySchema = z.object({
    base: z.enum(SUPPORTED_CURRENCIES).optional(),
    quote: z.enum(SUPPORTED_CURRENCIES).optional(),
    from: z.string().regex(ISO_DATE_RE).optional(),
    to: z.string().regex(ISO_DATE_RE).optional(),
    limit: z.coerce.number().int().positive().max(10000).optional(),
    format: z.enum(["json", "csv"]).optional(),
    include_orders: truthy.optional(),
  });

  app.get("/api/admin/i18n/rates/history", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = ratesHistoryQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    const { format, include_orders, ...filter } = parsed.data;
    if (filter.from && filter.to && filter.from > filter.to) {
      return res.status(400).json({ error: "validation_failed", reason: "from_after_to" });
    }
    const escape = (v: string): string => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;

    if (include_orders) {
      const rows = await store.listRatesHistoryWithOrders(filter);
      if (format === "csv") {
        const header = "id,base_currency,quote_currency,rate,source,effective_date,fetched_at,valid_until,order_count,order_numbers\n";
        const body = rows.map(r => [
          r.id,
          r.baseCurrency,
          r.quoteCurrency,
          r.rate,
          r.source,
          r.effectiveDate,
          r.fetchedAt instanceof Date ? r.fetchedAt.toISOString() : String(r.fetchedAt),
          r.validUntil ?? "",
          String(r.orderCount),
          r.orderNumbers.join("|"),
        ].map(escape).join(",")).join("\n");
        const fname = `currency-rates-history-${new Date().toISOString().slice(0, 10)}.csv`;
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${fname}"`);
        return res.send(header + body + (body ? "\n" : ""));
      }
      return res.json(rows);
    }

    const rows = await store.listRatesHistory(filter);
    if (format === "csv") {
      const header = "id,base_currency,quote_currency,rate,source,effective_date,fetched_at\n";
      const body = rows.map(r => [
        r.id,
        r.baseCurrency,
        r.quoteCurrency,
        r.rate,
        r.source,
        r.effectiveDate,
        r.fetchedAt instanceof Date ? r.fetchedAt.toISOString() : String(r.fetchedAt),
      ].map(escape).join(",")).join("\n");
      const fname = `currency-rates-history-${new Date().toISOString().slice(0, 10)}.csv`;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${fname}"`);
      return res.send(header + body + (body ? "\n" : ""));
    }
    res.json(rows);
  }));

  // Manuell kurs-skriving og ECB-sync påvirker ALLE fronter (kursene er
  // globale). Begrenset til superadmin slik at en front-bundet admin
  // ikke kan flytte priser på andre fronter.
  app.post("/api/admin/i18n/rates", requireSuperAdmin, asyncHandler(async (req, res) => {
    const parsed = insertCurrencyRateSchema.safeParse({
      ...req.body,
      source: "manual",
      effectiveDate: req.body.effectiveDate ?? new Date().toISOString().slice(0, 10),
    });
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    const row = await store.upsertRate(parsed.data);
    // Task #936 — invalider rates-cachen så neste kvittering / faktura
    // ser den manuelle overriden umiddelbart.
    const { invalidateRatesCache } = await import("../services/currency/rates-cache");
    invalidateRatesCache();
    await logAudit(req, "manual_rate", "currency_rates", row.id, {
      base: row.baseCurrency, quote: row.quoteCurrency, rate: row.rate, date: row.effectiveDate,
    }).catch(() => undefined);
    res.json(row);
  }));

  app.post("/api/admin/i18n/rates/sync", requireSuperAdmin, asyncHandler(async (_req, res) => {
    const result = await syncEcbRates();
    res.json(result);
  }));

  // ---- storefront ------------------------------------------------------
  app.get("/api/storefront/v1/i18n", asyncHandler(async (req: Request, res: Response) => {
    const ctx = (req as Request & { front?: FrontContext | null }).front ?? null;
    const frontId = ctx?.front?.id ?? null;
    const localeRaw = typeof req.query.locale === "string" ? req.query.locale : "nb-NO";
    const locale: SupportedLocale = (SUPPORTED_LOCALES as readonly string[]).includes(localeRaw)
      ? (localeRaw as SupportedLocale) : "nb-NO";
    const fallback = DEFAULT_I18N_STRINGS[locale] ?? DEFAULT_I18N_STRINGS["nb-NO"];
    let overrides: Record<string, string> = {};
    if (frontId) {
      try {
        overrides = await store.resolveI18nForFront(frontId, locale);
      } catch (err: unknown) {
        logger.warn(TAG, "i18n-resolve feilet", { error: err instanceof Error ? err.message : String(err) });
      }
    }
    res.json({ locale, strings: { ...fallback, ...overrides } });
  }));

  app.get("/api/storefront/v1/locales", asyncHandler(async (req: Request, res: Response) => {
    const ctx = (req as Request & { front?: FrontContext | null }).front ?? null;
    const frontId = ctx?.front?.id ?? null;
    const config = frontId ? await store.getFrontLocaleConfig(frontId) : null;

    // Task #883 — pull-on-demand fallback. Hvis fronten kjører i ECB-modus
    // og kursene er > 4t gamle, fyrer vi en bakgrunns-sync så neste request
    // får ferskere data. Throttlet via `ensureFreshEcbRates` så samtidige
    // klienter ikke trigger duplikat-fetcher. Eksplisitt fire-and-forget —
    // vi vil ikke at denne respons-tiden skal henge på ECB-feeden.
    if (config?.rateMode === "ecb_daily") {
      void ensureFreshEcbRates().catch((err: unknown) => {
        logger.warn(TAG, "ensureFreshEcbRates feilet", { error: err instanceof Error ? err.message : String(err) });
      });
    }

    // Task #995 — gå via samme in-memory cache som kvitterings-/faktura-flyten
    // (Task #936) i stedet for et direkte DB-treff per storefront-sidelast.
    // ECB-sync og admin-`upsertRate` invaliderer cachen, så ferske kurser
    // vises umiddelbart etter en skriving.
    const { getCachedRateRows } = await import("../services/currency/rates-cache");
    const dbRates = await getCachedRateRows();

    // Front-konfigen styrer hvilke kurser storefronten faktisk får servert:
    //   * `rateMode === 'manual'` → bruk konfig.manualRates som autoritativ
    //     kilde (faktorer base→quote). DB-kurser ignoreres for paret hvis
    //     en manuell verdi finnes.
    //   * `rateMode === 'ecb_daily'` → bruk DB-kurser (hvor ECB-jobben
    //     skriver). Manuelle DB-overrides (source='manual') vinner uansett
    //     fordi siste rad-pr-par lokt vinner.
    const base = config?.baseCurrency ?? "NOK";
    const supported = config?.supportedCurrencies ?? ["NOK"];
    const manual = config?.manualRates ?? {};
    const out: Array<{ base: string; quote: string; rate: number; source: string; effectiveDate: string | null; fetchedAt: string | null }> = [];
    let newestFetchedAt: Date | null = null;
    if (config?.rateMode === "manual") {
      for (const quote of supported) {
        if (quote === base) continue;
        const factor = manual[quote];
        if (typeof factor === "number" && factor > 0) {
          // manuell konfig-faktor har ingen hente-tid — la fetchedAt være null.
          out.push({ base, quote, rate: factor, source: "manual_config", effectiveDate: null, fetchedAt: null });
        }
      }
    } else {
      for (const r of dbRates) {
        const fetchedAt = r.fetchedAt instanceof Date
          ? r.fetchedAt
          : (r.fetchedAt ? new Date(r.fetchedAt as unknown as string) : null);
        if (fetchedAt && (!newestFetchedAt || fetchedAt > newestFetchedAt)) {
          newestFetchedAt = fetchedAt;
        }
        out.push({
          base: r.baseCurrency,
          quote: r.quoteCurrency,
          rate: Number(r.rate),
          source: r.source,
          effectiveDate: r.effectiveDate,
          fetchedAt: fetchedAt ? fetchedAt.toISOString() : null,
        });
      }
    }

    // Task #995 — kort Cache-Control som matcher rates-cachen sin TTL-følelse.
    // Kursene oppdateres bare av ECB-sync (~hver 4. time) eller manuell admin-
    // override, så CDN/browser kan trygt holde svaret i 60s. Server-side
    // invalidering er fortsatt umiddelbar via `invalidateRatesCache()`.
    res.setHeader("Cache-Control", "public, max-age=60");
    res.json({
      supportedLocales: config?.supportedLocales ?? ["nb-NO"],
      defaultLocale: config?.defaultLocale ?? "nb-NO",
      supportedCurrencies: supported,
      baseCurrency: base,
      rateMode: config?.rateMode ?? "manual",
      priceSuffix: config?.priceSuffix ?? {},
      roundingRules: config?.roundingRules ?? {},
      rates: out,
      ratesFetchedAt: newestFetchedAt ? newestFetchedAt.toISOString() : null,
      catalog: { currencies: SUPPORTED_CURRENCIES, locales: SUPPORTED_LOCALES },
    });
  }));
}
