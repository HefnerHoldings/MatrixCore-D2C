// Task #2609 — Rydd opp gamle Studio-video-objekter under `videos/`.
//
// Bakgrunn: Før Task #2605 skrev `render-video`/`trim-video`/
// `merge-videos`-flytene i `server/routes/studio.ts` rett via
// `file.save` til `${PRIVATE_OBJECT_DIR}/videos/<uuid>/<filename>`.
// Det prefikset ligger UTENFOR `uploads/`-orphan-cleanup-jobben
// (`video-review-uploads-cleanup`), så objekter som ble lagret før
// omleggingen (eller for jobs som senere mistet sin
// `video_render_jobs`/`media_assets`-rad uten å gå via
// `deleteRenderObject`) blir liggende for alltid.
//
// Nye renders havner under `uploads/<studio_*>/<uuid>` og dekkes
// allerede av `processVideoReviewUploadsCleanup`. Denne jobben er
// derfor en målrettet "tail-cleaner": scanner KUN `videos/`-prefikset
// for video-objekter eldre enn N timer (default 24, env-overstyrbart
// via `STUDIO_LEGACY_VIDEOS_CLEANUP_AGE_HOURS`) som ingen
// `media_assets.object_path` eller `video_render_jobs.output_path`
// refererer, og sletter dem. Hver kjøring loggføres i
// `automation_runs` (kind=`studio_legacy_videos_cleanup`).
//
// Bevisst valg framfor en engangs-migrering: en path-rewrite ville
// måttet kopiere objekter til ny nøkkel + oppdatere både
// `media_assets.object_path`, `media_assets.url` og
// `video_render_jobs.output_path/output_url` i samme transaksjon, med
// risiko for delvis-flyttet tilstand hvis noe feiler underveis. En
// idempotent orphan-rydder er enklere, lar referert legacy-innhold
// fortsette å fungere via eksisterende stier (`/objects/videos/...`
// streames fortsatt av `objectStorage.ts`), og lar `videos/`-prefikset
// dø ut av seg selv etter hvert som referansene slettes.

import { logger } from "../logger";
import { recordRunError, recordRunSuccess } from "./run-status";

const TAG = "StudioLegacyVideosCleanup";
const RUN_NAME = "studio_legacy_videos_cleanup";
const RUN_KIND = "studio_legacy_videos_cleanup";
const RUN_REFERENCE = "global";

export const STUDIO_LEGACY_VIDEOS_CLEANUP_DEFAULT_AGE_HOURS = 24;
export const STUDIO_LEGACY_VIDEOS_CLEANUP_MIN_AGE_HOURS = 1;
export const STUDIO_LEGACY_VIDEOS_CLEANUP_MAX_AGE_HOURS = 24 * 30;

function envAgeOverride(): number | null {
  const raw = process.env.STUDIO_LEGACY_VIDEOS_CLEANUP_AGE_HOURS;
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < STUDIO_LEGACY_VIDEOS_CLEANUP_MIN_AGE_HOURS) return STUDIO_LEGACY_VIDEOS_CLEANUP_MIN_AGE_HOURS;
  if (parsed > STUDIO_LEGACY_VIDEOS_CLEANUP_MAX_AGE_HOURS) return STUDIO_LEGACY_VIDEOS_CLEANUP_MAX_AGE_HOURS;
  return parsed;
}

export interface StudioLegacyVideosCleanupResult {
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

export async function processStudioLegacyVideosCleanup(
  opts: CleanupOpts = {},
): Promise<StudioLegacyVideosCleanupResult> {
  const now = opts.now ?? new Date();
  const ageHours = opts.ageHours
    ?? envAgeOverride()
    ?? STUDIO_LEGACY_VIDEOS_CLEANUP_DEFAULT_AGE_HOURS;
  const cutoff = cutoffDate(now, ageHours);
  const cutoffAt = cutoff.toISOString();

  const privateDir = process.env.PRIVATE_OBJECT_DIR ?? "";
  if (!privateDir) {
    const reason = "PRIVATE_OBJECT_DIR ikke satt — hopper over.";
    logger.warn(TAG, reason);
    await persistRunRow({
      status: "completed",
      details: {
        ageHours,
        cutoffAt,
        scanned: 0,
        videoCandidates: 0,
        deleted: 0,
        skipped: "no_private_dir",
      },
    });
    return {
      status: "skipped",
      ageHours,
      cutoffAt,
      scanned: 0,
      videoCandidates: 0,
      deleted: 0,
      reason,
    };
  }

  let scanned = 0;
  let videoCandidates = 0;
  let deleted = 0;

  try {
    const { objectStorageClient } = await import(
      "../replit_integrations/object_storage/objectStorage"
    );
    const { db } = await import("../db");
    const { mediaAssets } = await import("@shared/schema/content");
    const { videoRenderJobs } = await import("@shared/schema/marketing");
    const { inArray, or } = await import("drizzle-orm");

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
      return {
        status: "failed",
        ageHours,
        cutoffAt,
        scanned,
        videoCandidates,
        deleted,
        reason,
      };
    }
    const basePrefix = parts.slice(1).join("/");
    const videosPrefix = basePrefix ? `${basePrefix}/videos/` : "videos/";

    const bucket = objectStorageClient.bucket(bucketName);
    const [files] = await bucket.getFiles({ prefix: videosPrefix });
    scanned = files.length;

    interface Candidate {
      file: typeof files[number];
      objectPath: string; // "/objects/videos/<uuid>/<filename>"
    }
    const candidates: Candidate[] = [];
    for (const f of files) {
      const meta = f.metadata;
      const contentType = typeof meta.contentType === "string" ? meta.contentType : "";
      const timeCreatedRaw = typeof meta.timeCreated === "string" ? meta.timeCreated : null;
      const updatedRaw = typeof meta.updated === "string" ? meta.updated : null;
      const ts = timeCreatedRaw ?? updatedRaw;
      // Vær konservativ: krev `video/*`-Content-Type. Eldre `file.save`-
      // skrivinger satte alltid `contentType: "video/mp4"`, så vi
      // mister ikke reelle Studio-objekter — men slipper også å
      // røre eventuelle ikke-video-objekter som ved et uhell ligger
      // under `videos/`.
      if (!contentType.startsWith("video/")) continue;
      if (!ts) continue;
      const created = new Date(ts);
      if (Number.isNaN(created.getTime()) || created >= cutoff) continue;
      const rel = basePrefix && f.name.startsWith(`${basePrefix}/`)
        ? f.name.slice(basePrefix.length + 1)
        : f.name;
      candidates.push({ file: f, objectPath: `/objects/${rel}` });
    }
    videoCandidates = candidates.length;
    if (candidates.length === 0) {
      const summary = `Skannet ${scanned} objekter — ingen orphan Studio-video-objekter eldre enn ${cutoffAt}.`;
      recordRunSuccess(RUN_NAME, summary);
      await persistRunRow({
        status: "completed",
        details: { ageHours, cutoffAt, scanned, videoCandidates, deleted },
      });
      return { status: "completed", ageHours, cutoffAt, scanned, videoCandidates, deleted };
    }

    const paths = candidates.map((c) => c.objectPath);
    const referenced = new Set<string>();

    const mediaRows = await db
      .select({ objectPath: mediaAssets.objectPath })
      .from(mediaAssets)
      .where(inArray(mediaAssets.objectPath, paths));
    for (const r of mediaRows) {
      if (r.objectPath) referenced.add(r.objectPath);
    }

    // `video_render_jobs.output_path` peker også på `/objects/videos/...`
    // for jobs som ble fullført før Task #2605.
    const renderRows = await db
      .select({
        outputPath: videoRenderJobs.outputPath,
        outputUrl: videoRenderJobs.outputUrl,
      })
      .from(videoRenderJobs)
      .where(
        or(
          inArray(videoRenderJobs.outputPath, paths),
          inArray(videoRenderJobs.outputUrl, paths),
        ),
      );
    for (const r of renderRows) {
      if (r.outputPath) referenced.add(r.outputPath);
      if (r.outputUrl) referenced.add(r.outputUrl);
    }

    for (const c of candidates) {
      if (referenced.has(c.objectPath)) continue;
      try {
        await c.file.delete({ ignoreNotFound: true });
        deleted += 1;
      } catch (err) {
        logger.warn(TAG, "Kunne ikke slette orphan Studio-video-objekt", {
          objectPath: c.objectPath,
          error: String(err),
        });
      }
    }

    const summary = `Slettet ${deleted} orphan Studio-video-objekt(er) eldre enn ${cutoffAt} (skannet ${scanned}, kandidater ${videoCandidates}).`;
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
// Task #2610 — Last-run-status + stale-watch til admin-UI. Følger samme
// mønster som søsterjobben `video-review-uploads-cleanup.ts` slik at
// drift kan se siste kjøring (status, scanned, deleted, cutoff) og få
// varsel når jobben ikke har fullført vellykket på over et døgn.
// Studio-legacy-jobben har ingen kilde-tagging (alle objekter ligger
// under `videos/<uuid>/...` uten kilde-segment), så vi nøyer oss med
// last-run-kort + stale-banner — ingen trend/anomali-deteksjon.
// ---------------------------------------------------------------------
export interface StudioLegacyVideosCleanupLastRun {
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
export const STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS = 26 * 60 * 60 * 1000;

export async function getStudioLegacyVideosCleanupLastSuccessAt(): Promise<string | null> {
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

export async function getStudioLegacyVideosCleanupLastRun(): Promise<StudioLegacyVideosCleanupLastRun | null> {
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
      status: row.status as StudioLegacyVideosCleanupLastRun["status"],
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
