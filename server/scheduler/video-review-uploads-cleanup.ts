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
//
// Task #2236 — Når flere video-kilder legges til (live-shopping-klipp,
// AI-generert video) trenger drift samme kilde-fordeling + 30-dagers
// trend + anomali-deteksjon som søsterjobben for bilder
// (`upload-image-orphans-cleanup.ts`). Vi tagger derfor slettede
// orphans pr. kilde basert PRIMÆRT på GCS object-metadata
// (`metadata.source`, satt via `x-goog-meta-source`-headeren bundet
// til signaturen i `getObjectEntityUploadURL`) og faller tilbake på
// path-segmentet `uploads/<source>/` for nye opplastinger. Objekter
// uten noen av delene havner i `unknown` (typisk eldre objekter
// signert før kilde-tagging ble innført).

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

// Task #2236 — Kjente video-kilder. Holdes som union slik at det er
// enkelt å utvide når nye video-endepunkter signerer PUT-URL-er
// (f.eks. live-shopping-klipp, AI-generert video). Verdiene MÅ matche
// `UploadSource`-unionen i `objectStorage.ts` der relevant. `unknown`
// dekker eldre objekter uten kilde-segment / -metadata.
const KNOWN_VIDEO_SOURCES = [
  "video_review",
  // Task #2586 — Nye video-kilder som signerer PUT-URL-er under
  // `uploads/`. MÅ holdes synkron med `UploadSource`-unionen i
  // `objectStorage.ts`.
  "live_shopping_clip",
  "ai_video",
  // Task #2605 — Standard Studio video-renders som tidligere skrev
  // rett til `videos/<uuid>/...` via `file.save`. Nå signeres alle
  // tre flytene (mal-render, trim, merge) via `getObjectEntityUploadURL`
  // og havner under `uploads/<source>/...`, slik at orphan-cleanup
  // dekker dem og rapporterer pr. kilde.
  "studio_template_render",
  "studio_trim",
  "studio_merge",
  // Task #2970 — Video-vedlegg lastet opp i prosjekt-drawer'en havner
  // under `uploads/projects/<projectId>/<taskId>/<filnavn>` og må
  // ekskluderes fra orphan-sletting så lenge `task_attachments.url`
  // peker på dem.
  "projects",
] as const;
export type KnownVideoSource = typeof KNOWN_VIDEO_SOURCES[number];
export type VideoSourceTag = KnownVideoSource | "unknown";

const KNOWN_VIDEO_SOURCES_SET: ReadonlySet<string> = new Set(KNOWN_VIDEO_SOURCES);

function emptyBySource(): Record<VideoSourceTag, number> {
  return {
    video_review: 0,
    live_shopping_clip: 0,
    ai_video: 0,
    studio_template_render: 0,
    studio_trim: 0,
    studio_merge: 0,
    projects: 0,
    unknown: 0,
  };
}

// Trekker kilde-segmentet ut av en objektsti av formen
// `/objects/uploads/<source>/<uuid>`. Returnerer "unknown" når stien
// ikke har et gjenkjent kilde-segment (gammelt format
// `/objects/uploads/<uuid>`).
function sourceFromObjectPath(objectPath: string): VideoSourceTag {
  const marker = "/uploads/";
  const idx = objectPath.indexOf(marker);
  if (idx < 0) return "unknown";
  const tail = objectPath.slice(idx + marker.length);
  const slash = tail.indexOf("/");
  if (slash <= 0) return "unknown";
  const candidate = tail.slice(0, slash);
  return KNOWN_VIDEO_SOURCES_SET.has(candidate)
    ? (candidate as KnownVideoSource)
    : "unknown";
}

// Cleanup leser PRIMÆRT GCS object-metadata (`metadata.source`, satt
// via `x-goog-meta-source`-header bundet til signaturen i
// `getObjectEntityUploadURL`). Hvis verdien mangler eller er ukjent,
// faller vi tilbake på path-segmentet (`uploads/<source>/`) — som er
// garantert til stede for nye opplastinger uavhengig av om klienten
// faktisk sendte headeren ved PUT.
function sourceForFile(
  fileMeta: { metadata?: Record<string, unknown> | null },
  objectPath: string,
): VideoSourceTag {
  const customSource = fileMeta.metadata?.source;
  if (typeof customSource === "string" && KNOWN_VIDEO_SOURCES_SET.has(customSource)) {
    return customSource as KnownVideoSource;
  }
  return sourceFromObjectPath(objectPath);
}

export interface VideoReviewUploadsCleanupResult {
  status: "completed" | "failed" | "skipped";
  ageHours: number;
  cutoffAt: string;
  scanned: number;
  videoCandidates: number;
  deleted: number;
  // Task #2236 — antall slettede orphans pr. kilde-tag.
  deletedBySource: Record<VideoSourceTag, number>;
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
    const emptyDeletedBySource = emptyBySource();
    await persistRunRow({
      status: "completed",
      details: {
        ageHours,
        cutoffAt,
        scanned: 0,
        videoCandidates: 0,
        deleted: 0,
        deletedBySource: emptyDeletedBySource,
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
      deletedBySource: emptyDeletedBySource,
      reason,
    };
  }

  let scanned = 0;
  let videoCandidates = 0;
  let deleted = 0;
  const deletedBySource = emptyBySource();

  try {
    const { objectStorageClient } = await import(
      "../replit_integrations/object_storage/objectStorage"
    );
    const { db } = await import("../db");
    const { videoReviews } = await import("@shared/schema/system");
    // Task #2604 — AI-genererte video-klipp signeres nå via
    // `/api/admin/studio/upload-url` og lagres som `media_assets`-rad
    // som peker på `objectPath` under `uploads/ai_video/...`. Vi må
    // derfor inkludere `media_assets.object_path` i referert-settet,
    // ellers blir reelt persisterte AI-videoer feilaktig regnet som
    // orphans og slettet.
    const { mediaAssets } = await import("@shared/schema/content");
    // Task #2603 — `live_shows.replay_video_path` peker også på objekter
    // under `uploads/live_shopping_clip/...`; må også ekskluderes fra
    // sletting selv om kandidat-stien er eldre enn cutoff.
    const { liveShows } = await import("@shared/schema/live-shopping");
    // Task #2970 — Video-vedlegg lastet opp i prosjekt-drawer'en
    // refereres via `task_attachments.url`.
    const { taskAttachments } = await import("@shared/schema/projects");
    const { inArray, isNotNull } = await import("drizzle-orm");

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
        details: { ageHours, cutoffAt, scanned, videoCandidates, deleted, deletedBySource },
      });
      return {
        status: "failed",
        ageHours,
        cutoffAt,
        scanned,
        videoCandidates,
        deleted,
        deletedBySource,
        reason,
      };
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
        details: { ageHours, cutoffAt, scanned, videoCandidates, deleted, deletedBySource },
      });
      return { status: "completed", ageHours, cutoffAt, scanned, videoCandidates, deleted, deletedBySource };
    }

    // Slå opp hvilke videoPath-verdier som faktisk er referert i DB.
    // Task #2603 — `live_shows.replay_video_path` peker også på objekter
    // under `uploads/live_shopping_clip/...`, så de må ekskluderes fra
    // sletting selv om kandidat-stien er eldre enn cutoff.
    const paths = candidates.map((c) => c.objectPath);
    const referenced = new Set<string>();
    const rows = await db
      .select({ videoPath: videoReviews.videoPath })
      .from(videoReviews)
      .where(inArray(videoReviews.videoPath, paths));
    for (const r of rows) {
      if (r.videoPath) referenced.add(r.videoPath);
    }
    // Task #2604 — Inkluder også `media_assets.object_path` for
    // video-klipp som Studio (AI-generering, trim, merge, render)
    // signerer og persisterer som `media_assets`-rad.
    const mediaRows = await db
      .select({ objectPath: mediaAssets.objectPath })
      .from(mediaAssets)
      .where(inArray(mediaAssets.objectPath, paths));
    for (const r of mediaRows) {
      if (r.objectPath) referenced.add(r.objectPath);
    }
    // Task #2603 — Inkluder også `live_shows.replay_video_path` så
    // replay-klipp koblet til en sending ikke blir slettet som orphans.
    try {
      const replayRows = await db
        .select({ path: liveShows.replayVideoPath })
        .from(liveShows)
        .where(
          paths.length > 0
            ? inArray(liveShows.replayVideoPath, paths)
            : isNotNull(liveShows.replayVideoPath),
        );
      for (const r of replayRows) {
        if (r.path) referenced.add(r.path);
      }
    } catch (err) {
      // Kolonnen kan mangle på helt nye miljøer før første ensure-kjøring;
      // fall tilbake til kun video-review-referansene i så fall.
      logger.warn(TAG, "Kunne ikke slå opp live_shows.replay_video_path", { error: String(err) });
    }

    // Task #2970 — Inkluder `task_attachments.url` så video-vedlegg
    // koblet til en task ikke slettes som orphans.
    try {
      const attachmentRows = await db
        .select({ path: taskAttachments.url })
        .from(taskAttachments)
        .where(inArray(taskAttachments.url, paths));
      for (const r of attachmentRows) {
        if (r.path) referenced.add(r.path);
      }
    } catch (err) {
      logger.warn(TAG, "Kunne ikke slå opp task_attachments.url", { error: String(err) });
    }

    // Slett orphans. ignoreNotFound for å være idempotent.
    for (const c of candidates) {
      if (referenced.has(c.objectPath)) continue;
      // Bestem kilde FØR sletting: les `metadata.source` (satt av
      // `x-goog-meta-source`-headeren bundet til signaturen) og fall
      // tilbake på path-segmentet for objekter uten metadata.
      const tag = sourceForFile(
        { metadata: (c.file.metadata?.metadata ?? null) as Record<string, unknown> | null },
        c.objectPath,
      );
      try {
        await c.file.delete({ ignoreNotFound: true });
        deleted += 1;
        deletedBySource[tag] += 1;
      } catch (err) {
        logger.warn(TAG, "Kunne ikke slette orphan video-objekt", {
          objectPath: c.objectPath,
          error: String(err),
        });
      }
    }

    const sourceBreakdown = (Object.entries(deletedBySource) as Array<[VideoSourceTag, number]>)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${k}=${n}`)
      .join(", ") || "ingen";
    const summary = `Slettet ${deleted} orphan video-objekt(er) eldre enn ${cutoffAt} (skannet ${scanned}, kandidater ${videoCandidates}; pr. kilde: ${sourceBreakdown}).`;
    recordRunSuccess(RUN_NAME, summary);
    await persistRunRow({
      status: "completed",
      details: { ageHours, cutoffAt, scanned, videoCandidates, deleted, deletedBySource },
    });
    if (deleted > 0) logger.info(TAG, summary);
    return { status: "completed", ageHours, cutoffAt, scanned, videoCandidates, deleted, deletedBySource };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "Cleanup feilet", { error: msg });
    recordRunError(RUN_NAME, msg);
    await persistRunRow({
      status: "failed",
      errorMessage: msg,
      details: { ageHours, cutoffAt, scanned, videoCandidates, deleted, deletedBySource },
    });
    return {
      status: "failed",
      ageHours,
      cutoffAt,
      scanned,
      videoCandidates,
      deleted,
      deletedBySource,
      reason: msg,
    };
  }
}

// ---------------------------------------------------------------------
// Task #2227 — Last-run-status + stale-watch til admin-UI. Følger samme
// mønster som `storefront-product-events-prune.ts` slik at klienten kan
// rendre last-run-kort og stale-banner uten å vite noe om JSONB-
// strukturen.
//
// Task #2236 — Utvidet med kilde-fordeling + 30-dagers trend +
// anomali-deteksjon, identisk med søsterjobben for bilder.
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
  deletedBySource: Record<VideoSourceTag, number>;
  skipped: string | null;
}

export interface VideoReviewUploadsCleanupTrendDay {
  date: string; // YYYY-MM-DD (UTC)
  bySource: Record<VideoSourceTag, number>;
  total: number;
}

export interface VideoReviewUploadsCleanupAnomaly {
  source: VideoSourceTag;
  latest: number;
  baselineAvg: number;
  multiple: number; // latest / baselineAvg
}

// Drift må fange stille feil før orphan-objekter hoper seg opp. Vi
// regner jobben som "stale" når siste vellykkede kjøring er eldre enn
// 26 timer (litt slack på den nattlige scheduleren).
export const VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS = 26 * 60 * 60 * 1000;

export const VIDEO_REVIEW_UPLOADS_CLEANUP_ANOMALY_MULTIPLIER = 3;
export const VIDEO_REVIEW_UPLOADS_CLEANUP_ANOMALY_MIN_LATEST = 5;
export const VIDEO_REVIEW_UPLOADS_CLEANUP_TREND_DAYS = 30;
const ANOMALY_BASELINE_DAYS = 7;

function readDeletedBySource(d: Record<string, unknown>): Record<VideoSourceTag, number> {
  const out = emptyBySource();
  const raw = d.deletedBySource;
  if (raw && typeof raw === "object") {
    for (const k of Object.keys(out) as VideoSourceTag[]) {
      const v = (raw as Record<string, unknown>)[k];
      if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    }
  }
  return out;
}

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
      deletedBySource: readDeletedBySource(d),
      skipped: str("skipped"),
    };
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente last-run", { error: String(err) });
    return null;
  }
}

// Aggregert pr. dag (UTC) over de siste `days` dagene. Bruker
// `startedAt` for bucket-tilhørighet og summerer `deletedBySource` på
// tvers av eventuelle flere kjøringer pr. dag (f.eks. manuell trigger
// + nattlig). Dager uten kjøring fylles inn med nuller.
export async function getVideoReviewUploadsCleanupTrend(
  days: number = VIDEO_REVIEW_UPLOADS_CLEANUP_TREND_DAYS,
  now: Date = new Date(),
): Promise<VideoReviewUploadsCleanupTrendDay[]> {
  const safeDays = Math.max(1, Math.min(365, Math.floor(days)));
  const buckets = new Map<string, Record<VideoSourceTag, number>>();
  const dayKey = (d: Date): string => d.toISOString().slice(0, 10);
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - (safeDays - 1));

  for (let i = 0; i < safeDays; i++) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    buckets.set(dayKey(d), emptyBySource());
  }

  try {
    const { db } = await import("../db");
    const { automationRuns } = await import("@shared/schema/admin-modules");
    const { and, desc, eq, gte } = await import("drizzle-orm");
    const rows = await db
      .select({
        startedAt: automationRuns.startedAt,
        details: automationRuns.details,
        status: automationRuns.status,
      })
      .from(automationRuns)
      .where(
        and(
          eq(automationRuns.kind, RUN_KIND),
          eq(automationRuns.referenceId, RUN_REFERENCE),
          gte(automationRuns.startedAt, start),
        ),
      )
      .orderBy(desc(automationRuns.startedAt));
    for (const r of rows) {
      if (r.status !== "completed") continue;
      const ts = r.startedAt instanceof Date ? r.startedAt : new Date(String(r.startedAt));
      if (Number.isNaN(ts.getTime())) continue;
      const key = dayKey(ts);
      const bucket = buckets.get(key);
      if (!bucket) continue;
      const bs = readDeletedBySource((r.details ?? {}) as Record<string, unknown>);
      for (const k of Object.keys(bucket) as VideoSourceTag[]) {
        bucket[k] += bs[k];
      }
    }
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente trend", { error: String(err) });
  }

  return Array.from(buckets.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, bySource]) => ({
      date,
      bySource,
      total: (Object.values(bySource) as number[]).reduce((s, n) => s + n, 0),
    }));
}

// Anomali-deteksjon: hvis siste-dagens slettede orphans pr. kilde er
// minst `MIN_LATEST` og minst `MULTIPLIER`× snittet av de
// `ANOMALY_BASELINE_DAYS` foregående dagene, flagger vi det. Drift
// får da en konkret melding om at én kilde plutselig genererer
// uvanlig mange orphans.
export function detectVideoReviewUploadsCleanupAnomalies(
  trend: VideoReviewUploadsCleanupTrendDay[],
): VideoReviewUploadsCleanupAnomaly[] {
  if (trend.length < 2) return [];
  const latest = trend[trend.length - 1];
  const baselineCount = Math.min(ANOMALY_BASELINE_DAYS, trend.length - 1);
  const baseline = trend.slice(-1 - baselineCount, -1);
  if (baseline.length === 0) return [];
  const out: VideoReviewUploadsCleanupAnomaly[] = [];
  const sources = Object.keys(latest.bySource) as VideoSourceTag[];
  for (const source of sources) {
    const latestN = latest.bySource[source];
    if (latestN < VIDEO_REVIEW_UPLOADS_CLEANUP_ANOMALY_MIN_LATEST) continue;
    const sum = baseline.reduce((s, day) => s + day.bySource[source], 0);
    const avg = sum / baseline.length;
    if (avg <= 0) {
      out.push({ source, latest: latestN, baselineAvg: avg, multiple: Number.POSITIVE_INFINITY });
      continue;
    }
    const multiple = latestN / avg;
    if (multiple >= VIDEO_REVIEW_UPLOADS_CLEANUP_ANOMALY_MULTIPLIER) {
      out.push({ source, latest: latestN, baselineAvg: avg, multiple });
    }
  }
  return out;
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
