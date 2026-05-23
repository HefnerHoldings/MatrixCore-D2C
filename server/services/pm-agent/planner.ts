// Task #2967 — PM-agent core. LLM-kall (Claude → OpenAI failover via
// callAI) som tar inn åpne oppgaver + tilgjengelige agenter +
// prosjekt-budsjett, og returnerer Eisenhower-prio + forslag til
// agent-tildelinger med dependencies. Strukturert output via Zod-parse.
//
// Krav:
//   * timeout ≤ 30 s, 1 retry
//   * budsjett-vakt: hvis prosjekt-budsjett er overskredet, returner
//     en notice-plan uten å brenne LLM-tokens
//   * skriver audit_logs action='pm_agent_run' med scope=planner

import { z } from "zod";
import { db } from "../../db";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { tasks, projects, agentCapabilities } from "@shared/schema";
import { logger } from "../../logger";
import { logAuditSystem } from "../../audit";

const TAG = "pm-agent/planner";
const PLANNER_TIMEOUT_MS = 30_000;

export const PlannedAssignmentSchema = z.object({
  taskId: z.string(),
  capabilitySlug: z.string(),
  reason: z.string(),
  input: z.record(z.unknown()).optional(),
  dependsOnTaskIds: z.array(z.string()).optional(),
});

export const PlannerOutputSchema = z.object({
  summary: z.string(),
  prioritized: z
    .array(
      z.object({
        taskId: z.string(),
        priority: z.enum(["urgent_important", "urgent", "important", "later"]),
        suggestedOrder: z.number().int().min(0),
      }),
    )
    .default([]),
  assignments: z.array(PlannedAssignmentSchema).default([]),
  notes: z.array(z.string()).default([]),
});

export type PlannerOutput = z.infer<typeof PlannerOutputSchema>;

export interface RunPlannerInput {
  tenantId: string;
  triggeredByUserId: string;
  scope: "all" | "project" | "mine";
  projectId?: string | null;
  userId?: string | null;
}

const SYSTEM_PROMPT = `Du er PM-agenten for en multi-tenant e-handels-plattform.
Du får en liste over åpne oppgaver, tilgjengelige agenter og prosjekt-status.
Returner KUN gyldig JSON som matcher dette skjemaet:
{
  "summary": string (1-2 setninger om ukens fokus, norsk bokmål),
  "prioritized": [{"taskId": string, "priority": "urgent_important"|"urgent"|"important"|"later", "suggestedOrder": int}],
  "assignments": [{"taskId": string, "capabilitySlug": string, "reason": string, "input": object, "dependsOnTaskIds": [string]}],
  "notes": [string]
}
Bruk Eisenhower-matrisen for prioritet. Foreslå agent-tildelinger KUN når en agent fra listen åpenbart kan håndtere hele oppgaven. Norsk bokmål, ingen emojis.`;

function buildUserPrompt(args: {
  openTasks: Array<{ id: string; title: string; description: string | null; dueAt: string | null; kind: string }>;
  capabilities: Array<{ slug: string; name: string; description: string | null; category: string }>;
  scope: string;
  budgetRemaining: number | null;
}): string {
  const lines: string[] = [];
  lines.push(`Scope: ${args.scope}`);
  if (args.budgetRemaining !== null) {
    lines.push(`Gjenstående AI-budsjett: ${args.budgetRemaining} øre.`);
  }
  lines.push(`Antall åpne oppgaver: ${args.openTasks.length}`);
  lines.push(`\nÅpne oppgaver:`);
  for (const t of args.openTasks.slice(0, 50)) {
    lines.push(`- ${t.id}: [${t.kind}] ${t.title}${t.dueAt ? ` (forfall ${t.dueAt})` : ""}${t.description ? ` — ${t.description.slice(0, 200)}` : ""}`);
  }
  lines.push(`\nTilgjengelige agenter:`);
  for (const c of args.capabilities) {
    lines.push(`- ${c.slug} [${c.category}]: ${c.name} — ${c.description ?? ""}`);
  }
  return lines.join("\n");
}

export async function runPlanner(input: RunPlannerInput): Promise<PlannerOutput> {
  // 1) Hent åpne oppgaver i scope.
  const baseWhere = and(
    eq(tasks.tenantId, input.tenantId),
    inArray(tasks.status, ["todo", "in_progress", "blocked"]),
  );
  let whereExpr = baseWhere;
  if (input.scope === "project" && input.projectId) {
    whereExpr = and(baseWhere, eq(tasks.projectId, input.projectId));
  } else if (input.scope === "mine" && input.userId) {
    whereExpr = and(
      baseWhere,
      or(eq(tasks.ownerUserId, input.userId), eq(tasks.assigneeUserId, input.userId)),
    );
  }
  const openTasks = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      description: tasks.description,
      dueAt: tasks.dueAt,
      kind: tasks.kind,
    })
    .from(tasks)
    .where(whereExpr)
    .limit(50);

  // 2) Hent capabilities (system-globale + tenant-spesifikke).
  // Task #3102 — tenant-spesifikk rad skygger global mal (også når den
  // er pauset, dvs. enabled=false). Vi filtrerer derfor på enabled
  // etter dedup, slik at admin-pause faktisk stopper agenten.
  const allCaps = await db
    .select()
    .from(agentCapabilities)
    .where(or(isNull(agentCapabilities.tenantId), eq(agentCapabilities.tenantId, input.tenantId)));
  const capsBySlug = new Map<string, typeof allCaps[number]>();
  for (const c of allCaps) {
    const existing = capsBySlug.get(c.slug);
    if (!existing || (c.tenantId && !existing.tenantId)) capsBySlug.set(c.slug, c);
  }
  const caps = Array.from(capsBySlug.values()).filter((c) => c.enabled);

  // 3) Budsjett-vakt på prosjekt-nivå (hvis scope=project).
  let budgetRemaining: number | null = null;
  if (input.scope === "project" && input.projectId) {
    const [proj] = await db
      .select({ budgetOre: projects.budgetOre })
      .from(projects)
      .where(eq(projects.id, input.projectId))
      .limit(1);
    if (proj?.budgetOre != null) {
      const row = await db.execute(sql`
        SELECT COALESCE(SUM(cost_ore),0)::int AS spent
        FROM task_agent_runs r
        JOIN tasks t ON t.id = r.task_id
        WHERE t.project_id = ${input.projectId} AND r.status = 'success'
      `);
      const spent = Number((row.rows?.[0] as { spent?: number } | undefined)?.spent ?? 0);
      budgetRemaining = proj.budgetOre - spent;
      if (budgetRemaining <= 0) {
        await logAuditSystem({
          actor: `admin:${input.triggeredByUserId}`,
          action: "pm_agent_run",
          entityType: "project",
          entityId: input.projectId,
          details: { tenantId: input.tenantId, scope: "planner", status: "blocked_budget", remaining: budgetRemaining },
        });
        return {
          summary: "Prosjekt-budsjett er oppbrukt — planlegger ikke ny kjøring.",
          prioritized: [],
          assignments: [],
          notes: ["Hev budget_ore på prosjektet for å la PM-agenten planlegge mer."],
        };
      }
    }
  }

  if (openTasks.length === 0) {
    return { summary: "Ingen åpne oppgaver i scope.", prioritized: [], assignments: [], notes: [] };
  }

  // 4) Kjør LLM med timeout + 1 retry.
  const { callAI } = await import("../../ai-provider");
  const userPrompt = buildUserPrompt({
    openTasks: openTasks.map((t) => ({
      ...t,
      dueAt: t.dueAt ? t.dueAt.toISOString().slice(0, 10) : null,
    })),
    capabilities: caps.map((c) => ({ slug: c.slug, name: c.name, description: c.description, category: c.category })),
    scope: input.scope,
    budgetRemaining,
  });

  const callOnce = () =>
    Promise.race([
      callAI({
        model: "claude-3-5-sonnet-20241022",
        maxTokens: 2000,
        messages: [{ role: "user", content: userPrompt }],
        system: `${SYSTEM_PROMPT}\n\nReturner KUN gyldig JSON uten markdown-fences.`,
        temperature: 0.2,
        frontId: null,
      }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("pm_planner_timeout")), PLANNER_TIMEOUT_MS)),
    ]);

  let text = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let attempts = 0;
  let lastErr: unknown;
  for (attempts = 0; attempts < 2; attempts++) {
    try {
      const resp = await callOnce();
      text = resp.text;
      inputTokens = resp.inputTokens;
      outputTokens = resp.outputTokens;
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (!/timeout|overload|rate|429|5\d{2}|ECONN/i.test(msg)) break;
    }
  }
  if (lastErr) {
    logger.warn(TAG, `LLM-kall feilet etter ${attempts} forsøk: ${String(lastErr)}`);
    await logAuditSystem({
      actor: `admin:${input.triggeredByUserId}`,
      action: "pm_agent_run",
      entityType: "project",
      entityId: input.projectId ?? "scope:" + input.scope,
      details: { tenantId: input.tenantId, scope: "planner", status: "failure", error: String(lastErr) },
    });
    return {
      summary: "PM-agent kunne ikke nå LLM — prøv igjen om litt.",
      prioritized: [],
      assignments: [],
      notes: [String(lastErr)],
    };
  }

  // 5) Parse JSON.
  let parsed: PlannerOutput;
  try {
    const trimmed = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const json = JSON.parse(trimmed);
    parsed = PlannerOutputSchema.parse(json);
  } catch (err) {
    logger.warn(TAG, `Parse feilet: ${String(err)} — rå: ${text.slice(0, 200)}`);
    parsed = {
      summary: "PM-agent leverte ugyldig JSON — ingen handlinger utført.",
      prioritized: [],
      assignments: [],
      notes: [String(err)],
    };
  }

  // 6) Audit-logg.
  await logAuditSystem({
    actor: `admin:${input.triggeredByUserId}`,
    action: "pm_agent_run",
    entityType: "project",
    entityId: input.projectId ?? "scope:" + input.scope,
    details: {
      tenantId: input.tenantId,
      scope: "planner",
      status: "success",
      openTaskCount: openTasks.length,
      assignmentCount: parsed.assignments.length,
      inputTokens,
      outputTokens,
    },
  });

  return parsed;
}
