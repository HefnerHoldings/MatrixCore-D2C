// Task #2501 — Innkommende webhooks for Instagram + TikTok DM.
// IG: Meta sender GET /webhook?hub.mode=subscribe&hub.verify_token=...
// for verifisering, og POST med messaging-event-payload.
// TikTok: tilsvarende verify-handshake + POST.
// Hver tenant har egen `webhookVerifyToken` i `helpdesk_channel_credentials`.
import type { Express, Request, Response } from "express";
import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { helpdeskChannelCredentials } from "@shared/schema";
import { logger } from "../logger";
import { ingestSocialDm } from "../services/helpdesk/social-dm-adapter";

const TAG = "WebhooksSocialDm";

async function findCredByVerifyToken(provider: "instagram_dm" | "tiktok_dm", token: string) {
  const rows = await db.select().from(helpdeskChannelCredentials)
    .where(and(eq(helpdeskChannelCredentials.provider, provider), eq(helpdeskChannelCredentials.webhookVerifyToken, token)))
    .limit(1);
  return rows[0] ?? null;
}

async function findCredByExternalAccount(provider: "instagram_dm" | "tiktok_dm", externalAccountId: string) {
  const rows = await db.select().from(helpdeskChannelCredentials)
    .where(and(eq(helpdeskChannelCredentials.provider, provider), eq(helpdeskChannelCredentials.externalAccountId, externalAccountId)))
    .limit(1);
  return rows[0] ?? null;
}

function safeStr(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

export function registerSocialDmWebhookRoutes(app: Express): void {
  // ---------- Instagram (Meta Graph) ----------
  app.get("/api/webhooks/helpdesk/instagram", async (req: Request, res: Response) => {
    const mode = req.query["hub.mode"];
    const token = String(req.query["hub.verify_token"] ?? "");
    const challenge = String(req.query["hub.challenge"] ?? "");
    if (mode !== "subscribe" || !token) return res.sendStatus(400);
    const cred = await findCredByVerifyToken("instagram_dm", token);
    if (!cred) return res.sendStatus(403);
    res.status(200).type("text/plain").send(challenge);
  });

  app.post("/api/webhooks/helpdesk/instagram", async (req: Request, res: Response) => {
    try {
      // HMAC-validering: Meta signerer body med app-secret som
      // X-Hub-Signature-256: sha256=<hex>. Vi henter app-secret fra
      // første aktive IG-credential med config.appSecret satt. Hvis
      // ingen er konfigurert tillater vi (bakoverkomp.) med en warn.
      const sigHeader = String(req.header("x-hub-signature-256") ?? "");
      const captured = (req as unknown as { rawBody?: unknown }).rawBody;
      const rawBody: Buffer = Buffer.isBuffer(captured)
        ? captured
        : typeof captured === "string"
          ? Buffer.from(captured, "utf8")
          : Buffer.from(JSON.stringify(req.body ?? {}), "utf8");
      const allCreds = await db.select().from(helpdeskChannelCredentials)
        .where(eq(helpdeskChannelCredentials.provider, "instagram_dm"));
      const credsWithSecret = allCreds.filter((c) => {
        const cfg = (c.config ?? {}) as { appSecret?: string };
        return typeof cfg.appSecret === "string" && cfg.appSecret.length > 0;
      });
      const isProd = process.env.NODE_ENV === "production";
      if (credsWithSecret.length === 0) {
        if (isProd) {
          logger.warn(TAG, "IG webhook avvist: ingen appSecret konfigurert (fail-closed i prod)");
          return res.sendStatus(403);
        }
      } else {
        if (!sigHeader.startsWith("sha256=")) {
          logger.warn(TAG, "IG webhook mangler X-Hub-Signature-256");
          return res.sendStatus(403);
        }
        const got = sigHeader.slice("sha256=".length);
        const matched = credsWithSecret.some((c) => {
          const secret = ((c.config ?? {}) as { appSecret?: string }).appSecret!;
          const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
          try {
            return got.length === expected.length
              && crypto.timingSafeEqual(Buffer.from(got, "hex"), Buffer.from(expected, "hex"));
          } catch { return false; }
        });
        if (!matched) {
          logger.warn(TAG, "IG signatur-mismatch");
          return res.sendStatus(403);
        }
      }
      // Meta payload: { object: "instagram", entry: [{ id, messaging: [{...}] }] }
      const body = req.body as {
        object?: string;
        entry?: Array<{
          id?: string;
          messaging?: Array<{
            sender?: { id?: string; username?: string };
            recipient?: { id?: string };
            timestamp?: number;
            message?: { mid?: string; text?: string; is_echo?: boolean };
          }>;
        }>;
      };
      if (!body || body.object !== "instagram" || !Array.isArray(body.entry)) {
        return res.sendStatus(200);
      }

      for (const entry of body.entry) {
        const accountId = safeStr(entry.id);
        if (!accountId) continue;
        const cred = await findCredByExternalAccount("instagram_dm", accountId);
        if (!cred) {
          logger.warn(TAG, "ukjent IG-account, ignorerer", { accountId });
          continue;
        }
        for (const m of entry.messaging ?? []) {
          if (m.message?.is_echo) continue;
          const text = safeStr(m.message?.text);
          const mid = safeStr(m.message?.mid);
          const senderId = safeStr(m.sender?.id);
          if (!text || !mid || !senderId) continue;
          await ingestSocialDm({
            tenantId: cred.tenantId,
            provider: "instagram_dm",
            externalAccountId: accountId,
            conversationId: senderId,
            externalMessageId: mid,
            contactHandle: safeStr(m.sender?.username),
            contactName: safeStr(m.sender?.username),
            bodyText: text,
          });
        }
      }
      res.sendStatus(200);
    } catch (err) {
      logger.warn(TAG, "IG webhook feilet", { error: String(err) });
      res.sendStatus(200); // Meta retrier ved 5xx — vi svelger feil for å unngå storm.
    }
  });

  // ---------- TikTok ----------
  app.get("/api/webhooks/helpdesk/tiktok", async (req: Request, res: Response) => {
    // TikTok bruker echo-verifisering: returnér `challenge`-param hvis verify-token matcher.
    const token = String(req.query.verify_token ?? "");
    const challenge = String(req.query.challenge ?? "");
    if (!token) return res.sendStatus(400);
    const cred = await findCredByVerifyToken("tiktok_dm", token);
    if (!cred) return res.sendStatus(403);
    res.status(200).type("text/plain").send(challenge);
  });

  app.post("/api/webhooks/helpdesk/tiktok", async (req: Request, res: Response) => {
    try {
      // Forventet payload (forenklet, mappet fra TikTok Business Messaging
      // event): { event: "message", business_account_id, conversation_id,
      //           message_id, sender: { id, name, handle }, text }
      const body = req.body as {
        event?: string;
        business_account_id?: string;
        conversation_id?: string;
        message_id?: string;
        sender?: { id?: string; name?: string; handle?: string };
        text?: string;
      };
      if (!body || body.event !== "message") return res.sendStatus(200);
      const accountId = safeStr(body.business_account_id);
      const convId = safeStr(body.conversation_id);
      const mid = safeStr(body.message_id);
      const text = safeStr(body.text);
      if (!accountId || !convId || !mid || !text) return res.sendStatus(200);
      const cred = await findCredByExternalAccount("tiktok_dm", accountId);
      if (!cred) {
        logger.warn(TAG, "ukjent TikTok-account, ignorerer", { accountId });
        return res.sendStatus(200);
      }

      // Signatur-sjekk: cred.config.signatureHeader + .signatureSecret må være satt.
      // I prod fail-closed hvis ingen er konfigurert.
      const cfg = (cred.config ?? {}) as { signatureHeader?: string; signatureSecret?: string };
      const isProdTt = process.env.NODE_ENV === "production";
      if (!cfg.signatureHeader || !cfg.signatureSecret) {
        if (isProdTt) {
          logger.warn(TAG, "TikTok webhook avvist: ingen signatureSecret (fail-closed i prod)", { accountId });
          return res.sendStatus(403);
        }
      } else {
        const got = String(req.header(cfg.signatureHeader) ?? "");
        const captured = (req as unknown as { rawBody?: unknown }).rawBody;
        const raw: Buffer = Buffer.isBuffer(captured)
          ? captured
          : typeof captured === "string"
            ? Buffer.from(captured, "utf8")
            : Buffer.from(JSON.stringify(body), "utf8");
        const expected = crypto.createHmac("sha256", cfg.signatureSecret).update(raw).digest("hex");
        let ok = false;
        try {
          ok = got.length === expected.length
            && crypto.timingSafeEqual(Buffer.from(got, "hex"), Buffer.from(expected, "hex"));
        } catch { ok = false; }
        if (!ok) {
          logger.warn(TAG, "TikTok signatur-mismatch");
          return res.sendStatus(403);
        }
      }

      await ingestSocialDm({
        tenantId: cred.tenantId,
        provider: "tiktok_dm",
        externalAccountId: accountId,
        conversationId: convId,
        externalMessageId: mid,
        contactHandle: safeStr(body.sender?.handle),
        contactName: safeStr(body.sender?.name),
        bodyText: text,
      });
      res.sendStatus(200);
    } catch (err) {
      logger.warn(TAG, "TikTok webhook feilet", { error: String(err) });
      res.sendStatus(200);
    }
  });
}
