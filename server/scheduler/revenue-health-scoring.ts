// Task #3144 — Daglig revenue health scoring + action queue.
//
// Scoring-modell v1 (regelbasert):
//   paymentHealthScore  — synker ved åpen dunning / mislykkede betalinger
//   usageHealthScore    — basert på ordre-frekvens og tid siden siste ordre
//   churnProbability    — kombinasjon av payment + usage + dager siden siste betaling
//   expansionPotential  — lavt churn + aktiv bruker = potensiell oppgrader
//
// Actions opprettes for:
//   dunning_follow_up  — åpen dunning-rad
//   save_offer         — høy churn (>70) + aktivt abo + ingen åpen dunning
//   trial_nudge        — abonnement i trialing som nærmer seg utløp (< 3 dager)
//   expansion_prompt   — høy expansionPotential (> 70) + lav churn
//   payment_link       — past_due abo uten aktiv dunning-rad (manuell abo)
//
// Claude-enrichment: for hvert action-element genereres suggestedAction-tekst.
// Bruker claude-3-haiku (rask + billig) med ~100 tokens output.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { REVENUE_ACTIONS_DDL } from "@shared/schema/revenue-actions";

const TAG = "RevenueHealthScoring";

let ddlEnsured: Promise<void> | null = null;

async function ensureTables(): Promise<void> {
  if (!ddlEnsured) {
    ddlEnsured = (async () => {
      try {
        await db.execute(REVENUE_ACTIONS_DDL);
      } catch (err) {
        ddlEnsured = null;
        throw err;
      }
    })();
  }
  return ddlEnsured;
}

interface CustomerScoringInput {
  customerId: string;
  tenantId: string;
  totalMrrOre: number;
  daysSinceLastOrder: number | null;
  totalOrders: number;
  dunningStage: string | null;
  dunningAttempts: number;
  subscriptionStatus: string | null;
  subscriptionId: string | null;
  lastPaymentStatus: string | null;
  isTrialing: boolean;
  trialDaysLeft: number | null;
  recurringAmountOre: number;
  subscriptionEngine: string | null;
}

function computeScores(c: CustomerScoringInput): {
  paymentHealthScore: number;
  usageHealthScore: number;
  churnProbability: number;
  expansionPotential: number;
  ltvOre: number;
} {
  let paymentHealth = 100;
  let usageHealth = 100;

  // --- Payment health ---
  if (c.dunningStage) {
    if (c.dunningStage === "attempt_1") paymentHealth -= 30;
    else if (c.dunningStage === "attempt_2") paymentHealth -= 55;
    else if (c.dunningStage === "attempt_3") paymentHealth -= 75;
    else if (c.dunningStage === "hard_cancel") paymentHealth = 0;
    paymentHealth -= Math.min(20, (c.dunningAttempts ?? 0) * 5);
  }
  if (c.subscriptionStatus === "past_due") paymentHealth = Math.min(paymentHealth, 50);
  if (c.lastPaymentStatus === "failed") paymentHealth -= 15;
  paymentHealth = Math.max(0, paymentHealth);

  // --- Usage health ---
  if (c.daysSinceLastOrder !== null) {
    if (c.daysSinceLastOrder > 180) usageHealth -= 60;
    else if (c.daysSinceLastOrder > 90) usageHealth -= 35;
    else if (c.daysSinceLastOrder > 60) usageHealth -= 15;
    else if (c.daysSinceLastOrder > 30) usageHealth -= 5;
  } else {
    usageHealth -= 30; // ingen ordre i det hele tatt
  }
  if ((c.totalOrders ?? 0) < 2) usageHealth -= 15;
  usageHealth = Math.max(0, usageHealth);

  // --- Churn probability (0–100) ---
  const churnProbability = Math.min(
    100,
    Math.round(
      (1 - paymentHealth / 100) * 60 +
      (1 - usageHealth / 100) * 40,
    ),
  );

  // --- Expansion potential ---
  let expansionPotential = 0;
  if (churnProbability < 30 && usageHealth > 60) {
    expansionPotential = Math.min(100, Math.round(usageHealth * 0.8));
    if (c.totalOrders >= 3) expansionPotential = Math.min(100, expansionPotential + 20);
  }

  // --- Estimert LTV (enkel: MRR * 12 / churn-rate) ---
  const churnRate = churnProbability / 100;
  const ltvOre = churnRate > 0
    ? Math.round(c.totalMrrOre / churnRate)
    : c.totalMrrOre * 36;

  return { paymentHealthScore: paymentHealth, usageHealthScore: usageHealth, churnProbability, expansionPotential, ltvOre };
}

interface ActionCandidate {
  customerId: string;
  tenantId: string;
  subscriptionId: string | null;
  actionType: string;
  priority: "high" | "medium" | "low";
  estimatedMrrAtRiskOre: number;
  expectedEffect: string;
  requiresApproval: boolean;
  dueAt: Date;
  contextSummary: string;
}

function determineActions(c: CustomerScoringInput, scores: ReturnType<typeof computeScores>): ActionCandidate[] {
  const actions: ActionCandidate[] = [];
  const now = new Date();

  if (c.dunningStage && c.dunningStage !== "hard_cancel") {
    const daysUntilDue = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
    actions.push({
      customerId: c.customerId,
      tenantId: c.tenantId,
      subscriptionId: c.subscriptionId,
      actionType: "dunning_follow_up",
      priority: c.dunningStage === "attempt_3" ? "high" : c.dunningStage === "attempt_2" ? "high" : "medium",
      estimatedMrrAtRiskOre: c.recurringAmountOre,
      expectedEffect: "Gjenopprett betaling og behold abonnent",
      requiresApproval: false,
      dueAt: daysUntilDue,
      contextSummary: `Åpen dunning i stage "${c.dunningStage}". Forsøk #${c.dunningAttempts}.`,
    });
  }

  if (scores.churnProbability >= 70 && c.subscriptionStatus === "active" && !c.dunningStage) {
    actions.push({
      customerId: c.customerId,
      tenantId: c.tenantId,
      subscriptionId: c.subscriptionId,
      actionType: "save_offer",
      priority: scores.churnProbability >= 85 ? "high" : "medium",
      estimatedMrrAtRiskOre: c.recurringAmountOre,
      expectedEffect: "Reduser churn med personlig tilbud",
      requiresApproval: true,
      dueAt: new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000),
      contextSummary: `Churn-risiko ${scores.churnProbability}%. Inaktiv i ${c.daysSinceLastOrder ?? "?"} dager.`,
    });
  }

  if (c.isTrialing && c.trialDaysLeft !== null && c.trialDaysLeft <= 3 && c.trialDaysLeft >= 0) {
    actions.push({
      customerId: c.customerId,
      tenantId: c.tenantId,
      subscriptionId: c.subscriptionId,
      actionType: "trial_nudge",
      priority: c.trialDaysLeft <= 1 ? "high" : "medium",
      estimatedMrrAtRiskOre: c.recurringAmountOre,
      expectedEffect: "Konverter trial til betalt abonnement",
      requiresApproval: false,
      dueAt: new Date(now.getTime() + 1 * 24 * 60 * 60 * 1000),
      contextSummary: `Trial utløper om ${c.trialDaysLeft} dag(er).`,
    });
  }

  if (scores.expansionPotential >= 70 && scores.churnProbability < 25) {
    actions.push({
      customerId: c.customerId,
      tenantId: c.tenantId,
      subscriptionId: c.subscriptionId,
      actionType: "expansion_prompt",
      priority: "low",
      estimatedMrrAtRiskOre: 0,
      expectedEffect: "Øk MRR via plan-oppgradering",
      requiresApproval: true,
      dueAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      contextSummary: `Ekspansjons-potensial ${scores.expansionPotential}. ${c.totalOrders} bestillinger totalt.`,
    });
  }

  if (c.subscriptionStatus === "past_due" && !c.dunningStage && c.subscriptionEngine === "internal") {
    actions.push({
      customerId: c.customerId,
      tenantId: c.tenantId,
      subscriptionId: c.subscriptionId,
      actionType: "payment_link",
      priority: "high",
      estimatedMrrAtRiskOre: c.recurringAmountOre,
      expectedEffect: "Send betalingslenke og reaktiver abonnement",
      requiresApproval: false,
      dueAt: new Date(now.getTime() + 1 * 24 * 60 * 60 * 1000),
      contextSummary: `Abonnement er past_due uten aktiv dunning. Manuell oppfølging nødvendig.`,
    });
  }

  return actions;
}

async function enrichWithClaude(action: ActionCandidate): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return action.contextSummary;

  try {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic({ apiKey });

    const prompt = [
      `Du er en norsk kundestøtte-konsulent. Beskriv i 2 setninger hva teamet bør gjøre for denne kunden.`,
      `Kontekst: ${action.contextSummary}`,
      `Tiltak: ${action.actionType}`,
      `Forventet effekt: ${action.expectedEffect}`,
      `Svar KUN med de 2 setningene på norsk. Vær konkret og handlingsrettet.`,
    ].join("\n");

    const message = await client.messages.create({
      model: "claude-haiku-4-5",
      max_tokens: 120,
      messages: [{ role: "user", content: prompt }],
    });

    const text = message.content.find((b) => b.type === "text")?.text ?? "";
    return text.trim() || action.contextSummary;
  } catch (err) {
    logger.warn(TAG, "Claude enrichment feilet", { error: String(err) });
    return action.contextSummary;
  }
}

// Antall kunder behandlet per batch for å unngå store SELECT-er.
const BATCH_SIZE = 200;

export async function processRevenueHealthScoring(): Promise<{
  customersScored: number;
  actionsCreated: number;
  errors: number;
}> {
  await ensureTables();
  const stats = { customersScored: 0, actionsCreated: 0, errors: 0 };

  try {
    // Aggreger MRR per kunde (hele populasjonen, én gang).
    const mrrRows = await db.execute(sql`
      SELECT customer_id, SUM(recurring_amount)::int AS total_mrr_ore
      FROM subscriptions
      WHERE engine = 'internal' AND status IN ('active', 'trialing', 'past_due')
      GROUP BY customer_id
    `);
    const mrrMap = new Map<string, number>();
    for (const r of mrrRows.rows as Array<Record<string, unknown>>) {
      mrrMap.set(String(r.customer_id), Number(r.total_mrr_ore ?? 0));
    }

    // Paginert behandling — OFFSET-basert cursor over DISTINCT kunder
    // for å sikre at hele populasjonen dekkes (ingen LIMIT 500 blindspot).
    let offset = 0;
    let hasMore = true;

    while (hasMore) {
      // Hent kunder med aktive interne abonnementer + dunning-state + payment-history.
      // `last_payment_status` hentes fra siste payments-rad for kundens abonnement
      // (seneste created_at-tidspunkt, sortering innad i DISTINCT ON).
      const customerRows = await db.execute(sql`
        SELECT DISTINCT ON (c.id)
          c.id AS customer_id,
          COALESCE(s.tenant_id, c.tenant_id, 'matrixcore') AS tenant_id,
          COALESCE(s.recurring_amount, 0)::int AS recurring_amount_ore,
          COALESCE(s.status, 'unknown') AS subscription_status,
          s.id AS subscription_id,
          s.engine AS subscription_engine,
          CASE WHEN s.status = 'trialing' THEN true ELSE false END AS is_trialing,
          CASE WHEN s.status = 'trialing' AND s.trial_ends_at IS NOT NULL
            THEN EXTRACT(EPOCH FROM (s.trial_ends_at - NOW())) / 86400
            ELSE NULL
          END AS trial_days_left,
          (
            SELECT EXTRACT(DAY FROM (NOW() - MAX(o2.created_at)))::int
            FROM orders o2
            WHERE o2.customer_id = c.id
          ) AS days_since_last_order,
          COALESCE(c.total_orders, 0)::int AS total_orders,
          ds.current_stage AS dunning_stage,
          COALESCE(ds.attempts, 0)::int AS dunning_attempts,
          (
            SELECT p.status
            FROM payments p
            WHERE p.subscription_id = s.id
            ORDER BY p.created_at DESC
            LIMIT 1
          ) AS last_payment_status
        FROM customers c
        LEFT JOIN subscriptions s ON s.customer_id = c.id
          AND s.engine = 'internal'
          AND s.status IN ('active', 'trialing', 'past_due')
        LEFT JOIN subscription_dunning_state ds ON ds.subscription_id = s.id
        WHERE s.id IS NOT NULL
          OR ds.subscription_id IS NOT NULL
        ORDER BY c.id
        LIMIT ${BATCH_SIZE} OFFSET ${offset}
      `);

      const customers = customerRows.rows as Array<Record<string, unknown>>;
      if (customers.length === 0) {
        hasMore = false;
        break;
      }

      for (const row of customers) {
        try {
          const customerId = String(row.customer_id ?? "");
          if (!customerId) continue;

          const input: CustomerScoringInput = {
            customerId,
            tenantId: String(row.tenant_id ?? "matrixcore"),
            totalMrrOre: mrrMap.get(customerId) ?? Number(row.recurring_amount_ore ?? 0),
            daysSinceLastOrder: row.days_since_last_order !== null ? Number(row.days_since_last_order) : null,
            totalOrders: Number(row.total_orders ?? 0),
            dunningStage: row.dunning_stage ? String(row.dunning_stage) : null,
            dunningAttempts: Number(row.dunning_attempts ?? 0),
            subscriptionStatus: row.subscription_status ? String(row.subscription_status) : null,
            subscriptionId: row.subscription_id ? String(row.subscription_id) : null,
            lastPaymentStatus: row.last_payment_status ? String(row.last_payment_status) : null,
            isTrialing: Boolean(row.is_trialing),
            trialDaysLeft: row.trial_days_left !== null ? Number(row.trial_days_left) : null,
            recurringAmountOre: Number(row.recurring_amount_ore ?? 0),
            subscriptionEngine: row.subscription_engine ? String(row.subscription_engine) : null,
          };

          const scores = computeScores(input);

          // UPSERT customer_revenue_profile
          await db.execute(sql`
            INSERT INTO customer_revenue_profiles
              (customer_id, tenant_id, payment_health_score, usage_health_score,
               churn_probability, expansion_potential, total_mrr_ore, ltv_ore,
               last_payment_status, open_dunning_stage, last_calculated_at)
            VALUES
              (${customerId}, ${input.tenantId},
               ${scores.paymentHealthScore}, ${scores.usageHealthScore},
               ${scores.churnProbability}, ${scores.expansionPotential},
               ${input.totalMrrOre}, ${scores.ltvOre},
               ${input.lastPaymentStatus}, ${input.dunningStage}, NOW())
            ON CONFLICT (customer_id) DO UPDATE SET
              tenant_id = EXCLUDED.tenant_id,
              payment_health_score = EXCLUDED.payment_health_score,
              usage_health_score = EXCLUDED.usage_health_score,
              churn_probability = EXCLUDED.churn_probability,
              expansion_potential = EXCLUDED.expansion_potential,
              total_mrr_ore = EXCLUDED.total_mrr_ore,
              ltv_ore = EXCLUDED.ltv_ore,
              last_payment_status = EXCLUDED.last_payment_status,
              open_dunning_stage = EXCLUDED.open_dunning_stage,
              last_calculated_at = NOW()
          `);
          stats.customersScored++;

          const candidates = determineActions(input, scores);
          for (const action of candidates) {
            try {
              // Sjekk om det allerede finnes en åpen action av denne typen
              const existing = await db.execute(sql`
                SELECT id FROM revenue_actions
                WHERE customer_id = ${customerId}
                  AND action_type = ${action.actionType}
                  AND status = 'open'
                LIMIT 1
              `);
              if (existing.rows.length > 0) continue;

              // Claude-enrichment (asynkron, best-effort)
              let suggestedAction = action.contextSummary;
              try {
                suggestedAction = await enrichWithClaude(action);
              } catch { /* bruk kontekst-sammendrag som fallback */ }

              await db.execute(sql`
                INSERT INTO revenue_actions
                  (tenant_id, customer_id, subscription_id, action_type, priority,
                   suggested_action, estimated_mrr_at_risk_ore, expected_effect,
                   requires_approval, due_at, status)
                VALUES
                  (${action.tenantId}, ${action.customerId}, ${action.subscriptionId},
                   ${action.actionType}, ${action.priority}, ${suggestedAction},
                   ${action.estimatedMrrAtRiskOre}, ${action.expectedEffect},
                   ${action.requiresApproval}, ${action.dueAt.toISOString()}, 'open')
                ON CONFLICT DO NOTHING
              `);
              stats.actionsCreated++;
            } catch (actionErr) {
              logger.warn(TAG, `Action-insert feilet for ${customerId}/${action.actionType}`, { error: String(actionErr) });
            }
          }
        } catch (err) {
          stats.errors++;
          logger.warn(TAG, `Scoring feilet for rad`, { error: String(err) });
        }
      }

      // Neste batch — stopp når siste batch var kortere enn BATCH_SIZE.
      offset += BATCH_SIZE;
      if (customers.length < BATCH_SIZE) hasMore = false;
    } // end while

    logger.info(TAG, `Ferdig: scored=${stats.customersScored} actions=${stats.actionsCreated} errors=${stats.errors}`);
  } catch (err) {
    logger.error(TAG, "Feil under revenue health scoring", { error: String(err) });
    stats.errors++;
  }

  return stats;
}
