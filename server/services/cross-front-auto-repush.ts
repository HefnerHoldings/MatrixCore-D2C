// Task #1086 — Auto-re-push når kilden oppdateres.
//
// Når en editor lagrer en endring på en kilde-artikkel eller -kampanje,
// finner vi alle kopier som har `auto_repush = true` og kopierer
// innholds-feltene videre til dem (samme felter som det manuelle
// re-push-endepunktet i `cross-front-publishing.ts`).
//
// Per-front overrides bevares:
//   - artikler: title, slug, featuredImageUrl
//   - kampanjer: name
//
// Audit-loggen får én rad per kopi med action `cross_front_repush_auto`
// (skilt fra det manuelle `cross_front_repush` slik at sporing kan filtrere
// på automatiske triggere).
//
// Task #1231 — Hopp over kopier som er manuelt redigert siden forrige push.
// Vi sammenligner `clone.updatedAt` mot `clone.lastAutoRepushedAt`. Hvis
// kopien har blitt endret etter forrige push (manuell eller automatisk),
// hopper vi over for å unngå stille datatap, og logger
// `cross_front_repush_auto_skipped` i audit-loggen. Editor får advarsel i
// CrossFrontSyncIndicator og kan re-pushe manuelt for å overstyre.
//
// Task #1493 — Beregn diff per kopi før oppdatering, slik at audit-raden
// `cross_front_repush_auto` får `changedFields: string[]` med presis liste
// over hvilke felter som faktisk ble overskrevet. Hvis ingen felter har
// endret seg hopper vi helt over kopien (ingen DB-skriving, ingen audit,
// ingen «Auto-pushet …»-toast). UI viser listen som «Sist synket: tittel,
// brødtekst, FAQ» under hver kopi i CrossFrontSyncIndicator.

import type { Request } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { adCampaigns, articles } from "@shared/schema";
import { logAudit } from "../audit";
import { logger } from "../logger";

// Holdes i synk med ARTICLE_CLONE_FIELDS i routes/cross-front-publishing.ts.
// Title/slug/featuredImageUrl er bevisst utelatt — disse er per-front
// overrides og skal ikke overskrives av auto-repush.
const ARTICLE_AUTO_REPUSH_FIELDS = [
  "excerpt", "content", "metaTitle", "metaDescription", "keywords",
  "categoryId", "featuredImageAlt", "ctaHeadline", "ctaSubheadline",
  "ctaCallToAction", "canonicalUrl", "ogTitle", "ogDescription", "ogImage",
  "twitterTitle", "twitterDescription", "twitterImage", "shortAnswer",
  "faqSchema", "definitions", "howToSteps", "citations",
  "articleInternalLinks", "articleExternalLinks", "searchPhrase",
] as const;

// Holdes i synk med CAMPAIGN_CLONE_FIELDS minus `name`.
const CAMPAIGN_AUTO_REPUSH_FIELDS = [
  "objective", "platform", "targetAudience", "budget", "budgetType",
  "startDate", "endDate", "notes", "goalType", "goalValue", "utmSource",
  "utmMedium", "pricingModel", "costPerUnit", "suggestedAngles",
] as const;

// En kopi anses som lokalt redigert hvis `updatedAt` er nyere enn
// `lastAutoRepushedAt`. NULL i lastAutoRepushedAt betraktes konservativt
// som "ukjent baseline" — vi hopper over for å unngå stille datatap. Nye
// kopier får baseline ved opprettelse, og migrasjon 0028 backfiller
// eksisterende kopier til created_at, så NULL skal i praksis aldri oppstå
// på en ekte cross-front-kopi etter migrasjon.
function hasLocalEditsSinceLastPush(
  updatedAt: Date | null | undefined,
  lastAutoRepushedAt: Date | null | undefined,
): boolean {
  if (!lastAutoRepushedAt) return true;
  if (!updatedAt) return false;
  // Liten toleranse (1 sek) for å unngå falske positiver fra millisekund-
  // forskjeller når rad oppdateres samtidig som timestamp settes.
  return updatedAt.getTime() > lastAutoRepushedAt.getTime() + 1000;
}

// Task #1493 — Sammenlign to verdier dypt nok til å fange opp endringer i
// både primitiver, datoer og JSON-strukturer (faqSchema, definitions, etc.).
// Vi normaliserer null/undefined til samme verdi og bruker JSON-stringify
// for objekter/arrays — alle innholds-feltene som auto-pushes er enten
// skalarer, ISO-strenger eller serialiserbare strukturer.
function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  if (a instanceof Date || b instanceof Date) {
    const ta = a instanceof Date ? a.getTime() : new Date(a as string).getTime();
    const tb = b instanceof Date ? b.getTime() : new Date(b as string).getTime();
    return ta === tb;
  }
  if (typeof a === "object" || typeof b === "object") {
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch {
      return false;
    }
  }
  return false;
}

function computeChangedFields<F extends string>(
  source: Record<string, unknown>,
  clone: Record<string, unknown>,
  fields: ReadonlyArray<F>,
): F[] {
  const changed: F[] = [];
  for (const f of fields) {
    if (!valuesEqual(source[f], clone[f])) changed.push(f);
  }
  return changed;
}

// Task #1230 — Returnerer antall kopier som faktisk ble pushet (skipper
// teller ikke). Brukes av CrossFrontSyncIndicator-pollen til å trigge en
// kort toast når auto-sync har forplantet seg.
export async function autoRepushArticle(req: Request, sourceId: string): Promise<number> {
  try {
    const [source] = await db.select().from(articles).where(eq(articles.id, sourceId)).limit(1);
    if (!source) return 0;

    // Task #1492 — Hvis editor har pauset auto-sync på kilden, hopp over
    // alle pushes uavhengig av per-kopi `autoRepush`-flagg. Logg én
    // sammendrags-rad for sporbarhet (bare når det faktisk finnes kopier
    // som ville blitt pushet, så vi ikke spammer audit-loggen).
    if (source.autoRepushPaused === true) {
      const clones = await db.select({ id: articles.id, autoRepush: articles.autoRepush })
        .from(articles)
        .where(eq(articles.sourceArticleId, sourceId));
      const eligibleCount = clones.filter((c) => c.autoRepush === true).length;
      if (eligibleCount > 0) {
        await logAudit(req, "cross_front_repush_auto_paused", "article", sourceId, {
          sourceArticleId: sourceId,
          skippedCount: eligibleCount,
          reason: "source_paused",
        });
      }
      return 0;
    }

    const clones = await db.select()
      .from(articles)
      .where(eq(articles.sourceArticleId, sourceId));
    const eligible = clones.filter((c) => c.autoRepush === true);
    if (eligible.length === 0) return 0;

    const sourceRecord = source as Record<string, unknown>;

    let pushed = 0;
    for (const clone of eligible) {
      try {
        if (hasLocalEditsSinceLastPush(clone.updatedAt, clone.lastAutoRepushedAt)) {
          // Kopien er manuelt redigert siden forrige push — hopp over.
          await logAudit(req, "cross_front_repush_auto_skipped", "article", clone.id, {
            sourceArticleId: sourceId,
            frontId: clone.frontId,
            reason: "local_edits_since_last_push",
            cloneUpdatedAt: clone.updatedAt?.toISOString() ?? null,
            lastAutoRepushedAt: clone.lastAutoRepushedAt?.toISOString() ?? null,
          });
          continue;
        }

        // Task #1493 — Beregn diff først. Hvis ingen felter har endret seg
        // unngår vi både DB-skriving og audit-rad (ingen falsk «Auto-pushet
        // …»-toast i indikatoren).
        const changedFields = computeChangedFields(
          sourceRecord,
          clone as unknown as Record<string, unknown>,
          ARTICLE_AUTO_REPUSH_FIELDS,
        );
        if (changedFields.length === 0) continue;

        const update: Record<string, unknown> = {};
        for (const f of changedFields) update[f] = sourceRecord[f];

        const now = new Date();
        await db.update(articles)
          .set({ ...update, updatedAt: now, lastAutoRepushedAt: now } as never)
          .where(eq(articles.id, clone.id));
        pushed += 1;
        await logAudit(req, "cross_front_repush_auto", "article", clone.id, {
          sourceArticleId: sourceId,
          frontId: clone.frontId,
          trigger: "source_updated",
          changedFields,
        });
      } catch (err) {
        // Én kopi som feiler skal ikke stoppe de andre — log og fortsett.
        logger.error("CrossFrontAutoRepush", "Auto-repush av artikkel-kopi feilet", {
          sourceId, cloneId: clone.id, error: String(err),
        });
      }
    }
    return pushed;
  } catch (err) {
    logger.error("CrossFrontAutoRepush", "Auto-repush artikkel feilet", {
      sourceId, error: String(err),
    });
    return 0;
  }
}

export async function autoRepushCampaign(req: Request, sourceId: string): Promise<number> {
  try {
    const [source] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, sourceId)).limit(1);
    if (!source) return 0;

    // Task #1492 — Pause på kilden stopper alle auto-pushes.
    if (source.autoRepushPaused === true) {
      const clones = await db.select({ id: adCampaigns.id, autoRepush: adCampaigns.autoRepush })
        .from(adCampaigns)
        .where(eq(adCampaigns.sourceCampaignId, sourceId));
      const eligibleCount = clones.filter((c) => c.autoRepush === true).length;
      if (eligibleCount > 0) {
        await logAudit(req, "cross_front_repush_auto_paused", "ad_campaign", sourceId, {
          sourceCampaignId: sourceId,
          skippedCount: eligibleCount,
          reason: "source_paused",
        });
      }
      return 0;
    }

    const clones = await db.select()
      .from(adCampaigns)
      .where(eq(adCampaigns.sourceCampaignId, sourceId));
    const eligible = clones.filter((c) => c.autoRepush === true);
    if (eligible.length === 0) return 0;

    const sourceRecord = source as Record<string, unknown>;

    let pushed = 0;
    for (const clone of eligible) {
      try {
        if (hasLocalEditsSinceLastPush(clone.updatedAt, clone.lastAutoRepushedAt)) {
          await logAudit(req, "cross_front_repush_auto_skipped", "ad_campaign", clone.id, {
            sourceCampaignId: sourceId,
            frontId: clone.frontId,
            reason: "local_edits_since_last_push",
            cloneUpdatedAt: clone.updatedAt?.toISOString() ?? null,
            lastAutoRepushedAt: clone.lastAutoRepushedAt?.toISOString() ?? null,
          });
          continue;
        }

        // Task #1493 — Diff-beregning før push, samme logikk som artikler.
        const changedFields = computeChangedFields(
          sourceRecord,
          clone as unknown as Record<string, unknown>,
          CAMPAIGN_AUTO_REPUSH_FIELDS,
        );
        if (changedFields.length === 0) continue;

        const update: Record<string, unknown> = {};
        for (const f of changedFields) update[f] = sourceRecord[f];

        const now = new Date();
        await db.update(adCampaigns)
          .set({ ...update, updatedAt: now, lastAutoRepushedAt: now } as never)
          .where(eq(adCampaigns.id, clone.id));
        pushed += 1;
        await logAudit(req, "cross_front_repush_auto", "ad_campaign", clone.id, {
          sourceCampaignId: sourceId,
          frontId: clone.frontId,
          trigger: "source_updated",
          changedFields,
        });
      } catch (err) {
        logger.error("CrossFrontAutoRepush", "Auto-repush av kampanje-kopi feilet", {
          sourceId, cloneId: clone.id, error: String(err),
        });
      }
    }
    return pushed;
  } catch (err) {
    logger.error("CrossFrontAutoRepush", "Auto-repush kampanje feilet", {
      sourceId, error: String(err),
    });
    return 0;
  }
}
