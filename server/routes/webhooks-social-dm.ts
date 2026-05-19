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

async function findCredByVerifyToken(provider: "instagram_dm" | "facebook_dm" | "tiktok_dm", token: string) {
  const rows = await db.select().from(helpdeskChannelCredentials)
    .where(and(eq(helpdeskChannelCredentials.provider, provider), eq(helpdeskChannelCredentials.webhookVerifyToken, token)))
    .limit(1);
  return rows[0] ?? null;
}

async function findCredByExternalAccount(provider: "instagram_dm" | "facebook_dm" | "tiktok_dm", externalAccountId: string) {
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
      // Task #2536 — HMAC-validering per IG-account. Meta signerer rå body
      // med app-secret som X-Hub-Signature-256: sha256=<hex>. App-secret
      // lagres i `helpdeskChannelCredentials.config.appSecret` per credential.
      // Vi resolverer credential ut fra `entry[].id` (IG-business-account-ID)
      // og verifiserer signaturen mot DEN credentialens secret — slik at
      // tenant A sin secret ikke kan signere en payload for tenant B.
      const sigHeader = String(req.header("x-hub-signature-256") ?? "");
      const captured = (req as unknown as { rawBody?: unknown }).rawBody;
      const rawBody: Buffer = Buffer.isBuffer(captured)
        ? captured
        : typeof captured === "string"
          ? Buffer.from(captured, "utf8")
          : Buffer.from(JSON.stringify(req.body ?? {}), "utf8");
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

      const isProd = process.env.NODE_ENV === "production";
      // Hent unike account-IDs i payloaden og slå opp credential per account.
      const accountIds = Array.from(new Set(
        body.entry.map((e) => safeStr(e.id)).filter((x): x is string => !!x),
      ));
      const credsByAccount = new Map<string, Awaited<ReturnType<typeof findCredByExternalAccount>>>();
      for (const accId of accountIds) {
        const c = await findCredByExternalAccount("instagram_dm", accId);
        if (c) credsByAccount.set(accId, c);
      }

      // Signatur-verifisering: alle accounts i payloaden må valideres med
      // sin egen appSecret. Hvis EN account mangler appSecret i prod → 403.
      if (credsByAccount.size > 0) {
        if (!sigHeader.startsWith("sha256=")) {
          logger.warn(TAG, "IG webhook mangler X-Hub-Signature-256");
          return res.sendStatus(403);
        }
        const got = sigHeader.slice("sha256=".length);
        for (const [accId, cred] of credsByAccount) {
          const secret = ((cred!.config ?? {}) as { appSecret?: string }).appSecret;
          if (!secret) {
            if (isProd) {
              logger.warn(TAG, "IG webhook avvist: ingen appSecret for account (fail-closed i prod)", { accountId: accId });
              return res.sendStatus(403);
            }
            continue; // dev: tillat manglende secret
          }
          let ok = false;
          try {
            const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
            ok = got.length === expected.length
              && crypto.timingSafeEqual(Buffer.from(got, "hex"), Buffer.from(expected, "hex"));
          } catch { ok = false; }
          if (!ok) {
            logger.warn(TAG, "IG signatur-mismatch", { accountId: accId });
            return res.sendStatus(403);
          }
        }
      } else {
        // Ingen kjente accounts. I prod krever vi at signaturen er gyldig
        // mot minst én registrert IG-credential med appSecret — ellers 403.
        if (isProd) {
          logger.warn(TAG, "IG webhook avvist: ukjente accounts (fail-closed i prod)", { accountIds });
          return res.sendStatus(403);
        }
      }

      for (const entry of body.entry) {
        const accountId = safeStr(entry.id);
        if (!accountId) continue;
        const cred = credsByAccount.get(accountId);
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

  // ---------- Facebook Messenger (Meta Graph) — Task #2762 ----------
  // Samme verify-handshake og X-Hub-Signature-256-mekanikk som Instagram.
  // Payload: { object: "page", entry: [{ id: <pageId>, messaging: [...] }] }
  app.get("/api/webhooks/helpdesk/facebook", async (req: Request, res: Response) => {
    const mode = req.query["hub.mode"];
    const token = String(req.query["hub.verify_token"] ?? "");
    const challenge = String(req.query["hub.challenge"] ?? "");
    if (mode !== "subscribe" || !token) return res.sendStatus(400);
    const cred = await findCredByVerifyToken("facebook_dm", token);
    if (!cred) return res.sendStatus(403);
    res.status(200).type("text/plain").send(challenge);
  });

  app.post("/api/webhooks/helpdesk/facebook", async (req: Request, res: Response) => {
    try {
      const sigHeader = String(req.header("x-hub-signature-256") ?? "");
      const captured = (req as unknown as { rawBody?: unknown }).rawBody;
      const rawBody: Buffer = Buffer.isBuffer(captured)
        ? captured
        : typeof captured === "string"
          ? Buffer.from(captured, "utf8")
          : Buffer.from(JSON.stringify(req.body ?? {}), "utf8");
      const body = req.body as {
        object?: string;
        entry?: Array<{
          id?: string;
          messaging?: Array<{
            sender?: { id?: string };
            recipient?: { id?: string };
            timestamp?: number;
            message?: { mid?: string; text?: string; is_echo?: boolean };
          }>;
        }>;
      };
      if (!body || body.object !== "page" || !Array.isArray(body.entry)) {
        return res.sendStatus(200);
      }
      const isProd = process.env.NODE_ENV === "production";
      const accountIds = Array.from(new Set(
        body.entry.map((e) => safeStr(e.id)).filter((x): x is string => !!x),
      ));
      const credsByAccount = new Map<string, Awaited<ReturnType<typeof findCredByExternalAccount>>>();
      for (const accId of accountIds) {
        const c = await findCredByExternalAccount("facebook_dm", accId);
        if (c) credsByAccount.set(accId, c);
      }

      if (credsByAccount.size > 0) {
        if (!sigHeader.startsWith("sha256=")) {
          logger.warn(TAG, "FB webhook mangler X-Hub-Signature-256");
          return res.sendStatus(403);
        }
        const got = sigHeader.slice("sha256=".length);
        for (const [accId, cred] of credsByAccount) {
          const secret = ((cred!.config ?? {}) as { appSecret?: string }).appSecret;
          if (!secret) {
            if (isProd) {
              logger.warn(TAG, "FB webhook avvist: ingen appSecret for page (fail-closed i prod)", { pageId: accId });
              return res.sendStatus(403);
            }
            continue;
          }
          let ok = false;
          try {
            const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
            ok = got.length === expected.length
              && crypto.timingSafeEqual(Buffer.from(got, "hex"), Buffer.from(expected, "hex"));
          } catch { ok = false; }
          if (!ok) {
            logger.warn(TAG, "FB signatur-mismatch", { pageId: accId });
            return res.sendStatus(403);
          }
        }
      } else {
        if (isProd) {
          logger.warn(TAG, "FB webhook avvist: ukjente pages (fail-closed i prod)", { accountIds });
          return res.sendStatus(403);
        }
      }

      for (const entry of body.entry) {
        const accountId = safeStr(entry.id);
        if (!accountId) continue;
        const cred = credsByAccount.get(accountId);
        if (!cred) {
          logger.warn(TAG, "ukjent FB-page, ignorerer", { pageId: accountId });
          continue;
        }
        for (const m of entry.messaging ?? []) {
          if (m.message?.is_echo) continue;
          const text = safeStr(m.message?.text);
          const mid = safeStr(m.message?.mid);
          const senderId = safeStr(m.sender?.id);
          // Hopp over meldinger som er fra siden selv (recipient er PSID-en hos kunden).
          if (!text || !mid || !senderId) continue;
          if (senderId === accountId) continue;
          await ingestSocialDm({
            tenantId: cred.tenantId,
            provider: "facebook_dm",
            externalAccountId: accountId,
            conversationId: senderId,
            externalMessageId: mid,
            contactHandle: null,
            contactName: null,
            bodyText: text,
          });
        }
      }
      res.sendStatus(200);
    } catch (err) {
      logger.warn(TAG, "FB webhook feilet", { error: String(err) });
      res.sendStatus(200);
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
