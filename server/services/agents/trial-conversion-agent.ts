// Task #3145 — Trial Conversion Agent.
//
// Overvåker alle aktive trial-abonnement daglig. Leser antall core features
// aktivert, logg-ins siste 7 dager, dager igjen av trial og klassifiserer
// engasjementet. Oppretter revenue_action med anbefalt tiltak.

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

const TAG = "TrialConversionAgent";
const PROMPT_VERSION = "v1";
const MODEL = "claude-haiku-4-5";

type EngagementLevel = "engaged" | "passive" | "low" | "ghost";
type TrialAction = "conversion_email" | "onboarding_call" | "feature_demo" | "no_action";

interface TrialSubscription {
  subscriptionId: string;
  customerId: string | null;
  tenantId: string;
  planId: string | null;
  planValueOre: number;
  trialEndsAt: Date | null;
  daysLeft: number;
  loginCountLast7d: number;
  featuresActivated: number;
  totalFeatures: number;
}

interface TrialClassification {
  engagementLevel: EngagementLevel;
  action: TrialAction;
  reasoning: string;
  requiresApproval: boolean;
}

function classifyEngagement(trial: TrialSubscription): EngagementLevel {
  const loginRate = trial.loginCountLast7d;
  const featureRate = trial.totalFeatures > 0
    ? trial.featuresActivated / trial.totalFeatures
    : trial.featuresActivated > 0 ? 1 : 0;

  if (loginRate === 0 && trial.featuresActivated === 0) return "ghost";
  if (loginRate >= 4 && featureRate >= 0.5) return "engaged";
  if (loginRate >= 2 || featureRate >= 0.3) return "passive";
  return "low";
}

function ruleBasedTrialAction(trial: TrialSubscription): TrialClassification {
  const engagement = classifyEngagement(trial);

  if (engagement === "ghost") {
    return {
      engagementLevel: "ghost",
      action: "no_action",
      reasoning: "Kunden har ikke logget inn eller aktivert features. Ikke bruk ressurser.",
      requiresApproval: false,
    };
  }

  if (engagement === "engaged") {
    return {
      engagementLevel: "engaged",
      action: "conversion_email",
      reasoning: `Engasjert bruker med ${trial.loginCountLast7d} innlogginger og ${trial.featuresActivated} features aktivert. Send konvertering-e-post.`,
      requiresApproval: false,
    };
  }

  if (engagement === "passive") {
    return {
      engagementLevel: "passive",
      action: trial.daysLeft <= 5 ? "onboarding_call" : "feature_demo",
      reasoning: trial.daysLeft <= 5
        ? `Passivt engasjert med ${trial.daysLeft} dager igjen. Tilby onboarding-call for å hjelpe over streken.`
        : `Passivt engasjert. Tilby feature-demo for å øke engasjementet.`,
      requiresApproval: false,
    };
  }

  return {
    engagementLevel: "low",
    action: "feature_demo",
    reasoning: `Lavt engasjement med ${trial.loginCountLast7d} innlogginger. Tilby feature-demo.`,
    requiresApproval: false,
  };
}

async function callClaudeForTrial(trial: TrialSubscription, ruleResult: TrialClassification): Promise<{
  classification: TrialClassification;
  latencyMs: number;
  costUsd: number;
} | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;

  const start = Date.now();
  try {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic({ apiKey });

    const prompt = `Du er en trial-konverterings-agent. En kunde er i trial-perioden.

Innlogginger siste 7 dager: ${trial.loginCountLast7d}
Features aktivert: ${trial.featuresActivated} av ${trial.totalFeatures}
Dager igjen av trial: ${trial.daysLeft}
Plan-verdi: ${(trial.planValueOre / 100).toFixed(0)} kr/mnd

Regelbasert forslag: ${ruleResult.action} (${ruleResult.engagementLevel} engasjement)

Velg ETT tiltak:
- conversion_email: send "du er klar for neste steg"-e-post (engasjert bruker)
- onboarding_call: foreslå onboarding-call
- feature_demo: foreslå feature-demo
- no_action: ikke bruk tid (ghost)

Svar KUN med gyldig JSON:
{
  "engagementLevel": "engaged|passive|low|ghost",
  "action": "<valg>",
  "reasoning": "<norsk begrunnelse, maks 2 setninger>",
  "requiresApproval": false
}`;

    const resp = await client.messages.create({
      model: MODEL,
      max_tokens: 250,
      messages: [{ role: "user", content: prompt }],
    });

    const text = resp.content[0]?.type === "text" ? resp.content[0].text : "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const parsed = JSON.parse(jsonMatch[0]) as TrialClassification;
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

const ACTION_LABELS: Record<TrialAction, string> = {
  conversion_email: "Send konvertering-e-post",
  onboarding_call: "Tilby onboarding-call",
  feature_demo: "Tilby feature-demonstrasjon",
  no_action: "Ingen handling (ghost user)",
};

async function loadActiveTrials(): Promise<TrialSubscription[]> {
  const rows = (await db.execute(sql`
    SELECT
      s.id AS subscription_id,
      s.customer_id,
      s.plan_id,
      COALESCE(s.tenant_id, 'matrixcore') AS tenant_id,
      COALESCE(s.recurring_amount, 0) AS plan_value_ore,
      s.trial_ends_at,
      GREATEST(0, EXTRACT(DAY FROM (s.trial_ends_at - NOW()))::int) AS days_left
    FROM subscriptions s
    WHERE s.status = 'trialing'
      AND s.trial_ends_at IS NOT NULL
      AND s.trial_ends_at > NOW()
      AND s.trial_ends_at < NOW() + INTERVAL '14 days'
    LIMIT 200
  `)).rows as Array<{
    subscription_id: string;
    customer_id: string | null;
    plan_id: string | null;
    tenant_id: string;
    plan_value_ore: number;
    trial_ends_at: Date | null;
    days_left: number;
  }>;

  const trials: TrialSubscription[] = [];

  for (const row of rows) {
    let loginCount = 0;
    let featuresActivated = 0;

    if (row.customer_id) {
      try {
        const loginRows = (await db.execute(sql`
          SELECT COUNT(*)::int AS cnt
          FROM sessions
          WHERE customer_id = ${row.customer_id}
            AND created_at >= NOW() - INTERVAL '7 days'
          LIMIT 1
        `)).rows as Array<{ cnt: number }>;
        loginCount = loginRows[0]?.cnt ?? 0;
      } catch {
        // sessions-tabellen finnes kanskje ikke; no-op
      }

      try {
        const featureRows = (await db.execute(sql`
          SELECT COUNT(DISTINCT event_type)::int AS cnt
          FROM subscription_events
          WHERE subscription_id = ${row.subscription_id}
            AND created_at >= NOW() - INTERVAL '30 days'
          LIMIT 1
        `)).rows as Array<{ cnt: number }>;
        featuresActivated = featureRows[0]?.cnt ?? 0;
      } catch {
        // best-effort
      }
    }

    trials.push({
      subscriptionId: row.subscription_id,
      customerId: row.customer_id,
      tenantId: row.tenant_id,
      planId: row.plan_id,
      planValueOre: Number(row.plan_value_ore),
      trialEndsAt: row.trial_ends_at,
      daysLeft: Number(row.days_left),
      loginCountLast7d: loginCount,
      featuresActivated,
      totalFeatures: 5,
    });
  }

  return trials;
}

export async function runTrialConversionAgent(): Promise<{
  processed: number;
  actionsCreated: number;
  errors: number;
}> {
  const stats = { processed: 0, actionsCreated: 0, errors: 0 };

  try {
    await ensureAgentTables();
    const config = await getAgentConfig("trial_conversion");
    if (!config.enabled) {
      logger.info(TAG, "Agent deaktivert, hopper over");
      return stats;
    }

    const trials = await loadActiveTrials();
    logger.info(TAG, `Prosesserer ${trials.length} aktive trial-abonnement`);

    for (const trial of trials) {
      stats.processed++;
      try {
        const ruleResult = ruleBasedTrialAction(trial);

        let classification = ruleResult;
        let latencyMs: number | undefined;
        let costUsd: number | undefined;
        let modelUsed = "rule_based";

        if (trials.length <= 20 || classification.action !== "no_action") {
          const aiResult = await callClaudeForTrial(trial, ruleResult);
          if (aiResult) {
            classification = aiResult.classification;
            latencyMs = aiResult.latencyMs;
            costUsd = aiResult.costUsd;
            modelUsed = MODEL;
          }
        }

        const requiresApproval = config.approvalThreshold === "low"
          ? false
          : config.approvalThreshold === "high"
          ? true
          : classification.requiresApproval;

        let revenueActionId: string | null = null;
        if (classification.action !== "no_action" && trial.customerId) {
          try {
            const suggested = `[Trial Conversion] ${ACTION_LABELS[classification.action]}: ${classification.reasoning}`;
            const [ra] = await db
              .insert(revenueActions)
              .values({
                tenantId: trial.tenantId,
                customerId: trial.customerId,
                subscriptionId: trial.subscriptionId,
                actionType: "trial_nudge",
                priority: trial.daysLeft <= 3 ? "high" : trial.daysLeft <= 7 ? "medium" : "low",
                suggestedAction: suggested,
                estimatedMrrAtRiskOre: trial.planValueOre,
                requiresApproval,
                dueAt: trial.trialEndsAt,
                status: "open",
              })
              .onConflictDoNothing()
              .returning({ id: revenueActions.id });
            revenueActionId = ra?.id ?? null;
            if (revenueActionId) stats.actionsCreated++;
          } catch (err) {
            logger.warn(TAG, "Kunne ikke opprette revenue_action", { subscriptionId: trial.subscriptionId, error: String(err) });
          }
        }

        const output: AgentOutput = {
          recommendedAction: ACTION_LABELS[classification.action],
          reasoning: classification.reasoning,
          riskLevel: trial.daysLeft <= 3 ? "high" : trial.daysLeft <= 7 ? "medium" : "low",
          offerType: classification.action,
          engagementLevel: classification.engagementLevel,
          requiresApproval,
          daysLeft: trial.daysLeft,
          loginCountLast7d: trial.loginCountLast7d,
          featuresActivated: trial.featuresActivated,
        };

        await createAgentRun({
          agentType: "trial_conversion",
          tenantId: trial.tenantId,
          triggeredBy: trial.subscriptionId,
          input: {
            subscriptionId: trial.subscriptionId,
            customerId: trial.customerId,
            daysLeft: trial.daysLeft,
            loginCountLast7d: trial.loginCountLast7d,
            featuresActivated: trial.featuresActivated,
            planValueOre: trial.planValueOre,
          },
          output,
          modelUsed,
          promptVersion: PROMPT_VERSION,
          approvalRequired: requiresApproval,
          latencyMs,
          costUsd,
          revenueActionId,
        });
      } catch (err) {
        stats.errors++;
        logger.error(TAG, `Feil for sub=${trial.subscriptionId}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } catch (err) {
    logger.error(TAG, `Kritisk feil: ${err instanceof Error ? err.message : String(err)}`);
  }

  logger.info(TAG, `Fullført: processed=${stats.processed} actionsCreated=${stats.actionsCreated} errors=${stats.errors}`);
  return stats;
}
