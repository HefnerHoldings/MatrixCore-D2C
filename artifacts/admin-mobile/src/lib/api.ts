// Tynn fetch-wrapper. Alle /api/mobile/*-kall sender Bearer session-token.
import type { Session } from "./session";

export interface DriftItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  severity: "info" | "warning" | "critical";
  category: string | null;
  read: boolean;
  resolvedAt: string | null;
  snoozedUntil: string | null;
  sourceUrl: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  /** Antall varsler som er gruppert under denne raden (Task #3088). */
  groupCount?: number;
}

export interface ListResponse {
  items: DriftItem[];
  unread: number;
}

export interface PrefRow {
  category: string;
  channel: "inbox" | "email" | "push";
  enabled: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  quietOverrideCritical: boolean | null;
}

export interface PrefsResponse {
  preferences: PrefRow[];
  categories: readonly string[];
  channels: readonly string[];
}

export interface MobileDeviceRow {
  id: string;
  device_id: string;
  os: string;
  os_version: string | null;
  app_version: string;
  last_seen_at: string;
  is_current: boolean;
  metadata: Record<string, unknown> | null;
}

async function call<T>(
  s: Session,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const url = `${s.baseUrl.replace(/\/+$/, "")}${path}`;
  const headers = new Headers(init.headers ?? {});
  headers.set("Accept", "application/json");
  headers.set("Authorization", `Bearer ${s.token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  const parsed = text ? safeJson(text) : null;
  if (!res.ok) {
    const err = new Error(`mobile ${init.method ?? "GET"} ${path} → ${res.status}`);
    (err as Error & { status?: number; body?: unknown }).status = res.status;
    (err as Error & { body?: unknown }).body = parsed ?? text;
    throw err;
  }
  return (parsed ?? {}) as T;
}

function safeJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}

export interface PairConfirmInput {
  baseUrl: string;
  token: string;
  deviceId: string;
  os: "ios" | "android" | "web";
  osVersion?: string;
  appVersion?: string;
  appBundleId?: string;
  pushToken?: string | null;
  deviceName?: string;
  locale?: string;
  timezone?: string;
}

export interface PairConfirmResult {
  sessionToken: string;
  expiresAt: string;
  tenantId: string;
  userId: string;
  deviceId: string;
}

export async function confirmPair(input: PairConfirmInput): Promise<PairConfirmResult> {
  const res = await fetch(`${input.baseUrl.replace(/\/+$/, "")}/api/mobile/drift-inbox/pair/confirm`, {
    method: "POST",
    headers: { "Accept": "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      token: input.token,
      deviceId: input.deviceId,
      os: input.os,
      osVersion: input.osVersion,
      appVersion: input.appVersion,
      appBundleId: input.appBundleId,
      pushToken: input.pushToken ?? null,
      deviceName: input.deviceName,
      locale: input.locale,
      timezone: input.timezone,
    }),
  });
  const txt = await res.text();
  const json = txt ? safeJson(txt) : null;
  if (!res.ok) {
    throw new Error(`pair confirm → ${res.status} ${typeof json === "object" && json && "error" in json ? String((json as { error?: unknown }).error) : ""}`);
  }
  return json as PairConfirmResult;
}

export const api = {
  list: (s: Session, status: "all" | "unread" | "snoozed" | "resolved" = "unread") =>
    call<ListResponse>(s, `/api/mobile/drift-inbox?status=${status}&limit=50`),
  detail: (s: Session, id: string) =>
    call<{ item: Record<string, unknown> }>(s, `/api/mobile/drift-inbox/${encodeURIComponent(id)}`),
  read: (s: Session, id: string) =>
    call<{ ok: boolean }>(s, `/api/mobile/drift-inbox/${encodeURIComponent(id)}/read`, { method: "POST" }),
  resolve: (s: Session, id: string) =>
    call<{ ok: boolean }>(s, `/api/mobile/drift-inbox/${encodeURIComponent(id)}/resolve`, { method: "POST" }),
  snooze: (s: Session, id: string, hours: number) =>
    call<{ ok: boolean }>(s, `/api/mobile/drift-inbox/${encodeURIComponent(id)}/snooze`, {
      method: "POST", body: JSON.stringify({ hours }),
    }),
  getPrefs: (s: Session) => call<PrefsResponse>(s, `/api/mobile/drift-inbox/preferences`),
  savePrefs: (s: Session, preferences: PrefRow[]) =>
    call<{ ok: boolean }>(s, `/api/mobile/drift-inbox/preferences`, {
      method: "PUT", body: JSON.stringify({ preferences }),
    }),
  listDevices: (s: Session) => call<{ devices: MobileDeviceRow[] }>(s, `/api/mobile/drift-inbox/devices`),
  removeDevice: (s: Session, deviceId: string) =>
    call<{ ok: boolean }>(s, `/api/mobile/drift-inbox/devices/${encodeURIComponent(deviceId)}`, { method: "DELETE" }),
  testPush: (s: Session) =>
    call<{ ok: boolean; result: { sent: number; total: number } }>(s, `/api/mobile/drift-inbox/test-push`, { method: "POST" }),
};
