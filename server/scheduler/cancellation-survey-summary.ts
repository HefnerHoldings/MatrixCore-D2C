// Task #3141 — ukentlig Claude-oppsummering av kansellerings-survey fritekst-svar.
// Leser alle nye svar siden forrige kjøring (siste 7 dager) og ber Claude
// om 3 konkrete forbedrings-forslag per tenant. Resultatet lagres som
// system_settings-nøkkel `cancellation_survey_ai_summary_<tenantId>`.
//
// Best-effort: feil i Claude-kall ruller ikke tilbake noe — vi logger
// og fortsetter til neste uke.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { setSystemSetting } from "../storage/fronts";
import { logger } from "../logger";

interface FreeTextRow {
  tenant_id: string;
  reason: string;
  free_text: string;
}

interface TenantGroup {
  tenantId: string;
  responses: Array<{ reason: string; freeText: string }>;
}

const REASON_LABELS: Record<string, string> = {
  price: "Pris",
  not_a_fit: "Produktet passer ikke",
  not_using: "Bruker det ikke",
  missing_feature: "Mangler funksjonalitet",
  support_experience: "Støtteopplevelse",
  found_alternative: "Fant alternativ",
};

async function runForTenantGroup(client: import("@anthropic-ai/sdk").default, tenantId: string, group: TenantGroup): Promise<void> {
  const responseSummary = group.responses
    .slice(0, 100)
    .map((r, i) => `${i + 1}. [${REASON_LABELS[r.reason] ?? r.reason}] ${r.freeText}`)
    .join("\n");

  const message = await client.messages.create({
    model: "claude-opus-4-5",
    max_tokens: 800,
    messages: [
      {
        role: "user",
        content: `Du er en produktanalytiker. Her er ${group.responses.length} kundebegrunnelser for å kansellere et abonnement:\n\n${responseSummary}\n\nGi meg nøyaktig 3 konkrete, handlingsrettede forbedringsforslag basert på disse tilbakemeldingene. Hvert forslag skal være én setning, direkte og praktisk. Svar kun med 3 nummererte punkter på norsk.`,
      },
    ],
  });

  const content = message.content[0];
  const text = content.type === "text" ? content.text : "";
  const lines = text
    .split("\n")
    .map((l: string) => l.replace(/^\d+\.\s*/, "").trim())
    .filter((l: string) => l.length > 5)
    .slice(0, 3);

  await setSystemSetting(`cancellation_survey_ai_summary_${tenantId}`, {
    suggestions: lines,
    generatedAt: new Date().toISOString(),
    basedOn: group.responses.length,
  });

  logger.info("CancellationSurveySummary", `Oppsummering skrevet for tenant=${tenantId}, basert på ${group.responses.length} svar`);
}

// Task #3162 — manuell trigger for én spesifikk tenant.
// `since` defaults til alt tilgjengelig historikk (epoch) slik at første gangs
// kjøring alltid produserer et resultat selv om ingen 7-dagers data finnes.
export async function runCancellationSurveySummaryForTenant(tenantId: string, since?: Date): Promise<void> {
  const sinceTs = (since ?? new Date(0)).toISOString();

  const rows = await db.execute<FreeTextRow>(sql`
    SELECT tenant_id, reason, free_text
    FROM subscription_cancellation_responses
    WHERE tenant_id = ${tenantId}
      AND free_text IS NOT NULL
      AND free_text <> ''
      AND created_at >= ${sinceTs}
    ORDER BY created_at DESC
    LIMIT 100
  `);

  const rawRows = (rows as unknown as { rows: FreeTextRow[] }).rows ?? [];
  if (rawRows.length === 0) {
    logger.info("CancellationSurveySummary", `Ingen fritekst-svar for tenant=${tenantId} siden ${sinceTs} — hopper over`);
    return;
  }

  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic();
  const group: TenantGroup = {
    tenantId,
    responses: rawRows.map(r => ({ reason: r.reason, freeText: r.free_text })),
  };
  await runForTenantGroup(client, tenantId, group);
}

export async function runCancellationSurveySummary(): Promise<void> {
  try {
    const rows = await db.execute<FreeTextRow>(sql`
      SELECT tenant_id, reason, free_text
      FROM subscription_cancellation_responses
      WHERE free_text IS NOT NULL
        AND free_text <> ''
        AND created_at >= now() - interval '7 days'
      ORDER BY tenant_id, created_at DESC
      LIMIT 500
    `);

    const rawRows = (rows as unknown as { rows: FreeTextRow[] }).rows ?? [];
    if (rawRows.length === 0) {
      logger.info("CancellationSurveySummary", "Ingen nye fritekst-svar siste 7 dager — hopper over");
      return;
    }

    const byTenant = new Map<string, TenantGroup>();
    for (const row of rawRows) {
      const tid = row.tenant_id ?? "matrixcore";
      if (!byTenant.has(tid)) byTenant.set(tid, { tenantId: tid, responses: [] });
      byTenant.get(tid)!.responses.push({ reason: row.reason, freeText: row.free_text });
    }

    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic();

    for (const [tenantId, group] of byTenant) {
      try {
        await runForTenantGroup(client, tenantId, group);
      } catch (err) {
        logger.warn("CancellationSurveySummary", `Feil for tenant=${tenantId}`, {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  } catch (err) {
    logger.error("CancellationSurveySummary", "Ukentlig oppsummering feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
