// Twilio StatusCallback (DLR) — Task #448. Twilio sender form-encoded
// POST med MessageSid, MessageStatus, ErrorCode m.m. når status endrer
// seg på en SMS. Vi oppdaterer sms_log + speiler status til
// communication_logs. Signaturen verifiseres med Twilio sin X-Twilio-
// Signature-header.

import type { Express, Request, Response } from "express";
import express from "express";
import twilio from "twilio";
import { and, desc, eq, or } from "drizzle-orm";
import { db } from "../db";
import {
  surveyApprovalQueue,
  surveyResponses,
  surveyInvitations,
  surveyOpenOffers,
} from "@shared/schema";
import { storage } from "../storage";
import { logger } from "../logger";
import { getTwilioAuthToken, formatNorwegianPhone } from "../sms";

const TAG = "TwilioDLR";

function expectedCallbackUrl(req: Request): string {
  // Twilio signerer URL-en *de* sender til (inkl. query-string). I dev
  // bruker vi PUBLIC_BASE_URL/BASE_URL — i prod settes
  // TWILIO_STATUS_CALLBACK_URL eksplisitt.
  const explicit = process.env.TWILIO_STATUS_CALLBACK_URL;
  if (explicit) return explicit;
  const base = process.env.PUBLIC_BASE_URL || process.env.BASE_URL;
  if (base) return `${base.replace(/\/+$/, "")}/api/webhooks/twilio-dlr`;
  return `${req.protocol}://${req.get("host")}${req.originalUrl}`;
}

// Task #908 — egen URL for inbound-SMS-webhooken. Twilio signerer den
// faktiske URL-en de POST-er til, så vi må kunne overstyre eksplisitt i
// prod og falle tilbake til base-URL i dev. Twilio Console må peke på
// `${PUBLIC_BASE_URL}/api/webhooks/twilio-inbound`.
function expectedInboundUrl(req: Request): string {
  const explicit = process.env.TWILIO_INBOUND_URL;
  if (explicit) return explicit;
  const base = process.env.PUBLIC_BASE_URL || process.env.BASE_URL;
  if (base) {
    // Twilio signerer den faktiske URL-en de POST-er til. Vi støtter
    // begge inbound-stiene (gammel `/twilio-inbound` + Task #1892
    // `/twilio/sms-inbound`) og lar den faktiske request-stien velge
    // hvilken URL vi forventer å verifisere mot.
    const path = req.originalUrl.startsWith("/api/webhooks/twilio/sms-inbound")
      ? "/api/webhooks/twilio/sms-inbound"
      : "/api/webhooks/twilio-inbound";
    return `${base.replace(/\/+$/, "")}${path}`;
  }
  return `${req.protocol}://${req.get("host")}${req.originalUrl}`;
}

function verifyTwilioSignature(
  req: Request,
  authToken: string,
  params: Record<string, string>,
  url?: string,
): boolean {
  const sig = req.header("x-twilio-signature");
  if (!sig) return false;
  const target = url ?? expectedCallbackUrl(req);
  return twilio.validateRequest(authToken, sig, target, params);
}

export function registerTwilioWebhookRoutes(app: Express): void {
  app.post(
    "/api/webhooks/twilio-dlr",
    express.urlencoded({ extended: false, limit: "256kb" }),
    async (req: Request, res: Response) => {
      try {
        const params = (req.body ?? {}) as Record<string, string>;

        // Task #448 — Fail-closed signaturverifisering. Vi henter auth-token
        // fra samme connector som SMS-utsending (med env-fallback). Hvis
        // ingen er tilgjengelig avviser vi requesten — DLR uten verifisering
        // kan forfalskes og vil tukle med sms_log + communication_logs.
        const authToken = await getTwilioAuthToken();
        if (!authToken) {
          logger.warn(TAG, "no Twilio auth token available — rejecting DLR");
          res.status(503).json({ error: "twilio auth token not configured" });
          return;
        }
        if (!verifyTwilioSignature(req, authToken, params)) {
          logger.warn(TAG, "signature verification failed", {
            sid: params.MessageSid,
          });
          res.status(401).json({ error: "invalid signature" });
          return;
        }

        const messageSid = String(params.MessageSid ?? params.SmsSid ?? "");
        const messageStatus = String(params.MessageStatus ?? params.SmsStatus ?? "");
        if (!messageSid || !messageStatus) {
          res.status(400).json({ error: "missing MessageSid or MessageStatus" });
          return;
        }

        const errorCode = params.ErrorCode ? String(params.ErrorCode) : null;
        const errorMessage = params.ErrorMessage ? String(params.ErrorMessage) : null;

        const updated = await storage.applyTwilioDlr({
          providerSid: messageSid,
          status: messageStatus,
          errorCode,
          errorMessage,
        });

        if (!updated) {
          // Twilio retrier hvis vi svarer 5xx. For ukjente SID (f.eks.
          // sendt før sms_log fantes) skal vi svare 200 + ignored.
          logger.info(TAG, "DLR for unknown SID — ignored", { messageSid, messageStatus });
        }

        // Task #634 — Twilio rapporterer 21610 ("attempted to send to an
        // unsubscribed recipient") når kunden tidligere har svart STOP.
        // Da skal vi automatisk legge nummeret til sms_suppressions slik
        // at neste send hopper over kunden uten å treffe Twilio. Vi
        // bruker recipient fra DLR-payloaden (To) hvis vi har den, ellers
        // faller vi tilbake til toNumber fra sms_log-raden vi nettopp
        // oppdaterte.
        if (errorCode === "21610") {
          const rawRecipient = String(params.To ?? updated?.toNumber ?? "").trim();
          // Normaliser til kanonisk E.164 så dispatcher-oppslaget treffer
          // uavhengig av om Twilio sendte oss "+47…" eller "0047…".
          let recipient = "";
          if (rawRecipient) {
            try {
              recipient = formatNorwegianPhone(rawRecipient);
            } catch {
              recipient = rawRecipient;
            }
          }
          if (recipient) {
            try {
              await storage.addSmsSuppression({
                phone: recipient,
                reason: "twilio_stop_21610",
                source: "twilio_dlr",
                providerSid: messageSid,
                metadata: {
                  messageStatus,
                  errorMessage: errorMessage ?? null,
                },
              });
              logger.info(TAG, "added suppression from STOP/21610", {
                providerSid: messageSid,
              });
            } catch (err) {
              logger.warn(TAG, "failed to add suppression", {
                providerSid: messageSid,
                error: String(err),
              });
            }
          } else {
            logger.warn(TAG, "21610 received but no recipient on DLR/log", {
              providerSid: messageSid,
            });
          }
        }

        res.status(200).type("text/xml").send("<Response/>");
      } catch (err: unknown) {
        logger.error(TAG, "DLR handler crash", { error: String(err) });
        res.status(500).type("text/xml").send("<Response/>");
      }
    },
  );

  // =====================================================================
  // Task #908 — Inbound-SMS-webhook. Twilio kaller denne når kunden
  // svarer på en SMS vi sendte fra negativ-svar-køen. Vi matcher
  // kundens telefonnummer mot siste åpne support_followup-rad i
  // godkjennings-køen, og lagrer svaret i communication_logs slik at
  // hele dialogen blir synlig i Godkjennings-kø + Kunde-Hub.
  //
  // Twilio Console må peke MessagingServiceWebhook /
  // PhoneNumber.SmsWebhook til
  // `${PUBLIC_BASE_URL}/api/webhooks/twilio-inbound` (eller
  // TWILIO_INBOUND_URL).
  // =====================================================================
  const inboundHandler = async (req: Request, res: Response) => {
      try {
        const params = (req.body ?? {}) as Record<string, string>;

        // Fail-closed signaturverifisering — samme avtale som DLR.
        const authToken = await getTwilioAuthToken();
        if (!authToken) {
          logger.warn(TAG, "no Twilio auth token available — rejecting inbound SMS");
          res.status(503).type("text/xml").send("<Response/>");
          return;
        }
        if (!verifyTwilioSignature(req, authToken, params, expectedInboundUrl(req))) {
          logger.warn(TAG, "inbound signature verification failed", {
            sid: params.MessageSid,
          });
          res.status(401).type("text/xml").send("<Response/>");
          return;
        }

        const messageSid = String(params.MessageSid ?? params.SmsSid ?? "");
        const fromRaw = String(params.From ?? "").trim();
        const toNumber = String(params.To ?? "").trim();
        const body = String(params.Body ?? "");
        if (!fromRaw) {
          res.status(400).type("text/xml").send("<Response/>");
          return;
        }

        // Normaliser til E.164 så oppslag mot invitations.customer_phone /
        // offers.customer_phone treffer uavhengig av format.
        let fromNumber = fromRaw;
        try {
          fromNumber = formatNorwegianPhone(fromRaw);
        } catch {
          // behold rå-formatet hvis normalisering feiler
        }

        // Finn siste åpne support_followup-rad hvor kundens telefon
        // matcher. Vi joiner via survey_responses → invitations/offers
        // siden telefonen kan være lagret begge steder.
        const candidates = await db
          .select({
            queueId: surveyApprovalQueue.id,
            responseId: surveyResponses.id,
            frontId: surveyApprovalQueue.frontId,
            invitationPhone: surveyInvitations.customerPhone,
            offerPhone: surveyOpenOffers.customerPhone,
            createdAt: surveyApprovalQueue.createdAt,
          })
          .from(surveyApprovalQueue)
          .innerJoin(surveyResponses, eq(surveyResponses.id, surveyApprovalQueue.subjectId))
          .leftJoin(surveyInvitations, eq(surveyInvitations.id, surveyResponses.invitationId))
          .leftJoin(surveyOpenOffers, eq(surveyOpenOffers.id, surveyApprovalQueue.offerId))
          .where(
            and(
              eq(surveyApprovalQueue.kind, "support_followup"),
              eq(surveyApprovalQueue.status, "pending"),
              or(
                eq(surveyInvitations.customerPhone, fromNumber),
                eq(surveyOpenOffers.customerPhone, fromNumber),
              ),
            ),
          )
          .orderBy(desc(surveyApprovalQueue.createdAt))
          .limit(1);

        const match = candidates[0] ?? null;

        if (!match) {
          // Task #1892 — Innboks P2: Ingen åpen survey_followup-match.
          // Forsøk å matche mot eksisterende support_threads (siste 14
          // dager) — eller opprett en ny tråd. AI-kategori-utledning
          // og auto-ack håndteres av resolver-en.
          try {
            const {
              resolveOrCreateThread,
              sendSupportAutoAck,
              evaluateInboundGuards,
              logDroppedInbound,
            } = await import("../services/inbound-thread-resolver");

            // Task #1913 — spam-/loop-vern også for SMS. SMS har ingen
            // Auto-Submitted-headere og ingen self-reply-deteksjon
            // (e-post-only), så guarden her dekker primært tom body og
            // per-sender rate-limit (default 10 nye tråder / time).
            const guardInput = {
              channel: "sms" as const,
              fromAddress: fromNumber,
              toAddress: toNumber || null,
              subject: null,
              providerMessageId: messageSid,
              body,
            };
            const guard = await evaluateInboundGuards(guardInput);
            if (guard.drop) {
              await logDroppedInbound(guardInput, guard);
              logger.info(TAG, "inbound SMS dropped by guard", {
                reason: guard.reason,
                from: fromNumber,
                messageSid,
              });
              res.status(200).type("text/xml").send("<Response/>");
              return;
            }

            const result = await resolveOrCreateThread({
              channel: "sms",
              fromAddress: fromNumber,
              toAddress: toNumber || null,
              subject: null,
              providerMessageId: messageSid,
              body,
            });
            if (result.isNew) {
              await sendSupportAutoAck({
                threadId: result.threadId,
                channel: "sms",
                toAddress: fromNumber,
              }).catch((err) =>
                logger.warn(TAG, "sms auto-ack failed", {
                  e: String(err),
                  threadId: result.threadId,
                }),
              );
            }
            logger.info(TAG, "inbound SMS routed to support_thread", {
              from: fromNumber,
              messageSid,
              threadId: result.threadId,
              isNew: result.isNew,
              matchKind: result.matchKind,
            });
          } catch (resolveErr) {
            logger.error(TAG, "support_threads inbound routing failed", {
              e: String(resolveErr),
              providerSid: messageSid,
            });
            // Fallback: behold gammel oppførsel — logg som unmatched.
            try {
              await storage.createCommunicationLog({
                channel: "sms",
                type: "inbound_sms_unmatched",
                recipientAddress: toNumber || "unknown",
                recipientName: null,
                senderAddress: fromNumber,
                subject: null,
                textContent: body,
                status: "received",
                relatedEntityType: null,
                relatedEntityId: null,
                metadata: {
                  providerSid: messageSid,
                  direction: "inbound",
                  from: fromNumber,
                  to: toNumber,
                },
              });
            } catch (logErr) {
              logger.warn(TAG, "unmatched inbound log failed", { e: String(logErr) });
            }
          }
          res.status(200).type("text/xml").send("<Response/>");
          return;
        }

        try {
          await storage.createCommunicationLog({
            channel: "sms",
            type: "survey_negative_followup_sms_inbound",
            recipientAddress: toNumber || "unknown",
            recipientName: null,
            senderAddress: fromNumber,
            subject: null,
            textContent: body,
            status: "received",
            relatedEntityType: "survey_response",
            relatedEntityId: match.responseId,
            metadata: {
              providerSid: messageSid,
              direction: "inbound",
              queueId: match.queueId,
              frontId: match.frontId,
              from: fromNumber,
              to: toNumber,
            },
          });
        } catch (logErr) {
          logger.error(TAG, "inbound communication_log persist failed", {
            e: String(logErr),
            providerSid: messageSid,
          });
        }

        res.status(200).type("text/xml").send("<Response/>");
      } catch (err: unknown) {
        logger.error(TAG, "inbound handler crash", { error: String(err) });
        res.status(500).type("text/xml").send("<Response/>");
      }
  };

  // Task #908 — original inbound-stien.
  app.post(
    "/api/webhooks/twilio-inbound",
    express.urlencoded({ extended: false, limit: "256kb" }),
    inboundHandler,
  );
  // Task #1892 — alias som matcher konvensjonen `/twilio/<event>` brukt
  // av Resend-webhookene. Samme handler — Twilio kan peke til hvilken
  // som helst av URL-ene.
  app.post(
    "/api/webhooks/twilio/sms-inbound",
    express.urlencoded({ extended: false, limit: "256kb" }),
    inboundHandler,
  );
}
