// Task #2491 — Multi-platform push-tjeneste.
// Task #2524 — Ekte FCM / APNS / web-push credentials i prod.
//
// Bygger oppå eksisterende push-event-modell (`server/notifications.ts` for
// admin + web-push i scheduler). Legger til transport-velger basert på
// `mobile_devices.os` så native iOS/Android-apper kan motta push fra samme
// avsender-API.
//
// Credential-modell:
//  - FCM HTTP v1: service-account JSON (`FCM_SERVICE_ACCOUNT_JSON`) bytter
//    mot OAuth-token via google-auth-library; token caches til 5 min før
//    utløp.
//  - APNS HTTP/2: .p8-nøkkel (`APNS_AUTH_KEY`) + `APNS_KEY_ID` +
//    `APNS_TEAM_ID` signerer ES256-JWT som caches i 50 min (Apple
//    krever rotering oftere enn 60 min).
//  - Web-push: VAPID-nøklene (`VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` +
//    `VAPID_SUBJECT`).
//
// Per-tenant overrides leses fra `connectors_installed` (kind='notification',
// provider IN ('fcm','apns','web_push'), status='active') joinet til
// `fronts` → `organizations` → `tenant_id`. Secrets hentes fra kryptert
// `connector_secrets` via `SecretStore`. Faller alltid tilbake til
// env-baserte system-default-credentials hvis tenant ikke har egne.
//
// Uten credentials returnerer adapteren `{ ok: false, reason: "no_credentials" }`
// så caller kan logge uten å krasje.

import { createSign, createPrivateKey } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import { getSecrets } from "../connectors/secret-store";

export interface PushPayload {
  title: string;
  body: string;
  // Klikk-URL — typisk en universal link (https://...) som åpnes i app
  // hvis appen er installert, ellers i nettleseren.
  link?: string;
  // Vilkårlig data-payload som leveres til appen. Brukes f.eks. til å
  // route til riktig skjerm eller bærer en order-id.
  data?: Record<string, string>;
  // Lyd / badge / kategori.
  sound?: string;
  badge?: number;
  category?: string;
}

export type PushTarget =
  | { kind: "device"; deviceId: string }
  | { kind: "user"; userId: string }
  | { kind: "segment"; segmentId: string };

export interface PushResult {
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  errors: Array<{ deviceId: string; reason: string }>;
}

interface DeviceRow {
  id: string;
  device_id: string;
  push_token: string | null;
  os: string;
  app_bundle_id: string | null;
}

async function resolveDevices(tenantId: string, target: PushTarget): Promise<DeviceRow[]> {
  if (target.kind === "device") {
    const r = await db.execute(sql`
      SELECT id, device_id, push_token, os, app_bundle_id
      FROM mobile_devices
      WHERE tenant_id = ${tenantId}
        AND device_id = ${target.deviceId}
        AND unregistered_at IS NULL
    `);
    return ((r as unknown as { rows?: DeviceRow[] }).rows) ?? [];
  }
  if (target.kind === "user") {
    const r = await db.execute(sql`
      SELECT id, device_id, push_token, os, app_bundle_id
      FROM mobile_devices
      WHERE tenant_id = ${tenantId}
        AND user_id = ${target.userId}
        AND unregistered_at IS NULL
        AND push_token IS NOT NULL
    `);
    return ((r as unknown as { rows?: DeviceRow[] }).rows) ?? [];
  }
  // Segment: krever kobling til CDP. MVP henter alle devices med
  // user_id som er medlem av segmentet (via cdp_segment_members).
  const r = await db.execute(sql`
    SELECT d.id, d.device_id, d.push_token, d.os, d.app_bundle_id
    FROM mobile_devices d
    JOIN cdp_segment_members m
      ON m.tenant_id = d.tenant_id
     AND m.user_id   = d.user_id
    WHERE d.tenant_id = ${tenantId}
      AND m.segment_id = ${target.segmentId}
      AND d.unregistered_at IS NULL
      AND d.push_token IS NOT NULL
  `).catch(() => ({ rows: [] as DeviceRow[] }));
  return ((r as unknown as { rows?: DeviceRow[] }).rows) ?? [];
}

// ============================================================
// Credential-resolver — per-tenant overrides + env-fallback.
// ============================================================

interface FcmCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

interface ApnsCredentials {
  authKey: string;        // .p8 PEM (BEGIN PRIVATE KEY ...)
  keyId: string;
  teamId: string;
  defaultBundleId: string | null;
  host: string;
}

interface VapidCredentials {
  publicKey: string;
  privateKey: string;
  subject: string;
}

interface ResolvedPushCredentials {
  fcm: FcmCredentials | null;
  apns: ApnsCredentials | null;
  vapid: VapidCredentials | null;
}

// Tenant-credentials caches i 5 min så vi ikke joiner connectors_installed
// for hver push. Cache-key er tenantId.
interface TenantCacheEntry {
  expiresAt: number;
  creds: ResolvedPushCredentials;
}
const tenantCredCache = new Map<string, TenantCacheEntry>();
const TENANT_CACHE_TTL_MS = 5 * 60 * 1000;

function parseFcmServiceAccount(jsonStr: string | null | undefined): FcmCredentials | null {
  if (!jsonStr) return null;
  try {
    const parsed = JSON.parse(jsonStr) as {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
      return null;
    }
    return {
      projectId: parsed.project_id,
      clientEmail: parsed.client_email,
      // JSON i env beholder ofte `\n` som literal — normaliser.
      privateKey: parsed.private_key.replace(/\\n/g, "\n"),
    };
  } catch {
    return null;
  }
}

function normalizeApnsKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  // Env-lagring kan ha `\n` som literal; normaliser til ekte linjeskift.
  const normalized = raw.replace(/\\n/g, "\n").trim();
  if (!normalized.includes("BEGIN") || !normalized.includes("PRIVATE KEY")) {
    return null;
  }
  return normalized;
}

function envFcm(): FcmCredentials | null {
  return parseFcmServiceAccount(process.env.FCM_SERVICE_ACCOUNT_JSON);
}

function envApns(): ApnsCredentials | null {
  const authKey = normalizeApnsKey(process.env.APNS_AUTH_KEY);
  const keyId = process.env.APNS_KEY_ID;
  const teamId = process.env.APNS_TEAM_ID;
  if (!authKey || !keyId || !teamId) return null;
  return {
    authKey,
    keyId,
    teamId,
    defaultBundleId: process.env.APNS_DEFAULT_BUNDLE_ID || null,
    host: process.env.APNS_HOST || "https://api.push.apple.com",
  };
}

function envVapid(): VapidCredentials | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  return {
    publicKey,
    privateKey,
    subject: process.env.VAPID_SUBJECT || "mailto:noreply@matrixcore.app",
  };
}

interface TenantConnectorRow {
  id: string;
  provider: string;
  config: Record<string, unknown> | null;
}

async function loadTenantConnectors(tenantId: string): Promise<TenantConnectorRow[]> {
  // fronts.organization_id → organizations.tenant_id. front_id=NULL betyr
  // system-default som tenant arver hvis ingen front-spesifikk er aktiv.
  const r = await db.execute(sql`
    SELECT ci.id, ci.provider, ci.config
    FROM connectors_installed ci
    LEFT JOIN fronts f ON f.id = ci.front_id
    LEFT JOIN organizations o ON o.id = f.organization_id
    WHERE ci.kind = 'notification'
      AND ci.provider IN ('fcm', 'apns', 'web_push')
      AND ci.status = 'active'
      AND (ci.front_id IS NULL OR o.tenant_id = ${tenantId})
    ORDER BY ci.front_id NULLS LAST
  `).catch(() => ({ rows: [] as TenantConnectorRow[] }));
  return ((r as unknown as { rows?: TenantConnectorRow[] }).rows) ?? [];
}

async function resolveTenantOverrides(
  tenantId: string,
): Promise<Partial<ResolvedPushCredentials>> {
  const rows = await loadTenantConnectors(tenantId);
  if (rows.length === 0) return {};
  const out: Partial<ResolvedPushCredentials> = {};
  for (const row of rows) {
    try {
      if (row.provider === "fcm" && !out.fcm) {
        const secrets = await getSecrets(row.id, ["service_account_json"]);
        const parsed = parseFcmServiceAccount(secrets.service_account_json);
        if (parsed) out.fcm = parsed;
      } else if (row.provider === "apns" && !out.apns) {
        const secrets = await getSecrets(row.id, [
          "auth_key",
          "key_id",
          "team_id",
        ]);
        const authKey = normalizeApnsKey(secrets.auth_key);
        if (authKey && secrets.key_id && secrets.team_id) {
          const cfg = row.config ?? {};
          out.apns = {
            authKey,
            keyId: secrets.key_id,
            teamId: secrets.team_id,
            defaultBundleId:
              typeof cfg.default_bundle_id === "string" ? cfg.default_bundle_id : null,
            host:
              typeof cfg.host === "string" && cfg.host.startsWith("https://")
                ? cfg.host
                : "https://api.push.apple.com",
          };
        }
      } else if (row.provider === "web_push" && !out.vapid) {
        const secrets = await getSecrets(row.id, ["public_key", "private_key"]);
        if (secrets.public_key && secrets.private_key) {
          const cfg = row.config ?? {};
          out.vapid = {
            publicKey: secrets.public_key,
            privateKey: secrets.private_key,
            subject:
              typeof cfg.subject === "string"
                ? cfg.subject
                : "mailto:noreply@matrixcore.app",
          };
        }
      }
    } catch (err) {
      logger.warn("push", "Per-tenant credential resolve failed", {
        tenantId,
        connectorId: row.id,
        provider: row.provider,
        error: String(err).slice(0, 200),
      });
    }
  }
  return out;
}

async function resolveCredentials(tenantId: string): Promise<ResolvedPushCredentials> {
  const cached = tenantCredCache.get(tenantId);
  if (cached && cached.expiresAt > Date.now()) return cached.creds;

  const overrides = await resolveTenantOverrides(tenantId);
  const creds: ResolvedPushCredentials = {
    fcm: overrides.fcm ?? envFcm(),
    apns: overrides.apns ?? envApns(),
    vapid: overrides.vapid ?? envVapid(),
  };
  tenantCredCache.set(tenantId, {
    expiresAt: Date.now() + TENANT_CACHE_TTL_MS,
    creds,
  });
  return creds;
}

/** Eksponert for tester / admin-rotering: tøm cache slik at neste push leser
 *  ferske credentials. */
export function invalidatePushCredentialCache(tenantId?: string): void {
  if (tenantId) tenantCredCache.delete(tenantId);
  else tenantCredCache.clear();
  fcmTokenCache.clear();
  apnsJwtCache.clear();
}

// ============================================================
// FCM OAuth-token-cache — én token pr. service-account.
// ============================================================
interface FcmTokenEntry { token: string; expiresAt: number; }
const fcmTokenCache = new Map<string, FcmTokenEntry>();
const FCM_TOKEN_SAFETY_MS = 5 * 60 * 1000;

async function getFcmAccessToken(creds: FcmCredentials): Promise<string | null> {
  const cacheKey = `${creds.projectId}:${creds.clientEmail}`;
  const cached = fcmTokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  try {
    const { JWT } = await import("google-auth-library");
    const jwt = new JWT({
      email: creds.clientEmail,
      key: creds.privateKey,
      scopes: ["https://www.googleapis.com/auth/firebase.messaging"],
    });
    const { access_token, expiry_date } = await jwt.authorize();
    if (!access_token) return null;
    const expiresAt = (expiry_date ?? Date.now() + 60 * 60 * 1000) - FCM_TOKEN_SAFETY_MS;
    fcmTokenCache.set(cacheKey, { token: access_token, expiresAt });
    return access_token;
  } catch (err) {
    logger.error("push", "FCM token authorize failed", {
      clientEmail: creds.clientEmail,
      error: String(err).slice(0, 200),
    });
    return null;
  }
}

// ============================================================
// APNS JWT-cache — Apple krever rotering minst hver 60 min.
// ============================================================
interface ApnsJwtEntry { jwt: string; expiresAt: number; }
const apnsJwtCache = new Map<string, ApnsJwtEntry>();
const APNS_JWT_TTL_MS = 50 * 60 * 1000;

function base64url(buf: Buffer): string {
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function buildApnsJwt(creds: ApnsCredentials): string | null {
  const cacheKey = `${creds.teamId}:${creds.keyId}`;
  const cached = apnsJwtCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.jwt;
  try {
    const header = base64url(
      Buffer.from(JSON.stringify({ alg: "ES256", kid: creds.keyId, typ: "JWT" })),
    );
    const issuedAt = Math.floor(Date.now() / 1000);
    const payload = base64url(
      Buffer.from(JSON.stringify({ iss: creds.teamId, iat: issuedAt })),
    );
    const signingInput = `${header}.${payload}`;
    const keyObj = createPrivateKey({ key: creds.authKey, format: "pem" });
    const signer = createSign("SHA256");
    signer.update(signingInput);
    signer.end();
    // ES256 signature: må konverteres fra DER til JOSE (R||S) 64 bytes.
    const der = signer.sign({ key: keyObj, dsaEncoding: "ieee-p1363" });
    const jwt = `${signingInput}.${base64url(der)}`;
    apnsJwtCache.set(cacheKey, { jwt, expiresAt: Date.now() + APNS_JWT_TTL_MS });
    return jwt;
  } catch (err) {
    logger.error("push", "APNS JWT signing failed", {
      keyId: creds.keyId,
      teamId: creds.teamId,
      error: String(err).slice(0, 200),
    });
    return null;
  }
}

interface AdapterResult {
  ok: boolean;
  reason?: string;
}

async function sendViaFcm(
  device: DeviceRow,
  payload: PushPayload,
  creds: FcmCredentials | null,
): Promise<AdapterResult> {
  if (!creds || !device.push_token) return { ok: false, reason: "no_credentials" };
  const accessToken = await getFcmAccessToken(creds);
  if (!accessToken) return { ok: false, reason: "fcm_auth_failed" };
  try {
    const res = await fetch(
      `https://fcm.googleapis.com/v1/projects/${creds.projectId}/messages:send`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          message: {
            token: device.push_token,
            notification: { title: payload.title, body: payload.body },
            data: { ...(payload.data ?? {}), ...(payload.link ? { link: payload.link } : {}) },
            android: { priority: "HIGH" },
          },
        }),
      },
    );
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return { ok: false, reason: `fcm_${res.status}:${txt.slice(0, 120)}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: `fcm_error:${String(err)}` };
  }
}

async function sendViaApns(
  device: DeviceRow,
  payload: PushPayload,
  creds: ApnsCredentials | null,
): Promise<AdapterResult> {
  const bundleId = device.app_bundle_id || creds?.defaultBundleId || null;
  if (!creds || !bundleId || !device.push_token) {
    return { ok: false, reason: "no_credentials" };
  }
  const jwt = buildApnsJwt(creds);
  if (!jwt) return { ok: false, reason: "apns_auth_failed" };
  try {
    const res = await fetch(`${creds.host}/3/device/${device.push_token}`, {
      method: "POST",
      headers: {
        authorization: `bearer ${jwt}`,
        "apns-topic": bundleId,
        "apns-push-type": "alert",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        aps: {
          alert: { title: payload.title, body: payload.body },
          sound: payload.sound ?? "default",
          ...(payload.badge != null ? { badge: payload.badge } : {}),
          ...(payload.category ? { category: payload.category } : {}),
        },
        ...(payload.link ? { link: payload.link } : {}),
        ...(payload.data ?? {}),
      }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return { ok: false, reason: `apns_${res.status}:${txt.slice(0, 120)}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: `apns_error:${String(err)}` };
  }
}

async function sendViaWebPush(
  device: DeviceRow,
  payload: PushPayload,
  creds: VapidCredentials | null,
): Promise<AdapterResult> {
  if (!creds || !device.push_token) return { ok: false, reason: "no_credentials" };
  // push_token for web er JSON-serialisert PushSubscription
  // ({ endpoint, keys: { p256dh, auth } }).
  let subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
  try {
    subscription = JSON.parse(device.push_token);
    if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      return { ok: false, reason: "web_invalid_subscription" };
    }
  } catch {
    return { ok: false, reason: "web_invalid_subscription" };
  }
  try {
    const webpush = await import("web-push");
    webpush.setVapidDetails(creds.subject, creds.publicKey, creds.privateKey);
    await webpush.sendNotification(
      subscription,
      JSON.stringify({
        title: payload.title,
        body: payload.body,
        ...(payload.link ? { link: payload.link } : {}),
        ...(payload.data ?? {}),
      }),
    );
    return { ok: true };
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) {
      return { ok: false, reason: `webpush_${status}` };
    }
    return { ok: false, reason: `webpush_error:${String(err).slice(0, 120)}` };
  }
}

// Task #3107 — Logg leverings-utfall per device i `push_delivery_log` så
// tenant-admin kan se siste 20 forsøk + 24t-feil-teller i UI-et. Vi
// bruker `ON CONFLICT DO NOTHING`-style swallow via .catch så en feil
// her aldri stopper selve push-leveringen.
async function logPushDelivery(
  tenantId: string,
  provider: "fcm" | "apns" | "web_push" | "unknown",
  status: "ok" | "failed" | "skipped",
  device: DeviceRow,
  errorCode: string | null,
  errorMessage: string | null,
): Promise<void> {
  // Vi logger ikke for ukjent OS — sjelden, gir kun støy.
  if (provider === "unknown") return;
  await db.execute(sql`
    INSERT INTO push_delivery_log
      (tenant_id, provider, status, device_id, user_id, error_code, error_message)
    VALUES (
      ${tenantId},
      ${provider},
      ${status},
      ${device.device_id},
      ${(device as DeviceRow & { user_id?: string | null }).user_id ?? null},
      ${errorCode},
      ${errorMessage ? errorMessage.slice(0, 500) : null}
    )
  `).catch((err) => {
    logger.warn("push", "push_delivery_log insert failed", {
      tenantId,
      provider,
      error: String(err).slice(0, 200),
    });
  });
}

export async function sendPush(
  tenantId: string,
  target: PushTarget,
  payload: PushPayload,
): Promise<PushResult> {
  const [devices, creds] = await Promise.all([
    resolveDevices(tenantId, target),
    resolveCredentials(tenantId),
  ]);
  const result: PushResult = {
    total: devices.length,
    sent: 0,
    failed: 0,
    skipped: 0,
    errors: [],
  };

  for (const device of devices) {
    let adapterResult: AdapterResult;
    let provider: "fcm" | "apns" | "web_push" | "unknown";
    if (device.os === "ios") {
      provider = "apns";
      adapterResult = await sendViaApns(device, payload, creds.apns);
    } else if (device.os === "android") {
      provider = "fcm";
      adapterResult = await sendViaFcm(device, payload, creds.fcm);
    } else if (device.os === "web") {
      provider = "web_push";
      adapterResult = await sendViaWebPush(device, payload, creds.vapid);
    } else {
      provider = "unknown";
      adapterResult = { ok: false, reason: `unknown_os:${device.os}` };
    }

    if (adapterResult.ok) {
      result.sent += 1;
      // Oppdater last_seen for vellykket levering så vi vet token er aktiv.
      await db.execute(sql`
        UPDATE mobile_devices SET last_seen_at = NOW(), last_push_error = NULL
        WHERE id = ${device.id}
      `).catch(() => {});
      await logPushDelivery(tenantId, provider, "ok", device, null, null);
      continue;
    }
    const reason = adapterResult.reason ?? "unknown";
    const isSkipped = reason === "no_credentials";
    if (isSkipped) {
      result.skipped += 1;
    } else {
      result.failed += 1;
      result.errors.push({ deviceId: device.device_id, reason });
    }

    // Hent kort feil-kode (foran første `:`) for fane-statistikken,
    // og full melding for hover/tooltip.
    const errorCode = reason.split(":", 1)[0] || reason;
    await logPushDelivery(
      tenantId,
      provider,
      isSkipped ? "skipped" : "failed",
      device,
      errorCode,
      reason,
    );

    // Auto-unregister hvis FCM/APNS/web-push sier tokenet er ugyldig.
    if (
      reason.startsWith("fcm_404") || reason.startsWith("fcm_410") ||
      reason.startsWith("apns_410") ||
      reason.startsWith("webpush_404") || reason.startsWith("webpush_410") ||
      reason === "web_invalid_subscription"
    ) {
      await db.execute(sql`
        UPDATE mobile_devices
        SET unregistered_at = NOW(), push_token = NULL, last_push_error = ${reason.slice(0, 500)}
        WHERE id = ${device.id}
      `).catch(() => {});
    } else if (!isSkipped) {
      await db.execute(sql`
        UPDATE mobile_devices SET last_push_error = ${reason.slice(0, 500)}
        WHERE id = ${device.id}
      `).catch(() => {});
    }
  }

  if (result.failed > 0) {
    logger.warn("push", "Push delivery had failures", {
      tenantId,
      total: result.total,
      failed: result.failed,
      skipped: result.skipped,
    });
  }
  return result;
}
