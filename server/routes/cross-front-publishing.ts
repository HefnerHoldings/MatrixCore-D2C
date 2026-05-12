// Task #740 — Cross-front bulk-publishing av artikler og kampanjer.
//
// Lar admin publisere samme artikkel eller kampanje til flere fronter i ett
// kall. For hver målfront opprettes en ny rad i `articles` / `ad_campaigns`
// med per-front overrides for tittel, slug og hovedbilde — koblet tilbake
// til kilden via `source_article_id` / `source_campaign_id`.
//
// Endepunkter:
//   GET  /api/admin/cross-front/fronts                            — fronter brukeren har skrivetilgang til
//   GET  /api/admin/cross-front/articles/:id/clones               — eksisterende kopier av en artikkel
//   POST /api/admin/cross-front/articles/:id/publish-to-fronts    — opprett kopier
//   POST /api/admin/cross-front/articles/:id/repush               — re-push innhold til eksisterende kopier
//   GET  /api/admin/cross-front/campaigns/:id/clones              — eksisterende kopier av en kampanje
//   POST /api/admin/cross-front/campaigns/:id/publish-to-fronts   — opprett kopier
//   POST /api/admin/cross-front/campaigns/:id/repush              — re-push felter til eksisterende kopier
//
// Tilgang: superadmin (users.frontId IS NULL) ser alle fronter og kan
// publisere overalt. Front-bundet admin ser bare sin egen front + alle
// fronter som ikke har en eier (NULL = global pool); de kan altså aldri
// publisere inn i en annen partners front.
//
// Per-front audit-logging: én "cross_front_publish" og én "cross_front_repush"
// rad per målfront, slik at sporing kan filtreres per front.
import type { Express, Request } from "express";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { db } from "../db";
import {
  adCampaigns,
  articles,
  auditLogs,
  crossFrontAutoPauseEvents,
  fronts,
  marketingFlows,
  users,
} from "@shared/schema";
import { isValidId } from "./shared";
import { logAudit } from "../audit";
import { logger } from "../logger";
import {
  getCrossFrontAutoPauseTuning,
  updateCrossFrontAutoPauseTuning,
  crossFrontAutoPauseTuningInputSchema,
} from "../services/cross-front-auto-pause-tuning";

// ----- helpers -----

interface AccessibleFront {
  id: string;
  name: string;
  slug: string;
  isDefault: boolean | null;
  isActive: boolean | null;
}

async function getAccessibleFronts(req: Request): Promise<AccessibleFront[]> {
  const userId = req.session?.userId;
  let userFrontId: string | null = null;
  if (userId) {
    const [u] = await db.select({ frontId: users.frontId }).from(users).where(eq(users.id, userId)).limit(1);
    userFrontId = u?.frontId ?? null;
  }

  const all = await db.select({
    id: fronts.id,
    name: fronts.name,
    slug: fronts.slug,
    isDefault: fronts.isDefault,
    isActive: fronts.isActive,
  }).from(fronts);

  // Superadmin (frontId IS NULL) får alle. Front-bundet admin får sin egen
  // front, samt default-fronten (felles innhold).
  if (userFrontId === null) return all;
  return all.filter((f) => f.id === userFrontId || f.isDefault === true);
}

function canPublishToFront(accessible: AccessibleFront[], frontId: string): boolean {
  return accessible.some((f) => f.id === frontId);
}

// Sjekker om kalleren har lov til å lese/endre kilde-rader (artikkel eller
// kampanje) på en gitt front. Sjekken må holdes i synk med
// `getAccessibleFronts` slik at brukere ikke ser fronter i lista som de
// likevel får 403 på når de prøver å publisere derfra.
//
// Regler:
//   - Superadmin (users.frontId IS NULL): ingen begrensning.
//   - Front-bundet admin: kilden må være på egen front, ELLER kilden er
//     global (sourceFrontId IS NULL), ELLER kilden ligger på default-
//     fronten (felles innhols-pool — speiler getAccessibleFronts).
//
// Hindrer IDOR: en partner-admin kan ikke lese/endre kilder eid av andre
// partneres fronter selv om de gjetter eller får tilgang til IDene.
async function canAccessSourceFront(req: Request, sourceFrontId: string | null): Promise<boolean> {
  const userId = req.session?.userId;
  if (!userId) return false;
  const [u] = await db.select({ frontId: users.frontId }).from(users).where(eq(users.id, userId)).limit(1);
  const userFrontId = u?.frontId ?? null;
  // Superadmin: ingen begrensning.
  if (userFrontId === null) return true;
  // Global kilde (ingen front): tillat — felles innhold er lesbart for alle admins.
  if (sourceFrontId === null) return true;
  // Egen front: tillat.
  if (sourceFrontId === userFrontId) return true;
  // Default-front: tillat (matcher getAccessibleFronts som inkluderer
  // default-fronten i pakken til front-bundet admin).
  const [defaultFront] = await db.select({ id: fronts.id })
    .from(fronts).where(eq(fronts.isDefault, true)).limit(1);
  return defaultFront?.id === sourceFrontId;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[æå]/g, "a")
    .replace(/ø/g, "o")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

// articles.slug har en global UNIQUE-constraint. For å unngå konflikt
// genererer vi en front-suffikset slug, og legger på et lite suffix om
// det fortsatt skulle kollidere (sjelden, men håndteres deterministisk).
async function ensureUniqueArticleSlug(base: string, frontSlug: string): Promise<string> {
  const cleanBase = slugify(base) || "artikkel";
  const cleanFront = slugify(frontSlug) || "front";
  const candidate = `${cleanBase}-${cleanFront}`;
  const [existing] = await db.select({ id: articles.id }).from(articles).where(eq(articles.slug, candidate)).limit(1);
  if (!existing) return candidate;
  // Fallback: legg på kort tidsstempel-suffix.
  return `${candidate}-${Date.now().toString(36)}`;
}

// ----- per-target validering -----

const articleTargetSchema = z.object({
  frontId: z.string().min(1),
  title: z.string().trim().min(1).max(500).optional(),
  slug: z.string().trim().min(1).max(200).optional(),
  featuredImageUrl: z.string().trim().max(2048).nullable().optional(),
});

const campaignTargetSchema = z.object({
  frontId: z.string().min(1),
  name: z.string().trim().min(1).max(500).optional(),
});

const publishArticlesBody = z.object({
  targets: z.array(articleTargetSchema).min(1).max(50),
});

const publishCampaignsBody = z.object({
  targets: z.array(campaignTargetSchema).min(1).max(50),
});

// Task #2116 — Cross-front-publisering for marketing-flows.
const flowTargetSchema = z.object({
  frontId: z.string().min(1),
  name: z.string().trim().min(1).max(500).optional(),
});

const publishFlowsBody = z.object({
  targets: z.array(flowTargetSchema).min(1).max(50),
});

// ----- felter som kopieres / re-pushes -----

const ARTICLE_CLONE_FIELDS = [
  "title", "excerpt", "content", "metaTitle", "metaDescription", "keywords",
  "categoryId", "featuredImageUrl", "featuredImageAlt", "ctaHeadline",
  "ctaSubheadline", "ctaCallToAction", "canonicalUrl", "ogTitle",
  "ogDescription", "ogImage", "twitterTitle", "twitterDescription",
  "twitterImage", "shortAnswer", "faqSchema", "definitions", "howToSteps",
  "citations", "articleInternalLinks", "articleExternalLinks", "searchPhrase",
] as const;

const CAMPAIGN_CLONE_FIELDS = [
  "name", "objective", "platform", "targetAudience", "budget", "budgetType",
  "startDate", "endDate", "notes", "goalType", "goalValue", "utmSource",
  "utmMedium", "pricingModel", "costPerUnit", "suggestedAngles",
] as const;

// Task #2116 — Felter som kopieres ved cross-front-publish av en flow.
// `definition` er hele node-grafen (JSONB). `name` er per-front overstyrbar
// og hoppes over ved auto-repush. `status`/`isActive` resettes alltid på
// kopier (start i draft + pauset for å unngå utilsiktet sending).
const FLOW_CLONE_FIELDS = [
  "name", "description", "trigger", "channels", "definition",
] as const;

// Task #1493 — Hent siste `changedFields`-liste fra forrige
// `cross_front_repush_auto`-audit-rad pr. kopi, slik at indikatoren kan
// vise «Sist synket: tittel, brødtekst, FAQ» under hver kopi. Returnerer
// en map fra entityId → string[] (felter som ble pushet sist). Tomme rader
// (eller manglende changedFields) faller tilbake til `[]`.
async function getLastChangedFieldsByClone(
  entityType: "article" | "ad_campaign",
  cloneIds: string[],
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  if (cloneIds.length === 0) return result;
  // Henter alle audit-rader for gjeldende kopier sortert nyest først;
  // tar første treff pr. entityId (= siste auto-push). Audit-tabellen er
  // indeksert på (action, entity_type, created_at), så dette er rimelig
  // billig selv ved mange kopier.
  const rows = await db.select({
    entityId: auditLogs.entityId,
    details: auditLogs.details,
    createdAt: auditLogs.createdAt,
  })
    .from(auditLogs)
    .where(and(
      eq(auditLogs.action, "cross_front_repush_auto"),
      eq(auditLogs.entityType, entityType),
      inArray(auditLogs.entityId, cloneIds),
    ))
    .orderBy(desc(auditLogs.createdAt));
  for (const row of rows) {
    if (!row.entityId || result.has(row.entityId)) continue;
    const details = row.details as { changedFields?: unknown } | null;
    const fields = Array.isArray(details?.changedFields)
      ? (details!.changedFields as unknown[]).filter((x): x is string => typeof x === "string")
      : [];
    result.set(row.entityId, fields);
  }
  return result;
}

// ----- registrering -----

export function registerCrossFrontPublishingRoutes(app: Express): void {

  // ---------- shared: fronter brukeren har skrivetilgang til ----------
  app.get("/api/admin/cross-front/fronts", requireAdmin, async (req, res) => {
    try {
      const accessible = await getAccessibleFronts(req);
      res.json(accessible);
    } catch (error) {
      logger.error("CrossFront", "Liste fronter feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente fronter" });
    }
  });

  // ============================================================
  // ARTIKLER
  // ============================================================

  // Liste eksisterende kopier av en artikkel (for "Re-push"-panelet).
  app.get("/api/admin/cross-front/articles/:articleId/clones", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      // Hent kilden først for autorisasjons-sjekk (hindrer IDOR-lekkasje
      // av kopi-metadata på tvers av fronter).
      const [self] = await db.select({
        id: articles.id,
        sourceArticleId: articles.sourceArticleId,
        frontId: articles.frontId,
        autoRepushPaused: articles.autoRepushPaused,
        // Task #1527 — `selfUpdatedAt` brukes av CrossFrontSyncIndicator
        // til å detektere at editor fortsatt lagrer kilden mens auto-sync
        // er pauset (slik at auto-resume-timeren kan nullstilles ved
        // aktivitet, ikke bare bruke veggklokke).
        updatedAt: articles.updatedAt,
      }).from(articles).where(eq(articles.id, articleId)).limit(1);

      if (!self) return res.status(404).json({ error: "Artikkel ikke funnet" });
      if (!(await canAccessSourceFront(req, self.frontId))) {
        return res.status(403).json({ error: "Du har ikke tilgang til denne artikkelen" });
      }

      const cloneRows = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        status: articles.status,
        frontId: articles.frontId,
        updatedAt: articles.updatedAt,
        publishedAt: articles.publishedAt,
        autoRepush: articles.autoRepush,
        lastAutoRepushedAt: articles.lastAutoRepushedAt,
      }).from(articles).where(eq(articles.sourceArticleId, articleId));

      // Task #1493 — Berik hver kopi med felt-listen fra forrige auto-push
      // slik at indikatoren kan vise «Sist synket: tittel, brødtekst, FAQ».
      const lastChanged = await getLastChangedFieldsByClone(
        "article", cloneRows.map((c) => c.id),
      );
      const clones = cloneRows.map((c) => ({
        ...c,
        lastChangedFields: lastChanged.get(c.id) ?? [],
      }));

      let sourceInfo: { id: string; title: string; frontId: string | null } | null = null;
      if (self?.sourceArticleId) {
        const [src] = await db.select({
          id: articles.id, title: articles.title, frontId: articles.frontId,
        }).from(articles).where(eq(articles.id, self.sourceArticleId)).limit(1);
        if (src) sourceInfo = src;
      }

      // Task #1492 — `selfAutoRepushPaused` brukes av CrossFrontSyncIndicator
      // til å vise pause-banner med «Slå på igjen»-knapp på kilde-artikkelen.
      res.json({
        clones,
        source: sourceInfo,
        frontId: self?.frontId ?? null,
        selfAutoRepushPaused: self?.autoRepushPaused === true,
        selfUpdatedAt: self?.updatedAt ?? null,
      });
    } catch (error) {
      logger.error("CrossFront", "Liste kopier feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente kopier" });
    }
  });

  // Opprett én artikkel-kopi per valgt front.
  app.post("/api/admin/cross-front/articles/:articleId/publish-to-fronts", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const parsed = publishArticlesBody.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig forespørsel", details: parsed.error.flatten() });
      }
      const { targets } = parsed.data;

      const [source] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!source) return res.status(404).json({ error: "Artikkel ikke funnet" });

      // IDOR-vakt: kalleren må ha tilgang til kildens front (eller være superadmin).
      if (!(await canAccessSourceFront(req, source.frontId))) {
        return res.status(403).json({ error: "Du har ikke tilgang til denne artikkelen" });
      }

      const accessible = await getAccessibleFronts(req);
      const accessibleFrontMap = new Map(accessible.map((f) => [f.id, f]));

      // Valider at alle målfronter eksisterer + er tilgjengelige + ikke er kilden selv.
      for (const t of targets) {
        const front = accessibleFrontMap.get(t.frontId);
        if (!front) {
          return res.status(403).json({ error: `Du har ikke tilgang til front ${t.frontId}` });
        }
        if (source.frontId === t.frontId) {
          return res.status(400).json({ error: `Artikkelen tilhører allerede front ${front.name}` });
        }
      }

      // Hindre dobbel-publisering: hopp over fronter der det allerede finnes
      // en kopi av denne kilden (returner i `skipped` så UI kan vise det).
      const existingClones = await db.select({ id: articles.id, frontId: articles.frontId })
        .from(articles)
        .where(eq(articles.sourceArticleId, articleId));
      const existingByFront = new Map(existingClones.map((c) => [c.frontId, c.id]));

      const created: Array<{ id: string; frontId: string; slug: string; title: string }> = [];
      const skipped: Array<{ frontId: string; reason: string; existingId?: string }> = [];

      for (const target of targets) {
        const front = accessibleFrontMap.get(target.frontId)!;
        if (existingByFront.has(target.frontId)) {
          skipped.push({
            frontId: target.frontId,
            reason: "already_published",
            existingId: existingByFront.get(target.frontId)!,
          });
          continue;
        }

        const baseTitle = target.title?.trim() || source.title;
        const baseSlug = target.slug?.trim() || source.slug;
        const uniqueSlug = await ensureUniqueArticleSlug(baseSlug, front.slug);

        // Bygg insert-payload: kopier alle innholdsfelter, sett per-front
        // overrides, koble til kilden, og start alltid i draft for review.
        const cloneData: Record<string, unknown> = {};
        for (const f of ARTICLE_CLONE_FIELDS) {
          cloneData[f] = (source as Record<string, unknown>)[f];
        }
        cloneData.title = baseTitle;
        cloneData.slug = uniqueSlug;
        if (target.featuredImageUrl !== undefined) {
          cloneData.featuredImageUrl = target.featuredImageUrl;
        }
        cloneData.frontId = target.frontId;
        cloneData.sourceArticleId = articleId;
        cloneData.status = "draft";
        cloneData.imageStatus = source.imageStatus ?? "pending";
        const nowCreate = new Date();
        cloneData.updatedAt = nowCreate;
        // Task #1231 — Sett baseline for "siden forrige push" allerede ved
        // opprettelse, slik at en kopi som blir manuelt redigert før første
        // auto-repush også beskyttes mot stille overskriving.
        cloneData.lastAutoRepushedAt = nowCreate;

        const [inserted] = await db.insert(articles).values(cloneData as never).returning({
          id: articles.id, slug: articles.slug, title: articles.title,
        });

        created.push({ id: inserted.id, frontId: target.frontId, slug: inserted.slug, title: inserted.title });

        // Per-front audit-logging — én rad per målfront for sporbarhet.
        await logAudit(req, "cross_front_publish", "article", inserted.id, {
          sourceArticleId: articleId,
          sourceTitle: source.title,
          frontId: target.frontId,
          frontName: front.name,
          slug: uniqueSlug,
        });
      }

      // Sammendrags-rad på selve kilden så audit-historikken viser hele batchen.
      await logAudit(req, "cross_front_publish_batch", "article", articleId, {
        targetCount: targets.length,
        createdCount: created.length,
        skippedCount: skipped.length,
        targetFrontIds: targets.map((t) => t.frontId),
      });

      res.json({ success: true, created, skipped });
    } catch (error) {
      logger.error("CrossFront", "Publiser artikkel til fronter feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke publisere til fronter" });
    }
  });

  // Re-push innholds-felter fra kilde til alle eksisterende kopier (eller en
  // valgt delmengde). Per-front overrides på title/slug/featuredImageUrl
  // bevares — bare resten av tekst/innholds-feltene oppdateres.
  app.post("/api/admin/cross-front/articles/:articleId/repush", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const targetIdsRaw = (req.body as { cloneIds?: unknown })?.cloneIds;
      const targetIds = Array.isArray(targetIdsRaw)
        ? targetIdsRaw.filter((x): x is string => typeof x === "string" && isValidId(x))
        : null;

      const [source] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!source) return res.status(404).json({ error: "Artikkel ikke funnet" });

      // IDOR-vakt: bare brukere med tilgang til kildens front kan utløse repush.
      if (!(await canAccessSourceFront(req, source.frontId))) {
        return res.status(403).json({ error: "Du har ikke tilgang til denne artikkelen" });
      }

      const allClones = await db.select().from(articles).where(eq(articles.sourceArticleId, articleId));
      const clones = targetIds && targetIds.length > 0
        ? allClones.filter((c) => targetIds.includes(c.id))
        : allClones;

      if (clones.length === 0) {
        return res.status(400).json({ error: "Ingen kopier å re-pushe" });
      }

      // Felter som re-pushes (ikke title/slug/featuredImageUrl — de bevarer overrides).
      const REPUSH_FIELDS: ReadonlyArray<typeof ARTICLE_CLONE_FIELDS[number]> = ARTICLE_CLONE_FIELDS.filter(
        (f) => f !== "title" && f !== "slug" && f !== "featuredImageUrl",
      );

      // Task #1231 — Stamp `lastAutoRepushedAt` ved manuell repush også, slik
      // at auto-repush etterpå ikke ser kopien som "lokalt redigert".
      const now = new Date();
      const updateData: Record<string, unknown> = { updatedAt: now, lastAutoRepushedAt: now };
      for (const f of REPUSH_FIELDS) {
        updateData[f] = (source as Record<string, unknown>)[f];
      }

      const updatedIds: string[] = [];
      for (const clone of clones) {
        await db.update(articles).set(updateData as never).where(eq(articles.id, clone.id));
        updatedIds.push(clone.id);

        await logAudit(req, "cross_front_repush", "article", clone.id, {
          sourceArticleId: articleId,
          frontId: clone.frontId,
        });
      }

      await logAudit(req, "cross_front_repush_batch", "article", articleId, {
        cloneCount: updatedIds.length,
        cloneIds: updatedIds,
      });

      res.json({ success: true, updatedIds });
    } catch (error) {
      logger.error("CrossFront", "Re-push artikkel feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke re-pushe innhold" });
    }
  });

  // Task #1086 — Sett auto_repush-flagget per kopi (artikkel).
  // Kalles fra UI-toggle i CrossFrontSyncIndicator.
  app.patch("/api/admin/cross-front/articles/:cloneId/auto-repush", requireAdmin, async (req, res) => {
    try {
      const { cloneId } = req.params;
      if (!isValidId(cloneId)) return res.status(400).json({ error: "Ugyldig kopi-ID" });

      const enabled = (req.body as { enabled?: unknown })?.enabled;
      if (typeof enabled !== "boolean") {
        return res.status(400).json({ error: "Forventet { enabled: boolean }" });
      }

      const [clone] = await db.select({
        id: articles.id,
        sourceArticleId: articles.sourceArticleId,
        frontId: articles.frontId,
      }).from(articles).where(eq(articles.id, cloneId)).limit(1);

      if (!clone) return res.status(404).json({ error: "Kopi ikke funnet" });
      if (!clone.sourceArticleId) {
        return res.status(400).json({ error: "Denne raden er ikke en cross-front-kopi" });
      }
      // Tilgangsvakten gjenbruker kilde-front-sjekken — kun brukere med
      // tilgang til kildens front kan styre auto-repush på kopiene.
      const [source] = await db.select({ frontId: articles.frontId })
        .from(articles).where(eq(articles.id, clone.sourceArticleId)).limit(1);
      if (!source || !(await canAccessSourceFront(req, source.frontId))) {
        return res.status(403).json({ error: "Ingen tilgang" });
      }

      // Task #1231 — Ikke bump `updatedAt` ved toggle. Toggle-handlingen er
      // metadata, ikke en innholds-endring; å oppdatere `updatedAt` ville
      // ellers fått auto-repush til å se kopien som "lokalt redigert".
      await db.update(articles).set({ autoRepush: enabled })
        .where(eq(articles.id, cloneId));

      await logAudit(req, "cross_front_auto_repush_toggle", "article", cloneId, {
        sourceArticleId: clone.sourceArticleId,
        frontId: clone.frontId,
        enabled,
      });

      res.json({ success: true, autoRepush: enabled });
    } catch (error) {
      logger.error("CrossFront", "Toggle auto-repush (artikkel) feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere auto-repush" });
    }
  });

  // Task #1492 — Pause/gjenoppta auto-sync på en kilde-artikkel.
  // Kalles fra «Pause auto-sync»-knapp i CrossFrontSyncIndicator. Mens
  // pauset hopper `autoRepushArticle` over alle kopier uavhengig av per-
  // kopi `autoRepush`-flagg.
  app.patch("/api/admin/cross-front/articles/:sourceId/auto-repush-paused", requireAdmin, async (req, res) => {
    try {
      const { sourceId } = req.params;
      if (!isValidId(sourceId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const paused = (req.body as { paused?: unknown })?.paused;
      if (typeof paused !== "boolean") {
        return res.status(400).json({ error: "Forventet { paused: boolean }" });
      }

      const [source] = await db.select({
        id: articles.id,
        sourceArticleId: articles.sourceArticleId,
        frontId: articles.frontId,
      }).from(articles).where(eq(articles.id, sourceId)).limit(1);

      if (!source) return res.status(404).json({ error: "Artikkel ikke funnet" });
      if (source.sourceArticleId) {
        return res.status(400).json({ error: "Pause kan bare settes på kilde-artikkelen, ikke på en kopi" });
      }
      if (!(await canAccessSourceFront(req, source.frontId))) {
        return res.status(403).json({ error: "Ingen tilgang" });
      }

      // Ikke bump `updatedAt` — pause er metadata, ikke en innholds-endring.
      // (Hvis vi bumpet updatedAt ville en påfølgende un-pause kunne trigge
      // hasLocalEditsSinceLastPush på kopiene.)
      await db.update(articles).set({ autoRepushPaused: paused })
        .where(eq(articles.id, sourceId));

      await logAudit(req, "cross_front_auto_repush_pause_toggle", "article", sourceId, {
        paused,
      });

      // Task #1538 — Når redaktør skrur auto-sync på igjen, kvitterer vi
      // ut alle aktive «re-push hoppet over»-varsler for denne artikkelen
      // slik at de ikke fortsetter å blinke i Orb.
      if (paused === false) {
        try {
          const { acknowledgeOrbNotificationsByEntity } = await import("../orb-memory");
          await acknowledgeOrbNotificationsByEntity(
            "article",
            sourceId,
            "cross_front_repush_auto_paused",
            req.session?.userId ?? null,
          );
        } catch (ackErr) {
          logger.warn("CrossFront", "Ack av repush-paused-varsler feilet", {
            sourceId, error: String(ackErr),
          });
        }
      }

      res.json({ success: true, autoRepushPaused: paused });
    } catch (error) {
      logger.error("CrossFront", "Toggle auto-repush pause (artikkel) feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere pause" });
    }
  });

  // ============================================================
  // KAMPANJER
  // ============================================================

  app.get("/api/admin/cross-front/campaigns/:campaignId/clones", requireAdmin, async (req, res) => {
    try {
      const { campaignId } = req.params;
      if (!isValidId(campaignId)) return res.status(400).json({ error: "Ugyldig kampanje-ID" });

      // Hent self først for IDOR-vakt.
      const [self] = await db.select({
        id: adCampaigns.id,
        sourceCampaignId: adCampaigns.sourceCampaignId,
        frontId: adCampaigns.frontId,
        autoRepushPaused: adCampaigns.autoRepushPaused,
        // Task #1527 — Se artikkel-varianten over for kontekst.
        updatedAt: adCampaigns.updatedAt,
      }).from(adCampaigns).where(eq(adCampaigns.id, campaignId)).limit(1);

      if (!self) return res.status(404).json({ error: "Kampanje ikke funnet" });
      if (!(await canAccessSourceFront(req, self.frontId))) {
        return res.status(403).json({ error: "Du har ikke tilgang til denne kampanjen" });
      }

      const cloneRows = await db.select({
        id: adCampaigns.id,
        name: adCampaigns.name,
        status: adCampaigns.status,
        frontId: adCampaigns.frontId,
        updatedAt: adCampaigns.updatedAt,
        autoRepush: adCampaigns.autoRepush,
        lastAutoRepushedAt: adCampaigns.lastAutoRepushedAt,
      }).from(adCampaigns).where(eq(adCampaigns.sourceCampaignId, campaignId));

      // Task #1493 — Samme berikelse som artikler: legg på siste
      // changedFields-liste pr. kopi.
      const lastChanged = await getLastChangedFieldsByClone(
        "ad_campaign", cloneRows.map((c) => c.id),
      );
      const clones = cloneRows.map((c) => ({
        ...c,
        lastChangedFields: lastChanged.get(c.id) ?? [],
      }));

      let sourceInfo: { id: string; name: string; frontId: string | null } | null = null;
      if (self?.sourceCampaignId) {
        const [src] = await db.select({
          id: adCampaigns.id, name: adCampaigns.name, frontId: adCampaigns.frontId,
        }).from(adCampaigns).where(eq(adCampaigns.id, self.sourceCampaignId)).limit(1);
        if (src) sourceInfo = src;
      }

      // Task #1492 — `selfAutoRepushPaused` brukes av CrossFrontSyncIndicator
      // til å vise pause-banner med «Slå på igjen»-knapp på kilde-kampanjen.
      res.json({
        clones,
        source: sourceInfo,
        frontId: self?.frontId ?? null,
        selfAutoRepushPaused: self?.autoRepushPaused === true,
        selfUpdatedAt: self?.updatedAt ?? null,
      });
    } catch (error) {
      logger.error("CrossFront", "Liste kampanje-kopier feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente kopier" });
    }
  });

  app.post("/api/admin/cross-front/campaigns/:campaignId/publish-to-fronts", requireAdmin, async (req, res) => {
    try {
      const { campaignId } = req.params;
      if (!isValidId(campaignId)) return res.status(400).json({ error: "Ugyldig kampanje-ID" });

      const parsed = publishCampaignsBody.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig forespørsel", details: parsed.error.flatten() });
      }
      const { targets } = parsed.data;

      const [source] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, campaignId)).limit(1);
      if (!source) return res.status(404).json({ error: "Kampanje ikke funnet" });

      // IDOR-vakt: kalleren må ha tilgang til kildens front.
      if (!(await canAccessSourceFront(req, source.frontId))) {
        return res.status(403).json({ error: "Du har ikke tilgang til denne kampanjen" });
      }

      const accessible = await getAccessibleFronts(req);
      const accessibleFrontMap = new Map(accessible.map((f) => [f.id, f]));

      for (const t of targets) {
        const front = accessibleFrontMap.get(t.frontId);
        if (!front) {
          return res.status(403).json({ error: `Du har ikke tilgang til front ${t.frontId}` });
        }
        if (source.frontId === t.frontId) {
          return res.status(400).json({ error: `Kampanjen tilhører allerede front ${front.name}` });
        }
      }

      const existingClones = await db.select({ id: adCampaigns.id, frontId: adCampaigns.frontId })
        .from(adCampaigns)
        .where(eq(adCampaigns.sourceCampaignId, campaignId));
      const existingByFront = new Map(existingClones.map((c) => [c.frontId, c.id]));

      const created: Array<{ id: string; frontId: string; name: string }> = [];
      const skipped: Array<{ frontId: string; reason: string; existingId?: string }> = [];

      for (const target of targets) {
        const front = accessibleFrontMap.get(target.frontId)!;
        if (existingByFront.has(target.frontId)) {
          skipped.push({
            frontId: target.frontId,
            reason: "already_published",
            existingId: existingByFront.get(target.frontId)!,
          });
          continue;
        }

        const baseName = target.name?.trim() || `${source.name} (${front.name})`;

        const cloneData: Record<string, unknown> = {};
        for (const f of CAMPAIGN_CLONE_FIELDS) {
          cloneData[f] = (source as Record<string, unknown>)[f];
        }
        cloneData.name = baseName;
        cloneData.frontId = target.frontId;
        cloneData.sourceCampaignId = campaignId;
        // Start alltid i draft, og null ut akkumulerte tall + delings-token.
        cloneData.status = "draft";
        cloneData.totalSpend = 0;
        cloneData.totalConversions = 0;
        cloneData.totalRevenue = 0;
        cloneData.shareToken = null;
        cloneData.partnerId = null;
        cloneData.articleId = null;
        cloneData.source = "cross_front_clone";
        const nowCreate = new Date();
        cloneData.updatedAt = nowCreate;
        // Task #1231 — Baseline for "siden forrige push" settes ved opprettelse.
        cloneData.lastAutoRepushedAt = nowCreate;

        const [inserted] = await db.insert(adCampaigns).values(cloneData as never).returning({
          id: adCampaigns.id, name: adCampaigns.name,
        });

        created.push({ id: inserted.id, frontId: target.frontId, name: inserted.name });

        await logAudit(req, "cross_front_publish", "ad_campaign", inserted.id, {
          sourceCampaignId: campaignId,
          sourceName: source.name,
          frontId: target.frontId,
          frontName: front.name,
        });
      }

      await logAudit(req, "cross_front_publish_batch", "ad_campaign", campaignId, {
        targetCount: targets.length,
        createdCount: created.length,
        skippedCount: skipped.length,
        targetFrontIds: targets.map((t) => t.frontId),
      });

      res.json({ success: true, created, skipped });
    } catch (error) {
      logger.error("CrossFront", "Publiser kampanje til fronter feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke publisere til fronter" });
    }
  });

  app.post("/api/admin/cross-front/campaigns/:campaignId/repush", requireAdmin, async (req, res) => {
    try {
      const { campaignId } = req.params;
      if (!isValidId(campaignId)) return res.status(400).json({ error: "Ugyldig kampanje-ID" });

      const targetIdsRaw = (req.body as { cloneIds?: unknown })?.cloneIds;
      const targetIds = Array.isArray(targetIdsRaw)
        ? targetIdsRaw.filter((x): x is string => typeof x === "string" && isValidId(x))
        : null;

      const [source] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, campaignId)).limit(1);
      if (!source) return res.status(404).json({ error: "Kampanje ikke funnet" });

      // IDOR-vakt: bare brukere med tilgang til kildens front kan utløse repush.
      if (!(await canAccessSourceFront(req, source.frontId))) {
        return res.status(403).json({ error: "Du har ikke tilgang til denne kampanjen" });
      }

      const allClones = await db.select().from(adCampaigns).where(eq(adCampaigns.sourceCampaignId, campaignId));
      const clones = targetIds && targetIds.length > 0
        ? allClones.filter((c) => targetIds.includes(c.id))
        : allClones;

      if (clones.length === 0) {
        return res.status(400).json({ error: "Ingen kopier å re-pushe" });
      }

      // Felter som re-pushes (ikke `name` — den bevarer per-front override).
      const REPUSH_FIELDS: ReadonlyArray<typeof CAMPAIGN_CLONE_FIELDS[number]> = CAMPAIGN_CLONE_FIELDS.filter(
        (f) => f !== "name",
      );

      // Task #1231 — Stamp `lastAutoRepushedAt` ved manuell repush også.
      const now = new Date();
      const updateData: Record<string, unknown> = { updatedAt: now, lastAutoRepushedAt: now };
      for (const f of REPUSH_FIELDS) {
        updateData[f] = (source as Record<string, unknown>)[f];
      }

      const updatedIds: string[] = [];
      for (const clone of clones) {
        await db.update(adCampaigns).set(updateData as never).where(eq(adCampaigns.id, clone.id));
        updatedIds.push(clone.id);

        await logAudit(req, "cross_front_repush", "ad_campaign", clone.id, {
          sourceCampaignId: campaignId,
          frontId: clone.frontId,
        });
      }

      await logAudit(req, "cross_front_repush_batch", "ad_campaign", campaignId, {
        cloneCount: updatedIds.length,
        cloneIds: updatedIds,
      });

      res.json({ success: true, updatedIds });
    } catch (error) {
      logger.error("CrossFront", "Re-push kampanje feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke re-pushe" });
    }
  });

  // Task #1086 — Sett auto_repush-flagget per kopi (kampanje).
  app.patch("/api/admin/cross-front/campaigns/:cloneId/auto-repush", requireAdmin, async (req, res) => {
    try {
      const { cloneId } = req.params;
      if (!isValidId(cloneId)) return res.status(400).json({ error: "Ugyldig kopi-ID" });

      const enabled = (req.body as { enabled?: unknown })?.enabled;
      if (typeof enabled !== "boolean") {
        return res.status(400).json({ error: "Forventet { enabled: boolean }" });
      }

      const [clone] = await db.select({
        id: adCampaigns.id,
        sourceCampaignId: adCampaigns.sourceCampaignId,
        frontId: adCampaigns.frontId,
      }).from(adCampaigns).where(eq(adCampaigns.id, cloneId)).limit(1);

      if (!clone) return res.status(404).json({ error: "Kopi ikke funnet" });
      if (!clone.sourceCampaignId) {
        return res.status(400).json({ error: "Denne raden er ikke en cross-front-kopi" });
      }
      const [source] = await db.select({ frontId: adCampaigns.frontId })
        .from(adCampaigns).where(eq(adCampaigns.id, clone.sourceCampaignId)).limit(1);
      if (!source || !(await canAccessSourceFront(req, source.frontId))) {
        return res.status(403).json({ error: "Ingen tilgang" });
      }

      // Task #1231 — Ikke bump `updatedAt` ved toggle (se artikkel-endepunktet).
      await db.update(adCampaigns).set({ autoRepush: enabled })
        .where(eq(adCampaigns.id, cloneId));

      await logAudit(req, "cross_front_auto_repush_toggle", "ad_campaign", cloneId, {
        sourceCampaignId: clone.sourceCampaignId,
        frontId: clone.frontId,
        enabled,
      });

      res.json({ success: true, autoRepush: enabled });
    } catch (error) {
      logger.error("CrossFront", "Toggle auto-repush (kampanje) feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere auto-repush" });
    }
  });

  // Task #1492 — Pause/gjenoppta auto-sync på en kilde-kampanje.
  app.patch("/api/admin/cross-front/campaigns/:sourceId/auto-repush-paused", requireAdmin, async (req, res) => {
    try {
      const { sourceId } = req.params;
      if (!isValidId(sourceId)) return res.status(400).json({ error: "Ugyldig kampanje-ID" });

      const paused = (req.body as { paused?: unknown })?.paused;
      if (typeof paused !== "boolean") {
        return res.status(400).json({ error: "Forventet { paused: boolean }" });
      }

      const [source] = await db.select({
        id: adCampaigns.id,
        sourceCampaignId: adCampaigns.sourceCampaignId,
        frontId: adCampaigns.frontId,
      }).from(adCampaigns).where(eq(adCampaigns.id, sourceId)).limit(1);

      if (!source) return res.status(404).json({ error: "Kampanje ikke funnet" });
      if (source.sourceCampaignId) {
        return res.status(400).json({ error: "Pause kan bare settes på kilde-kampanjen, ikke på en kopi" });
      }
      if (!(await canAccessSourceFront(req, source.frontId))) {
        return res.status(403).json({ error: "Ingen tilgang" });
      }

      // Ikke bump `updatedAt` — pause er metadata.
      await db.update(adCampaigns).set({ autoRepushPaused: paused })
        .where(eq(adCampaigns.id, sourceId));

      await logAudit(req, "cross_front_auto_repush_pause_toggle", "ad_campaign", sourceId, {
        paused,
      });

      // Task #1538 — Ack «re-push hoppet over»-varsler når auto-sync
      // skrus på igjen for denne kampanjen.
      if (paused === false) {
        try {
          const { acknowledgeOrbNotificationsByEntity } = await import("../orb-memory");
          await acknowledgeOrbNotificationsByEntity(
            "ad_campaign",
            sourceId,
            "cross_front_repush_auto_paused",
            req.session?.userId ?? null,
          );
        } catch (ackErr) {
          logger.warn("CrossFront", "Ack av repush-paused-varsler (kampanje) feilet", {
            sourceId, error: String(ackErr),
          });
        }
      }

      res.json({ success: true, autoRepushPaused: paused });
    } catch (error) {
      logger.error("CrossFront", "Toggle auto-repush pause (kampanje) feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere pause" });
    }
  });

  // ============================================================
  // Task #2116 — MARKETING FLOWS (meldings-flyt)
  // ============================================================
  //
  // Speiler kampanje-endepunktene over: list klones, opprett kopier på
  // valgte fronter (med per-front navn-override), re-push hele
  // node-grafen til eksisterende kopier, og toggle auto-repush per kopi
  // / pause på kilden. Kopier startes i draft + pauset (isActive=false)
  // for å unngå utilsiktet sending før admin har vurdert dem på den nye
  // fronten.

  app.get("/api/admin/cross-front/flows/:flowId/clones", requireAdmin, async (req, res) => {
    try {
      const { flowId } = req.params;
      if (!isValidId(flowId)) return res.status(400).json({ error: "Ugyldig flow-ID" });

      const [self] = await db.select({
        id: marketingFlows.id,
        sourceFlowId: marketingFlows.sourceFlowId,
        frontId: marketingFlows.frontId,
        autoRepushPaused: marketingFlows.autoRepushPaused,
        updatedAt: marketingFlows.updatedAt,
      }).from(marketingFlows).where(eq(marketingFlows.id, flowId)).limit(1);

      if (!self) return res.status(404).json({ error: "Flow ikke funnet" });
      if (!(await canAccessSourceFront(req, self.frontId))) {
        return res.status(403).json({ error: "Du har ikke tilgang til denne flow-en" });
      }

      const cloneRows = await db.select({
        id: marketingFlows.id,
        name: marketingFlows.name,
        status: marketingFlows.status,
        frontId: marketingFlows.frontId,
        updatedAt: marketingFlows.updatedAt,
        autoRepush: marketingFlows.autoRepush,
        lastAutoRepushedAt: marketingFlows.lastAutoRepushedAt,
      }).from(marketingFlows).where(eq(marketingFlows.sourceFlowId, flowId));

      const clones = cloneRows.map((c) => ({ ...c, lastChangedFields: [] as string[] }));

      let sourceInfo: { id: string; name: string; frontId: string | null } | null = null;
      if (self.sourceFlowId) {
        const [src] = await db.select({
          id: marketingFlows.id, name: marketingFlows.name, frontId: marketingFlows.frontId,
        }).from(marketingFlows).where(eq(marketingFlows.id, self.sourceFlowId)).limit(1);
        if (src) sourceInfo = src;
      }

      res.json({
        clones,
        source: sourceInfo,
        frontId: self.frontId ?? null,
        selfAutoRepushPaused: self.autoRepushPaused === true,
        selfUpdatedAt: self.updatedAt ?? null,
      });
    } catch (error) {
      logger.error("CrossFront", "Liste flow-kopier feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente kopier" });
    }
  });

  app.post("/api/admin/cross-front/flows/:flowId/publish-to-fronts", requireAdmin, async (req, res) => {
    try {
      const { flowId } = req.params;
      if (!isValidId(flowId)) return res.status(400).json({ error: "Ugyldig flow-ID" });

      const parsed = publishFlowsBody.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig forespørsel", details: parsed.error.flatten() });
      }
      const { targets } = parsed.data;

      const [source] = await db.select().from(marketingFlows).where(eq(marketingFlows.id, flowId)).limit(1);
      if (!source) return res.status(404).json({ error: "Flow ikke funnet" });

      if (!(await canAccessSourceFront(req, source.frontId))) {
        return res.status(403).json({ error: "Du har ikke tilgang til denne flow-en" });
      }

      const accessible = await getAccessibleFronts(req);
      const accessibleFrontMap = new Map(accessible.map((f) => [f.id, f]));

      for (const t of targets) {
        const front = accessibleFrontMap.get(t.frontId);
        if (!front) {
          return res.status(403).json({ error: `Du har ikke tilgang til front ${t.frontId}` });
        }
        if (source.frontId === t.frontId) {
          return res.status(400).json({ error: `Flow-en tilhører allerede front ${front.name}` });
        }
      }

      const existingClones = await db.select({ id: marketingFlows.id, frontId: marketingFlows.frontId })
        .from(marketingFlows)
        .where(eq(marketingFlows.sourceFlowId, flowId));
      const existingByFront = new Map(existingClones.map((c) => [c.frontId, c.id]));

      const created: Array<{ id: string; frontId: string; name: string }> = [];
      const skipped: Array<{ frontId: string; reason: string; existingId?: string }> = [];

      for (const target of targets) {
        const front = accessibleFrontMap.get(target.frontId)!;
        if (existingByFront.has(target.frontId)) {
          skipped.push({
            frontId: target.frontId,
            reason: "already_published",
            existingId: existingByFront.get(target.frontId)!,
          });
          continue;
        }

        const baseName = target.name?.trim() || `${source.name} (${front.name})`;

        const cloneData: Record<string, unknown> = {};
        for (const f of FLOW_CLONE_FIELDS) {
          cloneData[f] = (source as Record<string, unknown>)[f];
        }
        cloneData.name = baseName;
        cloneData.frontId = target.frontId;
        cloneData.sourceFlowId = flowId;
        // Start alltid i draft + pauset for å unngå utilsiktet sending.
        cloneData.status = "draft";
        cloneData.isActive = false;
        const nowCreate = new Date();
        cloneData.updatedAt = nowCreate;
        cloneData.lastAutoRepushedAt = nowCreate;

        const [inserted] = await db.insert(marketingFlows).values(cloneData as never).returning({
          id: marketingFlows.id, name: marketingFlows.name,
        });

        created.push({ id: inserted.id, frontId: target.frontId, name: inserted.name });

        await logAudit(req, "cross_front_publish", "marketing_flow", inserted.id, {
          sourceFlowId: flowId,
          sourceName: source.name,
          frontId: target.frontId,
          frontName: front.name,
        });
      }

      await logAudit(req, "cross_front_publish_batch", "marketing_flow", flowId, {
        targetCount: targets.length,
        createdCount: created.length,
        skippedCount: skipped.length,
        targetFrontIds: targets.map((t) => t.frontId),
      });

      res.json({ success: true, created, skipped });
    } catch (error) {
      logger.error("CrossFront", "Publiser flow til fronter feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke publisere til fronter" });
    }
  });

  app.post("/api/admin/cross-front/flows/:flowId/repush", requireAdmin, async (req, res) => {
    try {
      const { flowId } = req.params;
      if (!isValidId(flowId)) return res.status(400).json({ error: "Ugyldig flow-ID" });

      const targetIdsRaw = (req.body as { cloneIds?: unknown })?.cloneIds;
      const targetIds = Array.isArray(targetIdsRaw)
        ? targetIdsRaw.filter((x): x is string => typeof x === "string" && isValidId(x))
        : null;

      const [source] = await db.select().from(marketingFlows).where(eq(marketingFlows.id, flowId)).limit(1);
      if (!source) return res.status(404).json({ error: "Flow ikke funnet" });

      if (!(await canAccessSourceFront(req, source.frontId))) {
        return res.status(403).json({ error: "Du har ikke tilgang til denne flow-en" });
      }

      const allClones = await db.select().from(marketingFlows).where(eq(marketingFlows.sourceFlowId, flowId));
      const clones = targetIds && targetIds.length > 0
        ? allClones.filter((c) => targetIds.includes(c.id))
        : allClones;

      if (clones.length === 0) {
        return res.status(400).json({ error: "Ingen kopier å re-pushe" });
      }

      const REPUSH_FIELDS: ReadonlyArray<typeof FLOW_CLONE_FIELDS[number]> = FLOW_CLONE_FIELDS.filter(
        (f) => f !== "name",
      );

      const now = new Date();
      const updateData: Record<string, unknown> = { updatedAt: now, lastAutoRepushedAt: now };
      for (const f of REPUSH_FIELDS) {
        updateData[f] = (source as Record<string, unknown>)[f];
      }

      const updatedIds: string[] = [];
      for (const clone of clones) {
        await db.update(marketingFlows).set(updateData as never).where(eq(marketingFlows.id, clone.id));
        updatedIds.push(clone.id);

        await logAudit(req, "cross_front_repush", "marketing_flow", clone.id, {
          sourceFlowId: flowId,
          frontId: clone.frontId,
        });
      }

      await logAudit(req, "cross_front_repush_batch", "marketing_flow", flowId, {
        cloneCount: updatedIds.length,
        cloneIds: updatedIds,
      });

      res.json({ success: true, updatedIds });
    } catch (error) {
      logger.error("CrossFront", "Re-push flow feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke re-pushe" });
    }
  });

  app.patch("/api/admin/cross-front/flows/:cloneId/auto-repush", requireAdmin, async (req, res) => {
    try {
      const { cloneId } = req.params;
      if (!isValidId(cloneId)) return res.status(400).json({ error: "Ugyldig kopi-ID" });

      const enabled = (req.body as { enabled?: unknown })?.enabled;
      if (typeof enabled !== "boolean") {
        return res.status(400).json({ error: "Forventet { enabled: boolean }" });
      }

      const [clone] = await db.select({
        id: marketingFlows.id,
        sourceFlowId: marketingFlows.sourceFlowId,
        frontId: marketingFlows.frontId,
      }).from(marketingFlows).where(eq(marketingFlows.id, cloneId)).limit(1);

      if (!clone) return res.status(404).json({ error: "Kopi ikke funnet" });
      if (!clone.sourceFlowId) {
        return res.status(400).json({ error: "Denne raden er ikke en cross-front-kopi" });
      }
      const [source] = await db.select({ frontId: marketingFlows.frontId })
        .from(marketingFlows).where(eq(marketingFlows.id, clone.sourceFlowId)).limit(1);
      if (!source || !(await canAccessSourceFront(req, source.frontId))) {
        return res.status(403).json({ error: "Ingen tilgang" });
      }

      await db.update(marketingFlows).set({ autoRepush: enabled })
        .where(eq(marketingFlows.id, cloneId));

      await logAudit(req, "cross_front_auto_repush_toggle", "marketing_flow", cloneId, {
        sourceFlowId: clone.sourceFlowId,
        frontId: clone.frontId,
        enabled,
      });

      res.json({ success: true, autoRepush: enabled });
    } catch (error) {
      logger.error("CrossFront", "Toggle auto-repush (flow) feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere auto-repush" });
    }
  });

  app.patch("/api/admin/cross-front/flows/:sourceId/auto-repush-paused", requireAdmin, async (req, res) => {
    try {
      const { sourceId } = req.params;
      if (!isValidId(sourceId)) return res.status(400).json({ error: "Ugyldig flow-ID" });

      const paused = (req.body as { paused?: unknown })?.paused;
      if (typeof paused !== "boolean") {
        return res.status(400).json({ error: "Forventet { paused: boolean }" });
      }

      const [source] = await db.select({
        id: marketingFlows.id,
        sourceFlowId: marketingFlows.sourceFlowId,
        frontId: marketingFlows.frontId,
      }).from(marketingFlows).where(eq(marketingFlows.id, sourceId)).limit(1);

      if (!source) return res.status(404).json({ error: "Flow ikke funnet" });
      if (source.sourceFlowId) {
        return res.status(400).json({ error: "Pause kan bare settes på kilde-flow-en, ikke på en kopi" });
      }
      if (!(await canAccessSourceFront(req, source.frontId))) {
        return res.status(403).json({ error: "Ingen tilgang" });
      }

      await db.update(marketingFlows).set({ autoRepushPaused: paused })
        .where(eq(marketingFlows.id, sourceId));

      await logAudit(req, "cross_front_auto_repush_pause_toggle", "marketing_flow", sourceId, {
        paused,
      });

      res.json({ success: true, autoRepushPaused: paused });
    } catch (error) {
      logger.error("CrossFront", "Toggle auto-repush pause (flow) feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere pause" });
    }
  });

  // ============================================================
  // Task #1536 — Auto-pause-prompt telemetri + tuning
  // ============================================================

  const AUTO_PAUSE_EVENT_TYPES = [
    "auto_pause_prompt_shown",
    "auto_pause_prompt_accepted",
    "auto_pause_prompt_dismissed",
    "auto_pause_auto_triggered",
  ] as const;

  const autoPauseEventBodySchema = z.object({
    eventType: z.enum(AUTO_PAUSE_EVENT_TYPES),
    entityType: z.enum(["article", "ad_campaign"]),
    entityId: z.string().min(1),
    burstCount: z.number().int().min(0).max(1000).optional(),
    burstSpanMs: z.number().int().min(0).max(24 * 60 * 60 * 1000).optional(),
  });

  // Klienten logger her hver gang prompten vises/aksepteres/avvises eller
  // auto-pause utløses av preferansen. Vi gjør lite validering utover at
  // entityId er en kjent kilde-rad — auth via requireAdmin er tilstrekkelig
  // siden tabellen kun brukes for aggregert telemetri.
  app.post("/api/admin/cross-front/auto-pause-events", requireAdmin, async (req, res) => {
    try {
      const parsed = autoPauseEventBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig event", issues: parsed.error.flatten() });
      }
      const { eventType, entityType, entityId, burstCount, burstSpanMs } = parsed.data;
      if (!isValidId(entityId)) {
        return res.status(400).json({ error: "Ugyldig entityId" });
      }

      // Slå opp frontId fra kilden — best-effort, en NULL er greit hvis
      // raden ikke finnes (slettet midt i en burst).
      let frontId: string | null = null;
      if (entityType === "article") {
        const [row] = await db.select({ frontId: articles.frontId })
          .from(articles).where(eq(articles.id, entityId)).limit(1);
        frontId = row?.frontId ?? null;
      } else {
        const [row] = await db.select({ frontId: adCampaigns.frontId })
          .from(adCampaigns).where(eq(adCampaigns.id, entityId)).limit(1);
        frontId = row?.frontId ?? null;
      }

      const userId = req.session?.userId ?? null;
      await db.insert(crossFrontAutoPauseEvents).values({
        eventType,
        entityType,
        entityId,
        frontId,
        userId,
        burstCount: burstCount ?? null,
        burstSpanMs: burstSpanMs ?? null,
      });

      res.json({ success: true });
    } catch (error) {
      logger.error("CrossFront", "Logge auto-pause-event feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke logge event" });
    }
  });

  // Henter gjeldende tuning. Tilgjengelig for alle admins fordi klienten
  // bruker dette på artikkel-/kampanje-redigering for å vite hvilke
  // grenser som gjelder.
  app.get("/api/admin/cross-front/auto-pause-tuning", requireAdmin, async (_req, res) => {
    try {
      const tuning = await getCrossFrontAutoPauseTuning();
      res.json(tuning);
    } catch (error) {
      logger.error("CrossFront", "Hente auto-pause-tuning feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente tuning" });
    }
  });

  // Oppdater tuning. Begrenset til superadmin (users.frontId IS NULL) for
  // å unngå at en partner-admin skrur tersklene for hele plattformen.
  app.patch("/api/admin/cross-front/auto-pause-tuning", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      const [u] = await db.select({ frontId: users.frontId, email: users.email })
        .from(users).where(eq(users.id, userId)).limit(1);
      if (!u || u.frontId !== null) {
        return res.status(403).json({ error: "Kun superadmin kan endre tuning" });
      }
      const parsed = crossFrontAutoPauseTuningInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig tuning", issues: parsed.error.flatten() });
      }
      const next = await updateCrossFrontAutoPauseTuning(parsed.data, u.email ?? userId);
      await logAudit(req, "cross_front_auto_pause_tuning_update", "system_settings", "cross_front_auto_pause_tuning", {
        next,
      });
      res.json(next);
    } catch (error) {
      logger.error("CrossFront", "Oppdatere auto-pause-tuning feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere tuning" });
    }
  });

  // Aggregerte stats per uke (siste 8 uker som default). Returnerer både
  // tellere per event-type og snitt-burstCount/burstSpanMs slik at vi kan
  // se om bursts er korte og intense eller lange og glidne.
  // Task #1498 — Liste alle `cross_front_repush_auto_skipped`-rader slik
  // at editor kan se hvilke kopier auto-sync har hoppet over (typisk fordi
  // kopien er manuelt redigert siden forrige push). Joiner med
  // articles/adCampaigns + fronts for å gi lesbare navn, og filtrerer på
  // `?days=` (default 30, max 365) og valgfri `?frontId=`. Rader hvor
  // destinasjonsfronten er utilgjengelig for kalleren skjules slik at
  // partner-admins ikke får se andre fronters historikk.
  app.get("/api/admin/cross-front/auto-skipped", requireAdmin, async (req, res) => {
    try {
      const daysRaw = Number(req.query.days);
      const days = Number.isFinite(daysRaw) && daysRaw >= 1 && daysRaw <= 365
        ? Math.floor(daysRaw) : 30;
      const sinceDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const frontFilter = typeof req.query.frontId === "string" && req.query.frontId.length > 0
        ? req.query.frontId : null;

      const accessible = await getAccessibleFronts(req);
      const accessibleFrontIds = new Set(accessible.map((f) => f.id));

      const rows = await db.select({
        id: auditLogs.id,
        createdAt: auditLogs.createdAt,
        adminUser: auditLogs.adminUser,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        details: auditLogs.details,
      })
        .from(auditLogs)
        .where(and(
          eq(auditLogs.action, "cross_front_repush_auto_skipped"),
          sql`${auditLogs.createdAt} >= ${sinceDate}`,
        ))
        .orderBy(desc(auditLogs.createdAt))
        .limit(500);

      // Slå opp kopi-info pr. entityType slik at vi kan vise tittel/navn
      // og front-info uten N+1.
      const articleCloneIds = new Set<string>();
      const campaignCloneIds = new Set<string>();
      for (const r of rows) {
        if (!r.entityId) continue;
        if (r.entityType === "article") articleCloneIds.add(r.entityId);
        else if (r.entityType === "ad_campaign") campaignCloneIds.add(r.entityId);
      }

      const articleClones = articleCloneIds.size > 0
        ? await db.select({
            id: articles.id,
            title: articles.title,
            slug: articles.slug,
            frontId: articles.frontId,
            sourceArticleId: articles.sourceArticleId,
          }).from(articles).where(inArray(articles.id, Array.from(articleCloneIds)))
        : [];

      const campaignClones = campaignCloneIds.size > 0
        ? await db.select({
            id: adCampaigns.id,
            name: adCampaigns.name,
            frontId: adCampaigns.frontId,
            sourceCampaignId: adCampaigns.sourceCampaignId,
          }).from(adCampaigns).where(inArray(adCampaigns.id, Array.from(campaignCloneIds)))
        : [];

      // Slå opp kilde-titler så raden også kan vise hvilken kilde som
      // forsøkte å pushe (gir kontekst når flere kilder har samme front).
      const sourceArticleIds = new Set<string>();
      const sourceCampaignIds = new Set<string>();
      for (const c of articleClones) if (c.sourceArticleId) sourceArticleIds.add(c.sourceArticleId);
      for (const c of campaignClones) if (c.sourceCampaignId) sourceCampaignIds.add(c.sourceCampaignId);

      const sourceArticles = sourceArticleIds.size > 0
        ? await db.select({ id: articles.id, title: articles.title })
            .from(articles).where(inArray(articles.id, Array.from(sourceArticleIds)))
        : [];
      const sourceCampaigns = sourceCampaignIds.size > 0
        ? await db.select({ id: adCampaigns.id, name: adCampaigns.name })
            .from(adCampaigns).where(inArray(adCampaigns.id, Array.from(sourceCampaignIds)))
        : [];

      const allFronts = await db.select({
        id: fronts.id, name: fronts.name, slug: fronts.slug,
      }).from(fronts);
      const frontById = new Map(allFronts.map((f) => [f.id, f]));

      const articleById = new Map(articleClones.map((c) => [c.id, c]));
      const campaignById = new Map(campaignClones.map((c) => [c.id, c]));
      const sourceArticleById = new Map(sourceArticles.map((s) => [s.id, s]));
      const sourceCampaignById = new Map(sourceCampaigns.map((s) => [s.id, s]));

      type Row = {
        id: string;
        createdAt: string | null;
        entityType: "article" | "ad_campaign";
        cloneId: string | null;
        cloneTitle: string | null;
        cloneSlug: string | null;
        frontId: string | null;
        frontName: string | null;
        sourceId: string | null;
        sourceTitle: string | null;
        reason: string | null;
        cloneUpdatedAt: string | null;
        lastAutoRepushedAt: string | null;
        deepLink: string | null;
      };

      const out: Row[] = [];
      for (const r of rows) {
        if (r.entityType !== "article" && r.entityType !== "ad_campaign") continue;
        const entityType = r.entityType as "article" | "ad_campaign";
        const cloneId = r.entityId;
        const details = (r.details ?? {}) as Record<string, unknown>;

        let frontId: string | null = null;
        let cloneTitle: string | null = null;
        let cloneSlug: string | null = null;
        let sourceId: string | null = null;
        let sourceTitle: string | null = null;
        let deepLink: string | null = null;

        if (entityType === "article" && cloneId) {
          const c = articleById.get(cloneId);
          if (c) {
            frontId = c.frontId ?? null;
            cloneTitle = c.title ?? null;
            cloneSlug = c.slug ?? null;
            sourceId = c.sourceArticleId ?? null;
            const src = sourceId ? sourceArticleById.get(sourceId) : null;
            sourceTitle = src?.title ?? null;
            deepLink = `/admin/innhold/article-hub/${cloneId}#repush-audit-log`;
          } else {
            frontId = typeof details.frontId === "string" ? details.frontId : null;
            sourceId = typeof details.sourceArticleId === "string" ? details.sourceArticleId : null;
          }
        } else if (entityType === "ad_campaign" && cloneId) {
          const c = campaignById.get(cloneId);
          if (c) {
            frontId = c.frontId ?? null;
            cloneTitle = c.name ?? null;
            sourceId = c.sourceCampaignId ?? null;
            const src = sourceId ? sourceCampaignById.get(sourceId) : null;
            sourceTitle = src?.name ?? null;
            deepLink = `/admin/marked/kampanje-hub/${cloneId}#repush-audit-log`;
          } else {
            frontId = typeof details.frontId === "string" ? details.frontId : null;
            sourceId = typeof details.sourceCampaignId === "string" ? details.sourceCampaignId : null;
          }
        }

        // Auth: skjul rader for fronter brukeren ikke har tilgang til.
        // NULL-front = global pool — synlig for alle.
        if (frontId !== null && !accessibleFrontIds.has(frontId)) continue;
        if (frontFilter && frontId !== frontFilter) continue;

        const front = frontId ? frontById.get(frontId) ?? null : null;
        out.push({
          id: r.id,
          createdAt: r.createdAt ? r.createdAt.toISOString() : null,
          entityType,
          cloneId,
          cloneTitle,
          cloneSlug,
          frontId,
          frontName: front?.name ?? null,
          sourceId,
          sourceTitle,
          reason: typeof details.reason === "string" ? details.reason : null,
          cloneUpdatedAt: typeof details.cloneUpdatedAt === "string" ? details.cloneUpdatedAt : null,
          lastAutoRepushedAt: typeof details.lastAutoRepushedAt === "string" ? details.lastAutoRepushedAt : null,
          deepLink,
        });
      }

      // Front-fasetter for filter-knappene — bare fronter som faktisk har
      // skip-rader i resultatet (og som brukeren har tilgang til).
      const frontFacets = new Map<string, { id: string; name: string; count: number }>();
      for (const r of out) {
        if (!r.frontId) continue;
        const existing = frontFacets.get(r.frontId);
        if (existing) existing.count += 1;
        else frontFacets.set(r.frontId, {
          id: r.frontId,
          name: r.frontName ?? r.frontId,
          count: 1,
        });
      }

      res.json({
        rows: out,
        total: out.length,
        days,
        sinceDate: sinceDate.toISOString(),
        fronts: Array.from(frontFacets.values()).sort((a, b) => a.name.localeCompare(b.name)),
      });
    } catch (error) {
      logger.error("CrossFront", "Hente auto-skipped feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente auto-skipped historikk" });
    }
  });

  app.get("/api/admin/cross-front/auto-pause-stats", requireAdmin, async (req, res) => {
    try {
      const weeksRaw = Number(req.query.weeks);
      const weeks = Number.isFinite(weeksRaw) && weeksRaw >= 1 && weeksRaw <= 26
        ? Math.floor(weeksRaw) : 8;

      // ISO-uke-bøtter via date_trunc('week', …). En enkelt aggregat-
      // spørring returnerer {weekStart, eventType, count, avgBurstCount,
      // avgBurstSpanMs}; klienten pivoterer per uke.
      const sinceDate = new Date(Date.now() - weeks * 7 * 24 * 60 * 60 * 1000);
      const rows = await db.execute<{
        week_start: Date;
        event_type: string;
        count: string | number;
        avg_burst_count: string | number | null;
        avg_burst_span_ms: string | number | null;
      }>(sql`
        SELECT
          date_trunc('week', created_at) AS week_start,
          event_type,
          COUNT(*) AS count,
          AVG(burst_count) AS avg_burst_count,
          AVG(burst_span_ms) AS avg_burst_span_ms
        FROM cross_front_auto_pause_events
        WHERE created_at >= ${sinceDate}
        GROUP BY week_start, event_type
        ORDER BY week_start ASC, event_type ASC
      `);

      // Drizzle returns rows on .rows for raw queries.
      const list = (rows as unknown as { rows?: Array<Record<string, unknown>> }).rows
        ?? (rows as unknown as Array<Record<string, unknown>>);

      // Bygg en deterministisk rekke uker (også når en uke har 0 events).
      const weekStarts: string[] = [];
      const cursor = new Date(sinceDate);
      // Plasser cursor på mandag (ISO-uke). Postgres date_trunc('week') gir
      // mandag — speil det her ved å gå bakover til mandag.
      const day = cursor.getUTCDay();
      const daysFromMonday = (day + 6) % 7;
      cursor.setUTCDate(cursor.getUTCDate() - daysFromMonday);
      cursor.setUTCHours(0, 0, 0, 0);
      const nowMonday = new Date();
      const todayDay = nowMonday.getUTCDay();
      const todayFromMonday = (todayDay + 6) % 7;
      nowMonday.setUTCDate(nowMonday.getUTCDate() - todayFromMonday);
      nowMonday.setUTCHours(0, 0, 0, 0);
      while (cursor.getTime() <= nowMonday.getTime()) {
        weekStarts.push(cursor.toISOString().slice(0, 10));
        cursor.setUTCDate(cursor.getUTCDate() + 7);
      }

      type WeekBucket = {
        weekStart: string;
        shown: number;
        accepted: number;
        dismissed: number;
        autoTriggered: number;
        avgBurstCount: number | null;
        avgBurstSpanMs: number | null;
      };
      const byWeek = new Map<string, WeekBucket>();
      for (const w of weekStarts) {
        byWeek.set(w, {
          weekStart: w,
          shown: 0,
          accepted: 0,
          dismissed: 0,
          autoTriggered: 0,
          avgBurstCount: null,
          avgBurstSpanMs: null,
        });
      }

      // Snitt-akkumulator: vi har AVG per (week, eventType). For å få ett
      // snitt per uke vekter vi med count og slår sammen shown + auto_triggered
      // (de eneste eventene som har burst-data).
      const weightedSum = new Map<string, { count: number; sumBurst: number; sumSpan: number }>();

      for (const row of list ?? []) {
        const ws = row.week_start instanceof Date
          ? row.week_start.toISOString().slice(0, 10)
          : new Date(row.week_start as string).toISOString().slice(0, 10);
        const bucket = byWeek.get(ws) ?? {
          weekStart: ws,
          shown: 0,
          accepted: 0,
          dismissed: 0,
          autoTriggered: 0,
          avgBurstCount: null,
          avgBurstSpanMs: null,
        };
        byWeek.set(ws, bucket);
        const count = Number(row.count) || 0;
        const eventType = String(row.event_type);
        if (eventType === "auto_pause_prompt_shown") bucket.shown += count;
        else if (eventType === "auto_pause_prompt_accepted") bucket.accepted += count;
        else if (eventType === "auto_pause_prompt_dismissed") bucket.dismissed += count;
        else if (eventType === "auto_pause_auto_triggered") bucket.autoTriggered += count;

        if (eventType === "auto_pause_prompt_shown" || eventType === "auto_pause_auto_triggered") {
          const avgBurst = row.avg_burst_count != null ? Number(row.avg_burst_count) : 0;
          const avgSpan = row.avg_burst_span_ms != null ? Number(row.avg_burst_span_ms) : 0;
          const w = weightedSum.get(ws) ?? { count: 0, sumBurst: 0, sumSpan: 0 };
          w.count += count;
          w.sumBurst += avgBurst * count;
          w.sumSpan += avgSpan * count;
          weightedSum.set(ws, w);
        }
      }

      for (const [ws, w] of weightedSum.entries()) {
        const bucket = byWeek.get(ws);
        if (bucket && w.count > 0) {
          bucket.avgBurstCount = w.sumBurst / w.count;
          bucket.avgBurstSpanMs = w.sumSpan / w.count;
        }
      }

      const buckets: WeekBucket[] = Array.from(byWeek.values())
        .sort((a, b) => a.weekStart.localeCompare(b.weekStart));

      // Totals på toppen for raskt overblikk.
      const totals = buckets.reduce((acc, b) => ({
        shown: acc.shown + b.shown,
        accepted: acc.accepted + b.accepted,
        dismissed: acc.dismissed + b.dismissed,
        autoTriggered: acc.autoTriggered + b.autoTriggered,
      }), { shown: 0, accepted: 0, dismissed: 0, autoTriggered: 0 });

      const totalBurstWeighted = buckets.reduce((acc, b) => {
        const burstCount = b.shown + b.autoTriggered;
        if (burstCount > 0 && b.avgBurstCount != null && b.avgBurstSpanMs != null) {
          acc.count += burstCount;
          acc.sumBurst += b.avgBurstCount * burstCount;
          acc.sumSpan += b.avgBurstSpanMs * burstCount;
        }
        return acc;
      }, { count: 0, sumBurst: 0, sumSpan: 0 });

      const totalsAvgBurstCount = totalBurstWeighted.count > 0
        ? totalBurstWeighted.sumBurst / totalBurstWeighted.count : null;
      const totalsAvgBurstSpanMs = totalBurstWeighted.count > 0
        ? totalBurstWeighted.sumSpan / totalBurstWeighted.count : null;

      res.json({
        weeks: buckets,
        totals: {
          ...totals,
          avgBurstCount: totalsAvgBurstCount,
          avgBurstSpanMs: totalsAvgBurstSpanMs,
        },
        rangeWeeks: weeks,
        sinceDate: sinceDate.toISOString(),
      });
    } catch (error) {
      logger.error("CrossFront", "Hente auto-pause-stats feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });
}
