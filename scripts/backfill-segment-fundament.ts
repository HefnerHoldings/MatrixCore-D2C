// Task #1997 (S-1) — backfill: sett computation_mode='live' og populer
// member_count for eksisterende segmenter. Idempotent — kan kjøres flere
// ganger uten bivirkninger.
//
// Kjør:  npx tsx scripts/backfill-segment-fundament.ts

import { db } from "../server/db";
import { sql } from "drizzle-orm";
import { audienceSegments, audienceSegmentHistory } from "@shared/schema";
import { estimateSegmentSize } from "../server/services/segment-service";
import { eq } from "drizzle-orm";

async function main() {
  console.log("[backfill-segment-fundament] starter…");

  // Steg 1 — sett defaults for rader som mangler nye felter (db:push har
  // gitt NOT NULL DEFAULT, men vi tar et idempotent UPDATE for sikkerhets
  // skyld og oppdaterer member_count fra estimated_size der det er 0.
  await db.execute(sql`
    UPDATE audience_segments
    SET computation_mode = COALESCE(computation_mode, 'live'),
        refresh_schedule = COALESCE(refresh_schedule, 'manual'),
        member_count = COALESCE(NULLIF(member_count, 0), estimated_size, 0)
  `);

  // Steg 2 — beregn member_count på nytt for hvert segment så vi har
  // ferske tall etter backfill.
  const segments = await db.select().from(audienceSegments);
  let updated = 0;
  let historySeeded = 0;
  for (const seg of segments) {
    try {
      const size = await estimateSegmentSize(seg.rules as any);
      await db
        .update(audienceSegments)
        .set({
          memberCount: size,
          estimatedSize: size,
          lastComputedAt: new Date(),
        })
        .where(eq(audienceSegments.id, seg.id));
      updated++;

      // Steg 3 — sørg for at hvert segment har MINST én historikk-rad.
      // Uten dette ville eksisterende segmenter starte uten "created"-anker.
      const existing = await db.execute(sql`
        SELECT 1 FROM audience_segment_history WHERE segment_id = ${seg.id} LIMIT 1
      `);
      const has = ((existing as any).rows ?? existing).length > 0;
      if (!has) {
        await db.insert(audienceSegmentHistory).values({
          segmentId: seg.id,
          rules: seg.rules as any,
          name: seg.name,
          description: seg.description ?? null,
          computationMode: seg.computationMode ?? "live",
          refreshSchedule: seg.refreshSchedule ?? "manual",
          changeKind: "created",
          changedBy: "backfill",
        });
        historySeeded++;
      }
    } catch (err) {
      console.warn(`[backfill] segment ${seg.id} (${seg.name}): ${String(err)}`);
    }
  }

  console.log(`[backfill-segment-fundament] ferdig. ${updated}/${segments.length} segmenter oppdatert, ${historySeeded} historikk-rader sådd.`);
  process.exit(0);
}

main().catch((err) => {
  console.error("[backfill-segment-fundament] feilet:", err);
  process.exit(1);
});
