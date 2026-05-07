import type { Express } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import {
  adCampaigns,
  adSets,
  adCreatives,
  adCreativeVariants,
  adPerformanceSnapshots,
  campaignLandingPages,
  campaignPages,
  campaignArticleLinks,
  marketingExperiments,
  experimentResults,
  conversions,
  sessions,
  orders,
  articles,
  insertCampaignArticleLinkSchema,
  auditLogs,
  users,
  fronts,
} from "@shared/schema";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { acknowledgeOrbNotificationsByEntity } from "../orb-memory";
import { logger } from "../logger";

function getStartDate(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d;
}

function clampInt(value: string | undefined, def: number, min: number, max: number) {
  const n = value ? parseInt(value, 10) : def;
  if (Number.isNaN(n)) return def;
  return Math.min(Math.max(n, min), max);
}

export function registerCampaignHubRoutes(app: Express) {
  // GET — full hub data for a campaign
  app.get("/api/admin/marketing-center/campaigns/:id/hub", requireAdmin, async (req, res) => {
    try {
      const id = String(req.params.id);
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = getStartDate(days);

      const [campaign] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, id));
      if (!campaign) {
        return res.status(404).json({ error: "Kampanje ikke funnet" });
      }

      const [sets, creatives, variants, landingUrls, lpPages, links, frontChangeRows, repushAuditRows] = await Promise.all([
        db.select().from(adSets).where(eq(adSets.campaignId, id)),
        db.select().from(adCreatives).where(eq(adCreatives.campaignId, id)),
        db.select().from(adCreativeVariants).where(eq(adCreativeVariants.campaignId, id)),
        db.select().from(campaignLandingPages).where(eq(campaignLandingPages.campaignId, id)),
        db.select().from(campaignPages).where(eq(campaignPages.campaignId, id)),
        db.select().from(campaignArticleLinks).where(eq(campaignArticleLinks.campaignId, id)),
        // Task #734 — Front-bytte-historikk fra audit_logs så Kampanje-Hub
        // kan vise hvem som byttet front, når og fra → til. Begrenset til 20
        // siste hendelser sortert nyeste først.
        db.select().from(auditLogs)
          .where(and(
            eq(auditLogs.action, "ad_campaign.front_changed"),
            eq(auditLogs.entityType, "ad_campaign"),
            eq(auditLogs.entityId, id),
          ))
          .orderBy(desc(auditLogs.createdAt))
          .limit(20),
        // Task #1526 — Auto-repush pause-hendelser for kampanjen
        // (paused/resumed + auto-paused med antall hoppet over).
        db.select().from(auditLogs)
          .where(and(
            eq(auditLogs.entityType, "ad_campaign"),
            eq(auditLogs.entityId, id),
            inArray(auditLogs.action, [
              "cross_front_auto_repush_pause_toggle",
              "cross_front_repush_auto_paused",
            ]),
          ))
          .orderBy(desc(auditLogs.createdAt))
          .limit(30),
      ]);

      // Berik front-historikken med admin-brukernavn og front-navn slik at
      // UI kan vise menneske-lesbare verdier uten ekstra rundturer.
      let frontHistory: Array<{
        id: string;
        createdAt: Date | null;
        adminUser: string;
        adminUserName: string | null;
        fromFrontId: string | null;
        fromFrontName: string | null;
        toFrontId: string | null;
        toFrontName: string | null;
      }> = [];
      if (frontChangeRows.length > 0) {
        const adminIds = new Set<string>();
        const frontIds = new Set<string>();
        for (const row of frontChangeRows) {
          if (row.adminUser) adminIds.add(row.adminUser);
          const det = (row.details ?? {}) as Record<string, unknown>;
          if (typeof det.fromFrontId === "string") frontIds.add(det.fromFrontId);
          if (typeof det.toFrontId === "string") frontIds.add(det.toFrontId);
        }

        const [adminRows, frontRows] = await Promise.all([
          adminIds.size > 0
            ? db.select({ id: users.id, displayName: users.displayName, username: users.username })
                .from(users).where(inArray(users.id, Array.from(adminIds)))
            : Promise.resolve([] as Array<{ id: string; displayName: string | null; username: string }>),
          frontIds.size > 0
            ? db.select({ id: fronts.id, name: fronts.name })
                .from(fronts).where(inArray(fronts.id, Array.from(frontIds)))
            : Promise.resolve([] as Array<{ id: string; name: string }>),
        ]);

        const adminById = new Map(adminRows.map(a => [a.id, a]));
        const frontById = new Map(frontRows.map(f => [f.id, f]));

        frontHistory = frontChangeRows.map(row => {
          const det = (row.details ?? {}) as Record<string, unknown>;
          const fromFrontId = typeof det.fromFrontId === "string" ? det.fromFrontId : null;
          const toFrontId = typeof det.toFrontId === "string" ? det.toFrontId : null;
          const admin = adminById.get(row.adminUser);
          return {
            id: row.id,
            createdAt: row.createdAt,
            adminUser: row.adminUser,
            adminUserName: admin?.displayName || admin?.username || null,
            fromFrontId,
            fromFrontName: fromFrontId ? (frontById.get(fromFrontId)?.name ?? null) : null,
            toFrontId,
            toFrontName: toFrontId ? (frontById.get(toFrontId)?.name ?? null) : null,
          };
        });
      }

      // Task #1526 — Berik repush-pause-loggen med admin-navn.
      let repushAuditLog: Array<{
        id: string;
        createdAt: Date | null;
        action: string;
        adminUser: string;
        adminUserName: string | null;
        details: Record<string, unknown> | null;
      }> = [];
      if (repushAuditRows.length > 0) {
        const repushAdminIds = Array.from(new Set(
          repushAuditRows.map(r => r.adminUser).filter(u => u && u !== "unknown" && u !== "system")
        ));
        const repushAdminRows = repushAdminIds.length > 0
          ? await db.select({ id: users.id, displayName: users.displayName, username: users.username })
              .from(users).where(inArray(users.id, repushAdminIds))
          : [];
        const repushAdminById = new Map(repushAdminRows.map(a => [a.id, a]));
        repushAuditLog = repushAuditRows.map(row => {
          const admin = repushAdminById.get(row.adminUser);
          return {
            id: row.id,
            createdAt: row.createdAt,
            action: row.action,
            adminUser: row.adminUser,
            adminUserName: admin?.displayName || admin?.username || null,
            details: (row.details ?? null) as Record<string, unknown> | null,
          };
        });
      }

      // Linked articles (from explicit join + legacy adCampaigns.articleId)
      const articleIds = new Set<string>();
      for (const l of links) articleIds.add(l.articleId);
      if (campaign.articleId) articleIds.add(campaign.articleId);
      const linkedArticles = articleIds.size > 0
        ? await db.select({
            id: articles.id,
            title: articles.title,
            slug: articles.slug,
            status: articles.status,
            publishedAt: articles.publishedAt,
            views: articles.views,
            featuredImageUrl: articles.featuredImageUrl,
          }).from(articles).where(inArray(articles.id, Array.from(articleIds)))
        : [];

      // Experiments tied via utm_campaign or share_token
      let experiments: any[] = [];
      const utmHints: string[] = [];
      if (campaign.shareToken) utmHints.push(campaign.shareToken);
      if (campaign.name) utmHints.push(campaign.name.toLowerCase().replace(/\s+/g, "_"));
      if (utmHints.length > 0) {
        experiments = await db.select().from(marketingExperiments)
          .where(inArray(marketingExperiments.utmCampaign, utmHints))
          .limit(20);
      }

      // KPIs from snapshots in window
      const variantIds = variants.map(v => v.id);
      let snapshots: any[] = [];
      if (variantIds.length > 0) {
        snapshots = await db.select()
          .from(adPerformanceSnapshots)
          .where(and(
            inArray(adPerformanceSnapshots.variantId, variantIds),
            gte(adPerformanceSnapshots.date, startDate),
          ))
          .orderBy(adPerformanceSnapshots.date);
      }

      const sumImpressions = snapshots.reduce((s, x) => s + (x.impressions || 0), 0);
      const sumClicks = snapshots.reduce((s, x) => s + (x.clicks || 0), 0);
      const sumSpend = snapshots.reduce((s, x) => s + (x.spend || 0), 0);
      const sumConv = snapshots.reduce((s, x) => s + (x.conversions || 0), 0);
      const sumRevenue = snapshots.reduce((s, x) => s + (x.revenue || 0), 0);

      // Conversions from website (utm_campaign matched on shareToken/name)
      let websiteConversions = 0;
      let websiteRevenue = 0;
      let websiteOrders = 0;
      // Task #194: split first-order vs renewal contribution. Renewal orders
      // are produced by `recordRenewalOrder` and inherit the parent order's
      // utm_campaign + subscriptionCampaignId, so they appear under the same
      // ad campaign. We split by `orders.source_kind` (set explicitly to
      // 'new' on first orders that opened a subscription and 'renewal' on
      // scheduler-produced ones). Using sourceKind avoids misclassifying
      // first orders that also have a subscriptionId set.
      let firstOrderCount = 0;
      let firstOrderRevenue = 0;
      let renewalOrderCount = 0;
      let renewalOrderRevenue = 0;
      if (utmHints.length > 0) {
        const [convRow] = await db.select({
          total: sql<number>`COUNT(*)::int`,
          revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)::int`,
        }).from(conversions)
          .where(and(
            inArray(conversions.utmCampaign, utmHints),
            gte(conversions.createdAt, startDate),
          ));
        websiteConversions = Number(convRow?.total || 0);
        websiteRevenue = Number(convRow?.revenue || 0);

        const splitRows = await db.select({
          isRenewal: sql<boolean>`(${orders.sourceKind} = 'renewal')`,
          total: sql<number>`COUNT(*)::int`,
          revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)::int`,
        }).from(orders)
          .where(and(
            inArray(orders.utmCampaign, utmHints),
            gte(orders.createdAt, startDate),
          ))
          .groupBy(sql`(${orders.sourceKind} = 'renewal')`);

        for (const row of splitRows) {
          const total = Number(row.total || 0);
          const revenue = Number(row.revenue || 0);
          if (row.isRenewal) {
            renewalOrderCount = total;
            renewalOrderRevenue = revenue;
          } else {
            firstOrderCount = total;
            firstOrderRevenue = revenue;
          }
        }
        websiteOrders = firstOrderCount + renewalOrderCount;
      }

      // Daily timeseries
      const byDate = new Map<string, { impressions: number; clicks: number; spend: number; conversions: number; revenue: number }>();
      for (const s of snapshots) {
        const d = s.date ? new Date(s.date).toISOString().split("T")[0] : "";
        if (!d) continue;
        const cur = byDate.get(d) || { impressions: 0, clicks: 0, spend: 0, conversions: 0, revenue: 0 };
        cur.impressions += s.impressions || 0;
        cur.clicks += s.clicks || 0;
        cur.spend += s.spend || 0;
        cur.conversions += s.conversions || 0;
        cur.revenue += s.revenue || 0;
        byDate.set(d, cur);
      }
      const timeseries = Array.from(byDate.entries())
        .map(([date, v]) => ({
          date,
          ...v,
          ctr: v.impressions > 0 ? Math.round((v.clicks / v.impressions) * 10000) / 100 : 0,
          cpa: v.conversions > 0 ? Math.round(v.spend / v.conversions) : 0,
          roas: v.spend > 0 ? Math.round((v.revenue / v.spend) * 100) / 100 : 0,
        }))
        .sort((a, b) => a.date.localeCompare(b.date));

      // Variant rows enriched with the most recent landing page label
      const lpById = new Map(landingUrls.map(l => [l.id, l]));
      const setById = new Map(sets.map(s => [s.id, s]));
      const variantRows = variants.map(v => ({
        ...v,
        adSetName: v.adSetId ? setById.get(v.adSetId)?.name || null : null,
        landingPageUrl: v.landingPageId ? lpById.get(v.landingPageId)?.url || null : null,
      }));

      const kpis = {
        impressions: sumImpressions,
        clicks: sumClicks,
        spend: sumSpend,
        conversions: sumConv,
        revenue: sumRevenue,
        websiteConversions,
        websiteRevenue,
        websiteOrders,
        // Renewal split — task #194. Surfaced separately so the Kampanje-Hub
        // can show "Førstegangs-omsetning" and "Fornyelses-omsetning" side by
        // side without double-counting.
        firstOrderCount,
        firstOrderRevenue,
        renewalOrderCount,
        renewalOrderRevenue,
        ctr: sumImpressions > 0 ? Math.round((sumClicks / sumImpressions) * 10000) / 100 : 0,
        cpa: sumConv > 0 ? Math.round(sumSpend / sumConv) : 0,
        roas: sumSpend > 0 ? Math.round((sumRevenue / sumSpend) * 100) / 100 : 0,
        budgetUsedPct: campaign.budget && campaign.budget > 0
          ? Math.round((sumSpend / campaign.budget) * 100)
          : null,
      };

      // Task #1538 — Når redaktør åpner Kampanje-Hub, kvitter ut alle
      // aktive «re-push hoppet over»-orb-varsler for denne kampanjen.
      try {
        await acknowledgeOrbNotificationsByEntity(
          "ad_campaign",
          id,
          "cross_front_repush_auto_paused",
          req.session?.userId ?? null,
        );
      } catch (ackErr) {
        logger.warn("CampaignHub", "Ack av repush-paused-varsler feilet", {
          campaignId: id, error: String(ackErr),
        });
      }

      res.json({
        campaign,
        kpis,
        timeseries,
        adSets: sets,
        creatives,
        variants: variantRows,
        landingPages: landingUrls,
        campaignPages: lpPages,
        articles: linkedArticles.map(a => ({
          ...a,
          linkType: links.find(l => l.articleId === a.id)?.linkType
            || (campaign.articleId === a.id ? "primary" : "related"),
        })),
        experiments,
        frontHistory,
        repushAuditLog,
        days,
      });
    } catch (error) {
      console.error("Campaign hub fetch error:", error);
      res.status(500).json({ error: "Kunne ikke hente kampanjedata" });
    }
  });

  // GET — articles linked to a campaign
  app.get("/api/admin/marketing-center/campaigns/:id/articles", requireAdmin, async (req, res) => {
    try {
      const id = String(req.params.id);
      const links = await db.select().from(campaignArticleLinks)
        .where(eq(campaignArticleLinks.campaignId, id))
        .orderBy(desc(campaignArticleLinks.createdAt));
      const ids = links.map(l => l.articleId);
      const arts = ids.length > 0
        ? await db.select({
            id: articles.id,
            title: articles.title,
            slug: articles.slug,
            status: articles.status,
            views: articles.views,
            publishedAt: articles.publishedAt,
          }).from(articles).where(inArray(articles.id, ids))
        : [];
      const byId = new Map(arts.map(a => [a.id, a]));
      res.json({
        items: links.map(l => ({
          link: l,
          article: byId.get(l.articleId) || null,
        })),
      });
    } catch (error) {
      console.error("Campaign articles fetch error:", error);
      res.status(500).json({ error: "Kunne ikke hente artikler" });
    }
  });

  // POST — link an article to a campaign
  app.post("/api/admin/marketing-center/campaigns/:id/articles", requireAdmin, async (req, res) => {
    try {
      const id = String(req.params.id);
      const schema = insertCampaignArticleLinkSchema.partial({ campaignId: true });
      const parsed = schema.parse({ ...req.body, campaignId: id });
      if (!parsed.articleId) return res.status(400).json({ error: "articleId mangler" });

      const [campaign] = await db.select({ id: adCampaigns.id }).from(adCampaigns).where(eq(adCampaigns.id, id));
      if (!campaign) return res.status(404).json({ error: "Kampanje ikke funnet" });

      const [article] = await db.select({ id: articles.id }).from(articles).where(eq(articles.id, parsed.articleId));
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const [existing] = await db.select().from(campaignArticleLinks).where(and(
        eq(campaignArticleLinks.campaignId, id),
        eq(campaignArticleLinks.articleId, parsed.articleId),
      ));
      if (existing) return res.status(200).json({ link: existing, alreadyExists: true });

      const [link] = await db.insert(campaignArticleLinks).values({
        campaignId: id,
        articleId: parsed.articleId,
        linkType: parsed.linkType || "related",
        notes: parsed.notes,
        createdBy: parsed.createdBy,
      }).returning();
      res.status(201).json({ link });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Link article error:", error);
      res.status(500).json({ error: "Kunne ikke lenke artikkel" });
    }
  });

  // DELETE — unlink an article
  app.delete("/api/admin/marketing-center/campaigns/:id/articles/:articleId", requireAdmin, async (req, res) => {
    try {
      const id = String(req.params.id);
      const articleId = String(req.params.articleId);
      const result = await db.delete(campaignArticleLinks).where(and(
        eq(campaignArticleLinks.campaignId, id),
        eq(campaignArticleLinks.articleId, articleId),
      )).returning();
      res.json({ removed: result.length });
    } catch (error) {
      console.error("Unlink article error:", error);
      res.status(500).json({ error: "Kunne ikke fjerne kobling" });
    }
  });

  // GET — campaigns that reference an article
  app.get("/api/admin/marketing-center/articles/:id/campaigns", requireAdmin, async (req, res) => {
    try {
      const id = String(req.params.id);
      const links = await db.select().from(campaignArticleLinks).where(eq(campaignArticleLinks.articleId, id));
      const campaignIds = new Set<string>(links.map(l => l.campaignId));
      const legacy = await db.select().from(adCampaigns).where(eq(adCampaigns.articleId, id));
      for (const c of legacy) campaignIds.add(c.id);
      const all = campaignIds.size > 0
        ? await db.select().from(adCampaigns).where(inArray(adCampaigns.id, Array.from(campaignIds)))
        : [];
      const linkByCampaign = new Map(links.map(l => [l.campaignId, l]));
      res.json({
        items: all.map(c => ({
          campaign: c,
          linkType: linkByCampaign.get(c.id)?.linkType || (c.articleId === id ? "primary" : "related"),
          link: linkByCampaign.get(c.id) || null,
        })),
      });
    } catch (error) {
      console.error("Article campaigns fetch error:", error);
      res.status(500).json({ error: "Kunne ikke hente kampanjer for artikkel" });
    }
  });

  // GET — Sankey aggregation: Landing → Kampanje → Artikkel → Ordre
  app.get("/api/admin/marketing-center/drift/sankey", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = getStartDate(days);

      // 1. Sessions grouped by landing page + utm_campaign
      const sessionRows = await db.select({
        landingPage: sessions.landingPage,
        utmCampaign: sessions.utmCampaign,
        visitors: sql<number>`COUNT(DISTINCT ${sessions.visitorId})::int`,
      }).from(sessions)
        .where(gte(sessions.firstSeen, startDate))
        .groupBy(sessions.landingPage, sessions.utmCampaign);

      // 2. Page views on /artikkel/:slug attributed via utm
      const articleViewsRaw = await db.execute(sql`
        SELECT pv.url AS url,
               COALESCE(s.utm_campaign, '(uten kampanje)') AS utm_campaign,
               COUNT(*)::int AS views
        FROM page_views pv
        LEFT JOIN sessions s ON pv.session_id = s.id
        WHERE pv.created_at >= ${startDate}
          AND pv.url LIKE '/artikkel/%'
        GROUP BY pv.url, COALESCE(s.utm_campaign, '(uten kampanje)')
      `);
      const articleViews = (articleViewsRaw.rows as any[]).map(r => ({
        url: r.url as string,
        utmCampaign: r.utm_campaign as string,
        views: Number(r.views || 0),
      }));

      // 3. Orders by utm_campaign
      const orderRows = await db.select({
        utmCampaign: orders.utmCampaign,
        count: sql<number>`COUNT(*)::int`,
        revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)::int`,
      }).from(orders)
        .where(and(
          gte(orders.createdAt, startDate),
          eq(orders.status, "completed"),
        ))
        .groupBy(orders.utmCampaign);

      // Assemble nodes & links
      const landingNodes = new Map<string, number>();
      const campaignNodes = new Map<string, number>();
      const articleNodes = new Map<string, number>();
      const orderNode = "order:total";

      const landingToCampaign = new Map<string, number>();
      const campaignToArticle = new Map<string, number>();
      const articleToOrder = new Map<string, number>();
      const campaignToOrder = new Map<string, number>();

      for (const r of sessionRows) {
        const lp = r.landingPage || "(direkte)";
        const cmp = r.utmCampaign || "(uten kampanje)";
        const v = Number(r.visitors || 0);
        landingNodes.set(lp, (landingNodes.get(lp) || 0) + v);
        campaignNodes.set(cmp, (campaignNodes.get(cmp) || 0) + v);
        const key = `${lp}→${cmp}`;
        landingToCampaign.set(key, (landingToCampaign.get(key) || 0) + v);
      }

      for (const r of articleViews) {
        const url = r.url || "";
        const slug = url.replace(/^\/artikkel\//, "");
        const cmp = (r.utmCampaign as string) || "(uten kampanje)";
        const v = Number(r.views || 0);
        articleNodes.set(slug, (articleNodes.get(slug) || 0) + v);
        const key = `${cmp}→${slug}`;
        campaignToArticle.set(key, (campaignToArticle.get(key) || 0) + v);
      }

      for (const r of orderRows) {
        const cmp = r.utmCampaign || "(uten kampanje)";
        const c = Number(r.count || 0);
        // We don't always have article attribution for orders; route via campaign → order
        const key = `${cmp}→${orderNode}`;
        campaignToOrder.set(key, (campaignToOrder.get(key) || 0) + c);
      }

      // Build node array
      const nodes: { id: string; label: string; type: "landing" | "campaign" | "article" | "order" }[] = [];
      const indexById = new Map<string, number>();

      const pushNode = (id: string, label: string, type: "landing" | "campaign" | "article" | "order") => {
        if (!indexById.has(id)) {
          indexById.set(id, nodes.length);
          nodes.push({ id, label, type });
        }
      };

      const sortedLandings = Array.from(landingNodes.entries()).sort((a, b) => b[1] - a[1]).slice(0, 12);
      const sortedCampaigns = Array.from(campaignNodes.entries()).sort((a, b) => b[1] - a[1]).slice(0, 14);
      const sortedArticles = Array.from(articleNodes.entries()).sort((a, b) => b[1] - a[1]).slice(0, 14);

      for (const [lp] of sortedLandings) pushNode(`landing:${lp}`, lp, "landing");
      for (const [cmp] of sortedCampaigns) pushNode(`campaign:${cmp}`, cmp, "campaign");
      for (const [slug] of sortedArticles) pushNode(`article:${slug}`, slug, "article");
      pushNode(orderNode, "Ordre", "order");

      const linksOut: { source: number; target: number; value: number; sourceId: string; targetId: string }[] = [];

      const addLink = (sourceId: string, targetId: string, value: number) => {
        if (value <= 0) return;
        const s = indexById.get(sourceId);
        const t = indexById.get(targetId);
        if (s === undefined || t === undefined) return;
        linksOut.push({ source: s, target: t, value, sourceId, targetId });
      };

      Array.from(landingToCampaign.entries()).forEach(([key, value]) => {
        const [lp, cmp] = key.split("→");
        addLink(`landing:${lp}`, `campaign:${cmp}`, value);
      });
      Array.from(campaignToArticle.entries()).forEach(([key, value]) => {
        const [cmp, slug] = key.split("→");
        addLink(`campaign:${cmp}`, `article:${slug}`, value);
      });
      Array.from(campaignToOrder.entries()).forEach(([key, value]) => {
        const [cmp] = key.split("→");
        addLink(`campaign:${cmp}`, orderNode, value);
      });

      const totals = {
        landings: landingNodes.size,
        campaigns: campaignNodes.size,
        articles: articleNodes.size,
        totalVisitors: Array.from(landingNodes.values()).reduce((a, b) => a + b, 0),
        totalArticleViews: Array.from(articleNodes.values()).reduce((a, b) => a + b, 0),
        totalOrders: orderRows.reduce((a, b) => a + Number(b.count || 0), 0),
        totalRevenue: orderRows.reduce((a, b) => a + Number(b.revenue || 0), 0),
      };

      res.json({ nodes, links: linksOut, totals, days });
    } catch (error) {
      console.error("Drift sankey error:", error);
      res.status(500).json({ error: "Kunne ikke generere flytdiagram" });
    }
  });

  // GET — drilldown for a node id
  app.get("/api/admin/marketing-center/drift/drilldown", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = getStartDate(days);
      const nodeId = String(req.query.nodeId || "");
      if (!nodeId) return res.status(400).json({ error: "nodeId mangler" });

      const [type, ...rest] = nodeId.split(":");
      const value = rest.join(":");

      if (type === "landing") {
        const rows = await db.select({
          utmCampaign: sessions.utmCampaign,
          utmSource: sessions.utmSource,
          utmMedium: sessions.utmMedium,
          visitors: sql<number>`COUNT(DISTINCT ${sessions.visitorId})::int`,
        }).from(sessions)
          .where(and(
            gte(sessions.firstSeen, startDate),
            eq(sessions.landingPage, value),
          ))
          .groupBy(sessions.utmCampaign, sessions.utmSource, sessions.utmMedium)
          .orderBy(sql`COUNT(DISTINCT ${sessions.visitorId}) DESC`)
          .limit(50);
        return res.json({ type, value, rows });
      }

      if (type === "campaign") {
        const orderRows = await db.select({
          orderId: orders.id,
          orderValue: orders.orderValue,
          status: orders.status,
          createdAt: orders.createdAt,
          customerName: orders.customerName,
        }).from(orders)
          .where(and(
            gte(orders.createdAt, startDate),
            eq(orders.utmCampaign, value),
          ))
          .orderBy(desc(orders.createdAt))
          .limit(50);
        const sessRows = await db.select({
          landingPage: sessions.landingPage,
          visitors: sql<number>`COUNT(DISTINCT ${sessions.visitorId})::int`,
        }).from(sessions)
          .where(and(
            gte(sessions.firstSeen, startDate),
            eq(sessions.utmCampaign, value),
          ))
          .groupBy(sessions.landingPage)
          .orderBy(sql`COUNT(DISTINCT ${sessions.visitorId}) DESC`)
          .limit(20);
        return res.json({ type, value, orders: orderRows, sessions: sessRows });
      }

      if (type === "article") {
        const url = `/artikkel/${value}`;
        const [art] = await db.select().from(articles).where(eq(articles.slug, value));
        const refRowsRaw = await db.execute(sql`
          SELECT COALESCE(s.utm_campaign, '(uten kampanje)') AS utm_campaign,
                 COUNT(*)::int AS views
          FROM page_views pv
          LEFT JOIN sessions s ON pv.session_id = s.id
          WHERE pv.url = ${url} AND pv.created_at >= ${startDate}
          GROUP BY COALESCE(s.utm_campaign, '(uten kampanje)')
          ORDER BY COUNT(*) DESC
          LIMIT 20
        `);
        const refRows = (refRowsRaw.rows as any[]).map(r => ({
          utmCampaign: r.utm_campaign as string,
          views: Number(r.views || 0),
        }));
        return res.json({ type, value, article: art || null, referrers: refRows });
      }

      if (type === "order") {
        const rows = await db.select({
          utmCampaign: orders.utmCampaign,
          count: sql<number>`COUNT(*)::int`,
          revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)::int`,
        }).from(orders)
          .where(and(
            gte(orders.createdAt, startDate),
            eq(orders.status, "completed"),
          ))
          .groupBy(orders.utmCampaign)
          .orderBy(sql`COUNT(*) DESC`)
          .limit(50);
        return res.json({ type, value, rows });
      }

      res.json({ type, value, rows: [] });
    } catch (error) {
      console.error("Drift drilldown error:", error);
      res.status(500).json({ error: "Kunne ikke hente detaljer" });
    }
  });
}

