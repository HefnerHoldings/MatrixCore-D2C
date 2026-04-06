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
    utmId: params.get("utm_id"),
    gclid: params.get("gclid"),
    fbclid: params.get("fbclid"),
  };
}

export function getEnrichedVisitorData(): Record<string, unknown> {
  const data: Record<string, unknown> = {};

  data.language = navigator.language || null;
  data.languages = navigator.languages ? Array.from(navigator.languages).join(',') : null;

  try {
    data.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch { data.timezone = null; }

  const ua = navigator.userAgent;
  if (/Windows/.test(ua)) data.os = 'Windows';
  else if (/Mac OS X/.test(ua)) data.os = 'macOS';
  else if (/CrOS/.test(ua)) data.os = 'ChromeOS';
  else if (/Linux/.test(ua)) data.os = 'Linux';
  else if (/Android/.test(ua)) data.os = 'Android';
  else if (/iPhone|iPad|iPod/.test(ua)) data.os = 'iOS';
  else data.os = 'Unknown';

  data.screenWidth = screen.width;
  data.screenHeight = screen.height;
  data.screenColorDepth = screen.colorDepth;
  data.viewportWidth = window.innerWidth;
  data.viewportHeight = window.innerHeight;
  data.devicePixelRatio = window.devicePixelRatio || 1;

  const conn = (navigator as any).connection;
  if (conn) {
    data.connectionType = conn.effectiveType || null;
    data.connectionDownlink = conn.downlink || null;
    data.connectionRtt = conn.rtt || null;
  }

  data.cpuCores = navigator.hardwareConcurrency || null;
  data.deviceMemory = (navigator as any).deviceMemory || null;

  data.touchSupport = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  data.maxTouchPoints = navigator.maxTouchPoints || 0;

  data.cookiesEnabled = navigator.cookieEnabled;

  data.doNotTrack = navigator.doNotTrack === '1' || (window as any).doNotTrack === '1';

  data.platform = navigator.platform || null;

  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (gl) {
      const debugInfo = (gl as WebGLRenderingContext).getExtension('WEBGL_debug_renderer_info');
      if (debugInfo) {
        data.gpuVendor = (gl as WebGLRenderingContext).getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) || null;
        data.gpuRenderer = (gl as WebGLRenderingContext).getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || null;
      }
    }
  } catch { /* WebGL not available */ }

  data.adBlocker = null;

  const VISIT_COUNT_KEY = 'rt_visit_count';
  try {
    const count = parseInt(localStorage.getItem(VISIT_COUNT_KEY) || '0', 10);
    data.visitCount = count;
  } catch { data.visitCount = 0; }

  data.pluginCount = navigator.plugins ? navigator.plugins.length : 0;

  return data;
}

export function incrementVisitCount(): void {
  const VISIT_COUNT_KEY = 'rt_visit_count';
  const SESSION_COUNTED_KEY = 'rt_session_counted';
  try {
    if (sessionStorage.getItem(SESSION_COUNTED_KEY)) return;
    const count = parseInt(localStorage.getItem(VISIT_COUNT_KEY) || '0', 10);
    localStorage.setItem(VISIT_COUNT_KEY, String(count + 1));
    sessionStorage.setItem(SESSION_COUNTED_KEY, '1');
  } catch { /* ignore */ }
}

export async function detectAdBlocker(): Promise<boolean> {
  try {
    const testUrl = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js';
    await fetch(testUrl, { method: 'HEAD', mode: 'no-cors', cache: 'no-cache' });
    return false;
  } catch {
    return true;
  }
}
