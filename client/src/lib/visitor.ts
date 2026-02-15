const VISITOR_ID_KEY = "rt_visitor_id";
const SESSION_ID_KEY = "rt_session_id";
const FINGERPRINT_KEY = "rt_fp";

function safeGetItem(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(storage: Storage, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {}
}

function generateFingerprint(): string {
  const components: string[] = [];

  components.push(`${screen.width}x${screen.height}x${screen.colorDepth}`);
  components.push(Intl.DateTimeFormat().resolvedOptions().timeZone || "");
  components.push(navigator.language || "");
  components.push(String(navigator.hardwareConcurrency || 0));
  components.push(String("deviceMemory" in navigator ? (navigator as unknown as Record<string, unknown>).deviceMemory : 0));

  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (ctx) {
      canvas.width = 200;
      canvas.height = 50;
      ctx.textBaseline = "top";
      ctx.font = "14px Arial";
      ctx.fillStyle = "#f60";
      ctx.fillRect(0, 0, 200, 50);
      ctx.fillStyle = "#069";
      ctx.fillText("BK+fp:v1", 2, 15);
      ctx.fillStyle = "rgba(102,204,0,0.7)";
      ctx.fillText("BK+fp:v1", 4, 17);
      components.push(canvas.toDataURL().slice(-50));
    }
  } catch {}

  let hash = 0;
  const str = components.join("|");
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

export function getFingerprint(): string {
  let fp = safeGetItem(sessionStorage, FINGERPRINT_KEY);
  if (!fp) {
    fp = generateFingerprint();
    safeSetItem(sessionStorage, FINGERPRINT_KEY, fp);
  }
  return fp;
}

export function getVisitorId(): string {
  let id = safeGetItem(localStorage, VISITOR_ID_KEY);
  if (!id) {
    const fp = getFingerprint();
    id = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}-${fp}`;
    safeSetItem(localStorage, VISITOR_ID_KEY, id);
  }
  return id;
}

export function getSessionId(): string | null {
  return safeGetItem(sessionStorage, SESSION_ID_KEY);
}

export function setSessionId(id: string): void {
  safeSetItem(sessionStorage, SESSION_ID_KEY, id);
}

export function getDeviceType(): string {
  const ua = navigator.userAgent;
  if (/Mobi|Android/i.test(ua)) return "mobile";
  if (/Tablet|iPad/i.test(ua)) return "tablet";
  return "desktop";
}

export function getBrowserName(): string {
  const ua = navigator.userAgent;
  if (ua.includes("Firefox")) return "Firefox";
  if (ua.includes("Edg")) return "Edge";
  if (ua.includes("OPR") || ua.includes("Opera")) return "Opera";
  if (ua.includes("Chrome")) return "Chrome";
  if (ua.includes("Safari")) return "Safari";
  return "Other";
}

export function getUtmParams(): Record<string, string | null> {
  const params = new URLSearchParams(window.location.search);
  return {
    utmSource: params.get("utm_source"),
    utmMedium: params.get("utm_medium"),
    utmCampaign: params.get("utm_campaign"),
    utmTerm: params.get("utm_term"),
    utmContent: params.get("utm_content"),
    gclid: params.get("gclid"),
    fbclid: params.get("fbclid"),
  };
}
