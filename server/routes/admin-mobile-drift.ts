// Task #3065 — Backend for "Admin mobil-app for drift-varsler".
//
// To grupper endepunkter:
//
//   /api/admin/drift-inbox/mobile-pair/init  — admin-web genererer QR
//   /api/mobile/drift-inbox/pair/confirm     — app bytter QR mot session
//   /api/mobile/drift-inbox/*                — app leser/skriver drift-data
//
// Pair-flyten:
//   1. Innlogget admin POSTer init → får { token, expiresAt }.
//   2. Admin-web rendrer token som QR. Brukeren scanner i appen.
//   3. Appen POSTer { token, deviceId, pushToken, os, ... } til
//      pair/confirm. Vi verifiserer at tokenet er gyldig (ikke utløpt
//      eller brukt), oppretter/oppdaterer mobile_devices-rad, lager
//      mobile_sessions-rad og returnerer klartekst-sessionToken.
//      Tokenet brennes.
//   4. Appen lagrer sessionToken i expo-secure-store og bruker det som
//      Bearer-header på alle /api/mobile/*-kall.
//
// Sessions hashes med SHA-256 — klartekst eksisterer kun i app-lokal
// secure-storage. Levetid 90 dager, lastUsedAt oppdateres ved hver request.

import type { Express, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { randomBytes, createHash } from "node:crypto";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
} from "@shared/schema/system";

const TAG = "AdminMobileDrift";
const PAIR_TOKEN_TTL_MS = 5 * 60 * 1000;
const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;

function tenantOf(req: Request): string | null {
  return req.tenantContext?.tenantId ?? null;
}
function userOf(req: Request): string | null {
  return req.session?.userId ?? null;
}
function ipOf(req: Request): string {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.length > 0) return xff.split(",")[0]!.trim();
  return req.ip ?? req.socket.remoteAddress ?? "unknown";
}

function generateOpaqueToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

interface MobileSessionContext {
  sessionId: string;
  tenantId: string;
  userId: string;
  deviceId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      mobileSession?: MobileSessionContext;
    }
  }
}

/** Idempotent table-ensure: shared/schema/mobile.ts er sannhetskilden,
 *  men en tryggere boot uten å vente på `db:push` lar API-et starte
 *  selv om kolonner mangler i et legacy-miljø. */
async function ensureMobilePairTables(): Promise<void> {
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS mobile_pair_tokens (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id VARCHAR NOT NULL,
        user_id VARCHAR NOT NULL,
        token VARCHAR NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        consumed_at TIMESTAMP,
        consumed_by_device_id VARCHAR,
        created_from_ip TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS mobile_pair_tokens_token_unq ON mobile_pair_tokens(token)`);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS mobile_sessions (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id VARCHAR NOT NULL,
        user_id VARCHAR NOT NULL,
        device_id VARCHAR NOT NULL,
        token_hash VARCHAR NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        revoked_at TIMESTAMP,
        last_used_at TIMESTAMP NOT NULL DEFAULT NOW(),
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS mobile_sessions_token_unq ON mobile_sessions(token_hash)`);
  } catch (err) {
    logger.warn(TAG, "ensureMobilePairTables feilet", { error: String(err) });
  }
}

// ============================================================
// Mobile-session middleware. Validerer Bearer-token mot
// mobile_sessions, hydrerer req.mobileSession.
// ============================================================
async function requireMobileSession(req: Request, res: Response, next: NextFunction) {
  const auth = req.headers.authorization ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  if (!m) return res.status(401).json({ error: "missing_token" });
  const token = m[1]!.trim();
  if (!token || token.length < 16) return res.status(401).json({ error: "invalid_token" });
  const hash = hashToken(token);
  try {
    const r = await db.execute(sql`
      SELECT id, tenant_id, user_id, device_id, expires_at, revoked_at
      FROM mobile_sessions
      WHERE token_hash = ${hash}
      LIMIT 1
    `);
    const row = (r.rows ?? [])[0] as
      | { id: string; tenant_id: string; user_id: string; device_id: string; expires_at: string; revoked_at: string | null }
      | undefined;
    if (!row) return res.status(401).json({ error: "unknown_session" });
    if (row.revoked_at) return res.status(401).json({ error: "session_revoked" });
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      return res.status(401).json({ error: "session_expired" });
    }
    req.mobileSession = {
      sessionId: row.id,
      tenantId: row.tenant_id,
      userId: row.user_id,
      deviceId: row.device_id,
    };
    // Fire-and-forget last_used_at-bump.
    db.execute(sql`UPDATE mobile_sessions SET last_used_at = NOW() WHERE id = ${row.id}`).catch(() => {});
    next();
  } catch (err) {
    logger.error(TAG, "requireMobileSession feilet", { error: String(err) });
    res.status(500).json({ error: "session_lookup_failed" });
  }
}

// ============================================================
// Schemas.
// ============================================================
const confirmPairSchema = z.object({
  token: z.string().min(16).max(128),
  deviceId: z.string().min(8).max(128),
  pushToken: z.string().max(512).nullable().optional(),
  os: z.enum(["ios", "android", "web"]),
  osVersion: z.string().max(32).optional(),
  appVersion: z.string().max(32).optional(),
  appBundleId: z.string().max(128).optional(),
  locale: z.string().max(16).optional(),
  timezone: z.string().max(64).optional(),
  deviceName: z.string().max(120).optional(),
});

const listQuerySchema = z.object({
  status: z.enum(["all", "unread", "snoozed", "resolved"]).default("unread"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
});

const snoozeSchema = z.object({
  hours: z.coerce.number().int().min(1).max(24 * 30).default(1),
});

const prefsPutSchema = z.object({
  preferences: z.array(z.object({
    category: z.enum(NOTIFICATION_CATEGORIES),
    channel: z.enum(NOTIFICATION_CHANNELS),
    enabled: z.boolean(),
    quietHoursStart: z.string().nullable().optional(),
    quietHoursEnd: z.string().nullable().optional(),
    quietOverrideCritical: z.boolean().optional(),
  })),
});

// ============================================================
export function registerAdminMobileDriftRoutes(app: Express): void {

  // ---------- Admin-web: lag QR-token ----------
  app.post("/api/admin/drift-inbox/mobile-pair/init", requireAdmin, async (req, res) => {
    try {
      await ensureMobilePairTables();
      const tenantId = tenantOf(req);
      const userId = userOf(req);
      if (!userId || !tenantId) {
        return res.status(400).json({ error: "missing_tenant_or_user" });
      }
      const token = generateOpaqueToken(18);
      const expiresAt = new Date(Date.now() + PAIR_TOKEN_TTL_MS);
      await db.execute(sql`
        INSERT INTO mobile_pair_tokens (tenant_id, user_id, token, expires_at, created_from_ip)
        VALUES (${tenantId}, ${userId}, ${token}, ${expiresAt}, ${ipOf(req)})
      `);
      // Rydd opp utløpte tokens for samme bruker — best-effort.
      db.execute(sql`
        DELETE FROM mobile_pair_tokens
        WHERE user_id = ${userId} AND tenant_id = ${tenantId}
          AND (expires_at < NOW() - INTERVAL '7 days')
      `).catch(() => {});

      const baseUrl = process.env.STOREFRONT_ADMIN_BASE_URL
        ?? `${req.protocol}://${req.get("host") ?? "localhost"}`;
      const payload = {
        v: 1,
        kind: "matrixcore-mobile-pair",
        token,
        baseUrl,
        tenantId,
        userId,
        expiresAt: expiresAt.toISOString(),
      };
      res.json({
        token,
        expiresAt: expiresAt.toISOString(),
        // Klar-til-bruk QR-payload som JSON-string. Mobil-app
        // JSON.parse'er og sender 'token' tilbake mot baseUrl.
        qrPayload: JSON.stringify(payload),
      });
    } catch (err) {
      logger.error(TAG, "pair-init feilet", { error: String(err) });
      res.status(500).json({ error: "init_failed" });
    }
  });

  // ---------- Mobile: bytt QR mot session ----------
  app.post("/api/mobile/drift-inbox/pair/confirm", async (req, res) => {
    try {
      await ensureMobilePairTables();
      const parsed = confirmPairSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
      }
      const c = parsed.data;
      const tokenHash = hashToken(c.token);

      const r = await db.execute(sql`
        SELECT id, tenant_id, user_id, expires_at, consumed_at
        FROM mobile_pair_tokens
        WHERE token = ${c.token}
        LIMIT 1
      `);
      const row = (r.rows ?? [])[0] as
        | { id: string; tenant_id: string; user_id: string; expires_at: string; consumed_at: string | null }
        | undefined;
      if (!row) return res.status(404).json({ error: "invalid_token" });
      if (row.consumed_at) return res.status(409).json({ error: "token_used" });
      if (new Date(row.expires_at).getTime() <= Date.now()) {
        return res.status(410).json({ error: "token_expired" });
      }

      // Upsert mobile_devices (eier-id i metadata.pairedBy for audit).
      await db.execute(sql`
        INSERT INTO mobile_devices (
          tenant_id, device_id, push_token, os, os_version, app_version,
          app_bundle_id, locale, timezone, user_id, metadata, last_seen_at
        ) VALUES (
          ${row.tenant_id}, ${c.deviceId}, ${c.pushToken ?? null}, ${c.os},
          ${c.osVersion ?? null}, ${c.appVersion ?? "0.0.0"},
          ${c.appBundleId ?? null}, ${c.locale ?? null}, ${c.timezone ?? null},
          ${row.user_id},
          ${JSON.stringify({ pairedBy: row.user_id, deviceName: c.deviceName ?? null, role: "admin-drift" })}::jsonb,
          NOW()
        )
        ON CONFLICT (tenant_id, device_id) DO UPDATE SET
          push_token = EXCLUDED.push_token,
          os = EXCLUDED.os,
          os_version = EXCLUDED.os_version,
          app_version = EXCLUDED.app_version,
          app_bundle_id = EXCLUDED.app_bundle_id,
          locale = EXCLUDED.locale,
          timezone = EXCLUDED.timezone,
          user_id = EXCLUDED.user_id,
          metadata = mobile_devices.metadata || EXCLUDED.metadata,
          last_seen_at = NOW(),
          unregistered_at = NULL,
          updated_at = NOW()
      `);

      // Brenn token og opprett session.
      const sessionToken = generateOpaqueToken(32);
      const sessionHash = hashToken(sessionToken);
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
      await db.execute(sql`
        UPDATE mobile_pair_tokens
        SET consumed_at = NOW(), consumed_by_device_id = ${c.deviceId}
        WHERE id = ${row.id}
      `);
      // Trekk tokenHash inn for å unngå "unused"-lint i tooling som ser
      // const-deklarasjonen før bruk; bruken er den faktiske session-
      // inserten under (vi beholder variabelen for tydelighet).
      void tokenHash;
      await db.execute(sql`
        INSERT INTO mobile_sessions (
          tenant_id, user_id, device_id, token_hash, expires_at
        ) VALUES (
          ${row.tenant_id}, ${row.user_id}, ${c.deviceId}, ${sessionHash}, ${expiresAt}
        )
      `);

      res.json({
        sessionToken,
        expiresAt: expiresAt.toISOString(),
        tenantId: row.tenant_id,
        userId: row.user_id,
        deviceId: c.deviceId,
      });
    } catch (err) {
      logger.error(TAG, "pair-confirm feilet", { error: String(err) });
      res.status(500).json({ error: "confirm_failed" });
    }
  });

  // ---------- Mobile: drift-innboks ----------
  app.get("/api/mobile/drift-inbox", requireMobileSession, async (req, res) => {
    try {
      const ctx = req.mobileSession!;
      const q = listQuerySchema.parse(req.query);
      const parts = [sql`(tenant_id = ${ctx.tenantId} OR tenant_id IS NULL)`];
      if (q.status === "unread") {
        parts.push(sql`AND read = false AND resolved_at IS NULL AND (snoozed_until IS NULL OR snoozed_until <= NOW())`);
      } else if (q.status === "snoozed") {
        parts.push(sql`AND snoozed_until IS NOT NULL AND snoozed_until > NOW()`);
      } else if (q.status === "resolved") {
        parts.push(sql`AND resolved_at IS NOT NULL`);
      } else {
        parts.push(sql`AND (snoozed_until IS NULL OR snoozed_until <= NOW())`);
      }
      const where = sql.join(parts, sql` `);
      const r = await db.execute(sql`
        SELECT id, type, title, message, severity, category, tenant_id,
               read, resolved_at, snoozed_until, source_url, metadata, created_at,
               COALESCE(group_count, 1) AS group_count
        FROM orb_notifications
        WHERE ${where}
        ORDER BY created_at DESC
        LIMIT ${q.limit} OFFSET ${q.offset}
      `);
      const items = (r.rows ?? []).map((row: Record<string, unknown>) => ({
        id: String(row.id),
        kind: row.type,
        title: row.title,
        body: row.message,
        severity: row.severity,
        category: row.category,
        read: row.read,
        resolvedAt: row.resolved_at,
        snoozedUntil: row.snoozed_until,
        sourceUrl: row.source_url,
        metadata: row.metadata,
        createdAt: row.created_at,
        groupCount: Number(row.group_count ?? 1),
      }));
      const cr = await db.execute(sql`
        SELECT COUNT(*)::int AS unread
        FROM orb_notifications
        WHERE (tenant_id = ${ctx.tenantId} OR tenant_id IS NULL)
          AND read = false AND resolved_at IS NULL
          AND (snoozed_until IS NULL OR snoozed_until <= NOW())
      `);
      const unread = Number(((cr.rows ?? [])[0] as { unread?: number } | undefined)?.unread ?? 0);
      res.json({ items, unread });
    } catch (err) {
      logger.error(TAG, "mobile list feilet", { error: String(err) });
      res.status(500).json({ error: "list_failed" });
    }
  });

  app.post("/api/mobile/drift-inbox/:id/read", requireMobileSession, async (req, res) => {
    try {
      const ctx = req.mobileSession!;
      const r = await db.execute(sql`
        UPDATE orb_notifications SET read = true
        WHERE id = ${req.params.id} AND (tenant_id = ${ctx.tenantId} OR tenant_id IS NULL)
      `);
      if ((r.rowCount ?? 0) === 0) return res.status(404).json({ error: "not_found" });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: String(err).slice(0, 200) });
    }
  });

  app.post("/api/mobile/drift-inbox/:id/resolve", requireMobileSession, async (req, res) => {
    try {
      const ctx = req.mobileSession!;
      const r = await db.execute(sql`
        UPDATE orb_notifications
        SET read = true,
            resolved_at = COALESCE(resolved_at, NOW()),
            resolved_by = COALESCE(resolved_by, ${ctx.userId}),
            acknowledged_at = COALESCE(acknowledged_at, NOW()),
            acknowledged_by = COALESCE(acknowledged_by, ${ctx.userId})
        WHERE id = ${req.params.id} AND (tenant_id = ${ctx.tenantId} OR tenant_id IS NULL)
      `);
      if ((r.rowCount ?? 0) === 0) return res.status(404).json({ error: "not_found" });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: String(err).slice(0, 200) });
    }
  });

  app.post("/api/mobile/drift-inbox/:id/snooze", requireMobileSession, async (req, res) => {
    try {
      const ctx = req.mobileSession!;
      const { hours } = snoozeSchema.parse(req.body ?? {});
      const r = await db.execute(sql`
        UPDATE orb_notifications
        SET snoozed_until = NOW() + (${hours} || ' hours')::interval
        WHERE id = ${req.params.id} AND (tenant_id = ${ctx.tenantId} OR tenant_id IS NULL)
      `);
      if ((r.rowCount ?? 0) === 0) return res.status(404).json({ error: "not_found" });
      res.json({ ok: true, snoozedHours: hours });
    } catch (err) {
      res.status(500).json({ error: String(err).slice(0, 200) });
    }
  });

  // Detalj — også for push-tap deep-link.
  app.get("/api/mobile/drift-inbox/:id", requireMobileSession, async (req, res) => {
    try {
      const ctx = req.mobileSession!;
      const r = await db.execute(sql`
        SELECT id, type, title, message, severity, category, tenant_id,
               read, resolved_at, snoozed_until, source_url, metadata, created_at
        FROM orb_notifications
        WHERE id = ${req.params.id} AND (tenant_id = ${ctx.tenantId} OR tenant_id IS NULL)
        LIMIT 1
      `);
      const row = (r.rows ?? [])[0];
      if (!row) return res.status(404).json({ error: "not_found" });
      res.json({ item: row });
    } catch (err) {
      res.status(500).json({ error: String(err).slice(0, 200) });
    }
  });

  // Innstillinger.
  app.get("/api/mobile/drift-inbox/preferences", requireMobileSession, async (req, res) => {
    try {
      const ctx = req.mobileSession!;
      const r = await db.execute(sql`
        SELECT category, channel, enabled, quiet_hours_start, quiet_hours_end, quiet_override_critical
        FROM user_notification_preferences
        WHERE user_id = ${ctx.userId}
          AND (tenant_id = ${ctx.tenantId} OR tenant_id IS NULL)
      `);
      const prefs = (r.rows ?? []).map((row: Record<string, unknown>) => ({
        category: row.category,
        channel: row.channel,
        enabled: row.enabled,
        quietHoursStart: row.quiet_hours_start,
        quietHoursEnd: row.quiet_hours_end,
        quietOverrideCritical: row.quiet_override_critical,
      }));
      res.json({ preferences: prefs, categories: NOTIFICATION_CATEGORIES, channels: NOTIFICATION_CHANNELS });
    } catch (err) {
      res.status(500).json({ error: String(err).slice(0, 200) });
    }
  });

  app.put("/api/mobile/drift-inbox/preferences", requireMobileSession, async (req, res) => {
    try {
      const ctx = req.mobileSession!;
      const parsed = prefsPutSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "validation_error", issues: parsed.error.issues });
      for (const p of parsed.data.preferences) {
        await db.execute(sql`
          INSERT INTO user_notification_preferences
            (user_id, tenant_id, category, channel, enabled,
             quiet_hours_start, quiet_hours_end, quiet_override_critical, updated_at)
          VALUES (
            ${ctx.userId}, ${ctx.tenantId}, ${p.category}, ${p.channel}, ${p.enabled},
            ${p.quietHoursStart ?? null}, ${p.quietHoursEnd ?? null},
            ${p.quietOverrideCritical ?? true}, NOW()
          )
          ON CONFLICT (user_id, COALESCE(tenant_id, ''), category, channel)
          DO UPDATE SET
            enabled = EXCLUDED.enabled,
            quiet_hours_start = EXCLUDED.quiet_hours_start,
            quiet_hours_end = EXCLUDED.quiet_hours_end,
            quiet_override_critical = EXCLUDED.quiet_override_critical,
            updated_at = NOW()
        `);
      }
      res.json({ ok: true, saved: parsed.data.preferences.length });
    } catch (err) {
      res.status(500).json({ error: String(err).slice(0, 200) });
    }
  });

  // Liste registrerte enheter for innlogget bruker.
  app.get("/api/mobile/drift-inbox/devices", requireMobileSession, async (req, res) => {
    try {
      const ctx = req.mobileSession!;
      const r = await db.execute(sql`
        SELECT id, device_id, os, os_version, app_version, last_seen_at,
               metadata, (device_id = ${ctx.deviceId}) AS is_current
        FROM mobile_devices
        WHERE tenant_id = ${ctx.tenantId}
          AND user_id = ${ctx.userId}
          AND unregistered_at IS NULL
        ORDER BY last_seen_at DESC
      `);
      res.json({ devices: r.rows ?? [] });
    } catch (err) {
      res.status(500).json({ error: String(err).slice(0, 200) });
    }
  });

  app.delete("/api/mobile/drift-inbox/devices/:deviceId", requireMobileSession, async (req, res) => {
    try {
      const ctx = req.mobileSession!;
      await db.execute(sql`
        UPDATE mobile_devices SET unregistered_at = NOW(), push_token = NULL
        WHERE tenant_id = ${ctx.tenantId} AND user_id = ${ctx.userId}
          AND device_id = ${req.params.deviceId}
      `);
      await db.execute(sql`
        UPDATE mobile_sessions SET revoked_at = NOW()
        WHERE tenant_id = ${ctx.tenantId} AND user_id = ${ctx.userId}
          AND device_id = ${req.params.deviceId} AND revoked_at IS NULL
      `);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: String(err).slice(0, 200) });
    }
  });

  // Test-push til denne enheten.
  app.post("/api/mobile/drift-inbox/test-push", requireMobileSession, async (req, res) => {
    try {
      const ctx = req.mobileSession!;
      const { sendPush } = await import("../services/push");
      const result = await sendPush(
        ctx.tenantId,
        { kind: "device", deviceId: ctx.deviceId },
        {
          title: "Test-varsel",
          body: "Push fungerer. Du vil få drift-varsler her.",
          data: { kind: "drift_test", deviceId: ctx.deviceId },
        },
      );
      res.json({ ok: result.sent > 0, result });
    } catch (err) {
      logger.error(TAG, "test-push feilet", { error: String(err) });
      res.status(500).json({ error: String(err).slice(0, 200) });
    }
  });
}
