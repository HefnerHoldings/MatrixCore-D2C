// Admin-API for konverterings-konfigurasjon (exit-intent, segment-hero)
// per front. GET henter (front-spesifikk med global fallback), PUT
// lagrer (oppretter eller oppdaterer raden). Payload-form valideres mot
// kontrakt-skjemaene i `shared/contracts/storefront-v1.ts`.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { eq, and, isNull } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { requireAdmin } from "../auth";
import { frontConversionConfig } from "@shared/schema";
import { exitIntentConfig, segmentHeroVariant, quizConfig } from "@shared/contracts/storefront-v1";

const referralCardConfig = z.object({
  enabled: z.boolean().default(true),
  headerColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  bodyColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  textColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  logoUrl: z.string().url().nullable().optional(),
  headerImageUrl: z.string().url().nullable().optional(),
  brandName: z.string().max(60).optional(),
  rewardText: z.string().max(140).optional(),
});
import { ensureConversionConfigTable } from "../services/conversion-config-ensure";
import { markSlotConfigured } from "../services/design-progress-scanner";

const TAG = "ConversionConfig";

const segmentHeroPayload = z.object({
  enabled: z.boolean(),
  variants: z.object({
    anonymous: segmentHeroVariant,
    returning: segmentHeroVariant.nullable().optional(),
    subscriber: segmentHeroVariant.nullable().optional(),
  }),
});

const PAYLOAD_SCHEMAS = {
  exit_intent: exitIntentConfig,
  segment_hero: segmentHeroPayload,
  quiz: quizConfig,
  referral_card: referralCardConfig,
} as const;
type ConfigKey = keyof typeof PAYLOAD_SCHEMAS;

function isConfigKey(s: string): s is ConfigKey {
  return s === "exit_intent" || s === "segment_hero" || s === "quiz" || s === "referral_card";
}

async function loadConfig(frontId: string | null, key: ConfigKey): Promise<unknown | null> {
  await ensureConversionConfigTable();
  const where = frontId
    ? and(eq(frontConversionConfig.frontId, frontId), eq(frontConversionConfig.configKey, key))
    : and(isNull(frontConversionConfig.frontId), eq(frontConversionConfig.configKey, key));
  const [row] = await db.select().from(frontConversionConfig).where(where).limit(1);
  return row ? row.payload : null;
}

async function loadConfigWithMeta(
  frontId: string | null,
  key: ConfigKey,
): Promise<{ payload: unknown; updatedAt: Date | null } | null> {
  await ensureConversionConfigTable();
  const where = frontId
    ? and(eq(frontConversionConfig.frontId, frontId), eq(frontConversionConfig.configKey, key))
    : and(isNull(frontConversionConfig.frontId), eq(frontConversionConfig.configKey, key));
  const [row] = await db.select().from(frontConversionConfig).where(where).limit(1);
  return row ? { payload: row.payload, updatedAt: row.updatedAt ?? null } : null;
}

export async function readConversionConfig(
  frontId: string | null,
  key: ConfigKey,
): Promise<unknown | null> {
  const own = frontId ? await loadConfig(frontId, key) : null;
  if (own) return own;
  return loadConfig(null, key);
}

export async function readConversionConfigWithMeta(
  frontId: string | null,
  key: ConfigKey,
): Promise<{ payload: unknown; updatedAt: Date | null } | null> {
  const own = frontId ? await loadConfigWithMeta(frontId, key) : null;
  if (own) return own;
  return loadConfigWithMeta(null, key);
}

export function registerConversionConfigRoutes(app: Express): void {
  // GET /api/admin/conversion-config?frontId=...
  app.get("/api/admin/conversion-config", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureConversionConfigTable();
      const frontId = (req.query.frontId as string | undefined) || null;
      const exit = await readConversionConfig(frontId, "exit_intent");
      const hero = await readConversionConfig(frontId, "segment_hero");
      const quiz = await readConversionConfig(frontId, "quiz");
      res.json({ frontId, exit_intent: exit, segment_hero: hero, quiz });
    } catch (err) {
      logger.error(TAG, "GET conversion-config failed", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // PUT /api/admin/conversion-config/:key  body: { frontId?, payload }
  app.put("/api/admin/conversion-config/:key", requireAdmin, async (req: Request, res: Response) => {
    try {
      const key = req.params.key;
      if (!isConfigKey(key)) {
        res.status(400).json({ error: "bad_request", message: `Ukjent config_key: ${key}` });
        return;
      }
      const body = z.object({
        frontId: z.string().nullable().optional(),
        payload: z.unknown(),
      }).parse(req.body);
      const validated = PAYLOAD_SCHEMAS[key].parse(body.payload);
      await ensureConversionConfigTable();
      const frontId = body.frontId ?? null;
      const actor = (req as { user?: { id?: string } }).user?.id ?? null;

      const existing = await loadConfig(frontId, key);
      if (existing) {
        const where = frontId
          ? and(eq(frontConversionConfig.frontId, frontId), eq(frontConversionConfig.configKey, key))
          : and(isNull(frontConversionConfig.frontId), eq(frontConversionConfig.configKey, key));
        await db.update(frontConversionConfig)
          .set({ payload: validated as object, updatedBy: actor, updatedAt: new Date() })
          .where(where);
      } else {
        await db.insert(frontConversionConfig).values({
          frontId,
          configKey: key,
          payload: validated as object,
          updatedBy: actor,
        });
      }
      // Task #774 — Designer-Oversikt: marker tilhørende slot som
      // "configured" så fremdrifts-tabellen oppdateres umiddelbart ved
      // publisering, uten å måtte vente på neste batch-skann. Idempotent.
      if (frontId) {
        try {
          await markSlotConfigured({
            frontId,
            surface: `block:${key}`,
            slotId: key,
            updatedBy: actor,
          });
        } catch (e) {
          logger.warn(TAG, "markSlotConfigured failed", { err: String(e), key });
        }
      }
      res.json({ ok: true, frontId, configKey: key, payload: validated });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "bad_request", details: err.issues });
        return;
      }
      logger.error(TAG, "PUT conversion-config failed", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });
}
