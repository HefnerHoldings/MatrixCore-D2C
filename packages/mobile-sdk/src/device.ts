// Device-registry-binding mot `/api/v1/devices`.
//
// Appen bør kalle `registerDevice` ved hver oppstart (idempotent på
// `deviceId`) for å rotere push-token, oppdatere app-versjon og bekrefte
// at brukeren fortsatt er aktiv.

import type { MobileClient } from "./client";

export interface RegisterDeviceInput {
  /** Stabil app-generert UUID som persisterer på enheten. */
  deviceId: string;
  /** FCM-token (Android), APNS device-token (iOS), eller PushSubscription-JSON (web). */
  pushToken?: string | null;
  os: "ios" | "android" | "web";
  osVersion?: string;
  locale?: string;
  timezone?: string;
  /** Kunde-id hvis innlogget — kobler device til kunde-graf. */
  userId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface RegisteredDevice {
  id: string;
  tenant_id: string;
  device_id: string;
  push_token: string | null;
  os: string;
  app_version: string;
  user_id: string | null;
  last_seen_at: string;
  created_at: string;
}

export async function registerDevice(client: MobileClient, input: RegisterDeviceInput): Promise<RegisteredDevice> {
  const body = {
    deviceId: input.deviceId,
    pushToken: input.pushToken ?? null,
    os: input.os,
    osVersion: input.osVersion,
    appVersion: client.options.appVersion,
    appBundleId: client.options.appBundleId,
    locale: input.locale ?? client.options.locale,
    timezone: input.timezone,
    userId: input.userId ?? null,
    metadata: input.metadata,
  };
  const res = await client.request<{ data: RegisteredDevice }>("/api/v1/devices", {
    method: "POST",
    body: JSON.stringify(body),
    // Idempotency: samme device-id ⇒ samme nøkkel ⇒ ingen duplikater
    // selv hvis appen retry'er ved nettverksglitch.
    idempotencyKey: `device:${input.deviceId}`,
  });
  return res.data;
}

export async function unregisterDevice(client: MobileClient, deviceId: string): Promise<void> {
  await client.request<void>(`/api/v1/devices/${encodeURIComponent(deviceId)}`, {
    method: "DELETE",
  });
}
