// Task #662 — Daglig kvalitets-overvåker for novelty-rapporter.
//
// Quality-stats-endepunktet eksponerer `novelty.percentages.red` og
// `autoRegenSuccess`-raten, men ingenting varslet redaksjonen automatisk
// når kvaliteten droppet. Denne jobben kjører én gang per døgn fra
// scheduleren, leser samme datavindu (siste 7 dager) som
// `/api/admin/article-hub/quality-stats`, og varsler Orb + admin
// (e-post via Resend) når enten:
//
//   - andelen røde rapporter overstiger `noveltyRedAlertPct` (default 30 %)
//   - auto-regen-suksessraten faller under `autoRegenSuccessFloor`
//     (default 50 %, kun hvis det er gjort minst ett forsøk)
//
// Cooldown håndteres via `orb_notifications`-tabellen — en alarm av
// samme type blokkeres så lenge det finnes en rad av samme type
// innenfor `noveltyAlertCooldownHours` (default 24t), uavhengig av om
// raden er lest eller ikke. Tidsbasert cooldown forhindrer spam selv
// når admin akkurat har kvittert ut forrige varsel manuelt.
//
// Hele jobben er typesikker, kaster aldri ut av call-site, og logger
// gjennom standard `logger`-modulen.

import { and, gte, isNotNull } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { articles, pipelineSettings } from "@shared/schema";
import type { NoveltyReport } from "@shared/schema";
import {
  aggregateQualityStats,
  buildNoveltyWindow,
  type QualityStatsResponse,
} from "../routes/article-hub";

const LOOKBACK_DAYS = 7;
const ROW_LIMIT = 2000;
const DEFAULT_RED_ALERT_PCT = 0.30;
const DEFAULT_AUTO_REGEN_FLOOR = 0.50;
const DEFAULT_COOLDOWN_HOURS = 24;
// Beskytter mot støy ved svært små vinduer (en enkelt rød rapport på 2
// totale skal ikke utløse varsel selv om %-en er høy). Match-pakka skal
// uansett være meningsfull for redaksjonen før vi maser.
const MIN_NOVELTY_TOTAL_FOR_ALERT = 5;
const MIN_AUTO_REGEN_ATTEMPTS_FOR_ALERT = 3;

export type NoveltyAlertKind =
  | "novelty_red_high"
  | "auto_regen_low";

export interface NoveltyAlertCandidate {
  kind: NoveltyAlertKind;
  /** Andel mellom 0 og 1 for sammenligning mot terskelen. */
  observed: number;
  /** Terskelen (0–1) som ble passert. */
  threshold: number;
  title: string;
  message: string;
}

export interface NoveltyAlertEvaluation {
  candidates: NoveltyAlertCandidate[];
  /** Råaggregatet vi tok beslutning på — gjøres tilgjengelig for testing. */
  stats: QualityStatsResponse;
}

function pctLabel(value: number): string {
  return `${(value * 100).toFixed(1)} %`;
}

/** Pure helper som tar en allerede aggregert quality-stats-rapport og
 *  evaluerer hvilke terskler som er passert. Eksportert slik at den kan
 *  testes uten DB.
 *
 *  - `redAlertPct` og `autoRegenFloor` er i intervallet [0,1].
 *  - Vi krever et minimum av rapporter / forsøk før vi varsler — små
 *    vinduer gir falske positive ellers.
 *  - `auto_regen_low` ignorerer `autoRegenAttempted === 0` slik at vi
 *    ikke varsler om en rate på 0/0.
 */
export function evaluateNoveltyAlerts(
  stats: QualityStatsResponse,
  thresholds: { redAlertPct: number; autoRegenFloor: number },
): NoveltyAlertCandidate[] {
  const candidates: NoveltyAlertCandidate[] = [];
  const { novelty } = stats;

  const redPct = novelty.total > 0 ? novelty.counts.red / novelty.total : 0;
  if (
    novelty.total >= MIN_NOVELTY_TOTAL_FOR_ALERT &&
    redPct > thresholds.redAlertPct
  ) {
    candidates.push({
      kind: "novelty_red_high",
      observed: redPct,
      threshold: thresholds.redAlertPct,
      title: `For mange røde novelty-rapporter (${pctLabel(redPct)})`,
      message:
        `Andelen røde novelty-rapporter de siste ${stats.filters.days} dagene` +
        ` er ${pctLabel(redPct)} (${novelty.counts.red} av ${novelty.total}),` +
        ` over terskelen på ${pctLabel(thresholds.redAlertPct)}.` +
        ` Vurder å justere artikkel-novelty-terskelen eller refresh-strategien` +
        ` før hele klynger blir lavkvalitets-innhold.`,
    });
  }

  if (novelty.autoRegenAttempted >= MIN_AUTO_REGEN_ATTEMPTS_FOR_ALERT) {
    const successRate = novelty.autoRegenSuccess / novelty.autoRegenAttempted;
    if (successRate < thresholds.autoRegenFloor) {
      candidates.push({
        kind: "auto_regen_low",
        observed: successRate,
        threshold: thresholds.autoRegenFloor,
        title: `Auto-regen lykkes sjelden (${pctLabel(successRate)})`,
        message:
          `Auto-regen av intro/konklusjon lyktes bare i ${novelty.autoRegenSuccess}` +
          ` av ${novelty.autoRegenAttempted} forsøk siste ${stats.filters.days} dager` +
          ` (${pctLabel(successRate)}, under terskel ${pctLabel(thresholds.autoRegenFloor)}).` +
          ` Sjekk om embeddings-modellen eller forfatter-prompten har endret` +
          ` seg, og vurder å heve novelty-terskelen midlertidig.`,
      });
    }
  }

  return candidates;
}

interface CooldownRow {
  count: number;
}

/** Cooldown via `orb_notifications` — vi sjekker om det finnes en
 *  varsel av samme type innenfor cooldown-vinduet, uavhengig av om
 *  varselet er lest eller ikke. Tidsbasert cooldown forhindrer spam
 *  selv om admin akkurat har kvittert ut forrige varsel.
 *
 *  Task #666 — manuell ack via admin (`acknowledged_at IS NOT NULL`)
 *  nullstiller derimot cooldown bevisst, slik at en operatør kan
 *  re-armere varselet umiddelbart etter å ha håndtert årsaken. Dette
 *  bryter ikke regresjonen for `read=true`-varianten (Task #662): bare
 *  rader som er eksplisitt ack'et fra Article Hub teller som "håndtert".
 *
 *  Ved DB-feil antar vi "ikke i cooldown" for ikke å skjule alvorlige
 *  alarmer pga. transient feil; vi logger varselen som warning. */
export async function isInCooldown(
  type: NoveltyAlertKind,
  hours: number,
): Promise<boolean> {
  const safeHours = Math.max(1, Math.min(hours, 24 * 30));
  try {
    const rows = (await db.execute(sql`
      SELECT COUNT(*)::int AS count
      FROM orb_notifications
      WHERE type = ${type}
        AND acknowledged_at IS NULL
        AND created_at > NOW() - (${safeHours} || ' hours')::interval
    `)).rows as unknown as CooldownRow[];
    return Number(rows[0]?.count ?? 0) > 0;
  } catch (err) {
    logger.warn("NoveltyQualityAlerts", "Cooldown-sjekk feilet — antar ikke i cooldown", {
      type,
      error: String(err),
    });
    return false;
  }
}

interface DispatchOutcome {
  orb: boolean;
  adminNotification: boolean;
  email: boolean;
}

async function dispatchAlert(
  alert: NoveltyAlertCandidate,
): Promise<DispatchOutcome> {
  const outcome: DispatchOutcome = { orb: false, adminNotification: false, email: false };

  // 1) Orb-varsel — ensureOrbTables sikrer at tabellen finnes.
  try {
    const { createOrbNotification, ensureOrbTables } = await import("../orb-memory");
    await ensureOrbTables();
    await createOrbNotification(
      alert.kind,
      alert.title,
      alert.message,
      "warning",
      {
        observed: alert.observed,
        threshold: alert.threshold,
      },
    );
    outcome.orb = true;
  } catch (err) {
    logger.error("NoveltyQualityAlerts", "Orb-varsel feilet", {
      kind: alert.kind,
      error: String(err),
    });
  }

  // 2) Admin-notifikasjon (vises i admin-shell, broadcaster ikke som critical).
  try {
    const { createAdminNotification } = await import("../notifications");
    await createAdminNotification(
      "article_review",
      alert.title,
      alert.message,
      "/admin/_shell/article-hub",
    );
    outcome.adminNotification = true;
  } catch (err) {
    logger.error("NoveltyQualityAlerts", "Admin-varsel feilet", {
      kind: alert.kind,
      error: String(err),
    });
  }

  // 3) E-post via Resend til ADMIN_EMAIL. Best-effort: hvis Resend ikke
  //    er konfigurert eller env mangler, logger vi varsel som warning.
  const adminEmail = process.env.ADMIN_EMAIL;
  if (adminEmail) {
    try {
      const { sendGenericEmail } = await import("../email");
      const html = buildAlertEmailHtml(alert);
      const subject = `[MatrixCORE] ${alert.title}`;
      const result = await sendGenericEmail({
        to: adminEmail,
        subject,
        html,
        type: `quality_alert_${alert.kind}`,
        relatedEntityType: "article_quality",
        metadata: {
          kind: alert.kind,
          observed: alert.observed,
          threshold: alert.threshold,
        },
      });
      outcome.email = result.ok;
      if (!result.ok) {
        logger.warn("NoveltyQualityAlerts", "E-post-utsending feilet", {
          kind: alert.kind,
          error: result.error,
        });
      }
    } catch (err) {
      logger.error("NoveltyQualityAlerts", "E-post-utsending kastet", {
        kind: alert.kind,
        error: String(err),
      });
    }
  } else {
    logger.warn("NoveltyQualityAlerts", "Hopper over e-post — ADMIN_EMAIL er ikke satt", {
      kind: alert.kind,
    });
  }

  return outcome;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildAlertEmailHtml(alert: NoveltyAlertCandidate): string {
  const observed = pctLabel(alert.observed);
  const threshold = pctLabel(alert.threshold);
  // E-postklienter rendrer ikke relative URL-er, så vi bygger en
  // absolutt lenke til Article Hub. PUBLIC_BASE_URL settes i prod;
  // fallback matcher konvensjonen i resten av server/email.ts.
  const baseUrl = (process.env.PUBLIC_BASE_URL || "https://betakaroten.plus").replace(/\/+$/, "");
  const articleHubUrl = `${baseUrl}/admin/_shell/article-hub`;
  return `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#0c0a09;color:#fafaf9;margin:0;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#1c1917;border:1px solid #292524;padding:24px">
    <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#D4AF37;margin-bottom:8px">Innholds-kvalitet · varsel</div>
    <h1 style="margin:0 0 12px 0;font-size:18px;color:#fafaf9">${escapeHtml(alert.title)}</h1>
    <p style="margin:0 0 16px 0;color:#d6d3d1;line-height:1.5;white-space:pre-wrap">${escapeHtml(alert.message)}</p>
    <table style="width:100%;border-collapse:collapse;margin:16px 0;color:#d6d3d1;font-size:13px">
      <tr><td style="padding:6px 0;color:#a8a29e">Observert</td><td style="padding:6px 0;text-align:right">${escapeHtml(observed)}</td></tr>
      <tr><td style="padding:6px 0;color:#a8a29e">Terskel</td><td style="padding:6px 0;text-align:right">${escapeHtml(threshold)}</td></tr>
    </table>
    <p style="margin:16px 0 0 0"><a href="${escapeHtml(articleHubUrl)}" style="color:#D4AF37;font-weight:600;text-decoration:none">Åpne Article Hub →</a></p>
    <hr style="border:none;border-top:1px solid #292524;margin:20px 0" />
    <div style="font-size:10px;color:#78716c">MatrixCORE · automatisk kvalitets-varsel. Endre terskler under Innstillinger → Pipeline.</div>
  </div>
</body></html>`;
}

interface ProcessNoveltyAlertsResult {
  evaluated: number;
  dispatched: number;
  skipped: number;
  failed: number;
}

/** Hovedjobb: leser quality-stats for siste 7 dager, evaluerer mot
 *  konfigurerbare terskler og varsler Orb + admin når terskler passeres.
 *  Trygg å kalle uten state-state — feiler aldri i call-site. */
export async function processNoveltyQualityAlerts(): Promise<ProcessNoveltyAlertsResult> {
  const result: ProcessNoveltyAlertsResult = {
    evaluated: 0,
    dispatched: 0,
    skipped: 0,
    failed: 0,
  };

  try {
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    const redAlertPct = clampUnit(settings?.noveltyRedAlertPct ?? DEFAULT_RED_ALERT_PCT);
    const autoRegenFloor = clampUnit(settings?.autoRegenSuccessFloor ?? DEFAULT_AUTO_REGEN_FLOOR);
    const cooldownHours = Math.max(
      1,
      settings?.noveltyAlertCooldownHours ?? DEFAULT_COOLDOWN_HOURS,
    );

    // Bruker samme UTC-kalenderbaserte vindu som
    // `/api/admin/article-hub/quality-stats` slik at scheduler-jobben
    // alltid evaluerer på det samme datasettet som UI-en viser
    // (forhindrer drift rundt døgnskifter).
    const { startUtcMs } = buildNoveltyWindow(LOOKBACK_DAYS);
    const since = new Date(startUtcMs);

    const rows = await db
      .select({
        id: articles.id,
        noveltyReport: articles.noveltyReport,
        widgetSuggestions: articles.widgetSuggestions,
      })
      .from(articles)
      .where(and(gte(articles.updatedAt, since), isNotNull(articles.noveltyReport)))
      .limit(ROW_LIMIT);

    const stats = aggregateQualityStats(
      rows.map((r) => ({
        id: r.id,
        noveltyReport: r.noveltyReport as NoveltyReport | null,
        widgetSuggestions: r.widgetSuggestions,
      })),
      { days: LOOKBACK_DAYS, clusterId: null, categoryId: null },
    );

    const candidates = evaluateNoveltyAlerts(stats, {
      redAlertPct,
      autoRegenFloor,
    });
    result.evaluated = candidates.length;

    for (const candidate of candidates) {
      const cooldown = await isInCooldown(candidate.kind, cooldownHours);
      if (cooldown) {
        result.skipped += 1;
        continue;
      }
      const outcome = await dispatchAlert(candidate);
      // Vi regner varselet som dispatched dersom minst én kanal lyktes —
      // Orb-kanalen holder uansett historikk og kommer alltid til admin-UI.
      if (outcome.orb || outcome.adminNotification || outcome.email) {
        result.dispatched += 1;
      } else {
        result.failed += 1;
      }
    }

    if (candidates.length > 0) {
      logger.info(
        "NoveltyQualityAlerts",
        `Evaluert ${candidates.length} kandidat(er) — dispatched:${result.dispatched} skipped:${result.skipped} failed:${result.failed}`,
      );
    }
  } catch (err) {
    logger.error("NoveltyQualityAlerts", "Hovedjobb feilet", { error: String(err) });
  }

  return result;
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}
