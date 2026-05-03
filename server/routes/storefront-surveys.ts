// Storefront-renderer-API for token-låste undersøkelser.
//
//   GET  /api/storefront/v1/survey/:token         → henter graf + state
//   POST /api/storefront/v1/survey/:token/state   → lagre fremdrift (cross-device)
//   POST /api/storefront/v1/survey/:token/submit  → ferdigstill innsending
//
// Tokenet er et HMAC-signert engangs-token (`tokenId.signature`). Vi
// validerer signatur, slår opp invitasjon, sjekker status/expiry og
// henter immutable versjon-snapshot. State lagres på invitasjonen som
// jsonb slik at samme lenke kan åpnes på desktop og mobil i tur og orden.
// Feature-flagget `survey_builder` håndheves per front på alle ruter.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  surveyInvitations,
  surveyVersions,
  surveys,
  surveyResponses,
} from "@shared/schema";
import { ensureSurveyTables } from "../services/surveys-ensure";
import { verifySurveyToken } from "../services/survey-token";
import { isFrontFeatureEnabled } from "../services/front-features";

const TAG = "StorefrontSurveys";

const stateBody = z.object({
  state: z.record(z.string(), z.unknown()),
});

const submitBody = z.object({
  starScores: z.record(z.string(), z.number().int().min(1).max(5)).default({}),
  freeText: z.record(z.string(), z.string().max(4000)).default({}),
  choices: z.record(z.string(), z.union([z.string(), z.array(z.string())])).default({}),
});

type LoadResult =
  | { error: "invalid_token" | "not_found" | "already_answered" | "expired" | "version_missing" | "feature_disabled"; status: number }
  | { invitation: typeof surveyInvitations.$inferSelect; version: typeof surveyVersions.$inferSelect; survey: typeof surveys.$inferSelect | undefined };

async function loadByToken(token: string): Promise<LoadResult> {
  const tokenId = verifySurveyToken(token);
  if (!tokenId) return { error: "invalid_token", status: 410 };
  const [invitation] = await db.select().from(surveyInvitations)
    .where(eq(surveyInvitations.tokenId, tokenId));
  if (!invitation) return { error: "not_found", status: 404 };

  // Feature-flagget må være på for fronten som eier invitasjonen.
  try {
    const enabled = await isFrontFeatureEnabled(invitation.frontId, "survey_builder");
    if (!enabled) return { error: "feature_disabled", status: 403 };
  } catch {
    return { error: "feature_disabled", status: 503 };
  }

  if (invitation.status === "answered") return { error: "already_answered", status: 410 };
  if (invitation.status === "expired") return { error: "expired", status: 410 };
  if (new Date(invitation.expiresAt).getTime() < Date.now()) {
    await db.update(surveyInvitations).set({ status: "expired" })
      .where(eq(surveyInvitations.id, invitation.id));
    return { error: "expired", status: 410 };
  }
  const [version] = await db.select().from(surveyVersions)
    .where(eq(surveyVersions.id, invitation.versionId));
  if (!version) return { error: "version_missing", status: 410 };
  const [survey] = await db.select().from(surveys).where(eq(surveys.id, invitation.surveyId));
  return { invitation, version, survey };
}

export function registerStorefrontSurveysRoutes(app: Express): void {
  let ensured = false;
  async function ensure() {
    if (ensured) return;
    await ensureSurveyTables();
    ensured = true;
  }

  app.get("/api/storefront/v1/survey/:token", async (req: Request, res: Response) => {
    try {
      await ensure();
      const result = await loadByToken(req.params.token);
      if ("error" in result) return res.status(result.status).json({ error: result.error });
      const { invitation, version, survey } = result;
      if (invitation.status === "pending" || invitation.status === "sent") {
        await db.update(surveyInvitations).set({
          status: "opened",
          openedAt: invitation.openedAt ?? new Date(),
        }).where(eq(surveyInvitations.id, invitation.id));
      }
      res.json({
        survey: {
          id: survey?.id,
          title: survey?.title ?? "",
          description: survey?.description ?? null,
        },
        graph: version.graphJson,
        state: invitation.state ?? {},
        expiresAt: invitation.expiresAt,
      });
    } catch (e) {
      logger.error(TAG, "get failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/storefront/v1/survey/:token/state", async (req: Request, res: Response) => {
    try {
      await ensure();
      const body = stateBody.parse(req.body);
      const result = await loadByToken(req.params.token);
      if ("error" in result) return res.status(result.status).json({ error: result.error });
      await db.update(surveyInvitations).set({ state: body.state })
        .where(eq(surveyInvitations.id, result.invitation.id));
      res.json({ ok: true });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "state failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/storefront/v1/survey/:token/submit", async (req: Request, res: Response) => {
    try {
      await ensure();
      const body = submitBody.parse(req.body);
      const result = await loadByToken(req.params.token);
      if ("error" in result) return res.status(result.status).json({ error: result.error });
      const { invitation } = result;
      const [response] = await db.insert(surveyResponses).values({
        surveyId: invitation.surveyId,
        versionId: invitation.versionId,
        invitationId: invitation.id,
        frontId: invitation.frontId,
        starScores: body.starScores,
        freeText: body.freeText,
        choices: body.choices,
      }).returning();
      await db.update(surveyInvitations).set({
        status: "answered",
        answeredAt: new Date(),
      }).where(eq(surveyInvitations.id, invitation.id));
      // Materialiser åpne tilbud (UGC / intervju) hvis grafen har action-noder
      // med `actionPayload.openOffer`, og send bekreftelses-e-post med resume-link.
      // Best-effort: feil her må ikke maskere et vellykket survey-svar.
      try {
        const { materializeOpenOffersForResponse, sendOfferConfirmationEmails } =
          await import("../services/survey-offers-service");
        const { surveys: surveysTable } = await import("@shared/schema");
        const result = await materializeOpenOffersForResponse({
          responseId: response.id,
          versionId: invitation.versionId,
          surveyId: invitation.surveyId,
          frontId: invitation.frontId,
          invitationId: invitation.id,
          customerId: invitation.customerId ?? null,
          customerEmail: invitation.customerEmail ?? null,
          customerPhone: invitation.customerPhone ?? null,
        });
        if (result.created.length > 0) {
          const [s] = await db.select().from(surveysTable).where(eq(surveysTable.id, invitation.surveyId)).limit(1);
          await sendOfferConfirmationEmails({
            offers: result.created,
            surveyTitle: s?.title ?? "Royal Tan-undersøkelse",
          });
        }
      } catch (offerErr) {
        logger.warn(TAG, "materializeOpenOffers feilet", { e: String(offerErr) });
      }
      res.json({ ok: true, responseId: response.id });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "submit failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });
}
