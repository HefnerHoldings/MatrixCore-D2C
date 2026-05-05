// Task #712 — CRUD for `tracking_test_results`.
//
// Lagrer hver kjøring av «Test nå» i tracking-veiviseren og holder
// tabellen liten ved å slette eldre rader enn topp-N per slug etter
// hver insert. Dermed slipper vi en separat cron-jobb.

import { db } from "../db";
import { and, desc, eq, lt } from "drizzle-orm";
import {
  trackingTestResults,
  type TrackingTestResult,
  type InsertTrackingTestResult,
  MAX_TRACKING_TEST_RESULTS_PER_SLUG,
} from "@shared/schema";

export async function recordTrackingTestResult(
  input: InsertTrackingTestResult,
): Promise<TrackingTestResult> {
  const [created] = await db.insert(trackingTestResults).values(input).returning();
  // Behold maks N nyeste rader per slug. Vi finner cutoff-tidspunktet
  // (createdAt for rad nr. N+1, sortert nyeste først) og sletter alt
  // som er eldre. To trinn for å være kompatibel med Postgres-versjoner
  // uten LIMIT-støtte i DELETE.
  const cutoffRow = await db
    .select({ createdAt: trackingTestResults.createdAt })
    .from(trackingTestResults)
    .where(eq(trackingTestResults.slug, input.slug))
    .orderBy(desc(trackingTestResults.createdAt))
    .limit(1)
    .offset(MAX_TRACKING_TEST_RESULTS_PER_SLUG);
  const cutoff = cutoffRow[0]?.createdAt;
  if (cutoff) {
    await db
      .delete(trackingTestResults)
      .where(
        and(
          eq(trackingTestResults.slug, input.slug),
          lt(trackingTestResults.createdAt, cutoff),
        ),
      );
  }
  return created;
}

export async function getRecentTrackingTestResults(
  slug: string,
  limit = 5,
): Promise<TrackingTestResult[]> {
  return db
    .select()
    .from(trackingTestResults)
    .where(eq(trackingTestResults.slug, slug))
    .orderBy(desc(trackingTestResults.createdAt))
    .limit(limit);
}

export async function getRecentTrackingTestResultsForSlugs(
  slugs: string[],
  perSlugLimit = 5,
): Promise<Record<string, TrackingTestResult[]>> {
  const out: Record<string, TrackingTestResult[]> = {};
  // 5 integrasjoner — én spørring per slug er greit, og holder koden
  // enkel sammenlignet med en window-funksjon.
  await Promise.all(
    slugs.map(async (slug) => {
      out[slug] = await getRecentTrackingTestResults(slug, perSlugLimit);
    }),
  );
  return out;
}
