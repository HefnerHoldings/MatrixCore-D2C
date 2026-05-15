// Task #2501 — Scheduler-wrapper for helpdesk-eskaleringer.
// Kjøres fra `runQuickTasks` i `server/scheduler/index.ts`. Ingen state
// mellom passene — engine-en bruker `helpdesk_escalation_events` for
// idempotens og cooldown.
import { logger } from "../logger";
import { runHelpdeskEscalations, type EscalationPassResult } from "../services/helpdesk/escalation-engine";

const TAG = "HelpdeskEscalationRunner";

export async function processHelpdeskEscalations(now: Date = new Date()): Promise<EscalationPassResult> {
  try {
    return await runHelpdeskEscalations(now);
  } catch (err) {
    logger.warn(TAG, "pass kastet", { error: String(err) });
    return { rulesEvaluated: 0, rulesFired: 0, actionsExecuted: 0, errors: 1 };
  }
}
