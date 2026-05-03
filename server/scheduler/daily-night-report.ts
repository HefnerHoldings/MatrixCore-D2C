// Task #706 — Daglig natt-rapport per front (06:00 Europe/Oslo).
//
// Bygger én rapport per aktiv front med aggregat for siste 24 timer:
//   - Auto-publiserte artikler (status='published', sortert m/ aiQualityScore)
//   - Ad-studio render-jobber (videoRenderJobs) — ok / failed
//   - Flow-runs (automationRuns kind='automation_flow') — totalt + feilet
//   - Topp 3 autopilot-hypoteser (testHypotheses, høyest confidenceScore)
//   - Røde varsler: aiPulseInsights severity='critical', failed payments,
//     mistenkelige ordre (fraudScore >= 70)
//
// Rapporten sendes per e-post til ADMIN_EMAIL + abonnerte portal-brukere
// (filtrert på modul-tilgang). Kopi lagres i automation_runs (kind=
// 'daily_night_report') for historikk. Ærlig "Ingenting å rapportere"
// hvis alt er stille — ingen falske positiver.
//
// Cooldown: én rad per front per Oslo-dato i automation_runs. Selve
// jobben gates til Oslo-time === 6 (matcher 06:00-vinduet).

import { logger } from "../logger";

interface ArticleRow {
  id: string;
  title: string;
  slug: string;
  publishedAt: Date | null;
  aiQualityScore: number | null;
}

interface AdJobCounts {
  total: number;
  ok: number;
  failed: number;
  campaigns: Array<{ campaignId: string | null; failed: number; total: number }>;
}

interface FlowRunCounts {
  total: number;
  failed: number;
  failures: Array<{ referenceId: string; errorMessage: string | null }>;
}

interface HypothesisRow {
  id: string;
  hypothesis: string;
  variable: string;
  confidenceScore: number | null;
  status: string;
}

interface RedAlert {
  kind: "quality" | "stock" | "payment" | "fraud";
  title: string;
  detail: string;
}

interface DesignProgressFrontRow {
  frontId: string;
  frontName: string;
  total: number;
  configured: number;
  placeholder: number;
  percent: number;
}

interface DesignProgressAggregate {
  overallPercent: number;
  totalFronts: number;
  // Topp-N (3) fronter som mangler mest design — sortert lavest %, så
  // høyest antall placeholder-slots. Fronter uten registrerte slots
  // utelates (ingen meningsfull "mangler"-melding).
  topMissing: Array<{ frontName: string; percent: number; placeholder: number; total: number }>;
  byFrontId: Record<string, DesignProgressFrontRow>;
}

/**
 * Per-front-scoped design-fremdrift som lagres på rapport og persisteres
 * i automation_runs.details. Konsernvisning (overallPercent + topMissing)
 * fylles KUN ut for default-fronten (admin/superadmin-konteksten); for
 * partner-fronter er disse `null`/`[]` slik at andre fronters navn og
 * status aldri lekker til partner-mottakere via e-post eller historikk.
 */
interface DesignProgressForReport {
  ownPercent: number | null;
  ownTotal: number;
  ownConfigured: number;
  ownPlaceholder: number;
  overallPercent: number | null;
  totalFronts: number;
  topMissing: Array<{ frontName: string; percent: number; placeholder: number; total: number }>;
}

interface FrontReport {
  frontId: string;
  frontName: string;
  windowStart: Date;
  windowEnd: Date;
  articles: ArticleRow[];
  adJobs: AdJobCounts;
  flowRuns: FlowRunCounts;
  hypotheses: HypothesisRow[];
  alerts: RedAlert[];
  designProgress: DesignProgressForReport;
  isQuiet: boolean;
}

interface SubscriberRecipient {
  email: string;
  modules: Set<string>;
  campaignIds: Set<string>;
  hasUnscopedCampaigns: boolean;
}

let lastNightReportRunDate: string | null = null;

function osloDateAndHour(): { osloDate: string; osloHour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Oslo",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    osloDate: `${get("year")}-${get("month")}-${get("day")}`,
    osloHour: parseInt(get("hour"), 10),
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Aggregerer design-fremdrift på samme måte som
 * GET /api/admin/design-progress (gjenbruker `summarizeFrontProgress` +
 * `aggregateOverallPercent`). Kjøres én gang per nattrapport-runde slik
 * at hver front-rapport får samme tall uten ekstra DB-spørringer ved
 * render.
 */
async function aggregateDesignProgress(): Promise<DesignProgressAggregate> {
  const { db } = await import("../db");
  const { eq, inArray } = await import("drizzle-orm");
  const { fronts, frontDesignProgress } = await import("@shared/schema");
  const { summarizeFrontProgress, aggregateOverallPercent } = await import(
    "../services/design-progress-scanner"
  );

  const allFronts = await db.select({
    id: fronts.id,
    name: fronts.name,
  }).from(fronts).where(eq(fronts.isActive, true));

  const rows = allFronts.length
    ? await db.select({
        frontId: frontDesignProgress.frontId,
        surface: frontDesignProgress.surface,
        slotId: frontDesignProgress.slotId,
        status: frontDesignProgress.status,
      }).from(frontDesignProgress)
        .where(inArray(frontDesignProgress.frontId, allFronts.map((f) => f.id)))
    : [];

  const byFront = new Map<string, { surface: string; slotId: string; status: "configured" | "placeholder" }[]>();
  for (const r of rows) {
    const arr = byFront.get(r.frontId) ?? [];
    const status: "configured" | "placeholder" =
      r.status === "configured" ? "configured" : "placeholder";
    arr.push({ surface: r.surface, slotId: r.slotId, status });
    byFront.set(r.frontId, arr);
  }

  const summaries = allFronts.map((f) => {
    const s = summarizeFrontProgress(f.id, byFront.get(f.id) ?? []);
    return { ...s, frontName: f.name };
  });
  const overallPercent = aggregateOverallPercent(summaries);

  const topMissing = summaries
    .filter((s) => s.total > 0 && s.placeholder > 0)
    .sort((a, b) => a.percent - b.percent || b.placeholder - a.placeholder)
    .slice(0, 3)
    .map((s) => ({
      frontName: s.frontName,
      percent: s.percent,
      placeholder: s.placeholder,
      total: s.total,
    }));

  const byFrontId: Record<string, DesignProgressFrontRow> = {};
  for (const s of summaries) {
    byFrontId[s.frontId] = {
      frontId: s.frontId,
      frontName: s.frontName,
      total: s.total,
      configured: s.configured,
      placeholder: s.placeholder,
      percent: s.percent,
    };
  }

  return { overallPercent, totalFronts: summaries.length, topMissing, byFrontId };
}

async function aggregateForFront(
  frontId: string,
  frontName: string,
  isDefaultFront: boolean,
  windowStart: Date,
  windowEnd: Date,
  designAggregate: DesignProgressAggregate,
): Promise<FrontReport> {
  const { db } = await import("../db");
  const { sql, and, eq, gte, lte, desc, isNotNull } = await import("drizzle-orm");
  const {
    articles,
    videoRenderJobs,
    automationRuns,
    automationFlows,
    testHypotheses,
    aiPulseInsights,
    orders,
    payments,
  } = await import("@shared/schema");

  // Artikler har ikke frontId — attribueres til default-fronten for å unngå
  // dobbel-telling. Ikke-default fronter får tom artikkel-seksjon.
  let articleRows: ArticleRow[] = [];
  if (isDefaultFront) {
    const rows = await db.select({
      id: articles.id,
      title: articles.title,
      slug: articles.slug,
      publishedAt: articles.publishedAt,
      aiQualityScore: articles.aiQualityScore,
    }).from(articles)
      .where(and(
        eq(articles.status, "published"),
        isNotNull(articles.publishedAt),
        gte(articles.publishedAt, windowStart),
        lte(articles.publishedAt, windowEnd),
      ))
      .orderBy(desc(articles.publishedAt))
      .limit(20);
    articleRows = rows;
  }

  // Ad-studio render-jobber per front. Task #717 la til front_id på
  // ad_campaigns; video_render_jobs arver via campaign_id-koblingen.
  // Kampanjer uten front_id (gamle rader / null) tilskrives default-fronten
  // for ikke å bli usynlige. Render-jobber uten campaign_id tilskrives også
  // default-fronten siden det ikke finnes annen attribusjon.
  let adCounts: AdJobCounts = { total: 0, ok: 0, failed: 0, campaigns: [] };
  {
    const rows = await db.execute(sql`
      SELECT v.status AS status,
             v.campaign_id AS campaign_id,
             c.front_id AS campaign_front_id
      FROM video_render_jobs v
      LEFT JOIN ad_campaigns c ON c.id = v.campaign_id
      WHERE v.created_at >= ${windowStart} AND v.created_at <= ${windowEnd}
    `);
    type AdRow = { status: string; campaign_id: string | null; campaign_front_id: string | null };
    const list = rows.rows as AdRow[];
    const campaignBuckets = new Map<string, { failed: number; total: number }>();
    for (const r of list) {
      // Effektiv front: kampanjens front_id, eller default-fronten når null.
      const effectiveFront = r.campaign_front_id ?? (isDefaultFront ? frontId : null);
      // Render-jobber uten kampanje-kobling regnes som default-front også.
      const orphanGoesToDefault = r.campaign_id === null && isDefaultFront;
      const belongsToThisFront = effectiveFront === frontId || orphanGoesToDefault;
      if (!belongsToThisFront) continue;
      adCounts.total++;
      if (r.status === "failed" || r.status === "error") adCounts.failed++;
      else if (r.status === "completed" || r.status === "ok" || r.status === "succeeded") adCounts.ok++;
      const key = r.campaign_id ?? "(uten kampanje)";
      const b = campaignBuckets.get(key) ?? { failed: 0, total: 0 };
      b.total++;
      if (r.status === "failed" || r.status === "error") b.failed++;
      campaignBuckets.set(key, b);
    }
    // Behold ALLE bøtter slik at per-mottaker filtrering kan beregne
    // korrekte total/ok/failed for det subset av kampanjer brukeren har
    // tilgang til. Topp-N visning av feilede kampanjer skjer i renderingen.
    adCounts.campaigns = Array.from(campaignBuckets.entries())
      .map(([campaignId, v]) => ({ campaignId: campaignId === "(uten kampanje)" ? null : campaignId, ...v }))
      .sort((a, b) => b.failed - a.failed || b.total - a.total);
  }

  // Flow-runs: automationRuns kind='automation_flow' for denne fronten.
  let flowRuns: FlowRunCounts = { total: 0, failed: 0, failures: [] };
  {
    const rows = await db.select({
      id: automationRuns.id,
      referenceId: automationRuns.referenceId,
      status: automationRuns.status,
      errorMessage: automationRuns.errorMessage,
    }).from(automationRuns)
      .where(and(
        eq(automationRuns.kind, "automation_flow"),
        eq(automationRuns.frontId, frontId),
        gte(automationRuns.startedAt, windowStart),
        lte(automationRuns.startedAt, windowEnd),
      ));
    flowRuns.total = rows.length;
    const failedRows = rows.filter((r) => r.status === "failed");
    flowRuns.failed = failedRows.length;
    flowRuns.failures = failedRows.slice(0, 5).map((r) => ({
      referenceId: r.referenceId,
      errorMessage: r.errorMessage,
    }));

    // Resolve flow-navn for de feilede.
    if (flowRuns.failures.length > 0) {
      const ids = flowRuns.failures.map((f) => f.referenceId);
      const flows = await db.select({ id: automationFlows.id, name: automationFlows.name })
        .from(automationFlows)
        .where(sql`${automationFlows.id} = ANY(${ids})`);
      const nameById = new Map(flows.map((f) => [f.id, f.name]));
      flowRuns.failures = flowRuns.failures.map((f) => ({
        referenceId: nameById.get(f.referenceId) ?? f.referenceId,
        errorMessage: f.errorMessage,
      }));
    }
  }

  // Topp 3 hypoteser. Ingen frontId — vi viser system-bredt på default-front.
  let hypotheses: HypothesisRow[] = [];
  if (isDefaultFront) {
    const rows = await db.select({
      id: testHypotheses.id,
      hypothesis: testHypotheses.hypothesis,
      variable: testHypotheses.variable,
      confidenceScore: testHypotheses.confidenceScore,
      status: testHypotheses.status,
    }).from(testHypotheses)
      .where(sql`${testHypotheses.status} IN ('pending', 'active') AND ${testHypotheses.confidenceScore} IS NOT NULL`)
      .orderBy(desc(testHypotheses.confidenceScore))
      .limit(3);
    hypotheses = rows;
  }

  // Røde varsler.
  const alerts: RedAlert[] = [];

  // 1) Kvalitets-/system-varsler fra ai_pulse_insights severity='alert'
  //    siste 24t. (Severity-enum i intelligence-skjemaet er
  //    "info" | "warn" | "alert" — "alert" er det høyeste nivået og
  //    tilsvarer "rødt varsel" i task-spec.)
  {
    const rows = await db.select({
      title: aiPulseInsights.title,
      message: aiPulseInsights.message,
      signalType: aiPulseInsights.signalType,
    }).from(aiPulseInsights)
      .where(and(
        eq(aiPulseInsights.severity, "alert"),
        gte(aiPulseInsights.createdAt, windowStart),
        sql`(${aiPulseInsights.frontId} = ${frontId} OR ${aiPulseInsights.frontId} IS NULL)`,
      ))
      .limit(5);
    for (const r of rows) {
      alerts.push({
        kind: "quality",
        title: r.title,
        detail: r.message,
      });
    }
  }

  // 2) Mistenkelige ordre (fraudScore >= 70 eller composite >= 70).
  {
    const rows = await db.execute(sql`
      SELECT id, email, fraud_score, composite_fraud_score
      FROM orders
      WHERE created_at >= ${windowStart} AND created_at <= ${windowEnd}
        AND front_id = ${frontId}
        AND (fraud_score >= 70 OR composite_fraud_score >= 70)
      ORDER BY GREATEST(COALESCE(fraud_score, 0), COALESCE(composite_fraud_score, 0)) DESC
      LIMIT 5
    `);
    type FraudRow = { id: string; email: string; fraud_score: number | null; composite_fraud_score: number | null };
    for (const r of rows.rows as FraudRow[]) {
      const score = Math.max(r.fraud_score ?? 0, r.composite_fraud_score ?? 0);
      alerts.push({
        kind: "fraud",
        title: `Høy fraud-score: ${score}`,
        detail: `Ordre ${r.id.slice(0, 8)} (${r.email})`,
      });
    }
  }

  // 3) Feilet betaling: payments status='failed' siste 24t per front.
  {
    const failedPayments = await db.execute(sql`
      SELECT COUNT(*)::int AS n
      FROM payments
      WHERE created_at >= ${windowStart} AND created_at <= ${windowEnd}
        AND front_id = ${frontId}
        AND status = 'failed'
    `);
    const n = (failedPayments.rows[0] as { n: number } | undefined)?.n ?? 0;
    if (n > 0) {
      alerts.push({
        kind: "payment",
        title: `${n} feilede betalinger siste 24t`,
        detail: "Sjekk Finans-konsoll for detaljer.",
      });
    }
  }

  // 4) Lav lager: aggreges per front via warehouses.front_id (Task #717).
  //    Lager på warehouses uten front_id arves til default-fronten for å
  //    være bakoverkompatibelt. Aggregerer på SKU-nivå.
  {
    const lowStock = await db.execute(sql`
      SELECT s.sku AS sku, SUM(s.quantity)::int AS qty
      FROM stock_per_warehouse s
      JOIN warehouses w ON w.id = s.warehouse_id
      WHERE (w.front_id = ${frontId})
         OR (w.front_id IS NULL AND ${isDefaultFront})
      GROUP BY s.sku
      HAVING SUM(s.quantity) <= 5
      LIMIT 10
    `);
    type LowStockRow = { sku: string; qty: number };
    const lowList = lowStock.rows as LowStockRow[];
    if (lowList.length > 0) {
      alerts.push({
        kind: "stock",
        title: `${lowList.length} SKU med lav lagerbeholdning (≤ 5)`,
        detail: lowList.slice(0, 5).map((r) => `${r.sku}: ${r.qty}`).join(", "),
      });
    }
  }

  const isQuiet =
    articleRows.length === 0 &&
    adCounts.total === 0 &&
    flowRuns.total === 0 &&
    hypotheses.length === 0 &&
    alerts.length === 0;

  // Bygg per-rapport-scoped design-fremdrift. Konsernvisningen
  // (overallPercent + topMissing) bare for default-fronten — partner-
  // fronter får aldri se andre fronters navn/status.
  const ownRow = designAggregate.byFrontId[frontId] ?? null;
  const designProgress: DesignProgressForReport = {
    ownPercent: ownRow && ownRow.total > 0 ? ownRow.percent : null,
    ownTotal: ownRow?.total ?? 0,
    ownConfigured: ownRow?.configured ?? 0,
    ownPlaceholder: ownRow?.placeholder ?? 0,
    overallPercent: isDefaultFront ? designAggregate.overallPercent : null,
    totalFronts: isDefaultFront ? designAggregate.totalFronts : 0,
    topMissing: isDefaultFront ? designAggregate.topMissing : [],
  };

  return {
    frontId,
    frontName,
    windowStart,
    windowEnd,
    articles: articleRows,
    adJobs: adCounts,
    flowRuns,
    hypotheses,
    alerts,
    designProgress,
    isQuiet,
  };
}

function fmtTime(d: Date): string {
  return new Intl.DateTimeFormat("nb-NO", {
    timeZone: "Europe/Oslo",
    day: "2-digit", month: "2-digit",
    hour: "2-digit", minute: "2-digit",
  }).format(d);
}

interface RenderOptions {
  // Hvilke seksjoner som skal være med (modul-filter for partner-versjon).
  // Hvis null → alle seksjoner (admin-versjon).
  modules: Set<string> | null;
  campaignIds: Set<string> | null;
  hasUnscopedCampaigns: boolean;
}

function shouldShowSection(section: "artikler" | "kampanjer" | "salg" | "svindel" | "varsler", opts: RenderOptions): boolean {
  if (opts.modules === null) return true;
  return opts.modules.has(section);
}

function filterAdJobsForRecipient(adJobs: AdJobCounts, opts: RenderOptions): AdJobCounts {
  if (opts.modules === null) return adJobs;
  if (opts.hasUnscopedCampaigns || opts.campaignIds === null || opts.campaignIds.size === 0) {
    return adJobs;
  }
  const campaigns = adJobs.campaigns.filter((c) => c.campaignId && opts.campaignIds!.has(c.campaignId));
  // Re-aggregate counts based on filtered campaign list.
  let total = 0;
  let failed = 0;
  for (const c of campaigns) {
    total += c.total;
    failed += c.failed;
  }
  return { total, failed, ok: Math.max(0, total - failed), campaigns };
}

function renderEmail(report: FrontReport, opts: RenderOptions): { subject: string; html: string } {
  const baseUrl = (process.env.PUBLIC_BASE_URL || "https://betakaroten.plus").replace(/\/+$/, "");
  const dateLabel = new Intl.DateTimeFormat("nb-NO", {
    timeZone: "Europe/Oslo", day: "2-digit", month: "long", year: "numeric",
  }).format(report.windowEnd);

  const sections: string[] = [];

  // Artikler
  if (shouldShowSection("artikler", opts)) {
    if (report.articles.length === 0) {
      sections.push(`
        <h2 style="margin:24px 0 8px 0;font-size:14px;color:#fafaf9">Artikler publisert</h2>
        <p style="margin:0;color:#a8a29e;font-size:12px">Ingen nye auto-publiserte artikler.</p>
      `);
    } else {
      const rows = report.articles.map((a) => `
        <tr>
          <td style="padding:6px 0;color:#d6d3d1">
            <a href="${escapeHtml(`${baseUrl}/artikler/${a.slug}`)}" style="color:#D4AF37;text-decoration:none">${escapeHtml(a.title)}</a>
          </td>
          <td style="padding:6px 0;text-align:right;color:#a8a29e">${a.aiQualityScore ?? "—"}</td>
        </tr>
      `).join("");
      sections.push(`
        <h2 style="margin:24px 0 8px 0;font-size:14px;color:#fafaf9">Artikler publisert (${report.articles.length})</h2>
        <table style="width:100%;border-collapse:collapse;font-size:12px">
          <thead><tr>
            <th style="text-align:left;padding-bottom:6px;color:#78716c;font-weight:500">Tittel</th>
            <th style="text-align:right;padding-bottom:6px;color:#78716c;font-weight:500">Score</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      `);
    }
  }

  // Ad-studio render-jobber (under "kampanjer"-modul).
  if (shouldShowSection("kampanjer", opts)) {
    const adFiltered = filterAdJobsForRecipient(report.adJobs, opts);
    if (adFiltered.total === 0) {
      sections.push(`
        <h2 style="margin:24px 0 8px 0;font-size:14px;color:#fafaf9">Ad-studio render-jobber</h2>
        <p style="margin:0;color:#a8a29e;font-size:12px">Ingen render-jobber siste 24 timer.</p>
      `);
    } else {
      const topFailed = adFiltered.campaigns.filter((c) => c.failed > 0).slice(0, 5);
      const failHtml = topFailed.length > 0
        ? `<ul style="margin:8px 0 0 0;padding-left:18px;color:#d6d3d1;font-size:12px">${
            topFailed.map((c) => `<li>${escapeHtml(c.campaignId ?? "Ukjent kampanje")}: ${c.failed}/${c.total} feilet</li>`).join("")
          }</ul>`
        : "";
      sections.push(`
        <h2 style="margin:24px 0 8px 0;font-size:14px;color:#fafaf9">Ad-studio render-jobber</h2>
        <p style="margin:0;color:#d6d3d1;font-size:12px">${adFiltered.ok} OK · ${adFiltered.failed} feilet · totalt ${adFiltered.total}</p>
        ${failHtml}
      `);
    }

    // Flow-runs også under "kampanjer".
    if (report.flowRuns.total === 0) {
      sections.push(`
        <h2 style="margin:24px 0 8px 0;font-size:14px;color:#fafaf9">Automatiserings-flows</h2>
        <p style="margin:0;color:#a8a29e;font-size:12px">Ingen flow-runs siste 24 timer.</p>
      `);
    } else {
      const failHtml = report.flowRuns.failures.length > 0
        ? `<ul style="margin:8px 0 0 0;padding-left:18px;color:#d6d3d1;font-size:12px">${
            report.flowRuns.failures.map((f) => `<li>${escapeHtml(f.referenceId)}${f.errorMessage ? `: ${escapeHtml(f.errorMessage.slice(0, 140))}` : ""}</li>`).join("")
          }</ul>`
        : "";
      sections.push(`
        <h2 style="margin:24px 0 8px 0;font-size:14px;color:#fafaf9">Automatiserings-flows</h2>
        <p style="margin:0;color:#d6d3d1;font-size:12px">${report.flowRuns.total} kjørt · ${report.flowRuns.failed} feilet</p>
        ${failHtml}
      `);
    }
  }

  // Topp 3 autopilot-hypoteser (under "salg" — kvalitets-/optimeringsdata).
  if (shouldShowSection("salg", opts)) {
    if (report.hypotheses.length === 0) {
      sections.push(`
        <h2 style="margin:24px 0 8px 0;font-size:14px;color:#fafaf9">Autopilot-hypoteser</h2>
        <p style="margin:0;color:#a8a29e;font-size:12px">Ingen aktive hypoteser å vise.</p>
      `);
    } else {
      const rows = report.hypotheses.map((h, i) => `
        <li style="margin:0 0 6px 0;color:#d6d3d1;font-size:12px">
          <strong style="color:#D4AF37">${i + 1}.</strong> ${escapeHtml(h.hypothesis)}
          <span style="color:#78716c">(${escapeHtml(h.variable)} · ${h.confidenceScore?.toFixed(2) ?? "—"})</span>
        </li>
      `).join("");
      sections.push(`
        <h2 style="margin:24px 0 8px 0;font-size:14px;color:#fafaf9">Topp 3 autopilot-hypoteser</h2>
        <ol style="margin:0;padding-left:18px">${rows}</ol>
      `);
    }
  }

  // Røde varsler — vises hvis brukeren har "varsler", "salg" eller "svindel".
  const showAlerts = opts.modules === null
    || opts.modules.has("varsler")
    || opts.modules.has("svindel")
    || opts.modules.has("salg");

  if (showAlerts) {
    const filteredAlerts = report.alerts.filter((a) => {
      if (opts.modules === null) return true;
      if (a.kind === "fraud") return opts.modules.has("svindel") || opts.modules.has("varsler");
      if (a.kind === "payment") return opts.modules.has("salg") || opts.modules.has("varsler");
      return opts.modules.has("varsler");
    });

    if (filteredAlerts.length === 0) {
      sections.push(`
        <h2 style="margin:24px 0 8px 0;font-size:14px;color:#fafaf9">Røde varsler</h2>
        <p style="margin:0;color:#a8a29e;font-size:12px">Ingen kritiske varsler siste 24 timer.</p>
      `);
    } else {
      const rows = filteredAlerts.map((a) => `
        <li style="margin:0 0 8px 0;color:#d6d3d1;font-size:12px">
          <strong style="color:#fafaf9">${escapeHtml(a.title)}</strong><br/>
          <span style="color:#a8a29e">${escapeHtml(a.detail)}</span>
        </li>
      `).join("");
      sections.push(`
        <h2 style="margin:24px 0 8px 0;font-size:14px;color:#fafaf9">Røde varsler (${filteredAlerts.length})</h2>
        <ul style="margin:0;padding-left:18px;list-style:none">${rows}</ul>
      `);
    }
  }

  // Design-fremdrift — vises ALLTID (også på stille netter), siden
  // dette er en oversikts-KPI som ledelsen vil ha uavhengig av aktivitet.
  // Innholdet plukkes fra det forhåndsaggregerte `report.designProgress`
  // (samme tall som /api/admin/design-progress) — ingen ekstra DB-
  // spørringer ved render.
  const designSectionHtml = (() => {
    const dp = report.designProgress;
    // Egen front-linje: alltid vist (mottaker har tilgang til denne fronten).
    const ownLine = dp.ownPercent !== null
      ? `<p style="margin:0;color:#d6d3d1;font-size:12px">Denne fronten: <strong style="color:#fafaf9">${dp.ownPercent}%</strong> ferdig (${dp.ownConfigured}/${dp.ownTotal} slots).</p>`
      : dp.ownTotal === 0
        ? `<p style="margin:0;color:#a8a29e;font-size:12px">Denne fronten har ingen registrerte design-slots ennå.</p>`
        : `<p style="margin:0;color:#a8a29e;font-size:12px">Ingen design-status registrert.</p>`;
    // Konsernvisning: kun for default-fronten (admin/superadmin). For
    // partner-fronter er overallPercent === null og topMissing === [],
    // så ingen andre fronters navn/status renderes.
    let crossFront = "";
    if (dp.overallPercent !== null) {
      const totalLine = dp.totalFronts > 0
        ? `<p style="margin:8px 0 0 0;color:#d6d3d1;font-size:12px">Totalt på tvers av ${dp.totalFronts} ${dp.totalFronts === 1 ? "front" : "fronter"}: <strong style="color:#fafaf9">${dp.overallPercent}%</strong> ferdig.</p>`
        : `<p style="margin:8px 0 0 0;color:#a8a29e;font-size:12px">Ingen aktive fronter med design-slots.</p>`;
      const missingHtml = dp.topMissing.length > 0
        ? `<div style="margin:8px 0 0 0;color:#a8a29e;font-size:11px">Mangler mest:</div>
           <ul style="margin:4px 0 0 0;padding-left:18px;color:#d6d3d1;font-size:12px">${
             dp.topMissing.map((m) => `<li>${escapeHtml(m.frontName)}: ${m.percent}% (${m.placeholder} av ${m.total} mangler)</li>`).join("")
           }</ul>`
        : `<p style="margin:6px 0 0 0;color:#a8a29e;font-size:12px">Ingen fronter mangler design-slots — alt er konfigurert.</p>`;
      crossFront = totalLine + missingHtml;
    }
    return `
      <h2 style="margin:24px 0 8px 0;font-size:14px;color:#fafaf9">Design-fremdrift</h2>
      ${ownLine}
      ${crossFront}
    `;
  })();

  // Hvis alt er stille — kort, ærlig melding (men design-fremdrift
  // vises uansett under).
  let body: string;
  const allEmpty = sections.every((s) => s.includes("Ingen") || s.includes("Ingenting"));
  if (report.isQuiet || allEmpty) {
    body = `
      <p style="margin:0 0 16px 0;color:#d6d3d1;font-size:13px;line-height:1.5">
        Ingenting å rapportere for siste 24 timer (${escapeHtml(fmtTime(report.windowStart))} – ${escapeHtml(fmtTime(report.windowEnd))}).
        Systemet har vært stille.
      </p>
      ${designSectionHtml}
    `;
  } else {
    body = sections.join("") + designSectionHtml;
  }

  const subject = `[MatrixCORE] Natt-rapport ${escapeHtml(report.frontName)} · ${dateLabel}`;
  const html = `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#0c0a09;color:#fafaf9;margin:0;padding:24px">
  <div style="max-width:640px;margin:0 auto;background:#1c1917;border:1px solid #292524;padding:24px">
    <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#D4AF37;margin-bottom:8px">Daglig natt-rapport</div>
    <h1 style="margin:0 0 4px 0;font-size:18px;color:#fafaf9">${escapeHtml(report.frontName)}</h1>
    <div style="font-size:11px;color:#78716c;margin-bottom:8px">${escapeHtml(fmtTime(report.windowStart))} – ${escapeHtml(fmtTime(report.windowEnd))} (Oslo)</div>
    ${body}
    <hr style="border:none;border-top:1px solid #292524;margin:24px 0 12px 0" />
    <div style="font-size:10px;color:#78716c">MatrixCORE · automatisk daglig rapport. Slå av i admin → portal-brukere.</div>
  </div>
</body></html>`;
  return { subject, html };
}

async function loadSubscribers(): Promise<SubscriberRecipient[]> {
  const { db } = await import("../db");
  const { eq, and } = await import("drizzle-orm");
  const { portalUsers, portalUserModules } = await import("@shared/schema");

  const users = await db.select({
    id: portalUsers.id,
    email: portalUsers.email,
  }).from(portalUsers)
    .where(and(eq(portalUsers.active, true), eq(portalUsers.nightReportSubscribed, true)));

  const result: SubscriberRecipient[] = [];
  for (const u of users) {
    const mods = await db.select().from(portalUserModules)
      .where(eq(portalUserModules.userId, u.id));
    const modules = new Set<string>();
    const campaignIds = new Set<string>();
    let hasUnscopedCampaigns = false;
    for (const m of mods) {
      modules.add(m.module);
      if (m.module === "kampanjer") {
        if (m.campaignId) campaignIds.add(m.campaignId);
        else hasUnscopedCampaigns = true;
      }
    }
    if (modules.size > 0) {
      result.push({ email: u.email, modules, campaignIds, hasUnscopedCampaigns });
    }
  }
  return result;
}

export interface NightReportResult {
  fronts: number;
  reportsBuilt: number;
  emailsSent: number;
  emailsFailed: number;
  skipped: number;
}

/** Bygger og sender daglig natt-rapport per aktiv front. Trygg å kalle
 *  flere ganger per dag — automation_runs-rad per (front, oslo-dato)
 *  fungerer som idempotens-lås. Gates til Oslo-time === 6 for å treffe
 *  06:00-vinduet. */
export async function processDailyNightReport(): Promise<NightReportResult> {
  const result: NightReportResult = {
    fronts: 0,
    reportsBuilt: 0,
    emailsSent: 0,
    emailsFailed: 0,
    skipped: 0,
  };

  const { osloDate, osloHour } = osloDateAndHour();
  // Kun i 06:xx-vinduet i Oslo. Resten av timene er no-op.
  if (osloHour !== 6) return result;
  if (lastNightReportRunDate === osloDate) return result;

  try {
    const { db } = await import("../db");
    const { sql, and, eq, gte } = await import("drizzle-orm");
    const { fronts, automationRuns } = await import("@shared/schema");

    const activeFronts = await db.select({
      id: fronts.id,
      name: fronts.name,
      isDefault: fronts.isDefault,
    }).from(fronts)
      .where(eq(fronts.isActive, true));

    result.fronts = activeFronts.length;

    const subscribers = await loadSubscribers();
    const adminEmail = process.env.ADMIN_EMAIL;

    const windowEnd = new Date();
    const windowStart = new Date(windowEnd.getTime() - 24 * 60 * 60 * 1000);

    // Aggreger design-fremdrift én gang per runde — gjenbrukes i alle
    // front-rapporter (ingen ekstra DB-spørringer ved render).
    let designAggregate: DesignProgressAggregate;
    try {
      designAggregate = await aggregateDesignProgress();
    } catch (err) {
      logger.warn("DailyNightReport", "Design-fremdrift-aggregat feilet", { error: String(err) });
      designAggregate = { overallPercent: 0, totalFronts: 0, topMissing: [], byFrontId: {} };
    }

    for (const front of activeFronts) {
      // Cooldown: én rapport per (front, oslo-dato). Samme mønster som
      // novelty-quality-alerts (bruker automation_runs som låstabell).
      const since = new Date(Date.now() - 23 * 60 * 60 * 1000);
      const existing = await db.select({ id: automationRuns.id })
        .from(automationRuns)
        .where(and(
          eq(automationRuns.kind, "daily_night_report"),
          eq(automationRuns.frontId, front.id),
          gte(automationRuns.startedAt, since),
        ))
        .limit(1);
      if (existing.length > 0) {
        result.skipped++;
        continue;
      }

      let report: FrontReport;
      try {
        report = await aggregateForFront(
          front.id,
          front.name,
          front.isDefault === true,
          windowStart,
          windowEnd,
          designAggregate,
        );
        result.reportsBuilt++;
      } catch (err) {
        logger.error("DailyNightReport", `Aggregat feilet for front ${front.name}`, { error: String(err) });
        await db.insert(automationRuns).values({
          kind: "daily_night_report",
          referenceId: front.id,
          frontId: front.id,
          status: "failed",
          errorMessage: String(err),
          details: { osloDate },
        });
        continue;
      }

      // Send admin-versjon (full rapport) til ADMIN_EMAIL.
      const adminRender = renderEmail(report, { modules: null, campaignIds: null, hasUnscopedCampaigns: true });
      const recipients: Array<{ email: string; subject: string; html: string }> = [];
      if (adminEmail) {
        recipients.push({ email: adminEmail, subject: adminRender.subject, html: adminRender.html });
      }

      // Per-abonnent: filtrer på modul-tilgang OG på front-tilgang.
      //
      // Tenant-isolasjon: portal_users har ikke direkte kobling til fronts
      // (frontUsers er for admin-users). Tilgangen er via portalUserModules
      // → ad_campaigns. Task #717 la til front_id på ad_campaigns slik at vi
      // nå kan splitte konkret per front:
      //   - Default-front: alle subscribers får rapporten. Per-mottaker
      //     kampanje-filter (filterAdJobsForRecipient) bevarer gammel adferd
      //     for de som har spesifikke kampanje-grants.
      //   - Partner-front: kun subscribers med minst én kampanje-grant som
      //     faktisk peker på en kampanje med matching front_id mottar
      //     rapporten. "Unscoped" subscribers (uten kampanje-id på modulen)
      //     regnes som admin-bredde og sender kun til default-fronten for å
      //     hindre at en partner får tilsendt en annen partners data.
      const frontCampaignRows = await db.execute(sql`
        SELECT id FROM ad_campaigns WHERE front_id = ${front.id}
      `);
      const frontCampaignIds = new Set(
        (frontCampaignRows.rows as Array<{ id: string }>).map((r) => r.id),
      );

      for (const sub of subscribers) {
        let include = false;
        let scopedCampaignIds: Set<string> = sub.campaignIds;
        if (front.isDefault === true) {
          include = true;
        } else {
          // Partner-front: krev minst én kampanje-grant på akkurat denne fronten.
          const intersection = new Set<string>();
          for (const cid of sub.campaignIds) {
            if (frontCampaignIds.has(cid)) intersection.add(cid);
          }
          if (intersection.size > 0) {
            include = true;
            scopedCampaignIds = intersection;
          }
        }
        if (!include) continue;

        const opts: RenderOptions = {
          modules: sub.modules,
          campaignIds: scopedCampaignIds,
          // På partner-fronter skal "unscoped" ikke bety "se alt" — vi
          // begrenser bestandig til de kampanjene vi nettopp matchet.
          hasUnscopedCampaigns: front.isDefault === true ? sub.hasUnscopedCampaigns : false,
        };
        const r = renderEmail(report, opts);
        recipients.push({ email: sub.email, subject: r.subject, html: r.html });
      }

      // Send.
      const { sendGenericEmail } = await import("../email");
      let sent = 0;
      let failed = 0;
      for (const rcpt of recipients) {
        try {
          const sendResult = await sendGenericEmail({
            to: rcpt.email,
            subject: rcpt.subject,
            html: rcpt.html,
            type: "daily_night_report",
            relatedEntityType: "front",
            relatedEntityId: front.id,
            frontId: front.id,
            metadata: { osloDate, frontName: front.name },
          });
          if (sendResult.ok) {
            sent++;
          } else {
            failed++;
            logger.warn("DailyNightReport", "E-post feilet", {
              front: front.name, to: rcpt.email, error: sendResult.error,
            });
          }
        } catch (err) {
          failed++;
          logger.warn("DailyNightReport", "E-post kastet", {
            front: front.name, to: rcpt.email, error: String(err),
          });
        }
      }
      result.emailsSent += sent;
      result.emailsFailed += failed;

      // Lagre kopi i automation_runs for historikk.
      try {
        await db.insert(automationRuns).values({
          kind: "daily_night_report",
          referenceId: front.id,
          frontId: front.id,
          status: failed > 0 && sent === 0 ? "failed" : "completed",
          errorMessage: failed > 0 ? `${failed} e-post(er) feilet` : null,
          details: {
            osloDate,
            frontName: front.name,
            isQuiet: report.isQuiet,
            articles: report.articles.length,
            adJobsTotal: report.adJobs.total,
            adJobsFailed: report.adJobs.failed,
            flowRunsTotal: report.flowRuns.total,
            flowRunsFailed: report.flowRuns.failed,
            hypotheses: report.hypotheses.length,
            alerts: report.alerts.length,
            // Konsernvisning persisteres KUN for default-fronten —
            // partner-front-rader får null/[] slik at front-scoped admin
            // som ser sin egen historikk aldri kan lese andre fronters
            // navn eller status (jf. tilgangskontroll i
            // GET /api/admin/night-reports/:id).
            designOverallPercent: report.designProgress.overallPercent,
            designTotalFronts: report.designProgress.totalFronts,
            designOwnPercent: report.designProgress.ownPercent,
            designOwnTotal: report.designProgress.ownTotal,
            designOwnConfigured: report.designProgress.ownConfigured,
            designTopMissing: report.designProgress.topMissing,
            recipients: recipients.length,
            sent,
            failed,
            // Selve rapport-HTML (admin-versjonen) for fullstendig historikk.
            html: adminRender.html,
            subject: adminRender.subject,
          },
        });
        // Sett finishedAt manuelt (insert-schema utelater den).
        await db.execute(sql`
          UPDATE automation_runs
          SET finished_at = NOW()
          WHERE kind = 'daily_night_report'
            AND reference_id = ${front.id}
            AND finished_at IS NULL
        `);
      } catch (err) {
        logger.error("DailyNightReport", "Kunne ikke lagre automation_runs-rad", {
          front: front.name, error: String(err),
        });
      }
    }

    lastNightReportRunDate = osloDate;
    logger.info(
      "DailyNightReport",
      `Ferdig: ${result.reportsBuilt}/${result.fronts} fronter, ${result.emailsSent} e-post sendt, ${result.emailsFailed} feilet, ${result.skipped} hoppet over (allerede kjørt)`,
    );
  } catch (err) {
    logger.error("DailyNightReport", "Hoved-jobb feilet", { error: String(err) });
  }

  return result;
}
