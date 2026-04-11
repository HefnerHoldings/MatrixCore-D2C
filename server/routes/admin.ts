import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin, requireSuperAdmin, requireSection, requireEditPermission, requireDeletePermission } from "../auth";
import { publicLimiter, unsubscribeSchema } from "./shared";
import { insertNewsletterSubscriberSchema, articles, orders, customers } from "@shared/schema";
import { db } from "../db";
import { users } from "@shared/schema";
import { eq, or, ilike } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { generateApiKey } from "../api-v1";
import { z } from "zod";
import { logger } from "../logger";
import { logAudit } from "../audit";
import multer from "multer";

const createUserSchema = z.object({
  email: z.string().email("Ugyldig e-postadresse"),
  password: z.string().min(6, "Passord må være minst 6 tegn"),
  displayName: z.string().max(100).optional(),
  role: z.enum(["admin", "editor", "marketer", "viewer"]).optional().default("admin"),
});

const updateUserSchema = z.object({
  displayName: z.string().max(100).optional(),
  role: z.enum(["admin", "editor", "marketer", "viewer", "superadmin"]).optional(),
  active: z.boolean().optional(),
  password: z.string().min(6, "Passord må være minst 6 tegn").optional(),
});

const createApiKeySchema = z.object({
  name: z.string().min(1, "Navn er påkrevd").max(200),
  permissions: z.array(z.string()).optional().default(["*"]),
  rateLimit: z.number().int().min(1).max(100000).optional().default(1000),
  expiresAt: z.string().nullable().optional().transform(v => v ? new Date(v) : null),
});

const updateApiKeySchema = z.object({
  name: z.string().min(1).max(200).optional(),
  permissions: z.array(z.string()).optional(),
  rateLimit: z.number().int().min(1).max(100000).optional(),
  isActive: z.boolean().optional(),
  expiresAt: z.string().nullable().optional().transform(v => v ? new Date(v) : null),
});

const createWebhookSchema = z.object({
  name: z.string().min(1, "Navn er påkrevd").max(200),
  url: z.string().url("Ugyldig URL"),
  events: z.array(z.string()).optional().default([]),
  isActive: z.boolean().optional().default(true),
});

const updateWebhookSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  url: z.string().url("Ugyldig URL").optional(),
  events: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
});

const createSiteSchema = z.object({
  name: z.string().min(1, "Navn er påkrevd").max(200),
  baseUrl: z.string().url("Ugyldig URL").min(1, "URL er påkrevd"),
  displayName: z.string().max(200).optional().nullable(),
  siteType: z.string().max(50).optional(),
  wooConsumerKey: z.string().optional().nullable(),
  wooConsumerSecret: z.string().optional().nullable(),
  themeColor: z.string().max(20).optional(),
  logoUrl: z.string().max(2000).optional().nullable(),
  stripeEnabled: z.boolean().optional(),
  stripePublishableKey: z.string().optional().nullable(),
  stripeSecretKey: z.string().optional().nullable(),
  stripeWebhookSecret: z.string().optional().nullable(),
  isActive: z.boolean().optional().default(true),
});

const updateSiteSchema = createSiteSchema.partial();

const seoUpsertSchema = z.object({
  path: z.string().min(1, "Sidebane er påkrevd").max(500),
  title: z.string().max(200).optional().nullable(),
  content: z.string().optional().nullable(),
  metaTitle: z.string().max(200).optional().nullable(),
  metaDescription: z.string().max(500).optional().nullable(),
  keywords: z.string().max(1000).optional().nullable(),
  canonicalUrl: z.string().max(2000).optional().nullable(),
  ogTitle: z.string().max(200).optional().nullable(),
  ogDescription: z.string().max(500).optional().nullable(),
  ogImage: z.string().max(2000).optional().nullable(),
  seoScore: z.number().int().min(0).max(100).optional().nullable(),
  issues: z.string().optional().nullable(),
}).passthrough();

const templateSchema = z.object({
  name: z.string().min(1, "Navn er påkrevd").max(200),
  description: z.string().max(1000).optional().nullable(),
  content: z.string().min(1, "Innhold er påkrevd"),
  category: z.string().max(100).optional().nullable(),
  tags: z.string().max(500).optional().nullable(),
});

export function registerAdminRoutes(app: Express) {
  // User management (superadmin only)
  app.get("/api/admin/users", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const allUsers = await db.select({
        id: users.id,
        username: users.username,
        email: users.email,
        role: users.role,
        displayName: users.displayName,
        active: users.active,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      }).from(users).orderBy(users.createdAt);
      res.json(allUsers);
    } catch (error) {
      console.error("Kunne ikke hente brukere:", error);
      res.status(500).json({ error: "Kunne ikke hente brukere" });
    }
  });

  app.post("/api/admin/users", requireSuperAdmin, async (req, res) => {
    try {
      const parsed = createUserSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { email, password, displayName, role } = parsed.data;
      const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (existing.length > 0) {
        return res.status(409).json({ error: "E-postadressen er allerede i bruk" });
      }
      const hashedPassword = await bcrypt.hash(password, 12);
      const [newUser] = await db.insert(users).values({
        username: email,
        email,
        password: hashedPassword,
        role: role || "admin",
        displayName: displayName || email.split("@")[0],
        active: true,
      }).returning({
        id: users.id,
        email: users.email,
        role: users.role,
        displayName: users.displayName,
        active: users.active,
        createdAt: users.createdAt,
      });
      logAudit(req, "create", "user", newUser.id, { email, role: role || "admin" });
      res.json(newUser);
    } catch (error) {
      console.error("Create user error:", error);
      res.status(500).json({ error: "Kunne ikke opprette bruker" });
    }
  });

  app.put("/api/admin/users/:id", requireSuperAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const parsed = updateUserSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { displayName, role, active, password } = parsed.data;
      const [targetUser] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!targetUser) {
        return res.status(404).json({ error: "Bruker ikke funnet" });
      }
      if (targetUser.role === "superadmin" && req.session.userId !== targetUser.id) {
        return res.status(403).json({ error: "Kan ikke redigere annen superadmin" });
      }
      const updates: Record<string, any> = {};
      if (displayName !== undefined) updates.displayName = displayName;
      if (role !== undefined && role !== "superadmin") updates.role = role;
      if (active !== undefined) updates.active = active;
      if (password) updates.password = await bcrypt.hash(password, 12);

      const [updated] = await db.update(users).set(updates).where(eq(users.id, id)).returning({
        id: users.id,
        email: users.email,
        role: users.role,
        displayName: users.displayName,
        active: users.active,
      });
      logAudit(req, "update", "user", id, { changes: Object.keys(updates) });
      res.json(updated);
    } catch (error) {
      console.error("Update user error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere bruker" });
    }
  });

  app.delete("/api/admin/users/:id", requireSuperAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [targetUser] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!targetUser) {
        return res.status(404).json({ error: "Bruker ikke funnet" });
      }
      if (targetUser.role === "superadmin") {
        return res.status(403).json({ error: "Kan ikke slette superadmin" });
      }
      await db.delete(users).where(eq(users.id, id));
      logAudit(req, "delete", "user", id, { email: targetUser.email });
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke slette bruker:", error);
      res.status(500).json({ error: "Kunne ikke slette bruker" });
    }
  });

  app.put("/api/admin/users/:id/password", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { currentPassword, newPassword } = req.body;
      if (req.session.userId !== id && req.session.role !== "superadmin") {
        return res.status(403).json({ error: "Du kan kun endre ditt eget passord" });
      }
      if (!newPassword || newPassword.length < 6) {
        return res.status(400).json({ error: "Passord må være minst 6 tegn" });
      }
      if (req.session.userId === id) {
        const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1);
        if (!user) return res.status(404).json({ error: "Bruker ikke funnet" });
        if (currentPassword) {
          const valid = await bcrypt.compare(currentPassword, user.password);
          if (!valid) return res.status(401).json({ error: "Nåværende passord er feil" });
        }
      }
      const hashedPassword = await bcrypt.hash(newPassword, 12);
      await db.update(users).set({ password: hashedPassword }).where(eq(users.id, id));
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke endre passord:", error);
      res.status(500).json({ error: "Kunne ikke endre passord" });
    }
  });

  // SEO settings
  app.get("/api/seo", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const allSeo = await storage.getAllPageSeo();
      res.json(allSeo);
    } catch (error) {
      console.error("SEO fetch error:", error);
      res.status(500).json({ error: "Could not get SEO data" });
    }
  });

  app.post("/api/seo", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const parsed = seoUpsertSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const seo = await storage.upsertPageSeo(parsed.data);
      res.json(seo);
    } catch (error) {
      logger.error("Admin", "SEO upsert error", { error: String(error) });
      res.status(500).json({ error: "Could not save SEO data" });
    }
  });

  app.get("/api/page-content/:path", async (req, res) => {
    try {
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
      const pagePath = "/" + req.params.path;
      const seo = await storage.getPageSeo(pagePath);
      if (!seo) {
        return res.json({ content: null, title: null });
      }
      res.json({ content: seo.content, title: seo.title });
    } catch (error) {
      console.error("Could not get page content:", error);
      res.status(500).json({ error: "Could not get page content" });
    }
  });

  app.get("/api/page-content", async (req, res) => {
    try {
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
      const pagePath = "/";
      const seo = await storage.getPageSeo(pagePath);
      if (!seo) {
        return res.json({ content: null, title: null });
      }
      res.json({ content: seo.content, title: seo.title });
    } catch (error) {
      console.error("Could not get page content:", error);
      res.status(500).json({ error: "Could not get page content" });
    }
  });

  // Newsletter
  app.get("/api/newsletter/subscribers", requireAdmin, requireSection("markedsforing"), async (_req, res) => {
    try {
      const subscribers = await storage.getNewsletterSubscribers({ limit: 500 });
      res.json(subscribers);
    } catch (error) {
      console.error("Kunne ikke hente abonnenter:", error);
      res.status(500).json({ error: "Kunne ikke hente abonnenter" });
    }
  });

  app.get("/api/newsletter/stats", requireAdmin, requireSection("markedsforing"), async (_req, res) => {
    try {
      const stats = await storage.getNewsletterStats();
      res.json(stats);
    } catch (error) {
      console.error("Kunne ikke hente statistikk:", error);
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });

  const newsletterSubscribeSchema = z.object({
    email: z.string().email("Ugyldig e-postadresse"),
    firstName: z.string().optional().nullable(),
    lastName: z.string().optional().nullable(),
    phone: z.string().optional().nullable(),
    gender: z.enum(["male", "female", "other", "prefer_not_to_say"]).optional().nullable(),
    ageGroup: z.enum(["18-24", "25-34", "35-44", "45-54", "55-64", "65+"]).optional().nullable(),
    interests: z.array(z.string()).optional(),
    source: z.string().optional().nullable(),
    utmSource: z.string().optional().nullable(),
    utmMedium: z.string().optional().nullable(),
    utmCampaign: z.string().optional().nullable(),
    consentGiven: z.literal(true, { errorMap: () => ({ message: "Du må godta vilkårene" }) }),
    consentText: z.string().min(1, "Samtykketekst er påkrevd"),
  });

  app.post("/api/newsletter/subscribe", publicLimiter, async (req, res) => {
    try {
      const parseResult = newsletterSubscribeSchema.safeParse(req.body);
      if (!parseResult.success) {
        const errorMessage = parseResult.error.errors[0]?.message || "Ugyldig data";
        return res.status(400).json({ error: errorMessage });
      }
      
      const { 
        email, 
        firstName, 
        lastName, 
        phone, 
        gender, 
        ageGroup, 
        interests, 
        source,
        utmSource,
        utmMedium,
        utmCampaign,
        consentText
      } = parseResult.data;
      
      const existing = await storage.getNewsletterSubscriberByEmail(email);
      if (existing) {
        if (existing.status === 'unsubscribed') {
          const updated = await storage.updateNewsletterSubscriber(existing.id, {
            status: 'active',
            firstName: firstName || existing.firstName,
            lastName: lastName || existing.lastName,
            phone: phone || existing.phone,
            gender: gender || existing.gender,
            ageGroup: ageGroup || existing.ageGroup,
            interests: interests ? JSON.stringify(interests) : existing.interests,
            consentGiven: true,
            consentText,
            consentTimestamp: new Date(),
          });
          return res.json({ success: true, subscriber: updated, resubscribed: true });
        }
        return res.json({ success: true, subscriber: existing, alreadySubscribed: true });
      }
      
      const subscriber = await storage.createNewsletterSubscriber({
        email,
        firstName: firstName || null,
        lastName: lastName || null,
        phone: phone || null,
        gender: gender || null,
        ageGroup: ageGroup || null,
        interests: interests ? JSON.stringify(interests) : null,
        source: source || 'footer',
        utmSource: utmSource || null,
        utmMedium: utmMedium || null,
        utmCampaign: utmCampaign || null,
        consentGiven: true,
        consentText,
        consentTimestamp: new Date(),
        status: 'active',
      });
      res.json({ success: true, subscriber });
    } catch (error) {
      console.error("Kunne ikke registrere abonnement:", error);
      res.status(500).json({ error: "Kunne ikke registrere abonnement" });
    }
  });

  app.post("/api/newsletter/unsubscribe", publicLimiter, async (req, res) => {
    try {
      const parsed = unsubscribeSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig e-postadresse" });
      const { email } = parsed.data;
      
      const existing = await storage.getNewsletterSubscriberByEmail(email);
      if (!existing) {
        return res.status(404).json({ error: "Abonnent ikke funnet" });
      }
      
      await storage.updateNewsletterSubscriber(existing.id, {
        status: 'unsubscribed',
      });
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke avslutte abonnement:", error);
      res.status(500).json({ error: "Kunne ikke avslutte abonnement" });
    }
  });

  app.delete("/api/newsletter/subscribers/:id", requireAdmin, requireSection("markedsforing"), requireDeletePermission, async (req, res) => {
    try {
      await storage.deleteNewsletterSubscriber(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke slette abonnent:", error);
      res.status(500).json({ error: "Kunne ikke slette abonnent" });
    }
  });

  app.get("/api/newsletter/export", requireAdmin, requireSection("markedsforing"), async (req, res) => {
    try {
      const format = (req.query.format as string) || "csv";
      const statusFilter = (req.query.status as string) || "active";
      const subscribers = await storage.getNewsletterSubscribers(
        statusFilter === "all" ? {} : { status: statusFilter }
      );

      const rows = subscribers.map(s => ({
        email: s.email,
        firstName: s.firstName || "",
        lastName: s.lastName || "",
        phone: s.phone || "",
        gender: s.gender || "",
        ageGroup: s.ageGroup || "",
        interests: s.interests || "",
        source: s.source || "",
        status: s.status || "active",
        createdAt: s.createdAt.toISOString(),
      }));

      if (format === "json") {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Content-Disposition", "attachment; filename=newsletter-subscribers.json");
        return res.json(rows);
      }

      if (format === "text") {
        const lines = rows.map(r =>
          `${r.email}\t${r.firstName} ${r.lastName}\t${r.source}\t${r.status}\t${r.createdAt.split("T")[0]}`
        );
        const header = "E-post\tNavn\tKilde\tStatus\tRegistrert";
        const text = [header, ...lines].join("\n");
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Content-Disposition", "attachment; filename=newsletter-subscribers.txt");
        return res.send(text);
      }

      if (format === "xlsx") {
        const XLSX = await import("xlsx");
        const xlsSanitize = (val: string) => /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
        const wsData = [
          ["E-post", "Fornavn", "Etternavn", "Telefon", "Kjønn", "Aldersgruppe", "Interesser", "Kilde", "Status", "Registrert"],
          ...rows.map(r => [r.email, r.firstName, r.lastName, r.phone, r.gender, r.ageGroup, r.interests, r.source, r.status, r.createdAt.split("T")[0]].map(xlsSanitize))
        ];
        const ws = XLSX.utils.aoa_to_sheet(wsData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Abonnenter");
        const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", "attachment; filename=newsletter-subscribers.xlsx");
        return res.send(buf);
      }

      const sanitize = (val: string) => {
        if (/^[=+\-@\t\r]/.test(val)) return `'${val}`;
        return val;
      };
      const csvEscape = (val: string) => {
        const safe = sanitize(val);
        if (safe.includes(",") || safe.includes('"') || safe.includes("\n")) {
          return `"${safe.replace(/"/g, '""')}"`;
        }
        return safe;
      };
      const csv = [
        "email,first_name,last_name,phone,gender,age_group,interests,source,status,created_at",
        ...rows.map(r =>
          [r.email, r.firstName, r.lastName, r.phone, r.gender, r.ageGroup, r.interests, r.source, r.status, r.createdAt].map(csvEscape).join(",")
        )
      ].join("\n");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", "attachment; filename=newsletter-subscribers.csv");
      res.send(csv);
    } catch (error) {
      console.error("Kunne ikke eksportere abonnenter:", error);
      res.status(500).json({ error: "Kunne ikke eksportere abonnenter" });
    }
  });

  // Article Templates
  app.get("/api/templates", requireAdmin, requireSection("innhold"), async (_req, res) => {
    try {
      const templates = await storage.getArticleTemplates();
      res.json(templates);
    } catch (error) {
      console.error("Kunne ikke hente maler:", error);
      res.status(500).json({ error: "Kunne ikke hente maler" });
    }
  });

  app.get("/api/templates/:id", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const template = await storage.getArticleTemplateById(req.params.id);
      if (!template) {
        return res.status(404).json({ error: "Mal ikke funnet" });
      }
      res.json(template);
    } catch (error) {
      console.error("Kunne ikke hente mal:", error);
      res.status(500).json({ error: "Kunne ikke hente mal" });
    }
  });

  app.post("/api/templates", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const parsed = templateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const template = await storage.createArticleTemplate(parsed.data);
      res.json(template);
    } catch (error) {
      logger.error("Admin", "Kunne ikke opprette mal", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette mal" });
    }
  });

  app.put("/api/templates/:id", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const parsed = templateSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const template = await storage.updateArticleTemplate(req.params.id, parsed.data);
      if (!template) {
        return res.status(404).json({ error: "Mal ikke funnet" });
      }
      res.json(template);
    } catch (error) {
      logger.error("Admin", "Kunne ikke oppdatere mal", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere mal" });
    }
  });

  app.delete("/api/templates/:id", requireAdmin, requireSection("innhold"), requireDeletePermission, async (req, res) => {
    try {
      await storage.deleteArticleTemplate(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke slette mal:", error);
      res.status(500).json({ error: "Kunne ikke slette mal" });
    }
  });

  app.post("/api/templates/:id/use", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const template = await storage.getArticleTemplateById(req.params.id);
      if (!template) {
        return res.status(404).json({ error: "Mal ikke funnet" });
      }
      await storage.incrementTemplateUsage(req.params.id);
      res.json({ content: template.content });
    } catch (error) {
      console.error("Kunne ikke bruke mal:", error);
      res.status(500).json({ error: "Kunne ikke bruke mal" });
    }
  });

  // ============================================
  // ADMIN: API KEYS MANAGEMENT
  // ============================================

  app.get("/api/admin/api-keys", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const keys = await storage.getApiKeys();
      const safeKeys = keys.map(k => ({
        id: k.id,
        name: k.name,
        keyPrefix: k.keyPrefix,
        permissions: k.permissions,
        rateLimit: k.rateLimit,
        isActive: k.isActive,
        lastUsedAt: k.lastUsedAt,
        expiresAt: k.expiresAt,
        createdAt: k.createdAt,
      }));
      res.json(safeKeys);
    } catch (error) {
      console.error("Kunne ikke hente API-nøkler:", error);
      res.status(500).json({ error: "Kunne ikke hente API-nøkler" });
    }
  });

  app.post("/api/admin/api-keys", requireAdmin, requireSection("system"), requireEditPermission, async (req, res) => {
    try {
      const parsed = createApiKeySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { key, prefix, hash } = generateApiKey();
      const apiKeyRecord = await storage.createApiKey({
        name: parsed.data.name,
        keyHash: hash,
        keyPrefix: prefix,
        permissions: parsed.data.permissions,
        rateLimit: parsed.data.rateLimit,
        isActive: true,
        expiresAt: parsed.data.expiresAt || null,
      });
      res.status(201).json({ 
        ...apiKeyRecord,
        key,
        message: 'Lagre denne API-nøkkelen - den vises ikke igjen'
      });
    } catch (error) {
      logger.error("Admin", "Kunne ikke opprette API-nøkkel", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette API-nøkkel" });
    }
  });

  app.put("/api/admin/api-keys/:id", requireAdmin, requireSection("system"), requireEditPermission, async (req, res) => {
    try {
      const parsed = updateApiKeySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const apiKeyRecord = await storage.updateApiKey(req.params.id, {
        name: parsed.data.name,
        permissions: parsed.data.permissions,
        rateLimit: parsed.data.rateLimit,
        isActive: parsed.data.isActive,
        expiresAt: parsed.data.expiresAt,
      });
      if (!apiKeyRecord) {
        return res.status(404).json({ error: "API-nøkkel ikke funnet" });
      }
      res.json(apiKeyRecord);
    } catch (error) {
      logger.error("Admin", "Kunne ikke oppdatere API-nøkkel", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere API-nøkkel" });
    }
  });

  app.delete("/api/admin/api-keys/:id", requireAdmin, requireSection("system"), requireDeletePermission, async (req, res) => {
    try {
      await storage.deleteApiKey(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke slette API-nøkkel:", error);
      res.status(500).json({ error: "Kunne ikke slette API-nøkkel" });
    }
  });

  // ============================================
  // ADMIN: WEBHOOKS MANAGEMENT
  // ============================================

  app.get("/api/admin/webhooks", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const webhooks = await storage.getWebhooks();
      const safeWebhooks = webhooks.map(w => ({
        ...w,
        secret: '••••••••',
      }));
      res.json(safeWebhooks);
    } catch (error) {
      console.error("Kunne ikke hente webhooks:", error);
      res.status(500).json({ error: "Kunne ikke hente webhooks" });
    }
  });

  app.post("/api/admin/webhooks", requireAdmin, requireSection("system"), requireEditPermission, async (req, res) => {
    try {
      const parsed = createWebhookSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { randomBytes } = await import('crypto');
      const secret = randomBytes(32).toString('hex');
      const webhook = await storage.createWebhook({ ...parsed.data, secret });
      res.status(201).json(webhook);
    } catch (error) {
      logger.error("Admin", "Kunne ikke opprette webhook", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette webhook" });
    }
  });

  app.put("/api/admin/webhooks/:id", requireAdmin, requireSection("system"), requireEditPermission, async (req, res) => {
    try {
      const parsed = updateWebhookSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const webhook = await storage.updateWebhook(req.params.id, parsed.data);
      if (!webhook) {
        return res.status(404).json({ error: "Webhook ikke funnet" });
      }
      res.json({ ...webhook, secret: '••••••••' });
    } catch (error) {
      logger.error("Admin", "Kunne ikke oppdatere webhook", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere webhook" });
    }
  });

  app.delete("/api/admin/webhooks/:id", requireAdmin, requireSection("system"), requireDeletePermission, async (req, res) => {
    try {
      await storage.deleteWebhook(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke slette webhook:", error);
      res.status(500).json({ error: "Kunne ikke slette webhook" });
    }
  });

  app.get("/api/admin/webhooks/:id/deliveries", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const deliveries = await storage.getWebhookDeliveries(req.params.id, 50);
      res.json(deliveries);
    } catch (error) {
      console.error("Kunne ikke hente leveranser:", error);
      res.status(500).json({ error: "Kunne ikke hente leveranser" });
    }
  });

  // ============================================
  // ADMIN: SITES MANAGEMENT
  // ============================================

  app.get("/api/admin/sites", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const allSites = await storage.getSites();
      const safeSites = allSites.map(site => ({
        ...site,
        wooConsumerSecret: site.wooConsumerSecret ? '••••••••' : null,
        stripeSecretKey: site.stripeSecretKey ? '••••••••' : null,
        stripeWebhookSecret: site.stripeWebhookSecret ? '••••••••' : null,
      }));
      res.json(safeSites);
    } catch (error) {
      console.error("Kunne ikke hente sider:", error);
      res.status(500).json({ error: "Kunne ikke hente sider" });
    }
  });

  app.get("/api/admin/sites/:id", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const site = await storage.getSiteById(req.params.id);
      if (!site) {
        return res.status(404).json({ error: "Side ikke funnet" });
      }
      const safeSite = {
        ...site,
        wooConsumerSecret: site.wooConsumerSecret ? '••••••••' : null,
        stripeSecretKey: site.stripeSecretKey ? '••••••••' : null,
        stripeWebhookSecret: site.stripeWebhookSecret ? '••••••••' : null,
      };
      res.json(safeSite);
    } catch (error) {
      console.error("Kunne ikke hente side:", error);
      res.status(500).json({ error: "Kunne ikke hente side" });
    }
  });

  app.post("/api/admin/sites", requireAdmin, requireSection("system"), requireEditPermission, async (req, res) => {
    try {
      const parsed = createSiteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const site = await storage.createSite(parsed.data);
      res.status(201).json(site);
    } catch (error) {
      logger.error("Admin", "Kunne ikke opprette side", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette side" });
    }
  });

  app.put("/api/admin/sites/:id", requireAdmin, requireSection("system"), requireEditPermission, async (req, res) => {
    try {
      const parsed = updateSiteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const site = await storage.updateSite(req.params.id, parsed.data);
      if (!site) {
        return res.status(404).json({ error: "Side ikke funnet" });
      }
      res.json(site);
    } catch (error) {
      logger.error("Admin", "Kunne ikke oppdatere side", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere side" });
    }
  });

  app.delete("/api/admin/sites/:id", requireAdmin, requireSection("system"), requireDeletePermission, async (req, res) => {
    try {
      await storage.deleteSite(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke slette side:", error);
      res.status(500).json({ error: "Kunne ikke slette side" });
    }
  });

  // ============================================
  // ADMIN: JOB QUEUE
  // ============================================

  app.get("/api/admin/jobs", requireAdmin, async (_req, res) => {
    try {
      const { jobQueue } = await import("../job-queue");
      const jobs = jobQueue.getAllJobs();
      res.json(jobs);
    } catch (error) {
      console.error("Kunne ikke hente jobber:", error);
      res.status(500).json({ error: "Kunne ikke hente jobber" });
    }
  });

  app.get("/api/admin/jobs/:id", requireAdmin, async (req, res) => {
    try {
      const { jobQueue } = await import("../job-queue");
      const job = jobQueue.getJob(req.params.id);
      if (!job) {
        return res.status(404).json({ error: "Jobb ikke funnet" });
      }
      res.json(job);
    } catch (error) {
      console.error("Kunne ikke hente jobb:", error);
      res.status(500).json({ error: "Kunne ikke hente jobb" });
    }
  });

  app.post("/api/admin/jobs/:id/cancel", requireAdmin, async (req, res) => {
    try {
      const { jobQueue } = await import("../job-queue");
      const cancelled = jobQueue.cancelJob(req.params.id);
      if (!cancelled) {
        return res.status(400).json({ error: "Jobben kan ikke avbrytes (allerede fullført eller feilet)" });
      }
      logAudit(req, "cancel", "job", req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke avbryte jobb:", error);
      res.status(500).json({ error: "Kunne ikke avbryte jobb" });
    }
  });

  app.post("/api/admin/jobs/:id/retry", requireAdmin, async (req, res) => {
    try {
      const { jobQueue } = await import("../job-queue");
      const newJob = jobQueue.retryJob(req.params.id);
      if (!newJob) {
        return res.status(400).json({ error: "Bare feilede jobber kan kjøres på nytt" });
      }
      logAudit(req, "retry", "job", req.params.id);
      res.json(newJob);
    } catch (error) {
      console.error("Kunne ikke kjøre jobb på nytt:", error);
      res.status(500).json({ error: "Kunne ikke kjøre jobb på nytt" });
    }
  });

  // ============================================
  // ADMIN: AUDIT LOGS
  // ============================================

  app.get("/api/admin/audit-logs", requireAdmin, async (req, res) => {
    try {
      const { action, entityType, adminUser, startDate, endDate, limit, offset } = req.query;
      const options: Record<string, unknown> = {};
      if (action && typeof action === "string") options.action = action;
      if (entityType && typeof entityType === "string") options.entityType = entityType;
      if (adminUser && typeof adminUser === "string") options.adminUser = adminUser;
      if (startDate && typeof startDate === "string") options.startDate = new Date(startDate);
      if (endDate && typeof endDate === "string") options.endDate = new Date(endDate);
      if (limit) options.limit = Math.min(parseInt(limit as string, 10) || 50, 200);
      if (offset) options.offset = parseInt(offset as string, 10) || 0;

      const [logs, total] = await Promise.all([
        storage.getAuditLogs(options as any),
        storage.getAuditLogCount(options as any),
      ]);
      res.json({ logs, total });
    } catch (error) {
      console.error("Kunne ikke hente audit-logg:", error);
      res.status(500).json({ error: "Kunne ikke hente audit-logg" });
    }
  });

  // ============================================
  // ADMIN: SITE SETTINGS
  // ============================================

  const settingsUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (file.mimetype.startsWith("image/")) cb(null, true);
      else cb(new Error("Bare bildefiler er tillatt"));
    },
  });

  app.post("/api/admin/site-settings/upload", requireAdmin, requireSection("system"), requireEditPermission, settingsUpload.single("file"), async (req, res) => {
    try {
      const file = (req as any).file;
      if (!file) return res.status(400).json({ error: "Ingen fil mottatt" });

      const { objectStorageClient: osc } = await import("../replit_integrations/object_storage/objectStorage");
      const publicPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
      const firstPath = publicPaths.split(",")[0]?.trim();
      if (!firstPath) return res.status(500).json({ error: "Object storage ikke konfigurert" });

      const parts = firstPath.replace(/^\//, "").split("/");
      const bucketName = parts[0];
      const prefix = parts.slice(1).join("/");

      const ext = file.originalname.split(".").pop() || "png";
      const filename = `site-settings-${Date.now()}.${ext}`;
      const objectName = `${prefix}/site-settings/${filename}`;
      const bucket = osc.bucket(bucketName);
      const obj = bucket.file(objectName);
      await obj.save(file.buffer, {
        contentType: file.mimetype,
        metadata: { cacheControl: "public, max-age=31536000" },
      });

      const imageUrl = `/public/site-settings/${filename}`;
      res.json({ imageUrl });
    } catch (error) {
      logger.error("Admin", "Kunne ikke laste opp fil", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke laste opp fil" });
    }
  });

  app.get("/api/admin/site-settings", requireAdmin, requireSection("system"), async (_req, res) => {
    try {
      const settings = await storage.getSiteSettings();
      res.json(settings);
    } catch (error) {
      console.error("Kunne ikke hente nettstedsinnstillinger:", error);
      res.status(500).json({ error: "Kunne ikke hente nettstedsinnstillinger" });
    }
  });

  app.put("/api/admin/site-settings", requireAdmin, requireSection("system"), requireEditPermission, async (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== "object") {
        return res.status(400).json({ error: "Ugyldig data" });
      }
      const allowedKeys = [
        "siteName", "tagline", "companyName", "logoUrl",
        "contactEmail", "contactPhone", "contactAddress", "contactZipCode", "contactCity",
        "socialFacebook", "socialInstagram", "socialTiktok", "socialYoutube",
        "seoDefaultTitle", "seoDefaultDescription", "seoDefaultKeywords", "seoOgImage",
      ];
      const settings: Record<string, string | null> = {};
      for (const key of allowedKeys) {
        if (key in body) {
          settings[key] = body[key] === "" ? null : body[key];
        }
      }
      await storage.upsertSiteSettings(settings);
      logAudit(req, "update", "site_settings", null, { keys: Object.keys(settings) });
      const updated = await storage.getSiteSettings();
      res.json(updated);
    } catch (error) {
      logger.error("Admin", "Kunne ikke lagre nettstedsinnstillinger", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre nettstedsinnstillinger" });
    }
  });

  app.get("/api/site-settings", async (_req, res) => {
    try {
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
      const settings = await storage.getSiteSettings();
      res.json(settings);
    } catch (error) {
      console.error("Kunne ikke hente nettstedsinnstillinger:", error);
      res.status(500).json({ error: "Kunne ikke hente nettstedsinnstillinger" });
    }
  });

  app.get("/api/admin/search", requireAdmin, async (req, res) => {
    try {
      const q = (req.query.q as string || "").trim();
      if (!q || q.length < 2) {
        return res.json({ orders: [], articles: [], customers: [] });
      }
      const pattern = `%${q}%`;

      const [orderResults, articleResults, customerResults] = await Promise.all([
        db.select({
          id: orders.id,
          wooOrderId: orders.wooOrderId,
          firstName: orders.firstName,
          lastName: orders.lastName,
          email: orders.email,
          phone: orders.phone,
          orderValue: orders.orderValue,
          status: orders.status,
          createdAt: orders.createdAt,
        }).from(orders).where(
          or(
            ilike(orders.phone, pattern),
            ilike(orders.email, pattern),
            ilike(orders.id, pattern),
            ilike(orders.firstName, pattern),
            ilike(orders.lastName, pattern),
          )
        ).limit(5),

        db.select({
          id: articles.id,
          title: articles.title,
          slug: articles.slug,
          status: articles.status,
          publishedAt: articles.publishedAt,
        }).from(articles).where(
          or(
            ilike(articles.title, pattern),
            ilike(articles.slug, pattern),
          )
        ).limit(5),

        db.select({
          id: customers.id,
          phone: customers.phone,
          email: customers.email,
          firstName: customers.firstName,
          lastName: customers.lastName,
          totalOrders: customers.totalOrders,
          totalRevenue: customers.totalRevenue,
        }).from(customers).where(
          or(
            ilike(customers.phone, pattern),
            ilike(customers.email, pattern),
            ilike(customers.firstName, pattern),
            ilike(customers.lastName, pattern),
          )
        ).limit(5),
      ]);

      res.json({
        orders: orderResults,
        articles: articleResults,
        customers: customerResults,
      });
    } catch (error) {
      console.error("Admin search error:", error);
      res.status(500).json({ error: "Søk feilet" });
    }
  });
}
