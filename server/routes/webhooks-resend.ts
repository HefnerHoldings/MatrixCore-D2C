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
    // Resend ekspanderer click-events med URL og useragent. Fanges opp i
    // email_events.url / userAgent for klikk-rate-rapport per lenke.
    click?: { link?: string; ipAddress?: string; userAgent?: string; timestamp?: string } | null;
    open?: { ipAddress?: string; userAgent?: string; timestamp?: string } | null;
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

        // Resend events: email.sent, email.delivered, email.bounced,
        // email.complained, email.delivery_delayed, email.opened, email.clicked.
        // Task #395 — vi behandler nå også email.delivery_delayed for å
        // oppdatere kommunikasjons-loggen med 'queued' + nextRetryAt.
        // Task #448 — vi tar nå også imot email.opened og email.clicked, og
        // skriver alle event-typer til email_events for å bygge åpne-/klikk-
        // rapport per template.
        const TYPE_MAP: Record<string, "sent" | "delivered" | "opened" | "clicked" | "bounced" | "complained" | "delivery_delayed"> = {
          "email.sent": "sent",
          "email.delivered": "delivered",
          "email.opened": "opened",
          "email.clicked": "clicked",
          "email.bounced": "bounced",
          "email.complained": "complained",
          "email.delivery_delayed": "delivery_delayed",
        };
        const eventKind = TYPE_MAP[eventType] ?? null;

        if (!eventKind) {
          // Andre event-typer logges men gir ikke status-update.
          res.json({ ok: true, ignored: eventType });
          return;
        }

        // Task #448 — granulær timeline. Skrives uavhengig av om vi finner
        // outbox-rad — slik kan vi bygge engagement-rapport per template
        // selv for messageIds som ikke ble sporet via dispatcher.
        try {
          await storage.recordEmailEvent({
            messageId,
            eventType: eventKind,
            occurredAt,
            url: payload.data?.click?.link ?? null,
            userAgent:
              payload.data?.click?.userAgent ??
              payload.data?.open?.userAgent ??
              null,
            ipAddress:
              payload.data?.click?.ipAddress ??
              payload.data?.open?.ipAddress ??
              null,
            rawPayload: payload.data,
          });
        } catch (err: unknown) {
          logger.warn(TAG, "email_events insert failed", { messageId, error: String(err) });
        }

        // email_outbox-statusspor støtter delivered/bounced/complained.
        // opened/clicked/sent er rene engagement-events (logges i email_events).
        let outboxResult: { orderId: string | null; kind: string | null } = { orderId: null, kind: null };
        if (eventKind === "delivered" || eventKind === "bounced" || eventKind === "complained") {
          outboxResult = await recordWebhookEvent({
            type: eventKind,
            messageId,
            occurredAt,
          });
        }

        // Task #395 — speil status til communication_logs så Markedsføring →
        // Utboks viser samme tall som drift-API-et og fraud-engine.
        if (eventKind === "delivered" || eventKind === "bounced" || eventKind === "complained" || eventKind === "delivery_delayed") {
          try {
            await storage.applyWebhookEventToCommunicationLog({
              messageId,
              type: eventKind,
              occurredAt,
            });
          } catch (err: unknown) {
            logger.warn(TAG, "communication_logs sync failed", { messageId, error: String(err) });
          }
        }

        // Task #947 — Gavekort-påminnelser: speil event til
        // gift_card_reminder_events slik at admin-rapport kan vise
        // åpne-rate og konvertering pr terskel.
        if (eventKind === "delivered" || eventKind === "opened" || eventKind === "bounced") {
          try {
            const { db } = await import("../db");
            const { sql } = await import("drizzle-orm");
            if (eventKind === "delivered") {
              await db.execute(sql`
                UPDATE gift_card_reminder_events
                   SET delivered_at = COALESCE(delivered_at, ${occurredAt})
                 WHERE message_id = ${messageId}
              `);
            } else if (eventKind === "opened") {
              await db.execute(sql`
                UPDATE gift_card_reminder_events
                   SET opened_at = COALESCE(opened_at, ${occurredAt}),
                       delivered_at = COALESCE(delivered_at, ${occurredAt})
                 WHERE message_id = ${messageId}
              `);
            } else {
              await db.execute(sql`
                UPDATE gift_card_reminder_events
                   SET bounced_at = COALESCE(bounced_at, ${occurredAt})
                 WHERE message_id = ${messageId}
              `);
            }
          } catch (err: unknown) {
            logger.warn(TAG, "gift_card_reminder_events sync failed", { messageId, error: String(err) });
          }
        }

        // Task #1388 — Speil open/click-events til survey_approval_queue når
        // SLA-brudd-mailen (relatedEntityType='survey_approval_queue') treffer
        // mottakerens innboks. Vi finner mottaker via communication_logs-raden
        // som logAndSend skrev (metadata.providerMessageId === messageId), og
        // setter firstOpened*/firstClicked*/assignee. `assignee` settes på
        // første klikk siden klikket sender brukeren rett inn i køen og er det
        // sterkeste signalet på at vedkommende har tatt saken. Best-effort:
        // feil her må aldri stoppe webhook-en.
        if (eventKind === "opened" || eventKind === "clicked") {
          try {
            const { db } = await import("../db");
            const { sql, and, eq, isNull } = await import("drizzle-orm");
            const { communicationLogs } = await import("@shared/schema");
            const { surveyApprovalQueue, surveyApprovalAudit } = await import("@shared/schema");
            const [log] = await db
              .select({
                queueId: communicationLogs.relatedEntityId,
                recipient: communicationLogs.recipientAddress,
              })
              .from(communicationLogs)
              .where(
                and(
                  eq(communicationLogs.relatedEntityType, "survey_approval_queue"),
                  sql`${communicationLogs.metadata} ->> 'providerMessageId' = ${messageId}`,
                ),
              )
              .limit(1);
            if (log?.queueId) {
              const recipient = log.recipient ?? null;
              if (eventKind === "opened") {
                await db
                  .update(surveyApprovalQueue)
                  .set({
                    firstOpenedAt: occurredAt,
                    firstOpenedBy: recipient,
                    updatedAt: new Date(),
                  })
                  .where(
                    and(
                      eq(surveyApprovalQueue.id, log.queueId),
                      isNull(surveyApprovalQueue.firstOpenedAt),
                    ),
                  );
              } else {
                // clicked → også assignee hvis ingen er tildelt ennå.
                await db
                  .update(surveyApprovalQueue)
                  .set({
                    firstClickedAt: occurredAt,
                    firstClickedBy: recipient,
                    assignee: recipient,
                    updatedAt: new Date(),
                  })
                  .where(
                    and(
                      eq(surveyApprovalQueue.id, log.queueId),
                      isNull(surveyApprovalQueue.firstClickedAt),
                    ),
                  );
                // Audit-spor slik at panelet i Godkjennings-køen viser hvem
                // som åpnet/klikket SLA-mailen — ikke bare timestamp.
                try {
                  await db.insert(surveyApprovalAudit).values({
                    queueId: log.queueId,
                    actorId: null,
                    actorName: recipient,
                    action: "sla_mail_clicked",
                    details: { recipient, messageId, occurredAt: occurredAt.toISOString() },
                  });
                } catch { /* audit best-effort */ }
              }
              if (eventKind === "opened") {
                try {
                  await db.insert(surveyApprovalAudit).values({
                    queueId: log.queueId,
                    actorId: null,
                    actorName: recipient,
                    action: "sla_mail_opened",
                    details: { recipient, messageId, occurredAt: occurredAt.toISOString() },
                  });
                } catch { /* audit best-effort */ }
              }
            }
          } catch (err: unknown) {
            logger.warn(TAG, "survey_approval_queue sync failed", { messageId, error: String(err) });
          }
        }

        // Task #846 — Survey-invitasjoner: speil event til survey_invitations
        // (openedAt + status='opened') så Tilfredshets-rapporten kan vise
        // åpne-rate per A/B-emnefelt-variant.
        if (eventKind === "opened" || eventKind === "delivered") {
          try {
            const { db } = await import("../db");
            const { sql } = await import("drizzle-orm");
            if (eventKind === "opened") {
              await db.execute(sql`
                UPDATE survey_invitations
                   SET opened_at = COALESCE(opened_at, ${occurredAt}),
                       status = CASE WHEN status IN ('pending','sent') THEN 'opened' ELSE status END
                 WHERE message_id = ${messageId}
              `);
            } else {
              await db.execute(sql`
                UPDATE survey_invitations
                   SET sent_at = COALESCE(sent_at, ${occurredAt})
                 WHERE message_id = ${messageId} AND sent_at IS NULL
              `);
            }
          } catch (err: unknown) {
            logger.warn(TAG, "survey_invitations sync failed", { messageId, error: String(err) });
          }
        }

        // Signaler fraud-engine ved bounce/complaint på ordre-bundne mailer.
        if (outboxResult.orderId && (eventKind === "bounced" || eventKind === "complained")) {
          await recordBounceSignal({
            orderId: outboxResult.orderId,
            kind: outboxResult.kind ?? "unknown",
            bounceType: eventKind,
          });
        }

        res.json({ ok: true, type: eventKind, messageId, orderId: outboxResult.orderId });
      } catch (err: unknown) {
        logger.error(TAG, "webhook handler failed", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );
}
