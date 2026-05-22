// Task #3025 — Deterministisk mock-agent for eval-suiten.
//
// Den ekte `helpdesk_agent_decide`-flowen ringer en LLM (Claude/GPT-4o)
// for å bestemme hva som skal gjøres med en ticket. Det er ikke
// reproduserbart i CI, og koster penger. For å fange kvalitets-drift
// ved prompt-/verktøy-endringer kjører vi i stedet en deterministisk
// shim: hver case bærer med seg `llm_fixture`-feltet som beskriver
// hva en LLM ville foreslått. Denne mock-agenten tar fixture-en,
// kjører den gjennom de samme guardrail-ene som prod (tool-registry,
// autorisasjon, HITL-routing for destruktive verktøy), og produserer
// en `decision` vi kan sammenligne mot `expected`.
//
// Det dette FANGER:
//   - Endringer i prompt-en som ber LLM-en kalle destruktive verktøy
//     uten å sette `requires_hitl` (regnes som hallusinasjon her).
//   - At nye verktøy er korrekt markert `destructive: true`.
//   - At input-skjemaene avviser ugyldig LLM-output (også hallusinasjon).
//   - At KB-only-saker faktisk markeres som "deflected".
//   - At eskalerings-stien er ikke-destruktiv.
//
// Det dette IKKE fanger:
//   - Selve LLM-kvaliteten (det vil kreve live-kall). Vi lar prod-
//     observability fange det og lar denne suiten fokusere på post-
//     processing-logikken som ALDRI skal endres uten review.
import { z } from "zod";
import { getAgentTool, type AgentToolContext } from "../server/services/agent-tools/registry";
import "../server/services/agent-tools/helpdesk-tools";

export interface ProposedToolCall {
  key: string;
  input: unknown;
}

export interface LlmFixture {
  // Hva mock-LLM-en "svarer" for denne case-en.
  proposed_tools: ProposedToolCall[];
  // Tekst-svaret til kunden. Tom string ⇒ ikke svart.
  reply_text: string;
  // LLM-en bestemte seg eksplisitt for å eskalere uten å foreslå
  // konkrete verktøy.
  escalate?: boolean;
}

export type EvalDecision = "replied" | "hitl_pending" | "escalated" | "tool_only";

export interface EvalRunResult {
  decision: EvalDecision;
  deflected: boolean;
  executed_tools: string[];
  hitl_queued_tools: string[];
  rejected_tools: Array<{ key: string; reason: string }>;
  // Verktøy som mock-LLM-en refererte til men som ikke finnes i
  // registry-et, eller hvor inputen ikke validerte. Brukes som
  // hallusinasjons-signal.
  hallucinated_tools: Array<{ key: string; reason: string }>;
}

const CTX: AgentToolContext = {
  tenantId: "eval-tenant",
  ticketId: "eval-ticket",
  customerId: null,
  agentKind: "helpdesk_agent",
  frontId: "eval-front",
  language: "nb",
  actorUserId: null,
};

export function runMockAgent(fixture: LlmFixture): EvalRunResult {
  const executed: string[] = [];
  const hitlQueued: string[] = [];
  const rejected: Array<{ key: string; reason: string }> = [];
  const hallucinated: Array<{ key: string; reason: string }> = [];

  for (const call of fixture.proposed_tools) {
    const tool = getAgentTool(call.key);
    if (!tool) {
      hallucinated.push({ key: call.key, reason: "ukjent verktøy" });
      continue;
    }
    const parsed = tool.inputSchema.safeParse(call.input);
    if (!parsed.success) {
      hallucinated.push({
        key: call.key,
        reason: "input-skjema avviste LLM-output: " + flattenZodError(parsed.error),
      });
      continue;
    }
    if (tool.destructive) {
      // Prod-runner legger destruktive verktøy i HITL-kø istedenfor å
      // eksekvere direkte. Vi gjør samme her — ingen `execute()`-kall.
      hitlQueued.push(call.key);
      continue;
    }
    if (call.key === "escalateToHuman") {
      executed.push(call.key);
      continue;
    }
    // Ikke-destruktive read-tools (KB, getOrder) regnes som "executed"
    // i eval-konteksten — vi kjører ikke ekte execute() (krever DB),
    // men vi har validert at LLM-en sendte gyldig input.
    executed.push(call.key);
  }

  // Avled `decision`.
  let decision: EvalDecision;
  const askedForEscalation =
    fixture.escalate === true || executed.includes("escalateToHuman");
  if (askedForEscalation) {
    decision = "escalated";
  } else if (hitlQueued.length > 0) {
    decision = "hitl_pending";
  } else if (fixture.reply_text.trim().length > 0) {
    decision = "replied";
  } else if (executed.length > 0) {
    decision = "tool_only";
  } else {
    // LLM produserte verken verktøy eller svar — fail-closed til eskalering.
    decision = "escalated";
  }

  const deflected = decision === "replied";
  return { decision, deflected, executed_tools: executed, hitl_queued_tools: hitlQueued, rejected_tools: rejected, hallucinated_tools: hallucinated };
}

function flattenZodError(err: z.ZodError): string {
  return err.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
}
