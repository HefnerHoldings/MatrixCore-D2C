// Task #3076 — Admin kan kjøre helpdesk-eval mot live LLM manuelt.
//
//   GET  /api/admin/helpdesk-eval/status  → rate-limit-info, kost-estimat, siste kjøring
//   POST /api/admin/helpdesk-eval/run     → trigger eval med force=true, enabledOverride=true
//
// Kun superadmin. Maks 5 manuelle kjøringer pr døgn (i tillegg til den
// nattlige automatiske) for å hindre ukontrollert LLM-kostnad.
import type { Express, Request, Response } from "express";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { db } from "../db";
import { automationRuns } from "@shared/schema";
import { and, eq, gte, desc } from "drizzle-orm";

const TAG = "AdminHelpdeskEval";

// Maks antall MANUELLE kjøringer pr 24-timers-rullende-vindu.
// Den nattlige automatiske kjøringen bruker referenceId=oslo-dato og
// teller ikke mot dette taket.
const MAX_MANUAL_RUNS_PER_DAY = 5;
const MANUAL_KIND = "helpdesk_eval_manual";

// Estimat: GPT-4o ~2 øre pr LLM-kall (svært konservativt anslag).
const ORE_PER_LLM_CALL_ESTIMATE = 2;

interface SessionShape { isAdmin?: boolean; role?: string }

function isSuperadmin(req: Request): boolean {
  const session = (req as Request & { session?: SessionShape }).session ?? {};
  return session.isAdmin === true && session.role === "superadmin";
}

async function countManualRunsLast24h(): Promise<number> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const rows = await db
    .select({ id: automationRuns.id })
    .from(automationRuns)
    .where(
      and(
        eq(automationRuns.kind, MANUAL_KIND),
        gte(automationRuns.startedAt, since),
      ),
    );
  return rows.length;
}

async function getLastManualRun() {
  const rows = await db
    .select({
      id: automationRuns.id,
      status: automationRuns.status,
      startedAt: automationRuns.startedAt,
      finishedAt: automationRuns.finishedAt,
      details: automationRuns.details,
    })
    .from(automationRuns)
    .where(eq(automationRuns.kind, MANUAL_KIND))
    .orderBy(desc(automationRuns.startedAt))
    .limit(1);
  return rows[0] ?? null;
}

async function getLastAutomaticRun() {
  const rows = await db
    .select({
      id: automationRuns.id,
      status: automationRuns.status,
      startedAt: automationRuns.startedAt,
      details: automationRuns.details,
    })
    .from(automationRuns)
    .where(eq(automationRuns.kind, "helpdesk_eval_nightly"))
    .orderBy(desc(automationRuns.startedAt))
    .limit(1);
  return rows[0] ?? null;
}

export function registerAdminHelpdeskEvalRoutes(app: Express): void {
  // GET /api/admin/helpdesk-eval/status
  // Returnerer rate-limit-info, case-count og kost-estimat.
  app.get(
    "/api/admin/helpdesk-eval/status",
    requireAdmin,
    async (req: Request, res: Response) => {
      if (!isSuperadmin(req)) {
        res.status(403).json({ error: "superadmin_required" });
        return;
      }
      try {
        const [runsToday, lastManual, lastAutomatic] = await Promise.all([
          countManualRunsLast24h(),
          getLastManualRun(),
          getLastAutomaticRun(),
        ]);

        // Hent case-count og modell-tag dynamisk.
        let caseCount = 0;
        let modelTag: string | null = null;
        let templateVersion: number | null = null;
        let maxSteps = Number(process.env.HELPDESK_EVAL_MAX_STEPS ?? "5");

        try {
          const { loadEvalCases } = await import(
            "../scheduler/helpdesk-eval-nightly"
          );
          caseCount = loadEvalCases().length;
        } catch {
          // Cases-mappen finnes kanskje ikke i denne env — vis 0.
        }

        try {
          const { getActiveTemplate } = await import(
            "../services/ai-prompts-store"
          );
          const tpl = await getActiveTemplate("helpdesk_agent_decide");
          modelTag = tpl?.model ?? null;
          templateVersion = tpl?.version ?? null;
        } catch {
          // Ikke kritisk — vis null.
        }

        const estimatedMaxCostOre =
          caseCount * maxSteps * ORE_PER_LLM_CALL_ESTIMATE;

        res.json({
          runsToday,
          maxRunsPerDay: MAX_MANUAL_RUNS_PER_DAY,
          remainingToday: Math.max(0, MAX_MANUAL_RUNS_PER_DAY - runsToday),
          caseCount,
          maxSteps,
          estimatedMaxCostOre,
          modelTag,
          templateVersion,
          nattligEnabled:
            process.env.HELPDESK_EVAL_NIGHTLY_ENABLED === "true",
          lastManualRun: lastManual
            ? {
                id: lastManual.id,
                status: lastManual.status,
                startedAt: lastManual.startedAt,
                finishedAt: lastManual.finishedAt,
                summary: summariseRun(lastManual.details),
              }
            : null,
          lastAutomaticRun: lastAutomatic
            ? {
                id: lastAutomatic.id,
                status: lastAutomatic.status,
                startedAt: lastAutomatic.startedAt,
                summary: summariseRun(lastAutomatic.details),
              }
            : null,
        });
      } catch (err) {
        logger.error(TAG, "status failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // POST /api/admin/helpdesk-eval/run
  // Trigger eval med force=true + enabledOverride=true. Rate-limit: maks
  // MAX_MANUAL_RUNS_PER_DAY manuelle kjøringer pr 24-timers-vindu.
  app.post(
    "/api/admin/helpdesk-eval/run",
    requireAdmin,
    async (req: Request, res: Response) => {
      if (!isSuperadmin(req)) {
        res.status(403).json({ error: "superadmin_required" });
        return;
      }
      try {
        const runsToday = await countManualRunsLast24h();
        if (runsToday >= MAX_MANUAL_RUNS_PER_DAY) {
          res.status(429).json({
            error: "rate_limit_exceeded",
            message: `Maks ${MAX_MANUAL_RUNS_PER_DAY} manuelle kjøringer pr døgn er nådd (${runsToday}/${MAX_MANUAL_RUNS_PER_DAY}).`,
            runsToday,
            maxRunsPerDay: MAX_MANUAL_RUNS_PER_DAY,
          });
          return;
        }

        logger.info(TAG, `Manuell eval-kjøring startet (${runsToday + 1}/${MAX_MANUAL_RUNS_PER_DAY} i dag)`);

        // Sett inn en automation_runs-rad FØR kjøring slik at vi kan
        // oppdatere status etterpå og rate-limit er synkron.
        const runId = crypto.randomUUID();
        const startedAt = new Date();
        await db.insert(automationRuns).values({
          id: runId,
          kind: MANUAL_KIND,
          referenceId: runId,
          frontId: null,
          status: "running",
          details: { startedByAdmin: true },
        });

        let report: Awaited<
          ReturnType<typeof import("../scheduler/helpdesk-eval-nightly").processHelpdeskEvalNightly>
        >;
        try {
          const { processHelpdeskEvalNightly } = await import(
            "../scheduler/helpdesk-eval-nightly"
          );
          report = await processHelpdeskEvalNightly({
            force: true,
            enabledOverride: true,
          });
        } catch (runErr) {
          await db
            .update(automationRuns)
            .set({
              status: "failed",
              errorMessage: String(runErr instanceof Error ? runErr.message : runErr),
              finishedAt: new Date(),
            })
            .where(eq(automationRuns.id, runId));
          throw runErr;
        }

        await db
          .update(automationRuns)
          .set({
            status: report.ran ? "completed" : "skipped",
            finishedAt: new Date(),
            details: report as unknown as Record<string, unknown>,
          })
          .where(eq(automationRuns.id, runId));

        logger.info(TAG, "Manuell eval-kjøring fullført", {
          driftCount: report.driftCount,
          totalCases: report.totalCases,
          costOre: report.totalCostOre,
        });

        res.json({
          runId,
          startedAt: startedAt.toISOString(),
          finishedAt: new Date().toISOString(),
          report,
        });
      } catch (err) {
        logger.error(TAG, "run failed", { err: String(err) });
        res.status(500).json({
          error: "eval_failed",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    },
  );
}

// Trekker ut en kompakt oppsummering fra automation_runs.details.
function summariseRun(details: unknown): {
  totalCases: number;
  driftCount: number;
  driftRate: number;
  totalCostOre: number;
  modelTag: string | null;
} | null {
  if (!details || typeof details !== "object") return null;
  const d = details as Record<string, unknown>;
  if (typeof d.totalCases !== "number") return null;
  return {
    totalCases: d.totalCases as number,
    driftCount: (d.driftCount as number) ?? 0,
    driftRate: (d.driftRate as number) ?? 0,
    totalCostOre: (d.totalCostOre as number) ?? 0,
    modelTag: typeof d.modelTag === "string" ? d.modelTag : null,
  };
}
