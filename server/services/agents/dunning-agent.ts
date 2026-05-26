// Task #3145 — Dunning Intelligence Agent.
//
// Trigger: kalles av triggerDunning() etter at en betalings-svikt er registrert.
// Leser decline_code, paymentHealthScore, plan-verdi, LTV, dager-som-kunde og
// åpen support-ticket, klassifiserer og velger tiltak via Claude.
// Skriver anbefaling som revenue_action med actionType=dunning_follow_up.

import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";
import { revenueActions } from "@shared/schema/revenue-actions";
import {
  ensureAgentTables,
  createAgentRun,
  getAgentConfig,
  type AgentOutput,
} from "./agent-runner";

const TAG = "DunningAgent";
const PROMPT_VERSION = "v1";
const MODEL = "claude-haiku-4-5";

interface DunningAgentInput {
  subscriptionId: string;
  customerId?: string | null;
  declineCode?: string | null;
  declineType?: "hard" | "soft" | null;
  failureReason?: string | null;
  dunningStage?: string | null;
  paymentHealthScore?: number | null;
  planValueOre?: number | null;
  ltvOre?: number | null;
  daysSinceFirstOrder?: number | null;
  hasOpenSupportTicket?: boolean;
  tenantId?: string;
  triggeredBy?: string | null;
}

interface DunningClassification {
  action: "standard_retry_sms" | "personal_email" | "payment_link" | "grace_period" | "no_action";
  reasoning: string;
  riskLevel: "low" | "medium" | "high";
  requiresApproval: boolean;
}

export function ruleBasedClassify(input: DunningAgentInput): DunningClassification {
  const health = input.paymentHealthScore ?? 50;
  const ltv = input.ltvOre ?? 0;
  const planValue = input.planValueOre ?? 0;

  // Hard decline → ingen retry er nyttig; ikke bruk tid på dårlig margin
  if (input.declineType === "hard") {
    if (ltv < 50000) {
      return {
        action: "no_action",
        reasoning: "Hard decline + lav LTV. Retry er meningsløst og marginen er ikke verdt innsatsen.",
        riskLevel: "low",
        requiresApproval: false,
      };
    }
    return {
      action: "personal_email",
      reasoning: "Hard decline, men høy LTV. Send personlig e-post fra customer success for manuell løsning.",
      riskLevel: "high",
      requiresApproval: true,
    };
  }

  // Lav plan-verdi + lav helse
  if (planValue < 20000 && health < 40) {
    return {
      action: "no_action",
      reasoning: "Lav planverdi og lav betalingshelse. Ressurser best brukt andre steder.",
      riskLevel: "low",
      requiresApproval: false,
    };
  }

  // Høy LTV + åpen support-ticket → grace period + phone call
  if (ltv > 200000 && input.hasOpenSupportTicket) {
    return {
      action: "grace_period",
      reasoning: "Høy LTV-kunde med åpen support-sak. Gi grace period og ring kunden.",
      riskLevel: "high",
      requiresApproval: true,
    };
  }

  // God helse → standard retry med SMS
  if (health >= 70) {
    return {
      action: "standard_retry_sms",
      reasoning: "God betalingshistorikk. Standard retry + SMS-påminnelse er tilstrekkelig.",
      riskLevel: "low",
      requiresApproval: false,
    };
  }

  // Middels helse + høy planverdi → betalingslenke
  if (planValue > 50000) {
    return {
      action: "payment_link",
      reasoning: "Høy planverdi med middels betalingshelse. Send betalingslenke for direkte oppdatering.",
      riskLevel: "medium",
      requiresApproval: false,
    };
  }

  return {
    action: "standard_retry_sms",
    reasoning: "Standard retry + SMS-påminnelse.",
    riskLevel: "medium",
    requiresApproval: false,
  };
}

async function callClaude(input: DunningAgentInput, ruleResult: DunningClassification): Promise<{
  classification: DunningClassification;
  latencyMs: number;
  costUsd: number;
} | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;

  const start = Date.now();
  try {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic({ apiKey });

    const prompt = `Du er en revenue-agent for et norsk SaaS-selskap. En kunde har fått avvist betalingen sin.

Kundedata:
- Decline-kode: ${input.declineCode ?? "ukjent"}
- Decline-type: ${input.declineType ?? "ukjent"} (hard = blokkert/stjålet, soft = midlertidig)
- Dunning-stage: ${input.dunningStage ?? "attempt_1"}
- Betalingshelse-score: ${input.paymentHealthScore ?? 50}/100
- Plan-verdi: ${((input.planValueOre ?? 0) / 100).toFixed(0)} kr/mnd
- Estimert LTV: ${((input.ltvOre ?? 0) / 100).toFixed(0)} kr
- Dager som kunde: ${input.daysSinceFirstOrder ?? "ukjent"}
- Åpen support-sak: ${input.hasOpenSupportTicket ? "ja" : "nei"}

Regelbasert forslag: ${ruleResult.action} (${ruleResult.riskLevel} risiko)

Velg ETT tiltak:
- standard_retry_sms: automatisk retry + SMS-påminnelse
- personal_email: personlig e-post fra customer success
- payment_link: push betalingsoppdaterings-lenke
- grace_period: gi grace-periode + ring kunden
- no_action: ikke bruk ressurser på denne kunden

Svar KUN med gyldig JSON:
{
  "action": "<valg>",
  "reasoning": "<norsk begrunnelse, maks 2 setninger>",
  "riskLevel": "low|medium|high",
  "requiresApproval": true|false
}`;

    const resp = await client.messages.create({
      model: MODEL,
      max_tokens: 300,
      messages: [{ role: "user", content: prompt }],
    });

    const text = resp.content[0]?.type === "text" ? resp.content[0].text : "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const parsed = JSON.parse(jsonMatch[0]) as DunningClassification;
    const latencyMs = Date.now() - start;
    const inputTokens = resp.usage?.input_tokens ?? 0;
    const outputTokens = resp.usage?.output_tokens ?? 0;
    const costUsd = inputTokens * 0.00000025 + outputTokens * 0.00000125;

    return { classification: parsed, latencyMs, costUsd };
  } catch (err) {
    logger.warn(TAG, "Claude-kall feilet, bruker regelbasert", { error: String(err) });
    return null;
  }
}

const ACTION_LABELS: Record<string, string> = {
  standard_retry_sms: "Standard retry + SMS-påminnelse",
  personal_email: "Personlig e-post fra customer success",
  payment_link: "Betalingsoppdaterings-lenke",
  grace_period: "Grace-periode + ring kunden",
  no_action: "Ingen handling — lav prioritet",
};

export async function runDunningAgent(input: DunningAgentInput): Promise<{
  runId: string;
  action: string;
  requiresApproval: boolean;
  revenueActionId: string | null;
} | null> {
  try {
    await ensureAgentTables();
    const config = await getAgentConfig("dunning_intelligence");
    if (!config.enabled) {
      logger.info(TAG, "Agent deaktivert, hopper over");
      return null;
    }

    const ruleResult = ruleBasedClassify(input);

    let classification = ruleResult;
    let latencyMs: number | undefined;
    let costUsd: number | undefined;
    let modelUsed = "rule_based";

    const aiResult = await callClaude(input, ruleResult);
    if (aiResult) {
      classification = aiResult.classification;
      latencyMs = aiResult.latencyMs;
      costUsd = aiResult.costUsd;
      modelUsed = MODEL;
    }

    const requiresApproval = config.approvalThreshold === "low"
      ? false
      : config.approvalThreshold === "high"
      ? true
      : classification.requiresApproval;

    const output: AgentOutput = {
      recommendedAction: ACTION_LABELS[classification.action] ?? classification.action,
      reasoning: classification.reasoning,
      riskLevel: classification.riskLevel,
      offerType: classification.action,
      requiresApproval,
      estimatedMrrAtRiskOre: input.planValueOre ?? 0,
    };

    let revenueActionId: string | null = null;

    if (classification.action !== "no_action" && input.customerId) {
      try {
        const suggested = `[Dunning Intelligence] ${ACTION_LABELS[classification.action]}: ${classification.reasoning}`;
        const [ra] = await db
          .insert(revenueActions)
          .values({
            tenantId: input.tenantId ?? "matrixcore",
            customerId: input.customerId,
            subscriptionId: input.subscriptionId,
            actionType: "dunning_follow_up",
            priority: classification.riskLevel === "high" ? "high" : classification.riskLevel === "medium" ? "medium" : "low",
            suggestedAction: suggested,
            estimatedMrrAtRiskOre: input.planValueOre ?? 0,
            requiresApproval,
            status: "open",
          })
          .onConflictDoNothing()
          .returning({ id: revenueActions.id });
        revenueActionId = ra?.id ?? null;
      } catch (err) {
        logger.warn(TAG, "Kunne ikke opprette revenue_action", { error: String(err) });
      }
    }

    const runId = await createAgentRun({
      agentType: "dunning_intelligence",
      tenantId: input.tenantId ?? "matrixcore",
      triggeredBy: input.triggeredBy,
      input: input as Record<string, unknown>,
      output,
      modelUsed,
      promptVersion: PROMPT_VERSION,
      approvalRequired: requiresApproval,
      latencyMs,
      costUsd,
      revenueActionId,
    });

    logger.info(TAG, `Kjørt for sub=${input.subscriptionId}: action=${classification.action} risk=${classification.riskLevel}`);
    return { runId, action: classification.action, requiresApproval, revenueActionId };
  } catch (err) {
    logger.error(TAG, `Feil: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
