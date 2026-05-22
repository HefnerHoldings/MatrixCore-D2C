// Task #3016 — Helpdesk AI-agent runner.
//
// Lyttes på `helpdeskEventBus` for `ticket.message` (kundens melding) og
// `ticket.created`. Bestemmer om AI-agenten skal:
//   - svare direkte (lav-risiko + KB-treff + ikke-frustrert kunde)
//   - kjøre et ikke-destruktivt verktøy
//   - legge et destruktivt verktøy i HITL-kø
//   - eskalere til menneske
//
// Bak feature-toggle `helpdesk_agent` (scope=platform), default off.
// Sikkerhets-rekkefølge: feature-flag → safe-mode → sentiment-gate
// → tool-loop → audit/run-record.
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import {
  helpdeskTickets, helpdeskTicketMessages,
  helpdeskAgentRuns, helpdeskAgentActionsPending,
} from "@shared/schema";
import { runTemplate } from "../ai-prompts-store";
import { recordKbGap } from "./kb";
import { evaluateToggle } from "../feature-toggles";
import { helpdeskEventBus, type HelpdeskEvent } from "./helpdesk-event-bus";
import { classifySentiment } from "./sentiment-gate";
import { appendMessage } from "./ticket-store";
import {
  getAgentTool, invokeAgentTool, describeToolsForLlm,
  type AgentToolContext,
} from "../agent-tools/registry";
// Side-effect import sikrer at verktøyene er registrert.
import "../agent-tools/helpdesk-tools";

const TAG = "HelpdeskAgentRunner";
const MAX_TOOL_STEPS = 4;
const SAFE_MODE_ENV = "HELPDESK_AGENT_SAFE_MODE";

interface PlannedToolCall {
  tool: string;
  input: Record<string, unknown>;
  reason: string;
}

interface AgentDecision {
  action: "reply" | "use_tool" | "escalate";
  reply?: string;
  tool?: PlannedToolCall;
  intent?: string;
  confidence?: number;
}

let started = false;
export function startHelpdeskAgentRunner(): void {
  if (started) return;
  started = true;
  helpdeskEventBus.subscribe((evt) => {
    if (evt.kind !== "ticket.message" && evt.kind !== "ticket.created") return;
    const authorKind = (evt.payload as Record<string, unknown> | undefined)?.authorKind;
    const isInternal = (evt.payload as Record<string, unknown> | undefined)?.isInternalNote;
    // Kun reager på kunde-meldinger, ikke agent/system/orb og ikke interne notater.
    if (evt.kind === "ticket.message" && (authorKind !== "customer" || isInternal)) return;
    // Fire-and-forget — runneren håndterer egen logging og audit.
    void handleTicketEvent(evt).catch((err) => {
      logger.error(TAG, "Unhandled runner error", { ticketId: evt.ticketId, error: String(err) });
    });
  });
  logger.info(TAG, "Helpdesk-agent runner abonnerer på helpdeskEventBus");
}

async function handleTicketEvent(evt: HelpdeskEvent): Promise<void> {
  if (!evt.ticketId) return;
  const enabled = await isEnabledForTenant(evt.tenantId);
  if (!enabled) return;
  await runAgentForTicket({ tenantId: evt.tenantId, ticketId: evt.ticketId });
}

export async function isEnabledForTenant(tenantId: string): Promise<boolean> {
  try {
    const res = await evaluateToggle("platform", null, "helpdesk_agent", {
      tenantId,
    } as never);
    return res.enabled === true;
  } catch {
    return false;
  }
}

function isSafeMode(): boolean {
  return process.env[SAFE_MODE_ENV] === "true";
}

export interface AgentRunSummary {
  runId: string;
  decision: string;
  reply?: string;
  tool?: string;
  hitl?: boolean;
  escalated?: boolean;
  costOre: number;
  latencyMs: number;
}

export async function runAgentForTicket(args: {
  tenantId: string;
  ticketId: string;
  forceManual?: boolean;
}): Promise<AgentRunSummary | null> {
  const startedAt = Date.now();
  const [ticket] = await db.select().from(helpdeskTickets).where(and(
    eq(helpdeskTickets.tenantId, args.tenantId),
    eq(helpdeskTickets.id, args.ticketId),
  )).limit(1);
  if (!ticket) return null;

  // Hent siste meldinger som agenten skal vurdere.
  const messages = await db.select().from(helpdeskTicketMessages)
    .where(and(
      eq(helpdeskTicketMessages.tenantId, args.tenantId),
      eq(helpdeskTicketMessages.ticketId, args.ticketId),
    ))
    .orderBy(desc(helpdeskTicketMessages.sentAt))
    .limit(10);
  const lastCustomerMsg = messages.find((m) => m.authorKind === "customer" && !m.isInternalNote);
  if (!lastCustomerMsg) {
    return recordSkipped(args, "ingen kunde-melding", startedAt);
  }

  // 1. Sentiment-gate
  const sentiment = await classifySentiment({
    text: lastCustomerMsg.bodyText ?? "",
    frontId: ticket.frontId ?? null,
  });
  if (sentiment.routeToHuman) {
    return await escalateAndRecord(args, ticket.frontId, {
      reason: `Sentiment-gate: ${sentiment.reason}`,
      sentiment,
      startedAt,
    });
  }

  // 2. Bygg LLM-prompt med tool-katalog + kontekst.
  const toolCatalog = describeToolsForLlm();
  const transcript = messages.slice().reverse().map((m) =>
    `[${m.authorKind}] ${m.bodyText ?? ""}`
  ).join("\n");

  let costOre = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  const toolsInvoked: Array<{ tool: string; ok: boolean; hitl?: boolean; error?: string | null; data?: unknown }> = [];
  const pendingActionIds: string[] = [];
  // KB-artikkel-tekst akkumuleres på tvers av tool-stegene så LLM
  // faktisk får sett innholdet (ikke bare "hits:N"). Uten dette ville
  // agenten "vite" at det finnes treff men ikke kunne svare fra dem.
  let kbContextAccumulated = "";
  let kbHits = 0;
  let lastDecision: AgentDecision | null = null;
  let finalReply: string | null = null;
  let escalated = false;
  let queuedHitl = false;

  for (let step = 0; step < MAX_TOOL_STEPS; step++) {
    let llmRes;
    try {
      llmRes = await runTemplate({
        key: "helpdesk_agent_decide",
        expectJson: true,
        frontId: ticket.frontId ?? null,
        variables: {
          subject: ticket.subject ?? "",
          channel: ticket.channel ?? "",
          customerContext: JSON.stringify({
            email: ticket.contactEmail,
            name: ticket.contactName,
          }),
          transcript,
          toolCatalog: JSON.stringify(toolCatalog),
          previousToolResults: JSON.stringify(toolsInvoked.slice(-3)),
          kbContext: kbContextAccumulated || "(ingen KB-treff ennå — vurder å kalle searchKnowledgeBase først)",
          step: String(step + 1),
        },
      });
    } catch (err) {
      logger.warn(TAG, "LLM call failed", { error: String(err) });
      break;
    }
    inputTokens += llmRes.inputTokens;
    outputTokens += llmRes.outputTokens;
    costOre += llmRes.costOre;

    const parsed = (llmRes.parsed ?? {}) as Partial<AgentDecision> & { reply?: string };
    lastDecision = parsed as AgentDecision;

    if (parsed.action === "escalate") {
      escalated = true;
      break;
    }
    if (parsed.action === "reply" && typeof parsed.reply === "string" && parsed.reply.trim()) {
      finalReply = parsed.reply.trim();
      break;
    }
    if (parsed.action === "use_tool" && parsed.tool) {
      const planned = parsed.tool;
      const def = getAgentTool(planned.tool);
      if (!def) {
        toolsInvoked.push({ tool: planned.tool, ok: false, error: "ukjent verktøy" });
        continue;
      }
      const safeMode = isSafeMode();
      const requireHitl = def.destructive || safeMode;
      const ctx: AgentToolContext = {
        tenantId: args.tenantId,
        ticketId: args.ticketId,
        customerId: ticket.customerId ?? null,
        agentKind: "helpdesk_agent",
        frontId: (ticket as { frontId?: string | null }).frontId ?? null,
        language: (ticket as { language?: string | null }).language ?? null,
      };

      if (requireHitl) {
        // Valider input + autoriser før HITL, så reviewer slipper å se
        // åpenbart ugyldige forslag.
        const parsedInput = def.inputSchema.safeParse(planned.input);
        if (!parsedInput.success) {
          toolsInvoked.push({ tool: planned.tool, ok: false, error: parsedInput.error.message });
          continue;
        }
        const authz = await def.authorize(parsedInput.data, ctx);
        if (!authz.ok) {
          toolsInvoked.push({ tool: planned.tool, ok: false, error: authz.error });
          continue;
        }
        const [pendingRow] = await db.insert(helpdeskAgentActionsPending).values({
          tenantId: args.tenantId,
          ticketId: args.ticketId,
          tool: planned.tool,
          reason: planned.reason ?? null,
          input: parsedInput.data as never,
          preview: def.preview(parsedInput.data, ctx),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        } as never).returning({ id: helpdeskAgentActionsPending.id });
        if (pendingRow?.id) pendingActionIds.push(pendingRow.id);
        queuedHitl = true;
        toolsInvoked.push({ tool: planned.tool, ok: true, hitl: true });
        // Internt notat så menneskelig agent ser hva som venter.
        await appendMessage({
          tenantId: args.tenantId,
          ticketId: args.ticketId,
          authorKind: "system",
          bodyText: `AI-forslag i HITL-kø: ${def.preview(parsedInput.data, ctx)} (årsak: ${planned.reason ?? "ikke oppgitt"})`,
          isInternalNote: true,
        }).catch(() => {});
        break;
      }

      const result = await invokeAgentTool(planned.tool, planned.input, ctx);
      toolsInvoked.push({ tool: planned.tool, ok: result.ok, error: result.error ?? null, data: result.data });
      if (planned.tool === "searchKnowledgeBase" && result.ok) {
        const d = result.data as { hits?: number; context?: string } | undefined;
        const stepHits = d?.hits ?? 0;
        kbHits += stepHits;
        // Forsterk konteksten LLM får på neste steg med faktisk
        // KB-tekst — uten dette grunnlegger ikke svaret seg på KB.
        if (d?.context) {
          kbContextAccumulated = kbContextAccumulated
            ? `${kbContextAccumulated}\n---\n${d.context}`
            : d.context;
        }
        // Task #3071 — loggfør at agenten faktisk søkte uten å finne
        // brukbare treff. Helperen er throttlet per (tenant, query),
        // så gjentatte kall i samme run/loop teller bare én gang.
        if (stepHits === 0) {
          const q = String((planned.input as { query?: unknown })?.query ?? "").trim();
          if (q) {
            await recordKbGap(args.tenantId, q, lastDecision?.intent ?? null, {
              ticketId: args.ticketId,
            }).catch((err) => logger.warn(TAG, "recordKbGap failed", { error: String(err) }));
          }
        }
      }
      // Hvis verktøyet kom tilbake med requiresHitl, kø-legg på neste runde.
      if (result.requiresHitl) {
        const [pendingRow] = await db.insert(helpdeskAgentActionsPending).values({
          tenantId: args.tenantId,
          ticketId: args.ticketId,
          tool: planned.tool,
          reason: result.hitlReason ?? planned.reason ?? null,
          input: planned.input as never,
          preview: def.preview(planned.input as never, ctx),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        } as never).returning({ id: helpdeskAgentActionsPending.id });
        if (pendingRow?.id) pendingActionIds.push(pendingRow.id);
        queuedHitl = true;
        break;
      }
      // Fortsett loopen så LLM kan reagere på tool-resultatet.
      continue;
    }
    // Ingen gyldig action — eskalér.
    escalated = true;
    break;
  }

  // Hvis vi fant et svar, send det til kunden via riktig kanal.
  // Uten faktisk channel-dispatch ville e-post-/DM-kunder aldri sett
  // svaret — `replied`/deflection-tellingen må derfor reflektere om
  // utgående leveranse faktisk gikk gjennom.
  let dispatchOk = true;
  if (finalReply && !escalated && !queuedHitl) {
    const ch = (ticket as { channel?: string }).channel ?? "web_chat";
    let dispatch: { ok: boolean; externalMessageId?: string | null; error?: string | null } | null = null;
    try {
      if (ch === "email" && (ticket as { contactEmail?: string | null }).contactEmail) {
        const { sendEmailReply } = await import("./email-adapter");
        const inboundIds = messages
          .filter((m) => m.channelMessageId)
          .map((m) => m.channelMessageId as string);
        const lastInbound = [...messages]
          .reverse()
          .find((m) => m.authorKind === "customer" && m.channelMessageId)?.channelMessageId
          ?? (ticket as { channelExternalId?: string | null }).channelExternalId
          ?? null;
        dispatch = await sendEmailReply({
          tenantId: args.tenantId,
          ticketId: args.ticketId,
          toEmail: (ticket as { contactEmail: string }).contactEmail,
          toName: (ticket as { contactName?: string | null }).contactName ?? null,
          subject: (ticket as { subject: string }).subject,
          bodyText: finalReply,
          inReplyTo: lastInbound,
          references: inboundIds,
        });
      } else if (ch === "instagram_dm" || ch === "facebook_dm" || ch === "tiktok_dm") {
        const meta = (ticket as { metadata?: { externalAccountId?: string } | null }).metadata ?? null;
        const conv = (ticket as { channelExternalId?: string | null }).channelExternalId;
        if (meta?.externalAccountId && conv) {
          const { sendSocialDmReply } = await import("./social-dm-adapter");
          dispatch = await sendSocialDmReply({
            tenantId: args.tenantId,
            provider: ch as "instagram_dm" | "facebook_dm" | "tiktok_dm",
            externalAccountId: meta.externalAccountId,
            conversationId: conv,
            bodyText: finalReply,
          });
        } else {
          dispatch = { ok: false, error: "missing_routing_metadata" };
        }
      }
      // web_chat / orb / annet: ingen ekstern dispatch — appendMessage
      // gjør at widget plukker meldingen opp via realtime-buss.
    } catch (err) {
      dispatch = { ok: false, error: String(err instanceof Error ? err.message : err) };
    }
    if (dispatch && !dispatch.ok) {
      dispatchOk = false;
      logger.warn(TAG, "AI-reply dispatch feilet", { ticketId: args.ticketId, channel: ch, error: dispatch.error });
    }
    await appendMessage({
      tenantId: args.tenantId,
      ticketId: args.ticketId,
      authorKind: "orb",
      bodyText: finalReply,
      channelMessageId: dispatch?.externalMessageId ?? null,
      orbMeta: { source: "helpdesk_agent", confidence: lastDecision?.confidence ?? null },
      dispatchMeta: dispatch ? { ok: dispatch.ok, externalMessageId: dispatch.externalMessageId ?? null, error: dispatch.error ?? null } : null,
    } as never).catch((err) => logger.warn(TAG, "send reply failed", { error: String(err) }));
    if (!dispatchOk) {
      // Dispatch feilet ⇒ ikke regn som deflection; eskalér.
      escalated = true;
      finalReply = null;
    }
  }

  // Beslutnings-taksonomi:
  //   - `replied` = AI sendte et faktisk svar til kunden (deflection)
  //   - `hitl_pending` = destruktiv handling venter på menneske
  //   - `tool_only` = verktøy kjørte men ingen kunde-svar gikk ut
  //     (typisk dødt løp i tool-loopen) — eskaleres
  //   - `escalated` = eksplisitt eller implisitt overlevering
  // Deflection-rate skal KUN telle saker hvor kunden faktisk fikk et
  // svar uten menneske — ellers korrumperer vi driftsmetrikkene.
  let decision: string;
  if (queuedHitl) decision = "hitl_pending";
  else if (escalated) decision = "escalated";
  else if (finalReply) decision = "replied";
  else if (toolsInvoked.some((t) => t.ok)) {
    decision = "tool_only";
    escalated = true; // ingen reply ⇒ overlevér til menneske
  } else decision = "escalated";
  const deflected = decision === "replied";

  const [run] = await db.insert(helpdeskAgentRuns).values({
    tenantId: args.tenantId,
    ticketId: args.ticketId,
    decision,
    intent: lastDecision?.intent ?? null,
    confidence: lastDecision?.confidence ?? null,
    sentimentBucket: sentiment.bucket,
    toolsInvoked: toolsInvoked as never,
    kbHits,
    inputTokens,
    outputTokens,
    costOre,
    latencyMs: Date.now() - startedAt,
    deflected,
  }).returning();

  // Koble pending HITL-rader til denne run-id-en for full traceability.
  if (pendingActionIds.length > 0 && run?.id) {
    await db.update(helpdeskAgentActionsPending)
      .set({ runId: run.id } as never)
      .where(sql`${helpdeskAgentActionsPending.id} = ANY(${pendingActionIds})`)
      .catch(() => {});
  }

  // Begge terminal-tilstander uten kunde-svar må fysisk overleveres til
  // menneske via escalateToHuman — ellers sitter ticket-en i limbo.
  if (decision === "escalated" || decision === "tool_only") {
    await invokeAgentTool("escalateToHuman", {
      reason: decision === "tool_only"
        ? "Verktøy kjørte men agenten produserte ikke kunde-svar"
        : "Agent kunne ikke fullføre saken automatisk",
    }, {
      tenantId: args.tenantId, ticketId: args.ticketId, agentKind: "helpdesk_agent",
    }).catch(() => {});
  }

  return {
    runId: run.id,
    decision,
    reply: finalReply ?? undefined,
    hitl: queuedHitl || undefined,
    escalated: escalated || undefined,
    costOre,
    latencyMs: Date.now() - startedAt,
  };
}

async function recordSkipped(args: { tenantId: string; ticketId: string }, reason: string, startedAt: number): Promise<AgentRunSummary> {
  const [run] = await db.insert(helpdeskAgentRuns).values({
    tenantId: args.tenantId,
    ticketId: args.ticketId,
    decision: "skipped",
    errorMessage: reason,
    latencyMs: Date.now() - startedAt,
  }).returning();
  return { runId: run.id, decision: "skipped", costOre: 0, latencyMs: Date.now() - startedAt };
}

async function escalateAndRecord(
  args: { tenantId: string; ticketId: string },
  frontId: string | null,
  meta: { reason: string; sentiment: { bucket: string; score: number }; startedAt: number },
): Promise<AgentRunSummary> {
  await invokeAgentTool("escalateToHuman", {
    reason: meta.reason,
    suggestedPriority: meta.sentiment.score >= 0.9 ? "urgent" : "high",
  }, {
    tenantId: args.tenantId, ticketId: args.ticketId, agentKind: "helpdesk_agent",
  }).catch(() => {});
  const [run] = await db.insert(helpdeskAgentRuns).values({
    tenantId: args.tenantId,
    ticketId: args.ticketId,
    decision: "escalated",
    sentimentBucket: meta.sentiment.bucket,
    errorMessage: meta.reason,
    latencyMs: Date.now() - meta.startedAt,
  }).returning();
  return { runId: run.id, decision: "escalated", escalated: true, costOre: 0, latencyMs: Date.now() - meta.startedAt };
}

// ---------------------------------------------------------------------
// HITL execution: kalles fra HTTP-route når reviewer godkjenner.
// ---------------------------------------------------------------------
export async function executePendingAction(args: {
  tenantId: string;
  pendingId: string;
  reviewerUserId: string;
  decision: "approve" | "reject";
  comment?: string;
}): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  const [pending] = await db.select().from(helpdeskAgentActionsPending).where(and(
    eq(helpdeskAgentActionsPending.tenantId, args.tenantId),
    eq(helpdeskAgentActionsPending.id, args.pendingId),
  )).limit(1);
  if (!pending) return { ok: false, error: "Ikke funnet" };
  if (pending.status !== "pending") return { ok: false, error: `Allerede ${pending.status}` };

  if (args.decision === "reject") {
    await db.update(helpdeskAgentActionsPending).set({
      status: "rejected",
      reviewedBy: args.reviewerUserId,
      reviewedAt: new Date(),
      reviewerComment: args.comment ?? null,
    } as never).where(eq(helpdeskAgentActionsPending.id, pending.id));
    // Avvist → eskalér til menneske.
    await invokeAgentTool("escalateToHuman", {
      reason: `Reviewer avviste AI-forslag: ${args.comment ?? "ingen kommentar"}`,
    }, {
      tenantId: args.tenantId, ticketId: pending.ticketId,
      agentKind: "helpdesk_agent", actorUserId: args.reviewerUserId,
    }).catch(() => {});
    return { ok: true };
  }

  // Approve → eksekvér verktøyet.
  const result = await invokeAgentTool(pending.tool, pending.input, {
    tenantId: args.tenantId,
    ticketId: pending.ticketId,
    agentKind: "helpdesk_agent",
    actorUserId: args.reviewerUserId,
  });
  await db.update(helpdeskAgentActionsPending).set({
    status: result.ok ? "executed" : "rejected",
    reviewedBy: args.reviewerUserId,
    reviewedAt: new Date(),
    reviewerComment: args.comment ?? null,
    executionResult: result as never,
  } as never).where(eq(helpdeskAgentActionsPending.id, pending.id));

  // Task #3016: "godkjent → kjør verktøy + lukk ticket". Når verktøyet
  // gikk gjennom skal saken markeres løst og et internt notat
  // dokumentere hva som skjedde. Hvis verktøyet feilet, eskalér til
  // menneskelig agent slik at ticket-en ikke blir liggende.
  if (result.ok) {
    await db.update(helpdeskTickets).set({
      status: "solved" as never,
      resolvedAt: new Date(),
    } as never).where(and(
      eq(helpdeskTickets.tenantId, args.tenantId),
      eq(helpdeskTickets.id, pending.ticketId),
    )).catch((err) => logger.warn(TAG, "ticket close failed", { error: String(err) }));
    await appendMessage({
      tenantId: args.tenantId,
      ticketId: pending.ticketId,
      authorKind: "system",
      bodyText: `Reviewer godkjente AI-handling «${pending.tool}» — saken er løst.${args.comment ? ` Kommentar: ${args.comment}` : ""}`,
      isInternalNote: true,
    }).catch(() => {});
  } else {
    await invokeAgentTool("escalateToHuman", {
      reason: `HITL-eksekvering feilet: ${result.error ?? "ukjent feil"}`,
    }, {
      tenantId: args.tenantId, ticketId: pending.ticketId,
      agentKind: "helpdesk_agent", actorUserId: args.reviewerUserId,
    }).catch(() => {});
  }
  return { ok: result.ok, result: result.data, error: result.error };
}

// Bakgrunns-pruning av utløpte HITL-handlinger (auto-rejected etter 24 t).
export async function expirePendingActions(): Promise<number> {
  const r = await db.execute(sql`
    UPDATE helpdesk_agent_actions_pending
    SET status = 'expired'
    WHERE status = 'pending' AND expires_at < NOW()
  `);
  const count = (r as unknown as { rowCount?: number }).rowCount ?? 0;
  if (count > 0) logger.info(TAG, `Utløpte ${count} HITL-handlinger`);
  return count;
}
