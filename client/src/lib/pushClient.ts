// Task #452 — Push-klient-helper for Marked-huben.
// Registrerer service worker (`/sw.js`) og håndterer subscribe/unsubscribe
// mot `/api/marketing/push/*`.

const SW_PATH = "/sw.js";

export type PushSupportState =
  | { supported: true; permission: NotificationPermission }
  | { supported: false; reason: string };

export function getPushSupport(): PushSupportState {
  if (typeof window === "undefined") return { supported: false, reason: "Ingen window" };
  if (!("serviceWorker" in navigator)) return { supported: false, reason: "Service worker støttes ikke" };
  if (!("PushManager" in window)) return { supported: false, reason: "PushManager støttes ikke" };
  if (!("Notification" in window)) return { supported: false, reason: "Notifications støttes ikke" };
  return { supported: true, permission: Notification.permission };
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const base64Std = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64Std);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; ++i) out[i] = raw.charCodeAt(i);
  return out;
}

async function ensureServiceWorker(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration(SW_PATH);
  if (existing) return existing;
  return navigator.serviceWorker.register(SW_PATH, { scope: "/" });
}

export async function getActiveSubscription(): Promise<PushSubscription | null> {
  const support = getPushSupport();
  if (!support.supported) return null;
  const reg = await ensureServiceWorker();
  return reg.pushManager.getSubscription();
}

async function fetchPublicKey(): Promise<string> {
  // Foretrekk Vite-env, fall tilbake til admin-status-endepunktet.
  const fromEnv = (import.meta as { env?: Record<string, string> }).env?.VITE_VAPID_PUBLIC_KEY;
  if (fromEnv) return fromEnv;
  const res = await fetch("/api/admin/marketing/push/status", { credentials: "include" });
  if (!res.ok) throw new Error("Kunne ikke hente VAPID-nøkkel.");
  const data = await res.json();
  if (!data.publicKey) throw new Error("VAPID-nøkkel mangler i konfigurasjon.");
  return data.publicKey as string;
}

export async function subscribePush(opts?: { customerId?: string | null; topics?: string[] }): Promise<{ ok: true; endpoint: string } | { ok: false; error: string }> {
  try {
    const support = getPushSupport();
    if (!support.supported) return { ok: false, error: support.reason };
    const permission = support.permission === "default" ? await Notification.requestPermission() : support.permission;
    if (permission !== "granted") return { ok: false, error: "Tillatelse ikke gitt." };

    const reg = await ensureServiceWorker();
    const publicKey = await fetchPublicKey();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }
    const json = sub.toJSON();
    const res = await fetch("/api/marketing/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        endpoint: sub.endpoint,
        keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
        customerId: opts?.customerId ?? null,
        topics: opts?.topics ?? [],
      }),
    });
    if (!res.ok) {
      const txt = await res.text();
      return { ok: false, error: txt || "Kunne ikke registrere abonnement." };
    }
    return { ok: true, endpoint: sub.endpoint };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function unsubscribePush(): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const sub = await getActiveSubscription();
    if (!sub) return { ok: true };
    await fetch("/api/marketing/push/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ endpoint: sub.endpoint }),
    });
    await sub.unsubscribe();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
