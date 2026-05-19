// Task #2074 — Auto-stopp av AB-eksperimenter når en variant vinner klart.
//
// For hvert aktivt eksperiment med `auto_stop_on_winner = true`:
//   1) Aggregér søk/klikk pr. variant siste 30 dager.
//   2) Beregn signifikans (samme regler som /api/admin/reports/search-ab).
//   3) Hvis NØYAKTIG én ikke-kontroll-variant har recommendation='winner',
//      sett status='ended', lagre auto_stop_winner_key + auto_stop_decided_at,
//      logg til audit_logs og varsle admin (notifikasjon + e-post).
//
// Idempotent: når status flippes til 'ended' plukker neste tikk eksperimentet
// ikke opp lenger (vi filtrerer på status='active').

import { db } from "../db";
import { sql, and, eq } from "drizzle-orm";
import { searchAbExperiments } from "@shared/schema/admin-modules";
import { auditLogs } from "@shared/schema/system";
import { logger } from "../logger";
import {
  ensureSearchAbExperimentsTable,
  invalidateAbCache,
} from "../services/search-ab-experiments";
import {
  setSearchRankingBaseline,
  type SearchRankingBaseline,
} from "../services/search-ranking-baseline";
import { ensureSearchAnalyticsEventsTable } from "../services/search-analytics-events-ensure";
import { ensureRecEvents } from "../services/recommendations/personalized";
import {
  computeSearchAbVariantStats,
  SEARCH_AB_MIN_SAMPLE_PER_VARIANT,
  SEARCH_AB_SIGNIFICANCE_ALPHA,
  type SearchAbVariantStats,
} from "../services/search-ab-significance";

const TAG = "SearchAbAutoStop";
const LOOKBACK_DAYS = 30;

export interface AutoStopOutcome {
  evaluated: number;
  stopped: number;
  errors: number;
}

export async function processSearchAbAutoStop(now: Date = new Date()): Promise<AutoStopOutcome> {
  const outcome: AutoStopOutcome = { evaluated: 0, stopped: 0, errors: 0 };
  try {
    await ensureSearchAbExperimentsTable();
    await ensureSearchAnalyticsEventsTable();
    await ensureRecEvents();
  } catch (err) {
    logger.error(TAG, "ensure failed", { err: err instanceof Error ? err.message : String(err) });
    return outcome;
  }

  const candidates = await db
    .select()
    .from(searchAbExperiments)
    .where(and(
      eq(searchAbExperiments.status, "active"),
      eq(searchAbExperiments.autoStopOnWinner, true),
    ));

  if (candidates.length === 0) return outcome;

  const from = new Date(now.getTime() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

  for (const exp of candidates) {
    outcome.evaluated += 1;
    try {
      const r = await db.execute<{
        ab_variant: string;
        searches: number;
        clicks: number;
        impressions: number;
      }>(sql`
        SELECT ab_variant,
               COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
               COUNT(*) FILTER (WHERE event_name = 'search_click')::int AS clicks,
               COUNT(*) FILTER (WHERE event_name = 'search_impression')::int AS impressions
          FROM search_analytics_events
          WHERE ab_variant LIKE ${exp.id + "::%"}
            AND created_at >= ${from} AND created_at < ${now}
            AND COALESCE(bot_flagged, FALSE) = FALSE
            ${exp.frontId ? sql`AND front_id = ${exp.frontId}` : sql``}
          GROUP BY ab_variant
      `);
      const raw = r.rows.map((row) => {
        const [experimentId, variantKey] = String(row.ab_variant).split("::");
        return {
          experimentId,
          variantKey,
          searches: Number(row.searches ?? 0),
          clicks: Number(row.clicks ?? 0),
          impressions: Number(row.impressions ?? 0),
        };
      }).filter((v) => v.experimentId === exp.id);

      // Task #2517 — Inkluder rec-widget-events i auto-stopp-vurderingen
      // slik at eksperimenter som primært påvirker anbefalings-blokker
      // (ikke søk) også kan bli auto-stoppet. Vi summerer impressions ->
      // "searches" og clicks -> "clicks" per variant_key, så
      // computeSearchAbVariantStats kan brukes uendret.
      const recR = await db.execute<{
        variant_key: string;
        impressions: number;
        clicks: number;
      }>(sql`
        SELECT variant_key,
               COUNT(*) FILTER (WHERE event_name = 'impression')::int AS impressions,
               COUNT(*) FILTER (WHERE event_name = 'click')::int      AS clicks
          FROM recommendation_events
         WHERE experiment_id = ${exp.id}
           AND variant_key IS NOT NULL
           AND created_at >= ${from} AND created_at < ${now}
           ${exp.frontId ? sql`AND front_id = ${exp.frontId}` : sql``}
         GROUP BY variant_key
      `);
      const byVariant = new Map<string, { searches: number; clicks: number; impressions: number }>();
      for (const v of raw) {
        byVariant.set(v.variantKey, {
          searches: v.searches,
          clicks: v.clicks,
          impressions: v.impressions,
        });
      }
      for (const row of recR.rows) {
        const key = String(row.variant_key);
        const impressions = Number(row.impressions ?? 0);
        const clicks = Number(row.clicks ?? 0);
        const cur = byVariant.get(key) ?? { searches: 0, clicks: 0, impressions: 0 };
        byVariant.set(key, {
          searches: cur.searches + impressions,
          clicks: cur.clicks + clicks,
          impressions: cur.impressions + impressions,
        });
      }
      const combined = Array.from(byVariant.entries()).map(([variantKey, v]) => ({
        experimentId: exp.id,
        variantKey,
        searches: v.searches,
        clicks: v.clicks,
        impressions: v.impressions,
      }));

      const stats = computeSearchAbVariantStats(combined);
      const winners = stats.filter((s) => s.recommendation === "winner");

      // Krev nøyaktig én vinner — to varianter som "vinner" samtidig er
      // mest sannsynlig støy/multiple-comparisons og bør avgjøres manuelt.
      if (winners.length !== 1) continue;
      const winner = winners[0];

      // Task #2173 — hvis admin har skrudd på auto-rollout, kopier
      // vinner-variantens weights til system_settings som ny baseline
      // for fronten FØR vi flipper status. Slik kan også visitors
      // utenfor eksperimentet (eller etter at det er ended) få den
      // nye atferden uten manuell kopiering. Best-effort: hvis
      // rollout-skrivingen feiler logger vi det, men auto-stopp
      // gjennomføres uansett.
      let rolloutBaseline: SearchRankingBaseline | null = null;
      if (exp.autoRolloutWinner) {
        const variantDef = (exp.variants ?? []).find((v) => v.key === winner.variantKey);
        rolloutBaseline = {
          fts: variantDef?.weights?.fts ?? 1,
          trigram: variantDef?.weights?.trigram ?? 1,
          personalized: variantDef?.weights?.personalized ?? 1,
          sourceExperimentId: exp.id,
          sourceVariantKey: winner.variantKey,
          appliedAt: now.toISOString(),
        };
        try {
          await setSearchRankingBaseline(exp.frontId, rolloutBaseline);
        } catch (err) {
          logger.warn(TAG, "auto-rollout baseline write failed", {
            experimentId: exp.id,
            err: err instanceof Error ? err.message : String(err),
          });
          rolloutBaseline = null;
        }
      }

      await db.update(searchAbExperiments)
        .set({
          status: "ended",
          autoStopWinnerKey: winner.variantKey,
          autoStopDecidedAt: now,
          autoRolloutAppliedAt: rolloutBaseline ? now : null,
          endsAt: now,
          updatedAt: now,
        })
        .where(eq(searchAbExperiments.id, exp.id));
      invalidateAbCache();
      outcome.stopped += 1;

      await writeAuditAndNotify(exp.id, exp.name, exp.frontId, winner, stats, rolloutBaseline);
      logger.info(TAG, "auto-stopped experiment", {
        experimentId: exp.id,
        winner: winner.variantKey,
        pValue: winner.pValue,
        lift: winner.lift,
        rolledOut: !!rolloutBaseline,
      });
    } catch (err) {
      outcome.errors += 1;
      logger.error(TAG, "evaluate failed", {
        experimentId: exp.id,
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return outcome;
}

async function writeAuditAndNotify(
  experimentId: string,
  experimentName: string,
  frontId: string | null,
  winner: SearchAbVariantStats,
  allStats: SearchAbVariantStats[],
  rolloutBaseline: SearchRankingBaseline | null,
): Promise<void> {
  // 1) Audit-log: full kontekst slik at admin kan rekonstruere beslutningen.
  try {
    await db.insert(auditLogs).values({
      adminUser: "system:search-ab-autostop",
      action: "search_ab_auto_stop",
      entityType: "search_ab_experiment",
      entityId: experimentId,
      details: {
        experimentName,
        frontId,
        winnerKey: winner.variantKey,
        winnerCtr: winner.ctr,
        controlCtr: winner.controlCtr,
        lift: winner.lift,
        pValue: winner.pValue,
        searches: winner.searches,
        clicks: winner.clicks,
        minSamplePerVariant: SEARCH_AB_MIN_SAMPLE_PER_VARIANT,
        significanceAlpha: SEARCH_AB_SIGNIFICANCE_ALPHA,
        variants: allStats.map((s) => ({
          key: s.variantKey, searches: s.searches, clicks: s.clicks,
          ctr: s.ctr, lift: s.lift, pValue: s.pValue,
          recommendation: s.recommendation,
        })),
        // Task #2173 — tilstedeværelsen av denne nøkkelen i audit-loggen er
        // selve "rollout har skjedd"-beviset.
        autoRollout: rolloutBaseline
          ? {
              fts: rolloutBaseline.fts,
              trigram: rolloutBaseline.trigram,
              personalized: rolloutBaseline.personalized,
              variantKey: rolloutBaseline.sourceVariantKey,
              appliedAt: rolloutBaseline.appliedAt,
            }
          : null,
      },
    });
  } catch (err) {
    logger.warn(TAG, "audit_log insert failed", {
      experimentId, err: err instanceof Error ? err.message : String(err),
    });
  }

  // 2) Admin-notifikasjon i shell.
  const liftPct = winner.lift != null ? `${(winner.lift * 100).toFixed(2)} pp` : "—";
  const pValueLabel = winner.pValue != null ? winner.pValue.toFixed(4) : "—";
  const title = `AB auto-stoppet: "${experimentName}"`;
  const rolloutSuffix = rolloutBaseline
    ? ` Vinner-vektene er rullet ut som ny baseline (personalized=${rolloutBaseline.personalized}).`
    : "";
  const message = `Variant "${winner.variantKey}" vant klart (lift ${liftPct}, p=${pValueLabel}, ${winner.searches} søk). Eksperimentet er satt til ended.${rolloutSuffix}`;
  try {
    const { createAdminNotification } = await import("../notifications");
    await createAdminNotification("goal_reached", title, message, "/admin/_shell/sokeanalyse");
  } catch (err) {
    logger.warn(TAG, "admin notification failed", {
      experimentId, err: err instanceof Error ? err.message : String(err),
    });
  }

  // 3) E-post til ADMIN_EMAIL (best-effort).
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!adminEmail) {
    logger.warn(TAG, "Hopper over e-post — ADMIN_EMAIL er ikke satt", { experimentId });
    return;
  }
  try {
    const { sendGenericEmail } = await import("../email");
    const baseUrl = (process.env.PUBLIC_BASE_URL || "https://betakaroten.plus").replace(/\/+$/, "");
    const link = `${baseUrl}/admin/_shell/sokeanalyse`;
    const html = `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#0c0a09;color:#fafaf9;margin:0;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#1c1917;border:1px solid #292524;padding:24px">
    <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#D4AF37;margin-bottom:8px">Søke-AB · auto-stopp</div>
    <h1 style="margin:0 0 12px 0;font-size:18px;color:#fafaf9">${escapeHtml(title)}</h1>
    <p style="margin:0 0 16px 0;color:#d6d3d1;line-height:1.5">${escapeHtml(message)}</p>
    <table style="width:100%;border-collapse:collapse;margin:16px 0;color:#d6d3d1;font-size:13px">
      <tr><td style="padding:6px 0;color:#a8a29e">Vinner-variant</td><td style="padding:6px 0;text-align:right">${escapeHtml(winner.variantKey)}</td></tr>
      <tr><td style="padding:6px 0;color:#a8a29e">CTR vinner</td><td style="padding:6px 0;text-align:right">${(winner.ctr * 100).toFixed(2)} %</td></tr>
      <tr><td style="padding:6px 0;color:#a8a29e">CTR kontroll</td><td style="padding:6px 0;text-align:right">${winner.controlCtr != null ? (winner.controlCtr * 100).toFixed(2) + " %" : "—"}</td></tr>
      <tr><td style="padding:6px 0;color:#a8a29e">Lift</td><td style="padding:6px 0;text-align:right">${escapeHtml(liftPct)}</td></tr>
      <tr><td style="padding:6px 0;color:#a8a29e">p-verdi</td><td style="padding:6px 0;text-align:right">${escapeHtml(pValueLabel)}</td></tr>
      <tr><td style="padding:6px 0;color:#a8a29e">Søk vinner</td><td style="padding:6px 0;text-align:right">${winner.searches}</td></tr>
      ${rolloutBaseline ? `
      <tr><td colspan="2" style="padding:10px 0 4px 0;color:#D4AF37;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Rullet ut som ny baseline</td></tr>
      <tr><td style="padding:6px 0;color:#a8a29e">personalized</td><td style="padding:6px 0;text-align:right">${rolloutBaseline.personalized}</td></tr>
      <tr><td style="padding:6px 0;color:#a8a29e">fts</td><td style="padding:6px 0;text-align:right">${rolloutBaseline.fts}</td></tr>
      <tr><td style="padding:6px 0;color:#a8a29e">trigram</td><td style="padding:6px 0;text-align:right">${rolloutBaseline.trigram}</td></tr>
      ` : ""}
    </table>
    <p style="margin:16px 0 0 0"><a href="${escapeHtml(link)}" style="color:#D4AF37;font-weight:600;text-decoration:none">Åpne søke-analyse →</a></p>
    <hr style="border:none;border-top:1px solid #292524;margin:20px 0" />
    <div style="font-size:10px;color:#78716c">MatrixCORE · automatisk AB-auto-stopp (α=${SEARCH_AB_SIGNIFICANCE_ALPHA}, min ${SEARCH_AB_MIN_SAMPLE_PER_VARIANT} søk/variant). Skru av per eksperiment i editoren.</div>
  </div>
</body></html>`;
    await sendGenericEmail({
      to: adminEmail,
      subject: `[MatrixCORE] ${title}`,
      html,
      type: "search_ab_auto_stop",
      relatedEntityType: "search_ab_experiment",
      relatedEntityId: experimentId,
      metadata: {
        experimentId,
        winnerKey: winner.variantKey,
        pValue: winner.pValue,
        lift: winner.lift,
      },
    });
  } catch (err) {
    logger.warn(TAG, "email failed", {
      experimentId, err: err instanceof Error ? err.message : String(err),
    });
  }
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
