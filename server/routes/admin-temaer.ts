// Task #638 — Admin-endepunkter for Temaer-flaten.
//
// Handlinger som binder Temaer-UI mot Hello-Front-seeden, kontrakt-smoke-en
// og create-front-flowen:
//   POST /api/admin/temaer/hello-seed              — kjør ensureHelloFront()
//   POST /api/admin/temaer/hello-cleanup           — slett alt demo-data fra Hello-Front
//   POST /api/admin/temaer/contract-check          — kjør smoke for én front
//   POST /api/admin/temaer/enable-all-features     — skru på alle storefront-features for én front
//   POST /api/admin/temaer/create-front            — kjør create-front-flowen (for "Lag kopi"-knappen)
//
// Ingen av endepunktene er destruktive utover Hello-Front-merket data
// (slug-prefiks `hello-`, telefon-prefiks `+4790000`, notes-prefiks
// `[hello-front demo]`, jsonb `demo:true`). Real-fronter er trygge.

import type { Express } from "express";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import { ensureHelloFront, cleanupHelloFrontDemoData } from "../seed-hello-front";
import { runContractSmokeForFront } from "../../scripts/contract-smoke";
import { createFront } from "../../scripts/create-front";
import { logger } from "../logger";
import { db } from "../db";
import { fronts, frontFeatureFlags, STOREFRONT_FEATURE_KEYS } from "@shared/schema";

/**
 * Vi tillater bare smoke-testing mot tre kjente baser:
 *  1. den lokale serveren (samme prosess)
 *  2. en eksplisitt environment-allowlist via `CONTRACT_SMOKE_ALLOWED_BASES`
 *     (komma-separert, f.eks. "https://staging.matrixcore.no,https://app.matrixcore.no")
 *
 * Dette hindrer SSRF — ingen vilkårlig URL kan sendes inn av en admin (eller
 * en angriper som har tatt over en admin-konto) for å la serveren snakke med
 * interne adresser.
 */
function resolveAllowedBaseUrls(req: { protocol: string; get: (h: string) => string | undefined }): Set<string> {
  const allowed = new Set<string>();
  const localBase = `${req.protocol}://${req.get("host") ?? "localhost:5000"}`;
  allowed.add(localBase);
  const envList = process.env.CONTRACT_SMOKE_ALLOWED_BASES ?? "";
  for (const raw of envList.split(",")) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      const u = new URL(trimmed);
      // Bare http/https — aldri file:, gopher:, etc.
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      allowed.add(`${u.protocol}//${u.host}`);
    } catch {
      // ignorér ugyldig URL
    }
  }
  return allowed;
}

const contractCheckSchema = z.object({
  slug: z.string().min(1).max(160),
  baseUrl: z.string().url().optional(),
});

const enableFeaturesSchema = z.object({
  frontId: z.string().uuid(),
});

const createFrontSchema = z.object({
  slug: z.string().min(2).max(60).regex(/^[a-z][a-z0-9-]+$/, "lowercase, bindestrek"),
  name: z.string().min(1).max(120),
  primaryColor: z.string().optional(),
});

export function registerAdminTemaerRoutes(app: Express): void {
  app.post("/api/admin/temaer/hello-seed", requireAdmin, asyncHandler(async (_req, res) => {
    const summary = await ensureHelloFront({ force: true });
    if (!summary) {
      return res.status(500).json({ error: "Hello-Front-seed feilet" });
    }
    res.json(summary);
  }));

  app.post("/api/admin/temaer/hello-cleanup", requireAdmin, asyncHandler(async (_req, res) => {
    const result = await cleanupHelloFrontDemoData();
    logger.info("AdminTemaer", "Hello-Front demo-data slettet", result);
    res.json(result);
  }));

  app.post("/api/admin/temaer/contract-check", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = contractCheckSchema.parse(req.body ?? {});
    const allowedBases = resolveAllowedBaseUrls(req);
    const localBase = `${req.protocol}://${req.get("host") ?? "localhost:5000"}`;
    let baseUrl = parsed.baseUrl ?? localBase;

    if (parsed.baseUrl) {
      try {
        const u = new URL(parsed.baseUrl);
        const candidate = `${u.protocol}//${u.host}`;
        if (!allowedBases.has(candidate)) {
          return res.status(400).json({
            error: "baseUrl_not_allowed",
            message: "Denne baseUrl-en er ikke tillatt. Sett CONTRACT_SMOKE_ALLOWED_BASES for å åpne nye baser.",
            allowed: Array.from(allowedBases),
          });
        }
        baseUrl = candidate;
      } catch {
        return res.status(400).json({ error: "invalid_url" });
      }
    }

    const report = await runContractSmokeForFront(baseUrl, parsed.slug);

    // Persistér siste kontrakt-status på fronten så Temaer-UI kan vise
    // "sist sjekket"-tidspunkt og status uten å re-kjøre smoke.
    const totalRoutes = report.passed + report.failed + report.skipped;
    try {
      await db.update(fronts)
        .set({
          contractCheckedAt: new Date(),
          contractStatus: report.failed === 0 ? "ok" : "failed",
          contractDetail: report.failed === 0
            ? null
            : `${report.failed}/${totalRoutes} ruter brøt kontrakten`,
        })
        .where(eq(fronts.slug, parsed.slug));
    } catch (err) {
      // Hvis kolonnene ikke finnes (gammel DB), logg og fortsett.
      logger.warn("AdminTemaer", "Kunne ikke persistere kontrakt-status", { error: String(err) });
    }

    res.json(report);
  }));

  // Skru på alle storefront-features for én front. CLI-en kaller dette
  // rett etter POST /api/admin/fronts slik at kontrakt-smoke-en har alle
  // ruter tilgjengelig fra første sekund.
  app.post("/api/admin/temaer/enable-all-features", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = enableFeaturesSchema.parse(req.body ?? {});
    await db.insert(frontFeatureFlags).values(
      STOREFRONT_FEATURE_KEYS.map(featureKey => ({
        frontId: parsed.frontId, featureKey, isEnabled: true,
      })),
    ).onConflictDoNothing();
    res.json({ ok: true, frontId: parsed.frontId, features: STOREFRONT_FEATURE_KEYS.length });
  }));

  // "Lag kopi"-knappen i Temaer-UI kaller dette i stedet for å be brukeren
  // åpne en terminal. Server kaller `createFront()`-funksjonen som CLI-en
  // også bruker — samme logikk, samme rollback-oppførsel.
  app.post("/api/admin/temaer/create-front", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = createFrontSchema.parse(req.body ?? {});
    const localBase = `${req.protocol}://${req.get("host") ?? "localhost:5000"}`;
    // Vi videresender den innloggede admin-ens sesjon-cookie til de interne
    // HTTP-kallene mot /api/admin/fronts og /api/admin/temaer/enable-all-
    // features. Slik treffer vi `requireAdmin` med ekte sesjon, både i prod
    // og dev. (`req.headers.cookie` er hele cookie-headeren — connect.sid m.m.)
    const cookie = typeof req.headers.cookie === "string" ? req.headers.cookie : null;
    const result = await createFront({
      slug: parsed.slug,
      name: parsed.name,
      primaryColor: parsed.primaryColor ?? "#1F1F1F",
      baseUrl: localBase,
      skipSmoke: false,
      adminToken: process.env.ADMIN_API_TOKEN ?? null,
      cookie,
    });
    if (!result.ok) {
      logger.warn("AdminTemaer", "create-front via UI feilet", { slug: parsed.slug, error: result.error });
      return res.status(400).json(result);
    }
    res.status(201).json(result);
  }));
}
