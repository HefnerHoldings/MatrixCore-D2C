// Task #2231 — Varsler drift når video-opprydding (#2222) ikke har
// kjørt vellykket på over et døgn.
//
// `processVideoReviewUploadsCleanup` (server/scheduler/video-review-
// uploads-cleanup.ts) kjøres nattlig fra `runDailyTasks`. Hvis jobben
// stopper å fullføre (DB-feil, GCS-feil, scheduler ikke fyrer, prosess
// crasher før nattlig vindu) blir orphan video-objekter liggende i
// bucketen og koster ekte penger uten at noen merker det. Admin må i
// dag åpne UI-et for å se stale-status — denne jobben pusher i stedet
// et varsel når siste vellykkede kjøring er eldre enn
// `VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS` (26t, litt slack
// på det nattlige vinduet).
//
// Throttle: modul-scope `lastAlertAt` holder ett alert per
// `ALERT_REPEAT_MS` (24t) per Node-prosess, så langvarige utfall får
// én påminnelse i døgnet. Ved server-restart får vi i verste fall ett
// ekstra varsel — bedre enn å miste alarmen. Recovery-varselet sendes
// én gang når jobben er fullført igjen.

import { logger } from "../logger";
import {
  VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS,
  getVideoReviewUploadsCleanupLastSuccessAt,
} from "./video-review-uploads-cleanup";

export { VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS };

const TAG = "VideoReviewUploadsCleanupStaleWatch";

// Throttle: send maks ett "stale"-varsel per døgn. Lengre utfall får
// én påminnelse pr. dag i stedet for ett varsel pr. hourly-tikk.
const ALERT_REPEAT_MS = 24 * 60 * 60 * 1000;

let lastAlertAt = 0;
let wasStale = false;

export type VideoReviewUploadsCleanupStaleStatus = "ok" | "stale" | "missing" | "unknown";

export interface VideoReviewUploadsCleanupStaleHealth {
  ok: boolean;
  status: VideoReviewUploadsCleanupStaleStatus;
  lastSuccessAt: string | null;
  ageMs: number | null;
  thresholdMs: number;
  error?: string;
}

export interface VideoReviewUploadsCleanupStaleWatchDeps {
  getLastSuccess?: () => Promise<string | null>;
  notify?: (
    type: "video_review_uploads_cleanup_stale",
    title: string,
    message: string,
    link?: string,
  ) => Promise<void>;
  now?: () => number;
}

export async function getVideoReviewUploadsCleanupHealth(
  thresholdMs: number = VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS,
  deps: Pick<VideoReviewUploadsCleanupStaleWatchDeps, "getLastSuccess" | "now"> = {},
): Promise<VideoReviewUploadsCleanupStaleHealth> {
  const getLastSuccess = deps.getLastSuccess ?? getVideoReviewUploadsCleanupLastSuccessAt;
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

export interface VideoReviewUploadsCleanupStaleWatchResult {
  status: VideoReviewUploadsCleanupStaleStatus;
  ok: boolean;
  ageMs: number | null;
  alertCreated: boolean;
  recoveryCreated: boolean;
  throttled: boolean;
}

export async function processVideoReviewUploadsCleanupStaleWatch(
  thresholdMs: number = VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS,
  deps: VideoReviewUploadsCleanupStaleWatchDeps = {},
): Promise<VideoReviewUploadsCleanupStaleWatchResult> {
  const health = await getVideoReviewUploadsCleanupHealth(thresholdMs, deps);
  const now = (deps.now ?? Date.now)();
  // Default notify går rett til storage så exceptions propagerer hit —
  // `createAdminNotification` i notifications.ts swallow'er feil, og vi
  // vil ikke sette throttle-markøren med mindre raden faktisk ble
  // persistert (ellers risikerer vi 24t stillhet etter en transient DB-feil).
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
  const result: VideoReviewUploadsCleanupStaleWatchResult = {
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
          "video_review_uploads_cleanup_stale",
          "Video-opprydding kjører igjen",
          `Video-opprydding fullførte vellykket ${health.lastSuccessAt}. Orphan-jakt på video-objekter er tilbake i drift.`,
          "/admin/matrixcore",
        );
        result.recoveryCreated = true;
        logger.info(TAG, "Video-opprydding tilbake i drift — recovery-varsel sendt");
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

  // Stale, missing eller unknown — throttle.
  if (lastAlertAt > 0 && now - lastAlertAt < ALERT_REPEAT_MS) {
    result.throttled = true;
    return result;
  }

  const ageHours = health.ageMs != null ? Math.round(health.ageMs / 3600000) : null;
  let title: string;
  let message: string;
  if (health.status === "missing") {
    title = "Video-opprydding har aldri kjørt vellykket";
    message =
      "`automation_runs` har ingen vellykket `video_review_uploads_cleanup`-rad. Orphan video-objekter under `uploads/` blir liggende i bucketen og koster penger. Sjekk om nattlig scheduler fyrer.";
  } else if (health.status === "unknown") {
    title = "Video-opprydding: kan ikke bedømme stale-status";
    message = `Klarte ikke lese siste vellykkede kjøring fra \`automation_runs\` (${health.error ?? "ukjent feil"}). Drift bør sjekke at jobben fortsatt kjører.`;
  } else {
    title = "Video-opprydding har ikke kjørt på over et døgn";
    message = `Siste vellykkede \`video_review_uploads_cleanup\` var ca. ${ageHours} timer siden (${health.lastSuccessAt}). Orphan video-objekter hoper seg opp og koster penger — sjekk scheduler/logger.`;
  }

  try {
    await notify(
      "video_review_uploads_cleanup_stale",
      title,
      message,
      "/admin/matrixcore",
    );
    lastAlertAt = now;
    wasStale = true;
    result.alertCreated = true;
    logger.warn(TAG, "Video-opprydding stale — varsel opprettet", {
      status: health.status,
      ageHours,
    });
  } catch (err: unknown) {
    logger.warn(TAG, "Klarte ikke opprette video_review_uploads_cleanup_stale-varsel", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return result;
}

// Test-only: tilbakestill modul-scope state mellom tester.
export function _resetVideoReviewUploadsCleanupStaleWatchStateForTests(): void {
  lastAlertAt = 0;
  wasStale = false;
}
