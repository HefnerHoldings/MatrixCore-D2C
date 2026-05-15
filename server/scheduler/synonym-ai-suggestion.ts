// Task #2303 — Daglig AI-foreslåtte synonymer fra mislykkede søk.

import { runSynonymAiSuggestionLoop } from "../services/search/synonym-ai-suggest";
import { logger } from "../logger";

const TAG = "SynonymAiSuggestionJob";

export async function processSynonymAiSuggestionLoop(): Promise<void> {
  try {
    const r = await runSynonymAiSuggestionLoop({ maxQueries: 10 });
    if (r.suggested > 0 || r.scanned > 0) {
      logger.info(TAG, `Skannet ${r.scanned}, foreslo ${r.suggested}, hoppet over ${r.skipped}`);
    }
  } catch (err) {
    logger.warn(TAG, "feilet", { err: String(err) });
  }
}
