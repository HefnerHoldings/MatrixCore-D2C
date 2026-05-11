// Task #2013 (SS-3) — Admin-CRUD for søke-synonymer + redirects + AI-
// drevet "Foreslå synonymer fra no-results"-funksjon.
//
// Mønster matcher `multi-subscription-discount-rules` (samme front-
// scoping-regel: front-scopet admin MÅ sende `frontId` i GET; superadmin
// kan liste på tvers).
import type { Express, Request, Response } from "express";
import { sql, and, eq, isNull, or, desc } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { requireAdmin, userCanAccessFront, currentSessionFrontId } from "../auth";
// userCanAccessFront brukes for read-scope (les både global + egen front);
// canWriteFrontResource (definert nedenfor) er strengere og brukes for
// alle mutasjoner.
import { adminRateLimit } from "../middleware/admin-rate-limit";
import {
  searchSynonyms,
  searchRedirects,
  insertSearchSynonymSchema,
  insertSearchRedirectSchema,
  SEARCH_REDIRECT_MATCH_MODES,
} from "@shared/schema";
import {
  ensureSearchSynonymRedirectTables,
  invalidateSearchContentCache,
} from "../services/search-synonyms-redirects";
import { ensureSearchAnalyticsEventsTable } from "../services/search-analytics-events-ensure";
import { runTemplate } from "../services/ai-prompts-store";

const TAG = "AdminSearchContent";

function asyncHandler(
  fn: (req: Request, res: Response) => Promise<unknown>,
): (req: Request, res: Response) => void {
  return (req, res) => {
    fn(req, res).catch((err) => {
      logger.error(TAG, "route failed", { url: req.url, err: String(err) });
      if (!res.headersSent) res.status(500).json({ error: "internal_error" });
    });
  };
}

function requireFrontIdForScopedAdmin(req: Request, frontIdParam: string | null | undefined):
  | { ok: true; frontId: string | null }
  | { ok: false; status: number; body: Record<string, string> }
{
  const sessionFrontId = currentSessionFrontId(req);
  const isSuperadmin = !sessionFrontId; // session uten frontId ⇒ ikke front-låst
  const requested = typeof frontIdParam === "string" && frontIdParam.length > 0 ? frontIdParam : null;
  if (!isSuperadmin && !requested) {
    return { ok: false, status: 400, body: { error: "frontId_paakrevd_for_front_scopet_admin" } };
  }
  if (requested && !userCanAccessFront(req, requested)) {
    return { ok: false, status: 403, body: { error: "front_access_denied" } };
  }
  return { ok: true, frontId: requested };
}

// Strikt write-guard: front-scopet admin kan KUN røre rader som matcher
// egen frontId. Globale rader (frontId === null) er forbeholdt
// superadmin. Gjelder for create/patch/delete (userCanAccessFront
// behandler null som "alle har tilgang", noe som er feil for skriving).
function canWriteFrontResource(req: Request, resourceFrontId: string | null | undefined): boolean {
  const sessionFrontId = currentSessionFrontId(req);
  const isSuperadmin = !sessionFrontId;
  if (isSuperadmin) return true;
  return !!resourceFrontId && resourceFrontId === sessionFrontId;
}

function dedupeNormalizeTerms(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const t of raw) {
    if (typeof t !== "string") continue;
    const norm = t.trim().toLowerCase();
    if (!norm) continue;
    if (norm.length > 64) continue;
    out.add(norm);
  }
  return Array.from(out);
}

export function registerAdminSearchContentRoutes(app: Express): void {
  const mutationLimit = adminRateLimit("search-content-mutation");
  const aiLimit = adminRateLimit("search-content-ai");

  // -------------------------------------------------------------------
  // SYNONYMS
  // -------------------------------------------------------------------
  app.get("/api/admin/search/synonyms", requireAdmin, asyncHandler(async (req, res) => {
    await ensureSearchSynonymRedirectTables();
    const scope = requireFrontIdForScopedAdmin(req, req.query.frontId as string | undefined);
    if (!scope.ok) return res.status(scope.status).json(scope.body);
    const includeGlobal = req.query.includeGlobal !== "false";
    const where = scope.frontId
      ? (includeGlobal
          ? or(eq(searchSynonyms.frontId, scope.frontId), isNull(searchSynonyms.frontId))
          : eq(searchSynonyms.frontId, scope.frontId))
      : undefined;
    const rows = await db.select().from(searchSynonyms)
      .where(where as any)
      .orderBy(desc(searchSynonyms.updatedAt));
    res.json(rows);
  }));

  app.post("/api/admin/search/synonyms", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    await ensureSearchSynonymRedirectTables();
    const parsed = insertSearchSynonymSchema.safeParse({
      ...req.body,
      terms: dedupeNormalizeTerms(req.body?.terms),
    });
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    if (parsed.data.terms.length < 2) {
      return res.status(400).json({ error: "minst_2_unike_termer_paakrevd" });
    }
    if (!canWriteFrontResource(req, parsed.data.frontId ?? null)) {
      return res.status(403).json({ error: "front_access_denied" });
    }
    const [row] = await db.insert(searchSynonyms).values({
      ...parsed.data,
      updatedBy: (req.session as any)?.userId ?? null,
    }).returning();
    invalidateSearchContentCache();
    logger.info(TAG, "synonym created", { id: row.id, frontId: row.frontId, terms: row.terms });
    res.status(201).json(row);
  }));

  app.patch("/api/admin/search/synonyms/:id", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    await ensureSearchSynonymRedirectTables();
    const id = req.params.id;
    const [existing] = await db.select().from(searchSynonyms).where(eq(searchSynonyms.id, id)).limit(1);
    if (!existing) return res.status(404).json({ error: "ikke_funnet" });
    if (!canWriteFrontResource(req, existing.frontId)) {
      return res.status(403).json({ error: "front_access_denied" });
    }
    const patch: Record<string, unknown> = {};
    if (req.body?.terms !== undefined) {
      const terms = dedupeNormalizeTerms(req.body.terms);
      if (terms.length < 2) return res.status(400).json({ error: "minst_2_unike_termer_paakrevd" });
      if (terms.length > 32) return res.status(400).json({ error: "for_mange_termer" });
      patch.terms = terms;
    }
    if (req.body?.note !== undefined) patch.note = req.body.note ? String(req.body.note).slice(0, 500) : null;
    patch.updatedAt = new Date();
    patch.updatedBy = (req.session as any)?.userId ?? existing.updatedBy ?? null;
    const [updated] = await db.update(searchSynonyms).set(patch).where(eq(searchSynonyms.id, id)).returning();
    invalidateSearchContentCache();
    logger.info(TAG, "synonym updated", { id: updated.id, frontId: updated.frontId, by: (req.session as any)?.userId ?? null });
    res.json(updated);
  }));

  app.delete("/api/admin/search/synonyms/:id", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    await ensureSearchSynonymRedirectTables();
    const id = req.params.id;
    const [existing] = await db.select().from(searchSynonyms).where(eq(searchSynonyms.id, id)).limit(1);
    if (!existing) return res.status(404).json({ error: "ikke_funnet" });
    if (!canWriteFrontResource(req, existing.frontId)) {
      return res.status(403).json({ error: "front_access_denied" });
    }
    await db.delete(searchSynonyms).where(eq(searchSynonyms.id, id));
    invalidateSearchContentCache();
    logger.info(TAG, "synonym deleted", { id, frontId: existing.frontId, terms: existing.terms, by: (req.session as any)?.userId ?? null });
    res.json({ ok: true });
  }));

  // -------------------------------------------------------------------
  // REDIRECTS
  // -------------------------------------------------------------------
  app.get("/api/admin/search/redirects", requireAdmin, asyncHandler(async (req, res) => {
    await ensureSearchSynonymRedirectTables();
    const scope = requireFrontIdForScopedAdmin(req, req.query.frontId as string | undefined);
    if (!scope.ok) return res.status(scope.status).json(scope.body);
    const includeGlobal = req.query.includeGlobal !== "false";
    const where = scope.frontId
      ? (includeGlobal
          ? or(eq(searchRedirects.frontId, scope.frontId), isNull(searchRedirects.frontId))
          : eq(searchRedirects.frontId, scope.frontId))
      : undefined;
    const rows = await db.select().from(searchRedirects)
      .where(where as any)
      .orderBy(desc(searchRedirects.updatedAt));
    res.json(rows);
  }));

  app.post("/api/admin/search/redirects", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    await ensureSearchSynonymRedirectTables();
    const body = {
      ...req.body,
      queryNorm: typeof req.body?.queryNorm === "string"
        ? req.body.queryNorm.trim().toLowerCase()
        : undefined,
      matchMode: typeof req.body?.matchMode === "string" ? req.body.matchMode : "exact",
    };
    const parsed = insertSearchRedirectSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    if (!canWriteFrontResource(req, parsed.data.frontId ?? null)) {
      return res.status(403).json({ error: "front_access_denied" });
    }
    try {
      const [row] = await db.insert(searchRedirects).values({
        ...parsed.data,
        updatedBy: (req.session as any)?.userId ?? null,
      }).returning();
      invalidateSearchContentCache();
      logger.info(TAG, "redirect created", { id: row.id, frontId: row.frontId, queryNorm: row.queryNorm });
      res.status(201).json(row);
    } catch (err: any) {
      if (err?.code === "23505") {
        return res.status(409).json({ error: "redirect_finnes_allerede_for_denne_queryen" });
      }
      throw err;
    }
  }));

  app.patch("/api/admin/search/redirects/:id", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    await ensureSearchSynonymRedirectTables();
    const id = req.params.id;
    const [existing] = await db.select().from(searchRedirects).where(eq(searchRedirects.id, id)).limit(1);
    if (!existing) return res.status(404).json({ error: "ikke_funnet" });
    if (!canWriteFrontResource(req, existing.frontId)) {
      return res.status(403).json({ error: "front_access_denied" });
    }
    const patch: Record<string, unknown> = {};
    if (req.body?.queryNorm !== undefined) {
      const q = String(req.body.queryNorm).trim().toLowerCase();
      if (!q || q.length > 256) return res.status(400).json({ error: "ugyldig_query_norm" });
      patch.queryNorm = q;
    }
    if (req.body?.targetUrl !== undefined) {
      const u = String(req.body.targetUrl).trim();
      if (!u || u.length > 512) return res.status(400).json({ error: "ugyldig_target_url" });
      patch.targetUrl = u;
    }
    if (req.body?.matchMode !== undefined) {
      if (!SEARCH_REDIRECT_MATCH_MODES.includes(req.body.matchMode)) {
        return res.status(400).json({ error: "ugyldig_match_mode" });
      }
      patch.matchMode = req.body.matchMode;
    }
    if (req.body?.note !== undefined) patch.note = req.body.note ? String(req.body.note).slice(0, 500) : null;
    patch.updatedAt = new Date();
    patch.updatedBy = (req.session as any)?.userId ?? existing.updatedBy ?? null;
    try {
      const [updated] = await db.update(searchRedirects).set(patch).where(eq(searchRedirects.id, id)).returning();
      invalidateSearchContentCache();
      logger.info(TAG, "redirect updated", { id: updated.id, frontId: updated.frontId, queryNorm: updated.queryNorm, by: (req.session as any)?.userId ?? null });
      res.json(updated);
    } catch (err: any) {
      if (err?.code === "23505") {
        return res.status(409).json({ error: "redirect_finnes_allerede_for_denne_queryen" });
      }
      throw err;
    }
  }));

  app.delete("/api/admin/search/redirects/:id", requireAdmin, mutationLimit, asyncHandler(async (req, res) => {
    await ensureSearchSynonymRedirectTables();
    const id = req.params.id;
    const [existing] = await db.select().from(searchRedirects).where(eq(searchRedirects.id, id)).limit(1);
    if (!existing) return res.status(404).json({ error: "ikke_funnet" });
    if (!canWriteFrontResource(req, existing.frontId)) {
      return res.status(403).json({ error: "front_access_denied" });
    }
    await db.delete(searchRedirects).where(eq(searchRedirects.id, id));
    invalidateSearchContentCache();
    logger.info(TAG, "redirect deleted", { id, frontId: existing.frontId, queryNorm: existing.queryNorm, by: (req.session as any)?.userId ?? null });
    res.json({ ok: true });
  }));

  // -------------------------------------------------------------------
  // AI: foreslå synonymer fra no-results-clustre
  // -------------------------------------------------------------------
  app.post(
    "/api/admin/search/synonyms/suggest",
    requireAdmin,
    aiLimit,
    asyncHandler(async (req, res) => {
      await ensureSearchAnalyticsEventsTable();
      const scope = requireFrontIdForScopedAdmin(req, req.body?.frontId as string | undefined);
      if (!scope.ok) return res.status(scope.status).json(scope.body);

      const days = Math.min(30, Math.max(1, Number(req.body?.days ?? 7)));
      const minVolume = Math.max(1, Number(req.body?.minVolume ?? 2));
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

      // Hent no-results queries: search_performed der det IKKE finnes
      // search_click for samme query_norm i samme periode.
      const noResultsRes = await db.execute<{ query_norm: string; vol: number } & Record<string, unknown>>(sql`
        SELECT query_norm,
               COUNT(*)::int AS vol
          FROM search_analytics_events
         WHERE event_name = 'search_performed'
           AND created_at >= ${since}
           ${scope.frontId ? sql`AND front_id = ${scope.frontId}` : sql``}
           AND query_norm NOT IN (
             SELECT DISTINCT query_norm
               FROM search_analytics_events
              WHERE event_name = 'search_click'
                AND created_at >= ${since}
                ${scope.frontId ? sql`AND front_id = ${scope.frontId}` : sql``}
           )
         GROUP BY query_norm
         HAVING COUNT(*) >= ${minVolume}
         ORDER BY COUNT(*) DESC
         LIMIT 80
      `);
      const noResults = noResultsRes.rows.map((r) => ({
        term: String(r.query_norm),
        volume: Number(r.vol ?? 0),
      }));
      if (noResults.length === 0) {
        return res.json({ groups: [], noResultsCount: 0, days });
      }

      // Hent katalog-termer (produkt-navn + kategori-navn). Front-
      // produkter brukes hvis frontId er satt.
      let catalogTerms: string[] = [];
      try {
        const productRes = await db.execute<{ name: string } & Record<string, unknown>>(sql`
          SELECT DISTINCT lower(name) AS name FROM products WHERE status = 'active' LIMIT 200
        `);
        const catRes = await db.execute<{ name: string } & Record<string, unknown>>(sql`
          SELECT DISTINCT lower(name) AS name FROM product_categories LIMIT 100
        `);
        catalogTerms = [
          ...productRes.rows.map((r) => String(r.name)),
          ...catRes.rows.map((r) => String(r.name)),
        ].filter(Boolean);
      } catch (err) {
        logger.warn(TAG, "katalog-termer feilet", { err: String(err) });
      }

      const noResultsList = noResults
        .map((r) => `- ${r.term} (${r.volume} søk)`)
        .join("\n");
      const catalogList = catalogTerms.slice(0, 200).join(", ");

      try {
        const result = await runTemplate({
          key: "search_synonym_suggest",
          variables: {
            noResultsList,
            catalogTerms: catalogList,
          },
          frontId: scope.frontId,
          expectJson: true,
        });
        const parsed = (() => {
          try {
            return JSON.parse(result.text) as { groups?: Array<{ terms: string[]; reason?: string }> };
          } catch {
            return { groups: [] as Array<{ terms: string[]; reason?: string }> };
          }
        })();
        const cleanedGroups = (parsed.groups ?? [])
          .map((g) => ({
            terms: dedupeNormalizeTerms(g.terms),
            reason: typeof g.reason === "string" ? g.reason.slice(0, 200) : "",
          }))
          .filter((g) => g.terms.length >= 2)
          .slice(0, 8);
        res.json({
          groups: cleanedGroups,
          noResultsCount: noResults.length,
          days,
          costOre: result.costOre,
        });
      } catch (err) {
        logger.error(TAG, "AI synonym-forslag feilet", { err: String(err) });
        res.status(502).json({ error: "ai_unavailable", message: String(err instanceof Error ? err.message : err) });
      }
    }),
  );
}
