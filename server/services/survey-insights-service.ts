// Aggregator for tilfredshets-undersøkelses-resultater (Task #851).
//
// Beregner NPS, snitt-rating per spørsmål (proxy for produkt-kategori),
// fritekst-feed med sentiment-merker og konverterings-rate på de åpne
// tilbudene (300 / 500 / 5000 kr) basert på rådata i `survey_responses`,
// `survey_invitations` og `survey_open_offers`.
//
// Funksjonene er rene — front-eierskap håndheves av routene som kaller
// dem inn (admin-surveys.ts).

import { and, desc, eq, gte, inArray } from "drizzle-orm";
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

// =====================================================================
// Task #874 — Per-spørsmål-aggregat + fritekst-feed for admin-Undersokelser-siden.
//
// Beregner snitt-score per kvantitativt spørsmål (star/nps) for valgt
// dato-vindu + samme lengde forrige periode (delta-trend), pluss en
// fritekst-feed med kunde-alias, dato og rating (snitt av star-svarene
// i samme respons). Front-scope håndheves av kalleren (route-handler).
// =====================================================================

const NB_MONTH_SHORT = [
  "jan", "feb", "mar", "apr", "mai", "jun",
  "jul", "aug", "sep", "okt", "nov", "des",
];

function fmtNbDate(d: Date): string {
  const day = d.getUTCDate();
  const month = NB_MONTH_SHORT[d.getUTCMonth()] ?? String(d.getUTCMonth() + 1);
  return `${day}. ${month}`;
}

function shortAlias(seed: string | null | undefined, fallback: string): string {
  const src = (seed ?? fallback ?? "").trim();
  if (!src) return "Anonym";
  // Stabil 4-sifret hash av seed → "Kunde XXXX". Ikke kryptografisk —
  // kun for å unngå å avsløre rå customerId i admin-feeden.
  let h = 0;
  for (let i = 0; i < src.length; i++) {
    h = (h * 31 + src.charCodeAt(i)) | 0;
  }
  const num = Math.abs(h) % 10000;
  return `Kunde ${String(num).padStart(4, "0")}`;
}

export interface QuestionScoreRow {
  id: string;
  text: string;
  type: "star" | "nps" | string;
  current: number;
  previous: number;
  responseCount: number;
  previousCount: number;
}

// Task #876 — sentiment + tema kommer fra `survey_responses.aiBucket`
// (sentiment-bucket) og `survey_responses.aiSentiment` (tema-bucket),
// populert av `processSurveySentimentBucketing`-jobben. Vi defaulter til
// `noytral`/`annet` for rader som ikke er klassifisert ennå, slik at UI
// alltid kan rendre filterbrikker uten å måtte håndtere null.
export type SurveySentimentKey =
  | "veldig_positiv"
  | "positiv"
  | "noytral"
  | "negativ"
  | "krever_oppfolging";
export type SurveyThemeKey =
  | "leveranse"
  | "pris"
  | "smak"
  | "kundeservice"
  | "produkt"
  | "annet";

export interface FreetextCommentRow {
  id: string;
  iso: string;
  createdAt: string;
  date: string;
  frontId: string;
  frontSlug: string | null;
  customerAlias: string;
  rating: number;
  text: string;
  questionId: string;
  sentiment: SurveySentimentKey;
  theme: SurveyThemeKey;
}

const VALID_SENTIMENTS: ReadonlySet<SurveySentimentKey> = new Set([
  "veldig_positiv", "positiv", "noytral", "negativ", "krever_oppfolging",
]);
const VALID_THEMES: ReadonlySet<SurveyThemeKey> = new Set([
  "leveranse", "pris", "smak", "kundeservice", "produkt", "annet",
]);
function coerceSentiment(v: unknown): SurveySentimentKey {
  return typeof v === "string" && VALID_SENTIMENTS.has(v as SurveySentimentKey)
    ? (v as SurveySentimentKey)
    : "noytral";
}
function coerceTheme(v: unknown): SurveyThemeKey {
  return typeof v === "string" && VALID_THEMES.has(v as SurveyThemeKey)
    ? (v as SurveyThemeKey)
    : "annet";
}

export interface SurveyQuestionFeedResult {
  windowStart: string;
  windowEnd: string;
  previousStart: string;
  previousEnd: string;
  questions: QuestionScoreRow[];
  comments: FreetextCommentRow[];
}

/**
 * Henter per-spørsmål-snitt og fritekst-feed for valgt front + tids-vindu.
 * Window = (now - weeks*7d, now]. Forrige periode = samme lengde rett før.
 *
 * Front-scope håndheves utenfor — `frontId === null` betyr "alle fronter".
 */
export async function computeSurveyQuestionFeed(args: {
  frontId: string | null;
  weeks: number;
  commentLimit?: number;
  productId?: string | null;
}): Promise<SurveyQuestionFeedResult> {
  const { fronts } = await import("@shared/schema");
  const weeks = Math.max(1, Math.min(52, Math.round(args.weeks)));
  const commentLimit = Math.max(1, Math.min(500, args.commentLimit ?? 200));
  const productId = args.productId ?? null;

  const now = new Date();
  const windowEnd = now;
  const windowStart = new Date(now.getTime() - weeks * 7 * 24 * 60 * 60 * 1000);
  const previousEnd = windowStart;
  const previousStart = new Date(previousEnd.getTime() - weeks * 7 * 24 * 60 * 60 * 1000);

  // Hent alle responser i begge perioder, scoped på front + (valgfritt)
  // produkt. Produkt-filteret krever JOIN mot survey_invitations siden
  // `survey_responses` selv ikke har en produkt-kolonne — produkt-tilhørighet
  // bestemmes av invitasjonen som ble sendt ut.
  type ResponseRow = typeof surveyResponses.$inferSelect;
  let responses: ResponseRow[];
  if (productId) {
    const whereParts = [
      eq(surveyInvitations.productId, productId),
      gte(surveyResponses.completedAt, previousStart),
    ];
    if (args.frontId) whereParts.push(eq(surveyResponses.frontId, args.frontId));
    const joined = await db
      .select({ r: surveyResponses })
      .from(surveyResponses)
      .innerJoin(surveyInvitations, eq(surveyResponses.invitationId, surveyInvitations.id))
      .where(and(...whereParts))
      .orderBy(desc(surveyResponses.completedAt));
    responses = joined.map((row) => row.r);
  } else {
    const respWhere = args.frontId
      ? and(eq(surveyResponses.frontId, args.frontId), gte(surveyResponses.completedAt, previousStart))
      : gte(surveyResponses.completedAt, previousStart);
    responses = await db
      .select()
      .from(surveyResponses)
      .where(respWhere)
      .orderBy(desc(surveyResponses.completedAt));
  }

  // Bygg spørsmåls-katalog fra alle versjoner som responsene refererer til.
  // Komposittnøkkel `${versionId}::${questionId}` slik at samme questionId
  // i flere versjoner ikke kollapses (tekst/type kan ha endret seg på tvers
  // av versjoner — vi må holde aggregatene atskilt for korrekt snitt/trend).
  const versionIds = Array.from(new Set(responses.map((r) => r.versionId).filter(Boolean)));
  const compositeKey = (versionId: string | null | undefined, qid: string): string =>
    `${versionId ?? "_"}::${qid}`;
  const questionMeta = new Map<string, { text: string; type: string; versionId: string | null; questionId: string }>();
  // Sekundær-rekkefølge: bevar første gang vi ser en `versionId` (slik at vi
  // kan sortere spørsmåls-radene i graf-rekkefølge per versjon).
  const versionOrder: string[] = [];
  const orderByVersion = new Map<string, string[]>();
  if (versionIds.length > 0) {
    const versionRows = await db
      .select({ id: surveyVersions.id, graph: surveyVersions.graphJson })
      .from(surveyVersions)
      .where(inArray(surveyVersions.id, versionIds));
    for (const v of versionRows) {
      versionOrder.push(v.id);
      const ord: string[] = [];
      orderByVersion.set(v.id, ord);
      const nodes = ((v.graph as { nodes?: GraphNodeLike[] } | null)?.nodes ?? []) as GraphNodeLike[];
      for (const n of nodes) {
        if (n.kind !== "question") continue;
        const id = n.id;
        if (!id) continue;
        const key = compositeKey(v.id, id);
        if (questionMeta.has(key)) continue;
        const text = n.questionText ?? n.label ?? id;
        const type = n.questionType ?? "star";
        questionMeta.set(key, { text, type, versionId: v.id, questionId: id });
        ord.push(key);
      }
    }
  }

  // Hent invitasjoner (for kunde-alias) som tilhører responsenes invitationId.
  const invitationIds = Array.from(
    new Set(responses.map((r) => r.invitationId).filter((x): x is string => !!x)),
  );
  const invitationById = new Map<
    string,
    { customerId: string | null; customerEmail: string | null; customerPhone: string | null }
  >();
  if (invitationIds.length > 0) {
    const invs = await db
      .select({
        id: surveyInvitations.id,
        customerId: surveyInvitations.customerId,
        customerEmail: surveyInvitations.customerEmail,
        customerPhone: surveyInvitations.customerPhone,
      })
      .from(surveyInvitations)
      .where(inArray(surveyInvitations.id, invitationIds));
    for (const i of invs) {
      invitationById.set(i.id, {
        customerId: i.customerId ?? null,
        customerEmail: i.customerEmail ?? null,
        customerPhone: i.customerPhone ?? null,
      });
    }
  }

  // Slug-oppslag for fronter (slik at fritekst-feeden kan vise frontSlug
  // på tvers av "alle fronter"-modus).
  const frontIds = Array.from(new Set(responses.map((r) => r.frontId).filter(Boolean)));
  const frontSlugById = new Map<string, string>();
  if (frontIds.length > 0) {
    const rows = await db
      .select({ id: fronts.id, slug: fronts.slug })
      .from(fronts)
      .where(inArray(fronts.id, frontIds));
    for (const r of rows) frontSlugById.set(r.id, r.slug);
  }

  // Per-spørsmål akkumulator (current + previous bøtter), keyed by
  // versionId+questionId-komposittnøkkel.
  type Acc = { sumCur: number; cntCur: number; sumPrev: number; cntPrev: number };
  const perQ = new Map<string, Acc>();

  function bucketFor(key: string): Acc {
    let a = perQ.get(key);
    if (!a) {
      a = { sumCur: 0, cntCur: 0, sumPrev: 0, cntPrev: 0 };
      perQ.set(key, a);
    }
    return a;
  }

  const comments: FreetextCommentRow[] = [];

  for (const r of responses) {
    const completed = r.completedAt instanceof Date ? r.completedAt : new Date(String(r.completedAt));
    const inCurrent = completed >= windowStart && completed <= windowEnd;
    const inPrevious = completed >= previousStart && completed < previousEnd;
    if (!inCurrent && !inPrevious) continue;

    const stars = asRecord(r.starScores);
    // Per-spørsmål-aggregering — alltid keyet på (versionId, questionId)
    // slik at samme questionId i ulike versjoner aldri kollapses sammen.
    let starSum = 0;
    let starCount = 0;
    for (const [qid, raw] of Object.entries(stars)) {
      const v = parseNumeric(raw);
      if (v == null) continue;
      const key = compositeKey(r.versionId, qid);
      const acc = bucketFor(key);
      if (inCurrent) { acc.sumCur += v; acc.cntCur += 1; }
      else { acc.sumPrev += v; acc.cntPrev += 1; }
      // For rating-snitt på samme respons (kun star-spørsmål, ikke nps).
      const meta = questionMeta.get(key);
      if (!meta || meta.type !== "nps") {
        starSum += v;
        starCount += 1;
      }
    }

    // Fritekst-feed (kun nåværende periode).
    if (!inCurrent) continue;
    const free = asRecord(r.freeText);
    if (Object.keys(free).length === 0) continue;
    const inv = r.invitationId ? invitationById.get(r.invitationId) : undefined;
    const aliasSeed =
      inv?.customerId ?? inv?.customerEmail ?? inv?.customerPhone ?? r.invitationId ?? r.id;
    const customerAlias = shortAlias(aliasSeed, r.id);
    const rating = starCount > 0 ? Math.round((starSum / starCount) * 10) / 10 : 0;
    const iso = isoWeekLabel(completed);
    const createdAtIso = completed.toISOString();
    const dateLabel = fmtNbDate(completed);
    const frontSlug = frontSlugById.get(r.frontId) ?? null;

    for (const [qid, raw] of Object.entries(free)) {
      const text = typeof raw === "string" ? raw.trim() : "";
      if (!text) continue;
      comments.push({
        id: `${r.id}:${qid}`,
        iso,
        createdAt: createdAtIso,
        date: dateLabel,
        frontId: r.frontId,
        frontSlug,
        customerAlias,
        rating,
        text,
        questionId: qid,
        sentiment: coerceSentiment(r.aiBucket),
        theme: coerceTheme(r.aiSentiment),
      });
      if (comments.length >= commentLimit) break;
    }
    if (comments.length >= commentLimit) break;
  }

  // Bygg per-spørsmål-rader. Sortér primært etter graf-rekkefølge per
  // versjon (versionOrder → orderByVersion), deretter eventuelle keys som
  // bare fins i responsene men ikke i en kjent versjon.
  const questionOrder: string[] = [];
  const seen = new Set<string>();
  for (const v of versionOrder) {
    for (const k of orderByVersion.get(v) ?? []) {
      if (!seen.has(k)) { questionOrder.push(k); seen.add(k); }
    }
  }
  for (const k of perQ.keys()) {
    if (!seen.has(k)) { questionOrder.push(k); seen.add(k); }
  }
  const questions: QuestionScoreRow[] = questionOrder
    .map<QuestionScoreRow | null>((key) => {
      const acc = perQ.get(key);
      if (!acc || (acc.cntCur === 0 && acc.cntPrev === 0)) return null;
      const meta = questionMeta.get(key);
      // Display-id = komposittnøkkel slik at React-keys og data-testid forblir
      // unike når samme questionId fins i flere versjoner.
      const [, qidPart] = key.split("::");
      return {
        id: key,
        text: meta?.text ?? qidPart ?? key,
        type: meta?.type ?? "star",
        current: acc.cntCur > 0 ? acc.sumCur / acc.cntCur : 0,
        previous: acc.cntPrev > 0 ? acc.sumPrev / acc.cntPrev : 0,
        responseCount: acc.cntCur,
        previousCount: acc.cntPrev,
      };
    })
    .filter((x): x is QuestionScoreRow => x !== null);

  return {
    windowStart: windowStart.toISOString(),
    windowEnd: windowEnd.toISOString(),
    previousStart: previousStart.toISOString(),
    previousEnd: previousEnd.toISOString(),
    questions,
    comments,
  };
}

// Task #855 — NPS- og snitt-trend over tid med valgbart vindu.
//
// Returnerer ukentlige eller månedlige bøtter avhengig av valgt vindu:
//   - "4w"  → siste 4 uker, ukentlig
//   - "3m"  → siste 3 måneder, ukentlig
//   - "12m" → siste 12 måneder, månedlig
//
// Hver bøtte har både NPS og snitt-overall (gjennomsnitt av alle
// star-svar i perioden) så front kan tegne to linjer i samme kurve.
export type SurveyTrendWindow = "4w" | "3m" | "12m";
export type SurveyTrendBucket = "week" | "month";

export interface SurveyTrendPoint {
  periodStart: string;          // ISO-dato
  periodLabel: string;          // "2026-W18" eller "2026-05"
  responses: number;            // antall NPS-svar i perioden
  starResponses: number;        // antall star-svar (1..5) i perioden
  promoters: number;
  passives: number;
  detractors: number;
  nps: number | null;
  averageOverall: number | null;
}

export interface SurveyTrend {
  window: SurveyTrendWindow;
  bucket: SurveyTrendBucket;
  from: string;                 // ISO start på vinduet
  to: string;                   // ISO slutt (nå)
  points: SurveyTrendPoint[];   // sortert kronologisk, alle bøtter (også tomme)
  npsDelta: number | null;      // siste − nest siste (null hvis < 2 punkter med NPS)
  averageDelta: number | null;  // tilsvarende for snitt-overall
}

function monthStartUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

function monthLabel(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function addWeeksUtc(d: Date, n: number): Date {
  const x = new Date(d.getTime());
  x.setUTCDate(x.getUTCDate() + n * 7);
  return x;
}

function addMonthsUtc(d: Date, n: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
}

function windowConfig(window: SurveyTrendWindow): { bucket: SurveyTrendBucket; from: Date } {
  const now = new Date();
  if (window === "12m") {
    const start = monthStartUtc(now);
    return { bucket: "month", from: addMonthsUtc(start, -11) };
  }
  if (window === "3m") {
    const start = isoWeekStartUtc(now);
    return { bucket: "week", from: addWeeksUtc(start, -12) };
  }
  // default 4w
  const start = isoWeekStartUtc(now);
  return { bucket: "week", from: addWeeksUtc(start, -3) };
}

export async function computeSurveyTrend(
  survey: Survey,
  window: SurveyTrendWindow = "3m",
  questionId?: string,
): Promise<SurveyTrend> {
  const { bucket, from } = windowConfig(window);
  const now = new Date();

  const { nodes } = await loadSurveyGraph(survey);
  const questionById = new Map<string, GraphNodeLike>(
    nodes.filter((n) => n.kind === "question").map((q) => [q.id, q] as const),
  );
  // Task #1358 — Når et spesifikt spørsmål velges, filtrer all aggregering
  // ned til kun det spørsmålet. NPS-linjen vises bare hvis valgt spørsmål
  // er av typen `nps`; ellers tegnes kun snitt-linjen.
  const filterQid = questionId && questionById.has(questionId) ? questionId : undefined;

  const responses = await db
    .select()
    .from(surveyResponses)
    .where(eq(surveyResponses.surveyId, survey.id))
    .orderBy(desc(surveyResponses.completedAt));

  // Bygg tomme bøtter for hele vinduet, slik at kurven viser perioder
  // uten svar som "—" istedenfor å hoppe over dem.
  type Bucket = {
    periodStart: Date;
    label: string;
    promoters: number;
    passives: number;
    detractors: number;
    responses: number;
    starSum: number;
    starCount: number;
  };
  const buckets = new Map<string, Bucket>();
  if (bucket === "week") {
    let cur = isoWeekStartUtc(from);
    const endExclusive = addWeeksUtc(isoWeekStartUtc(now), 1);
    while (cur < endExclusive) {
      const key = cur.toISOString();
      buckets.set(key, {
        periodStart: new Date(cur.getTime()),
        label: isoWeekLabel(cur),
        promoters: 0, passives: 0, detractors: 0,
        responses: 0, starSum: 0, starCount: 0,
      });
      cur = addWeeksUtc(cur, 1);
    }
  } else {
    let cur = monthStartUtc(from);
    const endExclusive = addMonthsUtc(monthStartUtc(now), 1);
    while (cur < endExclusive) {
      const key = cur.toISOString();
      buckets.set(key, {
        periodStart: new Date(cur.getTime()),
        label: monthLabel(cur),
        promoters: 0, passives: 0, detractors: 0,
        responses: 0, starSum: 0, starCount: 0,
      });
      cur = addMonthsUtc(cur, 1);
    }
  }

  const fromMs = from.getTime();
  for (const r of responses) {
    const completed = r.completedAt instanceof Date ? r.completedAt : new Date(String(r.completedAt));
    if (completed.getTime() < fromMs) continue;
    const periodStart = bucket === "week" ? isoWeekStartUtc(completed) : monthStartUtc(completed);
    const key = periodStart.toISOString();
    const b = buckets.get(key);
    if (!b) continue;
    const stars = asRecord(r.starScores);
    for (const [qid, raw] of Object.entries(stars)) {
      if (filterQid && qid !== filterQid) continue;
      const v = parseNumeric(raw);
      if (v == null) continue;
      const q = questionById.get(qid);
      if (q?.questionType === "nps") {
        // Tell hver NPS-svar individuelt (samme semantikk som
        // `computeSurveyInsights` over): én NPS-respons per svar, slik
        // at promoter/passive/detractor og nevneren er konsistente
        // også for undersøkelser med flere NPS-spørsmål.
        const score = Math.max(0, Math.min(10, Math.round(v)));
        b.responses += 1;
        if (score >= 9) b.promoters += 1;
        else if (score >= 7) b.passives += 1;
        else b.detractors += 1;
      } else {
        b.starSum += v;
        b.starCount += 1;
      }
    }
  }

  const points: SurveyTrendPoint[] = Array.from(buckets.values())
    .sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime())
    .map((b) => ({
      periodStart: b.periodStart.toISOString(),
      periodLabel: b.label,
      responses: b.responses,
      starResponses: b.starCount,
      promoters: b.promoters,
      passives: b.passives,
      detractors: b.detractors,
      nps: b.responses > 0 ? Math.round(((b.promoters - b.detractors) / b.responses) * 100) : null,
      averageOverall: b.starCount > 0 ? b.starSum / b.starCount : null,
    }));

  function lastTwoDelta(get: (p: SurveyTrendPoint) => number | null): number | null {
    const valued = points.map(get).filter((v): v is number => v != null);
    if (valued.length < 2) return null;
    return Number((valued[valued.length - 1] - valued[valued.length - 2]).toFixed(2));
  }

  return {
    window,
    bucket,
    from: from.toISOString(),
    to: now.toISOString(),
    points,
    npsDelta: lastTwoDelta((p) => p.nps),
    averageDelta: lastTwoDelta((p) => p.averageOverall),
  };
}

// Re-eksport for tester.
export const __test__ = { tierForOffer, CANONICAL_OFFER_TIERS, shortAlias };
export type { Survey, SurveyResponse };
