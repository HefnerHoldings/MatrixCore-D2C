// Task #2610 — Varsler drift når studio-legacy-video-opprydding (#2609)
// ikke har kjørt vellykket på over et døgn.
//
// `processStudioLegacyVideosCleanup` (server/scheduler/studio-legacy-
// videos-cleanup.ts) kjøres nattlig fra `runDailyTasks` og rydder
// orphan video-objekter under `videos/`-prefikset. Hvis jobben stopper
// å fullføre (DB-feil, GCS-feil, scheduler ikke fyrer) blir orphans
// liggende uten varsel. Vi følger samme stale-watch-mønster som
// søsterjobben (`video-review-uploads-cleanup-stale-watch.ts`): pusher
// et varsel når siste vellykkede kjøring er eldre enn
// `STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS` (26t).
//
// Throttle: modul-scope `lastAlertAt` holder ett alert per
// `ALERT_REPEAT_MS` (24t) per Node-prosess. Recovery-varselet sendes
// én gang når jobben er fullført igjen.

import { logger } from "../logger";
import {
  STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS,
  getStudioLegacyVideosCleanupLastSuccessAt,
} from "./studio-legacy-videos-cleanup";

export { STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS };

const TAG = "StudioLegacyVideosCleanupStaleWatch";

const ALERT_REPEAT_MS = 24 * 60 * 60 * 1000;

let lastAlertAt = 0;
let wasStale = false;

export type StudioLegacyVideosCleanupStaleStatus = "ok" | "stale" | "missing" | "unknown";

export interface StudioLegacyVideosCleanupStaleHealth {
  ok: boolean;
  status: StudioLegacyVideosCleanupStaleStatus;
  lastSuccessAt: string | null;
  ageMs: number | null;
  thresholdMs: number;
  error?: string;
}

export interface StudioLegacyVideosCleanupStaleWatchDeps {
  getLastSuccess?: () => Promise<string | null>;
  notify?: (
    type: "studio_legacy_videos_cleanup_stale",
    title: string,
    message: string,
    link?: string,
  ) => Promise<void>;
  now?: () => number;
}

export async function getStudioLegacyVideosCleanupHealth(
  thresholdMs: number = STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS,
  deps: Pick<StudioLegacyVideosCleanupStaleWatchDeps, "getLastSuccess" | "now"> = {},
): Promise<StudioLegacyVideosCleanupStaleHealth> {
  const getLastSuccess = deps.getLastSuccess ?? getStudioLegacyVideosCleanupLastSuccessAt;
  const now = (deps.now ?? Date.now)();
  let lastSuccessAt: string | null = null;
  try {
    lastSuccessAt = await getLastSuccess();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn(TAG, "Klarte ikke lese siste vellykkede kjøring", { error: message });
    return {
      ok: false,
      status: "unknown",
      lastSuccessAt: null,
      ageMs: null,
      thresholdMs,
      error: message,
    };
  }

  if (!lastSuccessAt) {
    return {
      ok: false,
      status: "missing",
      lastSuccessAt: null,
      ageMs: null,
      thresholdMs,
    };
  }

  const parsed = Date.parse(lastSuccessAt);
  if (Number.isNaN(parsed)) {
    return {
      ok: false,
      status: "unknown",
      lastSuccessAt,
      ageMs: null,
      thresholdMs,
      error: "ugyldig timestamp",
    };
  }
  const ageMs = now - parsed;
  return {
    ok: ageMs < thresholdMs,
    status: ageMs < thresholdMs ? "ok" : "stale",
    lastSuccessAt,
    ageMs,
    thresholdMs,
  };
}

export interface StudioLegacyVideosCleanupStaleWatchResult {
  status: StudioLegacyVideosCleanupStaleStatus;
  ok: boolean;
  ageMs: number | null;
  alertCreated: boolean;
  recoveryCreated: boolean;
  throttled: boolean;
}

export async function processStudioLegacyVideosCleanupStaleWatch(
  thresholdMs: number = STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS,
  deps: StudioLegacyVideosCleanupStaleWatchDeps = {},
): Promise<StudioLegacyVideosCleanupStaleWatchResult> {
  const health = await getStudioLegacyVideosCleanupHealth(thresholdMs, deps);
  const now = (deps.now ?? Date.now)();
  const notify = deps.notify ?? (async (type, title, message, link) => {
    const { storage } = await import("../storage");
    await storage.createAdminNotification({
      type,
      title,
      message,
      link: link ?? null,
      isRead: false,
    });
  });
  const result: StudioLegacyVideosCleanupStaleWatchResult = {
    status: health.status,
    ok: health.ok,
    ageMs: health.ageMs,
    alertCreated: false,
    recoveryCreated: false,
    throttled: false,
  };

  if (health.ok) {
    if (wasStale) {
      try {
        await notify(
          "studio_legacy_videos_cleanup_stale",
          "Studio-legacy-opprydding kjører igjen",
          `Studio-legacy-opprydding fullførte vellykket ${health.lastSuccessAt}. Orphan-jakt på gamle Studio-video-objekter er tilbake i drift.`,
          "/admin/matrixcore",
        );
        result.recoveryCreated = true;
        logger.info(TAG, "Studio-legacy-opprydding tilbake i drift — recovery-varsel sendt");
      } catch (err: unknown) {
        logger.warn(TAG, "Klarte ikke sende recovery-varsel", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    wasStale = false;
    lastAlertAt = 0;
    return result;
  }

  if (lastAlertAt > 0 && now - lastAlertAt < ALERT_REPEAT_MS) {
    result.throttled = true;
    return result;
  }

  const ageHours = health.ageMs != null ? Math.round(health.ageMs / 3600000) : null;
  let title: string;
  let message: string;
  if (health.status === "missing") {
    title = "Studio-legacy-opprydding har aldri kjørt vellykket";
    message =
      "`automation_runs` har ingen vellykket `studio_legacy_videos_cleanup`-rad. Gamle Studio-video-objekter under `videos/` blir liggende i bucketen og koster penger. Sjekk om nattlig scheduler fyrer.";
  } else if (health.status === "unknown") {
    title = "Studio-legacy-opprydding: kan ikke bedømme stale-status";
    message = `Klarte ikke lese siste vellykkede kjøring fra \`automation_runs\` (${health.error ?? "ukjent feil"}). Drift bør sjekke at jobben fortsatt kjører.`;
  } else {
    title = "Studio-legacy-opprydding har ikke kjørt på over et døgn";
    message = `Siste vellykkede \`studio_legacy_videos_cleanup\` var ca. ${ageHours} timer siden (${health.lastSuccessAt}). Gamle Studio-video-objekter hoper seg opp og koster penger — sjekk scheduler/logger.`;
  }

  try {
    await notify(
      "studio_legacy_videos_cleanup_stale",
      title,
      message,
      "/admin/matrixcore",
    );
    lastAlertAt = now;
    wasStale = true;
    result.alertCreated = true;
    logger.warn(TAG, "Studio-legacy-opprydding stale — varsel opprettet", {
      status: health.status,
      ageHours,
    });
  } catch (err: unknown) {
    logger.warn(TAG, "Klarte ikke opprette studio_legacy_videos_cleanup_stale-varsel", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return result;
}

// Test-only: tilbakestill modul-scope state mellom tester.
export function _resetStudioLegacyVideosCleanupStaleWatchStateForTests(): void {
  lastAlertAt = 0;
  wasStale = false;
}
