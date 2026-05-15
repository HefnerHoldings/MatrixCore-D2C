// Task #2326 — Nattlig CDP-modell-trening + drift-eval.
//
// Trener ML-modeller på siste 90 d historikk og evaluerer tidligere
// ML-prediksjoner mot faktiske utfall. Idempotent: siste run vinner.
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
      logger.info(TAG, "drift accuracy evaluated", { samples: accs });
    } catch (err) {
      logger.warn(TAG, "accuracy eval failed", { error: String(err) });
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
