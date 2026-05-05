// Task #487 — Admin-API for "Funksjoner per front".
//
// Lar admin-UI:
//   - Liste alle features for en gitt front med effektiv on/off + kilde
//     (override eller default).
//   - Lagre en delta — typisk fra en hel skjerm med checkbokser.
//
// Endepunktene er admin-only (requireAdmin). De skriver til
// `front_feature_flags` via tjenesten i `services/front-features.ts`,
// som også eier in-memory-cachen som storefront-API-et leser fra.
import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import {
  listFrontFeatures,
  listFrontFeatureEvents,
  setFrontFeaturesBulk,
  streamAllFrontFeatureEvents,
  getStorefrontFeatureCatalog,
} from "../services/front-features";
import { getFrontById } from "../storage/fronts";
import { STOREFRONT_FEATURE_KEYS, type StorefrontFeatureKey } from "@shared/schema";

const featureKeyEnum = z.enum(
  STOREFRONT_FEATURE_KEYS as unknown as [StorefrontFeatureKey, ...StorefrontFeatureKey[]],
);

const bulkUpdateSchema = z.object({
  updates: z.array(z.object({
    key: featureKeyEnum,
    isEnabled: z.boolean().nullable(),
    // Task #537 — valgfri butikk-tekst som vises på fronten når featuren
    // er av. Tom streng eller null nullstiller overstyringen.
    disabledMessage: z.string().max(500).nullable().optional(),
    // Task #574 — valgfri butikk-spesifikk under-tekst i av-banneret.
    // Tom streng eller null nullstiller overstyringen.
    disabledDescription: z.string().max(500).nullable().optional(),
  })),
});

function csvField(value: string): string {
  // RFC 4180 — siter feltet hvis det inneholder komma, anførselstegn, ny linje
  // eller carriage return. Eksisterende anførselstegn dobles.
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function registerFrontFeaturesAdminRoutes(app: Express): void {
  // GET /api/admin/front-features/catalog
  // Statisk katalog — UI kan vise label + description selv før den
  // henter en spesifikk front.
  app.get("/api/admin/front-features/catalog", requireAdmin, asyncHandler(async (_req, res) => {
    res.json({ catalog: getStorefrontFeatureCatalog() });
  }));

  // GET /api/admin/front-features/:frontId
  // Effektiv liste med kilde for hver feature.
  app.get("/api/admin/front-features/:frontId", requireAdmin, asyncHandler(async (req, res) => {
    const front = await getFrontById(req.params.frontId);
    if (!front) {
      res.status(404).json({ error: "front_not_found" });
      return;
    }
    const rows = await listFrontFeatures(front.id);
    res.json({
      front: { id: front.id, slug: front.slug, name: front.name },
      rows,
    });
  }));

  // Task #708 — GET /api/admin/front-features/:frontId/events?limit=5
  // Audit-strøm for toggles. Brukes av Aktiver-veiviseren for å vise
  // «Hvem skrudde av lojalitet i forrige uke?»-panelet.
  app.get("/api/admin/front-features/:frontId/events", requireAdmin, asyncHandler(async (req, res) => {
    const front = await getFrontById(req.params.frontId);
    if (!front) {
      res.status(404).json({ error: "front_not_found" });
      return;
    }
    const limitRaw = Number.parseInt(String(req.query.limit ?? "5"), 10);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 100) : 5;
    const events = await listFrontFeatureEvents(front.id, limit);
    res.json({
      front: { id: front.id, slug: front.slug, name: front.name },
      events,
    });
  }));

  // Task #720 — GET /api/admin/front-features/:frontId/events.csv
  // Last ned hele toggle-historikken for en front i kronologisk
  // rekkefølge (eldste først). Brukes til revisjon, GDPR-utlevering og
  // månedsrapporter. Streamer rader fra databasen så vi ikke laster hele
  // tabellen i minnet selv på fronter med mange tusen events.
  app.get("/api/admin/front-features/:frontId/events.csv", requireAdmin, asyncHandler(async (req, res) => {
    const front = await getFrontById(req.params.frontId);
    if (!front) {
      res.status(404).json({ error: "front_not_found" });
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const safeSlug = (front.slug || front.id).replace(/[^a-z0-9_-]+/gi, "-").toLowerCase();
    const filename = `front-features-historikk_${safeSlug}_${today}.csv`;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    // BOM så Excel åpner UTF-8 riktig (norske tegn).
    res.write("\uFEFF");
    res.write("tidspunkt,funksjon,fra,til,melding,bruker\n");
    for await (const e of streamAllFrontFeatureEvents(front.id)) {
      const row = [
        e.createdAt,
        `${e.featureLabel} (${e.featureKey})`,
        e.fromValue,
        e.toValue,
        e.disabledMessage ?? "",
        e.actorLabel,
      ].map(csvField).join(",");
      res.write(row + "\n");
    }
    res.end();
  }));

  // PATCH /api/admin/front-features/:frontId
  // Bulk-skriv flere overrides på én gang. `isEnabled === null` fjerner
  // overriden så fronten faller tilbake til default.
  app.patch("/api/admin/front-features/:frontId", requireAdmin, asyncHandler(async (req, res) => {
    const front = await getFrontById(req.params.frontId);
    if (!front) {
      res.status(404).json({ error: "front_not_found" });
      return;
    }
    const parsed = bulkUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
      return;
    }
    const updatedBy = (req.user as { id?: string } | undefined)?.id ?? null;
    await setFrontFeaturesBulk(front.id, parsed.data.updates, updatedBy);
    const rows = await listFrontFeatures(front.id);
    res.json({
      front: { id: front.id, slug: front.slug, name: front.name },
      rows,
    });
  }));
}
