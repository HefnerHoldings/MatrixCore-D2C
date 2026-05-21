// Task #2228 — Rydd opp orphan bilde-objekter under `uploads/`.
//
// Søsterjobb til `video-review-uploads-cleanup.ts` (Task #2222). Flere
// endepunkter signerer PUT-URL-er under `${PRIVATE_OBJECT_DIR}/uploads/`
// for bilder uten å garantere at klienten faktisk fullfører innsending:
//
//   - POST /api/storefront/v1/returns/upload-url           (retur-foto)
//   - POST /api/storefront/v1/survey-offer/:token/upload-url
//                                                        (UGC-foto til
//                                                         tilfredshets-
//                                                         undersøkelser)
//   - POST /api/customer-portal/uploads/return-photo       (retur-foto
//                                                          fra min-side)
//
// Uten en garbage collector hoper objekter som aldri ble innsendt seg
// opp og koster penger. Denne jobben kjøres nattlig fra `runDailyTasks`
// og sletter bilde-objekter (Content-Type `image/*`) under
// `${PRIVATE_OBJECT_DIR}/uploads/` som er eldre enn N timer (default 24)
// og som ingen relevante tabeller refererer:
//
//   - `withdrawal_requests.customer_photo_path` (returer)
//   - `survey_ugc_submissions.object_path`       (UGC til undersøkelser)
//
// Hver kjøring loggføres i `automation_runs`
// (kind=`upload_image_orphans_cleanup`) med antall slettede objekter
// og hvor mange av kandidatene som var referert pr. kategori (returer
// vs survey) — slik at vi kan se om en kategori plutselig genererer
// uvanlig mange orphans.
//
// Vi filtrerer på Content-Type `image/*` for å være helt sikre på at vi
// ikke rydder bort video-objekter (de håndteres av søsterjobben).

import { logger } from "../logger";
import { recordRunError, recordRunSuccess } from "./run-status";

const TAG = "UploadImageOrphansCleanup";
const RUN_NAME = "upload_image_orphans_cleanup";
const RUN_KIND = "upload_image_orphans_cleanup";
const RUN_REFERENCE = "global";

export const UPLOAD_IMAGE_ORPHANS_CLEANUP_DEFAULT_AGE_HOURS = 24;
export const UPLOAD_IMAGE_ORPHANS_CLEANUP_MIN_AGE_HOURS = 1;
export const UPLOAD_IMAGE_ORPHANS_CLEANUP_MAX_AGE_HOURS = 24 * 30;

function envAgeOverride(): number | null {
  const raw = process.env.UPLOAD_IMAGE_ORPHANS_CLEANUP_AGE_HOURS;
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < UPLOAD_IMAGE_ORPHANS_CLEANUP_MIN_AGE_HOURS) return UPLOAD_IMAGE_ORPHANS_CLEANUP_MIN_AGE_HOURS;
  if (parsed > UPLOAD_IMAGE_ORPHANS_CLEANUP_MAX_AGE_HOURS) return UPLOAD_IMAGE_ORPHANS_CLEANUP_MAX_AGE_HOURS;
  return parsed;
}

// Task #2230 — Kjente kilder vi tagger nye opplastinger med via
// `getObjectEntityUploadURL(source)`. Holdes synkron med
// `UploadSource`-unionen i `objectStorage.ts`. `unknown` brukes for
// orphans uten kilde-segment (f.eks. eldre objekter signert før
// kilde-tagging ble innført).
const KNOWN_UPLOAD_SOURCES = [
  "returns_storefront",
  "returns_portal",
  "survey_ugc",
  "video_review",
  // Task #2586 — Holdes synkront med `UploadSource`-unionen i
  // `objectStorage.ts`. Selv om bilde-cleanup-en kun sletter
  // `image/*`-objekter, må kilde-settet være komplett for at en
  // upload som ved et uhell havner som image-Content-Type under
  // `uploads/live_shopping_clip/` eller `uploads/ai_video/` skal
  // bli regnet som "kjent" og ikke "unknown".
  "live_shopping_clip",
  "ai_video",
  // Task #2970 — Vedlegg lastet opp i prosjekt-drawer'en signeres via
  // `getTaskAttachmentUploadURL(...)` og havner under
  // `uploads/projects/<projectId>/<taskId>/<filnavn>`. Bilde-vedlegg som
  // ikke lenger refereres av `task_attachments.url` ryddes opp her.
  "projects",
] as const;
type KnownUploadSource = typeof KNOWN_UPLOAD_SOURCES[number];
type UploadSourceTag = KnownUploadSource | "unknown";

const KNOWN_UPLOAD_SOURCES_SET: ReadonlySet<string> = new Set(KNOWN_UPLOAD_SOURCES);

function emptyBySource(): Record<UploadSourceTag, number> {
  return {
    returns_storefront: 0,
    returns_portal: 0,
    survey_ugc: 0,
    video_review: 0,
    live_shopping_clip: 0,
    ai_video: 0,
    projects: 0,
    unknown: 0,
  };
}

// Trekker kilde-segmentet ut av en objektsti av formen
// `/objects/uploads/<source>/<uuid>`. Returnerer "unknown" når stien
// ikke har et gjenkjent kilde-segment (gammelt format
// `/objects/uploads/<uuid>`).
function sourceFromObjectPath(objectPath: string): UploadSourceTag {
  const marker = "/uploads/";
  const idx = objectPath.indexOf(marker);
  if (idx < 0) return "unknown";
  const tail = objectPath.slice(idx + marker.length);
  const slash = tail.indexOf("/");
  if (slash <= 0) return "unknown";
  const candidate = tail.slice(0, slash);
  return KNOWN_UPLOAD_SOURCES_SET.has(candidate)
    ? (candidate as KnownUploadSource)
    : "unknown";
}

// Task #2230 — Cleanup leser PRIMÆRT GCS object-metadata
// (`metadata.source`, satt via `x-goog-meta-source`-header bundet til
// signaturen i `getObjectEntityUploadURL`). Hvis verdien mangler eller
// er ukjent, faller vi tilbake på path-segmentet (`uploads/<source>/`)
// — som er garantert til stede for nye opplastinger uavhengig av om
// klienten faktisk sendte headeren ved PUT.
function sourceForFile(
  fileMeta: { metadata?: Record<string, unknown> | null },
  objectPath: string,
): UploadSourceTag {
  const customSource = fileMeta.metadata?.source;
  if (typeof customSource === "string" && KNOWN_UPLOAD_SOURCES_SET.has(customSource)) {
    return customSource as KnownUploadSource;
  }
  return sourceFromObjectPath(objectPath);
}

export interface UploadImageOrphansCleanupResult {
  status: "completed" | "failed" | "skipped";
  ageHours: number;
  cutoffAt: string;
  scanned: number;
  imageCandidates: number;
  deleted: number;
  referenced: {
    returns: number;
    survey: number;
  };
  // Task #2230 — antall slettede orphans pr. kilde-tag (utledet fra
  // path-segmentet rett etter `uploads/`). `unknown` dekker både eldre
  // objekter uten kilde-segment og evt. ukjente kilde-strenger.
  deletedBySource: Record<UploadSourceTag, number>;
  reason?: string;
}

interface CleanupOpts {
  now?: Date;
  ageHours?: number;
}

function cutoffDate(now: Date, ageHours: number): Date {
  return new Date(now.getTime() - ageHours * 60 * 60 * 1000);
}

export async function processUploadImageOrphansCleanup(
  opts: CleanupOpts = {},
): Promise<UploadImageOrphansCleanupResult> {
  const now = opts.now ?? new Date();
  const ageHours = opts.ageHours
    ?? envAgeOverride()
    ?? UPLOAD_IMAGE_ORPHANS_CLEANUP_DEFAULT_AGE_HOURS;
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
        imageCandidates: 0,
        deleted: 0,
        referenced: { returns: 0, survey: 0 },
        deletedBySource: emptyDeletedBySource,
        skipped: "no_private_dir",
      },
    });
    return {
      status: "skipped",
      ageHours,
      cutoffAt,
      scanned: 0,
      imageCandidates: 0,
      deleted: 0,
      referenced: { returns: 0, survey: 0 },
      deletedBySource: emptyDeletedBySource,
      reason,
    };
  }

  let scanned = 0;
  let imageCandidates = 0;
  let deleted = 0;
  const referenced = { returns: 0, survey: 0 };
  const deletedBySource = emptyBySource();

  try {
    const { objectStorageClient } = await import(
      "../replit_integrations/object_storage/objectStorage"
    );
    const { db } = await import("../db");
    const { withdrawalRequests } = await import("@shared/schema/billing");
    const { surveyUgcSubmissions } = await import("@shared/schema/surveys");
    // Task #2970 — Prosjekt-vedlegg refereres via `task_attachments.url`.
    // Vi må ekskludere disse fra sletting selv om stien ligger under
    // `uploads/projects/...` og er eldre enn cutoff. Når task'en (og
    // dermed FK-cascade `task_attachments`-raden) er slettet, blir
    // referansen borte og objektet plukkes opp av cleanup.
    const { taskAttachments } = await import("@shared/schema/projects");
    const { inArray } = await import("drizzle-orm");

    const parts = privateDir.split("/").filter(Boolean);
    const bucketName = parts[0];
    if (!bucketName) {
      const reason = "PRIVATE_OBJECT_DIR har uventet format.";
      logger.warn(TAG, reason);
      recordRunError(RUN_NAME, reason);
      await persistRunRow({
        status: "failed",
        errorMessage: reason,
        details: { ageHours, cutoffAt, scanned, imageCandidates, deleted, referenced, deletedBySource },
      });
      return {
        status: "failed",
        ageHours,
        cutoffAt,
        scanned,
        imageCandidates,
        deleted,
        referenced,
        deletedBySource,
        reason,
      };
    }
    const basePrefix = parts.slice(1).join("/");
    const uploadsPrefix = basePrefix ? `${basePrefix}/uploads/` : "uploads/";

    const bucket = objectStorageClient.bucket(bucketName);
    const [files] = await bucket.getFiles({ prefix: uploadsPrefix });
    scanned = files.length;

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
      if (!contentType.startsWith("image/")) continue;
      if (!ts) continue;
      const created = new Date(ts);
      if (Number.isNaN(created.getTime()) || created >= cutoff) continue;
      const rel = basePrefix && f.name.startsWith(`${basePrefix}/`)
        ? f.name.slice(basePrefix.length + 1)
        : f.name;
      candidates.push({ file: f, objectPath: `/objects/${rel}` });
    }
    imageCandidates = candidates.length;
    if (candidates.length === 0) {
      const summary = `Skannet ${scanned} objekter — ingen orphan bilde-objekter eldre enn ${cutoffAt}.`;
      recordRunSuccess(RUN_NAME, summary);
      await persistRunRow({
        status: "completed",
        details: { ageHours, cutoffAt, scanned, imageCandidates, deleted, referenced, deletedBySource },
      });
      return {
        status: "completed",
        ageHours,
        cutoffAt,
        scanned,
        imageCandidates,
        deleted,
        referenced,
        deletedBySource,
      };
    }

    const paths = candidates.map((c) => c.objectPath);

    // Bygg referanse-sett: returer + survey UGC. Et objekt regnes som
    // referert dersom DET FINNES en rad i en av disse tabellene som
    // peker på samme objectPath. Vi bryr oss ikke om radens status —
    // selv en rad i `pending`/`rejected` betyr at noen kan trenge
    // bildet i et audit-spor.
    const referencedReturns = new Set<string>();
    const returnRows = await db
      .select({ path: withdrawalRequests.customerPhotoPath })
      .from(withdrawalRequests)
      .where(inArray(withdrawalRequests.customerPhotoPath, paths));
    for (const r of returnRows) {
      if (r.path) referencedReturns.add(r.path);
    }
    referenced.returns = referencedReturns.size;

    const referencedSurvey = new Set<string>();
    const surveyRows = await db
      .select({ path: surveyUgcSubmissions.objectPath })
      .from(surveyUgcSubmissions)
      .where(inArray(surveyUgcSubmissions.objectPath, paths));
    for (const r of surveyRows) {
      if (r.path) referencedSurvey.add(r.path);
    }
    referenced.survey = referencedSurvey.size;

    // Task #2970 — Prosjekt-vedlegg under `uploads/projects/...`.
    const referencedAttachments = new Set<string>();
    try {
      const attachmentRows = await db
        .select({ path: taskAttachments.url })
        .from(taskAttachments)
        .where(inArray(taskAttachments.url, paths));
      for (const r of attachmentRows) {
        if (r.path) referencedAttachments.add(r.path);
      }
    } catch (err) {
      logger.warn(TAG, "Kunne ikke slå opp task_attachments.url", { error: String(err) });
    }

    for (const c of candidates) {
      if (referencedReturns.has(c.objectPath)) continue;
      if (referencedSurvey.has(c.objectPath)) continue;
      if (referencedAttachments.has(c.objectPath)) continue;
      // Task #2230 — bestem kilde FØR sletting: les `metadata.source`
      // (satt av `x-goog-meta-source`-headeren bundet til signaturen)
      // og fall tilbake på path-segmentet for objekter uten metadata.
      // Orphans uten noen av delene havner i `unknown`.
      const tag = sourceForFile(
        { metadata: (c.file.metadata?.metadata ?? null) as Record<string, unknown> | null },
        c.objectPath,
      );
      try {
        await c.file.delete({ ignoreNotFound: true });
        deleted += 1;
        deletedBySource[tag] += 1;
      } catch (err) {
        logger.warn(TAG, "Kunne ikke slette orphan bilde-objekt", {
          objectPath: c.objectPath,
          error: String(err),
        });
      }
    }

    const sourceBreakdown = (Object.entries(deletedBySource) as Array<[UploadSourceTag, number]>)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${k}=${n}`)
      .join(", ") || "ingen";
    const summary = `Slettet ${deleted} orphan bilde-objekt(er) eldre enn ${cutoffAt} (skannet ${scanned}, kandidater ${imageCandidates}, referert: returer=${referenced.returns}, survey=${referenced.survey}; pr. kilde: ${sourceBreakdown}).`;
    recordRunSuccess(RUN_NAME, summary);
    await persistRunRow({
      status: "completed",
      details: { ageHours, cutoffAt, scanned, imageCandidates, deleted, referenced, deletedBySource },
    });
    if (deleted > 0) logger.info(TAG, summary);
    return {
      status: "completed",
      ageHours,
      cutoffAt,
      scanned,
      imageCandidates,
      deleted,
      referenced,
      deletedBySource,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "Cleanup feilet", { error: msg });
    recordRunError(RUN_NAME, msg);
    await persistRunRow({
      status: "failed",
      errorMessage: msg,
      details: { ageHours, cutoffAt, scanned, imageCandidates, deleted, referenced, deletedBySource },
    });
    return {
      status: "failed",
      ageHours,
      cutoffAt,
      scanned,
      imageCandidates,
      deleted,
      referenced,
      deletedBySource,
      reason: msg,
    };
  }
}

// Task #2233 — Drift må fange stille feil før orphan-objekter hoper
// seg opp. Vi regner jobben som "stale" når siste vellykkede kjøring
// er eldre enn 26 timer (litt slack på den nattlige scheduleren).
export const UPLOAD_IMAGE_ORPHANS_CLEANUP_STALE_THRESHOLD_MS = 26 * 60 * 60 * 1000;

export interface UploadImageOrphansCleanupLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  ageHours: number | null;
  cutoffAt: string | null;
  scanned: number | null;
  imageCandidates: number | null;
  deleted: number | null;
  referenced: { returns: number; survey: number };
  deletedBySource: Record<UploadSourceTag, number>;
  skipped: string | null;
}

export interface UploadImageOrphansCleanupTrendDay {
  date: string; // YYYY-MM-DD (UTC)
  bySource: Record<UploadSourceTag, number>;
  total: number;
}

export interface UploadImageOrphansCleanupAnomaly {
  source: UploadSourceTag;
  latest: number;
  baselineAvg: number;
  multiple: number; // latest / baselineAvg
}

export const UPLOAD_IMAGE_ORPHANS_CLEANUP_ANOMALY_MULTIPLIER = 3;
export const UPLOAD_IMAGE_ORPHANS_CLEANUP_ANOMALY_MIN_LATEST = 5;
export const UPLOAD_IMAGE_ORPHANS_CLEANUP_TREND_DAYS = 30;
const ANOMALY_BASELINE_DAYS = 7;

function readDeletedBySource(d: Record<string, unknown>): Record<UploadSourceTag, number> {
  const out = emptyBySource();
  const raw = d.deletedBySource;
  if (raw && typeof raw === "object") {
    for (const k of Object.keys(out) as UploadSourceTag[]) {
      const v = (raw as Record<string, unknown>)[k];
      if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    }
  }
  return out;
}

export async function getUploadImageOrphansCleanupLastSuccessAt(): Promise<string | null> {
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

export async function getUploadImageOrphansCleanupLastRun(): Promise<UploadImageOrphansCleanupLastRun | null> {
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
    const refRaw = (d.referenced ?? {}) as Record<string, unknown>;
    const refReturns = typeof refRaw.returns === "number" ? refRaw.returns : 0;
    const refSurvey = typeof refRaw.survey === "number" ? refRaw.survey : 0;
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
      status: row.status as UploadImageOrphansCleanupLastRun["status"],
      errorMessage: row.errorMessage ?? null,
      ageHours: num("ageHours"),
      cutoffAt: str("cutoffAt"),
      scanned: num("scanned"),
      imageCandidates: num("imageCandidates"),
      deleted: num("deleted"),
      referenced: { returns: refReturns, survey: refSurvey },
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
export async function getUploadImageOrphansCleanupTrend(
  days: number = UPLOAD_IMAGE_ORPHANS_CLEANUP_TREND_DAYS,
  now: Date = new Date(),
): Promise<UploadImageOrphansCleanupTrendDay[]> {
  const safeDays = Math.max(1, Math.min(365, Math.floor(days)));
  const buckets = new Map<string, Record<UploadSourceTag, number>>();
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
      for (const k of Object.keys(bucket) as UploadSourceTag[]) {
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
export function detectUploadImageOrphansCleanupAnomalies(
  trend: UploadImageOrphansCleanupTrendDay[],
): UploadImageOrphansCleanupAnomaly[] {
  if (trend.length < 2) return [];
  const latest = trend[trend.length - 1];
  const baselineCount = Math.min(ANOMALY_BASELINE_DAYS, trend.length - 1);
  const baseline = trend.slice(-1 - baselineCount, -1);
  if (baseline.length === 0) return [];
  const out: UploadImageOrphansCleanupAnomaly[] = [];
  const sources = Object.keys(latest.bySource) as UploadSourceTag[];
  for (const source of sources) {
    const latestN = latest.bySource[source];
    if (latestN < UPLOAD_IMAGE_ORPHANS_CLEANUP_ANOMALY_MIN_LATEST) continue;
    const sum = baseline.reduce((s, day) => s + day.bySource[source], 0);
    const avg = sum / baseline.length;
    if (avg <= 0) {
      out.push({ source, latest: latestN, baselineAvg: avg, multiple: Number.POSITIVE_INFINITY });
      continue;
    }
    const multiple = latestN / avg;
    if (multiple >= UPLOAD_IMAGE_ORPHANS_CLEANUP_ANOMALY_MULTIPLIER) {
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
