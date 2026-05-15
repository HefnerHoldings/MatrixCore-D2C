// Task #2382 — Article Hub utvidelser (route-fil)
//
// Tilbyr: section-rewrite (sub-step 2), linked campaigns (sub-step 3),
// edit-locks (sub-step 2 støtte), cluster auto-suggest + pillar-generation
// (sub-step 4), widget-suggestions on-demand (sub-step 5).
//
// Skilt ut fra `article-hub.ts` (allerede 2000+ linjer) for å holde
// hovedfilen håndterlig.
import type { Express } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { and, desc, eq, gt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import {
  articles,
  topicClusters,
  contentPlans,
  contentPlanItems,
  campaignArticleLinks,
  adCampaigns,
  articleEditLocks,
  aiAuditLogs,
  scheduleRuns,
} from "@shared/schema";
import { isValidId } from "./shared";
import { reviseArticleSection } from "../anthropic";
import { recommendWidgets } from "../engines/widget-recommender";
import { applyHumanPassWithDiff } from "../services/content-human-pass";
import { logger } from "../logger";

const TAG = "ArticleHubExtras";

const STALE_LOCK_MS = 5 * 60 * 1000;

function tokenize(s: string): Set<string> {
  return new Set(
    (s ?? "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter += 1;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

export function registerArticleHubExtrasRoutes(app: Express): void {
  // -------------------------------------------------------------------
  // Sub-step 2 — Inline section rewrite via AI.
  // POST /api/admin/article-hub/:articleId/section-rewrite
  // body: { sectionHtml, feedback }
  // Skriver IKKE tilbake til artikkelen — frontend bestemmer om den
  // limte teksten skal anvendes.
  // -------------------------------------------------------------------
  const sectionRewriteSchema = z.object({
    sectionHtml: z.string().min(1).max(20000),
    feedback: z.string().min(1).max(2000),
  });
  app.post("/api/admin/article-hub/:articleId/section-rewrite", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      const parsed = sectionRewriteSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig payload" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const revised = await reviseArticleSection(
        article.content ?? "",
        parsed.data.sectionHtml,
        parsed.data.feedback,
        article.title ?? "",
      );
      const humanPassDiff = applyHumanPassWithDiff(revised);
      const polished = humanPassDiff.polishedHtml;

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "section_rewrite",
        userMessage: parsed.data.feedback.slice(0, 240),
        aiResponse: polished.slice(0, 240),
        suggestionType: "section_rewrite",
        suggestionPreview: polished.replace(/<[^>]*>/g, " ").slice(0, 240),
        wasApplied: false,
        metadata: JSON.stringify({
          originalLength: parsed.data.sectionHtml.length,
          newLength: polished.length,
          // Task #2414 — diff fra human-pass slik at AI-historikken kan
          // vise hvilke fyllord som ble fjernet under polering.
          humanPass: {
            changed: humanPassDiff.changed,
            removedPhrases: humanPassDiff.removedPhrases,
            originalAi: humanPassDiff.originalHtml,
            polishedAi: humanPassDiff.polishedHtml,
          },
        }),
      });

      res.json({ success: true, html: polished });
    } catch (error) {
      logger.error(TAG, "section-rewrite error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke omskrive seksjonen" });
    }
  });

  // -------------------------------------------------------------------
  // Sub-step 3 — Linked campaigns for an article.
  // GET /api/admin/article-hub/:articleId/linked-campaigns
  // -------------------------------------------------------------------
  app.get("/api/admin/article-hub/:articleId/linked-campaigns", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      const rows = await db
        .select({
          id: campaignArticleLinks.id,
          campaignId: campaignArticleLinks.campaignId,
          linkType: campaignArticleLinks.linkType,
          notes: campaignArticleLinks.notes,
          createdAt: campaignArticleLinks.createdAt,
          campaignName: adCampaigns.name,
          campaignStatus: adCampaigns.status,
          campaignPlatform: adCampaigns.platform,
        })
        .from(campaignArticleLinks)
        .leftJoin(adCampaigns, eq(adCampaigns.id, campaignArticleLinks.campaignId))
        .where(eq(campaignArticleLinks.articleId, articleId))
        .orderBy(desc(campaignArticleLinks.createdAt));
      res.json({ links: rows });
    } catch (error) {
      logger.error(TAG, "linked-campaigns error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente kampanjer" });
    }
  });

  // -------------------------------------------------------------------
  // Sub-step 2 støtte — Edit-lock så Hub og Studio ikke skriver over
  // hverandre. Heartbeat hvert 30s; lock regnes som tapt etter 5 min.
  // -------------------------------------------------------------------
  app.post("/api/admin/article-hub/:articleId/lock", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      const { surface = "hub" } = (req.body ?? {}) as { surface?: string };
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ikke autentisert" });

      const now = new Date();
      const stale = new Date(now.getTime() - STALE_LOCK_MS);

      // Slett stale-locks for artikkelen.
      await db.delete(articleEditLocks).where(
        and(eq(articleEditLocks.articleId, articleId), sql`${articleEditLocks.heartbeatAt} < ${stale}`),
      );

      // Artikkel-nivå konflikt: hvis EN ANNEN bruker har lock på artikkelen
      // (uansett surface — Hub eller Studio), blokker. Det forhindrer at en
      // redaktør i Studio skriver over endringer en annen gjør i Hub samtidig.
      const otherLocks = await db
        .select()
        .from(articleEditLocks)
        .where(and(eq(articleEditLocks.articleId, articleId), ne(articleEditLocks.userId, userId)))
        .limit(1);

      if (otherLocks.length > 0) {
        return res.status(409).json({
          error_code: "edit_lock_conflict",
          error: "Artikkelen er låst av en annen redaktør",
          message: "Artikkelen er låst av en annen redaktør",
          details: { lock: otherLocks[0] },
        });
      }

      // Egen lock på samme surface — bare oppdater heartbeat.
      const [existing] = await db
        .select()
        .from(articleEditLocks)
        .where(and(
          eq(articleEditLocks.articleId, articleId),
          eq(articleEditLocks.surface, surface),
          eq(articleEditLocks.userId, userId),
        ))
        .limit(1);

      if (existing) {
        await db.update(articleEditLocks)
          .set({ heartbeatAt: now })
          .where(eq(articleEditLocks.id, existing.id));
        return res.json({ lock: { ...existing, heartbeatAt: now } });
      }

      const [created] = await db.insert(articleEditLocks).values({
        articleId, surface, userId, userName: null,
      }).returning();
      res.json({ lock: created });
    } catch (error) {
      logger.error(TAG, "lock acquire error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke ta lås" });
    }
  });

  app.delete("/api/admin/article-hub/:articleId/lock", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      const surface = typeof req.query.surface === "string" ? req.query.surface : "hub";
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ikke autentisert" });
      await db.delete(articleEditLocks).where(and(
        eq(articleEditLocks.articleId, articleId),
        eq(articleEditLocks.surface, surface),
        eq(articleEditLocks.userId, userId),
      ));
      res.json({ success: true });
    } catch (error) {
      logger.error(TAG, "lock release error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke frigi lås" });
    }
  });

  // -------------------------------------------------------------------
  // Sub-step 4 — Cluster auto-suggest. Returnerer pillar-kandidater
  // basert på Jaccard-overlapp mellom artikkel-keywords/tittel.
  // GET /api/admin/article-hub/:articleId/cluster-suggestions
  // -------------------------------------------------------------------
  app.get("/api/admin/article-hub/:articleId/cluster-suggestions", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const [self] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!self) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const selfTokens = tokenize(`${self.title ?? ""} ${self.keywords ?? ""}`);

      // Hent alle eksisterende pillarer + nylige artikler som kandidater.
      const pillarRows = await db
        .select({
          articleId: articles.id,
          title: articles.title,
          keywords: articles.keywords,
          clusterId: topicClusters.id,
          clusterName: topicClusters.name,
        })
        .from(topicClusters)
        .innerJoin(articles, eq(articles.id, topicClusters.pillarArticleId))
        .where(ne(articles.id, articleId));

      const scored = pillarRows
        .map((r) => ({
          ...r,
          score: jaccard(selfTokens, tokenize(`${r.title ?? ""} ${r.keywords ?? ""}`)),
        }))
        .filter((r) => r.score > 0.05)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);

      // Tilleggsforslag: en helt ny klynge (når ingen god match).
      const newClusterSuggestion = scored.length === 0 || scored[0].score < 0.15
        ? { suggested: true, name: self.title?.slice(0, 80) ?? "Ny klynge", primaryKeyword: (self.keywords ?? "").split(",")[0]?.trim() || "" }
        : null;

      res.json({ pillarMatches: scored, newCluster: newClusterSuggestion });
    } catch (error) {
      logger.error(TAG, "cluster-suggestions error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente klynge-forslag" });
    }
  });

  // -------------------------------------------------------------------
  // Sub-step 4 — Generer pillar-artikkel for en ny eller eksisterende
  // klynge. Lager en `content_plan_items`-rad slik at innholds-pipelinen
  // plukker den opp ved neste run.
  // POST /api/admin/clusters/generate-pillar
  // body: { clusterId? | name, primaryKeyword }
  // -------------------------------------------------------------------
  const generatePillarSchema = z.object({
    clusterId: z.string().optional(),
    name: z.string().min(2).max(120).optional(),
    primaryKeyword: z.string().min(2).max(120),
  });
  app.post("/api/admin/clusters/generate-pillar", requireAdmin, async (req, res) => {
    try {
      const parsed = generatePillarSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig payload" });
      const userId = req.session?.userId ?? null;

      let clusterId = parsed.data.clusterId ?? null;
      if (!clusterId) {
        if (!parsed.data.name) return res.status(400).json({ error: "Må oppgi klyngenavn" });
        const [created] = await db.insert(topicClusters).values({
          name: parsed.data.name,
          primaryKeyword: parsed.data.primaryKeyword,
          ownerId: userId,
        }).returning();
        clusterId = created.id;
      }

      // Plukk nyeste content_plan; opprett en fallback-plan hvis ingen finnes
      // (planId er notNull-FK).
      let [plan] = await db.select().from(contentPlans).orderBy(desc(contentPlans.createdAt)).limit(1);
      if (!plan) {
        const now = new Date();
        [plan] = await db.insert(contentPlans).values({
          month: now.getMonth() + 1,
          year: now.getFullYear(),
          status: "active",
          notes: "Auto-generert plan for pillar-artikler fra Article Hub",
        } as typeof contentPlans.$inferInsert).returning();
      }

      // Lag en plan-item som skal bli pillar-artikkelen.
      const [planItem] = await db.insert(contentPlanItems).values({
        planId: plan.id,
        searchPhrase: parsed.data.primaryKeyword,
        searchIntent: "informational",
        status: "approved",
        track: "pillar",
        publishDate: new Date(),
        notes: "Pillar-artikkel for klynge — auto-foreslått av Article Hub",
      } as typeof contentPlanItems.$inferInsert).returning();

      res.json({ success: true, clusterId, planItemId: planItem.id });
    } catch (error) {
      logger.error(TAG, "generate-pillar error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette pillar-artikkel" });
    }
  });

  // GET /api/admin/clusters/map — pillar→spoke-graf for visualisering.
  app.get("/api/admin/clusters/map", requireAdmin, async (_req, res) => {
    try {
      const clusters = await db.select().from(topicClusters).orderBy(desc(topicClusters.updatedAt));
      const pillarIds = clusters.map((c) => c.pillarArticleId).filter((s): s is string => Boolean(s));
      const pillars = pillarIds.length > 0
        ? await db.select({ id: articles.id, title: articles.title, slug: articles.slug, score: articles.aiQualityScore })
            .from(articles).where(sql`${articles.id} IN (${sql.join(pillarIds.map((id) => sql`${id}`), sql`,`)})`)
        : [];
      const pillarById = new Map(pillars.map((p) => [p.id, p]));

      // Hent alle spokes per pillar (artikler hvor pillarArticleId peker på pillaren).
      const spokes = pillarIds.length > 0
        ? await db.select({
            id: articles.id, title: articles.title, slug: articles.slug, score: articles.aiQualityScore,
            pillarArticleId: articles.pillarArticleId,
          }).from(articles).where(sql`${articles.pillarArticleId} IN (${sql.join(pillarIds.map((id) => sql`${id}`), sql`,`)})`)
        : [];

      const map = clusters.map((c) => ({
        cluster: c,
        pillar: c.pillarArticleId ? pillarById.get(c.pillarArticleId) ?? null : null,
        spokes: spokes.filter((s) => s.pillarArticleId === c.pillarArticleId),
      }));
      res.json({ clusters: map });
    } catch (error) {
      logger.error(TAG, "cluster-map error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente klynge-kart" });
    }
  });

  // -------------------------------------------------------------------
  // Sub-step 5 — Widget-recommendations on-demand for editor.
  // POST /api/admin/article-hub/:articleId/widget-recommendations
  // body: { html?: string }   // bruker artikkelens innhold om html mangler
  // -------------------------------------------------------------------
  const widgetRecsSchema = z.object({ html: z.string().optional() });
  app.post("/api/admin/article-hub/:articleId/widget-recommendations", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      const parsed = widgetRecsSchema.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig payload" });

      let html = parsed.data.html;
      if (!html) {
        const [a] = await db.select({ content: articles.content }).from(articles).where(eq(articles.id, articleId)).limit(1);
        html = a?.content ?? "";
      }
      const suggestions = recommendWidgets(html);
      res.json({ suggestions });
    } catch (error) {
      logger.error(TAG, "widget-recommendations error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke generere widget-forslag" });
    }
  });

  // -------------------------------------------------------------------
  // Sub-step 6 — Scheduled-runs queue + accepted-suggestions feed for
  // Autopilot Oversikt.
  // -------------------------------------------------------------------
  app.get("/api/admin/autopilot/queue", requireAdmin, async (req, res) => {
    try {
      const limitRaw = Number.parseInt(String(req.query.limit ?? "30"), 10);
      const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 200) : 30;
      const rows = await db
        .select({
          id: scheduleRuns.id,
          status: scheduleRuns.status,
          mode: scheduleRuns.mode,
          scheduledFor: scheduleRuns.scheduledFor,
          errorMessage: scheduleRuns.errorMessage,
          createdAt: scheduleRuns.startedAt,
          completedAt: scheduleRuns.completedAt,
        })
        .from(scheduleRuns)
        .orderBy(desc(scheduleRuns.startedAt))
        .limit(limit);
      res.json({ runs: rows });
    } catch (error) {
      logger.error(TAG, "autopilot queue error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente kø" });
    }
  });

  app.get("/api/admin/autopilot/accepted-suggestions", requireAdmin, async (req, res) => {
    try {
      const days = Math.max(1, Math.min(90, Number.parseInt(String(req.query.days ?? "14"), 10) || 14));
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      // Aksepterte forslag = ai_audit_logs.wasApplied=true i vinduet.
      const rows = await db
        .select({
          id: aiAuditLogs.id,
          articleId: aiAuditLogs.articleId,
          action: aiAuditLogs.action,
          suggestionType: aiAuditLogs.suggestionType,
          suggestionPreview: aiAuditLogs.suggestionPreview,
          createdAt: aiAuditLogs.createdAt,
        })
        .from(aiAuditLogs)
        .where(and(
          eq(aiAuditLogs.wasApplied, true),
          gt(aiAuditLogs.createdAt, since),
        ))
        .orderBy(desc(aiAuditLogs.createdAt))
        .limit(100);

      // Berik med artikkel-tittel.
      const ids = Array.from(new Set(rows.map((r) => r.articleId).filter((s): s is string => Boolean(s))));
      const titles = ids.length > 0
        ? await db.select({ id: articles.id, title: articles.title, slug: articles.slug })
            .from(articles).where(sql`${articles.id} IN (${sql.join(ids.map((id) => sql`${id}`), sql`,`)})`)
        : [];
      const byId = new Map(titles.map((t) => [t.id, t]));
      res.json({
        suggestions: rows.map((r) => ({
          ...r,
          articleTitle: r.articleId ? byId.get(r.articleId)?.title ?? null : null,
          articleSlug: r.articleId ? byId.get(r.articleId)?.slug ?? null : null,
        })),
      });
    } catch (error) {
      logger.error(TAG, "accepted-suggestions error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente forslag" });
    }
  });
}
