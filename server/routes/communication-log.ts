// Task #395 — E-post-utboks: arkivlesing + retry/stats/bulk-retry-API.
// Brukes av `EpostOutbox`-siden under Markedsføring → Utboks. Eldre
// `KommunikasjonsloggTab` fortsetter å bruke list/stats-endepunktene.

import type { Express, Request } from "express";
import { makeResend } from "../lib/outbound-guard";
import { z } from "zod";
import { eq, and } from "drizzle-orm";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import { logger } from "../logger";
import { db } from "../db";
import {
  users,
  surveyApprovalQueue,
  type CommunicationLog,
} from "@shared/schema";

const TAG = "CommunicationLog";

// Task #1152 — Hjelpere for å skrive audit-log på admin-utløste requeue-er.
// Bruker samme stil som `admin-storefront-deploy.ts`: best-effort skriving
// (fanger feil) slik at audit aldri blokkerer selve operasjonen.
function adminUserLabel(req: { user?: unknown }): string {
  const u = req.user as { id?: string; username?: string; email?: string } | undefined;
  return u?.username ?? u?.email ?? u?.id ?? "ukjent-admin";
}

function clientIp(req: { ip?: string; headers: Record<string, unknown> }): string | null {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) return fwd.split(",")[0]!.trim();
  return req.ip ?? null;
}

async function writeRequeueAudit(
  req: { user?: unknown; ip?: string; headers: Record<string, unknown> },
  opts: {
    action: "communication_log.requeue" | "communication_log.bulk_requeue";
    entityId: string;
    details: Record<string, unknown>;
  },
): Promise<void> {
  try {
    await storage.createAuditLog({
      adminUser: adminUserLabel(req),
      action: opts.action,
      entityType: "communication_log",
      entityId: opts.entityId,
      details: opts.details,
      ipAddress: clientIp(req),
    });
  } catch (err) {
    logger.warn(TAG, "audit log write failed", {
      action: opts.action,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

interface ResendCreds { apiKey: string; fromEmail: string }
// Task #1894 — 15-min TTL: Replit-connector-tokens roteres, og en
// pod som har levd i timer/dager med en utløpt cred kan ellers
// kaste 401 ved første e-post-retry. TTL gir oss en deterministisk
// refresh-grense uten å trenge invalidering på utsiden.
const RESEND_CREDS_TTL_MS = 15 * 60 * 1000;
let cachedCreds: ResendCreds | null = null;
let cachedCredsExpiresAt = 0;

async function getResendCreds(): Promise<ResendCreds> {
  if (cachedCreds && Date.now() < cachedCredsExpiresAt) return cachedCreds;
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const xReplitToken = process.env.REPL_IDENTITY
    ? "repl " + process.env.REPL_IDENTITY
    : process.env.WEB_REPL_RENEWAL
      ? "depl " + process.env.WEB_REPL_RENEWAL
      : null;
  if (!hostname || !xReplitToken) throw new Error("Replit connector not configured");
  const data = await fetch(
    "https://" + hostname + "/api/v2/connection?include_secrets=true&connector_names=resend",
    { headers: { Accept: "application/json", "X-Replit-Token": xReplitToken } },
  ).then((r) => r.json()).then((d: { items?: Array<{ settings?: Record<string, string> }> }) => d.items?.[0]);
  const apiKey = data?.settings?.api_key;
  if (!apiKey) throw new Error("Resend not connected");
  cachedCreds = {
    apiKey,
    fromEmail: data?.settings?.from_email ?? "Royal Tan <noreply@betakaroten.plus>",
  };
  cachedCredsExpiresAt = Date.now() + RESEND_CREDS_TTL_MS;
  return cachedCreds;
}

// Bygger en e-post fra en logg-rad og sender via Resend. Returnerer
// {messageId} ved suksess. Brukes både fra single-retry og bulk-retry.
async function resendFromLog(log: CommunicationLog): Promise<{ messageId: string | null }> {
  if (log.channel === "sms") {
    // Task #996 — SMS-retry: bruker lagret textContent som body. Sender via
    // samme Twilio-klient som sendGenericSms, men uten å skrive ny rad
    // (markCommunicationLogResult oppdaterer originalraden).
    if (!log.textContent) {
      throw new Error("SMS-rad mangler text_content — kan ikke sende på nytt");
    }
    const { sendSmsRaw } = await import("../sms");
    const { providerSid } = await sendSmsRaw({
      to: log.recipientAddress,
      body: log.textContent,
      from: log.senderAddress ?? undefined,
    });
    return { messageId: providerSid };
  }
  if (log.channel !== "email") {
    throw new Error(`Kan ikke sende på nytt: kanal '${log.channel}' støttes ikke`);
  }
  if (!log.htmlContent && !log.textContent) {
    throw new Error("Logg-rad mangler html_content/text_content — kan ikke gjenoppbygges");
  }
  const creds = await getResendCreds();
  const fromAddress = log.senderAddress ?? creds.fromEmail;
  const client = makeResend(creds.apiKey);
  // Resend krever enten html, text eller react. Vi har validert over at
  // raden har minst én. `as never` brukes for å hoppe forbi en
  // discriminated-union-typing i Resend-SDK-et som ikke spiller pent med
  // betinget assembly av payloaden.
  const payload: Record<string, unknown> = {
    from: fromAddress,
    to: log.recipientAddress,
    subject: log.subject ?? "(uten emne)",
  };
  if (log.htmlContent) payload.html = log.htmlContent;
  if (log.textContent) payload.text = log.textContent;
  const result = await client.emails.send(payload as never);
  return { messageId: result?.data?.id ?? null };
}

const WINDOW_MAP: Record<string, number> = {
  "1h":   60 * 60 * 1000,
  "24h":  24 * 60 * 60 * 1000,
  "7d":   7 * 24 * 60 * 60 * 1000,
  "30d":  30 * 24 * 60 * 60 * 1000,
};

const bulkRetryQuerySchema = z.object({
  status: z.enum(["failed", "bouncing"]).default("failed"),
  olderThan: z.string().optional(),
  channel: z.string().optional(),
  limit: z.coerce.number().int().positive().max(500).default(100),
});

export function registerCommunicationLogRoutes(app: Express) {
  app.get("/api/admin/communication-log", requireAdmin, asyncHandler(async (req, res) => {
    const { channel, type, status, dateFrom, dateTo, search, limit, offset, permanentlyFailed, engagementLevel } = req.query;
    const engagement = engagementLevel === "high" || engagementLevel === "low"
      ? (engagementLevel as "high" | "low")
      : undefined;
    const options = {
      channel: channel as string | undefined,
      type: type as string | undefined,
      status: status as string | undefined,
      dateFrom: dateFrom ? new Date(dateFrom as string) : undefined,
      dateTo: dateTo ? new Date(new Date(dateTo as string).getTime() + 24 * 60 * 60 * 1000 - 1) : undefined,
      search: search as string | undefined,
      limit: limit ? parseInt(limit as string, 10) : 50,
      offset: offset ? parseInt(offset as string, 10) : 0,
      // Task #1146 — Filter "Permanent feilet" — speiler daily-alert-kriteriene
      // (status='failed' AND retryCount >= MAX_ATTEMPTS).
      permanentlyFailed: permanentlyFailed === "1" || permanentlyFailed === "true",
      // Task #468 — Engasjement-nivå-filter ("high" / "low") — driver
      // "engasjement"-dropdown i Markedsføring → Utboks og SMS-flows.
      engagementLevel: engagement,
    };

    const [logs, total] = await Promise.all([
      storage.getCommunicationLogs(options),
      storage.getCommunicationLogCount(options),
    ]);

    res.json({ logs, total, limit: options.limit, offset: options.offset });
  }));

  app.get("/api/admin/communication-log/stats", requireAdmin, asyncHandler(async (_req, res) => {
    const stats = await storage.getCommunicationLogStats();
    res.json(stats);
  }));

  // Task #395 — Utboks-stats med konfigurerbart vindu (default 24t).
  app.get("/api/admin/email-outbox/stats", requireAdmin, asyncHandler(async (req, res) => {
    const window = String(req.query.window ?? "24h");
    const windowMs = WINDOW_MAP[window] ?? WINDOW_MAP["24h"];
    const stats = await storage.getEmailOutboxStats(windowMs);
    res.json({ ...stats, window });
  }));

  // Task #448 — Engagement-rapport: åpne-/klikk-rate per template-kind.
  app.get("/api/admin/email-engagement/by-kind", requireAdmin, asyncHandler(async (req, res) => {
    const window = String(req.query.window ?? "30d");
    const windowMs = WINDOW_MAP[window] ?? WINDOW_MAP["30d"];
    const stats = await storage.getEmailEngagementStatsByKind(windowMs);
    res.json({ window, rows: stats });
  }));

  // Task #448 — DLR-status per Twilio-avsendernummer (siste 30d default).
  app.get("/api/admin/sms-dlr/by-number", requireAdmin, asyncHandler(async (req, res) => {
    const window = String(req.query.window ?? "30d");
    const windowMs = WINDOW_MAP[window] ?? WINDOW_MAP["30d"];
    const stats = await storage.getSmsDlrStatsByNumber(windowMs);
    res.json({ window, rows: stats });
  }));

  // Task #448 — DLR-status per SMS-flyt (login/cart/order/portal/...).
  app.get("/api/admin/sms-dlr/by-flow", requireAdmin, asyncHandler(async (req, res) => {
    const window = String(req.query.window ?? "30d");
    const windowMs = WINDOW_MAP[window] ?? WINDOW_MAP["30d"];
    const stats = await storage.getSmsDlrStatsByFlow(windowMs);
    res.json({ window, rows: stats });
  }));

  // Task #468 — Engasjement per artikkel/kampanje (per relatert objekt).
  // Returnerer rader gruppert på (relatedEntityType, relatedEntityId, type)
  // med åpnings- og klikkrate. Brukes av "Per relatert objekt"-kortet i
  // Markedsføring → Utboks.
  app.get("/api/admin/email-engagement/by-entity", requireAdmin, asyncHandler(async (req, res) => {
    const window = String(req.query.window ?? "30d");
    const windowMs = WINDOW_MAP[window] ?? WINDOW_MAP["30d"];
    const entityType = req.query.entityType ? String(req.query.entityType) : undefined;
    const limit = req.query.limit ? Math.max(1, Math.min(parseInt(String(req.query.limit), 10) || 50, 500)) : 50;
    const rows = await storage.getEmailEngagementByEntity(windowMs, { entityType, limit });
    res.json({ window, rows });
  }));

  // Task #468 — Best/dårligst presterende e-poster siste 30d.
  app.get("/api/admin/email-engagement/top", requireAdmin, asyncHandler(async (req, res) => {
    const window = String(req.query.window ?? "30d");
    const windowMs = WINDOW_MAP[window] ?? WINDOW_MAP["30d"];
    const order = req.query.order === "worst" ? "worst" : "best";
    const limit = req.query.limit ? Math.max(1, Math.min(parseInt(String(req.query.limit), 10) || 10, 50)) : 10;
    const minSent = req.query.minSent ? Math.max(1, parseInt(String(req.query.minSent), 10) || 5) : 5;
    const rows = await storage.getEmailEngagementTop(windowMs, { order, limit, minSent });
    res.json({ window, order, rows });
  }));

  // Task #468 — SMS-leveranse per artikkel/kampanje (per relatert objekt).
  app.get("/api/admin/sms-dlr/by-entity", requireAdmin, asyncHandler(async (req, res) => {
    const window = String(req.query.window ?? "30d");
    const windowMs = WINDOW_MAP[window] ?? WINDOW_MAP["30d"];
    const entityType = req.query.entityType ? String(req.query.entityType) : undefined;
    const limit = req.query.limit ? Math.max(1, Math.min(parseInt(String(req.query.limit), 10) || 50, 500)) : 50;
    const rows = await storage.getSmsDlrByEntity(windowMs, { entityType, limit });
    res.json({ window, rows });
  }));

  // Task #468 — Best/dårligst presterende SMS siste 30d (etter leveringsrate).
  app.get("/api/admin/sms-dlr/top", requireAdmin, asyncHandler(async (req, res) => {
    const window = String(req.query.window ?? "30d");
    const windowMs = WINDOW_MAP[window] ?? WINDOW_MAP["30d"];
    const order = req.query.order === "worst" ? "worst" : "best";
    const limit = req.query.limit ? Math.max(1, Math.min(parseInt(String(req.query.limit), 10) || 10, 50)) : 10;
    const minSent = req.query.minSent ? Math.max(1, parseInt(String(req.query.minSent), 10) || 5) : 5;
    const rows = await storage.getSmsDlrTop(windowMs, { order, limit, minSent });
    res.json({ window, order, rows });
  }));

  // Task #395 — Manuell retry. Henter rad, gjenoppbygger e-post fra lagret
  // payload, sender via Resend, og logger ny status. Idempotens-vernet:
  // raden settes først til 'queued' (med retry_count++), og deretter
  // 'sent' eller 'failed' avhengig av Resend-svaret.
  app.post("/api/admin/communication-log/:id/retry", requireAdmin, asyncHandler(async (req, res) => {
    const log = await storage.getCommunicationLogById(req.params.id);
    if (!log) {
      res.status(404).json({ error: "Logg-rad ikke funnet" });
      return;
    }
    if (log.status !== "failed" && log.status !== "bouncing") {
      res.status(400).json({
        error: `Kan kun re-sende rader med status 'failed' eller 'bouncing' (status='${log.status}')`,
      });
      return;
    }
    const queued = await storage.markCommunicationLogRetrying(log.id);
    if (!queued) {
      res.status(500).json({ error: "Klarte ikke flagge raden for retry" });
      return;
    }
    try {
      const { messageId } = await resendFromLog(queued);
      await storage.markCommunicationLogResult(queued.id, {
        status: "sent",
        messageId,
        errorMessage: null,
      });
      res.json({ ok: true, status: "sent", messageId, retryCount: queued.retryCount });
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : String(err);
      await storage.markCommunicationLogResult(queued.id, {
        status: "failed",
        errorMessage: reason,
      });
      logger.warn(TAG, "retry failed", { id: queued.id, error: reason });
      res.status(502).json({ ok: false, status: "failed", error: reason, retryCount: queued.retryCount });
    }
  }));

  // Task #395 — Bulk-retry. Henter opptil `limit` rader som matcher status
  // (+ valgfri olderThan-vindu) og sender hver via samme retry-flyt.
  // Returnerer en oppsummering så UI kan vise hvor mange som lyktes.
  app.post("/api/admin/email-outbox/bulk-retry", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = bulkRetryQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "Ugyldige parametre", issues: parsed.error.issues });
      return;
    }
    const { status, olderThan, channel, limit } = parsed.data;
    const olderThanMs = olderThan ? WINDOW_MAP[olderThan] : undefined;
    const candidates = await storage.findRetryableLogs({
      status,
      olderThanMs,
      channel: channel ?? "email",
      limit,
    });
    let succeeded = 0;
    let failed = 0;
    const errors: Array<{ id: string; error: string }> = [];
    for (const log of candidates) {
      const queued = await storage.markCommunicationLogRetrying(log.id);
      if (!queued) {
        failed++;
        continue;
      }
      try {
        const { messageId } = await resendFromLog(queued);
        await storage.markCommunicationLogResult(queued.id, {
          status: "sent",
          messageId,
          errorMessage: null,
        });
        succeeded++;
      } catch (err: unknown) {
        const reason = err instanceof Error ? err.message : String(err);
        await storage.markCommunicationLogResult(queued.id, {
          status: "failed",
          errorMessage: reason,
        });
        errors.push({ id: queued.id, error: reason });
        failed++;
      }
    }
    res.json({
      ok: true,
      attempted: candidates.length,
      succeeded,
      failed,
      errors: errors.slice(0, 20),
    });
  }));

  // Task #1146 — Manuell re-trigger for "gitt opp"-rader. Til forskjell fra
  // /retry (som sender direkte via Resend basert på lagret html/text), tar
  // /requeue raden tilbake i flush-jobbens kø: status=queued, retryCount=0,
  // nextRetryAt=null. Dette er nødvendig for AI win-back-rader som ikke har
  // egen html_content lagret — flush-jobben renderer malen og sender på nytt
  // ved neste kjøring. Krever at raden faktisk er permanent feilet
  // (status='failed' OG retryCount >= MAX_ATTEMPTS).
  app.post("/api/admin/communication-log/:id/requeue", requireAdmin, asyncHandler(async (req, res) => {
    const log = await storage.getCommunicationLogById(req.params.id);
    if (!log) {
      res.status(404).json({ error: "Logg-rad ikke funnet" });
      return;
    }
    if (log.status !== "failed" || (log.retryCount ?? 0) < 3) {
      res.status(400).json({
        error: `Kan kun re-trigge rader som er permanent feilet (status='failed' og retryCount >= 3). Status='${log.status}', retryCount=${log.retryCount ?? 0}`,
      });
      return;
    }
    const updated = await storage.requeueFinalFailedCommunicationLog(log.id);
    if (!updated) {
      res.status(500).json({ error: "Klarte ikke re-trigge raden" });
      return;
    }
    logger.info(TAG, "manual requeue of final-failed row", { id: updated.id, type: updated.type });
    await writeRequeueAudit(req, {
      action: "communication_log.requeue",
      entityId: updated.id,
      details: {
        type: updated.type,
        channel: updated.channel,
        recipientAddress: updated.recipientAddress,
        previousRetryCount: log.retryCount ?? 0,
      },
    });
    res.json({ ok: true, status: updated.status, retryCount: updated.retryCount });
  }));

  // Task #1150 — Bulk-variant av /requeue. Re-trigger alle permanent feilede
  // rader (status='failed' OG retryCount >= MAX_ATTEMPTS) for en kanal/type
  // i én operasjon. Brukes etter Resend-utfall hvor mange rader har gitt opp
  // samtidig og driften ellers måtte klikke seg gjennom dem én og én.
  // `limit` (default 200, maks 1000) er en sikkerhetsbrems.
  app.post("/api/admin/email-outbox/bulk-requeue", requireAdmin, asyncHandler(async (req, res) => {
    const schema = z.object({
      channel: z.string().optional(),
      type: z.string().optional(),
      limit: z.coerce.number().int().positive().max(1000).default(200),
    });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "Ugyldige parametre", issues: parsed.error.issues });
      return;
    }
    const { channel, type, limit } = parsed.data;
    const result = await storage.requeueAllFinalFailedCommunicationLogs({
      channel: channel ?? "email",
      type,
      limit,
    });
    logger.info(TAG, "bulk requeue of final-failed rows", { ...result, channel: channel ?? "email", type, limit });
    await writeRequeueAudit(req, {
      action: "communication_log.bulk_requeue",
      entityId: `bulk:${channel ?? "email"}:${type ?? "all"}`,
      details: {
        updated: result.updated,
        channel: channel ?? "email",
        type: type ?? null,
        limit,
      },
    });
    res.json({ ok: true, updated: result.updated, limit });
  }));

  // Task #1455 — La første support-respondent kvittere ut den automatiske
  // handoff-raden ("survey_negative_followup" / metadata.source='auto_handoff")
  // slik at det blir tydelig at en menneskelig agent har overtatt saken.
  // Skriver ack-info inn i communication_logs.metadata og speiler det til
  // survey_approval_queue-raden (kind=support_followup, subjectId=response.id)
  // slik at support-køen viser hvem som tok saken.
  app.post(
    "/api/admin/communication-log/:id/acknowledge-handoff",
    requireAdmin,
    asyncHandler(async (req: Request, res) => {
      const log = await storage.getCommunicationLogById(req.params.id);
      if (!log) {
        res.status(404).json({ error: "Logg-rad ikke funnet" });
        return;
      }
      const meta = (log.metadata && typeof log.metadata === "object")
        ? (log.metadata as Record<string, unknown>)
        : {};
      const isAutoHandoff =
        meta.source === "auto_handoff" ||
        meta.autoHandoff === true ||
        log.type === "survey_negative_followup";
      if (!isAutoHandoff) {
        res.status(400).json({ error: "ikke_auto_handoff" });
        return;
      }
      if (meta.acknowledgedAt && meta.acknowledgedBy) {
        res.json({
          ok: true,
          alreadyAcknowledged: true,
          acknowledgedAt: meta.acknowledgedAt,
          acknowledgedBy: meta.acknowledgedBy,
          acknowledgedByName: meta.acknowledgedByName ?? null,
        });
        return;
      }
      const session = (req as Request & { session?: { userId?: string } }).session ?? {};
      const userId = session.userId ?? null;
      if (!userId) {
        res.status(401).json({ error: "ingen_session" });
        return;
      }
      let displayName: string | null = null;
      try {
        const [u] = await db
          .select({ displayName: users.displayName, email: users.email })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);
        displayName = u?.displayName ?? u?.email ?? null;
      } catch (err) {
        logger.warn(TAG, "lookup user for ack failed", { e: String(err) });
      }
      const acknowledgedAt = new Date();
      const nextMeta: Record<string, unknown> = {
        ...meta,
        acknowledgedAt: acknowledgedAt.toISOString(),
        acknowledgedBy: userId,
        acknowledgedByName: displayName,
      };
      const { communicationLogs } = await import("@shared/schema");
      await db
        .update(communicationLogs)
        .set({ metadata: nextMeta })
        .where(eq(communicationLogs.id, log.id));

      // Speil til support-køen: finn den tilhørende survey_approval_queue-
      // raden (kind=support_followup, subjectId = survey_response.id) og
      // sett ack-feltene. Best-effort — feilen skal ikke maskere ack på
      // selve communication-log-raden.
      let queueUpdated = false;
      if (log.relatedEntityType === "survey_response" && log.relatedEntityId) {
        try {
          const result = await db
            .update(surveyApprovalQueue)
            .set({
              acknowledgedAt,
              acknowledgedBy: userId,
              acknowledgedByName: displayName,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(surveyApprovalQueue.kind, "support_followup"),
                eq(surveyApprovalQueue.subjectId, log.relatedEntityId),
              ),
            )
            .returning({ id: surveyApprovalQueue.id });
          queueUpdated = result.length > 0;
        } catch (err) {
          logger.warn(TAG, "update support_queue ack failed", { e: String(err) });
        }
      }

      logger.info(TAG, "auto-handoff acknowledged", {
        id: log.id,
        userId,
        queueUpdated,
      });
      res.json({
        ok: true,
        acknowledgedAt: acknowledgedAt.toISOString(),
        acknowledgedBy: userId,
        acknowledgedByName: displayName,
        queueUpdated,
      });
    }),
  );

  app.get("/api/admin/communication-log/:id", requireAdmin, asyncHandler(async (req, res) => {
    const log = await storage.getCommunicationLogById(req.params.id);
    if (!log) {
      return res.status(404).json({ error: "Log not found" });
    }
    res.json(log);
  }));
}
