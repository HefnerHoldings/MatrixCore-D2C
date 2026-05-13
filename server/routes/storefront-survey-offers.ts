// Storefront-routes for Tilbake-komme-flyt.
//
// Token-låste endepunkter for åpne tilbud + UGC-opplasting + intervju-intent.
// Ingen sesjon kreves — kunden autentiseres via HMAC-resume-token.
//
//   GET   /api/storefront/v1/survey-offer/:token             → metadata
//   POST  /api/storefront/v1/survey-offer/:token/upload-url  → presigned URL
//   POST  /api/storefront/v1/survey-offer/:token/submit-ugc  → registrer fil
//   POST  /api/storefront/v1/survey-offer/:token/submit-interview

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  surveyOpenOffers,
  surveyUgcSubmissions,
  surveyInterviewIntents,
  UGC_LIMITS,
} from "@shared/schema";
import { ensureSurveyOfferTables } from "../services/survey-offers-ensure";
import { verifyResumeToken } from "../services/survey-resume-token";
import {
  loadOpenOfferByTokenId,
  enqueueUgcForApproval,
  enqueueInterviewForApproval,
  OFFER_REWARDS_ORE,
} from "../services/survey-offers-service";
import { ObjectStorageService } from "../replit_integrations/object_storage/objectStorage";
import { prescreenImage, prescreenVideoHeuristic } from "../services/survey-ai-prescreen";

const TAG = "StorefrontSurveyOffers";

const submitUgcBody = z.object({
  uploadUrl: z.string().url().min(1),
  kind: z.enum(["image", "video"]),
  mimeType: z.string().min(1).max(120).optional(),
  fileSizeBytes: z.number().int().min(0).max(2_000_000_000).optional(),
  consentText: z.boolean(),
  imageDataUrl: z.string().min(1).optional(), // valgfri base64 brukt til AI-prescreen
});

const submitInterviewBody = z.object({
  preferredChannel: z.enum(["phone", "video", "inperson"]).optional(),
  availability: z.string().max(500).optional(),
  notes: z.string().max(2000).optional(),
});

async function resolveToken(token: string) {
  const tokenId = verifyResumeToken(token);
  if (!tokenId) return { ok: false as const, status: 401, error: "ugyldig_token" };
  const result = await loadOpenOfferByTokenId(tokenId);
  if (!result.ok) return { ok: false as const, status: result.status, error: result.error };
  return { ok: true as const, offer: result.offer, surveyTitle: result.surveyTitle };
}

export function registerStorefrontSurveyOffersRoutes(app: Express): void {
  app.get("/api/storefront/v1/survey-offer/:token", async (req: Request, res: Response) => {
    try {
      await ensureSurveyOfferTables();
      const r = await resolveToken(req.params.token);
      if (!r.ok) return res.status(r.status).json({ error: r.error });
      res.json({
        offer: {
          id: r.offer.id,
          offerType: r.offer.offerType,
          rewardOre: r.offer.rewardOre,
          status: r.offer.status,
          expiresAt: r.offer.expiresAt,
          surveyTitle: r.surveyTitle,
        },
      });
    } catch (e) {
      logger.error(TAG, "metadata feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/storefront/v1/survey-offer/:token/upload-url", async (req: Request, res: Response) => {
    try {
      const r = await resolveToken(req.params.token);
      if (!r.ok) return res.status(r.status).json({ error: r.error });
      if (r.offer.offerType === "interview") {
        return res.status(400).json({ error: "tilbudet_krever_ikke_opplasting" });
      }
      const objectStorage = new ObjectStorageService();
      const { uploadRequiredHeadersFor } = await import(
        "../replit_integrations/object_storage/objectStorage"
      );
      const uploadUrl = await objectStorage.getObjectEntityUploadURL("survey_ugc");
      // Task #2230 — Klienten må sende `x-goog-meta-source` ved PUT.
      res.json({ uploadUrl, requiredHeaders: uploadRequiredHeadersFor("survey_ugc") });
    } catch (e) {
      logger.error(TAG, "upload-url feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/storefront/v1/survey-offer/:token/submit-ugc", async (req: Request, res: Response) => {
    try {
      const r = await resolveToken(req.params.token);
      if (!r.ok) return res.status(r.status).json({ error: r.error });
      const body = submitUgcBody.parse(req.body);
      if (r.offer.offerType !== body.kind) {
        return res.status(400).json({ error: "kind_mismatch", expected: r.offer.offerType });
      }
      if (!body.consentText) {
        return res.status(400).json({ error: "samtykke_kreves" });
      }

      // Håndhev mime/size på serveren — frontend-data er kun et hint.
      const limits = UGC_LIMITS[body.kind];
      const allowed = limits.allowedMimes as readonly string[];
      if (body.mimeType && !allowed.includes(body.mimeType)) {
        return res.status(400).json({ error: "ugyldig_filtype", allowed });
      }
      if (body.fileSizeBytes != null && body.fileSizeBytes > limits.maxBytes) {
        return res.status(400).json({ error: "fil_for_stor", maxBytes: limits.maxBytes });
      }

      const objectStorage = new ObjectStorageService();
      const objectPath = objectStorage.normalizeObjectEntityPath(body.uploadUrl);

      // Verifiser objektet i Object Storage — sjekk faktisk størrelse + content-type.
      try {
        const file = await objectStorage.getObjectEntityFile(objectPath);
        const [meta] = await file.getMetadata();
        const actualSize = Number(meta.size ?? 0);
        const actualMime = String(meta.contentType ?? "").toLowerCase();
        if (actualSize > limits.maxBytes) {
          return res.status(400).json({ error: "fil_for_stor", maxBytes: limits.maxBytes });
        }
        if (actualMime && !allowed.includes(actualMime)) {
          return res.status(400).json({ error: "ugyldig_filtype", allowed, actual: actualMime });
        }
        // Korriger body med faktiske verdier slik at vi lagrer sannheten.
        body.fileSizeBytes = actualSize || body.fileSizeBytes;
        if (actualMime) body.mimeType = actualMime;
      } catch (err) {
        logger.warn(TAG, "object metadata-sjekk feilet", { err: String(err) });
        return res.status(400).json({ error: "fil_ikke_tilgjengelig" });
      }

      // Best-effort AI prescreen — feil i kallet stopper ikke innsendingen.
      let prescreen: { score: number; label: string; notes: unknown } | null = null;
      try {
        if (body.kind === "image" && body.imageDataUrl) {
          const result = await prescreenImage({ imageDataUrl: body.imageDataUrl });
          if (result) prescreen = { score: result.score, label: result.label, notes: result.notes };
        } else if (body.kind === "video") {
          const result = prescreenVideoHeuristic({
            fileSizeBytes: body.fileSizeBytes ?? null,
            mimeType: body.mimeType ?? null,
          });
          prescreen = { score: result.score, label: result.label, notes: result.notes };
        }
      } catch (err) {
        logger.warn(TAG, "prescreen feilet (ignorert)", { err: String(err) });
      }

      const [submission] = await db
        .insert(surveyUgcSubmissions)
        .values({
          offerId: r.offer.id,
          kind: body.kind,
          objectPath,
          mimeType: body.mimeType ?? null,
          fileSizeBytes: body.fileSizeBytes ?? null,
          consentText: body.consentText,
        })
        .returning();
      if (prescreen) {
        await db
          .update(surveyUgcSubmissions)
          .set({
            aiPrescreenScore: prescreen.score,
            aiPrescreenLabel: prescreen.label,
            aiPrescreenNotes: prescreen.notes as Record<string, unknown>,
          })
          .where(eq(surveyUgcSubmissions.id, submission.id));
      }
      await db
        .update(surveyOpenOffers)
        .set({ status: "submitted", submittedAt: new Date() })
        .where(eq(surveyOpenOffers.id, r.offer.id));
      await enqueueUgcForApproval({ offer: r.offer, submissionId: submission.id });
      res.json({ ok: true, submissionId: submission.id });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "submit-ugc feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/storefront/v1/survey-offer/:token/submit-interview", async (req: Request, res: Response) => {
    try {
      const r = await resolveToken(req.params.token);
      if (!r.ok) return res.status(r.status).json({ error: r.error });
      if (r.offer.offerType !== "interview") {
        return res.status(400).json({ error: "tilbudet_er_ikke_intervju" });
      }
      const body = submitInterviewBody.parse(req.body);
      const [intent] = await db
        .insert(surveyInterviewIntents)
        .values({
          offerId: r.offer.id,
          preferredChannel: body.preferredChannel ?? null,
          availability: body.availability ?? null,
          notes: body.notes ?? null,
        })
        .returning();
      await db
        .update(surveyOpenOffers)
        .set({ status: "submitted", submittedAt: new Date() })
        .where(eq(surveyOpenOffers.id, r.offer.id));
      await enqueueInterviewForApproval({ offer: r.offer, intentId: intent.id });
      res.json({ ok: true, intentId: intent.id });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "submit-interview feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });
}

// Eksporteres for å gjøre default-belønningen tilgjengelig for frontend
// hvis serveren senere ønsker å eksponere tabellen via en config-route.
export { OFFER_REWARDS_ORE };
