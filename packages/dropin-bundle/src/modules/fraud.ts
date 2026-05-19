// Fraud / behavioral-modul. Modul-fasade over behav.js (#302/#13). Samler
// lette adferdsmetrikker (paste/dwell/flight/mouse) på klienten og
// eksponerer `check()` som returnerer risk-band. Aldri per-keystroke til
// server. Respekterer DNT.

import type { ModuleContext } from "../core/module-loader";

export interface FraudCheckInput {
  contactHashes?: { email_sha256?: string; phone_sha256?: string; address_sha256?: string };
  context?: { amount?: number; currency?: string; payment_method?: string };
}

export interface FraudCheckResult {
  risk_band: "approved" | "review" | "decline";
  composite_score: number;
  should_hold: boolean;
  error?: string;
}

export interface FraudApi {
  check(input?: FraudCheckInput): Promise<FraudCheckResult>;
  visitorId: string;
  sessionId: string;
  sha256(input: string): Promise<string>;
}

function dnt(): boolean {
  try {
    const n = navigator as Navigator & { msDoNotTrack?: string };
    const w = window as Window & { doNotTrack?: string };
    return n.doNotTrack === "1" || n.doNotTrack === "yes" || w.doNotTrack === "1" || n.msDoNotTrack === "1";
  } catch { return false; }
}

function newId(prefix: string): string {
  const bytes = new Uint8Array(12);
  (globalThis.crypto || (globalThis as unknown as { msCrypto: Crypto }).msCrypto).getRandomValues(bytes);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) hex += ("0" + bytes[i].toString(16)).slice(-2);
  return `${prefix}_${hex}`;
}

function cookieGet(name: string): string | null {
  if (typeof document === "undefined") return null;
  const pair = document.cookie.split(";").map((s) => s.trim()).find((s) => s.indexOf(name + "=") === 0);
  return pair ? pair.slice(name.length + 1) : null;
}
function cookieSet(name: string, value: string, days: number): void {
  if (typeof document === "undefined") return;
  const d = new Date();
  d.setTime(d.getTime() + days * 24 * 60 * 60 * 1000);
  document.cookie = `${name}=${value};expires=${d.toUTCString()};path=/;SameSite=Lax${location.protocol === "https:" ? ";Secure" : ""}`;
}

function median(arr: number[]): number | null {
  if (!arr.length) return null;
  const s = arr.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? Math.round((s[m - 1] + s[m]) / 2) : s[m];
}

export function install(ctx: ModuleContext): FraudApi {
  const tracking = !dnt();
  const visitorId = tracking
    ? (cookieGet("mc_v_id") ?? (() => { const id = newId("mc_v"); cookieSet("mc_v_id", id, 365); return id; })())
    : newId("mc_v_anon");
  const sessionId = newId("mc_s");
  const pageLoadAt = Date.now();

  const dwell: number[] = [], flight: number[] = [];
  let lastUp = 0; const downAt: Record<string, number> = {};
  let pasteCount = 0, correctionCount = 0;
  const mouse: { x: number; y: number; t: number }[] = [];
  let lastMouse = 0;

  if (tracking && typeof document !== "undefined") {
    document.addEventListener("keydown", (e) => {
      const k = (e as KeyboardEvent).key; if (typeof k !== "string") return;
      downAt[k] = Date.now();
      if (lastUp > 0) { const f = downAt[k] - lastUp; if (f >= 0 && f < 5000) flight.push(f); }
      if (k === "Backspace" || k === "Delete") correctionCount++;
    }, true);
    document.addEventListener("keyup", (e) => {
      const k = (e as KeyboardEvent).key; if (typeof k !== "string") return;
      const d = downAt[k]; if (d) { const dw = Date.now() - d; if (dw >= 0 && dw < 1000) dwell.push(dw); delete downAt[k]; }
      lastUp = Date.now();
    }, true);
    document.addEventListener("paste", () => { pasteCount++; }, true);
    document.addEventListener("mousemove", (e) => {
      const now = Date.now(); if (now - lastMouse < 1000) return; lastMouse = now;
      const m = e as MouseEvent;
      mouse.push({ x: m.clientX || 0, y: m.clientY || 0, t: now });
      if (mouse.length > 10) mouse.shift();
    }, { passive: true, capture: true });
  }

  async function check(input: FraudCheckInput = {}): Promise<FraudCheckResult> {
    const payload = {
      schema_version: "1.0",
      visitor_id: visitorId,
      session_id: sessionId,
      fingerprint: tracking ? {
        screen_width: screen.width, screen_height: screen.height,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        language: navigator.language,
        do_not_track: false,
      } : { do_not_track: true },
      contact_hashes: input.contactHashes ?? {},
      behavior_metrics: tracking ? {
        median_dwell_ms: median(dwell),
        median_flight_ms: median(flight),
        paste_count: pasteCount,
        correction_count: correctionCount,
        submit_time_ms: Date.now() - pageLoadAt,
        mouse_samples: mouse.length,
      } : {},
      context: input.context ?? {},
    };
    try {
      return await ctx.transport.post<FraudCheckResult>("/api/engine/v1/check", payload);
    } catch (err) {
      return { risk_band: "approved", composite_score: 0, should_hold: false, error: String((err as Error)?.message ?? err) };
    }
  }

  async function sha256(input: string): Promise<string> {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(input)));
    const bytes = new Uint8Array(buf); let hex = "";
    for (let i = 0; i < bytes.length; i++) hex += ("0" + bytes[i].toString(16)).slice(-2);
    return hex;
  }

  ctx.bus.emit("fraud:ready", { visitorId, sessionId });
  return { check, sha256, visitorId, sessionId };
}
