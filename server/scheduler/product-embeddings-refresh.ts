// Task #2303 — Daglig refresh av produkt-embeddings.

import { refreshProductEmbeddings } from "../services/recommendations/embeddings";
import { logger } from "../logger";

const TAG = "ProductEmbeddingsRefresh";

export async function processProductEmbeddingsRefresh(): Promise<void> {
  try {
    const r = await refreshProductEmbeddings({ limit: 200 });
    logger.info(TAG, `Embeddings: ${r.updated} oppdatert / ${r.skipped} hoppet over / ${r.failed} feilet (skannet ${r.scanned})`);
  } catch (err) {
    logger.warn(TAG, "feilet", { err: String(err) });
  }
}
