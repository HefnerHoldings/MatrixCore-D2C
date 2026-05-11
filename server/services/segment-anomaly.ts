// Task #2000 (S-4) — Daglig anomaly-detection på segment-størrelse.
// Skriver én snapshot pr. (segment, snapshot_date) og beregner z-score
// mot rullerende vindu (default 14 dager). Lager admin-inbox-varsel når
// |z| > terskel og ikke allerede flagget for dagen.

import { z } from "zod";
import { and, eq, sql, desc } from "drizzle-orm";
import { db } from "../db";
import { audienceSegments, audienceSegmentDailySizeSnapshots, SYSTEM_SETTING_KEYS } from "@shared/schema";
import { storage } from "../storage";
import { logger } from "../logger";
import { createAdminNotification } from "../notifications";

const TAG = "AudienceAnomaly";

export const audienceAnomalyTuningSchema = z.object({
  enabled: z.boolean().default(true),
  windowDays: z.number().int().min(3).max(90).default(14),
  zThreshold: z.number().min(1).max(10).default(3),
  minSampleSize: z.number().int().min(3).max(30).default(7),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type AudienceAnomalyTuning = z.infer<typeof audienceAnomalyTuningSchema>;

export const DEFAULT_AUDIENCE_ANOMALY_TUNING: AudienceAnomalyTuning = {
  enabled: true,
  windowDays: 14,
  zThreshold: 3,
  minSampleSize: 7,
};

export async function getAudienceAnomalyTuning(): Promise<AudienceAnomalyTuning> {
  try {
    const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.AUDIENCE_ANOMALY_TUNING);
    if (!raw) return { ...DEFAULT_AUDIENCE_ANOMALY_TUNING };
    const parsed = audienceAnomalyTuningSchema.safeParse(raw);
    if (!parsed.success) return { ...DEFAULT_AUDIENCE_ANOMALY_TUNING };
    return parsed.data;
  } catch {
    return { ...DEFAULT_AUDIENCE_ANOMALY_TUNING };
  }
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function meanStd(values: number[]): { mean: number; std: number } {
  if (values.length === 0) return { mean: 0, std: 0 };
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
  return { mean, std: Math.sqrt(variance) };
}

/**
 * Hovedinngang for jobben — kjører én gang pr. dag.
 *  1. Lagrer dagens snapshot pr. aktivt segment (UPSERT på (segment, date)).
 *  2. Beregner z-score mot forrige `windowDays`.
 *  3. Lager admin-varsel når |z| > terskel og snapshot ikke alt er flagget.
 */
export async function processAudienceAnomalyDetection(): Promise<{
  scanned: number;
  flagged: number;
  notified: number;
}> {
  const tuning = await getAudienceAnomalyTuning();
  if (!tuning.enabled) return { scanned: 0, flagged: 0, notified: 0 };

  const today = todayUtc();
  const segments = await db
    .select({ id: audienceSegments.id, name: audienceSegments.name, memberCount: audienceSegments.memberCount, estimatedSize: audienceSegments.estimatedSize })
    .from(audienceSegments)
    .where(eq(audienceSegments.isActive, true));

  let flagged = 0;
  let notified = 0;

  for (const seg of segments) {
    const size = seg.memberCount && seg.memberCount > 0 ? seg.memberCount : seg.estimatedSize ?? 0;

    // Hent rullerende vindu BEFORE dagens snapshot.
    const history = await db
      .select({ size: audienceSegmentDailySizeSnapshots.memberCount, date: audienceSegmentDailySizeSnapshots.day })
      .from(audienceSegmentDailySizeSnapshots)
      .where(
        and(
          eq(audienceSegmentDailySizeSnapshots.segmentId, seg.id),
          sql`${audienceSegmentDailySizeSnapshots.day} < ${today}`,
        ),
      )
      .orderBy(desc(audienceSegmentDailySizeSnapshots.day))
      .limit(tuning.windowDays);

    const sizes = history.map((h) => Number(h.size) || 0);
    let zScore: number | null = null;
    let isAnomaly = false;
    if (sizes.length >= tuning.minSampleSize) {
      const { mean, std } = meanStd(sizes);
      if (std > 0) {
        zScore = (size - mean) / std;
        if (Math.abs(zScore) > tuning.zThreshold) isAnomaly = true;
      }
    }

    // Atomisk upsert: vi vil bare varsle når dagens snapshot transitterer
    // anomaly_flagged fra ikke-true til true. To samtidige scheduler-runs
    // (eller en re-trigger samme dag) skal til sammen produsere maks ett
    // varsel pr. (segment, UTC-dag). Mønsteret:
    //  1. INSERT ... ON CONFLICT DO NOTHING RETURNING — første writer som
    //     "claimer" dagens rad får RETURNING-hit og avgjør om transition
    //     skal varsles basert på dagens isAnomaly.
    //  2. Hvis raden allerede fantes (RETURNING tom), åpner vi en
    //     SELECT ... FOR UPDATE i samme transaksjon for å låse raden,
    //     leser eksisterende anomaly_flagged, og UPDATE-er
    //     member_count/z_score + sett anomaly_flagged = OR(gammel, ny).
    //     Transition skjer kun hvis (!wasFlagged && isAnomaly).
    let transitionedToAnomaly = false;
    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(audienceSegmentDailySizeSnapshots)
        .values({
          segmentId: seg.id,
          day: today,
          memberCount: size,
          zScore,
          anomalyFlagged: isAnomaly,
        })
        .onConflictDoNothing({
          target: [audienceSegmentDailySizeSnapshots.segmentId, audienceSegmentDailySizeSnapshots.day],
        })
        .returning({ id: audienceSegmentDailySizeSnapshots.id });

      if (inserted.length > 0) {
        transitionedToAnomaly = isAnomaly;
        return;
      }

      // Rad fantes allerede — lås den, les flagg, og oppdater idempotent.
      const existing = await tx
        .select({ flag: audienceSegmentDailySizeSnapshots.anomalyFlagged })
        .from(audienceSegmentDailySizeSnapshots)
        .where(
          and(
            eq(audienceSegmentDailySizeSnapshots.segmentId, seg.id),
            eq(audienceSegmentDailySizeSnapshots.day, today),
          ),
        )
        .for("update")
        .limit(1);

      const wasFlagged = existing[0]?.flag === true;
      const newFlag = wasFlagged || isAnomaly;

      await tx
        .update(audienceSegmentDailySizeSnapshots)
        .set({ memberCount: size, zScore, anomalyFlagged: newFlag })
        .where(
          and(
            eq(audienceSegmentDailySizeSnapshots.segmentId, seg.id),
            eq(audienceSegmentDailySizeSnapshots.day, today),
          ),
        );

      transitionedToAnomaly = !wasFlagged && isAnomaly;
    });

    if (isAnomaly) {
      flagged++;
    }
    if (transitionedToAnomaly) {
      const direction = (zScore ?? 0) > 0 ? "økning" : "fall";
      const note = await createAdminNotification(
        "audience_anomaly",
        `Segment-anomali: ${seg.name}`,
        `Plutselig ${direction} (z=${zScore?.toFixed(2)}) i medlemstall: ${size} (vindu ${tuning.windowDays}d, terskel ${tuning.zThreshold}σ).`,
        `/admin/marked/malgrupper?segment=${seg.id}`,
      );
      if (note) notified++;
    }
  }

  logger.info(TAG, `Anomaly-scan ferdig`, { scanned: segments.length, flagged, notified });
  return { scanned: segments.length, flagged, notified };
}
