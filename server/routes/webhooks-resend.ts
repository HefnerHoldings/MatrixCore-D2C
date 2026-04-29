// Resend-webhook — Task #224 (T3). Mottar leveringsstatus fra Resend
// (delivered/bounced/complained) og oppdaterer email_outbox-raden via
// EmailDispatcher. Bounces på order_confirmation rapporteres som
// fraud-signal til fraud-engine.
//
// Resend signerer webhooks med Svix. Vi verifiserer signaturen mot
// RESEND_WEBHOOK_SECRET hvis satt — i utvikling tillater vi usignert
// trafikk så lokal testing ikke krever felles secret.

import type { Express, Request, Response } from "express";
import { createHmac, timingSafeEqual } from "crypto";
import express from "express";
import { recordWebhookEvent } from "../services/email/dispatcher";
import { recordBounceSignal } from "../fraud-engine";
import { logger } from "../logger";
import { storage } from "../storage";

const TAG = "ResendWebhook";

interface ResendWebhookEvent {
  type: string;
  created_at?: string;
  data?: {
    email_id?: string;
    [key: string]: unknown;
  };
}

function verifySvixSignature(req: Request, secret: string): boolean {
  // Svix-protokollen: signaturen er HMAC-SHA256(svix_id + "." + svix_timestamp + "." + body),
  // base64-encoded, prefiksert med "v1,". Header `svix-signature` kan inneholde
  // flere komma-separerte signaturer.
  const svixId = String(req.header("svix-id") ?? "");
  const svixTimestamp = String(req.header("svix-timestamp") ?? "");
  const svixSignature = String(req.header("svix-signature") ?? "");
  if (!svixId || !svixTimestamp || !svixSignature) return false;

  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  if (!rawBody) return false;

  // Resend dashbord oppgir secret som "whsec_…". Selve nøkkelen er base64-
  // delen etter prefikset.
  const secretKey = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  let key: Buffer;
  try {
    key = Buffer.from(secretKey, "base64");
  } catch {
    return false;
  }
  const toSign = `${svixId}.${svixTimestamp}.${rawBody.toString("utf8")}`;
  const computed = createHmac("sha256", key).update(toSign).digest("base64");
  const expected = `v1,${computed}`;
  const candidates = svixSignature.split(" ").map((s) => s.trim()).filter(Boolean);
  for (const cand of candidates) {
    if (cand.length === expected.length) {
      try {
        if (timingSafeEqual(Buffer.from(cand), Buffer.from(expected))) return true;
      } catch { /* len mismatch — fortsett */ }
    }
  }
  return false;
}

export function registerResendWebhookRoutes(app: Express): void {
  // Bruk express.raw så vi får tilgang til rå body for signaturen, og
  // parse-en på siden.
  app.post(
    "/api/webhooks/resend",
    express.raw({ type: "application/json", limit: "1mb" }),
    async (req: Request, res: Response) => {
      try {
        // Express.raw setter req.body til en Buffer. Lagre rawBody før vi
        // parser så signaturen kan verifiseres.
        const rawBuf = req.body instanceof Buffer ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));
        (req as Request & { rawBody?: Buffer }).rawBody = rawBuf;

        const secret = process.env.RESEND_WEBHOOK_SECRET;
        if (secret) {
          if (!verifySvixSignature(req, secret)) {
            logger.warn(TAG, "signature verification failed");
            res.status(401).json({ error: "invalid signature" });
            return;
          }
        }

        let payload: ResendWebhookEvent;
        try {
          payload = JSON.parse(rawBuf.toString("utf8"));
        } catch {
          res.status(400).json({ error: "invalid json" });
          return;
        }

        const eventType = payload.type ?? "";
        const messageId = payload.data?.email_id ?? "";
        if (!messageId) {
          res.json({ ok: true, ignored: "no_message_id" });
          return;
        }
        const occurredAt = payload.created_at ? new Date(payload.created_at) : new Date();

        // Resend events: email.delivered, email.bounced, email.complained,
        // email.delivery_delayed, email.opened, email.clicked, email.sent.
        // Task #395 — vi behandler nå også email.delivery_delayed for å
        // oppdatere kommunikasjons-loggen med 'queued' + nextRetryAt.
        let webhookKind: "delivered" | "bounced" | "complained" | "delivery_delayed" | null = null;
        if (eventType === "email.delivered") webhookKind = "delivered";
        else if (eventType === "email.bounced") webhookKind = "bounced";
        else if (eventType === "email.complained") webhookKind = "complained";
        else if (eventType === "email.delivery_delayed") webhookKind = "delivery_delayed";

        if (!webhookKind) {
          // Andre event-typer logges men gir ikke status-update.
          res.json({ ok: true, ignored: eventType });
          return;
        }

        // email_outbox-row (Task #224) støtter ikke delivery_delayed —
        // hopp over den der, men oppdater alltid communication_logs.
        let outboxResult: { orderId: string | null; kind: string | null } = { orderId: null, kind: null };
        if (webhookKind !== "delivery_delayed") {
          outboxResult = await recordWebhookEvent({
            type: webhookKind,
            messageId,
            occurredAt,
          });
        }

        // Task #395 — speil status til communication_logs så Markedsføring →
        // Utboks viser samme tall som drift-API-et og fraud-engine.
        try {
          await storage.applyWebhookEventToCommunicationLog({
            messageId,
            type: webhookKind,
            occurredAt,
          });
        } catch (err: unknown) {
          logger.warn(TAG, "communication_logs sync failed", { messageId, error: String(err) });
        }

        // Signaler fraud-engine ved bounce/complaint på ordre-bundne mailer.
        if (outboxResult.orderId && (webhookKind === "bounced" || webhookKind === "complained")) {
          await recordBounceSignal({
            orderId: outboxResult.orderId,
            kind: outboxResult.kind ?? "unknown",
            bounceType: webhookKind,
          });
        }

        res.json({ ok: true, type: webhookKind, messageId, orderId: outboxResult.orderId });
      } catch (err: unknown) {
        logger.error(TAG, "webhook handler failed", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );
}
