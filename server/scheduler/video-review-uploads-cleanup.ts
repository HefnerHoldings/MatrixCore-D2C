// Task #2222 — Rydd opp orphan video-objekter under `uploads/`.
//
// `/api/storefront/v1/reviews/video/upload-url` signerer en PUT-URL og
// returnerer en `objectPath`. Hvis brukeren faktisk laster opp filen
// men aldri kaller `POST /reviews/video` (lukker fanen, mister nett,
// etc.), blir video-objektet liggende i bucketen uten noen rad i
// `video_reviews` som peker på seg. Over tid hoper dette seg opp og
// koster penger.
//
// Denne jobben kjøres nattlig fra `runDailyTasks` i
// `server/scheduler/index.ts` og sletter video-objekter (Content-Type
// `video/*`) under `${PRIVATE_OBJECT_DIR}/uploads/` som er eldre enn N
// timer (default 24) og som ingen `video_reviews`-rad refererer via
// `video_path`. Hver kjøring loggføres i `automation_runs`
// (kind=`video_review_uploads_cleanup`).
//
// Vi filtrerer på Content-Type `video/*` for å være helt sikre på at vi
// ikke rydder bort thumbnails (image/jpeg) eller objekter fra andre
// upload-endepunkter (returer, survey-foto, kunde-portal) som også
// bruker `uploads/`-prefikset.

import { logger } from "../logger";
import { recordRunError, recordRunSuccess } from "./run-status";

const TAG = "VideoReviewUploadsCleanup";
const RUN_NAME = "video_review_uploads_cleanup";
const RUN_KIND = "video_review_uploads_cleanup";
const RUN_REFERENCE = "global";

export const VIDEO_REVIEW_UPLOADS_CLEANUP_DEFAULT_AGE_HOURS = 24;
export const VIDEO_REVIEW_UPLOADS_CLEANUP_MIN_AGE_HOURS = 1;
export const VIDEO_REVIEW_UPLOADS_CLEANUP_MAX_AGE_HOURS = 24 * 30;

function envAgeOverride(): number | null {
  const raw = process.env.VIDEO_REVIEW_UPLOADS_CLEANUP_AGE_HOURS;
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < VIDEO_REVIEW_UPLOADS_CLEANUP_MIN_AGE_HOURS) return VIDEO_REVIEW_UPLOADS_CLEANUP_MIN_AGE_HOURS;
  if (parsed > VIDEO_REVIEW_UPLOADS_CLEANUP_MAX_AGE_HOURS) return VIDEO_REVIEW_UPLOADS_CLEANUP_MAX_AGE_HOURS;
  return parsed;
}

export interface VideoReviewUploadsCleanupResult {
  status: "completed" | "failed" | "skipped";
  ageHours: number;
  cutoffAt: string;
  scanned: number;
  videoCandidates: number;
  deleted: number;
  reason?: string;
}

interface CleanupOpts {
  now?: Date;
  ageHours?: number;
}

function cutoffDate(now: Date, ageHours: number): Date {
  return new Date(now.getTime() - ageHours * 60 * 60 * 1000);
}

export async function processVideoReviewUploadsCleanup(
  opts: CleanupOpts = {},
): Promise<VideoReviewUploadsCleanupResult> {
  const now = opts.now ?? new Date();
  const ageHours = opts.ageHours
    ?? envAgeOverride()
    ?? VIDEO_REVIEW_UPLOADS_CLEANUP_DEFAULT_AGE_HOURS;
  const cutoff = cutoffDate(now, ageHours);
  const cutoffAt = cutoff.toISOString();

  const privateDir = process.env.PRIVATE_OBJECT_DIR ?? "";
  if (!privateDir) {
    const reason = "PRIVATE_OBJECT_DIR ikke satt — hopper over.";
    logger.warn(TAG, reason);
    await persistRunRow({
      status: "completed",
      details: { ageHours, cutoffAt, scanned: 0, videoCandidates: 0, deleted: 0, skipped: "no_private_dir" },
    });
    return { status: "skipped", ageHours, cutoffAt, scanned: 0, videoCandidates: 0, deleted: 0, reason };
  }

  let scanned = 0;
  let videoCandidates = 0;
  let deleted = 0;

  try {
    const { objectStorageClient } = await import(
      "../replit_integrations/object_storage/objectStorage"
    );
    const { db } = await import("../db");
    const { videoReviews } = await import("@shared/schema/system");
    const { inArray } = await import("drizzle-orm");

    // privateDir har formen "/<bucket>/<path>". Splitt ut bucket og
    // basis-prefikset slik at vi kan liste alle objekter under
    // `<basis>/uploads/`.
    const parts = privateDir.split("/").filter(Boolean);
    const bucketName = parts[0];
    if (!bucketName) {
      const reason = "PRIVATE_OBJECT_DIR har uventet format.";
      logger.warn(TAG, reason);
      recordRunError(RUN_NAME, reason);
      await persistRunRow({
        status: "failed",
        errorMessage: reason,
        details: { ageHours, cutoffAt, scanned, videoCandidates, deleted },
      });
      return { status: "failed", ageHours, cutoffAt, scanned, videoCandidates, deleted, reason };
    }
    const basePrefix = parts.slice(1).join("/");
    const uploadsPrefix = basePrefix ? `${basePrefix}/uploads/` : "uploads/";

    const bucket = objectStorageClient.bucket(bucketName);
    const [files] = await bucket.getFiles({ prefix: uploadsPrefix });
    scanned = files.length;

    // Identifiser kandidater: Content-Type `video/*` og eldre enn cutoff.
    interface Candidate {
      file: typeof files[number];
      objectPath: string; // "/objects/uploads/<id>"
    }
    const candidates: Candidate[] = [];
    for (const f of files) {
      const meta = f.metadata;
      const contentType = typeof meta.contentType === "string" ? meta.contentType : "";
      const timeCreatedRaw = typeof meta.timeCreated === "string" ? meta.timeCreated : null;
      const updatedRaw = typeof meta.updated === "string" ? meta.updated : null;
      const ts = timeCreatedRaw ?? updatedRaw;
      if (!contentType.startsWith("video/")) continue;
      if (!ts) continue;
      const created = new Date(ts);
      if (Number.isNaN(created.getTime()) || created >= cutoff) continue;
      // f.name = "<basePrefix>/uploads/<id>". Bygg `objectPath` slik
      // klient/server bruker det: "/objects/uploads/<id>".
      const rel = basePrefix && f.name.startsWith(`${basePrefix}/`)
        ? f.name.slice(basePrefix.length + 1)
        : f.name;
      candidates.push({ file: f, objectPath: `/objects/${rel}` });
    }
    videoCandidates = candidates.length;
    if (candidates.length === 0) {
      const summary = `Skannet ${scanned} objekter — ingen orphan video-objekter eldre enn ${cutoffAt}.`;
      recordRunSuccess(RUN_NAME, summary);
      await persistRunRow({
        status: "completed",
        details: { ageHours, cutoffAt, scanned, videoCandidates, deleted },
      });
      return { status: "completed", ageHours, cutoffAt, scanned, videoCandidates, deleted };
    }

    // Slå opp hvilke videoPath-verdier som faktisk er referert i DB.
    const paths = candidates.map((c) => c.objectPath);
    const referenced = new Set<string>();
    const rows = await db
      .select({ videoPath: videoReviews.videoPath })
      .from(videoReviews)
      .where(inArray(videoReviews.videoPath, paths));
    for (const r of rows) {
      if (r.videoPath) referenced.add(r.videoPath);
    }

    // Slett orphans. ignoreNotFound for å være idempotent.
    for (const c of candidates) {
      if (referenced.has(c.objectPath)) continue;
      try {
        await c.file.delete({ ignoreNotFound: true });
        deleted += 1;
      } catch (err) {
        logger.warn(TAG, "Kunne ikke slette orphan video-objekt", {
          objectPath: c.objectPath,
          error: String(err),
        });
      }
    }

    const summary = `Slettet ${deleted} orphan video-objekt(er) eldre enn ${cutoffAt} (skannet ${scanned}, kandidater ${videoCandidates}).`;
    recordRunSuccess(RUN_NAME, summary);
    await persistRunRow({
      status: "completed",
      details: { ageHours, cutoffAt, scanned, videoCandidates, deleted },
    });
    if (deleted > 0) logger.info(TAG, summary);
    return { status: "completed", ageHours, cutoffAt, scanned, videoCandidates, deleted };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "Cleanup feilet", { error: msg });
    recordRunError(RUN_NAME, msg);
    await persistRunRow({
      status: "failed",
      errorMessage: msg,
      details: { ageHours, cutoffAt, scanned, videoCandidates, deleted },
    });
    return {
      status: "failed",
      ageHours,
      cutoffAt,
      scanned,
      videoCandidates,
      deleted,
      reason: msg,
    };
  }
}

// ---------------------------------------------------------------------
// Task #2227 — Last-run-status + stale-watch til admin-UI. Følger samme
// mønster som `storefront-product-events-prune.ts` slik at klienten kan
// rendre last-run-kort og stale-banner uten å vite noe om JSONB-
// strukturen.
// ---------------------------------------------------------------------
export interface VideoReviewUploadsCleanupLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  ageHours: number | null;
  cutoffAt: string | null;
  scanned: number | null;
  videoCandidates: number | null;
  deleted: number | null;
  skipped: string | null;
}

// Drift må fange stille feil før orphan-objekter hoper seg opp. Vi
// regner jobben som "stale" når siste vellykkede kjøring er eldre enn
// 26 timer (litt slack på den nattlige scheduleren).
export const VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS = 26 * 60 * 60 * 1000;

export async function getVideoReviewUploadsCleanupLastSuccessAt(): Promise<string | null> {
  try {
    const { db } = await import("../db");
    const { automationRuns } = await import("@shared/schema/admin-modules");
    const { and, desc, eq } = await import("drizzle-orm");
    const [row] = await db
      .select({ finishedAt: automationRuns.finishedAt, startedAt: automationRuns.startedAt })
      .from(automationRuns)
      .where(
        and(
          eq(automationRuns.kind, RUN_KIND),
          eq(automationRuns.referenceId, RUN_REFERENCE),
          eq(automationRuns.status, "completed"),
        ),
      )
      .orderBy(desc(automationRuns.startedAt))
      .limit(1);
    if (!row) return null;
    const ts = row.finishedAt ?? row.startedAt;
    if (!ts) return null;
    return ts instanceof Date ? ts.toISOString() : String(ts);
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente last-success", { error: String(err) });
    return null;
  }
}

export async function getVideoReviewUploadsCleanupLastRun(): Promise<VideoReviewUploadsCleanupLastRun | null> {
  try {
    const { db } = await import("../db");
    const { automationRuns } = await import("@shared/schema/admin-modules");
    const { and, desc, eq } = await import("drizzle-orm");
    const [row] = await db
      .select()
      .from(automationRuns)
      .where(
        and(
          eq(automationRuns.kind, RUN_KIND),
          eq(automationRuns.referenceId, RUN_REFERENCE),
        ),
      )
      .orderBy(desc(automationRuns.startedAt))
      .limit(1);
    if (!row) return null;
    const d = (row.details ?? {}) as Record<string, unknown>;
    const num = (k: string): number | null => {
      const v = d[k];
      return typeof v === "number" ? v : null;
    };
    const str = (k: string): string | null => {
      const v = d[k];
      return typeof v === "string" ? v : null;
    };
    return {
      startedAt:
        row.startedAt instanceof Date
          ? row.startedAt.toISOString()
          : row.startedAt
            ? String(row.startedAt)
            : null,
      finishedAt:
        row.finishedAt instanceof Date
          ? row.finishedAt.toISOString()
          : row.finishedAt
            ? String(row.finishedAt)
            : null,
      status: row.status as VideoReviewUploadsCleanupLastRun["status"],
      errorMessage: row.errorMessage ?? null,
      ageHours: num("ageHours"),
      cutoffAt: str("cutoffAt"),
      scanned: num("scanned"),
      videoCandidates: num("videoCandidates"),
      deleted: num("deleted"),
      skipped: str("skipped"),
    };
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente last-run", { error: String(err) });
    return null;
  }
}

async function persistRunRow(row: {
  status: "completed" | "failed";
  errorMessage?: string | null;
  details: Record<string, unknown>;
}): Promise<void> {
  try {
    const { db } = await import("../db");
    const { sql } = await import("drizzle-orm");
    const { automationRuns } = await import("@shared/schema/admin-modules");
    await db.insert(automationRuns).values({
      kind: RUN_KIND,
      referenceId: RUN_REFERENCE,
      frontId: null,
      status: row.status,
      errorMessage: row.errorMessage ?? null,
      details: row.details,
    });
    await db.execute(sql`
      UPDATE automation_runs SET finished_at = NOW()
      WHERE kind = ${RUN_KIND} AND reference_id = ${RUN_REFERENCE} AND finished_at IS NULL
    `);
  } catch (err) {
    logger.warn(TAG, "Kunne ikke lagre automation_runs-rad", { error: String(err) });
  }
}
