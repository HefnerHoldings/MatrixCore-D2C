// Task #2326 — Nattlig CDP-modell-trening + drift-eval.
//
// Trener ML-modeller på siste 90 d historikk og evaluerer tidligere
// ML-prediksjoner mot faktiske utfall. Idempotent: siste run vinner.
import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";

const TAG = "Scheduler/CdpTrain";

export async function processCdpModelTraining(): Promise<{
  trained: number;
  skipped: number;
  evaluated: number;
}> {
  const started = Date.now();
  try {
    const { trainAllCdpModels, evaluateMlAccuracy } = await import("../services/cdp/training");
    const trainResults = await trainAllCdpModels(null);
    const trained = trainResults.filter((r) => r.status === "trained").length;
    const skipped = trainResults.filter((r) => r.status === "skipped").length;

    let evaluated = 0;
    try {
      const accs = await evaluateMlAccuracy(null);
      evaluated = accs.filter((a) => a.metricBp != null).length;
      // Task #2338 — lagre eval-resultatet pr. modell slik at admin
      // kan tegne en tidsserie ("treffsikkerhet siste 30/90 dager").
      for (const a of accs) {
        try {
          await db.execute(sql`
            INSERT INTO cdp_model_accuracy_history
              (tenant_id, model, model_version, metric_bp, sample_size)
            VALUES
              (${a.tenantId}, ${a.model}, ${null}, ${a.metricBp}, ${a.sampleSize})
          `);
        } catch (err) {
          logger.warn(TAG, "accuracy history insert failed", { model: a.model, error: String(err) });
        }
      }
      logger.info(TAG, "drift accuracy evaluated", { samples: accs });
    } catch (err) {
      logger.warn(TAG, "accuracy eval failed", { error: String(err) });
    }

    // Task #2359 — sjekk om noen modell har falt markant siden baseline.
    try {
      const { processCdpModelAccuracyRegressionAlerts } = await import(
        "./cdp-accuracy-regression-alert"
      );
      const alertRes = await processCdpModelAccuracyRegressionAlerts();
      logger.info(TAG, "regression alerts processed", { ...alertRes });
    } catch (err) {
      logger.warn(TAG, "regression alerts failed", { error: String(err) });
    }

    logger.info(TAG, "training complete", {
      durationMs: Date.now() - started,
      trained, skipped, evaluated,
    });
    return { trained, skipped, evaluated };
  } catch (err) {
    logger.error(TAG, "training job failed", { error: String(err) });
    return { trained: 0, skipped: 0, evaluated: 0 };
  }
}
