// Task #1892 — Innboks P2: Resend Inbound-webhook.
//
// Mottar Resend Inbound-payloader når en kunde svarer på en e-post vi
// sendte (eller skriver til vår support-adresse, f.eks.
// support@betakaroten.plus). Vi verifiserer Svix-signaturen mot
// `RESEND_INBOUND_WEBHOOK_SECRET` (med fallback til
// `RESEND_WEBHOOK_SECRET`), parser headere og delegerer til
// `resolveOrCreateThread`. Auto-svar sendes idempotent per tråd.
//
// Twilio Inbound-flyten (SMS) har en parallell route i
// `webhooks-twilio.ts`.

import type { Express, Request, Response } from "express";
import { createHmac, timingSafeEqual } from "crypto";
import express from "express";
import { logger } from "../logger";
import {
  resolveOrCreateThread,
  sendSupportAutoAck,
  evaluateInboundGuards,
  logDroppedInbound,
} from "../services/inbound-thread-resolver";
import { db } from "../db";
import { resendInboundEmails } from "@shared/schema";

const TAG = "ResendInboundWebhook";

interface ResendInboundEmail {
  from?: string | { email?: string; name?: string } | null;
  to?: string | string[] | null;
  subject?: string | null;
  text?: string | null;
  html?: string | null;
  email_id?: string | null;
  message_id?: string | null;
  in_reply_to?: string | null;
  headers?: Array<{ name?: string; value?: string }> | Record<string, string> | null;
}

interface ResendInboundPayload {
  type?: string;
  data?: ResendInboundEmail | null;
}

function verifySvixSignature(req: Request, secret: string): boolean {
  const svixId = String(req.header("svix-id") ?? "");
  const svixTimestamp = String(req.header("svix-timestamp") ?? "");
  const svixSignature = String(req.header("svix-signature") ?? "");
  if (!svixId || !svixTimestamp || !svixSignature) return false;
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  if (!rawBody) return false;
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

function readHeader(
  headers: ResendInboundEmail["headers"],
  name: string,
): string | null {
  if (!headers) return null;
  const target = name.toLowerCase();
  if (Array.isArray(headers)) {
    for (const h of headers) {
      if (h?.name && h.name.toLowerCase() === target && typeof h.value === "string") {
        return h.value;
      }
    }
    return null;
  }
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && typeof v === "string") return v;
  }
  return null;
}

function parseFrom(raw: ResendInboundEmail["from"]): { address: string; name: string | null } {
  if (!raw) return { address: "", name: null };
  if (typeof raw === "object" && raw !== null) {
    return { address: String(raw.email ?? "").trim(), name: raw.name ?? null };
  }
  const s = String(raw).trim();
  // "Navn <addr@x>"  →  navn + adresse
  const m = s.match(/^(.*?)<\s*([^>]+)\s*>\s*$/);
  if (m) {
    return { address: m[2].trim(), name: m[1].replace(/"/g, "").trim() || null };
  }
  return { address: s, name: null };
}

function parseTo(raw: ResendInboundEmail["to"]): string | null {
  if (!raw) return null;
  if (Array.isArray(raw)) return raw[0] ? parseFrom(raw[0]).address : null;
  return parseFrom(raw).address || null;
}

function parseReferences(headerValue: string | null): string[] {
  if (!headerValue) return [];
  return headerValue
    .split(/\s+/)
    .map((s) => s.replace(/^<|>$/g, "").trim())
    .filter(Boolean);
}

export function registerResendInboundWebhookRoute(app: Express): void {
  app.post(
    "/api/webhooks/resend/inbound",
    express.raw({ type: "*/*", limit: "5mb" }),
    async (req: Request, res: Response) => {
      try {
        const rawBuf = req.body instanceof Buffer
          ? req.body
          : Buffer.from(JSON.stringify(req.body ?? {}));
        (req as Request & { rawBody?: Buffer }).rawBody = rawBuf;

        // Fail-closed i prod: hvis ingen secret er konfigurert, avvis
        // requesten — Resend Inbound-payloader inneholder kunde-PII og
        // kan ikke aksepteres usignert i prod.
        const secret = process.env.RESEND_INBOUND_WEBHOOK_SECRET || process.env.RESEND_WEBHOOK_SECRET;
        if (!secret) {
          if (process.env.NODE_ENV === "production") {
            logger.warn(TAG, "no inbound webhook secret configured — rejecting (prod)");
            res.status(503).json({ error: "inbound webhook secret not configured" });
            return;
          }
          // Dev: tillat usignert trafikk for lokal testing.
          logger.warn(TAG, "no secret set — accepting unsigned (dev only)");
        } else if (!verifySvixSignature(req, secret)) {
          logger.warn(TAG, "signature verification failed");
          res.status(401).json({ error: "invalid signature" });
          return;
        }

        let payload: ResendInboundPayload;
        try {
          payload = JSON.parse(rawBuf.toString("utf8"));
        } catch {
          res.status(400).json({ error: "invalid json" });
          return;
        }

        const data = payload.data ?? null;
        if (!data) {
          res.json({ ok: true, ignored: "no_data" });
          return;
        }

        const { address: fromAddress, name: fromName } = parseFrom(data.from);
        if (!fromAddress) {
          res.status(400).json({ error: "missing from" });
          return;
        }
        const toAddress = parseTo(data.to);
        const subject = data.subject ?? null;

        const messageIdHeader = readHeader(data.headers, "Message-Id");
        const inReplyToHeader = readHeader(data.headers, "In-Reply-To");
        const referencesHeader = readHeader(data.headers, "References");

        const providerMessageId = data.email_id ?? data.message_id ?? messageIdHeader ?? null;
        const inReplyTo = data.in_reply_to ?? inReplyToHeader ?? null;
        const references = parseReferences(referencesHeader);

        // Task #1913 — flat header-map til guards-laget.
        const headerMap: Record<string, string> = {};
        if (Array.isArray(data.headers)) {
          for (const h of data.headers) {
            if (h?.name && typeof h.value === "string") headerMap[h.name] = h.value;
          }
        } else if (data.headers && typeof data.headers === "object") {
          for (const [k, v] of Object.entries(data.headers)) {
            if (typeof v === "string") headerMap[k] = v;
          }
        }

        // Foretrekk text/plain framfor html (sanitize-resolver klipper
        // body uansett, men HTML er upraktisk å rendre i innboks-UI-et).
        // Hvis bare html finnes — strip tags grovt før vi sender til
        // resolver-en.
        let body = data.text ?? "";
        if (!body && data.html) {
          body = data.html.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
            .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
            .replace(/<[^>]+>/g, " ")
            .replace(/&nbsp;/gi, " ")
            .replace(/\s+/g, " ")
            .trim();
        }

        // Task #1913 — drop self-replies, auto-generated mail, og rate-
        // limited avsendere FØR vi skaper en tråd.
        const guard = await evaluateInboundGuards({
          channel: "email",
          fromAddress,
          toAddress,
          subject,
          providerMessageId,
          body,
          headers: headerMap,
        });
        if (guard.drop) {
          await logDroppedInbound(
            {
              channel: "email",
              fromAddress,
              toAddress,
              subject,
              providerMessageId,
              body,
              headers: headerMap,
            },
            guard,
          );
          logger.info(TAG, "inbound dropped by guard", {
            reason: guard.reason,
            from: fromAddress,
          });
          res.json({ ok: true, dropped: guard.reason });
          return;
        }

        // Task #2981 — Lagre rå inbound-mail til staging-tabell slik at
        // PM-agentens e-post-signal kan klassifisere og lage inbox-oppgaver.
        // Best-effort: feil her stopper ikke inbound-flyten.
        try {
          await db.insert(resendInboundEmails).values({
            fromAddress,
            toAddress,
            subject,
            payload: {
              from: data.from,
              to: data.to,
              subject: data.subject,
              text: data.text ?? null,
              html: data.html ?? null,
              email_id: data.email_id ?? null,
              message_id: data.message_id ?? null,
              in_reply_to: data.in_reply_to ?? null,
              headers: data.headers ?? null,
              body,
            },
          });
        } catch (insertErr: unknown) {
          logger.warn(TAG, "resend_inbound_emails insert failed (non-fatal)", {
            error: String(insertErr),
          });
        }

        const result = await resolveOrCreateThread({
          channel: "email",
          fromAddress,
          fromName,
          toAddress,
          subject,
          providerMessageId,
          inReplyTo: inReplyTo ? inReplyTo.replace(/^<|>$/g, "") : null,
          references,
          body,
        });

        // Auto-ack — kun ved ny tråd. Idempotens-sjekk i sender-en
        // garanterer én utsending per tråd uansett.
        if (result.isNew) {
          await sendSupportAutoAck({
            threadId: result.threadId,
            channel: "email",
            toAddress: fromAddress,
            recipientName: fromName,
            originalSubject: subject,
          }).catch((err) => {
            logger.warn(TAG, "auto-ack failed (non-fatal)", { error: String(err), threadId: result.threadId });
          });
        }

        res.json({
          ok: true,
          threadId: result.threadId,
          isNew: result.isNew,
          matchKind: result.matchKind,
        });
      } catch (err: unknown) {
        logger.error(TAG, "inbound handler crash", { error: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );
}
