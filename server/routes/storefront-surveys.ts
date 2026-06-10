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
  // Task #845 — utvidet maks fra 5 → 10 for å støtte NPS-spørsmål
  // (0-10-skala) i samme felt som vanlige stjerne-vurderinger (1-5).
  // Submit-handleren bryr seg ikke om semantikk; node-typen i grafen
  // (`star` vs `nps`) avgjør hvordan klienten viser/scorer svaret.
  starScores: z.record(z.string(), z.number().int().min(0).max(10)).default({}),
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
        const {
          materializeOpenOffersForResponse,
          sendOfferConfirmationEmails,
          issueAutoRewardsForResponse,
        } = await import("../services/survey-offers-service");
        const { surveys: surveysTable, surveyVersions: surveyVersionsTable } = await import("@shared/schema");
        const { evaluatePath } = await import("../services/surveys-graph");
        const [version] = await db
          .select()
          .from(surveyVersionsTable)
          .where(eq(surveyVersionsTable.id, invitation.versionId))
          .limit(1);
        const answers: Record<string, unknown> = {
          ...(body.starScores as Record<string, unknown>),
          ...(body.choices as Record<string, unknown>),
          ...(body.freeText as Record<string, unknown>),
        };
        let visitedNodeIds: string[] = [];
        try {
          if (version?.graphJson) {
            visitedNodeIds = evaluatePath(version.graphJson as never, answers as never);
          }
        } catch (pathErr) {
          logger.warn(TAG, "evaluatePath feilet", { e: String(pathErr) });
        }
        const result = await materializeOpenOffersForResponse({
          responseId: response.id,
          versionId: invitation.versionId,
          surveyId: invitation.surveyId,
          frontId: invitation.frontId,
          invitationId: invitation.id,
          customerId: invitation.customerId ?? null,
          customerEmail: invitation.customerEmail ?? null,
          customerPhone: invitation.customerPhone ?? null,
          visitedNodeIds: visitedNodeIds.length > 0 ? visitedNodeIds : undefined,
        });
        const graphMeta = (version?.graphJson as { meta?: { campaign?: string } } | undefined)?.meta;
        const isVitaPura = graphMeta?.campaign === "vita_pura_satisfaction_2026";
        if (result.created.length > 0) {
          const [s] = await db.select().from(surveysTable).where(eq(surveysTable.id, invitation.surveyId)).limit(1);
          const { VITA_PURA_OFFER_TEMPLATES } = await import("../services/survey-offers-service");
          await sendOfferConfirmationEmails({
            offers: result.created,
            surveyTitle: s?.title ?? "Ditt Produkt-undersøkelse",
            // Bare Ditt Selskap-grafen får kampanje-spesifikke maler;
            // andre surveys faller tilbake til generic invitasjons-mal.
            templateByOfferType: isVitaPura ? VITA_PURA_OFFER_TEMPLATES : undefined,
          });
        }
        // Persister support-køen for negativ branch: enhver besøkt action-
        // node med actionPayload.supportQueue=true skal lage en pending
        // approval-rad slik at admin manuelt følger opp den misfornøyde
        // kunden. Idempotent på (kind, subject_id).
        try {
          const { surveyApprovalQueue: queue } = await import("@shared/schema");
          const visitedSet = new Set(visitedNodeIds);
          const supportNodes = ((version?.graphJson as { nodes?: Array<{ id: string; kind: string; actionPayload?: Record<string, unknown> | null }> } | undefined)?.nodes ?? [])
            .filter((n) => n.kind === "action" && visitedSet.has(n.id) && n.actionPayload?.supportQueue === true);
          for (const node of supportNodes) {
            const slaDueAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
            await db
              .insert(queue)
              .values({
                offerId: null,
                frontId: invitation.frontId,
                kind: "support_followup",
                subjectId: response.id,
                slaDueAt,
              })
              .onConflictDoNothing({ target: [queue.kind, queue.subjectId] });
            logger.info(TAG, `support_followup køet for response ${response.id} (node=${node.id})`);
          }

          // Task #846 / #914 — speil hendelsen til kundeservice-innboksen via
          // communication_logs slik at Kunde-Hub-tidslinjen viser den
          // initielle handoff-raden ("misfornøyd kunde venter på
          // oppfølging") som første milepæl i tråden. Skrives én gang per
          // negativ submit, idempotent på (relatedEntityId, type) slik at
          // gjentatte submit-kall (eller en framtidig retry-løkke) aldri
          // produserer duplikater. Sjekken er smal — kun på selve handoff-
          // typen — slik at andre rader på samme response (utgående reply,
          // resolved-notat, etc.) ikke blokkerer den initielle raden.
          if (supportNodes.length > 0) {
            try {
              const { storage } = await import("../storage");
              const { db: db2 } = await import("../db");
              const { sql: sql2 } = await import("drizzle-orm");
              const existing = await db2.execute(sql2`
                SELECT id FROM communication_logs
                 WHERE related_entity_type = 'survey_response'
                   AND related_entity_id = ${response.id}
                   AND type = 'survey_negative_followup'
                 LIMIT 1
              `);
              const hasRow = ((existing as unknown as { rows?: unknown[] }).rows ?? []).length > 0;
              if (!hasRow) {
                const summary = Object.values(body.freeText ?? {}).filter((v) => typeof v === "string").join("\n").slice(0, 1000);
                await storage.createCommunicationLog({
                  channel: "support",
                  type: "survey_negative_followup",
                  recipientAddress: invitation.customerEmail ?? "ukjent@kunde.invalid",
                  recipientName: null,
                  senderAddress: "system@matrixcore",
                  subject: `Negativ tilfredshets-undersøkelse — krever oppfølging`,
                  htmlContent: null,
                  textContent: summary || "Kunden ga lav stjerne-score uten kommentar.",
                  status: "queued",
                  relatedEntityType: "survey_response",
                  relatedEntityId: response.id,
                  metadata: {
                    surveyId: invitation.surveyId,
                    versionId: invitation.versionId,
                    invitationId: invitation.id,
                    frontId: invitation.frontId,
                    starScores: body.starScores,
                    sentimentBucket: response.aiBucket ?? null,
                    drilldownPath: `/admin/marked/tilfredshets-rapport?survey=${invitation.surveyId}&response=${response.id}`,
                    // Task #998 — markør som lar Kunde-Hub-tidslinjen vise at
                    // denne raden ble generert automatisk av systemet ved
                    // submit, ikke skrevet av en agent. Brukes til å rendre
                    // et "automatisk handoff"-merke slik at første
                    // respondent vet at ingen menneskelig support har sett
                    // saken ennå.
                    source: "auto_handoff",
                    autoHandoff: true,
                    handoffTrigger: "negative_survey_submit",
                    handoffGeneratedAt: new Date().toISOString(),
                  },
                });
              }
            } catch (logErr) {
              logger.warn(TAG, "communication_logs handoff failed", { e: String(logErr) });
            }
          }
        } catch (queueErr) {
          logger.warn(TAG, "support_followup queue failed", { e: String(queueErr) });
        }

        // Auto-utstedte gavekort (f.eks. 100 kr takk-kort).
        const auto = await issueAutoRewardsForResponse({
          responseId: response.id,
          surveyId: invitation.surveyId,
          versionId: invitation.versionId,
          frontId: invitation.frontId,
          invitationId: invitation.id,
          customerId: invitation.customerId ?? null,
          customerEmail: invitation.customerEmail ?? null,
          starScores: body.starScores,
          freeText: body.freeText,
          choices: body.choices,
          visitedNodeIds: visitedNodeIds.length > 0 ? visitedNodeIds : undefined,
        });
        if (auto.issued.length > 0 && invitation.customerEmail && isVitaPura) {
          try {
            const { sendCustomerPortalEmail } = await import("../email");
            const { giftCards } = await import("@shared/schema");
            const first = auto.issued[0];
            const [card] = await db.select().from(giftCards).where(eq(giftCards.id, first.giftCardId)).limit(1);
            await sendCustomerPortalEmail({
              to: invitation.customerEmail,
              templateType: "survey_thank_you_satisfaction",
              variables: {
                firstName: "",
                giftCardCode: card?.code ?? "",
                giftCardAmount: `${Math.round(first.amountOre / 100)} kr`,
                minSideUrl: process.env.STOREFRONT_PUBLIC_URL
                  ? `${process.env.STOREFRONT_PUBLIC_URL.replace(/\/$/, "")}/portal`
                  : "/portal",
              },
            });
          } catch (mailErr) {
            logger.warn(TAG, "thank-you email failed", { e: String(mailErr) });
          }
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
