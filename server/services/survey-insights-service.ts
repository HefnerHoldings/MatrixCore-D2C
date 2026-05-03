// Aggregator for tilfredshets-undersøkelses-resultater (Task #851).
//
// Beregner NPS, snitt-rating per spørsmål (proxy for produkt-kategori),
// fritekst-feed med sentiment-merker og konverterings-rate på de åpne
// tilbudene (300 / 500 / 5000 kr) basert på rådata i `survey_responses`,
// `survey_invitations` og `survey_open_offers`.
//
// Funksjonene er rene — front-eierskap håndheves av routene som kaller
// dem inn (admin-surveys.ts).

import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { ensureSurveyOfferTables } from "./survey-offers-ensure";
import {
  surveys,
  surveyVersions,
  surveyResponses,
  surveyInvitations,
  surveyOpenOffers,
  surveyUgcSubmissions,
  surveyInterviewIntents,
  type Survey,
  type SurveyResponse,
} from "@shared/schema";

export interface SurveyInsightsQuestion {
  id: string;
  text: string;
  type: "star" | "nps" | "single_choice" | "multi_choice" | "free_text" | string;
  average: number | null;       // gjennomsnitt for star/nps (null for free_text/choice)
  count: number;                // antall responser med svar på dette spørsmålet
  npsScore: number | null;      // %promoters - %detractors (kun for nps)
  promoters?: number;
  passives?: number;
  detractors?: number;
}

export interface SurveyInsightsFreeTextItem {
  id: string;
  questionId: string;
  questionText: string;
  text: string;
  sentimentBucket: string | null;
  sentimentLabel: string | null;
  completedAt: string;
}

export interface SurveyNpsTrendPoint {
  periodStart: string;          // ISO-dato (mandag i ukens start, UTC)
  periodLabel: string;          // f.eks. "2026-W18" (ISO uke)
  responses: number;            // antall NPS-svar i perioden
  promoters: number;
  passives: number;
  detractors: number;
  nps: number | null;           // null hvis 0 svar
}

export interface SurveyOfferConversion {
  rewardLabel: string;          // "300 kr", "500 kr", "5000 kr"
  rewardOre: number;
  offerType: string;            // image | video | interview
  issued: number;
  submitted: number;
  approved: number;
  rejected: number;
  conversionRate: number;       // submitted/issued
  approvalRate: number;         // approved/submitted
}

export interface SurveyInsights {
  survey: { id: string; title: string; slug: string; frontId: string };
  totals: {
    invitations: number;
    responses: number;
    responseRate: number;       // responses/invitations
    averageOverall: number | null;
    nps: number | null;
    promoters: number;
    passives: number;
    detractors: number;
    negativeFollowups: number;  // responser med bucket=krever_oppfolging eller negativ
  };
  perQuestion: SurveyInsightsQuestion[];
  freeText: SurveyInsightsFreeTextItem[];
  offers: SurveyOfferConversion[];
  npsTrend: SurveyNpsTrendPoint[]; // sortert kronologisk; tom hvis ingen NPS-svar
  npsTrendDelta: number | null;    // siste periode minus forrige (null < 2 perioder)
}

interface GraphNodeLike {
  id: string;
  kind?: string;
  questionType?: string;
  questionText?: string;
  label?: string;
}

const SENTIMENT_LABELS: Record<string, string> = {
  veldig_positiv: "Veldig positiv",
  positiv: "Positiv",
  noytral: "Nøytral",
  negativ: "Negativ",
  krever_oppfolging: "Krever oppfølging",
};

// Kanonisk reward-modell for de tre obligatoriske tilbuds-tierene i
// Tilfredshets-undersøkelsen 2026. `survey-offers-service` lagrer
// intervju-tilbud med `rewardOre = 0` (gavekort utstedes manuelt etter
// fullført intervju), men forretnings-verdien for admin er 5000 kr.
// Vi grupperer derfor på `offerType` istedenfor rå `rewardOre`, slik
// at intervju-konverteringen havner i 5000 kr-bøtten — ikke i en
// fantom 0 kr-rad.
const CANONICAL_OFFER_TIERS: Array<{ offerType: string; rewardOre: number; label: string }> = [
  { offerType: "image",     rewardOre:  30000, label: "300 kr" },
  { offerType: "video",     rewardOre:  50000, label: "500 kr" },
  { offerType: "interview", rewardOre: 500000, label: "5000 kr" },
];

// Returnerer ISO-uke-mandag (UTC, midnatt) for en gitt dato. Brukes
// for å gruppere NPS-trend-punkter i ukentlige bøtter.
function isoWeekStartUtc(d: Date): Date {
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  // ISO-uke: mandag = 1 ... søndag = 7
  const day = utc.getUTCDay() || 7;
  if (day !== 1) utc.setUTCDate(utc.getUTCDate() - (day - 1));
  return utc;
}

function isoWeekLabel(d: Date): string {
  // Standard ISO-8601 år+uke (Torsdags-regelen).
  const tmp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function tierForOffer(offerType: string, rewardOre: number): { offerType: string; rewardOre: number; label: string } {
  const canonical = CANONICAL_OFFER_TIERS.find((t) => t.offerType === offerType);
  if (canonical) return canonical;
  // Ukjent type — bruk rå reward-verdi (vises adskilt fra de tre tierene).
  return {
    offerType,
    rewardOre,
    label: rewardOre > 0 ? `${Math.round(rewardOre / 100)} kr` : offerType,
  };
}

/**
 * Henter aktiv graf for en survey. Foretrekker `currentVersionId`
 * (publisert), ellers seneste versjon.
 */
async function loadSurveyGraph(survey: Survey): Promise<{
  versionId: string | null;
  nodes: GraphNodeLike[];
}> {
  let versionRow = null as null | { id: string; graphJson: unknown };
  if (survey.currentVersionId) {
    const [row] = await db
      .select({ id: surveyVersions.id, graphJson: surveyVersions.graphJson })
      .from(surveyVersions)
      .where(eq(surveyVersions.id, survey.currentVersionId))
      .limit(1);
    versionRow = row ?? null;
  }
  if (!versionRow) {
    const [row] = await db
      .select({ id: surveyVersions.id, graphJson: surveyVersions.graphJson })
      .from(surveyVersions)
      .where(eq(surveyVersions.surveyId, survey.id))
      .orderBy(desc(surveyVersions.version))
      .limit(1);
    versionRow = row ?? null;
  }
  if (!versionRow) return { versionId: null, nodes: [] };
  const graph = (versionRow.graphJson ?? {}) as { nodes?: GraphNodeLike[] };
  return { versionId: versionRow.id, nodes: Array.isArray(graph.nodes) ? graph.nodes : [] };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function parseNumeric(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export async function computeSurveyInsights(survey: Survey): Promise<SurveyInsights> {
  // Sørg for at offer-tabellene finnes — i ferske miljøer kan
  // `survey_open_offers`/`survey_ugc_submissions`/`survey_interview_intents`
  // mangle, og uten dette ville insights-routene 500-feile.
  await ensureSurveyOfferTables().catch(() => undefined);
  const [{ nodes }, responses, invitations, offers] = await Promise.all([
    loadSurveyGraph(survey),
    db.select().from(surveyResponses).where(eq(surveyResponses.surveyId, survey.id)).orderBy(desc(surveyResponses.completedAt)),
    db.select().from(surveyInvitations).where(eq(surveyInvitations.surveyId, survey.id)),
    db.select().from(surveyOpenOffers).where(eq(surveyOpenOffers.surveyId, survey.id)),
  ]);

  // Bygg spørsmåls-katalog fra graf-en.
  const questions = nodes.filter((n) => n.kind === "question");
  const questionById = new Map<string, GraphNodeLike>(questions.map((q) => [q.id, q] as const));

  // Per-spørsmål akkumulator.
  const perQ = new Map<string, {
    sumStar: number;
    countStar: number;
    promoters: number;
    passives: number;
    detractors: number;
    countNps: number;
    countAny: number;
  }>();
  function bucketAcc(id: string) {
    let cur = perQ.get(id);
    if (!cur) {
      cur = { sumStar: 0, countStar: 0, promoters: 0, passives: 0, detractors: 0, countNps: 0, countAny: 0 };
      perQ.set(id, cur);
    }
    return cur;
  }

  // Aggregér star + nps + valg.
  let overallSum = 0;
  let overallCount = 0;
  let totalPromoters = 0;
  let totalPassives = 0;
  let totalDetractors = 0;
  let totalNps = 0;
  let negativeFollowups = 0;

  // Ukentlige NPS-bøtter for trend-kurven.
  const trendByWeek = new Map<string, { periodStart: Date; promoters: number; passives: number; detractors: number; responses: number }>();

  for (const r of responses) {
    const stars = asRecord(r.starScores);
    const choices = asRecord(r.choices);
    const free = asRecord(r.freeText);
    const completed = r.completedAt instanceof Date ? r.completedAt : new Date(String(r.completedAt));
    const weekStart = isoWeekStartUtc(completed);
    const weekKey = weekStart.toISOString();
    let weekBucket = trendByWeek.get(weekKey);

    for (const [qid, raw] of Object.entries(stars)) {
      const v = parseNumeric(raw);
      if (v == null) continue;
      const acc = bucketAcc(qid);
      acc.countAny += 1;
      const q = questionById.get(qid);
      if (q?.questionType === "nps") {
        const score = Math.max(0, Math.min(10, Math.round(v)));
        acc.countNps += 1;
        totalNps += 1;
        if (!weekBucket) {
          weekBucket = { periodStart: weekStart, promoters: 0, passives: 0, detractors: 0, responses: 0 };
          trendByWeek.set(weekKey, weekBucket);
        }
        weekBucket.responses += 1;
        if (score >= 9) { acc.promoters += 1; totalPromoters += 1; weekBucket.promoters += 1; }
        else if (score >= 7) { acc.passives += 1; totalPassives += 1; weekBucket.passives += 1; }
        else { acc.detractors += 1; totalDetractors += 1; weekBucket.detractors += 1; }
      } else {
        // Behandle som star (1..5 typisk).
        acc.sumStar += v;
        acc.countStar += 1;
        overallSum += v;
        overallCount += 1;
      }
    }
    for (const qid of Object.keys(choices)) {
      bucketAcc(qid).countAny += 1;
    }
    for (const qid of Object.keys(free)) {
      bucketAcc(qid).countAny += 1;
    }

    if (r.aiBucket === "negativ" || r.aiBucket === "krever_oppfolging") {
      negativeFollowups += 1;
    }
  }

  const perQuestion: SurveyInsightsQuestion[] = [];
  for (const q of questions) {
    const acc = perQ.get(q.id);
    const text = q.questionText ?? q.label ?? q.id;
    const type = (q.questionType ?? "star") as SurveyInsightsQuestion["type"];
    if (!acc) {
      perQuestion.push({ id: q.id, text, type, average: null, count: 0, npsScore: null });
      continue;
    }
    if (type === "nps" && acc.countNps > 0) {
      const nps = Math.round(((acc.promoters - acc.detractors) / acc.countNps) * 100);
      perQuestion.push({
        id: q.id,
        text,
        type,
        average: acc.countStar > 0 ? acc.sumStar / acc.countStar : null,
        count: acc.countNps,
        npsScore: nps,
        promoters: acc.promoters,
        passives: acc.passives,
        detractors: acc.detractors,
      });
    } else {
      perQuestion.push({
        id: q.id,
        text,
        type,
        average: acc.countStar > 0 ? acc.sumStar / acc.countStar : null,
        count: acc.countAny,
        npsScore: null,
      });
    }
  }

  // Fritekst-feed (sortert av nyligst først). Tar de 200 nyligste for ytelse.
  const freeText: SurveyInsightsFreeTextItem[] = [];
  for (const r of responses) {
    const free = asRecord(r.freeText);
    for (const [qid, value] of Object.entries(free)) {
      const text = typeof value === "string" ? value.trim() : "";
      if (!text) continue;
      const q = questionById.get(qid);
      freeText.push({
        id: `${r.id}:${qid}`,
        questionId: qid,
        questionText: q?.questionText ?? q?.label ?? qid,
        text,
        sentimentBucket: r.aiBucket,
        sentimentLabel: r.aiBucket ? SENTIMENT_LABELS[r.aiBucket] ?? r.aiBucket : null,
        completedAt: (r.completedAt instanceof Date ? r.completedAt : new Date(String(r.completedAt))).toISOString(),
      });
      if (freeText.length >= 200) break;
    }
    if (freeText.length >= 200) break;
  }

  // Tilbuds-konvertering. Henter UGC-moderation + intervju-status for å vise
  // godkjent vs avvist i tillegg til submitted.
  const offerIds = offers.map((o) => o.id);
  const [ugcRows, interviewRows] = offerIds.length
    ? await Promise.all([
        db.select().from(surveyUgcSubmissions).where(inArray(surveyUgcSubmissions.offerId, offerIds)),
        db.select().from(surveyInterviewIntents).where(inArray(surveyInterviewIntents.offerId, offerIds)),
      ])
    : [[] as (typeof surveyUgcSubmissions.$inferSelect)[], [] as (typeof surveyInterviewIntents.$inferSelect)[]];
  const ugcByOffer = new Map<string, typeof ugcRows[number]>();
  for (const u of ugcRows) ugcByOffer.set(u.offerId, u);
  const intentByOffer = new Map<string, typeof interviewRows[number]>();
  for (const i of interviewRows) intentByOffer.set(i.offerId, i);

  // Pre-seed alle tre kanoniske tier-bøtter slik at tabellen alltid
  // viser 300 / 500 / 5000 kr — også når en av dem har 0 utstedte.
  const offerBuckets = new Map<string, SurveyOfferConversion>();
  for (const tier of CANONICAL_OFFER_TIERS) {
    offerBuckets.set(tier.offerType, {
      rewardLabel: tier.label,
      rewardOre: tier.rewardOre,
      offerType: tier.offerType,
      issued: 0,
      submitted: 0,
      approved: 0,
      rejected: 0,
      conversionRate: 0,
      approvalRate: 0,
    });
  }

  for (const offer of offers) {
    const tier = tierForOffer(offer.offerType, offer.rewardOre);
    // For ukjente offer-types bruker vi rewardOre som diskriminator slik
    // at 300/500/5000-bøttene aldri blir forurenset av annet.
    const key = CANONICAL_OFFER_TIERS.some((t) => t.offerType === offer.offerType)
      ? offer.offerType
      : `${tier.offerType}:${tier.rewardOre}`;
    let bucket = offerBuckets.get(key);
    if (!bucket) {
      bucket = {
        rewardLabel: tier.label,
        rewardOre: tier.rewardOre,
        offerType: tier.offerType,
        issued: 0,
        submitted: 0,
        approved: 0,
        rejected: 0,
        conversionRate: 0,
        approvalRate: 0,
      };
      offerBuckets.set(key, bucket);
    }
    bucket.issued += 1;
    if (offer.status === "submitted" || offer.submittedAt) bucket.submitted += 1;
    const ugc = ugcByOffer.get(offer.id);
    if (ugc?.moderationStatus === "approved") bucket.approved += 1;
    else if (ugc?.moderationStatus === "rejected") bucket.rejected += 1;
    const intent = intentByOffer.get(offer.id);
    if (intent?.status === "completed") bucket.approved += 1;
    else if (intent?.status === "declined") bucket.rejected += 1;
  }

  const offersList = Array.from(offerBuckets.values()).map((b) => ({
    ...b,
    conversionRate: b.issued > 0 ? b.submitted / b.issued : 0,
    approvalRate: b.submitted > 0 ? b.approved / b.submitted : 0,
  }));
  offersList.sort((a, b) => a.rewardOre - b.rewardOre);

  // Bygg sortert NPS-trend (kronologisk). Beregn delta = siste − nest siste.
  const npsTrend: SurveyNpsTrendPoint[] = Array.from(trendByWeek.values())
    .sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime())
    .map((b) => ({
      periodStart: b.periodStart.toISOString(),
      periodLabel: isoWeekLabel(b.periodStart),
      responses: b.responses,
      promoters: b.promoters,
      passives: b.passives,
      detractors: b.detractors,
      nps: b.responses > 0 ? Math.round(((b.promoters - b.detractors) / b.responses) * 100) : null,
    }));
  let npsTrendDelta: number | null = null;
  if (npsTrend.length >= 2) {
    const last = npsTrend[npsTrend.length - 1].nps;
    const prev = npsTrend[npsTrend.length - 2].nps;
    if (last != null && prev != null) npsTrendDelta = last - prev;
  }

  return {
    survey: { id: survey.id, title: survey.title, slug: survey.slug, frontId: survey.frontId },
    totals: {
      invitations: invitations.length,
      responses: responses.length,
      responseRate: invitations.length > 0 ? responses.length / invitations.length : 0,
      averageOverall: overallCount > 0 ? overallSum / overallCount : null,
      nps: totalNps > 0 ? Math.round(((totalPromoters - totalDetractors) / totalNps) * 100) : null,
      promoters: totalPromoters,
      passives: totalPassives,
      detractors: totalDetractors,
      negativeFollowups,
    },
    perQuestion,
    freeText,
    offers: offersList,
    npsTrend,
    npsTrendDelta,
  };
}

/**
 * Bygger en CSV med én rad per respons (én rad per spørsmål-svar) + en
 * oppsummerings-blokk med totalene + per-tilbud konvertering. Tegnsett
 * UTF-8 med BOM så Excel åpner det riktig på norsk lokal.
 */
export async function buildSurveyInsightsCsv(survey: Survey): Promise<string> {
  const insights = await computeSurveyInsights(survey);
  const lines: string[] = [];
  const esc = (v: unknown): string => {
    const s = v == null ? "" : String(v);
    if (/[",\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };

  lines.push("Tilfredshets-undersøkelse 2026 — eksport");
  lines.push(`Undersøkelse;${esc(insights.survey.title)};Slug;${esc(insights.survey.slug)}`);
  lines.push(`Eksportert;${new Date().toISOString()}`);
  lines.push("");

  lines.push("Totaler");
  lines.push("Felt;Verdi");
  lines.push(`Invitasjoner;${insights.totals.invitations}`);
  lines.push(`Responser;${insights.totals.responses}`);
  lines.push(`Svarprosent;${(insights.totals.responseRate * 100).toFixed(1)} %`);
  lines.push(`Snitt overall;${insights.totals.averageOverall != null ? insights.totals.averageOverall.toFixed(2) : "—"}`);
  lines.push(`NPS;${insights.totals.nps != null ? insights.totals.nps : "—"}`);
  lines.push(`Promoters;${insights.totals.promoters}`);
  lines.push(`Passives;${insights.totals.passives}`);
  lines.push(`Detractors;${insights.totals.detractors}`);
  lines.push(`Negative som krever oppfølging;${insights.totals.negativeFollowups}`);
  lines.push("");

  lines.push("Snitt per spørsmål / kategori");
  lines.push("Spørsmål;Type;Antall svar;Snitt;NPS");
  for (const q of insights.perQuestion) {
    lines.push([
      esc(q.text),
      esc(q.type),
      esc(q.count),
      esc(q.average != null ? q.average.toFixed(2) : ""),
      esc(q.npsScore != null ? q.npsScore : ""),
    ].join(";"));
  }
  lines.push("");

  lines.push("NPS-trend (ukentlig)");
  lines.push("Periode;Start;Responser;Promoters;Passives;Detractors;NPS");
  for (const t of insights.npsTrend) {
    lines.push([
      esc(t.periodLabel),
      esc(t.periodStart),
      esc(t.responses),
      esc(t.promoters),
      esc(t.passives),
      esc(t.detractors),
      esc(t.nps != null ? t.nps : ""),
    ].join(";"));
  }
  if (insights.npsTrendDelta != null) {
    lines.push(`Delta siste vs. forrige periode;${insights.npsTrendDelta >= 0 ? "+" : ""}${insights.npsTrendDelta}`);
  }
  lines.push("");

  lines.push("Tilbuds-konvertering");
  lines.push("Tilbud;Belønning;Utstedt;Innsendt;Godkjent;Avvist;Konvertering;Godkjenningsrate");
  for (const o of insights.offers) {
    lines.push([
      esc(o.offerType),
      esc(o.rewardLabel),
      esc(o.issued),
      esc(o.submitted),
      esc(o.approved),
      esc(o.rejected),
      esc(`${(o.conversionRate * 100).toFixed(1)} %`),
      esc(`${(o.approvalRate * 100).toFixed(1)} %`),
    ].join(";"));
  }
  lines.push("");

  lines.push("Fritekst-svar");
  lines.push("Tidspunkt;Spørsmål;Sentiment;Tekst");
  for (const f of insights.freeText) {
    lines.push([esc(f.completedAt), esc(f.questionText), esc(f.sentimentLabel ?? ""), esc(f.text)].join(";"));
  }

  return "\uFEFF" + lines.join("\n");
}

// Re-eksport for tester.
export const __test__ = { tierForOffer, CANONICAL_OFFER_TIERS };
export type { Survey, SurveyResponse };
