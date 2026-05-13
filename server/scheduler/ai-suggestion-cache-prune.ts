// Task #2207 — Hourly prune-jobb for `ai_suggestion_cache`.
//
// Tabellen får én rad pr unik (articleId, field, sha256(prompt)) med
// 30 min TTL via `expires_at` (se Task #2202). Lookup-pathen filtrerer
// utløpte rader bort, men de blir liggende i tabellen og treger
// indeksen over tid. Denne jobben kjøres en gang i timen fra
// `runHourlyTasks` i `server/scheduler/index.ts` og sletter alle rader
// hvor `expires_at < NOW()`. Idempotent — andre kjøring i samme time
// finner ingen kandidater og er en no-op.

import { lt } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { aiSuggestionCache } from "@shared/schema/ai-suggestion-cache";

const TAG = "AiSuggestionCachePrune";

export interface AiSuggestionCachePruneResult {
  deleted: number;
}

export async function processAiSuggestionCachePrune(): Promise<AiSuggestionCachePruneResult> {
  try {
    const deletedRows = await db
      .delete(aiSuggestionCache)
      .where(lt(aiSuggestionCache.expiresAt, new Date()))
      .returning({ articleId: aiSuggestionCache.articleId });
    const deleted = deletedRows.length;
    logger.info(TAG, `Slettet ${deleted} utløpte AI-forslag fra cachen`);
    return { deleted };
  } catch (err) {
    logger.error(TAG, "Prune feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
    return { deleted: 0 };
  }
}
