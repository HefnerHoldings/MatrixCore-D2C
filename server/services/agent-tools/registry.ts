// Task #3016 — Sentralt tool-registry som deles av AI-agentene
// (Kaptein, Orb, helpdesk-agent osv). Hvert verktøy har Zod-input,
// autorisasjons-sjekk og audit-logging. Destruktive verktøy markeres
// `destructive: true` → caller-laget legger dem i HITL-kø istedenfor
// å eksekvere direkte.
import { z } from "zod";
import { logger } from "../../logger";
import { logAuditSystem } from "../../audit";

const TAG = "AgentToolRegistry";

export interface AgentToolContext {
  tenantId: string;
  ticketId?: string | null;
  customerId?: string | null;
  agentKind: "helpdesk_agent" | "kaptein" | "orb" | "pm_agent";
  // Front- og språk-scope brukes til å begrense KB-treff (cross-front
  // KB-svar er en korrekthets-feil per #3016).
  frontId?: string | null;
  language?: string | null;
  // Hvis caller har en innlogget bruker, brukes denne som actor i
  // audit-loggen. Ellers actor = "ai:<agentKind>".
  actorUserId?: string | null;
}

export interface AgentToolResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
  // Hvis verktøyet bestemmer seg for å kreve HITL selv om det ikke
  // var markert destructive (f.eks. refund > grense), returneres dette.
  requiresHitl?: boolean;
  hitlReason?: string;
}

export interface AgentToolDefinition<I = unknown, O = unknown> {
  key: string;
  description: string;
  // JSON-vennlig kort beskrivelse til LLM-prompt (ingen multiline).
  llmHint: string;
  // Markeres true når verktøyet endrer data hos kunden/regnskap/lager.
  // Caller-laget MÅ legge disse i HITL-kø istedenfor å kalle execute().
  destructive: boolean;
  inputSchema: z.ZodType<I>;
  // Returnerer kort tekst som vises i HITL-køen som "preview".
  preview(input: I, ctx: AgentToolContext): string;
  // Autorisasjons-sjekk. Skal nekte hvis tenant/agent-kind/grenser
  // ikke har lov. Kjøres FØR execute (også før HITL-køing).
  authorize(input: I, ctx: AgentToolContext): Promise<AgentToolResult<null>>;
  execute(input: I, ctx: AgentToolContext): Promise<AgentToolResult<O>>;
}

const REGISTRY = new Map<string, AgentToolDefinition<any, any>>();

export function registerAgentTool<I, O>(tool: AgentToolDefinition<I, O>): void {
  if (REGISTRY.has(tool.key)) {
    logger.warn(TAG, "Tool already registered, overwriting", { key: tool.key });
  }
  REGISTRY.set(tool.key, tool as AgentToolDefinition<any, any>);
}

export function getAgentTool(key: string): AgentToolDefinition | null {
  return REGISTRY.get(key) ?? null;
}

export function listAgentTools(): AgentToolDefinition[] {
  return Array.from(REGISTRY.values());
}

// Bygger LLM-vennlig katalog (key, description, schema) som kan
// klippes inn i en system-prompt.
export function describeToolsForLlm(): Array<{ key: string; description: string; destructive: boolean; input: unknown }> {
  return listAgentTools().map((t) => ({
    key: t.key,
    description: t.llmHint,
    destructive: t.destructive,
    // Kort JSON-skjema-snutt — Zod har ikke innebygd serializer her, så
    // vi nøyer oss med å eksponere shape-key-navnene.
    input: zodShapeKeys(t.inputSchema),
  }));
}

function zodShapeKeys(schema: z.ZodType<unknown>): string[] {
  const s = schema as unknown as { _def?: { shape?: () => Record<string, unknown> } };
  try {
    const shape = s._def?.shape?.();
    return shape ? Object.keys(shape) : [];
  } catch {
    return [];
  }
}

// Kjør et verktøy med full guard-kjede: validate → authorize → execute
// → audit. Caller (agent-runner) håndterer HITL-køing for destruktive
// verktøy *før* denne kalles.
export async function invokeAgentTool(
  key: string,
  rawInput: unknown,
  ctx: AgentToolContext,
): Promise<AgentToolResult> {
  const tool = REGISTRY.get(key);
  if (!tool) {
    return { ok: false, error: `Ukjent verktøy: ${key}` };
  }
  const parsed = tool.inputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: `Ugyldig input: ${parsed.error.message}` };
  }
  const authz = await tool.authorize(parsed.data, ctx);
  if (!authz.ok) {
    return { ok: false, error: authz.error ?? "Ikke autorisert" };
  }
  try {
    const result = await tool.execute(parsed.data, ctx);
    await logAuditSystem({
      actor: ctx.actorUserId ?? `ai:${ctx.agentKind}`,
      action: `agent_tool.${key}`,
      entityType: "helpdesk_ticket",
      entityId: ctx.ticketId ?? null,
      details: {
        tenantId: ctx.tenantId,
        tool: key,
        input: parsed.data,
        ok: result.ok,
        error: result.error ?? null,
        agentKind: ctx.agentKind,
      },
    }).catch((err) => logger.warn(TAG, "audit log failed", { error: String(err) }));
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "Tool execution failed", { tool: key, error: msg });
    return { ok: false, error: msg };
  }
}
