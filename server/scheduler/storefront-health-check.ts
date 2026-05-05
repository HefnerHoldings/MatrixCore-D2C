// Task #900 — Bakgrunnsjobb som pinger storefrontens `/healthz`-endepunkt
// med konfigurerbart intervall og varsler drift når den ikke svarer.
//
// Koblingen mellom drift og storefront-prosessen var inntil nå manuell:
// noen måtte huske å åpne `MatrixCore → Storefront-deploy` for å se om
// boksen sa "Storefront utilgjengelig". Denne jobben kjører automatisk
// fra `runQuickTasks` (server/scheduler/index.ts) og:
//
//   1. Leser intervall + terskel fra `storefront_deploy_config.health`
//      (system_settings) eller env-variablene
//      `STOREFRONT_HEALTH_INTERVAL_MIN` / `STOREFRONT_HEALTH_FAILURE_THRESHOLD`.
//      Env-en vinner hvis satt — gir drift en rømnings-luke uten å gå
//      via UI-en.
//   2. Pinger `STOREFRONT_PUBLIC_URL/healthz` med 5 sek timeout. SSRF
//      gjelder ikke her — URL-en kommer fra server-env, ikke fra
//      bruker-input. Vi avviser fortsatt 3xx-redirects (`redirect:
//      "manual"`) for å hindre at en kompromittert env-variabel kan
//      tvinge oss til å snakke med en annen tjeneste.
//   3. Oppdaterer `health.lastProbeAt/Ok/Status/Error` + teller
//      `consecutiveFailures` opp/ned.
//   4. Når `consecutiveFailures >= failureThreshold` og siste alert er
//      eldre enn 1 time (eller aldri sendt), opprettes et
//      `storefront_down`-varsel via `createAdminNotification` (rød pil
//      i venstre rail + drift-innboks + websocket-broadcast siden
//      typen er "kritisk"). `lastAlertAt` settes for dedup.
//   5. Når en sjekk endelig går OK etter et utfall, sender vi et
//      `storefront_down`-recovery-varsel («Storefront svarer igjen»)
//      og nullstiller `consecutiveFailures` + `lastAlertAt`.
//
// Idempotens: hele state-en ligger i én JSONB-rad i system_settings.
// Vi overskriver den hele veien, så crashende worker mellom probe og
// state-write betyr bare at neste tikk ser det forrige snapshotet og
// prøver igjen — ingen split-brain.

import { logger } from "../logger";
import {
  EMPTY_STOREFRONT_HEALTH_CONFIG,
  SYSTEM_SETTING_KEYS,
  type StorefrontDeployConfig,
  type StorefrontHealthConfig,
  storefrontDeployConfigSchema,
} from "@shared/schema";
import {
  getSystemSetting,
  setSystemSetting,
  insertStorefrontHealthProbe,
  trimStorefrontHealthProbes,
} from "../storage/fronts";

const TAG = "StorefrontHealthCheck";
const PROBE_TIMEOUT_MS = 5000;
// Dedup: ikke send nytt "down"-varsel oftere enn én gang i timen så
// drift ikke drukner i støy hvis storefronten er nede over lengre tid.
const ALERT_REPEAT_MS = 60 * 60 * 1000;

let lastTickAt = 0;

interface ProbeOutcome {
  ok: boolean;
  status: number | null;
  error: string | null;
  url: string;
  durationMs: number;
}

async function probe(rawUrl: string): Promise<ProbeOutcome> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch (err) {
    return { ok: false, status: null, error: `Ugyldig STOREFRONT_PUBLIC_URL: ${err instanceof Error ? err.message : String(err)}`, url: rawUrl, durationMs: 0 };
  }
  const base = `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, "")}`;
  const url = `${base}/healthz`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
  const started = Date.now();
  try {
    const res = await fetch(url, { method: "GET", redirect: "manual", signal: ctrl.signal });
    clearTimeout(timer);
    const durationMs = Date.now() - started;
    if (res.status >= 300 && res.status < 400) {
      return { ok: false, status: res.status, error: `Uventet redirect (${res.status})`, url, durationMs };
    }
    if (!res.ok) {
      return { ok: false, status: res.status, error: `HTTP ${res.status}`, url, durationMs };
    }
    // Body-parse er best-effort; selve 200-svaret er signalet på "oppe".
    const body = (await res.json().catch(() => null)) as { ok?: boolean } | null;
    if (body && body.ok === false) {
      return { ok: false, status: res.status, error: "/healthz rapporterer ok=false (mangler bundle?)", url, durationMs: Date.now() - started };
    }
    return { ok: true, status: res.status, error: null, url, durationMs: Date.now() - started };
  } catch (err) {
    clearTimeout(timer);
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, status: null, error: msg.includes("aborted") ? `Timeout etter ${PROBE_TIMEOUT_MS}ms` : msg, url, durationMs: Date.now() - started };
  }
}

async function loadDeployConfig(): Promise<StorefrontDeployConfig> {
  const raw = await getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG);
  if (!raw) {
    return storefrontDeployConfigSchema.parse({});
  }
  const parsed = storefrontDeployConfigSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  logger.warn(TAG, "Ugyldig storefront_deploy_config — bruker default", { issues: parsed.error.issues });
  return storefrontDeployConfigSchema.parse({});
}

function resolveSettings(health: StorefrontHealthConfig): { intervalMs: number; threshold: number; enabled: boolean } {
  const envInterval = Number.parseInt(process.env.STOREFRONT_HEALTH_INTERVAL_MIN ?? "", 10);
  const envThreshold = Number.parseInt(process.env.STOREFRONT_HEALTH_FAILURE_THRESHOLD ?? "", 10);
  const envEnabled = process.env.STOREFRONT_HEALTH_ENABLED;
  const intervalMin = Number.isFinite(envInterval) && envInterval >= 1 ? envInterval : health.intervalMinutes;
  const threshold = Number.isFinite(envThreshold) && envThreshold >= 1 ? envThreshold : health.failureThreshold;
  const enabled = envEnabled === undefined || envEnabled === ""
    ? health.enabled
    : !["0", "false", "no", "off"].includes(envEnabled.toLowerCase());
  return { intervalMs: intervalMin * 60 * 1000, threshold, enabled };
}

export async function processStorefrontHealthCheck(): Promise<void> {
  const url = (process.env.STOREFRONT_PUBLIC_URL ?? "").trim();
  if (!url) {
    // Ingen public URL = ingen probe. Ikke loggspam; lever bare ut.
    return;
  }

  const cfg = await loadDeployConfig();
  const health: StorefrontHealthConfig = { ...EMPTY_STOREFRONT_HEALTH_CONFIG, ...(cfg.health ?? {}) };
  const { intervalMs, threshold, enabled } = resolveSettings(health);
  if (!enabled) return;

  const now = Date.now();
  if (lastTickAt > 0 && now - lastTickAt < intervalMs) return;
  lastTickAt = now;

  const outcome = await probe(url);
  const nowIso = new Date().toISOString();

  const wasFailing = (health.consecutiveFailures ?? 0) >= threshold;
  const nextHealth: StorefrontHealthConfig = {
    ...health,
    lastProbeAt: nowIso,
    lastProbeOk: outcome.ok,
    lastProbeStatus: outcome.status,
    lastProbeError: outcome.error,
    lastProbeUrl: outcome.url,
  };

  if (outcome.ok) {
    nextHealth.lastSuccessAt = nowIso;
    nextHealth.consecutiveFailures = 0;
    nextHealth.lastAlertAt = null;
  } else {
    nextHealth.lastFailureAt = nowIso;
    nextHealth.consecutiveFailures = (health.consecutiveFailures ?? 0) + 1;
  }

  const justCrossedThreshold =
    !outcome.ok && nextHealth.consecutiveFailures >= threshold &&
    (
      health.lastAlertAt == null ||
      now - new Date(health.lastAlertAt).getTime() > ALERT_REPEAT_MS
    );

  if (justCrossedThreshold) {
    nextHealth.lastAlertAt = nowIso;
  }

  await setSystemSetting(SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG, {
    ...cfg,
    health: nextHealth,
  });

  // Task #910 — historikk-rad + trim. Selve probe-utfallet er allerede
  // speilet i `health.lastProbe*`, men UI-en trenger en tidslinje for
  // å se mønstre. Begge kallene er best-effort; en feil her skal ikke
  // ta ned probe-loopen (state-en over er det som driver alarmer).
  try {
    await insertStorefrontHealthProbe({
      ok: outcome.ok,
      status: outcome.status,
      error: outcome.error,
      durationMs: outcome.durationMs,
      url: outcome.url,
    });
  } catch (err) {
    logger.warn(TAG, "Klarte ikke skrive probe-historikk", { error: String(err) });
  }
  // Trim sjelden — ikke hver tikk. ~1% sjanse holder med 5-min intervall
  // (≈ én trimming pr. 8t i snitt) og kostnaden ved missede trims er bare
  // litt ekstra disk inntil neste tikk.
  if (Math.random() < 0.01) {
    try {
      const removed = await trimStorefrontHealthProbes(30);
      if (removed > 0) {
        logger.info(TAG, "Trimmet gamle probe-rader", { removed });
      }
    } catch (err) {
      logger.warn(TAG, "Klarte ikke trimme probe-historikk", { error: String(err) });
    }
  }

  // Send varsel etter at state-en er persistet. Hvis varselet feiler
  // har vi i hvert fall snapshotet — dedup-markøren overlever crash.
  if (justCrossedThreshold) {
    const title = "Storefront svarer ikke";
    const message = `${nextHealth.consecutiveFailures} mislykkede live-sjekker på rad mot ${outcome.url}. Siste feil: ${outcome.error ?? "ukjent"}.`;
    const link = "/admin/matrixcore/storefront-deploy";
    try {
      const { createAdminNotification } = await import("../notifications");
      await createAdminNotification("storefront_down", title, message, link);
      logger.error(TAG, "Storefront utilgjengelig — varsel opprettet", {
        url: outcome.url,
        consecutiveFailures: nextHealth.consecutiveFailures,
        threshold,
        error: outcome.error,
      });
    } catch (err) {
      logger.error(TAG, "Klarte ikke opprette storefront_down-varsel", { error: String(err) });
    }
    // Task #909 — eskaler til SMS + e-post for mottakere drift har lagret.
    await escalateToContacts("down", title, message, link, nextHealth.escalationContacts);
  } else if (outcome.ok && wasFailing) {
    const title = "Storefront svarer igjen";
    const message = `Live-sjekken mot ${outcome.url} er OK igjen etter et utfall.`;
    const link = "/admin/matrixcore/storefront-deploy";
    try {
      const { createAdminNotification } = await import("../notifications");
      await createAdminNotification("storefront_down", title, message, link);
      logger.info(TAG, "Storefront tilbake i drift", { url: outcome.url });
    } catch (err) {
      logger.warn(TAG, "Klarte ikke opprette recovery-varsel", { error: String(err) });
    }
    // Task #909 — closing-melding til samme mottakerliste.
    await escalateToContacts("recovery", title, message, link, health.escalationContacts);
  }
}

async function escalateToContacts(
  kind: "down" | "recovery",
  title: string,
  message: string,
  link: string,
  contacts: StorefrontHealthConfig["escalationContacts"] | undefined,
): Promise<void> {
  const list = (contacts ?? []).filter((c) => (c.email ?? "").trim() !== "" || (c.phone ?? "").trim() !== "");
  if (list.length === 0) return;
  try {
    const { dispatchStorefrontEscalation } = await import("../services/notifications/storefront-escalation");
    await dispatchStorefrontEscalation({ kind, title, message, link, contacts: list });
  } catch (err) {
    logger.warn(TAG, "Klarte ikke kjøre storefront-eskalering", { kind, error: String(err) });
  }
}

// Eksponer en test-helper som tvinger neste kjøring til å skrive uansett
// intervall — brukes av admin "Sjekk nå"-knappen og av tester.
export async function runStorefrontHealthCheckNow(): Promise<StorefrontHealthConfig | null> {
  lastTickAt = 0;
  await processStorefrontHealthCheck();
  const cfg = await loadDeployConfig();
  return { ...EMPTY_STOREFRONT_HEALTH_CONFIG, ...(cfg.health ?? {}) };
}

// Brukes av tester for å nullstille intern state.
export function _resetStorefrontHealthCheckTickTracker(): void {
  lastTickAt = 0;
}
