// Task #301 — Frontend behavior-tracker.
//
// Måler tastatur-, lim-inn-, museflyt- og submit-signaler i checkout-
// skjemaer og sender ferdig-aggregert batch til /api/tracking/behavior
// ved blur, submit, eller side-skjul. Ingen data inneholder selve
// fritekst-verdiene — kun aggregat (count, dwell, flight).
//
// Brukes av useEnhancedTracking ved oppstart. Hopper helt over admin-
// sider (/admin/*) for å unngå å spore interne brukere.
import { getVisitorId, getSessionId } from "./visitor";

interface BehaviorEvent {
  kind: string;
  occurredAt: number;
  context?: Record<string, unknown>;
  metrics?: Record<string, number | string | boolean>;
}

interface TrackerState {
  buffer: BehaviorEvent[];
  fieldDwellSums: Map<string, number>;
  fieldFocusAt: Map<string, number>;
  lastKeyAt: number | null;
  flightSamples: number[];
  mousePoints: { x: number; y: number; t: number }[];
  formStartAt: number | null;
  installed: boolean;
}

const state: TrackerState = {
  buffer: [],
  fieldDwellSums: new Map(),
  fieldFocusAt: new Map(),
  lastKeyAt: null,
  flightSamples: [],
  mousePoints: [],
  formStartAt: null,
  installed: false,
};

const MAX_BUFFER = 150;
const MAX_MOUSE_POINTS = 60;
const FLUSH_URL = "/api/tracking/behavior";

function isAdminPath(): boolean {
  if (typeof window === "undefined") return false;
  return window.location.pathname.startsWith("/admin");
}

function isCheckoutLike(): boolean {
  if (typeof window === "undefined") return false;
  const p = window.location.pathname;
  return (
    p.startsWith("/c/") ||
    p.startsWith("/bestill") ||
    p.startsWith("/checkout") ||
    p.startsWith("/lp/") ||
    p === "/maksimal-opptak" ||
    !!document.querySelector('form[data-track="checkout"], form[data-checkout-form]')
  );
}

function fieldKey(target: EventTarget | null): string | null {
  if (!(target instanceof HTMLElement)) return null;
  if (!(target instanceof HTMLInputElement) && !(target instanceof HTMLTextAreaElement) && !(target instanceof HTMLSelectElement)) return null;
  return (target.name || target.getAttribute("data-testid") || target.id || target.tagName).slice(0, 64);
}

function pushEvent(ev: BehaviorEvent) {
  if (state.buffer.length >= MAX_BUFFER) state.buffer.shift();
  state.buffer.push(ev);
}

function computeMouseLinearity(): number | null {
  if (state.mousePoints.length < 5) return null;
  const pts = state.mousePoints;
  let totalDist = 0;
  let totalAngleDelta = 0;
  let prevAngle: number | null = null;
  for (let i = 1; i < pts.length; i += 1) {
    const dx = pts[i].x - pts[i - 1].x;
    const dy = pts[i].y - pts[i - 1].y;
    const dist = Math.hypot(dx, dy);
    totalDist += dist;
    const angle = Math.atan2(dy, dx);
    if (prevAngle !== null) {
      let delta = Math.abs(angle - prevAngle);
      if (delta > Math.PI) delta = 2 * Math.PI - delta;
      totalAngleDelta += delta;
    }
    prevAngle = angle;
  }
  if (totalDist === 0) return null;
  // straightDist / totalDist gir 1 = perfekt rett linje, 0 = krullete
  const start = pts[0];
  const end = pts[pts.length - 1];
  const straight = Math.hypot(end.x - start.x, end.y - start.y);
  const straightness = Math.min(1, straight / totalDist);
  // Lavt vinkel-snitt = lite skjelvende = mer bot-aktig
  const avgAngleDelta = totalAngleDelta / Math.max(1, pts.length - 2);
  const calmness = 1 - Math.min(1, avgAngleDelta / Math.PI);
  // Komposit 0–100, høyere = mer linjært
  return Math.round((straightness * 0.7 + calmness * 0.3) * 100);
}

function detectHeadlessSignals(): string[] {
  const sigs: string[] = [];
  try {
    const nav = navigator as unknown as Record<string, unknown>;
    if (typeof nav.webdriver === "boolean" && nav.webdriver) sigs.push("webdriver");
    if (Array.isArray(nav.plugins) && (nav.plugins as unknown[]).length === 0) sigs.push("no_plugins");
    if (typeof nav.languages !== "object" || ((nav.languages as unknown[])?.length ?? 0) === 0) sigs.push("no_languages");
  } catch {
    /* noop */
  }
  return sigs;
}

export function flushBehaviorBuffer(useBeacon: boolean = false): boolean {
  if (state.buffer.length === 0) return false;
  if (isAdminPath()) {
    state.buffer = [];
    return false;
  }
  const visitorId = getVisitorId();
  const sessionId = getSessionId();
  const events = state.buffer.splice(0, state.buffer.length);
  const payload = {
    visitorId,
    sessionId,
    tenantId: "matrixcore",
    events,
  };
  try {
    if (useBeacon && navigator.sendBeacon) {
      const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
      return navigator.sendBeacon(FLUSH_URL, blob);
    }
    fetch(FLUSH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

function onKeyDown(ev: KeyboardEvent) {
  const now = performance.now();
  if (state.lastKeyAt !== null) {
    const flight = now - state.lastKeyAt;
    if (flight > 0 && flight < 3000) state.flightSamples.push(flight);
  }
  state.lastKeyAt = now;
  if (ev.key === "Backspace" || ev.key === "Delete") {
    pushEvent({ kind: "field_correction", occurredAt: Date.now(), context: { key: fieldKey(ev.target) } });
  }
}

function onKeyUp(ev: KeyboardEvent) {
  // Dwell = down→up — vi bruker last keydown som ankring; KeyboardEvent har repeat=false ved up
  if (state.lastKeyAt === null) return;
  const dwell = performance.now() - state.lastKeyAt;
  if (dwell <= 0 || dwell > 1500) return;
  pushEvent({
    kind: "field_typing",
    occurredAt: Date.now(),
    context: { key: fieldKey(ev.target) },
    metrics: {
      dwellMs: Math.round(dwell),
      flightMs: state.flightSamples.length > 0
        ? Math.round(state.flightSamples[state.flightSamples.length - 1])
        : 0,
    },
  });
}

function onPaste(ev: ClipboardEvent) {
  pushEvent({
    kind: "field_paste",
    occurredAt: Date.now(),
    context: { key: fieldKey(ev.target) },
    metrics: { length: ev.clipboardData?.getData("text").length ?? 0 },
  });
}

function onFocusIn(ev: FocusEvent) {
  const key = fieldKey(ev.target);
  if (!key) return;
  state.fieldFocusAt.set(key, Date.now());
  if (state.formStartAt === null) state.formStartAt = Date.now();
}

function onFocusOut(ev: FocusEvent) {
  const key = fieldKey(ev.target);
  if (!key) return;
  const startedAt = state.fieldFocusAt.get(key);
  if (!startedAt) return;
  const dur = Date.now() - startedAt;
  state.fieldDwellSums.set(key, (state.fieldDwellSums.get(key) ?? 0) + dur);
  state.fieldFocusAt.delete(key);
  pushEvent({
    kind: "field_blur",
    occurredAt: Date.now(),
    context: { key },
    metrics: { focusDurationMs: dur },
  });
  // Flush ved hvert blur i checkout for å få data inn raskt
  if (isCheckoutLike()) flushBehaviorBuffer();
}

let mouseSampleTimer: number | null = null;
function onMouseMove(ev: MouseEvent) {
  const now = performance.now();
  if (state.mousePoints.length >= MAX_MOUSE_POINTS) state.mousePoints.shift();
  state.mousePoints.push({ x: ev.clientX, y: ev.clientY, t: now });
  if (mouseSampleTimer !== null) return;
  mouseSampleTimer = window.setTimeout(() => {
    mouseSampleTimer = null;
    pushEvent({ kind: "mouse_sample", occurredAt: Date.now(), metrics: { points: state.mousePoints.length } });
  }, 1500);
}

let scrollTimer: number | null = null;
function onScroll() {
  if (scrollTimer !== null) return;
  scrollTimer = window.setTimeout(() => {
    scrollTimer = null;
    pushEvent({ kind: "scroll", occurredAt: Date.now() });
  }, 800);
}

function onSubmit(ev: SubmitEvent) {
  const target = ev.target as HTMLFormElement | null;
  const checkoutLike = !!target?.matches('[data-track="checkout"], [data-checkout-form]') || isCheckoutLike();
  if (!checkoutLike) return;
  const submitTimeMs = state.formStartAt ? Date.now() - state.formStartAt : null;
  const linearity = computeMouseLinearity();
  const honeypot = !!target?.querySelector('input[name="website"]:not([value=""])');
  const headlessSignals = detectHeadlessSignals();
  pushEvent({
    kind: "submit_attempt",
    occurredAt: Date.now(),
    context: {
      formId: target?.id || target?.getAttribute("data-testid") || null,
      honeypot,
      webdriver: headlessSignals.includes("webdriver"),
      headlessSignals,
    },
    metrics: {
      submitTimeMs: submitTimeMs ?? 0,
      linearityScore: linearity ?? -1,
    },
  });
  flushBehaviorBuffer(true);
}

function onVisibilityChange() {
  if (document.visibilityState === "hidden") flushBehaviorBuffer(true);
}

let installedRouteWatcher = false;
let lastInstalledPathStartsWithAdmin = false;

function installListeners(): void {
  if (state.installed) return;
  state.installed = true;
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("paste", onPaste, true);
  window.addEventListener("focusin", onFocusIn, true);
  window.addEventListener("focusout", onFocusOut, true);
  window.addEventListener("mousemove", onMouseMove, true);
  window.addEventListener("scroll", onScroll, { passive: true, capture: true });
  document.addEventListener("submit", onSubmit, true);
  document.addEventListener("visibilitychange", onVisibilityChange);
}

function removeListeners(): void {
  if (!state.installed) return;
  state.installed = false;
  window.removeEventListener("keydown", onKeyDown, true);
  window.removeEventListener("keyup", onKeyUp, true);
  window.removeEventListener("paste", onPaste, true);
  window.removeEventListener("focusin", onFocusIn, true);
  window.removeEventListener("focusout", onFocusOut, true);
  window.removeEventListener("mousemove", onMouseMove, true);
  window.removeEventListener("scroll", onScroll, true as unknown as EventListenerOptions);
  document.removeEventListener("submit", onSubmit, true);
  document.removeEventListener("visibilitychange", onVisibilityChange);
}

/**
 * Idempotent installer som hekter på adferds-tracking. Trygg å kalle
 * på hver navigasjon; sjekker /admin og fjerner listenere der.
 */
export function installBehaviorTracker(): void {
  if (typeof window === "undefined") return;
  const adminNow = isAdminPath();
  if (adminNow) {
    if (state.installed) removeListeners();
    lastInstalledPathStartsWithAdmin = true;
    return;
  }
  installListeners();
  lastInstalledPathStartsWithAdmin = false;

  if (!installedRouteWatcher) {
    installedRouteWatcher = true;
    // Lytt på pushState slik at vi kan re-evaluere admin-sjekken
    const origPush = history.pushState;
    history.pushState = function patched(this: History, ...args: Parameters<typeof history.pushState>) {
      const result = origPush.apply(this, args);
      window.setTimeout(() => {
        const nowAdmin = isAdminPath();
        if (nowAdmin && !lastInstalledPathStartsWithAdmin) removeListeners();
        if (!nowAdmin && lastInstalledPathStartsWithAdmin) installListeners();
        lastInstalledPathStartsWithAdmin = nowAdmin;
      }, 0);
      return result;
    } as typeof history.pushState;
  }
}
