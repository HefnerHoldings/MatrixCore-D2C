// Twilio StatusCallback (DLR) — Task #448. Twilio sender form-encoded
// POST med MessageSid, MessageStatus, ErrorCode m.m. når status endrer
// seg på en SMS. Vi oppdaterer sms_log + speiler status til
// communication_logs. Signaturen verifiseres med Twilio sin X-Twilio-
// Signature-header.

import type { Express, Request, Response } from "express";
import express from "express";
import twilio from "twilio";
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

function verifyTwilioSignature(
  req: Request,
  authToken: string,
  params: Record<string, string>,
): boolean {
  const sig = req.header("x-twilio-signature");
  if (!sig) return false;
  const url = expectedCallbackUrl(req);
  return twilio.validateRequest(authToken, sig, url, params);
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
}
