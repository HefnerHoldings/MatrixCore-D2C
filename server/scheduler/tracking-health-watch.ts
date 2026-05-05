// Task #713 — Hourly health-check for tracking-integrasjoner.
//
// Tracking-veiviseren (Task #704) viser status live, men forutsetter at
// admin selv åpner siden for å oppdage problemer. Hvis Meta-token utløper
// eller PostNord begynner å svare 5xx en torsdag kveld kan tracking være
// nede i flere dager.
//
// Denne jobben kjører fra `runHourlyTasks` i scheduleren og:
//   1. Henter gjeldende beskrivelse for alle 5 integrasjoner via
//      `listTrackingIntegrations()` — gir oss tri-state on/off/error
//      basert på env-vars + lette helsesjekker (uten å hamre leverandører).
//   2. For integrasjoner som beskrivelsen sier er "on" kjører vi den
//      ekte test-runneren (`runTrackingIntegrationTest`) — samme kall
//      som POST-endepunktet bruker. Hvis testen feiler eskaleres
//      statusen til "error" for denne tikk-en.
//   3. Sammenligner med forrige snapshot lagret i
//      `system_settings.tracking_health_watch`. Vi varsler KUN på de to
//      meningsfulle overgangene:
//         - on   → error  (integrasjon plutselig nede)
//         - error → on    (recovery)
//      Overganger til/fra "off" varsler ikke — "off" betyr "ikke
//      konfigurert ennå" og er en bevisst tilstand admin har satt, ikke
//      en akutt feil drift må vekkes for.
//   4. Første gang vi ser en integrasjon (ingen forrige snapshot)
//      lagrer vi baseline UTEN å varsle. Dette hindrer falske alarmer
//      når jobben rulles ut og en integrasjon allerede står i error.
//      Først ved neste tikk — når statusen faktisk har en historikk å
//      sammenlignes mot — kan en ekte overgang trigge varsel.
//   5. Anti-flapping: uendret status varsler aldri. I tillegg har vi en
//      6-timers cooldown mellom alarmer for samme integrasjon, så en
//      integrasjon som flapper raskt mellom on og error ikke spammer
//      drift hver time.
//
// Snapshotet lagres som én JSONB-rad i system_settings — ingen ny tabell.
// Crash mellom test-runner og snapshot-skriving = neste tikk ser forrige
// snapshot og prøver igjen, ingen split-brain.

import { logger } from "../logger";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { getSystemSetting, setSystemSetting } from "../storage/fronts";
import {
  listTrackingIntegrations,
  runTrackingIntegrationTest,
  TRACKING_INTEGRATION_LABELS,
  type TrackingStatus,
} from "../services/tracking/tracking-health";

const TAG = "TrackingHealthWatch";

// Minst 6 timer mellom to alarm-utsendelser for samme integrasjon i
// samme tilstand. Beskytter mot at kortvarige feil (f.eks. en enkelt
// 5xx) som kommer og går rett over terskelen spammer drift selv ved
// status-overganger.
const MIN_REALERT_MS = 6 * 60 * 60 * 1000;

// Internt anti-overlapp: hourly-tikk-en kaller oss, men hvis den blir
// trigget oftere enn 50 min siden sist (f.eks. ved restart) hopper vi
// over for å unngå dobbelt-varsling.
const MIN_TICK_INTERVAL_MS = 50 * 60 * 1000;

interface IntegrationSnapshot {
  status: TrackingStatus; // "on" | "off" | "error"
  message: string;
  since: string; // ISO — når statusen ble denne (uendret mellom kjøringer)
  lastAlertAt: string | null;
  // Statusen som ble varslet sist gang. Brukes for cooldown: vi vil
  // dedupe gjentatte varsler i SAMME tilstand (f.eks. flapping rundt
  // error-terskelen), men en motsatt-overgang (f.eks. error→on
  // recovery rett etter on→error) skal ALLTID varsles.
  lastAlertStatus: TrackingStatus | null;
}

interface WatchSnapshot {
  lastRunAt: string | null;
  integrations: Record<string, IntegrationSnapshot>;
}

const EMPTY_SNAPSHOT: WatchSnapshot = { lastRunAt: null, integrations: {} };

let lastTickAt = 0;

async function loadSnapshot(): Promise<WatchSnapshot> {
  try {
    const raw = await getSystemSetting<WatchSnapshot>(SYSTEM_SETTING_KEYS.TRACKING_HEALTH_WATCH);
    if (!raw || typeof raw !== "object") return { ...EMPTY_SNAPSHOT };
    return {
      lastRunAt: typeof raw.lastRunAt === "string" ? raw.lastRunAt : null,
      integrations: raw.integrations && typeof raw.integrations === "object" ? raw.integrations : {},
    };
  } catch (err) {
    logger.warn(TAG, "Klarte ikke lese forrige snapshot", { error: String(err) });
    return { ...EMPTY_SNAPSHOT };
  }
}

async function saveSnapshot(snap: WatchSnapshot): Promise<void> {
  try {
    await setSystemSetting(SYSTEM_SETTING_KEYS.TRACKING_HEALTH_WATCH, snap);
  } catch (err) {
    logger.error(TAG, "Klarte ikke lagre snapshot", { error: String(err) });
  }
}

interface AlertParams {
  slug: string;
  label: string;
  newStatus: TrackingStatus;
  message: string;
}

async function dispatchAlert(params: AlertParams): Promise<void> {
  const { slug, label, newStatus, message } = params;
  const link = "/admin/koblinger/tracking-veiviser";

  const title = newStatus === "error"
    ? `Tracking-integrasjon nede: ${label}`
    : `Tracking-integrasjon oppe igjen: ${label}`;
  const body = newStatus === "error"
    ? `Health-check for «${slug}» feilet: ${message}`
    : `«${slug}» svarer OK igjen etter et utfall. Siste sjekk: ${message}`;

  // 1) Drift-innboks + websocket. Dette er hoved-kanalen — feiler den,
  //    skal vi fortsatt prøve e-post.
  try {
    const { createAdminNotification } = await import("../notifications");
    await createAdminNotification("tracking_integration_error", title, body, link);
  } catch (err) {
    logger.error(TAG, "Klarte ikke opprette admin-varsel", {
      slug, error: err instanceof Error ? err.message : String(err),
    });
  }

  // 2) Resend-e-post til superadmin-mottakere. Vi bruker driftsko_alerts-
  //    konfigurasjonen som single source of truth for "hvem skal vekkes
  //    når noe brenner". Ingen mottakere = ingen e-post (men admin-
  //    varselet over står fortsatt).
  try {
    const { getDriftskoAlertSettings } = await import("../services/notifications/driftsko-alerts");
    const settings = await getDriftskoAlertSettings();
    if (!settings.enabled || !settings.channels.email || settings.recipients.email.length === 0) {
      return;
    }
    const { sendDriftskoAlertEmail } = await import("../email");
    const subject = `[Tracking] ${title}`;
    const esc = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const html = `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#0c0a09;color:#fafaf9;margin:0;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#1c1917;border:1px solid #292524;padding:24px">
    <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#D4AF37;margin-bottom:8px">Tracking-veiviser · ${newStatus === "error" ? "Ny feilstatus" : "Tilbake i drift"}</div>
    <h1 style="margin:0 0 12px 0;font-size:18px;color:#fafaf9">${esc(title)}</h1>
    <p style="margin:0;color:#d6d3d1;line-height:1.5;white-space:pre-wrap">${esc(body)}</p>
    <p style="margin-top:16px"><a href="${esc(link)}" style="color:#D4AF37;font-weight:600;text-decoration:none">Åpne tracking-veiviseren →</a></p>
    <hr style="border:none;border-top:1px solid #292524;margin:20px 0" />
    <div style="font-size:10px;color:#78716c">MatrixCORE · automatisk varsel fra tracking-helse-overvåker (kjører hver time). Endre mottakere under Innstillinger → Driftskø-varsler.</div>
  </div>
</body></html>`;
    for (const to of settings.recipients.email) {
      const ok = await sendDriftskoAlertEmail({
        to,
        subject,
        html,
        metadata: { kind: "tracking_integration_error", slug, status: newStatus },
      });
      if (!ok) {
        logger.warn(TAG, "Resend-utsendelse rapporterte ikke-OK", { slug, to });
      }
    }
  } catch (err) {
    logger.error(TAG, "Klarte ikke sende tracking-alarm-e-post", {
      slug, error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Vurderer om en gitt overgang skal trigge varsel.
 *
 * Vi varsler KUN på de to meningsfulle overgangene:
 *   - on    → error   (akutt feil — drift må vekkes)
 *   - error → on      (recovery — drift slipper å lure)
 *
 * Overganger til/fra "off" varsler ikke. "off" betyr at integrasjonen
 * ikke er konfigurert (mangler nøkler) — det er en bevisst tilstand
 * admin har satt, ikke en akutt hendelse. Hvis admin slår av en
 * integrasjon midlertidig (off→error eller error→off) er det heller
 * ikke noe drift trenger å bli vekket for.
 */
function isAlertableTransition(prev: TrackingStatus, next: TrackingStatus): boolean {
  if (prev === next) return false;
  return (prev === "on" && next === "error") || (prev === "error" && next === "on");
}

export async function processTrackingHealthWatch(): Promise<void> {
  const now = Date.now();
  if (lastTickAt > 0 && now - lastTickAt < MIN_TICK_INTERVAL_MS) {
    return;
  }
  lastTickAt = now;

  const previous = await loadSnapshot();
  const isFirstRun = previous.lastRunAt === null && Object.keys(previous.integrations).length === 0;
  const nowIso = new Date(now).toISOString();
  const next: WatchSnapshot = { lastRunAt: nowIso, integrations: {} };

  // Tri-state-evaluering: bruk samme listing som POST-endepunktet
  // bygger UI-en på, så scheduleren og admin-veiviseren er enige om
  // hva "on/off/error" betyr.
  const integrations = await listTrackingIntegrations();

  let alertsSent = 0;

  for (const integration of integrations) {
    const slug = integration.slug;
    const label = TRACKING_INTEGRATION_LABELS[slug] ?? integration.name;

    // Listingen gir en lett status (env-presence + lette helse-sjekker).
    // For å fange ekte runtime-feil mot leverandøren kjører vi den
    // tunge test-runneren bare når den lette sjekken sier "on" — det
    // er der vi kan oppdage utløpte tokens, 5xx-er etc. som ellers
    // ville blitt usynlige.
    let status: TrackingStatus = integration.status;
    let message = integration.statusDetail;
    if (status === "on") {
      const outcome = await runTrackingIntegrationTest(slug);
      if (outcome && !outcome.ok) {
        status = "error";
        message = outcome.message;
      } else if (outcome && outcome.ok) {
        message = outcome.message;
      }
    }

    const prev = previous.integrations[slug];

    let since = nowIso;
    let lastAlertAt: string | null = null;
    let lastAlertStatus: TrackingStatus | null = null;
    let shouldAlert = false;

    if (!prev) {
      // Første gang vi ser denne integrasjonen. Vi varsler IKKE — uten
      // historikk er det ingen "overgang" å varsle om, og vi vil ikke
      // spamme drift med åpne saker når jobben rulles ut.
      since = nowIso;
    } else {
      lastAlertAt = prev.lastAlertAt;
      lastAlertStatus = prev.lastAlertStatus;
      if (prev.status === status) {
        since = prev.since; // uendret status — anti-flapping
      } else {
        since = nowIso;
        if (isAlertableTransition(prev.status, status)) {
          // Cooldown gjelder KUN når vi er i ferd med å sende et varsel
          // for samme måltilstand som forrige varsel. En recovery
          // (error→on) rett etter et utfalls-varsel (on→error) er en
          // ny, motsatt overgang og skal alltid sendes — drift må få
          // beskjed når det er trygt igjen, uavhengig av at vi nettopp
          // varslet om feilen.
          const sameStateAsLastAlert = prev.lastAlertStatus === status;
          const withinCooldown = sameStateAsLastAlert
            && prev.lastAlertAt !== null
            && (now - new Date(prev.lastAlertAt).getTime()) < MIN_REALERT_MS;
          if (withinCooldown) {
            logger.info(TAG, "Hopper over varsel pga. cooldown for samme tilstand", {
              slug, from: prev.status, to: status,
              lastAlertAt: prev.lastAlertAt,
            });
          } else {
            shouldAlert = true;
          }
        } else {
          // Overgang til/fra "off" — bevisst admin-handling, ikke alarm.
          logger.info(TAG, "Status endret, men ikke en alarm-verdig overgang", {
            slug, from: prev.status, to: status,
          });
        }
      }
    }

    if (shouldAlert) {
      await dispatchAlert({ slug, label, newStatus: status, message });
      lastAlertAt = nowIso;
      lastAlertStatus = status;
      alertsSent++;
    }

    next.integrations[slug] = { status, message, since, lastAlertAt, lastAlertStatus };
  }

  await saveSnapshot(next);

  const counts = { on: 0, off: 0, error: 0 };
  for (const i of Object.values(next.integrations)) counts[i.status]++;
  logger.info(
    TAG,
    `Health-check: ${integrations.length} integrasjoner (on=${counts.on} off=${counts.off} error=${counts.error}), ${alertsSent} varsel sendt${isFirstRun ? " (baseline lagret — ingen alarmer ved første kjøring)" : ""}.`,
  );
}

// Test-helper: nullstiller intern guard slik at neste prosesserings-
// kall faktisk gjør jobben uavhengig av sist tidspunkt.
export function _resetTrackingHealthWatchTickTracker(): void {
  lastTickAt = 0;
}
