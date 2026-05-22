// Task #3024 — Per-tenant kost-per-ticket budsjett for AI-helpdesk-agenten.
// Lett wrapper rundt `helpdesk_agent_budgets`-tabellen med default-verdier
// så GET alltid returnerer en gyldig konfig (selv før noen har lagret).
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { helpdeskAgentBudgets, type HelpdeskAgentBudget } from "@shared/schema";

export interface AgentBudgetConfig {
  enabled: boolean;
  costPerTicketThresholdOre: number;
  windowDays: number;
  minTicketsForAlert: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

const DEFAULTS: Omit<AgentBudgetConfig, "updatedBy" | "updatedAt"> = {
  enabled: true,
  costPerTicketThresholdOre: 500, // 5 kr / ticket
  windowDays: 7,
  minTicketsForAlert: 20,
};

function toConfig(row: HelpdeskAgentBudget): AgentBudgetConfig {
  return {
    enabled: row.enabled,
    costPerTicketThresholdOre: row.costPerTicketThresholdOre,
    windowDays: row.windowDays,
    minTicketsForAlert: row.minTicketsForAlert,
    updatedBy: row.updatedBy ?? null,
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
  };
}

export async function getAgentBudget(tenantId: string): Promise<AgentBudgetConfig> {
  const [row] = await db.select().from(helpdeskAgentBudgets)
    .where(eq(helpdeskAgentBudgets.tenantId, tenantId)).limit(1);
  if (!row) return { ...DEFAULTS, updatedBy: null, updatedAt: null };
  return toConfig(row);
}

export async function setAgentBudget(args: {
  tenantId: string;
  enabled?: boolean;
  costPerTicketThresholdOre?: number;
  windowDays?: number;
  minTicketsForAlert?: number;
  updatedBy?: string | null;
}): Promise<AgentBudgetConfig> {
  const current = await getAgentBudget(args.tenantId);
  const next = {
    tenantId: args.tenantId,
    enabled: args.enabled ?? current.enabled,
    costPerTicketThresholdOre: Math.max(
      0,
      Math.floor(args.costPerTicketThresholdOre ?? current.costPerTicketThresholdOre),
    ),
    windowDays: Math.max(1, Math.min(90, Math.floor(args.windowDays ?? current.windowDays))),
    minTicketsForAlert: Math.max(
      1,
      Math.floor(args.minTicketsForAlert ?? current.minTicketsForAlert),
    ),
    updatedBy: args.updatedBy ?? current.updatedBy ?? null,
    updatedAt: new Date(),
  };
  await db.insert(helpdeskAgentBudgets).values(next)
    .onConflictDoUpdate({
      target: helpdeskAgentBudgets.tenantId,
      set: {
        enabled: next.enabled,
        costPerTicketThresholdOre: next.costPerTicketThresholdOre,
        windowDays: next.windowDays,
        minTicketsForAlert: next.minTicketsForAlert,
        updatedBy: next.updatedBy,
        updatedAt: next.updatedAt,
      },
    });
  return getAgentBudget(args.tenantId);
}

export async function listAgentBudgets(): Promise<Array<{ tenantId: string } & AgentBudgetConfig>> {
  const rows = await db.select().from(helpdeskAgentBudgets);
  return rows.map((r) => ({ tenantId: r.tenantId, ...toConfig(r) }));
}
