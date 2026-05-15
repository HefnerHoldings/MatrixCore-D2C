import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin, requireSuperAdmin, requireSection, requireEditPermission, requireDeletePermission, AUDIT_READ_PERMISSION } from "../auth";
import { logAdminAccess } from "../admin-audit";
import { publicLimiter, unsubscribeSchema } from "./shared";
import { db } from "../db";
import { users, pageSeo } from "@shared/schema";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { logger } from "../logger";
import { logAudit } from "../audit";
import { invalidateNewsletterCaches } from "../cache";
import { findProfileIdsByEmail, runRealtimeForProfileRemoval } from "../services/cdp/reverse-etl";
import { resolveSurvivor } from "../services/cdp/identity-resolver";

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

export function registerAdminUserRoutes(app: Express) {
  app.get("/api/admin/users", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const allUsers = await db.select({
        id: users.id,
        username: users.username,
        email: users.email,
        role: users.role,
        displayName: users.displayName,
        active: users.active,
        extraPermissions: users.extraPermissions,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      }).from(users).orderBy(users.createdAt);
      res.json(allUsers);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente brukere", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("Admin", "Create user error", { error: String(error) });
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
      const updates: Record<string, string | boolean | undefined> = {};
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
    } catch (error: unknown) {
      logger.error("Admin", "Update user error", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke slette bruker", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette bruker" });
    }
  });

  // Task #2288 — Superadmin kan dele ut/trekke tilbake ekstra permission-flagg
  // (foreløpig kun `audit:read`) per bruker. Skriver til `users.extra_permissions`
  // og logger til audit-loggen. Vanlige admins ser ikke endepunktet.
  const ALLOWED_EXTRA_PERMISSIONS = [AUDIT_READ_PERMISSION] as const;
  const updatePermissionsSchema = z.object({
    extraPermissions: z.array(z.enum(ALLOWED_EXTRA_PERMISSIONS)).max(16),
  });

  app.put("/api/admin/users/:id/permissions", requireSuperAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const parsed = updatePermissionsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const [targetUser] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!targetUser) {
        return res.status(404).json({ error: "Bruker ikke funnet" });
      }
      // Dedup + sortér for forutsigbar lagring og audit-diff.
      const next = Array.from(new Set(parsed.data.extraPermissions)).sort();
      const prev = Array.from(new Set(targetUser.extraPermissions ?? [])).sort();
      const [updated] = await db.update(users)
        .set({ extraPermissions: next })
        .where(eq(users.id, id))
        .returning({
          id: users.id,
          email: users.email,
          role: users.role,
          extraPermissions: users.extraPermissions,
        });
      logAudit(req, "update", "user_permissions", id, {
        email: targetUser.email,
        previous: prev,
        next,
      });
      res.json(updated);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke oppdatere permissions", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere permissions" });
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
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke endre passord", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke endre passord" });
    }
  });

  app.get("/api/seo", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const allSeo = await storage.getAllPageSeo();
      res.json(allSeo);
    } catch (error: unknown) {
      logger.error("Admin", "SEO fetch error", { error: String(error) });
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
    } catch (error: unknown) {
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
    } catch (error: unknown) {
      logger.error("Admin", "Could not get page content", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("Admin", "Could not get page content", { error: String(error) });
      res.status(500).json({ error: "Could not get page content" });
    }
  });

  app.get("/api/newsletter/subscribers", requireAdmin, requireSection("markedsforing"), async (_req, res) => {
    try {
      const subscribers = await storage.getNewsletterSubscribers({ limit: 500 });
      res.json(subscribers);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente abonnenter", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente abonnenter" });
    }
  });

  app.get("/api/newsletter/stats", requireAdmin, requireSection("markedsforing"), async (_req, res) => {
    try {
      const stats = await storage.getNewsletterStats();
      res.json(stats);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente statistikk", { error: String(error) });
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
          invalidateNewsletterCaches();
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
      invalidateNewsletterCaches();
      res.json({ success: true, subscriber });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke registrere abonnement", { error: String(error) });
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
      invalidateNewsletterCaches();

      // Task #2335 — push remove-event til realtime-destinasjoner for hver
      // unified profile som matcher denne e-posten, slik at Meta/Google/
      // Klaviyo m.fl. får beskjed selv om segmentet ikke rebygges.
      void (async () => {
        try {
          const profileIds = await findProfileIdsByEmail(email);
          for (const pid of profileIds) {
            const survivor = await resolveSurvivor(pid);
            const targetId = survivor?.id ?? pid;
            await runRealtimeForProfileRemoval(targetId, "newsletter_unsubscribed");
          }
        } catch (err) {
          logger.warn("Admin", "realtime unsubscribe dispatch failed", { error: String(err) });
        }
      })();

      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke avslutte abonnement", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke avslutte abonnement" });
    }
  });

  app.delete("/api/newsletter/subscribers/:id", requireAdmin, requireSection("markedsforing"), requireDeletePermission, async (req, res) => {
    try {
      await storage.deleteNewsletterSubscriber(req.params.id);
      invalidateNewsletterCaches();
      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke slette abonnent", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette abonnent" });
    }
  });

  // Task #332: bulk-eksport av nyhetsbrev-mottakere lekker PII for hele
  // basen. Heves til superadmin og rate-limites til 1 kall per 5 min per
  // session for å begrense skade ved kompromittert admin-konto.
  const newsletterExportTracker = new Map<string, number>();
  const NEWSLETTER_EXPORT_WINDOW_MS = 5 * 60 * 1000;
  app.get("/api/newsletter/export", requireSuperAdmin, (req, res, next) => {
    const key = req.session.userId || req.ip || "anon";
    const last = newsletterExportTracker.get(key) ?? 0;
    if (Date.now() - last < NEWSLETTER_EXPORT_WINDOW_MS) {
      const waitS = Math.ceil((NEWSLETTER_EXPORT_WINDOW_MS - (Date.now() - last)) / 1000);
      return res.status(429).json({
        error: `For mange eksporter. Prøv igjen om ${waitS}s.`,
      });
    }
    newsletterExportTracker.set(key, Date.now());
    next();
  }, async (req, res) => {
    try {
      const format = (req.query.format as string) || "csv";
      const statusFilter = (req.query.status as string) || "active";
      const subscribers = await storage.getNewsletterSubscribers(
        statusFilter === "all" ? {} : { status: statusFilter }
      );

      // Task #797 — bulk-eksport av PII er sensitivt selv når det er
      // tillatt. Logg vellykket eksport med format, status-filter og
      // antall rader for å oppdage uvanlig hyppige eller store dumps.
      void logAdminAccess(req, {
        outcome: "allowed",
        reason: "newsletter_bulk_export",
        endpoint: "/api/newsletter/export",
        resourceType: "newsletter_subscribers",
        details: {
          format,
          statusFilter,
          rowCount: subscribers.length,
        },
      });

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
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke eksportere abonnenter", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke eksportere abonnenter" });
    }
  });

  // Task #333 — slå opp ekte content-template fra `users` (forfatter) og
  // `page_seo` (SEO-mal for sti). Tidligere returnerte stubben `null` og
  // lot frontend tro at det fantes en mal. Nå svarer vi 404 hvis den
  // faktisk ikke finnes, og 200 med ekte data hvis den gjør.
  app.get("/api/admin/users/content-template", requireAdmin, async (req, res) => {
    try {
      const path = typeof req.query.path === "string" ? req.query.path.trim() : "";
      const authorId = typeof req.query.authorId === "string" ? req.query.authorId.trim() : "";

      if (!path) {
        return res.status(400).json({
          error: "path er påkrevd",
          code: "missing_path",
        });
      }

      const [seo] = await db.select().from(pageSeo).where(eq(pageSeo.path, path)).limit(1);

      let author = null;
      if (authorId) {
        const [u] = await db
          .select({ id: users.id, displayName: users.displayName, email: users.email, role: users.role })
          .from(users)
          .where(eq(users.id, authorId))
          .limit(1);
        if (u) author = u;
      }

      if (!seo && !author) {
        return res.status(404).json({
          error: "Ingen mal funnet",
          code: "template_not_found",
          path,
          authorId: authorId || null,
        });
      }

      res.json({
        path,
        template: seo
          ? {
              title: seo.title,
              metaTitle: seo.metaTitle,
              metaDescription: seo.metaDescription,
              keywords: seo.keywords,
              ogTitle: seo.ogTitle,
              ogDescription: seo.ogDescription,
              ogImage: seo.ogImage,
              canonicalUrl: seo.canonicalUrl,
              seoScore: seo.seoScore,
              lastAnalyzed: seo.lastAnalyzed,
            }
          : null,
        author,
      });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente content-template", { error: String(error) });
      res.status(500).json({
        error: "Kunne ikke hente content-template",
        details: String(error),
      });
    }
  });
}
