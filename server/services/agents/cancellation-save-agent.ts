// Task #3145 — Cancellation Save Agent.
//
// Trigger: kalles etter at subscription_cancellation_responses er insertert.
// Leser survey-svar (reason), abonnement-historikk, churnProbability,
// paymentHealthScore og velger save-offer via Claude.
// Sender offer via kanalvalg (SMS/e-post/in-app) og logger utfall.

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

const TAG = "CancellationSaveAgent";
const PROMPT_VERSION = "v1";
const MODEL = "claude-haiku-4-5";

export type CancellationReason =
  | "price"
  | "not_a_fit"
  | "not_using"
  | "missing_feature"
  | "support_experience"
  | "found_alternative";

export type SaveOffer =
  | "pause"
  | "downgrade"
  | "discount_20pct_3months"
  | "support_call"
  | "feature_demo"
  | "no_action";

interface CancellationSaveInput {
  subscriptionId: string;
  customerId?: string | null;
  surveyResponseId?: string | null;
  reason: CancellationReason;
  freeText?: string | null;
  churnProbability?: number | null;
  paymentHealthScore?: number | null;
  planValueOre?: number | null;
  ltvOre?: number | null;
  subscriptionAgeMonths?: number | null;
  previousCancellations?: number | null;
  tenantId?: string;
}

interface SaveOfferResult {
  offer: SaveOffer;
  reasoning: string;
  channel: "sms" | "email" | "in_app";
  requiresApproval: boolean;
}

export function ruleBasedOffer(input: CancellationSaveInput): SaveOfferResult {
  const ltv = input.ltvOre ?? 0;
  const planValue = input.planValueOre ?? 0;
  const churn = input.churnProbability ?? 50;
  const age = input.subscriptionAgeMonths ?? 0;

  // Ikke bruk tid på kunder med veldig lav verdi
  if (planValue < 10000 && ltv < 30000) {
    return {
      offer: "no_action",
      reasoning: "Lav planverdi og LTV. Ikke lønnsomt å redde.",
      channel: "in_app",
      requiresApproval: false,
    };
  }

  // Gjentatt kansellering — sannsynligvis ikke riktig fit
  if ((input.previousCancellations ?? 0) >= 2) {
    return {
      offer: "no_action",
      reasoning: "Gjentatt kansellering. Sannsynligvis ikke riktig fit.",
      channel: "in_app",
      requiresApproval: false,
    };
  }

  switch (input.reason) {
    case "price":
      return {
        offer: "discount_20pct_3months",
        reasoning: "Kunden synes prisen er for høy. Tilby 20 % rabatt i 3 måneder.",
        channel: "email",
        requiresApproval: true,
      };
    case "not_using":
      return age > 6
        ? {
            offer: "pause",
            reasoning: "Kunden bruker ikke tjenesten men har vært lenge. Tilby pause i stedet for kansellering.",
            channel: "email",
            requiresApproval: false,
          }
        : {
            offer: "support_call",
            reasoning: "Kunden bruker ikke tjenesten. Tilby onboarding-call for å komme i gang.",
            channel: "email",
            requiresApproval: false,
          };
    case "missing_feature":
      return {
        offer: "feature_demo",
        reasoning: "Kunden mangler en feature. Tilby feature-demo + roadmap-gjennomgang.",
        channel: "email",
        requiresApproval: false,
      };
    case "not_a_fit":
      return {
        offer: ltv > 100000 ? "support_call" : "no_action",
        reasoning: ltv > 100000
          ? "Kunden mener det ikke passer, men høy LTV. Tilby samtale med customer success."
          : "Ikke riktig fit. Ikke lønnsomt å prøve å redde.",
        channel: "email",
        requiresApproval: ltv > 100000,
      };
    case "support_experience":
      return {
        offer: "support_call",
        reasoning: "Dårlig støtte-erfaring. Tilby direkte samtale for å rette opp inntrykket.",
        channel: churn > 70 ? "sms" : "email",
        requiresApproval: true,
      };
    case "found_alternative":
      return {
        offer: planValue > 50000 ? "discount_20pct_3months" : "no_action",
        reasoning: planValue > 50000
          ? "Kunden har funnet alternativ men høy planverdi. Prøv rabatt for å holde på kunden."
          : "Kunden er til et alternativ. Ikke lønnsomt å redde med lav planverdi.",
        channel: "email",
        requiresApproval: true,
      };
    default:
      return {
        offer: "support_call",
        reasoning: "Ukjent årsak. Tilby samtale for å forstå bedre.",
        channel: "email",
        requiresApproval: false,
      };
  }
}

async function callClaude(input: CancellationSaveInput, ruleResult: SaveOfferResult): Promise<{
  result: SaveOfferResult;
  latencyMs: number;
  costUsd: number;
} | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;

  const start = Date.now();
  try {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic({ apiKey });

    const prompt = `Du er en retention-agent for et norsk SaaS-selskap. En kunde vil kansellere abonnementet sitt.

Kanselleringsårsak: ${input.reason}
Fritekst fra kunden: ${input.freeText ?? "(ingen)"}
Churn-sannsynlighet: ${input.churnProbability ?? "ukjent"}%
Betalingshelse: ${input.paymentHealthScore ?? "ukjent"}/100
Plan-verdi: ${((input.planValueOre ?? 0) / 100).toFixed(0)} kr/mnd
Estimert LTV: ${((input.ltvOre ?? 0) / 100).toFixed(0)} kr
Abonnements-alder: ${input.subscriptionAgeMonths ?? "ukjent"} måneder
Tidligere kanselleringer: ${input.previousCancellations ?? 0}

Regelbasert forslag: ${ruleResult.offer}

Velg ETT tilbud:
- pause: tilby pause (1-3 måneder)
- downgrade: tilby nedgradering til billigere plan
- discount_20pct_3months: 20% rabatt i 3 måneder
- support_call: tilby samtale med customer success
- feature_demo: tilby feature-demonstrasjon
- no_action: la kunden gå (ikke lønnsomt å redde)

Og kanal:
- sms: for høy hastegrad
- email: standard
- in_app: for lav prioritet

Svar KUN med gyldig JSON:
{
  "offer": "<valg>",
  "reasoning": "<norsk begrunnelse, maks 2 setninger>",
  "channel": "sms|email|in_app",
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

    const parsed = JSON.parse(jsonMatch[0]) as SaveOfferResult;
    const latencyMs = Date.now() - start;
    const inputTokens = resp.usage?.input_tokens ?? 0;
    const outputTokens = resp.usage?.output_tokens ?? 0;
    const costUsd = inputTokens * 0.00000025 + outputTokens * 0.00000125;

    return { result: parsed, latencyMs, costUsd };
  } catch (err) {
    logger.warn(TAG, "Claude-kall feilet, bruker regelbasert", { error: String(err) });
    return null;
  }
}

async function sendOfferNotification(args: {
  subscriptionId: string;
  customerId: string;
  offer: SaveOffer;
  channel: "sms" | "email" | "in_app";
  reasoning: string;
}): Promise<boolean> {
  if (args.offer === "no_action") return false;

  const OFFER_MESSAGES: Record<SaveOffer, string> = {
    pause: "Vi forstår at du trenger en pause. Du kan sette abonnementet ditt på pause i opptil 3 måneder — da beholder du tilgangen din og kan fortsette når du er klar.",
    downgrade: "Vi vil gjerne beholde deg. Vil du vurdere en rimeligere plan som passer bedre for dine behov?",
    discount_20pct_3months: "Vi setter pris på at du har vært kunde. Som et spesialtilbud kan vi gi deg 20 % rabatt de neste 3 månedene.",
    support_call: "Vi beklager at vi ikke har møtt forventningene dine. Kan vi ringe deg for å rette opp situasjonen?",
    feature_demo: "Vi tror vi kan hjelpe deg å få mer ut av tjenesten. Ønsker du en gratis gjennomgang av funksjonaliteten?",
    no_action: "",
  };

  const message = OFFER_MESSAGES[args.offer];
  if (!message) return false;

  try {
    if (args.channel === "email") {
      const { db } = await import("../../db");
      const { sql } = await import("drizzle-orm");
      // Sjekk om kunden har e-post
      const rows = (await db.execute(sql`
        SELECT email FROM customers WHERE id = ${args.customerId} LIMIT 1
      `)).rows as Array<{ email: string | null }>;
      const email = rows[0]?.email;
      if (email) {
        const { sendResendEmail } = await import("../email-service");
        await sendResendEmail({
          to: email,
          subject: "Vi vil gjerne beholde deg som kunde",
          html: `<p>${message}</p><p>Ta gjerne kontakt med oss på <a href="mailto:support@hefnerholdings.com">support@hefnerholdings.com</a> eller svar på denne e-posten.</p>`,
        }).catch(() => {});
        return true;
      }
    } else if (args.channel === "sms") {
      const { db } = await import("../../db");
      const { sql } = await import("drizzle-orm");
      const rows = (await db.execute(sql`
        SELECT phone FROM customers WHERE id = ${args.customerId} LIMIT 1
      `)).rows as Array<{ phone: string | null }>;
      const phone = rows[0]?.phone;
      if (phone) {
        const { sendSms } = await import("../sms-service");
        await sendSms({ to: phone, body: message }).catch(() => {});
        return true;
      }
    }
    return false;
  } catch (err) {
    logger.warn(TAG, "Sending av offer feilet (soft)", { error: String(err) });
    return false;
  }
}

const OFFER_LABELS: Record<SaveOffer, string> = {
  pause: "Tilby pause (1-3 måneder)",
  downgrade: "Tilby nedgradering til billigere plan",
  discount_20pct_3months: "20 % rabatt i 3 måneder",
  support_call: "Tilby samtale med customer success",
  feature_demo: "Tilby feature-demonstrasjon",
  no_action: "Ingen handling",
};

export async function runCancellationSaveAgent(input: CancellationSaveInput): Promise<{
  runId: string;
  offer: SaveOffer;
  sent: boolean;
  requiresApproval: boolean;
  revenueActionId: string | null;
} | null> {
  try {
    await ensureAgentTables();
    const config = await getAgentConfig("cancellation_save");
    if (!config.enabled) {
      logger.info(TAG, "Agent deaktivert, hopper over");
      return null;
    }

    const ruleResult = ruleBasedOffer(input);

    let saveResult = ruleResult;
    let latencyMs: number | undefined;
    let costUsd: number | undefined;
    let modelUsed = "rule_based";

    const aiResult = await callClaude(input, ruleResult);
    if (aiResult) {
      saveResult = aiResult.result;
      latencyMs = aiResult.latencyMs;
      costUsd = aiResult.costUsd;
      modelUsed = MODEL;
    }

    const requiresApproval = config.approvalThreshold === "low"
      ? false
      : config.approvalThreshold === "high"
      ? true
      : saveResult.requiresApproval;

    let sent = false;
    if (!requiresApproval && saveResult.offer !== "no_action" && input.customerId) {
      sent = await sendOfferNotification({
        subscriptionId: input.subscriptionId,
        customerId: input.customerId,
        offer: saveResult.offer,
        channel: saveResult.channel,
        reasoning: saveResult.reasoning,
      });
    }

    let revenueActionId: string | null = null;
    if (saveResult.offer !== "no_action" && input.customerId) {
      try {
        const suggested = `[Cancellation Save] ${OFFER_LABELS[saveResult.offer]}: ${saveResult.reasoning}`;
        const [ra] = await db
          .insert(revenueActions)
          .values({
            tenantId: input.tenantId ?? "matrixcore",
            customerId: input.customerId,
            subscriptionId: input.subscriptionId,
            actionType: "save_offer",
            priority: requiresApproval ? "high" : "medium",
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

    const output: AgentOutput = {
      recommendedAction: OFFER_LABELS[saveResult.offer],
      reasoning: saveResult.reasoning,
      riskLevel: requiresApproval ? "high" : "medium",
      offerType: saveResult.offer,
      channel: saveResult.channel,
      requiresApproval,
      sent,
      estimatedMrrAtRiskOre: input.planValueOre ?? 0,
    };

    const runId = await createAgentRun({
      agentType: "cancellation_save",
      tenantId: input.tenantId ?? "matrixcore",
      triggeredBy: input.surveyResponseId,
      input: input as Record<string, unknown>,
      output,
      modelUsed,
      promptVersion: PROMPT_VERSION,
      approvalRequired: requiresApproval,
      latencyMs,
      costUsd,
      revenueActionId,
    });

    logger.info(TAG, `Kjørt for sub=${input.subscriptionId}: offer=${saveResult.offer} sent=${sent}`);
    return { runId, offer: saveResult.offer, sent, requiresApproval, revenueActionId };
  } catch (err) {
    logger.error(TAG, `Feil: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
