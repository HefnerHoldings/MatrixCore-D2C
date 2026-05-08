// Task #1139 — «Neste 24t»-tidslinje på Innholds-flyt.
//
// GET  /api/admin/content/upcoming?hours=24
//   Returnerer planlagte publiseringer (artikler med status='scheduled'),
//   plan-items som auto-fyll planlegger å generere (contentPlanItems uten
//   articleId med publishDate i vinduet), inkludert risiko-flagg per
//   artikkel (mangler hero-bilde, kilder, faktasjekk-status).
//
// POST /api/admin/content/upcoming/:articleId/postpone
//   Utsetter en planlagt artikkel et antall timer (default 2).
//
// POST /api/admin/content/upcoming/:articleId/assign-source-research
//   Markerer artikkel som «trenger kilder» ved å sette reviewStatus =
//   'pending' slik at den dukker opp i review-køen for tildeling.
//
// Bilde-generering bruker eksisterende endepunkt
// POST /api/articles/:id/generate-images?force=true.
import type { Express } from "express";
import { and, asc, eq, gte, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import { articles, contentPlanItems, contentPlans, articleRescheduleLog, users } from "@shared/schema";
import { desc } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { logger } from "../logger";

type Risk = "missing_hero" | "missing_sources" | "missing_factcheck";

interface UpcomingItem {
  id: string;
  type: "scheduled" | "ai_queue_eta" | "autofill_planned";
  title: string;
  eta: string;
  articleId: string | null;
  planItemId: string | null;
  slug: string | null;
  risks: Risk[];
}

// AI-leveransen anses ferdig når enten reviewStatus='approved' eller når
// auto-faktasjekken har satt aiQualityScore. Hvis ingen av delene gjelder,
// betyr det at artikkelen fortsatt er i AI-kø frem mot scheduledAt.
function isAiQueueIncomplete(a: { aiQualityScore: number | null; reviewStatus: string | null }): boolean {
  if (a.reviewStatus === "approved") return false;
  if (a.aiQualityScore !== null && a.aiQualityScore !== undefined) return false;
  return true;
}

function evaluateRisks(a: {
  featuredImageUrl: string | null;
  citations: unknown;
  aiQualityScore: number | null;
  reviewStatus: string | null;
}): Risk[] {
  const risks: Risk[] = [];
  if (!a.featuredImageUrl) risks.push("missing_hero");
  const cites = a.citations;
  const hasSources =
    Array.isArray(cites) ? cites.length > 0 :
    cites && typeof cites === "object" ? Object.keys(cites as object).length > 0 :
    false;
  if (!hasSources) risks.push("missing_sources");
  // Faktasjekk regnes som "ok" når reviewStatus er 'approved' eller når
  // AI-kvalitetsscore er satt (auto-faktasjekken har kjørt).
  const factOk = a.reviewStatus === "approved" || (a.aiQualityScore !== null && a.aiQualityScore !== undefined);
  if (!factOk) risks.push("missing_factcheck");
  return risks;
}

export function registerContentUpcomingRoutes(app: Express) {
  app.get("/api/admin/content/upcoming", requireAdmin, async (req, res) => {
    try {
      const hours = Math.max(1, Math.min(72, Number(req.query.hours) || 24));
      const now = new Date();
      const horizon = new Date(now.getTime() + hours * 60 * 60 * 1000);

      // 1) Planlagte artikler (status='scheduled') i vinduet.
      const scheduled = await db
        .select({
          id: articles.id,
          title: articles.title,
          slug: articles.slug,
          scheduledAt: articles.scheduledAt,
          featuredImageUrl: articles.featuredImageUrl,
          citations: articles.citations,
          aiQualityScore: articles.aiQualityScore,
          reviewStatus: articles.reviewStatus,
        })
        .from(articles)
        .where(
          and(
            eq(articles.status, "scheduled"),
            isNull(articles.deletedAt),
            gte(articles.scheduledAt, now),
            lte(articles.scheduledAt, horizon),
          ),
        )
        .orderBy(asc(articles.scheduledAt));

      const items: UpcomingItem[] = [];
      for (const a of scheduled) {
        const risks = evaluateRisks(a);
        const eta = (a.scheduledAt ?? now).toISOString();
        // Hver scheduled artikkel rendres som en publiserings-prikk.
        items.push({
          id: `art-${a.id}`,
          type: "scheduled",
          title: a.title,
          eta,
          articleId: a.id,
          planItemId: null,
          slug: a.slug,
          risks,
        });
        // Hvis AI ikke er ferdig (mangler faktasjekk-score eller approval),
        // emit en separat AI-kø-ETA-prikk slik at tidslinjen viser når
        // AI-leveransen forventes klar (lik scheduledAt så lenge ingen
        // egen kø-ETA finnes i datamodellen).
        if (isAiQueueIncomplete(a)) {
          items.push({
            id: `aiq-${a.id}`,
            type: "ai_queue_eta",
            title: a.title,
            eta,
            articleId: a.id,
            planItemId: null,
            slug: a.slug,
            risks,
          });
        }
      }

      // 2) Plan-items som auto-fyll vil generere — uten artikkel ennå,
      //    publishDate i vinduet, status != 'published'.
      const autofillItems = await db
        .select({
          id: contentPlanItems.id,
          searchPhrase: contentPlanItems.searchPhrase,
          publishDate: contentPlanItems.publishDate,
          articleId: contentPlanItems.articleId,
          status: contentPlanItems.status,
        })
        .from(contentPlanItems)
        .innerJoin(contentPlans, eq(contentPlans.id, contentPlanItems.planId))
        .where(
          and(
            isNull(contentPlanItems.articleId),
            gte(contentPlanItems.publishDate, now),
            lte(contentPlanItems.publishDate, horizon),
          ),
        )
        .orderBy(asc(contentPlanItems.publishDate));

      for (const p of autofillItems) {
        if (p.status === "published") continue;
        items.push({
          id: `plan-${p.id}`,
          type: "autofill_planned",
          title: p.searchPhrase,
          eta: p.publishDate.toISOString(),
          articleId: null,
          planItemId: p.id,
          slug: null,
          risks: [],
        });
      }

      items.sort((a, b) => new Date(a.eta).getTime() - new Date(b.eta).getTime());

      res.json({
        windowHours: hours,
        now: now.toISOString(),
        horizon: horizon.toISOString(),
        items,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ContentUpcoming", `upcoming failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke hente kommende innholds-elementer" });
    }
  });

  const postponeBody = z.object({ hours: z.number().min(0.25).max(24).optional() });

  app.post("/api/admin/content/upcoming/:articleId/postpone", requireAdmin, async (req, res) => {
    const parse = postponeBody.safeParse(req.body ?? {});
    if (!parse.success) {
      return res.status(400).json({ error: "Ugyldig timeantall" });
    }
    try {
      const article = await storage.getArticleById(req.params.articleId);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });
      if (article.status !== "scheduled") {
        return res.status(409).json({ error: "Artikkelen er ikke planlagt" });
      }
      const hours = parse.data.hours ?? 2;
      const base = article.scheduledAt ? new Date(article.scheduledAt) : new Date();
      const next = new Date(base.getTime() + hours * 60 * 60 * 1000);
      await storage.updateArticle(article.id, { scheduledAt: next });
      // Task #1192 — logg utsettelsen så artikkel-historikken kan vise hvem som flyttet den.
      try {
        await db.insert(articleRescheduleLog).values({
          articleId: article.id,
          oldScheduledAt: article.scheduledAt ? new Date(article.scheduledAt) : null,
          newScheduledAt: next,
          userId: req.session.userId ?? null,
          source: "postpone",
        });
      } catch (err) {
        logger.warn("ContentUpcoming", `postpone log failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      res.json({ success: true, scheduledAt: next.toISOString() });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ContentUpcoming", `postpone failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke utsette artikkelen" });
    }
  });

  // Task #1155 — generell reschedule via drag-and-drop på tidslinjen.
  // Aksepterer `scheduledAt` som ISO-streng. Validerer at:
  //   * artikkelen finnes og har status='scheduled'
  //   * nytt tidspunkt er i framtiden (ikke bakover i tid)
  //   * nytt tidspunkt er innenfor 24-timers vinduet fra nå
  const rescheduleBody = z.object({ scheduledAt: z.string().min(1) });

  app.post("/api/admin/content/upcoming/:articleId/reschedule", requireAdmin, async (req, res) => {
    const parse = rescheduleBody.safeParse(req.body ?? {});
    if (!parse.success) {
      return res.status(400).json({ error: "Ugyldig tidspunkt" });
    }
    const next = new Date(parse.data.scheduledAt);
    if (Number.isNaN(next.getTime())) {
      return res.status(400).json({ error: "Ugyldig tidspunkt" });
    }
    try {
      const article = await storage.getArticleById(req.params.articleId);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });
      if (article.status !== "scheduled") {
        return res.status(409).json({ error: "Artikkelen er ikke planlagt" });
      }
      const now = new Date();
      // Tillat litt slingringsmonn (1 min) for klokke-skjevhet ved drop nær "nå".
      const minMs = now.getTime() - 60 * 1000;
      const horizonMs = now.getTime() + 24 * 60 * 60 * 1000;
      if (next.getTime() < minMs) {
        return res.status(400).json({ error: "Kan ikke flytte bakover i tid" });
      }
      if (next.getTime() > horizonMs) {
        return res.status(400).json({ error: "Kan ikke flytte utenfor 24-timers vinduet" });
      }
      const previousScheduledAt = article.scheduledAt ? new Date(article.scheduledAt) : null;
      await storage.updateArticle(article.id, { scheduledAt: next });
      // Task #1192 — logg drag-and-drop-omplanleggingen.
      try {
        await db.insert(articleRescheduleLog).values({
          articleId: article.id,
          oldScheduledAt: previousScheduledAt,
          newScheduledAt: next,
          userId: req.session.userId ?? null,
          source: "reschedule",
        });
      } catch (err) {
        logger.warn("ContentUpcoming", `reschedule log failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      res.json({ success: true, scheduledAt: next.toISOString() });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ContentUpcoming", `reschedule failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke omplanlegge artikkelen" });
    }
  });

  // Task #1157 — reschedule for auto-fyll-prikker (contentPlanItems uten
   // articleId). Drag-and-drop på tidslinjen oppdaterer plan-item.publishDate.
   // Samme 24-timers vinduvalidering som artikkel-reschedule.
   app.post(
     "/api/admin/content/upcoming/plan-item/:planItemId/reschedule",
     requireAdmin,
     async (req, res) => {
       const parse = rescheduleBody.safeParse(req.body ?? {});
       if (!parse.success) {
         return res.status(400).json({ error: "Ugyldig tidspunkt" });
       }
       const next = new Date(parse.data.scheduledAt);
       if (Number.isNaN(next.getTime())) {
         return res.status(400).json({ error: "Ugyldig tidspunkt" });
       }
       try {
         const [row] = await db
           .select({
             id: contentPlanItems.id,
             articleId: contentPlanItems.articleId,
             status: contentPlanItems.status,
           })
           .from(contentPlanItems)
           .where(eq(contentPlanItems.id, req.params.planItemId))
           .limit(1);
         if (!row) return res.status(404).json({ error: "Plan-element ikke funnet" });
         if (row.articleId) {
           return res
             .status(409)
             .json({ error: "Plan-element har allerede en artikkel — flytt artikkelen i stedet" });
         }
         if (row.status === "published") {
           return res.status(409).json({ error: "Plan-element er allerede publisert" });
         }
         const now = new Date();
         const minMs = now.getTime() - 60 * 1000;
         const horizonMs = now.getTime() + 24 * 60 * 60 * 1000;
         if (next.getTime() < minMs) {
           return res.status(400).json({ error: "Kan ikke flytte bakover i tid" });
         }
         if (next.getTime() > horizonMs) {
           return res
             .status(400)
             .json({ error: "Kan ikke flytte utenfor 24-timers vinduet" });
         }
         await db
           .update(contentPlanItems)
           .set({ publishDate: next })
           .where(eq(contentPlanItems.id, row.id));
         res.json({ success: true, scheduledAt: next.toISOString() });
       } catch (e) {
         const msg = e instanceof Error ? e.message : String(e);
         logger.error("ContentUpcoming", `plan-item reschedule failed: ${msg}`);
         res.status(500).json({ error: "Kunne ikke omplanlegge auto-fyll-elementet" });
       }
     },
   );

  // Task #1192 — siste 5 omplanleggingene for en artikkel. Brukes i artikkel-
  // hub-sidebaren for å vise hvem som flyttet artikkelen og når.
  app.get("/api/admin/articles/:articleId/reschedule-log", requireAdmin, async (req, res) => {
    try {
      const rows = await db
        .select({
          id: articleRescheduleLog.id,
          oldScheduledAt: articleRescheduleLog.oldScheduledAt,
          newScheduledAt: articleRescheduleLog.newScheduledAt,
          source: articleRescheduleLog.source,
          createdAt: articleRescheduleLog.createdAt,
          userId: articleRescheduleLog.userId,
          userDisplayName: users.displayName,
          userUsername: users.username,
        })
        .from(articleRescheduleLog)
        .leftJoin(users, eq(users.id, articleRescheduleLog.userId))
        .where(eq(articleRescheduleLog.articleId, req.params.articleId))
        .orderBy(desc(articleRescheduleLog.createdAt))
        .limit(5);
      res.json({
        entries: rows.map((r) => ({
          id: r.id,
          oldScheduledAt: r.oldScheduledAt ? r.oldScheduledAt.toISOString() : null,
          newScheduledAt: r.newScheduledAt.toISOString(),
          source: r.source,
          createdAt: r.createdAt.toISOString(),
          userId: r.userId,
          userName: r.userDisplayName || r.userUsername || null,
        })),
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ContentUpcoming", `reschedule-log failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke hente omplanleggingshistorikk" });
    }
  });

  app.post("/api/admin/content/upcoming/:articleId/assign-source-research", requireAdmin, async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.articleId);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });
      // Markerer artikkelen for kilde-research ved å legge den i review-køen.
      // Eksisterende auto-tildeling plukker den opp på neste kjøring.
      await storage.updateArticle(article.id, { reviewStatus: "pending" });
      res.json({ success: true });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ContentUpcoming", `assign-source-research failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke tildele kilde-research" });
    }
  });

}
