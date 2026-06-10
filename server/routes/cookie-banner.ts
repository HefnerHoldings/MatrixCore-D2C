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
//
// Task #570: Legacy `POST /api/consent` er fjernet. Samtykke skrives nå via
// `/api/storefront/v1/consent` (samme `recordConsent`-helper). Den gamle
// URL-en mountes som hard 410 Gone i `server/routes.ts`.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { cookieBannerConfig, consentLog } from "@shared/schema";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { recordConsent } from "../services/consent-log";

const TAG = "CookieBanner";

// =====================================================================
// CSV-eksport (Task #595) — eksportert som rene helpere slik at
// regresjonstester kan verifisere både filter-propagering og at
// formel-injection ikke slipper gjennom uten å booting en full
// Express + DB-stack.
// =====================================================================

// CSV/Excel/Sheets evaluerer celler som starter med `=`, `+`, `-`, `@`,
// `\t`, `\r` eller `\n` som formler — selv inne i quoted strings. Et
// payload-felt som `=HYPERLINK("https://evil","klikk")` blir altså
// utført når en revisor åpner CSV-en. Vi nullifiserer dette ved å
// prefikse med en tab — den vises ikke i Excel og hindrer at strengen
// tolkes som formel. Tab-prefiks foretrekkes fremfor apostrof fordi
// apostrofen blir synlig i andre verktøy (Numbers, LibreOffice).
const FORMULA_TRIGGER = /^[=+\-@\t\r\n]/;
export function neutralizeCsvCell(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const s = typeof raw === "string" ? raw : String(raw);
  return FORMULA_TRIGGER.test(s) ? `\t${s}` : s;
}

function escapeCsvCell(raw: unknown): string {
  const safe = neutralizeCsvCell(raw);
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

// Filnavn-deler kan komme fra frontId-strings (i praksis UUID, men vi
// stoler ikke på det i en Content-Disposition-header). Tillat kun
// alfanumerisk + `.`, `_` og `-`; alt annet blir `_` for å hindre
// header-injection eller path-rare tegn.
export function sanitizeFilenamePart(raw: string): string {
  return raw.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 64);
}

export interface ConsentCsvRow {
  createdAt: Date | string;
  customerId: string | null;
  visitorHash: string | null;
  frontId: string | null;
  source: string | null;
  bannerVersion: number | null;
  isCurrent: boolean;
  purposes: Record<string, unknown> | null;
}

export function buildConsentCsv(rows: ConsentCsvRow[]): string {
  const categorySet = new Set<string>();
  for (const r of rows) {
    const p = r.purposes;
    if (p && typeof p === "object") for (const k of Object.keys(p)) categorySet.add(k);
  }
  // Alfabetisk for at to eksporter er sammenlignbare med diff/Excel.
  const categories = Array.from(categorySet).sort();
  const header = [
    "tidspunkt",
    "kunde_eller_visitor",
    "kilde",
    "banner_versjon",
    "front_id",
    "is_current",
    ...categories,
  ];
  const lines: string[] = [header.map(escapeCsvCell).join(",")];
  for (const r of rows) {
    const subject = r.customerId
      ? `customer:${r.customerId}`
      : (r.visitorHash ? `anon:${r.visitorHash}` : "");
    const purp = (r.purposes ?? {}) as Record<string, unknown>;
    const catCols = categories.map((c) => {
      const v = purp[c];
      if (v === true) return "true";
      if (v === false) return "false";
      return "";
    });
    const ts = r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt);
    lines.push([
      ts,
      subject,
      r.source ?? "",
      r.bannerVersion ?? "",
      r.frontId ?? "",
      r.isCurrent ? "true" : "false",
      ...catCols,
    ].map(escapeCsvCell).join(","));
  }
  // BOM for at Excel åpner æøå riktig + CRLF for at de fleste verktøy
  // håndterer linje-skift som forventet.
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

export function buildConsentCsvFilename(opts: {
  currentOnly: boolean;
  frontId?: string | null;
  date?: Date;
}): string {
  const date = opts.date ?? new Date();
  const datePart = date.toISOString().slice(0, 10);
  const filterPart = opts.currentOnly ? "gjeldende" : "all-historikk";
  const frontPart = opts.frontId
    ? `front-${sanitizeFilenamePart(opts.frontId).slice(0, 8) || "ukjent"}`
    : "alle-fronter";
  return `samtykker-${frontPart}-${filterPart}-${datePart}.csv`;
}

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
      // Task #2779 — script-URL-er pr. kategori er nå redigerbare i CMP-
      // editoren. Vi krever https:// for å hindre at en redaktør laster
      // tredjeparts-tags over plaintext (mixed-content blokkeres av
      // moderne nettlesere uansett, men vi feiler fail-fast så feilen
      // ses i admin-UI-en, ikke i fronten).
      scriptTags: z.array(
        z.string()
          .trim()
          .max(2000)
          .refine(
            (s) => {
              try {
                return new URL(s).protocol === "https:";
              } catch {
                return false;
              }
            },
            { message: "Skript-URL må starte med https://" },
          ),
      ).default([]),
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
  //
  // Task #595 — `?format=csv` returnerer en revisor-vennlig CSV som
  // respekterer akkurat de samme filterne (currentOnly + frontId +
  // customerId). CSV-en er stabil mellom kjøringer (kategorier sorteres
  // alfabetisk) slik at compliance kan diff'e to eksporter mot hverandre.
  app.get("/api/admin/cookie-banner/:id/consents", requireAdmin, async (req, res) => {
    try {
      const wantsCsv = (req.query.format as string | undefined)?.toLowerCase() === "csv";
      // CSV-eksport tar typisk hele historikken for en revisor; tabellen
      // i UI-en holder seg på 500. Vi øker taket for CSV men beholder en
      // hard grense så vi ikke ved et uhell streamer hele basen.
      const requestedLimit = parseInt((req.query.limit as string) ?? (wantsCsv ? "5000" : "100"), 10);
      const limit = Math.min(Number.isFinite(requestedLimit) ? requestedLimit : 100, wantsCsv ? 10000 : 500);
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

      if (wantsCsv) {
        const csv = buildConsentCsv(rows as ConsentCsvRow[]);
        const fileName = buildConsentCsvFilename({ currentOnly, frontId });
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
        res.send(csv);
        return;
      }

      res.json({ consents: rows, filters: { currentOnly, frontId: frontId ?? null, customerId: customerId ?? null } });
    } catch (err) {
      logger.error(TAG, "consents list failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // POST /api/admin/cookie-banner/_/consents/admin-override — Task #879.
  //
  // Lar kundeservice trekke tilbake (eller endre) markedsførings-samtykke
  // direkte fra kunde-kortet uten å åpne CMP-redaktøren eller be kunden
  // gjøre det selv via banneret. Skriver via samme `recordConsent`-helper
  // som banner/SDK slik at:
  //   - merge-semantikken bevares (kategorier som ikke nevnes beholder
  //     sin tidligere verdi),
  //   - forrige `isCurrent`-rad demotes atomisk, og
  //   - `source: "admin_override"` gjør endringen synlig i audit-loggen
  //     i CMP-redaktøren.
  const adminOverrideSchema = z.object({
    customerId: z.string().uuid(),
    frontId: z.string().uuid().nullable().optional(),
    purposes: z.record(z.string().min(1).max(50), z.boolean()).refine(
      (p) => Object.keys(p).length > 0,
      { message: "Minst én kategori må sendes med" },
    ),
  });

  app.post("/api/admin/cookie-banner/_/consents/admin-override", requireAdmin, async (req, res) => {
    try {
      const parsed = adminOverrideSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig request", details: parsed.error.format() });
        return;
      }
      const { customerId, frontId, purposes } = parsed.data;
      const result = await recordConsent({
        customerId,
        visitorHash: null,
        frontId: frontId ?? null,
        purposes,
        source: "admin_override",
        ip: req.ip ?? null,
        userAgent: req.get("user-agent") ?? null,
      });
      logger.info(TAG, "admin override applied", {
        customerId,
        frontId: frontId ?? null,
        purposes,
        consentId: result.id,
      });
      res.json({ ok: true, consent: { id: result.id, createdAt: result.createdAt, purposes: result.purposes } });
    } catch (err) {
      logger.error(TAG, "admin override failed", { error: String(err) });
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
      // når kategori er aktivert. Task #2779 — vi tillater nå KUN https://
      // (samme regel som admin-validatoren) for å hindre mixed-content og
      // plaintext-tredjeparts-tags. Loaderen i fronten skal selv plukke
      // fra denne whitelisten.
      const isSafeScriptUrl = (s: unknown): s is string => {
        if (typeof s !== "string") return false;
        try {
          return new URL(s).protocol === "https:";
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

  // Task #570 — Legacy POST /api/consent er fjernet. Ditt Produkt-fronten er
  // migrert til SDK + /api/storefront/v1/consent (som skriver direkte til
  // `consent_log` via samme `recordConsent`-helper). Den gamle URL-en
  // mountes som hard 410 Gone i server/routes.ts via `legacyGone`-middleware.
}
