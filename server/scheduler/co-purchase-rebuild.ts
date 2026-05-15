// Task #2303 — Daglig rebuild av co-purchase-matrisen.

import { rebuildCoPurchaseMatrix } from "../services/recommendations/co-purchase";
import { logger } from "../logger";

const TAG = "CoPurchaseRebuild";

export async function processCoPurchaseRebuild(): Promise<void> {
  try {
    const r = await rebuildCoPurchaseMatrix();
    logger.info(TAG, `Rebuilt co-purchase: ${r.pairsWritten} par fra ${r.ordersScanned} ordrer (${r.durationMs} ms)`);
  } catch (err) {
    logger.warn(TAG, "feilet", { err: String(err) });
  }
}
