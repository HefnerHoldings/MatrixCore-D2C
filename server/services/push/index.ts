// Task #2491 — Multi-platform push-tjeneste.
//
// Bygger oppå eksisterende push-event-modell (`server/notifications.ts` for
// admin + web-push i scheduler). Legger til transport-velger basert på
// `mobile_devices.os` så native iOS/Android-apper kan motta push fra samme
// avsender-API.
//
// MVP-implementasjonen kaller FCM HTTP v1 og APNS HTTP/2 hvis
// credentials er satt i miljøet. Uten credentials returnerer adapteren
// `{ ok: false, reason: "no_credentials" }` så caller kan logge uten å
// krasje. Produksjons-tenanter konfigurerer credentials senere via
// admin-UI i Mobil-app-fanen (kommer i MVP-2).

import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";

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

interface AdapterResult {
  ok: boolean;
  reason?: string;
}

async function sendViaFcm(
  device: DeviceRow,
  payload: PushPayload,
): Promise<AdapterResult> {
  const projectId = process.env.FCM_PROJECT_ID;
  const accessToken = process.env.FCM_ACCESS_TOKEN;
  if (!projectId || !accessToken || !device.push_token) {
    return { ok: false, reason: "no_credentials" };
  }
  try {
    const res = await fetch(
      `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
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
): Promise<AdapterResult> {
  const bearer = process.env.APNS_PROVIDER_TOKEN;
  const teamId = process.env.APNS_TEAM_ID;
  const bundleId = device.app_bundle_id || process.env.APNS_DEFAULT_BUNDLE_ID;
  if (!bearer || !teamId || !bundleId || !device.push_token) {
    return { ok: false, reason: "no_credentials" };
  }
  try {
    const host = process.env.APNS_HOST || "https://api.push.apple.com";
    const res = await fetch(`${host}/3/device/${device.push_token}`, {
      method: "POST",
      headers: {
        authorization: `bearer ${bearer}`,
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
): Promise<AdapterResult> {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:noreply@matrixcore.app";
  if (!publicKey || !privateKey || !device.push_token) {
    return { ok: false, reason: "no_credentials" };
  }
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
    webpush.setVapidDetails(subject, publicKey, privateKey);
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

export async function sendPush(
  tenantId: string,
  target: PushTarget,
  payload: PushPayload,
): Promise<PushResult> {
  const devices = await resolveDevices(tenantId, target);
  const result: PushResult = {
    total: devices.length,
    sent: 0,
    failed: 0,
    skipped: 0,
    errors: [],
  };

  for (const device of devices) {
    let adapterResult: AdapterResult;
    if (device.os === "ios") {
      adapterResult = await sendViaApns(device, payload);
    } else if (device.os === "android") {
      adapterResult = await sendViaFcm(device, payload);
    } else if (device.os === "web") {
      adapterResult = await sendViaWebPush(device, payload);
    } else {
      adapterResult = { ok: false, reason: `unknown_os:${device.os}` };
    }

    if (adapterResult.ok) {
      result.sent += 1;
      // Oppdater last_seen for vellykket levering så vi vet token er aktiv.
      await db.execute(sql`
        UPDATE mobile_devices SET last_seen_at = NOW()
        WHERE id = ${device.id}
      `).catch(() => {});
      continue;
    }
    if (adapterResult.reason === "no_credentials") {
      result.skipped += 1;
    } else {
      result.failed += 1;
      result.errors.push({ deviceId: device.device_id, reason: adapterResult.reason ?? "unknown" });
    }

    // Auto-unregister hvis FCM/APNS/web-push sier tokenet er ugyldig.
    const reason = adapterResult.reason ?? "";
    if (
      reason.startsWith("fcm_404") || reason.startsWith("fcm_410") ||
      reason.startsWith("apns_410") ||
      reason.startsWith("webpush_404") || reason.startsWith("webpush_410") ||
      reason === "web_invalid_subscription"
    ) {
      await db.execute(sql`
        UPDATE mobile_devices
        SET unregistered_at = NOW(), push_token = NULL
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
