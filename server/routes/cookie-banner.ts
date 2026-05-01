// CMP-redaktør + offentlig consent-API — Task #449.
//
// Admin-endepunkt under /api/admin/cookie-banner lar redaktør definere
// kategorier, scripts og banner-tekst per front. Hver lagring bumper
// `version` slik at consent_log kan referere til hvilken banner-versjon
// kunden faktisk så.
//
// Offentlige endepunkt:
//   GET  /api/cookie-banner          — Aktiv config for default front
//                                      (eller ?frontId=X for spesifikk).
//   POST /api/consent                — Logg samtykke (innlogget eller
//                                      anonym via visitorHash).

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { cookieBannerConfig, consentLog } from "@shared/schema";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { recordConsent } from "../services/consent-log";
import crypto from "crypto";

const TAG = "CookieBanner";

const DEFAULT_PURPOSES = [
  {
    key: "necessary",
    name: "Nødvendige",
    description: "Disse må være på for at nettstedet skal fungere (innlogging, handlekurv, sikkerhet).",
    required: true,
    defaultOn: true,
    scriptTags: [],
  },
  {
    key: "functional",
    name: "Funksjonelle",
    description: "Husker valgene dine (språk, region) og forbedrer brukeropplevelsen.",
    required: false,
    defaultOn: false,
    scriptTags: [],
  },
  {
    key: "analytics",
    name: "Analyse",
    description: "Lar oss måle hvordan nettstedet brukes så vi kan forbedre det.",
    required: false,
    defaultOn: false,
    scriptTags: [],
  },
  {
    key: "marketing",
    name: "Markedsføring",
    description: "Brukes for å vise annonser som er relevante for deg.",
    required: false,
    defaultOn: false,
    scriptTags: [],
  },
];

export function registerCookieBannerRoutes(app: Express): void {
  // -------------------- ADMIN --------------------

  // GET /api/admin/cookie-banner — list configs (én per front + global default).
  app.get("/api/admin/cookie-banner", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const rows = await db.select().from(cookieBannerConfig).orderBy(desc(cookieBannerConfig.updatedAt));
      res.json({ configs: rows });
    } catch (err) {
      logger.error(TAG, "list failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // GET /api/admin/cookie-banner/:id — full detalj.
  app.get("/api/admin/cookie-banner/:id", requireAdmin, async (req, res) => {
    try {
      const [row] = await db.select().from(cookieBannerConfig).where(eq(cookieBannerConfig.id, req.params.id)).limit(1);
      if (!row) { res.status(404).json({ error: "not found" }); return; }
      res.json({ config: row });
    } catch (err) {
      logger.error(TAG, "detail failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  const upsertSchema = z.object({
    frontId: z.string().nullable().optional(),
    title: z.string().min(1).max(200),
    bodyMd: z.string().max(10000),
    acceptAllLabel: z.string().min(1).max(100),
    rejectAllLabel: z.string().min(1).max(100),
    savePreferencesLabel: z.string().min(1).max(100),
    preferencesLabel: z.string().min(1).max(100),
    placement: z.enum(["bottom", "modal", "corner"]),
    privacyPolicyUrl: z.string().max(500).nullable().optional(),
    isActive: z.boolean(),
    purposes: z.array(z.object({
      key: z.string().min(1).max(50),
      name: z.string().min(1).max(100),
      description: z.string().max(2000),
      required: z.boolean(),
      defaultOn: z.boolean(),
      scriptTags: z.array(z.string().max(2000)).default([]),
    })).min(1),
    updatedBy: z.string().max(100).optional(),
  });

  // POST /api/admin/cookie-banner — opprett ny config (typisk for ny front).
  app.post("/api/admin/cookie-banner", requireAdmin, async (req, res) => {
    try {
      const parsed = upsertSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig request", details: parsed.error.format() });
        return;
      }
      const [created] = await db.insert(cookieBannerConfig).values({
        ...parsed.data,
        frontId: parsed.data.frontId ?? null,
        privacyPolicyUrl: parsed.data.privacyPolicyUrl ?? null,
        version: 1,
      }).returning();
      res.json({ config: created });
    } catch (err) {
      logger.error(TAG, "create failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // PUT /api/admin/cookie-banner/:id — oppdater (bumper version).
  app.put("/api/admin/cookie-banner/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = upsertSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig request", details: parsed.error.format() });
        return;
      }
      const [existing] = await db.select().from(cookieBannerConfig).where(eq(cookieBannerConfig.id, req.params.id)).limit(1);
      if (!existing) { res.status(404).json({ error: "not found" }); return; }
      const [updated] = await db.update(cookieBannerConfig).set({
        ...parsed.data,
        frontId: parsed.data.frontId ?? null,
        privacyPolicyUrl: parsed.data.privacyPolicyUrl ?? null,
        version: existing.version + 1,
        updatedAt: new Date(),
      }).where(eq(cookieBannerConfig.id, req.params.id)).returning();
      res.json({ config: updated });
    } catch (err) {
      logger.error(TAG, "update failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // GET /api/admin/cookie-banner/:id/consents — historikk for samtykke-loggen.
  //
  // Task #588 — admin-rapporter får et "kun gjeldende"-filter slik at
  // dedupert visning er ett klikk unna. Defaulter til `currentOnly=true`
  // (rapport-bruk), men passer `currentOnly=false` returnerer hele audit-
  // historikken (GDPR / sporbarhet). Støtter også per-front og per-kunde
  // filter slik at samme endepunkt kan brukes fra både CMP-redaktøren og
  // kunde-detalj-skjermer.
  app.get("/api/admin/cookie-banner/:id/consents", requireAdmin, async (req, res) => {
    try {
      const limit = Math.min(parseInt((req.query.limit as string) ?? "100", 10), 500);
      const currentOnly = (req.query.currentOnly as string | undefined)?.toLowerCase() !== "false";
      const frontId = typeof req.query.frontId === "string" && req.query.frontId.length > 0
        ? req.query.frontId
        : undefined;
      const customerId = typeof req.query.customerId === "string" && req.query.customerId.length > 0
        ? req.query.customerId
        : undefined;

      const conds = [] as ReturnType<typeof eq>[];
      if (currentOnly) conds.push(eq(consentLog.isCurrent, true));
      if (frontId) conds.push(eq(consentLog.frontId, frontId));
      if (customerId) conds.push(eq(consentLog.customerId, customerId));

      const rows = await db.select().from(consentLog)
        .where(conds.length > 0 ? and(...conds) : undefined)
        .orderBy(desc(consentLog.createdAt))
        .limit(limit);
      res.json({ consents: rows, filters: { currentOnly, frontId: frontId ?? null, customerId: customerId ?? null } });
    } catch (err) {
      logger.error(TAG, "consents list failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // -------------------- PUBLIC --------------------

  // GET /api/cookie-banner — aktiv config for front (eller default).
  app.get("/api/cookie-banner", async (req: Request, res: Response) => {
    try {
      const frontId = req.query.frontId as string | undefined;
      // Forsøk front-spesifikk først, fall tilbake til global (frontId = NULL).
      let row;
      if (frontId) {
        [row] = await db.select().from(cookieBannerConfig)
          .where(and(eq(cookieBannerConfig.frontId, frontId), eq(cookieBannerConfig.isActive, true)))
          .orderBy(desc(cookieBannerConfig.updatedAt)).limit(1);
      }
      if (!row) {
        [row] = await db.select().from(cookieBannerConfig)
          .where(and(isNull(cookieBannerConfig.frontId), eq(cookieBannerConfig.isActive, true)))
          .orderBy(desc(cookieBannerConfig.updatedAt)).limit(1);
      }
      // Fallback til hardkodet default hvis ingen config finnes ennå.
      if (!row) {
        return res.json({
          version: 0,
          title: "Vi bruker informasjonskapsler",
          bodyMd: "Vi bruker cookies for å forbedre opplevelsen din. Du kan endre valgene dine når som helst.",
          acceptAllLabel: "Godta alle",
          rejectAllLabel: "Avvis alle",
          savePreferencesLabel: "Lagre valg",
          preferencesLabel: "Innstillinger",
          placement: "bottom",
          privacyPolicyUrl: "/integritetspolicy",
          purposes: DEFAULT_PURPOSES,
        });
      }
      // Eksponér script-URLs slik at storefront-loaderen kan injisere dem
      // når kategori er aktivert. Vi tillater kun http(s)-URLs (ingen
      // inline-JS / data-URI / javascript: scheme) for å begrense XSS-risk.
      // Loaderen i fronten skal selv plukke fra denne whitelisten.
      const isSafeScriptUrl = (s: unknown): s is string => {
        if (typeof s !== "string") return false;
        try {
          const u = new URL(s);
          return u.protocol === "https:" || u.protocol === "http:";
        } catch { return false; }
      };
      const purposes = (row.purposes as Array<Record<string, unknown>> | null ?? DEFAULT_PURPOSES).map((p) => ({
        key: p.key,
        name: p.name,
        description: p.description,
        required: p.required,
        defaultOn: p.defaultOn,
        scriptTags: Array.isArray((p as { scriptTags?: unknown }).scriptTags)
          ? ((p as { scriptTags: unknown[] }).scriptTags).filter(isSafeScriptUrl)
          : [],
      }));
      res.json({
        version: row.version,
        title: row.title,
        bodyMd: row.bodyMd,
        acceptAllLabel: row.acceptAllLabel,
        rejectAllLabel: row.rejectAllLabel,
        savePreferencesLabel: row.savePreferencesLabel,
        preferencesLabel: row.preferencesLabel,
        placement: row.placement,
        privacyPolicyUrl: row.privacyPolicyUrl,
        purposes,
      });
    } catch (err) {
      logger.error(TAG, "public banner fetch failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // POST /api/consent — logg samtykke (anonymt eller for innlogget kunde).
  const consentSchema = z.object({
    purposes: z.record(z.string(), z.boolean()),
    bannerVersion: z.number().int().nullable().optional(),
    frontId: z.string().nullable().optional(),
    source: z.enum(["banner", "preferences_modal", "admin_override", "api"]).default("banner"),
  });
  app.post("/api/consent", async (req: Request, res: Response) => {
    try {
      const parsed = consentSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig samtykke" });
        return;
      }
      const customerId = (req as Request & { session?: { customerId?: string } }).session?.customerId ?? null;
      const ua = req.headers["user-agent"]?.slice(0, 1000) ?? null;
      const ipRaw = (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim()
        || req.ip || req.socket.remoteAddress || "";
      // Anonymiser IP til /24 for personvern (kun til audit, ikke ID).
      const ip = ipRaw.replace(/(\d+\.\d+\.\d+)\.\d+/, "$1.0");
      // Stabil visitor-hash når kunde ikke er innlogget.
      const visitorHash = customerId
        ? null
        : crypto.createHash("sha256")
            .update(`${ip}|${ua ?? ""}|${parsed.data.frontId ?? ""}`)
            .digest("hex").slice(0, 32);

      // Task #565 — bruker felles `recordConsent`-helper. Banneret
      // sender et komplett purposes-map, men helperen håndterer det
      // identisk med SDKs partial-shape: nye nøkler vinner over
      // eksisterende, og en ny rad med isCurrent=true skrives mens
      // forrige rad markeres som ikke-gjeldende. Dette gir et felles
      // skjema for begge skrivekildene.
      const logged = await recordConsent({
        customerId,
        visitorHash,
        frontId: parsed.data.frontId ?? null,
        purposes: parsed.data.purposes,
        bannerVersion: parsed.data.bannerVersion ?? null,
        source: parsed.data.source,
        ip,
        userAgent: ua,
      });
      res.json({ id: logged.id, createdAt: logged.createdAt });
    } catch (err) {
      logger.error(TAG, "consent log failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });
}
