// Task #636 — auto-trigger computeRunSuggestions etter at en
// schedule_run er ferdig. Skrives som en egen fil for å kunne
// importeres lazy fra content-generation uten å introdusere
// sirkulære avhengigheter.
import { computeRunSuggestions } from "./suggestions";
import { storage } from "../../storage";
import { logger } from "../../logger";

export async function generateSuggestionsForRun(runId: string): Promise<void> {
  try {
    const result = await computeRunSuggestions({ lastN: 1 });
    await storage.updateScheduleRun(runId, {
      suggestionsGenerated: result.suggestions,
    });
  } catch (err) {
    // Non-fatal: forslag er rådgivende; loggfør og gå videre.
    logger.warn("RunSuggestions", "Auto-trigger feilet", { runId, error: String(err) });
  }
}
