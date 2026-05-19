#!/usr/bin/env tsx
// Task #2232 — Tagg eldre orphan-opplastinger med kilde via backfill.
//
// Task #2230 koder kilden for nye opplastinger inn i objekt-stien
// (`uploads/<source>/<uuid>`). Eksisterende objekter under
// `uploads/<uuid>` (signert før kilde-tagging ble innført) får tag
// `unknown` i orphan-rapporten — det skjuler den faktiske
// kilde-fordelingen i `automation_runs.details.deletedBySource`.
//
// Dette scriptet er en engangs-/idempotent backfill som:
//   1. Lister alle objekter under `${PRIVATE_OBJECT_DIR}/uploads/`
//   2. Filtrerer på "gammelt format" — direkte under `uploads/`, uten
//      kjent kilde-segment (`returns_storefront`, `returns_portal`,
//      `survey_ugc`, `video_review`)
//   3. Slår opp objekt-stien i:
//        - `withdrawal_requests.customer_photo_path`  → returns_*
//        - `survey_ugc_submissions.object_path`       → survey_ugc
//   4. Setter `metadata.source` på de gjenkjente objektene (vi flytter
//      IKKE — flytt ville endret object-path som er referert fra DB).
//      Cleanup-jobben (`upload-image-orphans-cleanup.ts`) leser
//      PRIMÆRT `f.metadata.metadata?.source`, så metadata-tagging
//      alene er nok til å fjerne dem fra `unknown`-bøtta i fremtidige
//      kjøringer.
//   5. Loggfører kjøringen i `automation_runs` med kind
//      `upload_image_orphans_source_backfill` og antall taggede pr.
//      kilde.
//
// Withdrawal-tabellen kan ikke skille storefront vs portal pålitelig
// (samme kolonne for begge endepunkter). Vi bruker `frontId` som
// heuristikk: rader med `front_id` settes til `returns_storefront`,
// resten `returns_portal`. Dette er en best-effort klassifisering for
// historiske rader.
//
// Bruk:
//   npx tsx scripts/backfill-upload-orphan-sources.ts            # tørrkjør
//   npx tsx scripts/backfill-upload-orphan-sources.ts --apply    # skriv

import "dotenv/config";
import { inArray } from "drizzle-orm";
import { db } from "../server/db";
import { objectStorageClient } from "../server/replit_integrations/object_storage/objectStorage";
import { withdrawalRequests } from "../shared/schema/billing";
import { surveyUgcSubmissions } from "../shared/schema/surveys";
import { automationRuns } from "../shared/schema/admin-modules";

const RUN_KIND = "upload_image_orphans_source_backfill";
const RUN_REFERENCE = "global";

const KNOWN_UPLOAD_SOURCES = [
  "returns_storefront",
  "returns_portal",
  "survey_ugc",
  "video_review",
  // Task #2586 — Holdes synkron med `UploadSource`-unionen i
  // `objectStorage.ts`. Backfill-en setter dem aldri proaktivt (vi
  // har ingen DB-tabell å klassifisere fra), men de må stå i
  // KNOWN_SET så `alreadySegmented`-telleren regner nye opplastinger
  // under `uploads/live_shopping_clip/` og `uploads/ai_video/` som
  // ferdig taggede og ikke som kandidater for re-tagging.
  "live_shopping_clip",
  "ai_video",
] as const;
type KnownUploadSource = typeof KNOWN_UPLOAD_SOURCES[number];
const KNOWN_SET: ReadonlySet<string> = new Set(KNOWN_UPLOAD_SOURCES);

interface PerSourceCounts {
  returns_storefront: number;
  returns_portal: number;
  survey_ugc: number;
  video_review: number;
  live_shopping_clip: number;
  ai_video: number;
}

function emptyCounts(): PerSourceCounts {
  return {
    returns_storefront: 0,
    returns_portal: 0,
    survey_ugc: 0,
    video_review: 0,
    live_shopping_clip: 0,
    ai_video: 0,
  };
}

async function main() {
  const apply = process.argv.includes("--apply");
  const tag = "[backfill-upload-orphan-sources]";

  const privateDir = process.env.PRIVATE_OBJECT_DIR ?? "";
  if (!privateDir) {
    console.error(`${tag} PRIVATE_OBJECT_DIR ikke satt — avbryter.`);
    process.exit(1);
  }

  const parts = privateDir.split("/").filter(Boolean);
  const bucketName = parts[0];
  if (!bucketName) {
    console.error(`${tag} PRIVATE_OBJECT_DIR har uventet format.`);
    process.exit(1);
  }
  const basePrefix = parts.slice(1).join("/");
  const uploadsPrefix = basePrefix ? `${basePrefix}/uploads/` : "uploads/";

  console.log(`${tag} starter (apply=${apply}) — bucket=${bucketName} prefix=${uploadsPrefix}`);

  const bucket = objectStorageClient.bucket(bucketName);
  const [files] = await bucket.getFiles({ prefix: uploadsPrefix });
  console.log(`${tag} skannet ${files.length} objekter under ${uploadsPrefix}`);

  // Plukk ut "gammelt format" (uploads/<uuid>) og bygg objectPath.
  interface Candidate {
    file: typeof files[number];
    objectPath: string; // "/objects/uploads/<uuid>"
    hasSourceMetadata: boolean;
  }
  const oldFormat: Candidate[] = [];
  let alreadySegmented = 0;
  for (const f of files) {
    const rel = basePrefix && f.name.startsWith(`${basePrefix}/`)
      ? f.name.slice(basePrefix.length + 1)
      : f.name;
    // rel = "uploads/<...>"
    const tail = rel.startsWith("uploads/") ? rel.slice("uploads/".length) : rel;
    if (!tail) continue;
    const slash = tail.indexOf("/");
    if (slash > 0) {
      const seg = tail.slice(0, slash);
      if (KNOWN_SET.has(seg)) {
        alreadySegmented += 1;
        continue;
      }
      // Ukjent under-mappe — behandl som "gammelt format" likevel.
    }
    const customMeta = (f.metadata?.metadata ?? null) as Record<string, unknown> | null;
    const customSource = customMeta?.source;
    const hasSourceMetadata =
      typeof customSource === "string" && KNOWN_SET.has(customSource);
    oldFormat.push({
      file: f,
      objectPath: `/objects/${rel}`,
      hasSourceMetadata,
    });
  }
  console.log(
    `${tag} ${alreadySegmented} har allerede kilde-segment, ${oldFormat.length} kandidater til backfill`,
  );

  if (oldFormat.length === 0) {
    await persistRunRow({
      status: "completed",
      details: {
        apply,
        scanned: files.length,
        alreadySegmented,
        candidates: 0,
        matched: 0,
        tagged: 0,
        skippedAlreadyTagged: 0,
        unmatched: 0,
        failed: 0,
        taggedBySource: emptyCounts(),
      },
    });
    return;
  }

  const paths = oldFormat.map((c) => c.objectPath);

  // Chunke DB-oppslag for å unngå SQL parameter/statement-size-limits
  // når bøtta inneholder mange tusen kandidater.
  const CHUNK = 500;
  const returnRows: Array<{ path: string | null; frontId: string | null }> = [];
  const surveyRows: Array<{ path: string | null }> = [];
  for (let i = 0; i < paths.length; i += CHUNK) {
    const slice = paths.slice(i, i + CHUNK);
    const [retChunk, survChunk] = await Promise.all([
      db
        .select({
          path: withdrawalRequests.customerPhotoPath,
          frontId: withdrawalRequests.frontId,
        })
        .from(withdrawalRequests)
        .where(inArray(withdrawalRequests.customerPhotoPath, slice)),
      db
        .select({ path: surveyUgcSubmissions.objectPath })
        .from(surveyUgcSubmissions)
        .where(inArray(surveyUgcSubmissions.objectPath, slice)),
    ]);
    returnRows.push(...retChunk);
    surveyRows.push(...survChunk);
  }

  // Bygg path→source-map. Ved konflikt prioriterer vi survey_ugc
  // (vesentlig sjeldnere kollisjon, men deterministisk regel) hvis
  // samme path skulle finnes begge steder. Withdrawal: storefront når
  // `front_id` er satt, ellers portal.
  const sourceByPath = new Map<string, KnownUploadSource>();
  for (const r of returnRows) {
    if (!r.path) continue;
    sourceByPath.set(r.path, r.frontId ? "returns_storefront" : "returns_portal");
  }
  for (const r of surveyRows) {
    if (!r.path) continue;
    sourceByPath.set(r.path, "survey_ugc");
  }

  const matched = sourceByPath.size;
  console.log(
    `${tag} matchet ${matched} kandidater mot DB (returns=${returnRows.length}, survey=${surveyRows.length})`,
  );

  const taggedBySource = emptyCounts();
  let tagged = 0;
  let skippedAlreadyTagged = 0;
  let failed = 0;
  let unmatched = 0;

  for (const c of oldFormat) {
    const src = sourceByPath.get(c.objectPath);
    if (!src) {
      unmatched += 1;
      continue;
    }
    if (c.hasSourceMetadata) {
      skippedAlreadyTagged += 1;
      continue;
    }
    if (!apply) {
      tagged += 1;
      taggedBySource[src] += 1;
      continue;
    }
    try {
      // Merge med eksisterende custom-metadata slik at vi ikke
      // overskriver evt. andre nøkler som måtte ligge der fra før.
      const existing = (c.file.metadata?.metadata ?? {}) as Record<string, unknown>;
      await c.file.setMetadata({ metadata: { ...existing, source: src } });
      tagged += 1;
      taggedBySource[src] += 1;
    } catch (err) {
      failed += 1;
      console.warn(
        `${tag} kunne ikke sette metadata på ${c.objectPath}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const breakdown = (Object.entries(taggedBySource) as Array<[KnownUploadSource, number]>)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${k}=${n}`)
    .join(", ") || "ingen";
  const summary = `${apply ? "Tagget" : "Ville tagget (dry-run)"} ${tagged} objekt(er) — pr. kilde: ${breakdown}. Allerede tagget: ${skippedAlreadyTagged}. Uten DB-referanse: ${unmatched}. Feilet: ${failed}.`;
  console.log(`${tag} ${summary}`);

  await persistRunRow({
    status: failed > 0 ? "failed" : "completed",
    errorMessage: failed > 0 ? `${failed} objekter feilet under metadata-skriving` : null,
    details: {
      apply,
      scanned: files.length,
      alreadySegmented,
      candidates: oldFormat.length,
      matched,
      tagged,
      skippedAlreadyTagged,
      unmatched,
      failed,
      taggedBySource,
    },
  });
}

async function persistRunRow(row: {
  status: "completed" | "failed";
  errorMessage?: string | null;
  details: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.insert(automationRuns).values({
      kind: RUN_KIND,
      referenceId: RUN_REFERENCE,
      frontId: null,
      status: row.status,
      errorMessage: row.errorMessage ?? null,
      details: row.details,
      finishedAt: new Date(),
    });
  } catch (err) {
    console.warn(
      `[backfill-upload-orphan-sources] kunne ikke lagre automation_runs-rad: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[backfill-upload-orphan-sources] feilet", err);
    process.exit(1);
  });
