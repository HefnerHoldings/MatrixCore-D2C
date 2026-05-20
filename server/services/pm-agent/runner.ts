// Task #2967 — Generisk agent-runner. Eier livssyklusen for én agent-
// kjøring knyttet til én oppgave (`task_agent_runs`-rad). Sentral
// dispatch til konkrete agent-tjenester, idempotent på
// (task_id, capability_slug, idempotency_key).
//
// Krav fra spec:
//   * timeout ≤ 30 s, 1 retry ved transient feil
//   * budsjett-vakt mot projects.budget_ore (hard-stopp ved >100 %,
//     advarsel ved ≥80 %) før vi i det hele tatt starter kallet
//   * logger til audit_logs med action='pm_agent_run'
//   * orb-puls via createOrbNotification ved suksess/feil
//
// MVP-dispatch: vi har én generisk LLM-call-handler ("plan-subtask")
// som lar PM-agenten lage en strukturert plan i task-output. Konkrete
// agenter (content-pipeline, ad-creative-generator, ...) er stubbet til
// å returnere "queued"-status og opprette en oppfølgings-kommentar,
// fordi orkestrering — ikke nye agent-implementasjoner — er scope.

import { db } from "../../db";
import { and, eq, sql } from "drizzle-orm";
import { tasks, taskAgentRuns, taskComments, agentCapabilities, projects } from "@shared/schema";
import { logger } from "../../logger";
import { logAuditSystem } from "../../audit";

const TAG = "pm-agent/runner";
const DEFAULT_TIMEOUT_MS = 30_000;

export interface RunAgentTaskInput {
  taskId: string;
  capabilitySlug: string;
  input?: Record<string, unknown>;
  triggeredByUserId?: string | null;
  idempotencyKey?: string | null;
  /** Override timeout for testing — produksjon: la default. */
  timeoutMs?: number;
}

export interface RunAgentTaskResult {
  runId: string;
  status: "success" | "failure" | "skipped_budget" | "skipped_dup";
  output: Record<string, unknown>;
  errorMessage?: string;
  costOre: number;
  durationMs: number;
}

interface BudgetCheckResult {
  allowed: boolean;
  reason?: string;
  warn80: boolean;
  budgetOre: number | null;
  spentOre: number;
}

async function checkBudget(taskRow: { projectId: string | null; tenantId: string }): Promise<BudgetCheckResult> {
  if (!taskRow.projectId) {
    return { allowed: true, warn80: false, budgetOre: null, spentOre: 0 };
  }
  const [proj] = await db
    .select({ id: projects.id, budgetOre: projects.budgetOre })
    .from(projects)
    .where(eq(projects.id, taskRow.projectId))
    .limit(1);
  if (!proj || proj.budgetOre == null) {
    return { allowed: true, warn80: false, budgetOre: null, spentOre: 0 };
  }
  // Sum av cost_ore for alle tidligere runs i prosjektet.
  const row = await db.execute(sql`
    SELECT COALESCE(SUM(${taskAgentRuns.costOre}), 0)::int AS spent
    FROM ${taskAgentRuns}
    JOIN ${tasks} ON ${tasks.id} = ${taskAgentRuns.taskId}
    WHERE ${tasks.projectId} = ${proj.id}
      AND ${taskAgentRuns.status} = 'success'
  `);
  const spent = Number((row.rows?.[0] as { spent?: number } | undefined)?.spent ?? 0);
  if (spent >= proj.budgetOre) {
    return {
      allowed: false,
      reason: `Prosjekt-budsjett (${proj.budgetOre} øre) oppbrukt — brukt ${spent} øre.`,
      warn80: true,
      budgetOre: proj.budgetOre,
      spentOre: spent,
    };
  }
  return {
    allowed: true,
    warn80: spent >= proj.budgetOre * 0.8,
    budgetOre: proj.budgetOre,
    spentOre: spent,
  };
}

async function withTimeoutAndRetry<T>(fn: () => Promise<T>, timeoutMs: number, retries = 1): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await Promise.race([
        fn(),
        new Promise<T>((_, rej) => setTimeout(() => rej(new Error("pm_agent_timeout")), timeoutMs)),
      ]);
    } catch (err) {
      lastErr = err;
      // Retry kun ved timeout/overload/network — ikke ved validering.
      const msg = err instanceof Error ? err.message : String(err);
      const transient = /timeout|ECONN|overload|rate|429|5\d{2}/i.test(msg);
      if (!transient || attempt === retries) throw err;
    }
  }
  throw lastErr;
}

type DispatchResult = { output: Record<string, unknown>; costOre: number; tokensInput?: number; tokensOutput?: number };

async function dispatchCapability(
  slug: string,
  input: Record<string, unknown>,
  ctx: { taskId: string; tenantId: string },
): Promise<DispatchResult> {
  switch (slug) {
    case "meeting-notes-extract": {
      const { extractActionItemsFromNotes } = await import("./signals/meeting-notes");
      const notes = typeof input.notes === "string" ? input.notes : "";
      const out = await extractActionItemsFromNotes(notes);
      return { output: { tasks: out.items }, costOre: out.costOre, tokensInput: out.tokensInput, tokensOutput: out.tokensOutput };
    }
    case "helpdesk-draft-reply":
    case "content-pipeline":
    case "brandbook-generator":
    case "ad-creative-generator":
    case "autopilot-engine":
    case "kaptein-tools":
    case "tripletex-sync":
    case "purchase-order-suggest":
    case "fraud-investigate":
    case "connector-restart":
      // Orkestrering-MVP: legg en kommentar på oppgaven om at agenten
      // er queue-et, så kobler vi til faktiske tjenester i påfølgende
      // tasks. Holder runner-kontrakten stabil for client-koden.
      await db.insert(taskComments).values({
        taskId: ctx.taskId,
        authorUserId: "system:pm-agent",
        body: `PM-agent: agent «${slug}» er queue-et med input ${JSON.stringify(input).slice(0, 500)}.`,
        mentions: [],
      });
      return { output: { queued: true, slug, input }, costOre: 0 };
    default:
      throw new Error(`unknown_capability:${slug}`);
  }
}

export async function runAgentTask(req: RunAgentTaskInput): Promise<RunAgentTaskResult> {
  const idempotencyKey = req.idempotencyKey ?? `${req.capabilitySlug}:${req.taskId}`;
  // 1) Sjekk om vi allerede har en suksess-rad — returner den i stedet for å re-kjøre.
  const existing = await db
    .select()
    .from(taskAgentRuns)
    .where(
      and(
        eq(taskAgentRuns.taskId, req.taskId),
        eq(taskAgentRuns.capabilitySlug, req.capabilitySlug),
        eq(taskAgentRuns.idempotencyKey, idempotencyKey),
      ),
    )
    .limit(1);
  if (existing.length && existing[0].status === "success") {
    return {
      runId: existing[0].id,
      status: "skipped_dup",
      output: (existing[0].output as Record<string, unknown>) ?? {},
      costOre: existing[0].costOre ?? 0,
      durationMs: existing[0].durationMs ?? 0,
    };
  }

  // 2) Hent oppgave + tenant.
  const [taskRow] = await db
    .select({ id: tasks.id, tenantId: tasks.tenantId, projectId: tasks.projectId })
    .from(tasks)
    .where(eq(tasks.id, req.taskId))
    .limit(1);
  if (!taskRow) throw new Error("task_not_found");

  // 3) Budsjett-vakt.
  const budget = await checkBudget(taskRow);
  if (!budget.allowed) {
    const [row] = await db
      .insert(taskAgentRuns)
      .values({
        taskId: req.taskId,
        capabilitySlug: req.capabilitySlug,
        status: "failure",
        triggeredByUserId: req.triggeredByUserId ?? null,
        input: req.input ?? {},
        output: { skipped: true, reason: budget.reason },
        errorMessage: budget.reason ?? "budget_exceeded",
        idempotencyKey,
        startedAt: new Date(),
        finishedAt: new Date(),
        durationMs: 0,
        costOre: 0,
      })
      .returning();
    await logAuditSystem({
      actor: req.triggeredByUserId ? `admin:${req.triggeredByUserId}` : "system:pm-agent",
      action: "pm_agent_run",
      entityType: "task",
      entityId: req.taskId,
      details: { tenantId: taskRow.tenantId, runId: row.id, capability: req.capabilitySlug, status: "blocked_budget", reason: budget.reason },
    });
    return { runId: row.id, status: "skipped_budget", output: { reason: budget.reason }, costOre: 0, durationMs: 0, errorMessage: budget.reason };
  }

  // 4) Hent capability-id (best effort — null hvis ikke seedet).
  const [cap] = await db
    .select({ id: agentCapabilities.id })
    .from(agentCapabilities)
    .where(eq(agentCapabilities.slug, req.capabilitySlug))
    .limit(1);

  // 5) Start run-rad.
  const startedAt = new Date();
  const [run] = await db
    .insert(taskAgentRuns)
    .values({
      taskId: req.taskId,
      capabilityId: cap?.id ?? null,
      capabilitySlug: req.capabilitySlug,
      status: "running",
      triggeredByUserId: req.triggeredByUserId ?? null,
      input: req.input ?? {},
      idempotencyKey,
      startedAt,
    })
    .returning();

  // 6) Kjør med timeout + retry.
  const timeoutMs = req.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  try {
    const result = await withTimeoutAndRetry(
      () => dispatchCapability(req.capabilitySlug, req.input ?? {}, { taskId: req.taskId, tenantId: taskRow.tenantId }),
      timeoutMs,
      1,
    );
    const finishedAt = new Date();
    const durationMs = finishedAt.getTime() - startedAt.getTime();
    await db
      .update(taskAgentRuns)
      .set({
        status: "success",
        output: result.output,
        costOre: result.costOre,
        tokensInput: result.tokensInput ?? null,
        tokensOutput: result.tokensOutput ?? null,
        finishedAt,
        durationMs,
      })
      .where(eq(taskAgentRuns.id, run.id));

    await logAuditSystem({
      actor: req.triggeredByUserId ? `admin:${req.triggeredByUserId}` : "system:pm-agent",
      action: "pm_agent_run",
      entityType: "task",
      entityId: req.taskId,
      details: { tenantId: taskRow.tenantId, runId: run.id, capability: req.capabilitySlug, status: "success", costOre: result.costOre, durationMs, budget80: budget.warn80 },
    });

    // Orb-puls — best effort, ikke kritisk.
    try {
      const { createOrbNotification } = await import("../../orb-memory");
      await createOrbNotification(
        "pm-agent",
        "PM-agent fullført",
        `${req.capabilitySlug} ferdig på oppgave ${req.taskId.slice(0, 8)}.`,
        "info",
        { taskId: req.taskId, runId: run.id, capability: req.capabilitySlug, tenantId: taskRow.tenantId },
      );
    } catch {
      // ignored — orb er ikke kritisk for runner-suksess.
    }

    return { runId: run.id, status: "success", output: result.output, costOre: result.costOre, durationMs };
  } catch (err) {
    const finishedAt = new Date();
    const durationMs = finishedAt.getTime() - startedAt.getTime();
    const errorMessage = err instanceof Error ? err.message : String(err);
    await db
      .update(taskAgentRuns)
      .set({
        status: "failure",
        errorMessage,
        finishedAt,
        durationMs,
        costOre: 0,
      })
      .where(eq(taskAgentRuns.id, run.id));

    await logAuditSystem({
      actor: req.triggeredByUserId ? `admin:${req.triggeredByUserId}` : "system:pm-agent",
      action: "pm_agent_run",
      entityType: "task",
      entityId: req.taskId,
      details: { tenantId: taskRow.tenantId, runId: run.id, capability: req.capabilitySlug, status: "failure", error: errorMessage, durationMs },
    });

    // Lag en innboks-oppgave "PM-agent trenger hjelp" så menneskelig
    // intervensjon kan triagere feilen.
    try {
      await db.insert(tasks).values({
        tenantId: taskRow.tenantId,
        ownerUserId: req.triggeredByUserId ?? "system",
        title: `PM-agent trenger hjelp: ${req.capabilitySlug}`,
        description: `Agent-kjøring feilet med: ${errorMessage}`,
        status: "todo",
        kind: "agent",
        sourceKind: "pm_agent_error",
        sourceRef: run.id,
        sourceMeta: { taskId: req.taskId, capability: req.capabilitySlug, error: errorMessage },
        labels: ["pm-agent", "trenger-hjelp"],
      });
    } catch (e) {
      logger.warn(TAG, `Kunne ikke opprette help-task: ${String(e)}`);
    }

    return { runId: run.id, status: "failure", output: {}, errorMessage, costOre: 0, durationMs };
  }
}
