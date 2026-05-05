// Task #1138 — Scheduler-wrapper for auto-fyll-jobben.
// Kjøres fra runQuickTasks (~hvert 5. min). Egen intern guard slik at vi
// ikke spammer logikken oftere enn hvert 15. min.
import { logger } from "../logger";
import { runContentAutoFill } from "../services/content-autofill";

let lastRun = 0;
const MIN_INTERVAL_MS = 15 * 60 * 1000;

export async function processContentAutoFillJob(): Promise<void> {
  const now = Date.now();
  if (now - lastRun < MIN_INTERVAL_MS) return;
  lastRun = now;
  try {
    const result = await runContentAutoFill();
    if (result.enqueued.length > 0) {
      logger.info(
        "Scheduler",
        `ContentAutoFill: ${result.enqueued.length} emne(r) i kø — ${result.reason}`,
      );
    } else {
      logger.info("Scheduler", `ContentAutoFill: ingen handling — ${result.reason}`);
    }
  } catch (e) {
    logger.error("Scheduler", "ContentAutoFill error", { error: String(e) });
  }
}
