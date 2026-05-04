import type { Express, Request, Response, NextFunction } from "express";
import { db } from "../db";
import { requireAdmin, currentSessionFrontId } from "../auth";
import {
  portalUsers, portalUserModules, portalAlerts, alertEvents,
  adCampaigns, adCreativeVariants, adSets, articles, orders,
  partners,
  automationRuns, fronts,
  PORTAL_MODULES,
} from "@shared/schema";
import { eq, and, desc, inArray, gte, lte, sql, count, or, ilike } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { z } from "zod";

const TIMING_SAFE_DUMMY_HASH = bcrypt.hashSync("timing_safe_dummy_portal", 12);

function requirePortalAuth(req: Request, res: Response, next: NextFunction) {
  if (req.session.portalUserId) {
    return next();
  }
  return res.status(401).json({ error: "Ikke autentisert" });
}

function requirePortalModule(module: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.session.portalUserId) {
      return res.status(401).json({ error: "Ikke autentisert" });
    }
    if (req.session.portalModules?.includes(module)) {
      return next();
    }
    return res.status(403).json({ error: "Ingen tilgang til denne modulen" });
  };
}

export function registerPortalRoutes(app: Express) {
  app.post("/api/portal/login", async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "E-post og passord er påkrevd" });
    }
    try {
      const [user] = await db.select().from(portalUsers)
        .where(and(eq(portalUsers.email, email), eq(portalUsers.active, true)))
        .limit(1);

      if (!user) {
        await bcrypt.compare(password, TIMING_SAFE_DUMMY_HASH);
        return res.status(401).json({ error: "Feil e-post eller passord" });
      }

      const valid = await bcrypt.compare(password, user.passwordHash);
      if (!valid) {
        return res.status(401).json({ error: "Feil e-post eller passord" });
      }

      const modules = await db.select().from(portalUserModules)
        .where(eq(portalUserModules.userId, user.id));

      const moduleNames = [...new Set(modules.map(m => m.module))];

      req.session.regenerate((err) => {
        if (err) return res.status(500).json({ error: "Innloggingsfeil" });
        req.session.portalUserId = user.id;
        req.session.portalModules = moduleNames;
        db.update(portalUsers).set({ lastLoginAt: new Date() }).where(eq(portalUsers.id, user.id)).catch(() => {});
        return res.json({
          success: true,
          user: { id: user.id, name: user.name, email: user.email },
          modules: moduleNames,
        });
      });
    } catch (error) {
      console.error("[Portal] Login error:", error);
      return res.status(500).json({ error: "Innloggingsfeil" });
    }
  });

  app.post("/api/portal/logout", (req, res) => {
    req.session.destroy((err) => {
      if (err) return res.status(500).json({ error: "Kunne ikke logge ut" });
      res.json({ success: true });
    });
  });

  app.get("/api/portal/session", (req, res) => {
    if (req.session.portalUserId) {
      return res.json({
        authenticated: true,
        userId: req.session.portalUserId,
        modules: req.session.portalModules || [],
      });
    }
    return res.json({ authenticated: false });
  });

  app.get("/api/portal/campaigns", requirePortalModule("kampanjer"), async (req, res) => {
    try {
      const userId = req.session.portalUserId!;
      const userModules = await db.select().from(portalUserModules)
        .where(and(eq(portalUserModules.userId, userId), eq(portalUserModules.module, "kampanjer")));

      const campaignIds = userModules.filter(m => m.campaignId).map(m => m.campaignId!);
      const hasFullAccess = userModules.some(m => !m.campaignId);

      let campaigns: (typeof adCampaigns.$inferSelect)[] = [];
      if (hasFullAccess) {
        campaigns = await db.select().from(adCampaigns).orderBy(desc(adCampaigns.createdAt));
      } else if (campaignIds.length > 0) {
        campaigns = await db.select().from(adCampaigns)
          .where(inArray(adCampaigns.id, campaignIds))
          .orderBy(desc(adCampaigns.createdAt));
      } else {
        campaigns = [];
      }

      const campaignsWithVariants = await Promise.all(campaigns.map(async (c) => {
        const variants = await db.select().from(adCreativeVariants)
          .where(eq(adCreativeVariants.campaignId, c.id));
        const totalImpressions = variants.reduce((s, v) => s + (v.impressions || 0), 0);
        const totalClicks = variants.reduce((s, v) => s + (v.clicks || 0), 0);
        const totalSpend = variants.reduce((s, v) => s + (v.spend || 0), 0);
        const totalConversions = variants.reduce((s, v) => s + (v.conversions || 0), 0);
        const totalRevenue = variants.reduce((s, v) => s + (v.revenue || 0), 0);
        const ctr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : "0";
        const roas = totalSpend > 0 ? (totalRevenue / totalSpend).toFixed(1) : "0";
        return {
          ...c,
          totalImpressions,
          totalClicks,
          totalSpend,
          totalConversions,
          totalRevenue,
          ctr,
          roas,
          variantCount: variants.length,
        };
      }));

      res.json(campaignsWithVariants);
    } catch (error) {
      console.error("[Portal] Campaigns error:", error);
      res.status(500).json({ error: "Kunne ikke hente kampanjer" });
    }
  });

  app.get("/api/portal/campaigns/:id", requirePortalModule("kampanjer"), async (req, res) => {
    try {
      const { id } = req.params;
      const userId = req.session.portalUserId!;

      const userModules = await db.select().from(portalUserModules)
        .where(and(eq(portalUserModules.userId, userId), eq(portalUserModules.module, "kampanjer")));
      const hasFullAccess = userModules.some(m => !m.campaignId);
      if (!hasFullAccess) {
        const allowedIds = userModules.map(m => m.campaignId).filter(Boolean);
        if (!allowedIds.includes(id)) {
          return res.status(403).json({ error: "Ikke tilgang til denne kampanjen" });
        }
      }

      const [campaign] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, id)).limit(1);
      if (!campaign) return res.status(404).json({ error: "Kampanje ikke funnet" });

      const variants = await db.select().from(adCreativeVariants)
        .where(eq(adCreativeVariants.campaignId, id));

      res.json({ ...campaign, variants });
    } catch (error) {
      console.error("[Portal] Campaign detail error:", error);
      res.status(500).json({ error: "Kunne ikke hente kampanje" });
    }
  });

  app.get("/api/portal/articles", requirePortalModule("artikler"), async (_req, res) => {
    try {
      const allArticles = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        status: articles.status,
        publishedAt: articles.publishedAt,
        scheduledAt: articles.scheduledAt,
        views: articles.views,
        reviewStatus: articles.reviewStatus,
        createdAt: articles.createdAt,
      }).from(articles).orderBy(desc(articles.createdAt)).limit(100);
      res.json(allArticles);
    } catch (error) {
      console.error("[Portal] Articles error:", error);
      res.status(500).json({ error: "Kunne ikke hente artikler" });
    }
  });

  app.post("/api/portal/articles/:id/approve", requirePortalModule("artikler"), async (req, res) => {
    try {
      const { id } = req.params;
      const [updated] = await db.update(articles)
        .set({ reviewStatus: "approved", status: "published", publishedAt: new Date() })
        .where(eq(articles.id, id))
        .returning({ id: articles.id, title: articles.title, status: articles.status });
      if (!updated) return res.status(404).json({ error: "Artikkel ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("[Portal] Approve article error:", error);
      res.status(500).json({ error: "Kunne ikke godkjenne artikkel" });
    }
  });

  app.post("/api/portal/articles/:id/reject", requirePortalModule("artikler"), async (req, res) => {
    try {
      const { id } = req.params;
      const [updated] = await db.update(articles)
        .set({ reviewStatus: "rejected" })
        .where(eq(articles.id, id))
        .returning({ id: articles.id, title: articles.title, status: articles.status });
      if (!updated) return res.status(404).json({ error: "Artikkel ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("[Portal] Reject article error:", error);
      res.status(500).json({ error: "Kunne ikke avvise artikkel" });
    }
  });

  app.get("/api/portal/articles/:id", requirePortalModule("artikler"), async (req, res) => {
    try {
      const { id } = req.params;
      const [article] = await db.select().from(articles).where(eq(articles.id, id)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });
      res.json(article);
    } catch (error) {
      console.error("[Portal] Article detail error:", error);
      res.status(500).json({ error: "Kunne ikke hente artikkel" });
    }
  });

  app.post("/api/portal/campaigns", requirePortalModule("kampanjer"), async (req, res) => {
    try {
      const schema = z.object({
        name: z.string().min(1, "Kampanjenavn er påkrevd"),
        platform: z.string().default("facebook"),
        objective: z.string().default("conversions"),
        status: z.string().default("draft"),
      });
      const parsed = schema.parse(req.body);
      const [campaign] = await db.insert(adCampaigns).values({
        name: parsed.name,
        platform: parsed.platform,
        objective: parsed.objective,
        status: parsed.status,
      }).returning();
      res.status(201).json(campaign);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0]?.message || "Ugyldig data" });
      }
      console.error("[Portal] Create campaign error:", error);
      res.status(500).json({ error: "Kunne ikke opprette kampanje" });
    }
  });

  app.put("/api/portal/alerts/config/:id", requirePortalModule("varsler"), async (req, res) => {
    try {
      const userId = req.session.portalUserId!;
      const { id } = req.params;
      const schema = z.object({
        kpiType: z.enum(["ctr", "cpa", "roas", "spend", "clicks", "sales"]).optional(),
        operator: z.enum(["over", "under"]).optional(),
        threshold: z.number().optional(),
        alertLevel: z.enum(["info", "advarsel", "kritisk"]).optional(),
        active: z.boolean().optional(),
      });
      const parsed = schema.parse(req.body);
      const [updated] = await db.update(portalAlerts)
        .set(parsed)
        .where(and(eq(portalAlerts.id, id), eq(portalAlerts.userId, userId)))
        .returning();
      if (!updated) return res.status(404).json({ error: "Varsel ikke funnet" });
      res.json(updated);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data" });
      }
      console.error("[Portal] Update alert error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere varsel" });
    }
  });

  app.get("/api/portal/sales", requirePortalModule("salg"), async (_req, res) => {
    try {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const recentOrders = await db.select({
        id: orders.id,
        firstName: orders.firstName,
        lastName: orders.lastName,
        orderValue: orders.orderValue,
        status: orders.status,
        createdAt: orders.createdAt,
      }).from(orders)
        .where(gte(orders.createdAt, thirtyDaysAgo))
        .orderBy(desc(orders.createdAt))
        .limit(100);

      const totalOrders = recentOrders.length;
      const totalRevenue = recentOrders.reduce((s, o) => s + (o.orderValue || 0), 0);
      const completedOrders = recentOrders.filter(o => o.status === "completed" || o.status === "processing");
      const conversionRate = totalOrders > 0
        ? ((completedOrders.length / totalOrders) * 100).toFixed(1)
        : "0";

      res.json({
        totalOrders,
        totalRevenue,
        completedCount: completedOrders.length,
        conversionRate,
        orders: recentOrders,
      });
    } catch (error) {
      console.error("[Portal] Sales error:", error);
      res.status(500).json({ error: "Kunne ikke hente salgsdata" });
    }
  });

  app.get("/api/portal/fraud", requirePortalModule("svindel"), async (_req, res) => {
    try {
      const highRiskOrders = await db.select({
        id: orders.id,
        firstName: orders.firstName,
        lastName: orders.lastName,
        email: orders.email,
        phone: orders.phone,
        orderValue: orders.orderValue,
        fraudScore: orders.fraudScore,
        fraudFlags: orders.fraudFlags,
        fraudReviewed: orders.fraudReviewed,
        status: orders.status,
        createdAt: orders.createdAt,
      }).from(orders)
        .where(gte(orders.fraudScore, 30))
        .orderBy(desc(orders.fraudScore))
        .limit(50);

      res.json(highRiskOrders);
    } catch (error) {
      console.error("[Portal] Fraud error:", error);
      res.status(500).json({ error: "Kunne ikke hente svindeldata" });
    }
  });

  app.post("/api/portal/fraud/:id/reviewed", requirePortalModule("svindel"), async (req, res) => {
    try {
      const { id } = req.params;
      const [updated] = await db.update(orders)
        .set({ fraudReviewed: true, fraudReviewedAt: new Date() })
        .where(eq(orders.id, id))
        .returning({ id: orders.id });
      if (!updated) return res.status(404).json({ error: "Ordre ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("[Portal] Mark reviewed error:", error);
      res.status(500).json({ error: "Kunne ikke markere som gjennomgått" });
    }
  });

  app.get("/api/portal/alerts/config", requirePortalModule("varsler"), async (req, res) => {
    try {
      const userId = req.session.portalUserId!;
      const configs = await db.select().from(portalAlerts)
        .where(eq(portalAlerts.userId, userId))
        .orderBy(desc(portalAlerts.createdAt));
      res.json(configs);
    } catch (error) {
      console.error("[Portal] Alert config error:", error);
      res.status(500).json({ error: "Kunne ikke hente varselkonfigurasjon" });
    }
  });

  app.post("/api/portal/alerts/config", requirePortalModule("varsler"), async (req, res) => {
    try {
      const userId = req.session.portalUserId!;
      const schema = z.object({
        campaignId: z.string().min(1),
        kpiType: z.enum(["ctr", "cpa", "roas", "spend", "clicks", "sales"]),
        operator: z.enum(["over", "under"]),
        threshold: z.number(),
        alertLevel: z.enum(["info", "advarsel", "kritisk"]),
      });
      const parsed = schema.parse(req.body);

      const campaignModules = await db.select().from(portalUserModules)
        .where(and(eq(portalUserModules.userId, userId), eq(portalUserModules.module, "kampanjer")));
      const hasFullAccess = campaignModules.some(m => !m.campaignId);
      if (!hasFullAccess) {
        const allowedIds = campaignModules.map(m => m.campaignId).filter(Boolean);
        if (!allowedIds.includes(parsed.campaignId)) {
          return res.status(403).json({ error: "Ikke tilgang til denne kampanjen" });
        }
      }

      const [created] = await db.insert(portalAlerts).values({
        userId,
        campaignId: parsed.campaignId,
        kpiType: parsed.kpiType,
        operator: parsed.operator,
        threshold: parsed.threshold,
        alertLevel: parsed.alertLevel,
      }).returning();
      res.json(created);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("[Portal] Create alert error:", error);
      res.status(500).json({ error: "Kunne ikke opprette varsel" });
    }
  });

  app.delete("/api/portal/alerts/config/:id", requirePortalModule("varsler"), async (req, res) => {
    try {
      const userId = req.session.portalUserId!;
      await db.delete(portalAlerts)
        .where(and(eq(portalAlerts.id, req.params.id), eq(portalAlerts.userId, userId)));
      res.json({ success: true });
    } catch (error) {
      console.error("[Portal] Delete alert error:", error);
      res.status(500).json({ error: "Kunne ikke slette varsel" });
    }
  });

  app.get("/api/portal/alerts/history", requirePortalModule("varsler"), async (req, res) => {
    try {
      const userId = req.session.portalUserId!;
      const events = await db.select().from(alertEvents)
        .where(eq(alertEvents.userId, userId))
        .orderBy(desc(alertEvents.createdAt))
        .limit(50);
      res.json(events);
    } catch (error) {
      console.error("[Portal] Alert history error:", error);
      res.status(500).json({ error: "Kunne ikke hente varselhistorikk" });
    }
  });

  app.post("/api/portal/alerts/events/:id/read", requirePortalModule("varsler"), async (req, res) => {
    try {
      const userId = req.session.portalUserId!;
      await db.update(alertEvents)
        .set({ read: true })
        .where(and(eq(alertEvents.id, req.params.id), eq(alertEvents.userId, userId)));
      res.json({ success: true });
    } catch (error) {
      console.error("[Portal] Mark read error:", error);
      res.status(500).json({ error: "Kunne ikke markere som lest" });
    }
  });

  app.get("/api/portal/alerts/unread-count", requirePortalAuth, async (req, res) => {
    try {
      const userId = req.session.portalUserId!;
      const [result] = await db.select({ count: count() }).from(alertEvents)
        .where(and(eq(alertEvents.userId, userId), eq(alertEvents.read, false)));
      res.json({ count: result?.count || 0 });
    } catch (error) {
      res.json({ count: 0 });
    }
  });

  // === Admin endpoints for managing portal users ===
  app.get("/api/admin/portal-users", requireAdmin, async (_req, res) => {
    try {
      const users = await db.select({
        id: portalUsers.id,
        email: portalUsers.email,
        name: portalUsers.name,
        active: portalUsers.active,
        nightReportSubscribed: portalUsers.nightReportSubscribed,
        lastLoginAt: portalUsers.lastLoginAt,
        createdAt: portalUsers.createdAt,
      }).from(portalUsers).orderBy(desc(portalUsers.createdAt));

      const usersWithModules = await Promise.all(users.map(async (u) => {
        const modules = await db.select().from(portalUserModules)
          .where(eq(portalUserModules.userId, u.id));
        return { ...u, modules };
      }));

      res.json(usersWithModules);
    } catch (error) {
      console.error("[Portal] List users error:", error);
      res.status(500).json({ error: "Kunne ikke hente portalbrukere" });
    }
  });

  app.post("/api/admin/portal-users", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        email: z.string().email("Ugyldig e-post"),
        password: z.string().min(6, "Passord må være minst 6 tegn"),
        name: z.string().min(1, "Navn er påkrevd"),
        nightReportSubscribed: z.boolean().optional(),
        modules: z.array(z.object({
          module: z.enum(["kampanjer", "artikler", "salg", "svindel", "varsler"]),
          campaignId: z.string().nullable().optional(),
        })),
      });
      const parsed = schema.parse(req.body);

      const kampanjerEntries = parsed.modules.filter(m => m.module === "kampanjer");
      const hasNullCampaign = kampanjerEntries.some(m => !m.campaignId);
      const hasScopedCampaign = kampanjerEntries.some(m => m.campaignId);
      if (hasNullCampaign && hasScopedCampaign) {
        return res.status(400).json({ error: "Kampanjer-modul kan ikke ha både full tilgang og kampanjebegrensning samtidig" });
      }

      const existing = await db.select().from(portalUsers)
        .where(eq(portalUsers.email, parsed.email)).limit(1);
      if (existing.length > 0) {
        return res.status(409).json({ error: "E-postadressen er allerede i bruk" });
      }

      const passwordHash = await bcrypt.hash(parsed.password, 12);
      const [user] = await db.insert(portalUsers).values({
        email: parsed.email,
        passwordHash,
        name: parsed.name,
        nightReportSubscribed: parsed.nightReportSubscribed ?? false,
      }).returning();

      if (parsed.modules.length > 0) {
        await db.insert(portalUserModules).values(
          parsed.modules.map(m => ({
            userId: user.id,
            module: m.module,
            campaignId: m.campaignId || null,
          }))
        );
      }

      const modules = await db.select().from(portalUserModules)
        .where(eq(portalUserModules.userId, user.id));

      res.json({
        id: user.id,
        email: user.email,
        name: user.name,
        active: user.active,
        nightReportSubscribed: user.nightReportSubscribed,
        createdAt: user.createdAt,
        modules,
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0]?.message || "Ugyldig data" });
      }
      console.error("[Portal] Create user error:", error);
      res.status(500).json({ error: "Kunne ikke opprette portalbruker" });
    }
  });

  app.put("/api/admin/portal-users/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const schema = z.object({
        name: z.string().min(1).optional(),
        active: z.boolean().optional(),
        password: z.string().min(6).optional(),
        nightReportSubscribed: z.boolean().optional(),
        modules: z.array(z.object({
          module: z.enum(["kampanjer", "artikler", "salg", "svindel", "varsler"]),
          campaignId: z.string().nullable().optional(),
        })).optional(),
      });
      const parsed = schema.parse(req.body);

      if (parsed.modules) {
        const kampanjerEntries = parsed.modules.filter(m => m.module === "kampanjer");
        const hasNullCampaign = kampanjerEntries.some(m => !m.campaignId);
        const hasScopedCampaign = kampanjerEntries.some(m => m.campaignId);
        if (hasNullCampaign && hasScopedCampaign) {
          return res.status(400).json({ error: "Kampanjer-modul kan ikke ha både full tilgang og kampanjebegrensning samtidig" });
        }
      }

      const updates: Partial<{ name: string; active: boolean; passwordHash: string; nightReportSubscribed: boolean }> = {};
      if (parsed.name !== undefined) updates.name = parsed.name;
      if (parsed.active !== undefined) updates.active = parsed.active;
      if (parsed.nightReportSubscribed !== undefined) updates.nightReportSubscribed = parsed.nightReportSubscribed;
      if (parsed.password) updates.passwordHash = await bcrypt.hash(parsed.password, 12);

      if (Object.keys(updates).length > 0) {
        await db.update(portalUsers).set(updates).where(eq(portalUsers.id, id));
      }

      if (parsed.modules !== undefined) {
        await db.delete(portalUserModules).where(eq(portalUserModules.userId, id));
        if (parsed.modules.length > 0) {
          await db.insert(portalUserModules).values(
            parsed.modules.map(m => ({
              userId: id,
              module: m.module,
              campaignId: m.campaignId || null,
            }))
          );
        }
      }

      const [user] = await db.select({
        id: portalUsers.id,
        email: portalUsers.email,
        name: portalUsers.name,
        active: portalUsers.active,
        nightReportSubscribed: portalUsers.nightReportSubscribed,
        createdAt: portalUsers.createdAt,
      }).from(portalUsers).where(eq(portalUsers.id, id)).limit(1);

      const modules = await db.select().from(portalUserModules)
        .where(eq(portalUserModules.userId, id));

      res.json({ ...user, modules });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0]?.message || "Ugyldig data" });
      }
      console.error("[Portal] Update user error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere portalbruker" });
    }
  });

  app.delete("/api/admin/portal-users/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(portalUsers).where(eq(portalUsers.id, req.params.id));
      res.json({ success: true });
    } catch (error) {
      console.error("[Portal] Delete user error:", error);
      res.status(500).json({ error: "Kunne ikke slette portalbruker" });
    }
  });

  app.get("/api/admin/portal-users/:id/alerts", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const configs = await db.select().from(portalAlerts)
        .where(eq(portalAlerts.userId, id))
        .orderBy(desc(portalAlerts.createdAt));
      const events = await db.select().from(alertEvents)
        .where(eq(alertEvents.userId, id))
        .orderBy(desc(alertEvents.createdAt))
        .limit(50);
      res.json({ configs, events });
    } catch (error) {
      console.error("[Portal] Admin user alerts error:", error);
      res.status(500).json({ error: "Kunne ikke hente brukervarsler" });
    }
  });

  app.post("/api/admin/portal-users/:id/alerts", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const alertSchema = z.object({
        campaignId: z.string().nullable().optional(),
        kpiType: z.enum(["ctr", "cpa", "roas", "spend", "clicks", "sales"]),
        operator: z.enum(["over", "under"]),
        threshold: z.number(),
        alertLevel: z.enum(["info", "advarsel", "kritisk"]).default("info"),
      });
      const parsed = alertSchema.parse(req.body);
      const [alert] = await db.insert(portalAlerts).values({
        userId: id,
        campaignId: parsed.campaignId || null,
        kpiType: parsed.kpiType,
        operator: parsed.operator,
        threshold: parsed.threshold,
        alertLevel: parsed.alertLevel,
      }).returning();
      res.status(201).json(alert);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0]?.message || "Ugyldig data" });
      }
      console.error("[Portal] Admin create alert error:", error);
      res.status(500).json({ error: "Kunne ikke opprette varsel" });
    }
  });

  app.put("/api/admin/portal-alerts/:alertId", requireAdmin, async (req, res) => {
    try {
      const { alertId } = req.params;
      const updateSchema = z.object({
        kpiType: z.enum(["ctr", "cpa", "roas", "spend", "clicks", "sales"]).optional(),
        operator: z.enum(["over", "under"]).optional(),
        threshold: z.number().optional(),
        alertLevel: z.enum(["info", "advarsel", "kritisk"]).optional(),
        active: z.boolean().optional(),
      });
      const parsed = updateSchema.parse(req.body);
      const updates: Record<string, unknown> = {};
      if (parsed.kpiType !== undefined) updates.kpiType = parsed.kpiType;
      if (parsed.operator !== undefined) updates.operator = parsed.operator;
      if (parsed.threshold !== undefined) updates.threshold = parsed.threshold;
      if (parsed.alertLevel !== undefined) updates.alertLevel = parsed.alertLevel;
      if (parsed.active !== undefined) updates.active = parsed.active;

      const [updated] = await db.update(portalAlerts)
        .set(updates)
        .where(eq(portalAlerts.id, alertId))
        .returning();
      if (!updated) return res.status(404).json({ error: "Varsel ikke funnet" });
      res.json(updated);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0]?.message || "Ugyldig data" });
      }
      console.error("[Portal] Admin update alert error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere varsel" });
    }
  });

  app.delete("/api/admin/portal-alerts/:alertId", requireAdmin, async (req, res) => {
    try {
      const { alertId } = req.params;
      const [deleted] = await db.delete(portalAlerts)
        .where(eq(portalAlerts.id, alertId))
        .returning();
      if (!deleted) return res.status(404).json({ error: "Varsel ikke funnet" });
      res.json({ success: true });
    } catch (error) {
      console.error("[Portal] Admin delete alert error:", error);
      res.status(500).json({ error: "Kunne ikke slette varsel" });
    }
  });

  app.get("/api/ad-campaigns", requireAdmin, async (_req, res) => {
    try {
      const campaignsList = await db.select({ id: adCampaigns.id, name: adCampaigns.name })
        .from(adCampaigns).orderBy(desc(adCampaigns.createdAt));
      res.json(campaignsList);
    } catch (error) {
      console.error("[Portal] Campaigns list error:", error);
      res.status(500).json({ error: "Kunne ikke hente kampanjer" });
    }
  });

  app.get("/api/admin/ads-partners/overview", requireAdmin, async (_req, res) => {
    try {
      const [partnerList, campaignList, variantList, setList] = await Promise.all([
        db.select({
          id: partners.id,
          name: partners.name,
          email: partners.email,
          isActive: partners.isActive,
          campaignIds: partners.campaignIds,
        }).from(partners).orderBy(desc(partners.createdAt)),
        db.select().from(adCampaigns).orderBy(desc(adCampaigns.createdAt)),
        db.select({
          id: adCreativeVariants.id,
          campaignId: adCreativeVariants.campaignId,
          impressions: adCreativeVariants.impressions,
          clicks: adCreativeVariants.clicks,
          conversions: adCreativeVariants.conversions,
          revenue: adCreativeVariants.revenue,
          spend: adCreativeVariants.spend,
          status: adCreativeVariants.status,
        }).from(adCreativeVariants),
        db.select({
          id: adSets.id,
          name: adSets.name,
          campaignId: adSets.campaignId,
          format: adSets.format,
        }).from(adSets),
      ]);

      const partnerRevenue = new Map<string, { revenue: number; conversions: number; visitors: number }>();
      for (const p of partnerList) {
        const cids = (p.campaignIds as string[]) || [];
        const stats = { revenue: 0, conversions: 0, visitors: 0 };
        for (const v of variantList) {
          if (cids.includes(v.campaignId)) {
            stats.revenue += (v.revenue || 0);
            stats.conversions += (v.conversions || 0);
            stats.visitors += (v.impressions || 0);
          }
        }
        partnerRevenue.set(p.id, stats);
      }

      const enrichedPartners = partnerList.map(p => {
        const stats = partnerRevenue.get(p.id) || { revenue: 0, conversions: 0, visitors: 0 };
        return {
          id: p.id,
          name: p.name,
          email: p.email,
          isActive: p.isActive,
          campaigns: (p.campaignIds as string[]) || [],
          revenue: stats.revenue,
          conversions: stats.conversions,
          visitors: stats.visitors,
        };
      });

      const enrichedCampaigns = campaignList.map(c => {
        const campaignVariants = variantList.filter(v => v.campaignId === c.id);
        const campaignSets = setList.filter(s => s.campaignId === c.id);
        const totalImpressions = campaignVariants.reduce((s, v) => s + (v.impressions || 0), 0);
        const totalClicks = campaignVariants.reduce((s, v) => s + (v.clicks || 0), 0);
        const totalConversions = campaignVariants.reduce((s, v) => s + (v.conversions || 0), 0);
        const totalRevenue = campaignVariants.reduce((s, v) => s + (v.revenue || 0), 0);
        const totalSpend = campaignVariants.reduce((s, v) => s + (v.spend || 0), 0);
        const partnerId = enrichedPartners.find(p => p.campaigns.includes(c.id))?.id || null;

        return {
          id: c.id,
          name: c.name,
          status: c.status,
          platform: c.platform,
          pricingModel: c.pricingModel,
          budget: c.budget || 0,
          spent: totalSpend,
          impressions: totalImpressions,
          clicks: totalClicks,
          conversions: totalConversions,
          revenue: totalRevenue,
          partnerId,
          adSets: campaignSets,
          variantCount: campaignVariants.length,
          activeVariants: campaignVariants.filter(v => v.status === "active").length,
        };
      });

      res.json({ partners: enrichedPartners, campaigns: enrichedCampaigns });
    } catch (error) {
      console.error("[Portal] Admin ads-partners overview error:", error);
      res.status(500).json({ error: "Kunne ikke hente oversiktsdata" });
    }
  });

  app.get("/api/admin/url-builder/variants", requireAdmin, async (_req, res) => {
    try {
      const [variants, campaigns, sets] = await Promise.all([
        db.select().from(adCreativeVariants).orderBy(desc(adCreativeVariants.createdAt)),
        db.select({ id: adCampaigns.id, name: adCampaigns.name }).from(adCampaigns).orderBy(desc(adCampaigns.createdAt)),
        db.select({ id: adSets.id, name: adSets.name, campaignId: adSets.campaignId }).from(adSets),
      ]);
      res.json({ variants, campaigns, adSets: sets });
    } catch (error) {
      console.error("[Portal] Admin URL builder error:", error);
      res.status(500).json({ error: "Kunne ikke hente URL-builder data" });
    }
  });

  // ===================================================================
  // Task #716 — Natt-rapport-historikk for admin-portalen.
  //
  // Hver natt-rapport lagres som en rad i automation_runs med kind
  // 'daily_night_report'. Selve HTML-en og emnet ligger i `details`,
  // sammen med aggregat-tall (artikler, ad-jobber, alerts osv.).
  //
  // Tilgang:
  //   - Superadmin uten frontId → ser alle rapporter.
  //   - Admin med frontId (partner) → kun rapporter for sin egen front.
  // ===================================================================
  app.get("/api/admin/night-reports", requireAdmin, async (req, res) => {
    try {
      const sessionFrontId = currentSessionFrontId(req);
      const requestedFrontId = typeof req.query.frontId === "string" ? req.query.frontId.trim() : "";
      const fromRaw = typeof req.query.from === "string" ? req.query.from.trim() : "";
      const toRaw = typeof req.query.to === "string" ? req.query.to.trim() : "";
      const qRaw = typeof req.query.q === "string" ? req.query.q.trim() : "";
      const limit = Math.min(Math.max(parseInt((req.query.limit as string) ?? "30", 10) || 30, 1), 200);
      const offset = Math.max(parseInt((req.query.offset as string) ?? "0", 10) || 0, 0);

      // Partner-admin (med frontId) overstyrer ev. forespurt frontId — vi
      // tillater ikke at en partner ser andre fronters historikk.
      let scopedFrontId: string | null = null;
      if (sessionFrontId) {
        scopedFrontId = sessionFrontId;
      } else if (requestedFrontId) {
        scopedFrontId = requestedFrontId;
      }

      const fromDate = fromRaw ? new Date(fromRaw) : null;
      const toDate = toRaw ? new Date(toRaw) : null;
      if (fromDate && Number.isNaN(fromDate.getTime())) {
        return res.status(400).json({ error: "Ugyldig 'from'-dato" });
      }
      if (toDate && Number.isNaN(toDate.getTime())) {
        return res.status(400).json({ error: "Ugyldig 'to'-dato" });
      }
      // Inkluder hele to-dagen (23:59:59) når kun dato er sendt inn.
      if (toDate && toRaw.length <= 10) {
        toDate.setHours(23, 59, 59, 999);
      }

      // Fritekst-søk over subject (ligger i details JSONB) og errorMessage.
      // Vi unngår SQL-injection ved å bruke parameterisert ${pattern}.
      const searchCond = qRaw
        ? or(
            sql`(${automationRuns.details}->>'subject') ILIKE ${"%" + qRaw + "%"}`,
            ilike(automationRuns.errorMessage, `%${qRaw}%`),
          )
        : undefined;

      const cond = and(
        eq(automationRuns.kind, "daily_night_report"),
        scopedFrontId ? eq(automationRuns.frontId, scopedFrontId) : undefined,
        fromDate ? gte(automationRuns.startedAt, fromDate) : undefined,
        toDate ? lte(automationRuns.startedAt, toDate) : undefined,
        searchCond,
      );

      const [{ total }] = await db
        .select({ total: count() })
        .from(automationRuns)
        .where(cond);

      const rows = await db
        .select({
          id: automationRuns.id,
          frontId: automationRuns.frontId,
          status: automationRuns.status,
          errorMessage: automationRuns.errorMessage,
          details: automationRuns.details,
          startedAt: automationRuns.startedAt,
          finishedAt: automationRuns.finishedAt,
          frontName: fronts.name,
        })
        .from(automationRuns)
        .leftJoin(fronts, eq(fronts.id, automationRuns.frontId))
        .where(cond)
        .orderBy(desc(automationRuns.startedAt))
        .limit(limit)
        .offset(offset);

      // Pakk ut bare de aggregat-feltene UI trenger — slipp den tunge
      // HTML-en så listen forblir lett å laste. HTML hentes per rad.
      const result = rows.map((r) => {
        const d = (r.details ?? {}) as Record<string, unknown>;
        return {
          id: r.id,
          frontId: r.frontId,
          frontName: r.frontName ?? (typeof d.frontName === "string" ? d.frontName : null),
          status: r.status,
          errorMessage: r.errorMessage,
          startedAt: r.startedAt,
          finishedAt: r.finishedAt,
          osloDate: typeof d.osloDate === "string" ? d.osloDate : null,
          subject: typeof d.subject === "string" ? d.subject : null,
          isQuiet: d.isQuiet === true,
          articles: typeof d.articles === "number" ? d.articles : 0,
          adJobsTotal: typeof d.adJobsTotal === "number" ? d.adJobsTotal : 0,
          adJobsFailed: typeof d.adJobsFailed === "number" ? d.adJobsFailed : 0,
          flowRunsTotal: typeof d.flowRunsTotal === "number" ? d.flowRunsTotal : 0,
          flowRunsFailed: typeof d.flowRunsFailed === "number" ? d.flowRunsFailed : 0,
          hypotheses: typeof d.hypotheses === "number" ? d.hypotheses : 0,
          alerts: typeof d.alerts === "number" ? d.alerts : 0,
          designOverallPercent: typeof d.designOverallPercent === "number" ? d.designOverallPercent : null,
          designOwnPercent: typeof d.designOwnPercent === "number" ? d.designOwnPercent : null,
          designOwnTotal: typeof d.designOwnTotal === "number" ? d.designOwnTotal : 0,
          designOwnConfigured: typeof d.designOwnConfigured === "number" ? d.designOwnConfigured : 0,
          designTopMissing: Array.isArray(d.designTopMissing) ? d.designTopMissing : [],
          recipients: typeof d.recipients === "number" ? d.recipients : 0,
          sent: typeof d.sent === "number" ? d.sent : 0,
          failed: typeof d.failed === "number" ? d.failed : 0,
          hasHtml: typeof d.html === "string" && (d.html as string).length > 0,
        };
      });

      res.json({ rows: result, total, limit, offset });
    } catch (error) {
      console.error("[Portal] Night reports list error:", error);
      res.status(500).json({ error: "Kunne ikke hente natt-rapporter" });
    }
  });

  // Mini-statistikk for sparkline-graf: status pr dag (Oslo-tid) siste 30
  // dager pr front. Brukes til å se mønstre som "ad_jobs feiler hver
  // mandag". Respekterer samme tilgangskontroll som listen.
  app.get("/api/admin/night-reports-stats", requireAdmin, async (req, res) => {
    try {
      const sessionFrontId = currentSessionFrontId(req);
      const requestedFrontId = typeof req.query.frontId === "string" ? req.query.frontId.trim() : "";
      const days = Math.min(Math.max(parseInt((req.query.days as string) ?? "30", 10) || 30, 1), 90);

      let scopedFrontId: string | null = null;
      if (sessionFrontId) {
        scopedFrontId = sessionFrontId;
      } else if (requestedFrontId) {
        scopedFrontId = requestedFrontId;
      }

      const sinceDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

      const cond = and(
        eq(automationRuns.kind, "daily_night_report"),
        scopedFrontId ? eq(automationRuns.frontId, scopedFrontId) : undefined,
        gte(automationRuns.startedAt, sinceDate),
      );

      const dayExpr = sql<string>`to_char(${automationRuns.startedAt} AT TIME ZONE 'Europe/Oslo', 'YYYY-MM-DD')`;

      const rows = await db
        .select({
          day: dayExpr,
          frontId: automationRuns.frontId,
          frontName: fronts.name,
          okCount: sql<number>`count(*) FILTER (WHERE ${automationRuns.status} = 'completed')::int`,
          failedCount: sql<number>`count(*) FILTER (WHERE ${automationRuns.status} = 'failed')::int`,
          runningCount: sql<number>`count(*) FILTER (WHERE ${automationRuns.status} = 'running')::int`,
          total: sql<number>`count(*)::int`,
        })
        .from(automationRuns)
        .leftJoin(fronts, eq(fronts.id, automationRuns.frontId))
        .where(cond)
        .groupBy(dayExpr, automationRuns.frontId, fronts.name)
        .orderBy(dayExpr);

      res.json({
        days,
        buckets: rows.map((r) => ({
          day: r.day,
          frontId: r.frontId,
          frontName: r.frontName ?? "(ukjent front)",
          ok: Number(r.okCount) || 0,
          failed: Number(r.failedCount) || 0,
          running: Number(r.runningCount) || 0,
          total: Number(r.total) || 0,
        })),
      });
    } catch (error) {
      console.error("[Portal] Night reports stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });

  // Hent én natt-rapport med full HTML for iframe-preview. Begrenset til
  // admin-front (samme tilgangslogikk som listen over).
  app.get("/api/admin/night-reports/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [row] = await db
        .select({
          id: automationRuns.id,
          kind: automationRuns.kind,
          frontId: automationRuns.frontId,
          status: automationRuns.status,
          errorMessage: automationRuns.errorMessage,
          details: automationRuns.details,
          startedAt: automationRuns.startedAt,
          finishedAt: automationRuns.finishedAt,
          frontName: fronts.name,
        })
        .from(automationRuns)
        .leftJoin(fronts, eq(fronts.id, automationRuns.frontId))
        .where(eq(automationRuns.id, id))
        .limit(1);

      if (!row || row.kind !== "daily_night_report") {
        return res.status(404).json({ error: "Natt-rapport ikke funnet" });
      }

      // Tilgangskontroll: partner-admin (med frontId) får bare se sin egen front.
      const sessionFrontId = currentSessionFrontId(req);
      if (sessionFrontId && row.frontId !== sessionFrontId) {
        return res.status(403).json({ error: "Ingen tilgang til denne rapporten" });
      }

      const d = (row.details ?? {}) as Record<string, unknown>;
      res.json({
        id: row.id,
        frontId: row.frontId,
        frontName: row.frontName ?? (typeof d.frontName === "string" ? d.frontName : null),
        status: row.status,
        errorMessage: row.errorMessage,
        startedAt: row.startedAt,
        finishedAt: row.finishedAt,
        osloDate: typeof d.osloDate === "string" ? d.osloDate : null,
        subject: typeof d.subject === "string" ? d.subject : null,
        html: typeof d.html === "string" ? d.html : "",
        isQuiet: d.isQuiet === true,
        articles: typeof d.articles === "number" ? d.articles : 0,
        adJobsTotal: typeof d.adJobsTotal === "number" ? d.adJobsTotal : 0,
        adJobsFailed: typeof d.adJobsFailed === "number" ? d.adJobsFailed : 0,
        flowRunsTotal: typeof d.flowRunsTotal === "number" ? d.flowRunsTotal : 0,
        flowRunsFailed: typeof d.flowRunsFailed === "number" ? d.flowRunsFailed : 0,
        hypotheses: typeof d.hypotheses === "number" ? d.hypotheses : 0,
        alerts: typeof d.alerts === "number" ? d.alerts : 0,
        designOverallPercent: typeof d.designOverallPercent === "number" ? d.designOverallPercent : null,
        designOwnPercent: typeof d.designOwnPercent === "number" ? d.designOwnPercent : null,
        designOwnTotal: typeof d.designOwnTotal === "number" ? d.designOwnTotal : 0,
        designOwnConfigured: typeof d.designOwnConfigured === "number" ? d.designOwnConfigured : 0,
        designTopMissing: Array.isArray(d.designTopMissing) ? d.designTopMissing : [],
        recipients: typeof d.recipients === "number" ? d.recipients : 0,
        sent: typeof d.sent === "number" ? d.sent : 0,
        failed: typeof d.failed === "number" ? d.failed : 0,
      });
    } catch (error) {
      console.error("[Portal] Night report detail error:", error);
      res.status(500).json({ error: "Kunne ikke hente natt-rapport" });
    }
  });

  // Hent fronter natt-rapporter finnes for — brukes til front-filter-
  // dropdown. Begrenset til fronter admin har tilgang til.
  app.get("/api/admin/night-reports-fronts", requireAdmin, async (req, res) => {
    try {
      const sessionFrontId = currentSessionFrontId(req);
      const cond = and(
        eq(automationRuns.kind, "daily_night_report"),
        sessionFrontId ? eq(automationRuns.frontId, sessionFrontId) : undefined,
      );
      const rows = await db
        .selectDistinct({
          frontId: automationRuns.frontId,
          frontName: fronts.name,
        })
        .from(automationRuns)
        .leftJoin(fronts, eq(fronts.id, automationRuns.frontId))
        .where(cond);
      const result = rows
        .filter((r) => r.frontId)
        .map((r) => ({ frontId: r.frontId as string, frontName: r.frontName ?? "(ukjent front)" }))
        .sort((a, b) => a.frontName.localeCompare(b.frontName, "nb"));
      res.json({ fronts: result });
    } catch (error) {
      console.error("[Portal] Night report fronts error:", error);
      res.status(500).json({ error: "Kunne ikke hente front-liste" });
    }
  });
}
