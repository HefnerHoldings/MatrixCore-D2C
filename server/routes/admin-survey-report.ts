// Task #846 — Admin-rapport for tilfredshets-undersøkelser.
//
// Per-undersøkelse aggregert rapport (KPI-er, NPS-fordeling, sentiment-bucket-
// fordeling, A/B-emnefelt-test, belønninger), drill-down (paginerte svar +
// AI-fritekst-oppsummering med 24t cache), og eksport (CSV + XLSX) av:
//   1. alle svar
//   2. godkjente UGC
//   3. intervju-kandidater
//
// Front-scoping: superadmin kan be om hvilken som helst undersøkelse,
// alle andre admin-roller begrenses til sin egen frontId. Ingenting svares
// hvis admin ikke har tilgang.

import type { Express, Request, Response } from "express";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { requireAdmin, userCanAccessFront } from "../auth";
import { asyncHandler } from "./shared";
import {
  surveys as surveysTable,
  surveyVersions,
  surveyInvitations,
  surveyResponses,
  surveyOpenOffers,
  surveyApprovalQueue,
  surveyUgcSubmissions,
  surveyInterviewIntents,
  surveySubjectVariantAudit,
  giftCards,
  fronts,
  products,
  SENTIMENT_BUCKETS,
  type SentimentBucket,
} from "@shared/schema";
import { ensureSurveyTables } from "../services/surveys-ensure";
import { ensureSurveyOfferTables } from "../services/survey-offers-ensure";
import { runTemplate } from "../services/ai-prompts-store";
import { computeSurveyQuestionFeed } from "../services/survey-insights-service";

const TAG = "AdminSurveyReport";

interface SessionShape {
  isAdmin?: boolean;
  role?: string;
  frontId?: string | null;
}
function sessionOf(req: Request): SessionShape {
  return ((req as Request & { session?: SessionShape }).session ?? {}) as SessionShape;
}

// =====================================================================
// Two-proportion z-test (samme implementasjon som quiz-funnel-report.ts).
// =====================================================================
export function twoProportionZ(
  successA: number, totalA: number,
  successB: number, totalB: number,
): { z: number; p: number } | null {
  if (totalA <= 0 || totalB <= 0) return null;
  const pA = successA / totalA;
  const pB = successB / totalB;
  const pPool = (successA + successB) / (totalA + totalB);
  const variance = pPool * (1 - pPool) * (1 / totalA + 1 / totalB);
  if (variance <= 0) return null;
  const z = (pA - pB) / Math.sqrt(variance);
  const absZ = Math.abs(z);
  const t = 1 / (1 + 0.2316419 * absZ);
  const d = 0.3989422804014327 * Math.exp((-absZ * absZ) / 2);
  const p1 =
    d *
    t *
    (0.319381530 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const p = Math.min(1, Math.max(0, 2 * p1));
  return { z, p };
}

// =====================================================================
// Aggregat-typer
// =====================================================================
export interface SurveyReportTotals {
  invitationsSent: number;
  invitationsOpened: number;
  invitationsAnswered: number;
  openRate: number;
  completionRate: number;
  npsScore: number | null;
  npsPromoters: number;
  npsPassives: number;
  npsDetractors: number;
  sentimentDistribution: Record<SentimentBucket, number>;
  rewardsByType: Record<string, { count: number; valueOreTotal: number }>;
  rewardsTotalKr: number;
}

export interface SubjectVariantRow {
  variantKey: string;
  invitations: number;
  opens: number;
  openRate: number;
  isBaseline: boolean;
  zScore: number | null;
  pValue: number | null;
  significant: boolean;
  // Task #857 — vinneren markeres tydelig i admin: signifikant bedre
  // åpne-rate enn baseline (p<0.05) OG høyest åpne-rate i utvalget. Hvis
  // baselinen selv er best og en annen variant er signifikant lavere,
  // markeres baselinen som vinner. Bare én rad får isWinner=true.
  isWinner: boolean;
  // Eier-konfig (fra surveys.config.subjectVariants). Lar admin se hvilken
  // tekst som hører til hvilken nøkkel direkte i rapporten.
  configuredSubject?: string | null;
  configuredWeight?: number | null;
  configuredEnabled?: boolean | null;
}

// =====================================================================
// NPS / sentiment helpers
// =====================================================================
function computeNps(starScoresList: Array<Record<string, unknown>>): {
  score: number | null;
  promoters: number;
  passives: number;
  detractors: number;
} {
  // Vi tar første spørsmål med "nps" eller "overall" i id-en, eller faller
  // tilbake til høyeste enkelt-verdi hvis vi ikke finner noe spesifikt.
  let promoters = 0, passives = 0, detractors = 0, total = 0;
  for (const s of starScoresList) {
    const entries = Object.entries(s ?? {});
    const npsEntry = entries.find(([k]) => /nps|overall|total/i.test(k));
    let value: number | null = null;
    if (npsEntry) {
      const v = Number(npsEntry[1]);
      if (Number.isFinite(v)) value = v;
    } else if (entries.length > 0) {
      // 1-5 stjerner mappes lineært til 0-10 NPS-skala.
      const nums = entries.map(([, v]) => Number(v)).filter((v) => Number.isFinite(v));
      if (nums.length > 0) {
        const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
        value = avg <= 5 ? Math.round((avg - 1) * 2.5) : avg;
      }
    }
    if (value === null) continue;
    total += 1;
    if (value >= 9) promoters += 1;
    else if (value >= 7) passives += 1;
    else detractors += 1;
  }
  if (total === 0) return { score: null, promoters: 0, passives: 0, detractors: 0 };
  const score = ((promoters - detractors) / total) * 100;
  return { score: Math.round(score * 10) / 10, promoters, passives, detractors };
}

export function aggregateReportTotals(args: {
  invitations: Array<{ status: string; openedAt: Date | null; answeredAt: Date | null }>;
  responses: Array<{ starScores: unknown; aiBucket: string | null }>;
  offers: Array<{ offerType: string; rewardOre: number; status: string }>;
  approvedGiftCardsOreById: Map<string, number>;
}): SurveyReportTotals {
  const sent = args.invitations.filter((i) => i.status !== "pending" && i.status !== "failed").length;
  const opened = args.invitations.filter((i) => i.openedAt !== null || i.status === "opened" || i.status === "answered").length;
  const answered = args.invitations.filter((i) => i.answeredAt !== null || i.status === "answered").length;
  const openRate = sent > 0 ? opened / sent : 0;
  const completionRate = sent > 0 ? answered / sent : 0;

  const starList = args.responses.map((r) => (r.starScores ?? {}) as Record<string, unknown>);
  const nps = computeNps(starList);

  const dist = Object.fromEntries(SENTIMENT_BUCKETS.map((b) => [b, 0])) as Record<SentimentBucket, number>;
  for (const r of args.responses) {
    const b = (r.aiBucket as SentimentBucket | null) ?? null;
    if (b && b in dist) dist[b] += 1;
  }

  const rewardsByType: Record<string, { count: number; valueOreTotal: number }> = {};
  let rewardsTotalOre = 0;
  for (const o of args.offers) {
    if (o.status !== "submitted" && o.status !== "approved") continue;
    const slot = rewardsByType[o.offerType] ?? { count: 0, valueOreTotal: 0 };
    slot.count += 1;
    slot.valueOreTotal += o.rewardOre ?? 0;
    rewardsByType[o.offerType] = slot;
    rewardsTotalOre += o.rewardOre ?? 0;
  }
  // Legg til godkjente UGC-belønninger fra utstedte gavekort.
  for (const ore of args.approvedGiftCardsOreById.values()) {
    rewardsTotalOre += ore;
  }

  return {
    invitationsSent: sent,
    invitationsOpened: opened,
    invitationsAnswered: answered,
    openRate,
    completionRate,
    npsScore: nps.score,
    npsPromoters: nps.promoters,
    npsPassives: nps.passives,
    npsDetractors: nps.detractors,
    sentimentDistribution: dist,
    rewardsByType,
    rewardsTotalKr: Math.round(rewardsTotalOre / 100),
  };
}

// =====================================================================
// A/B emnefelt-rapport: åpne-rate per subjectVariantKey + signifikans.
// =====================================================================
export function buildSubjectVariantBreakdown(
  invitations: Array<{ subjectVariantKey: string | null; openedAt: Date | null; status: string }>,
  configuredVariants: Array<{ key: string; subject: string; weight: number; enabled: boolean }> = [],
): SubjectVariantRow[] {
  const grouped = new Map<string, { invitations: number; opens: number }>();
  for (const inv of invitations) {
    const key = inv.subjectVariantKey ?? "default";
    const slot = grouped.get(key) ?? { invitations: 0, opens: 0 };
    slot.invitations += 1;
    if (inv.openedAt !== null || inv.status === "opened" || inv.status === "answered") {
      slot.opens += 1;
    }
    grouped.set(key, slot);
  }
  // Task #857 — vis også varianter som er konfigurert men ikke har sendt
  // ut noen invitasjoner ennå (f.eks. nye varianter eier nettopp la til).
  for (const v of configuredVariants) {
    if (!grouped.has(v.key)) grouped.set(v.key, { invitations: 0, opens: 0 });
  }
  const configByKey = new Map(configuredVariants.map((v) => [v.key, v]));
  const rows = Array.from(grouped.entries())
    .map(([variantKey, v]) => ({
      variantKey,
      invitations: v.invitations,
      opens: v.opens,
      openRate: v.invitations > 0 ? v.opens / v.invitations : 0,
    }))
    .sort((a, b) => b.invitations - a.invitations || a.variantKey.localeCompare(b.variantKey));
  if (rows.length === 0) return [];
  const baseline = rows[0];
  const computed = rows.map((r) => {
    const isBaseline = r.variantKey === baseline.variantKey;
    let zScore: number | null = null;
    let pValue: number | null = null;
    if (!isBaseline) {
      const z = twoProportionZ(r.opens, r.invitations, baseline.opens, baseline.invitations);
      if (z) { zScore = z.z; pValue = z.p; }
    }
    return {
      ...r,
      isBaseline,
      zScore,
      pValue,
      significant: pValue !== null && pValue < 0.05,
    };
  });
  // Vinner-bestemmelse: blant rader med minst 1 invitasjon, finn den med
  // høyest åpne-rate. Den får isWinner=true bare hvis den er signifikant
  // bedre enn baseline (p<0.05) — eller hvis baselinen selv er best og
  // det finnes minst én signifikant svakere variant (da er baseline
  // vinneren). Hvis ingen oppfyller signifikans-kravet får ingen rad
  // isWinner=true.
  const candidates = computed.filter((r) => r.invitations > 0);
  let winnerKey: string | null = null;
  if (candidates.length > 0) {
    const best = candidates.reduce((a, b) => (b.openRate > a.openRate ? b : a));
    if (best.isBaseline) {
      // Baselinen er best. Vinner bare hvis minst én annen variant er
      // signifikant svakere (dvs. p<0.05 OG lavere åpne-rate).
      const anySignificantLower = computed.some(
        (r) => !r.isBaseline && r.significant && r.openRate < best.openRate,
      );
      if (anySignificantLower) winnerKey = best.variantKey;
    } else if (best.significant && best.openRate > baseline.openRate) {
      winnerKey = best.variantKey;
    }
  }
  return computed.map<SubjectVariantRow>((r) => {
    const cfg = configByKey.get(r.variantKey) ?? null;
    return {
      variantKey: r.variantKey,
      invitations: r.invitations,
      opens: r.opens,
      openRate: r.openRate,
      isBaseline: r.isBaseline,
      zScore: r.zScore,
      pValue: r.pValue,
      significant: r.significant,
      isWinner: winnerKey !== null && r.variantKey === winnerKey,
      configuredSubject: cfg?.subject ?? null,
      configuredWeight: cfg?.weight ?? null,
      configuredEnabled: cfg?.enabled ?? null,
    };
  });
}

// =====================================================================
// Task #860 — Ukentlig aggregat for tilfredshets-undersøkelser.
//
// Brukes av admin-dashbordet (`Undersokelser.tsx`) til å vise per-uke
// status for invitasjoner, påminnelser og svar (før / etter påminnelse)
// for valgt front og dato-vindu. Erstatter den hardkodede demo-tabellen
// med ekte tall fra `survey_invitations` + `survey_responses`.
//
// En "uke" = ISO-uke (mandag-søndag), gruppert på `survey_invitations.created_at`
// — altså kohort-vis: hvor mange invitasjoner gikk ut den uken, hvor mange
// av de ble fulgt opp med påminnelse, og hvor mange svar kom inn før vs.
// etter at påminnelsen ble sendt.
// =====================================================================
export interface WeeklySurveyAggregateRaw {
  weekStart: string;       // YYYY-MM-DD (mandag i ISO-uka)
  isoWeek: string;         // YYYY-Www (f.eks. "2026-W18")
  invitasjoner: number;
  paaminnelser: number;
  svarFor: number;
  svarEtter: number;
}

export interface WeeklySurveyAggregateRow extends WeeklySurveyAggregateRaw {
  uke: string;             // "U18 · 27. apr"
}

const NB_MONTH_SHORT = [
  "jan", "feb", "mar", "apr", "mai", "jun",
  "jul", "aug", "sep", "okt", "nov", "des",
];

export function formatWeeklyAggregateLabel(weekStart: string, isoWeek: string): string {
  const weekMatch = isoWeek.match(/W(\d{1,2})$/);
  const weekNum = weekMatch ? weekMatch[1].padStart(2, "0") : "??";
  // weekStart kommer som YYYY-MM-DD i UTC fra Postgres `to_char`.
  const m = weekStart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return `U${weekNum} · ${weekStart}`;
  const day = Number(m[3]);
  const monthIdx = Number(m[2]) - 1;
  const month = NB_MONTH_SHORT[monthIdx] ?? m[2];
  return `U${weekNum} · ${day}. ${month}`;
}

export function decorateWeeklyAggregateRows(
  raw: WeeklySurveyAggregateRaw[],
): WeeklySurveyAggregateRow[] {
  return raw.map((r) => ({ ...r, uke: formatWeeklyAggregateLabel(r.weekStart, r.isoWeek) }));
}

// =====================================================================
// Task #859 — Sammenligning av flere undersøkelser side-om-side.
//
// Eier velger 2-4 undersøkelser i admin og får KPI-tabell hvor hver
// undersøkelse er en kolonne. Den første velgte undersøkelsen er
// referansen ("baseline"). For proporsjons-baserte KPI-er (åpne-rate,
// svar-rate, andel positive/negative) brukes to-proporsjons-z-test mot
// baselinen for å markere signifikant bedre/dårligere (p<0.05). For NPS
// gir vi en retnings-indikator når delta er substansielt (≥5 poeng).
// =====================================================================
export type ComparisonSignificance = "baseline" | "better" | "worse" | "ns" | "directional_up" | "directional_down" | "na";

export interface ComparisonKpiCell {
  value: number | null;
  display: string;
  numerator?: number;
  denominator?: number;
  delta?: number | null;
  significance: ComparisonSignificance;
  pValue?: number | null;
}

export interface ComparisonRow {
  surveyId: string;
  title: string;
  slug: string;
  status: string;
  invitationsSent: ComparisonKpiCell;
  openRate: ComparisonKpiCell;
  completionRate: ComparisonKpiCell;
  npsScore: ComparisonKpiCell;
  positiveShare: ComparisonKpiCell;
  negativeShare: ComparisonKpiCell;
  responses: number;
  isBaseline: boolean;
}

export interface ComparisonInputEntry {
  surveyId: string;
  title: string;
  slug: string;
  status: string;
  invitationsSent: number;
  invitationsOpened: number;
  invitationsAnswered: number;
  npsScore: number | null;
  responses: number;
  positives: number;
  negatives: number;
}

function fmtPctCmp(p: number | null): string {
  if (p === null || !Number.isFinite(p)) return "—";
  return `${(p * 100).toFixed(1)}%`;
}
function fmtNumCmp(n: number | null, digits = 1): string {
  if (n === null || !Number.isFinite(n)) return "—";
  return n.toFixed(digits);
}

function classifyProportion(
  numA: number, denA: number,
  numB: number, denB: number,
  baselineRate: number,
  thisRate: number,
): { significance: ComparisonSignificance; pValue: number | null } {
  if (denA === 0 || denB === 0) return { significance: "na", pValue: null };
  const z = twoProportionZ(numA, denA, numB, denB);
  if (!z) return { significance: "ns", pValue: null };
  if (z.p < 0.05) {
    return { significance: thisRate > baselineRate ? "better" : "worse", pValue: z.p };
  }
  return { significance: "ns", pValue: z.p };
}

export function buildSurveyComparison(entries: ComparisonInputEntry[]): ComparisonRow[] {
  if (entries.length === 0) return [];
  const baseline = entries[0];
  const baseOpen = baseline.invitationsSent > 0 ? baseline.invitationsOpened / baseline.invitationsSent : 0;
  const baseCompl = baseline.invitationsSent > 0 ? baseline.invitationsAnswered / baseline.invitationsSent : 0;
  const basePos = baseline.responses > 0 ? baseline.positives / baseline.responses : 0;
  const baseNeg = baseline.responses > 0 ? baseline.negatives / baseline.responses : 0;

  return entries.map((e, idx): ComparisonRow => {
    const isBaseline = idx === 0;
    const openRate = e.invitationsSent > 0 ? e.invitationsOpened / e.invitationsSent : 0;
    const complRate = e.invitationsSent > 0 ? e.invitationsAnswered / e.invitationsSent : 0;
    const posShare = e.responses > 0 ? e.positives / e.responses : 0;
    const negShare = e.responses > 0 ? e.negatives / e.responses : 0;

    const openCell: ComparisonKpiCell = isBaseline
      ? { value: openRate, display: fmtPctCmp(openRate), numerator: e.invitationsOpened, denominator: e.invitationsSent, significance: "baseline" }
      : (() => {
          const c = classifyProportion(e.invitationsOpened, e.invitationsSent, baseline.invitationsOpened, baseline.invitationsSent, baseOpen, openRate);
          return { value: openRate, display: fmtPctCmp(openRate), numerator: e.invitationsOpened, denominator: e.invitationsSent, delta: openRate - baseOpen, ...c };
        })();

    const complCell: ComparisonKpiCell = isBaseline
      ? { value: complRate, display: fmtPctCmp(complRate), numerator: e.invitationsAnswered, denominator: e.invitationsSent, significance: "baseline" }
      : (() => {
          const c = classifyProportion(e.invitationsAnswered, e.invitationsSent, baseline.invitationsAnswered, baseline.invitationsSent, baseCompl, complRate);
          return { value: complRate, display: fmtPctCmp(complRate), numerator: e.invitationsAnswered, denominator: e.invitationsSent, delta: complRate - baseCompl, ...c };
        })();

    const posCell: ComparisonKpiCell = isBaseline
      ? { value: posShare, display: fmtPctCmp(posShare), numerator: e.positives, denominator: e.responses, significance: "baseline" }
      : (() => {
          const c = classifyProportion(e.positives, e.responses, baseline.positives, baseline.responses, basePos, posShare);
          return { value: posShare, display: fmtPctCmp(posShare), numerator: e.positives, denominator: e.responses, delta: posShare - basePos, ...c };
        })();

    const negCell: ComparisonKpiCell = isBaseline
      ? { value: negShare, display: fmtPctCmp(negShare), numerator: e.negatives, denominator: e.responses, significance: "baseline" }
      : (() => {
          const c = classifyProportion(e.negatives, e.responses, baseline.negatives, baseline.responses, baseNeg, negShare);
          // For "negativ andel" er lavere bedre — flip retning.
          let sig = c.significance;
          if (sig === "better") sig = "worse";
          else if (sig === "worse") sig = "better";
          return { value: negShare, display: fmtPctCmp(negShare), numerator: e.negatives, denominator: e.responses, delta: negShare - baseNeg, significance: sig, pValue: c.pValue };
        })();

    let npsCell: ComparisonKpiCell;
    if (isBaseline) {
      npsCell = { value: e.npsScore, display: fmtNumCmp(e.npsScore, 1), significance: "baseline" };
    } else if (e.npsScore === null || baseline.npsScore === null) {
      npsCell = { value: e.npsScore, display: fmtNumCmp(e.npsScore, 1), significance: "na", delta: null };
    } else {
      const delta = e.npsScore - baseline.npsScore;
      let significance: ComparisonSignificance = "ns";
      if (Math.abs(delta) >= 5) significance = delta > 0 ? "directional_up" : "directional_down";
      npsCell = { value: e.npsScore, display: fmtNumCmp(e.npsScore, 1), delta, significance };
    }

    const sentCell: ComparisonKpiCell = {
      value: e.invitationsSent,
      display: e.invitationsSent.toString(),
      significance: isBaseline ? "baseline" : "na",
      delta: isBaseline ? undefined : e.invitationsSent - baseline.invitationsSent,
    };

    return {
      surveyId: e.surveyId,
      title: e.title,
      slug: e.slug,
      status: e.status,
      invitationsSent: sentCell,
      openRate: openCell,
      completionRate: complCell,
      npsScore: npsCell,
      positiveShare: posCell,
      negativeShare: negCell,
      responses: e.responses,
      isBaseline,
    };
  });
}

// =====================================================================
// CSV-helper
// =====================================================================
export function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function rowsToCsv(header: string[], rows: Array<Array<unknown>>): string {
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(row.map(csvEscape).join(","));
  }
  return lines.join("\n");
}

// =====================================================================
// Task #872 — CSV-eksport av per-uke-aggregatet (samme kolonner som
// "Status per uke"-tabellen i Undersokelser.tsx). Filename-konvensjon:
//   satisfaction-weekly-<front>-<weeks>uker.csv
// hvor <front> er slug-en for valgt front, eller "alle" når superadmin
// har bedt om hele bakside-aggregatet.
// =====================================================================
export function buildWeeklyAggregateCsv(rows: WeeklySurveyAggregateRow[]): string {
  const header = [
    "Uke",
    "ISO-uke",
    "Uke-start",
    "Invitasjoner",
    "Påminnelser",
    "Svar før",
    "Svar etter",
    "Svar totalt",
    "Svar-%",
  ];
  const dataRows = rows.map((r) => {
    const tot = r.svarFor + r.svarEtter;
    const pct = r.invitasjoner > 0
      ? `${((tot / r.invitasjoner) * 100).toFixed(1).replace(".", ",")}%`
      : "";
    return [r.uke, r.isoWeek, r.weekStart, r.invitasjoner, r.paaminnelser, r.svarFor, r.svarEtter, tot, pct];
  });
  return rowsToCsv(header, dataRows);
}

export function buildWeeklyAggregateFilename(frontSlug: string | null, weeks: number): string {
  const front = (frontSlug && frontSlug.trim()) ? frontSlug.trim() : "alle";
  const safeFront = front.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "alle";
  return `satisfaction-weekly-${safeFront}-${weeks}uker.csv`;
}

function sendWeeklyAggregateCsv(
  res: Response,
  args: { frontSlug: string | null; weeks: number; rows: WeeklySurveyAggregateRow[] },
): Response {
  const csv = buildWeeklyAggregateCsv(args.rows);
  const filename = buildWeeklyAggregateFilename(args.frontSlug, args.weeks);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  // BOM så Excel åpner UTF-8 med æøå korrekt.
  return res.send("\ufeff" + csv);
}

// =====================================================================
// Fritekst-oppsummering — 24t cache.
// =====================================================================
let summaryEnsurePromise: Promise<void> | null = null;
async function ensureSummaryCacheTable(): Promise<void> {
  if (summaryEnsurePromise) return summaryEnsurePromise;
  summaryEnsurePromise = (async () => {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS survey_freetext_summary_cache (
        survey_id VARCHAR PRIMARY KEY,
        summary_json JSONB NOT NULL,
        response_count INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);
  })();
  return summaryEnsurePromise;
}

interface FreetextSummary {
  headline: string;
  themes: Array<{ label: string; frequency: number; sentiment: "positiv" | "noytral" | "negativ" }>;
  quotes: string[];
  actions: string[];
  fallback?: boolean;
  cached?: boolean;
}

async function loadOrGenerateSummary(args: {
  surveyId: string;
  surveyTitle: string;
  freeTextEntries: string[];
  frontId: string | null;
}): Promise<FreetextSummary> {
  await ensureSummaryCacheTable();
  const ttlSince = new Date(Date.now() - 24 * 60 * 60 * 1000);
  try {
    const cached = await db.execute(sql`
      SELECT summary_json, created_at
        FROM survey_freetext_summary_cache
       WHERE survey_id = ${args.surveyId}
         AND created_at >= ${ttlSince}
       LIMIT 1
    `);
    const row = (cached as unknown as { rows?: Array<Record<string, unknown>> }).rows?.[0];
    if (row && row.summary_json) {
      const parsed = row.summary_json as FreetextSummary;
      return { ...parsed, cached: true };
    }
  } catch (err) {
    logger.warn(TAG, "summary cache lookup feilet", { err: String(err) });
  }

  if (args.freeTextEntries.length === 0) {
    return { headline: "Ingen fritekst-svar i utvalget.", themes: [], quotes: [], actions: [], fallback: true };
  }

  if (!process.env.OPENAI_API_KEY) {
    // Regelbasert fallback: tell ord-frekvens på 3+ tegn og topp 5 som temaer.
    const wc = new Map<string, number>();
    for (const t of args.freeTextEntries) {
      for (const w of t.toLowerCase().split(/\W+/).filter((x) => x.length >= 4)) {
        wc.set(w, (wc.get(w) ?? 0) + 1);
      }
    }
    const themes = Array.from(wc.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([label, frequency]) => ({ label, frequency, sentiment: "noytral" as const }));
    return {
      headline: `Regelbasert oppsummering (${args.freeTextEntries.length} svar)`,
      themes,
      quotes: args.freeTextEntries.slice(0, 3).map((q) => q.slice(0, 200)),
      actions: [],
      fallback: true,
    };
  }

  try {
    const result = await runTemplate({
      key: "survey_freetext_summarize",
      variables: {
        surveyTitle: args.surveyTitle,
        responseCount: String(args.freeTextEntries.length),
        responses: args.freeTextEntries.slice(0, 100).map((t) => `- ${t.replace(/\n/g, " ").slice(0, 400)}`).join("\n"),
      },
      expectJson: true,
      frontId: args.frontId,
    });
    const parsed = result.parsed as Partial<FreetextSummary>;
    const summary: FreetextSummary = {
      headline: typeof parsed.headline === "string" ? parsed.headline.slice(0, 200) : "AI-oppsummering",
      themes: Array.isArray(parsed.themes) ? parsed.themes.slice(0, 5).map((t) => ({
        label: String(t?.label ?? "").slice(0, 80),
        frequency: Number(t?.frequency ?? 0),
        sentiment: (["positiv", "noytral", "negativ"] as const).includes(t?.sentiment as never)
          ? (t!.sentiment as "positiv" | "noytral" | "negativ")
          : "noytral",
      })) : [],
      quotes: Array.isArray(parsed.quotes) ? parsed.quotes.slice(0, 3).map((q) => String(q).slice(0, 200)) : [],
      actions: Array.isArray(parsed.actions) ? parsed.actions.slice(0, 5).map((a) => String(a).slice(0, 200)) : [],
    };
    try {
      await db.execute(sql`
        INSERT INTO survey_freetext_summary_cache (survey_id, summary_json, response_count)
        VALUES (${args.surveyId}, ${JSON.stringify(summary)}::jsonb, ${args.freeTextEntries.length})
        ON CONFLICT (survey_id) DO UPDATE
           SET summary_json = EXCLUDED.summary_json,
               response_count = EXCLUDED.response_count,
               created_at = NOW()
      `);
    } catch (err) {
      logger.warn(TAG, "summary cache write feilet", { err: String(err) });
    }
    return summary;
  } catch (err) {
    logger.warn(TAG, "AI-oppsummering feilet — bruker fallback", { err: String(err) });
    return { headline: "AI utilgjengelig — ingen oppsummering tilgjengelig", themes: [], quotes: [], actions: [], fallback: true };
  }
}

// =====================================================================
// Felles loader for én undersøkelses data.
// =====================================================================
async function loadSurveyOrDeny(req: Request, res: Response, surveyId: string) {
  await ensureSurveyTables();
  const [s] = await db.select().from(surveysTable).where(eq(surveysTable.id, surveyId)).limit(1);
  if (!s) {
    res.status(404).json({ error: "not_found" });
    return null;
  }
  if (!userCanAccessFront(req, s.frontId)) {
    res.status(403).json({ error: "forbidden" });
    return null;
  }
  return s;
}

// =====================================================================
// Routes
// =====================================================================
export function registerAdminSurveyReportRoutes(app: Express): void {
  // Liste over undersøkelser admin har tilgang til (for select-velger-en
  // i Tilfredshets-rapport-siden).
  app.get("/api/admin/surveys-list", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureSurveyTables();
      const session = sessionOf(req);
      const filters = [];
      if (session.role !== "superadmin" && session.frontId) {
        filters.push(eq(surveysTable.frontId, session.frontId));
      } else if (session.role !== "superadmin" && !session.frontId) {
        return res.json({ rows: [] });
      }
      const rows = await db
        .select({ id: surveysTable.id, title: surveysTable.title, slug: surveysTable.slug, frontId: surveysTable.frontId, status: surveysTable.status })
        .from(surveysTable)
        .where(filters.length > 0 ? and(...filters) : undefined)
        .orderBy(desc(surveysTable.updatedAt))
        .limit(200);
      res.json({ rows });
    } catch (err) {
      logger.error(TAG, "GET /api/admin/surveys-list feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Hovedrapport for én undersøkelse.
  app.get("/api/admin/surveys/:id/report", requireAdmin, async (req: Request, res: Response) => {
    try {
      const survey = await loadSurveyOrDeny(req, res, req.params.id);
      if (!survey) return;
      await ensureSurveyOfferTables();
      const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

      // Task #2979 — Smal projeksjon: rapporten bruker kun et lite
      // utvalg felter fra hver tabell. SELECT * dro tidligere inn store
      // jsonb-felter (graph, ai-payload, m.m.) som ble kastet rett etter.
      const [invs, resps, offers, queueRows] = await Promise.all([
        db.select({
          status: surveyInvitations.status,
          openedAt: surveyInvitations.openedAt,
          answeredAt: surveyInvitations.answeredAt,
          subjectVariantKey: surveyInvitations.subjectVariantKey,
        }).from(surveyInvitations).where(and(eq(surveyInvitations.surveyId, survey.id), gte(surveyInvitations.createdAt, since))),
        db.select({
          starScores: surveyResponses.starScores,
          aiBucket: surveyResponses.aiBucket,
          choices: surveyResponses.choices,
          completedAt: surveyResponses.completedAt,
        }).from(surveyResponses).where(and(eq(surveyResponses.surveyId, survey.id), gte(surveyResponses.completedAt, since))),
        db.select({
          offerType: surveyOpenOffers.offerType,
          rewardOre: surveyOpenOffers.rewardOre,
          status: surveyOpenOffers.status,
        }).from(surveyOpenOffers).where(and(eq(surveyOpenOffers.surveyId, survey.id), gte(surveyOpenOffers.createdAt, since))),
        db.select({
          status: surveyApprovalQueue.status,
          issuedGiftCardId: surveyApprovalQueue.issuedGiftCardId,
        }).from(surveyApprovalQueue).where(and(eq(surveyApprovalQueue.frontId, survey.frontId), gte(surveyApprovalQueue.createdAt, since))),
      ]);

      // Hent gavekort-saldo for godkjente UGC for å vise total utstedt verdi.
      const giftCardIds = queueRows
        .filter((q) => q.status === "approved" && q.issuedGiftCardId)
        .map((q) => q.issuedGiftCardId as string);
      const giftCardOreById = new Map<string, number>();
      if (giftCardIds.length > 0) {
        const gcRows = await db.select({ id: giftCards.id, initialOre: giftCards.initialBalanceOre })
          .from(giftCards).where(sql`${giftCards.id} IN (${sql.join(giftCardIds.map((id) => sql`${id}`), sql`, `)})`);
        for (const r of gcRows) giftCardOreById.set(r.id, Number(r.initialOre ?? 0));
      }

      const totals = aggregateReportTotals({
        invitations: invs.map((i) => ({ status: i.status, openedAt: i.openedAt, answeredAt: i.answeredAt })),
        responses: resps.map((r) => ({ starScores: r.starScores, aiBucket: r.aiBucket })),
        offers: offers.map((o) => ({ offerType: o.offerType, rewardOre: o.rewardOre, status: o.status })),
        approvedGiftCardsOreById: giftCardOreById,
      });
      // Task #857 — flett inn eier-konfigurerte varianter slik at
      // rapporten viser nye varianter (selv uten utsendinger ennå) og
      // emnefelt-tekst per nøkkel.
      const { parseSubjectVariants } = await import("../services/survey-subject-variants");
      const configuredVariants = parseSubjectVariants((survey as { config?: unknown }).config ?? null);
      const subjectVariants = buildSubjectVariantBreakdown(
        invs.map((i) => ({
          subjectVariantKey: i.subjectVariantKey, openedAt: i.openedAt, status: i.status,
        })),
        configuredVariants,
      );

      // Task #846 — per-spørsmål-fordeling: aggregér star-scores og choices
      // per spørsmåls-key. Henter spørsmåls-tekstene fra current_version.graph_json
      // for å gi rapporten lesbare etiketter.
      const questionLabels = new Map<string, { label: string; type: string }>();
      if (survey.currentVersionId) {
        const [ver] = await db.select({ graph: surveyVersions.graphJson }).from(surveyVersions).where(eq(surveyVersions.id, survey.currentVersionId)).limit(1);
        const nodes = ((ver?.graph as { nodes?: Array<Record<string, unknown>> } | null)?.nodes ?? []) as Array<Record<string, unknown>>;
        for (const n of nodes) {
          if (n.kind !== "question") continue;
          const key = String(n.id ?? "");
          const cfg = (n.config ?? {}) as Record<string, unknown>;
          const label = String(cfg.questionText ?? cfg.label ?? cfg.text ?? key);
          const type = String(cfg.questionType ?? "star");
          if (key) questionLabels.set(key, { label, type });
        }
      }
      const questionDist = new Map<string, { label: string; type: string; counts: Map<string, number>; total: number; sum: number }>();
      const ensureQ = (key: string, type: string) => {
        let q = questionDist.get(key);
        if (!q) {
          const meta = questionLabels.get(key) ?? { label: key, type };
          q = { label: meta.label, type: meta.type || type, counts: new Map(), total: 0, sum: 0 };
          questionDist.set(key, q);
        }
        return q;
      };
      for (const r of resps) {
        const stars = (r.starScores ?? {}) as Record<string, unknown>;
        for (const [k, v] of Object.entries(stars)) {
          const num = Number(v);
          if (!Number.isFinite(num)) continue;
          const q = ensureQ(k, "star");
          const bucket = String(num);
          q.counts.set(bucket, (q.counts.get(bucket) ?? 0) + 1);
          q.total += 1;
          q.sum += num;
        }
        const choices = (r.choices ?? {}) as Record<string, unknown>;
        for (const [k, v] of Object.entries(choices)) {
          const q = ensureQ(k, "choice");
          const arr = Array.isArray(v) ? v : [v];
          for (const c of arr) {
            const label = String(c ?? "");
            if (!label) continue;
            q.counts.set(label, (q.counts.get(label) ?? 0) + 1);
            q.total += 1;
          }
        }
      }
      const questionDistribution = Array.from(questionDist.entries()).map(([key, q]) => ({
        key,
        label: q.label,
        type: q.type,
        total: q.total,
        average: q.type === "star" || q.type === "nps" ? (q.total > 0 ? Math.round((q.sum / q.total) * 100) / 100 : null) : null,
        buckets: Array.from(q.counts.entries())
          .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
          .map(([value, count]) => ({ value, count, ratio: q.total > 0 ? count / q.total : 0 })),
      }));

      // Daglig sentiment-trend: snitt-score per dag (regnet fra bucket-vekt).
      const bucketWeight: Record<string, number> = {
        veldig_positiv: 1, positiv: 0.5, noytral: 0, negativ: -0.5, krever_oppfolging: -1,
      };
      const trendByDay = new Map<string, { sum: number; n: number }>();
      for (const r of resps) {
        const day = (r.completedAt instanceof Date ? r.completedAt : new Date(r.completedAt)).toISOString().slice(0, 10);
        const w = bucketWeight[r.aiBucket ?? ""] ?? 0;
        const slot = trendByDay.get(day) ?? { sum: 0, n: 0 };
        slot.sum += w;
        slot.n += 1;
        trendByDay.set(day, slot);
      }
      const sentimentTrend = Array.from(trendByDay.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, v]) => ({ date, score: v.n > 0 ? Math.round((v.sum / v.n) * 100) / 100 : 0, count: v.n }));

      // Task #867 — hent variant-konfig-endringer i samme periode slik at
      // sentiment-trend-grafen kan markere når en endring inntraff.
      const auditRows = await db
        .select({
          id: surveySubjectVariantAudit.id,
          createdAt: surveySubjectVariantAudit.createdAt,
          actorName: surveySubjectVariantAudit.actorName,
          actorId: surveySubjectVariantAudit.actorId,
          diff: surveySubjectVariantAudit.diffJson,
        })
        .from(surveySubjectVariantAudit)
        .where(and(
          eq(surveySubjectVariantAudit.surveyId, survey.id),
          gte(surveySubjectVariantAudit.createdAt, since),
        ))
        .orderBy(desc(surveySubjectVariantAudit.createdAt));
      const configChanges = auditRows.map((r) => {
        const created = r.createdAt instanceof Date ? r.createdAt : new Date(r.createdAt as unknown as string);
        const d = (r.diff ?? {}) as {
          added?: Array<{ key: string }>;
          removed?: Array<{ key: string }>;
          changed?: Array<{ key: string; fields: string[] }>;
        };
        const parts: string[] = [];
        if (d.added && d.added.length > 0) parts.push(`+${d.added.length} ny${d.added.length === 1 ? "" : "e"}`);
        if (d.removed && d.removed.length > 0) parts.push(`−${d.removed.length} fjernet`);
        if (d.changed && d.changed.length > 0) parts.push(`${d.changed.length} endret`);
        return {
          id: r.id,
          at: created.toISOString(),
          date: created.toISOString().slice(0, 10),
          actorName: r.actorName,
          actorId: r.actorId,
          summary: parts.join(", ") || "ingen endring",
          changedKeys: [
            ...(d.added ?? []).map((v) => v.key),
            ...(d.removed ?? []).map((v) => v.key),
            ...(d.changed ?? []).map((v) => v.key),
          ],
        };
      });

      res.json({
        survey: { id: survey.id, title: survey.title, slug: survey.slug, frontId: survey.frontId, status: survey.status },
        days,
        totals,
        subjectVariants,
        configChanges,
        questionDistribution,
        sentimentTrend,
        approvalQueue: {
          pending: queueRows.filter((q) => q.status === "pending").length,
          approved: queueRows.filter((q) => q.status === "approved").length,
          rejected: queueRows.filter((q) => q.status === "rejected").length,
        },
      });
    } catch (err) {
      logger.error(TAG, "GET /api/admin/surveys/:id/report feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Drill-down: paginerte svar + AI-fritekst-oppsummering.
  app.get("/api/admin/surveys/:id/responses", requireAdmin, async (req: Request, res: Response) => {
    try {
      const survey = await loadSurveyOrDeny(req, res, req.params.id);
      if (!survey) return;
      const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 50));
      const cursor = typeof req.query.cursor === "string" ? new Date(req.query.cursor) : null;
      const filter = typeof req.query.filter === "string" ? req.query.filter : null;
      const where = [eq(surveyResponses.surveyId, survey.id)];
      if (cursor && !Number.isNaN(cursor.getTime())) {
        where.push(sql`${surveyResponses.completedAt} < ${cursor}`);
      }
      if (filter && SENTIMENT_BUCKETS.includes(filter as SentimentBucket)) {
        where.push(eq(surveyResponses.aiBucket, filter));
      }
      const rows = await db.select().from(surveyResponses).where(and(...where)).orderBy(desc(surveyResponses.completedAt)).limit(limit + 1);
      const hasMore = rows.length > limit;
      const slice = hasMore ? rows.slice(0, limit) : rows;
      const nextCursor = hasMore ? slice[slice.length - 1].completedAt?.toISOString?.() ?? null : null;

      // AI-oppsummering: ta opptil 100 nyligste fritekst-svar.
      const recent = await db.select({ freeText: surveyResponses.freeText })
        .from(surveyResponses)
        .where(eq(surveyResponses.surveyId, survey.id))
        .orderBy(desc(surveyResponses.completedAt))
        .limit(100);
      const freeTextEntries: string[] = [];
      for (const r of recent) {
        const ft = (r.freeText ?? {}) as Record<string, unknown>;
        for (const v of Object.values(ft)) {
          if (typeof v === "string" && v.trim().length > 0) freeTextEntries.push(v.trim());
        }
      }
      const summary = await loadOrGenerateSummary({
        surveyId: survey.id,
        surveyTitle: survey.title,
        freeTextEntries,
        frontId: survey.frontId,
      });

      res.json({
        rows: slice.map((r) => ({
          id: r.id,
          completedAt: r.completedAt,
          starScores: r.starScores,
          freeText: r.freeText,
          choices: r.choices,
          aiSentiment: r.aiSentiment,
          aiBucket: r.aiBucket,
          invitationId: r.invitationId,
        })),
        nextCursor,
        summary,
      });
    } catch (err) {
      logger.error(TAG, "GET /api/admin/surveys/:id/responses feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Eksport: CSV / XLSX av (responses | ugc | interviews).
  app.get("/api/admin/surveys/:id/export.:format(csv|xlsx)", requireAdmin, async (req: Request, res: Response) => {
    try {
      const survey = await loadSurveyOrDeny(req, res, req.params.id);
      if (!survey) return;
      await ensureSurveyOfferTables();
      const kind = (typeof req.query.kind === "string" ? req.query.kind : "responses") as "responses" | "ugc" | "interviews";
      const format = req.params.format as "csv" | "xlsx";

      let header: string[] = [];
      let rows: Array<Array<unknown>> = [];

      // Task #846 — eksport scopes STRENGT på surveyId. UGC og intervju-rader
      // bindes til en undersøkelse via tilbuds-kjeden:
      //   surveyApprovalQueue.subjectId → surveyUgcSubmissions / surveyInterviewIntents
      //     .offerId → surveyOpenOffers.surveyId
      // Vi bygger derfor først en allow-list av subject-id-er som hører til
      // denne undersøkelsen, og filtrerer kø-radene mot den. Tidligere
      // versjon filtrerte bare på frontId og kunne returnere UGC fra andre
      // undersøkelser på samme front.
      const offerIdsForSurvey = await db
        .select({ id: surveyOpenOffers.id })
        .from(surveyOpenOffers)
        .where(eq(surveyOpenOffers.surveyId, survey.id));
      const offerIdSet = new Set(offerIdsForSurvey.map((o) => o.id));

      if (kind === "ugc") {
        const allUgc = offerIdSet.size > 0
          ? await db.select().from(surveyUgcSubmissions).where(
              sql`${surveyUgcSubmissions.offerId} IN (${sql.join(Array.from(offerIdSet).map((id) => sql`${id}`), sql`, `)})`,
            )
          : [];
        const ugcById = new Map<string, typeof surveyUgcSubmissions.$inferSelect>();
        for (const u of allUgc) ugcById.set(u.id, u);
        const subjectIds = Array.from(ugcById.keys());
        const queueRows = subjectIds.length > 0
          ? await db.select().from(surveyApprovalQueue).where(and(
              eq(surveyApprovalQueue.frontId, survey.frontId),
              eq(surveyApprovalQueue.kind, "ugc"),
              eq(surveyApprovalQueue.status, "approved"),
              sql`${surveyApprovalQueue.subjectId} IN (${sql.join(subjectIds.map((id) => sql`${id}`), sql`, `)})`,
            ))
          : [];
        header = ["approved_at", "kind", "object_path", "mime_type", "front_id", "gift_card_id"];
        rows = queueRows.map((q) => {
          const u = ugcById.get(q.subjectId);
          return [
            q.decidedAt instanceof Date ? q.decidedAt.toISOString() : String(q.decidedAt ?? ""),
            u?.kind ?? "",
            u?.objectPath ?? "",
            u?.mimeType ?? "",
            q.frontId,
            q.issuedGiftCardId ?? "",
          ];
        });
      } else if (kind === "interviews") {
        const allIntents = offerIdSet.size > 0
          ? await db.select().from(surveyInterviewIntents).where(
              sql`${surveyInterviewIntents.offerId} IN (${sql.join(Array.from(offerIdSet).map((id) => sql`${id}`), sql`, `)})`,
            )
          : [];
        const intentById = new Map<string, typeof surveyInterviewIntents.$inferSelect>();
        for (const i of allIntents) intentById.set(i.id, i);
        const subjectIds = Array.from(intentById.keys());
        const queueRows = subjectIds.length > 0
          ? await db.select().from(surveyApprovalQueue).where(and(
              eq(surveyApprovalQueue.frontId, survey.frontId),
              eq(surveyApprovalQueue.kind, "interview"),
              sql`${surveyApprovalQueue.subjectId} IN (${sql.join(subjectIds.map((id) => sql`${id}`), sql`, `)})`,
            ))
          : [];
        header = ["created_at", "status", "preferred_channel", "availability", "notes", "decided_at"];
        rows = queueRows.map((q) => {
          const i = intentById.get(q.subjectId);
          return [
            q.createdAt instanceof Date ? q.createdAt.toISOString() : String(q.createdAt),
            q.status,
            i?.preferredChannel ?? "",
            i?.availability ?? "",
            i?.notes ?? "",
            q.decidedAt ? (q.decidedAt instanceof Date ? q.decidedAt.toISOString() : String(q.decidedAt)) : "",
          ];
        });
      } else {
        const responses = await db.select().from(surveyResponses).where(eq(surveyResponses.surveyId, survey.id)).orderBy(desc(surveyResponses.completedAt)).limit(5000);
        header = ["completed_at", "response_id", "invitation_id", "ai_sentiment", "ai_bucket", "star_scores", "free_text", "choices"];
        rows = responses.map((r) => [
          r.completedAt instanceof Date ? r.completedAt.toISOString() : String(r.completedAt),
          r.id,
          r.invitationId ?? "",
          r.aiSentiment ?? "",
          r.aiBucket ?? "",
          JSON.stringify(r.starScores ?? {}),
          JSON.stringify(r.freeText ?? {}),
          JSON.stringify(r.choices ?? {}),
        ]);
      }

      const filenameBase = `tilfredshet-${survey.slug}-${kind}`;
      if (format === "csv") {
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${filenameBase}.csv"`);
        res.send(rowsToCsv(header, rows));
        return;
      }

      // XLSX: bruk eksisterende `xlsx`-pakke (lagt til i Task #450 for pris-import).
      const XLSX = await import("xlsx");
      const data = [header, ...rows.map((r) => r.map((v) => v ?? ""))];
      const ws = XLSX.utils.aoa_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, kind);
      const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", `attachment; filename="${filenameBase}.xlsx"`);
      res.send(buf);
    } catch (err) {
      logger.error(TAG, "export feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #859 — Sammenligning av flere undersøkelser side-om-side.
  app.get("/api/admin/surveys-compare", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureSurveyTables();
      const idsRaw = typeof req.query.ids === "string" ? req.query.ids : "";
      const ids = Array.from(new Set(idsRaw.split(",").map((s) => s.trim()).filter(Boolean))).slice(0, 4);
      if (ids.length < 2) {
        return res.status(400).json({ error: "min_two_surveys", message: "Velg minst 2 undersøkelser" });
      }
      const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

      const entries: ComparisonInputEntry[] = [];
      for (const id of ids) {
        const [s] = await db.select().from(surveysTable).where(eq(surveysTable.id, id)).limit(1);
        if (!s) continue;
        if (!userCanAccessFront(req, s.frontId)) {
          return res.status(403).json({ error: "forbidden" });
        }
        const [invs, resps] = await Promise.all([
          db.select().from(surveyInvitations).where(and(eq(surveyInvitations.surveyId, s.id), gte(surveyInvitations.createdAt, since))),
          db.select().from(surveyResponses).where(and(eq(surveyResponses.surveyId, s.id), gte(surveyResponses.completedAt, since))),
        ]);
        const totals = aggregateReportTotals({
          invitations: invs.map((i) => ({ status: i.status, openedAt: i.openedAt, answeredAt: i.answeredAt })),
          responses: resps.map((r) => ({ starScores: r.starScores, aiBucket: r.aiBucket })),
          offers: [],
          approvedGiftCardsOreById: new Map(),
        });
        const positives = (totals.sentimentDistribution.veldig_positiv ?? 0) + (totals.sentimentDistribution.positiv ?? 0);
        const negatives = (totals.sentimentDistribution.negativ ?? 0) + (totals.sentimentDistribution.krever_oppfolging ?? 0);
        entries.push({
          surveyId: s.id, title: s.title, slug: s.slug, status: s.status,
          invitationsSent: totals.invitationsSent,
          invitationsOpened: totals.invitationsOpened,
          invitationsAnswered: totals.invitationsAnswered,
          npsScore: totals.npsScore,
          responses: resps.length,
          positives, negatives,
        });
      }
      if (entries.length < 2) {
        return res.status(400).json({ error: "min_two_surveys", message: "Velg minst 2 gyldige undersøkelser" });
      }
      const rows = buildSurveyComparison(entries);
      res.json({ days, baselineId: entries[0]?.surveyId ?? null, rows });
    } catch (err) {
      logger.error(TAG, "GET /api/admin/surveys-compare feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #859 — Eksport av sammenligning til CSV/XLSX.
  app.get("/api/admin/surveys-compare-export.:format(csv|xlsx)", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureSurveyTables();
      const idsRaw = typeof req.query.ids === "string" ? req.query.ids : "";
      const ids = Array.from(new Set(idsRaw.split(",").map((s) => s.trim()).filter(Boolean))).slice(0, 4);
      if (ids.length < 2) {
        return res.status(400).json({ error: "min_two_surveys" });
      }
      const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const format = req.params.format as "csv" | "xlsx";

      const entries: ComparisonInputEntry[] = [];
      for (const id of ids) {
        const [s] = await db.select().from(surveysTable).where(eq(surveysTable.id, id)).limit(1);
        if (!s) continue;
        if (!userCanAccessFront(req, s.frontId)) {
          return res.status(403).json({ error: "forbidden" });
        }
        const [invs, resps] = await Promise.all([
          db.select().from(surveyInvitations).where(and(eq(surveyInvitations.surveyId, s.id), gte(surveyInvitations.createdAt, since))),
          db.select().from(surveyResponses).where(and(eq(surveyResponses.surveyId, s.id), gte(surveyResponses.completedAt, since))),
        ]);
        const totals = aggregateReportTotals({
          invitations: invs.map((i) => ({ status: i.status, openedAt: i.openedAt, answeredAt: i.answeredAt })),
          responses: resps.map((r) => ({ starScores: r.starScores, aiBucket: r.aiBucket })),
          offers: [],
          approvedGiftCardsOreById: new Map(),
        });
        const positives = (totals.sentimentDistribution.veldig_positiv ?? 0) + (totals.sentimentDistribution.positiv ?? 0);
        const negatives = (totals.sentimentDistribution.negativ ?? 0) + (totals.sentimentDistribution.krever_oppfolging ?? 0);
        entries.push({
          surveyId: s.id, title: s.title, slug: s.slug, status: s.status,
          invitationsSent: totals.invitationsSent,
          invitationsOpened: totals.invitationsOpened,
          invitationsAnswered: totals.invitationsAnswered,
          npsScore: totals.npsScore,
          responses: resps.length,
          positives, negatives,
        });
      }
      if (entries.length < 2) {
        return res.status(400).json({ error: "min_two_surveys" });
      }
      const rows = buildSurveyComparison(entries);
      const header = ["kpi", ...rows.map((r) => `${r.title} (${r.slug})${r.isBaseline ? " [baseline]" : ""}`)];
      const dataRows: Array<Array<unknown>> = [
        ["Invitasjoner sendt", ...rows.map((r) => r.invitationsSent.display)],
        ["Åpne-rate", ...rows.map((r) => `${r.openRate.display}${r.isBaseline ? "" : ` (${r.openRate.significance})`}`)],
        ["Svar-rate", ...rows.map((r) => `${r.completionRate.display}${r.isBaseline ? "" : ` (${r.completionRate.significance})`}`)],
        ["NPS", ...rows.map((r) => `${r.npsScore.display}${r.isBaseline ? "" : ` (${r.npsScore.significance})`}`)],
        ["Andel positive", ...rows.map((r) => `${r.positiveShare.display}${r.isBaseline ? "" : ` (${r.positiveShare.significance})`}`)],
        ["Andel negative", ...rows.map((r) => `${r.negativeShare.display}${r.isBaseline ? "" : ` (${r.negativeShare.significance})`}`)],
        ["Antall svar i perioden", ...rows.map((r) => r.responses)],
      ];
      const filenameBase = `tilfredshet-sammenligning-${days}d`;
      if (format === "csv") {
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${filenameBase}.csv"`);
        res.send(rowsToCsv(header, dataRows));
        return;
      }
      const XLSX = await import("xlsx");
      const data = [header, ...dataRows.map((r) => r.map((v) => v ?? ""))];
      const ws = XLSX.utils.aoa_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "sammenligning");
      const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", `attachment; filename="${filenameBase}.xlsx"`);
      res.send(buf);
    } catch (err) {
      logger.error(TAG, "GET /api/admin/surveys-compare-export feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Hjemskjerm-widget-data: åpne godkjenninger + nye svar i dag + 30d NPS-trend.
  app.get("/api/admin/surveys-widget-summary", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureSurveyTables();
      await ensureSurveyOfferTables();
      const session = sessionOf(req);
      const frontFilter = session.role !== "superadmin" && session.frontId ? session.frontId : null;
      const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
      const monthStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

      const queueWhere = frontFilter
        ? and(eq(surveyApprovalQueue.status, "pending"), eq(surveyApprovalQueue.frontId, frontFilter))
        : eq(surveyApprovalQueue.status, "pending");
      const [pendingCount] = await db.select({ c: sql<number>`count(*)::int` }).from(surveyApprovalQueue).where(queueWhere);

      const respWhere = frontFilter
        ? and(eq(surveyResponses.frontId, frontFilter), gte(surveyResponses.completedAt, dayStart))
        : gte(surveyResponses.completedAt, dayStart);
      const [todayResp] = await db.select({ c: sql<number>`count(*)::int` }).from(surveyResponses).where(respWhere);

      // 30d sentiment-trend: bucket-vekt per dag.
      const trendWhere = frontFilter
        ? and(eq(surveyResponses.frontId, frontFilter), gte(surveyResponses.completedAt, monthStart))
        : gte(surveyResponses.completedAt, monthStart);
      const trendRows = await db.select({
        day: sql<string>`to_char(${surveyResponses.completedAt}, 'YYYY-MM-DD')`,
        avg: sql<number>`AVG(CASE
          WHEN ${surveyResponses.aiBucket} = 'veldig_positiv' THEN 1
          WHEN ${surveyResponses.aiBucket} = 'positiv' THEN 0.5
          WHEN ${surveyResponses.aiBucket} = 'negativ' THEN -0.5
          WHEN ${surveyResponses.aiBucket} = 'krever_oppfolging' THEN -1
          ELSE 0 END)::float`,
        n: sql<number>`count(*)::int`,
      }).from(surveyResponses).where(trendWhere).groupBy(sql`to_char(${surveyResponses.completedAt}, 'YYYY-MM-DD')`).orderBy(sql`to_char(${surveyResponses.completedAt}, 'YYYY-MM-DD')`);

      res.json({
        pendingApprovals: pendingCount?.c ?? 0,
        todayResponses: todayResp?.c ?? 0,
        trend30d: trendRows.map((r) => ({ date: r.day, score: Number(r.avg ?? 0), count: r.n })),
      });
    } catch (err) {
      logger.error(TAG, "GET /api/admin/surveys-widget-summary feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #871 — Liste over produkter som faktisk har survey-invitasjoner,
  // brukt av Undersokelser-dashbordet for å fylle produkt-velgeren. Filtreres
  // per front (samme regler som weekly-aggregate-endepunktet) slik at ikke-
  // superadmins kun ser produkter som er knyttet til invitasjoner i deres
  // egen front.
  app.get("/api/admin/surveys-products-list", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureSurveyTables();
      const session = sessionOf(req);
      const requestedFront = typeof req.query.front === "string" ? req.query.front.trim() : "";

      let frontIdFilter: string | null = null;
      const wantsAll = requestedFront === "" || requestedFront === "all" || requestedFront === "alle";
      if (session.role !== "superadmin") {
        if (!session.frontId) return res.json({ rows: [] });
        frontIdFilter = session.frontId;
      } else if (!wantsAll) {
        const [f] = await db.select({ id: fronts.id }).from(fronts).where(eq(fronts.slug, requestedFront)).limit(1);
        if (!f) return res.json({ rows: [] });
        if (!userCanAccessFront(req, f.id)) return res.status(403).json({ error: "forbidden" });
        frontIdFilter = f.id;
      }

      const filterParts: ReturnType<typeof sql>[] = [sql`si.product_id IS NOT NULL`];
      if (frontIdFilter) filterParts.push(sql`si.front_id = ${frontIdFilter}`);
      const whereClause = filterParts.reduce<ReturnType<typeof sql>>(
        (acc, part, i) => (i === 0 ? part : sql`${acc} AND ${part}`),
        sql``,
      );

      const result = await db.execute(sql`
        SELECT p.id AS id, p.slug AS slug, p.name AS name,
               COUNT(DISTINCT si.id)::int AS invitation_count
          FROM survey_invitations si
          JOIN products p ON p.id = si.product_id
         WHERE ${whereClause}
         GROUP BY p.id, p.slug, p.name
         ORDER BY invitation_count DESC, p.name ASC
         LIMIT 200
      `);
      const rows = ((result as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? []).map((r) => ({
        id: String(r.id ?? ""),
        slug: String(r.slug ?? ""),
        name: String(r.name ?? ""),
        invitationCount: Number(r.invitation_count ?? 0),
      }));
      res.json({ rows });
    } catch (err) {
      logger.error(TAG, "GET /api/admin/surveys-products-list feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #860 — Per-uke aggregat for tilfredshets-undersøkelse-dashbordet.
  // Query: ?front=<slug|all>&weeks=<1-52>&product=<slug|id|all>
  // Front-scope:
  //   - Superadmin (uten frontId i session) kan be om "all" eller en spesifikk slug.
  //   - Andre admin-roller låses til sin egen frontId (uavhengig av query-param).
  // Task #871 — valgfritt produkt-filter (slug eller id). Filtrerer
  // invitasjoner til de som er knyttet til ett bestemt produkt/SKU.
  app.get("/api/admin/surveys-weekly-aggregate", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureSurveyTables();
      const session = sessionOf(req);
      const weeks = Math.max(1, Math.min(52, Number(req.query.weeks) || 8));
      const requestedFront = typeof req.query.front === "string" ? req.query.front.trim() : "";
      const format = (typeof req.query.format === "string" ? req.query.format.toLowerCase() : "json").trim();
      const wantsCsv = format === "csv";
      const requestedProduct = typeof req.query.product === "string" ? req.query.product.trim() : "";

      // Resolve frontId-filter. Mockup-en sender "alle"/"all"/"" for hele
      // bakside-aggregatet. Ikke-superadmin får alltid sin egen frontId.
      let frontIdFilter: string | null = null;
      let frontSlug: string | null = null;
      const wantsAll = requestedFront === "" || requestedFront === "all" || requestedFront === "alle";

      if (session.role !== "superadmin") {
        if (!session.frontId) {
          if (wantsCsv) {
            return sendWeeklyAggregateCsv(res, { frontSlug: null, weeks, rows: [] });
          }
          return res.json({ front: null, frontSlug: null, weeks, product: null, productSlug: null, productName: null, rows: [] });
        }
        frontIdFilter = session.frontId;
        const [f] = await db.select({ slug: fronts.slug }).from(fronts).where(eq(fronts.id, session.frontId)).limit(1);
        frontSlug = f?.slug ?? null;
      } else if (!wantsAll) {
        // Superadmin har bedt om en spesifikk front via slug.
        const [f] = await db.select({ id: fronts.id, slug: fronts.slug }).from(fronts).where(eq(fronts.slug, requestedFront)).limit(1);
        if (!f) {
          if (wantsCsv) {
            return sendWeeklyAggregateCsv(res, { frontSlug: requestedFront, weeks, rows: [] });
          }
          return res.json({ front: null, frontSlug: requestedFront, weeks, product: null, productSlug: null, productName: null, rows: [] });
        }
        if (!userCanAccessFront(req, f.id)) {
          return res.status(403).json({ error: "forbidden" });
        }
        frontIdFilter = f.id;
        frontSlug = f.slug;
      }

      // Resolve produkt-filter. Aksepterer både slug og id; "alle"/"all"/"" = ingen filter.
      // Task #871-hardening — produktet må faktisk ha minst én invitasjon
      // innenfor admin-ens effektive front-scope; ellers returnerer vi
      // tomt resultat uten å lekke produkt-metadata på tvers av fronter.
      let productIdFilter: string | null = null;
      let productSlug: string | null = null;
      let productName: string | null = null;
      const wantsAllProducts = requestedProduct === "" || requestedProduct === "all" || requestedProduct === "alle";
      if (!wantsAllProducts) {
        const scopeFilter = frontIdFilter
          ? sql`AND si.front_id = ${frontIdFilter}`
          : sql``;
        const lookup = await db.execute(sql`
          SELECT p.id AS id, p.slug AS slug, p.name AS name
            FROM products p
           WHERE (p.slug = ${requestedProduct} OR p.id = ${requestedProduct})
             AND EXISTS (
               SELECT 1 FROM survey_invitations si
                WHERE si.product_id = p.id
                  ${scopeFilter}
             )
           LIMIT 1
        `);
        const row = ((lookup as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];
        if (!row) {
          return res.json({
            front: frontIdFilter,
            frontSlug,
            weeks,
            product: null,
            productSlug: null,
            productName: null,
            rows: [],
          });
        }
        productIdFilter = String(row.id);
        productSlug = String(row.slug);
        productName = String(row.name);
      }

      // Cutoff = mandag i ISO-uka som ligger `weeks - 1` uker bakover, slik at
      // GROUP BY date_trunc('week', …) gir nøyaktig `weeks` mulige bøtter.
      const now = new Date();
      const cutoff = new Date(now.getTime() - (weeks * 7 + 7) * 24 * 60 * 60 * 1000);

      // SQL: kohort-aggregat per ISO-uke. COUNT(DISTINCT) brukes for å unngå
      // dobbeltelling ved LEFT JOIN mot survey_responses (1 invitasjon kan
      // i teorien matches av 0 eller 1 svar, men FILTER + DISTINCT er trygt).
      const filterParts: ReturnType<typeof sql>[] = [
        sql`si.created_at >= ${cutoff}`,
      ];
      if (frontIdFilter) {
        filterParts.push(sql`si.front_id = ${frontIdFilter}`);
      }
      if (productIdFilter) {
        filterParts.push(sql`si.product_id = ${productIdFilter}`);
      }
      const whereClause = filterParts.reduce<ReturnType<typeof sql>>((acc, part, i) => {
        return i === 0 ? part : sql`${acc} AND ${part}`;
      }, sql``);

      const result = await db.execute(sql`
        SELECT
          to_char(date_trunc('week', si.created_at), 'YYYY-MM-DD') AS week_start,
          to_char(date_trunc('week', si.created_at), 'IYYY"-W"IW') AS iso_week,
          COUNT(DISTINCT si.id)::int AS invitasjoner,
          COUNT(DISTINCT si.id) FILTER (WHERE si.reminder_sent_at IS NOT NULL)::int AS paaminnelser,
          COUNT(DISTINCT sr.id) FILTER (
            WHERE sr.completed_at IS NOT NULL
              AND (si.reminder_sent_at IS NULL OR sr.completed_at < si.reminder_sent_at)
          )::int AS svar_for,
          COUNT(DISTINCT sr.id) FILTER (
            WHERE sr.completed_at IS NOT NULL
              AND si.reminder_sent_at IS NOT NULL
              AND sr.completed_at >= si.reminder_sent_at
          )::int AS svar_etter
        FROM survey_invitations si
        LEFT JOIN survey_responses sr ON sr.invitation_id = si.id
        WHERE ${whereClause}
        GROUP BY date_trunc('week', si.created_at)
        ORDER BY date_trunc('week', si.created_at) DESC
        LIMIT ${weeks}
      `);

      const rawRows = ((result as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? []).map<WeeklySurveyAggregateRaw>((r) => ({
        weekStart: String(r.week_start ?? ""),
        isoWeek: String(r.iso_week ?? ""),
        invitasjoner: Number(r.invitasjoner ?? 0),
        paaminnelser: Number(r.paaminnelser ?? 0),
        svarFor: Number(r.svar_for ?? 0),
        svarEtter: Number(r.svar_etter ?? 0),
      }));
      const rows = decorateWeeklyAggregateRows(rawRows);

      if (wantsCsv) {
        return sendWeeklyAggregateCsv(res, { frontSlug, weeks, rows });
      }

      res.json({
        front: frontIdFilter,
        frontSlug,
        weeks,
        product: productIdFilter,
        productSlug,
        productName,
        rows,
      });
    } catch (err) {
      logger.error(TAG, "GET /api/admin/surveys-weekly-aggregate feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #874 — Per-spørsmål-snitt + fritekst-feed for admin-Undersokelser-siden.
  // Query: ?front=<slug|all>&weeks=<1-52>&product=<slug|id|all>
  // Front-scope:
  //   - Superadmin (uten frontId i session) kan be om "all" eller en spesifikk slug.
  //   - Andre admin-roller låses til sin egen frontId (uavhengig av query-param).
  // Task #1375 — valgfritt produkt-filter (slug eller id). Filtrerer både
  // per-spørsmål-snitt og fritekst-feed til responser hvor invitasjonen er
  // knyttet til et bestemt produkt/SKU. Samme front-scope-hardening som
  // weekly-aggregate: produktet må eksistere innenfor admin-ens effektive
  // front-scope, ellers returneres tomt resultat uten å lekke metadata.
  app.get("/api/admin/surveys-question-feed", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureSurveyTables();
      const session = sessionOf(req);
      const weeks = Math.max(1, Math.min(52, Number(req.query.weeks) || 8));
      const requestedFront = typeof req.query.front === "string" ? req.query.front.trim() : "";
      const wantsAll = requestedFront === "" || requestedFront === "all" || requestedFront === "alle";
      const requestedProduct = typeof req.query.product === "string" ? req.query.product.trim() : "";
      const wantsAllProducts = requestedProduct === "" || requestedProduct === "all" || requestedProduct === "alle";

      let frontIdFilter: string | null = null;
      let frontSlug: string | null = null;

      if (session.role !== "superadmin") {
        if (!session.frontId) {
          return res.json({
            front: null, frontSlug: null, weeks,
            product: null, productSlug: null, productName: null,
            windowStart: null, windowEnd: null, previousStart: null, previousEnd: null,
            questions: [], comments: [],
          });
        }
        frontIdFilter = session.frontId;
        const [f] = await db.select({ slug: fronts.slug }).from(fronts).where(eq(fronts.id, session.frontId)).limit(1);
        frontSlug = f?.slug ?? null;
      } else if (!wantsAll) {
        const [f] = await db.select({ id: fronts.id, slug: fronts.slug }).from(fronts).where(eq(fronts.slug, requestedFront)).limit(1);
        if (!f) {
          return res.json({
            front: null, frontSlug: requestedFront, weeks,
            product: null, productSlug: null, productName: null,
            windowStart: null, windowEnd: null, previousStart: null, previousEnd: null,
            questions: [], comments: [],
          });
        }
        if (!userCanAccessFront(req, f.id)) {
          return res.status(403).json({ error: "forbidden" });
        }
        frontIdFilter = f.id;
        frontSlug = f.slug;
      }

      let productIdFilter: string | null = null;
      let productSlug: string | null = null;
      let productName: string | null = null;
      if (!wantsAllProducts) {
        const scopeFilter = frontIdFilter
          ? sql`AND si.front_id = ${frontIdFilter}`
          : sql``;
        const lookup = await db.execute(sql`
          SELECT p.id AS id, p.slug AS slug, p.name AS name
            FROM products p
           WHERE (p.slug = ${requestedProduct} OR p.id = ${requestedProduct})
             AND EXISTS (
               SELECT 1 FROM survey_invitations si
                WHERE si.product_id = p.id
                  ${scopeFilter}
             )
           LIMIT 1
        `);
        const row = ((lookup as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];
        if (!row) {
          return res.json({
            front: frontIdFilter,
            frontSlug,
            weeks,
            product: null,
            productSlug: null,
            productName: null,
            windowStart: null, windowEnd: null, previousStart: null, previousEnd: null,
            questions: [], comments: [],
          });
        }
        productIdFilter = String(row.id);
        productSlug = String(row.slug);
        productName = String(row.name);
      }

      const result = await computeSurveyQuestionFeed({
        frontId: frontIdFilter,
        weeks,
        productId: productIdFilter,
      });
      res.json({
        front: frontIdFilter,
        frontSlug,
        weeks,
        product: productIdFilter,
        productSlug,
        productName,
        windowStart: result.windowStart,
        windowEnd: result.windowEnd,
        previousStart: result.previousStart,
        previousEnd: result.previousEnd,
        questions: result.questions,
        comments: result.comments,
      });
    } catch (err) {
      logger.error(TAG, "GET /api/admin/surveys-question-feed feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Sentiment-tids-serie for InntektsPrognose-sekundær-akse.
  app.get("/api/admin/surveys-sentiment-trend", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureSurveyTables();
      const session = sessionOf(req);
      const frontFilter = session.role !== "superadmin" && session.frontId ? session.frontId : null;
      const days = Math.max(7, Math.min(365, Number(req.query.days) || 90));
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const where = frontFilter
        ? and(eq(surveyResponses.frontId, frontFilter), gte(surveyResponses.completedAt, since))
        : gte(surveyResponses.completedAt, since);
      const rows = await db.select({
        day: sql<string>`to_char(${surveyResponses.completedAt}, 'YYYY-MM-DD')`,
        avg: sql<number>`AVG(CASE
          WHEN ${surveyResponses.aiBucket} = 'veldig_positiv' THEN 1
          WHEN ${surveyResponses.aiBucket} = 'positiv' THEN 0.5
          WHEN ${surveyResponses.aiBucket} = 'negativ' THEN -0.5
          WHEN ${surveyResponses.aiBucket} = 'krever_oppfolging' THEN -1
          ELSE 0 END)::float`,
        n: sql<number>`count(*)::int`,
      }).from(surveyResponses).where(where).groupBy(sql`to_char(${surveyResponses.completedAt}, 'YYYY-MM-DD')`).orderBy(sql`to_char(${surveyResponses.completedAt}, 'YYYY-MM-DD')`);
      res.json({ days, trend: rows.map((r) => ({ date: r.day, score: Number(r.avg ?? 0), count: r.n })) });
    } catch (err) {
      logger.error(TAG, "GET /api/admin/surveys-sentiment-trend feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #3164 — GET /api/admin/subscriptions/cancellation-survey-notify-recipients
  // Returnerer nåværende mottakerliste fra system_settings.
  // `fallbackActive: true` hvis listen er tom og env-var brukes som fallback.
  app.get("/api/admin/subscriptions/cancellation-survey-notify-recipients", requireAdmin, asyncHandler(async (_req, res) => {
    const { getSystemSetting } = await import("../storage/fronts");
    const stored = await getSystemSetting<string[]>("cancellation_survey_notify_recipients");
    const recipients = Array.isArray(stored) ? stored.map((e: string) => e.trim()).filter(Boolean) : [];
    const fallbackActive = recipients.length === 0;
    res.json({ recipients, fallbackActive });
  }));

  // Task #3164 — PUT /api/admin/subscriptions/cancellation-survey-notify-recipients
  // Oppdaterer mottakerlisten i system_settings.
  // Body: { recipients: string[] } — kan være tom for å tilbakestille til env-var-fallback.
  app.put("/api/admin/subscriptions/cancellation-survey-notify-recipients", requireAdmin, asyncHandler(async (req, res) => {
    const { setSystemSetting } = await import("../storage/fronts");
    const rawList = Array.isArray(req.body?.recipients) ? req.body.recipients : [];
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const recipients: string[] = rawList.map((e: unknown) => String(e).trim()).filter((e: string) => emailRegex.test(e));
    await setSystemSetting("cancellation_survey_notify_recipients", recipients);
    res.json({ recipients });
  }));
}
