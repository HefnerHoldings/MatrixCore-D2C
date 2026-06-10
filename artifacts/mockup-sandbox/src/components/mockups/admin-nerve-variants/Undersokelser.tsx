import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchJson } from "../../../hooks/useAdminApi";
import { NerveShell, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, markedNav } from "./_shell";

const accent = ACCENTS.pink;

type FrontKey = "alle" | "vita-pura" | "royal-tan" | "nordic-glow";
type WindowKey = "4uker" | "8uker" | "12uker" | "26uker";

interface WeeklyAggregateRow {
  uke: string;
  weekStart: string;
  isoWeek: string;
  invitasjoner: number;
  paaminnelser: number;
  svarFor: number;
  svarEtter: number;
}

interface WeeklyAggregateResponse {
  front: string | null;
  frontSlug: string | null;
  weeks: number;
  product: string | null;
  productSlug: string | null;
  productName: string | null;
  rows: WeeklyAggregateRow[];
}

interface ProductsListRow {
  id: string;
  slug: string;
  name: string;
  invitationCount: number;
}
interface ProductsListResponse {
  rows: ProductsListRow[];
}

const FRONT_LABELS: Record<FrontKey, string> = {
  "alle": "Alle fronter",
  "vita-pura": "Ditt Selskap",
  "royal-tan": "Ditt Produkt",
  "nordic-glow": "Nordic Glow",
};

// =============================================================
// Per-spørsmål-snitt + fritekst-feed hentes fra
// /api/admin/surveys-question-feed (Task #874). Backend henter
// `survey_responses.starScores` per versionId/questionId og
// `survey_responses.freeText` for valgt front + dato-vindu, og
// beregner trend mot forrige periode på server-siden.
// =============================================================
interface QuestionScoreRow {
  id: string;
  text: string;
  type: "star" | "nps" | string;
  current: number;
  previous: number;
  responseCount: number;
  previousCount: number;
}

// =============================================================
// Task #876 — AI-sentiment + tema-bucketing.
// Hver kommentar har nå `sentiment` (avledet av `survey_responses.aiBucket`,
// 5-trinns skala) og `theme` (avledet av `survey_responses.aiSentiment`,
// tema-bucket leveranse/pris/smak/kundeservice/produkt/annet).
// Backend (`computeSurveyQuestionFeed`) defaulter ukategoriserte rader til
// `noytral`/`annet`. Røde flagg prioriteres øverst i listen.
// =============================================================
type SentimentKey = "veldig_positiv" | "positiv" | "noytral" | "negativ" | "krever_oppfolging";
type ThemeKey = "alle" | "leveranse" | "pris" | "smak" | "kundeservice" | "produkt" | "annet";

const SENTIMENT_LABELS: Record<SentimentKey, string> = {
  veldig_positiv: "Veldig positiv",
  positiv: "Positiv",
  noytral: "Nøytral",
  negativ: "Negativ",
  krever_oppfolging: "Krever oppfølging",
};

const SENTIMENT_FILTERS: Array<"alle" | SentimentKey> = ["alle", "veldig_positiv", "positiv", "noytral", "negativ", "krever_oppfolging"];

const THEME_LABELS: Record<ThemeKey, string> = {
  alle: "Alle temaer",
  leveranse: "Leveranse",
  pris: "Pris",
  smak: "Smak",
  kundeservice: "Kundeservice",
  produkt: "Produkt",
  annet: "Annet",
};

const SENTIMENT_TONE: Record<SentimentKey, { dot: string; text: string; pill: "ok" | "warn" | "neutral" | "info" }> = {
  veldig_positiv:    { dot: "bg-emerald-500", text: "text-emerald-700", pill: "ok" },
  positiv:           { dot: "bg-emerald-400", text: "text-emerald-700", pill: "ok" },
  noytral:           { dot: "bg-slate-400",   text: "text-slate-600",   pill: "neutral" },
  negativ:           { dot: "bg-amber-500",   text: "text-amber-700",   pill: "warn" },
  krever_oppfolging: { dot: "bg-rose-500",    text: "text-rose-700",    pill: "warn" },
};

const SENTIMENT_RANK: Record<SentimentKey, number> = {
  krever_oppfolging: 0, // røde flagg først
  negativ: 1,
  noytral: 3,
  positiv: 4,
  veldig_positiv: 5,
};

interface FreetextCommentRow {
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
  sentiment: SentimentKey;          // fra survey_responses.aiBucket
  theme: Exclude<ThemeKey, "alle">; // fra survey_responses.aiSentiment
}

interface QuestionFeedResponse {
  front: string | null;
  frontSlug: string | null;
  weeks: number;
  windowStart: string | null;
  windowEnd: string | null;
  previousStart: string | null;
  previousEnd: string | null;
  questions: QuestionScoreRow[];
  comments: FreetextCommentRow[];
}

function fmtScore(n: number, type: "star" | "nps" | string): string {
  return `${(n ?? 0).toFixed(1).replace(".", ",")}${type === "nps" ? " / 10" : " / 5"}`;
}

function fmtDelta(cur: number, prev: number): { sign: "up" | "down" | "flat"; text: string } {
  const d = cur - prev;
  const abs = Math.abs(d);
  if (abs < 0.05) return { sign: "flat", text: "uendret" };
  const pretty = (abs ?? 0).toFixed(1).replace(".", ",");
  return { sign: d > 0 ? "up" : "down", text: `${d > 0 ? "+" : "−"}${pretty}` };
}

function Stars({ rating }: { rating: number }) {
  const full = Math.round(rating);
  return (
    <span aria-label={`${rating} av 5 stjerner`} className="inline-flex">
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={i <= full ? "text-amber-500" : "text-slate-300"}>★</span>
      ))}
    </span>
  );
}

const WINDOW_LABELS: Record<WindowKey, string> = {
  "4uker": "4 siste uker",
  "8uker": "8 siste uker",
  "12uker": "12 siste uker",
  "26uker": "26 siste uker",
};

const WINDOW_WEEKS: Record<WindowKey, number> = {
  "4uker": 4, "8uker": 8, "12uker": 12, "26uker": 26,
};

function pct(n: number, d: number): string {
  if (d === 0) return "—";
  return `${((n / d) * 100).toFixed(1).replace(".", ",")}%`;
}

type FlagStatus = "lest" | "oppfolging";
type FlagsMap = Record<string, FlagStatus | undefined>;
interface FlagMeta {
  status: FlagStatus;
  frontId: string;
  updatedAt: string;
  actorId: string | null;
  actorName: string | null;
}
interface FlagsResponse {
  flags: Record<string, FlagMeta>;
}

interface FlagAuditEntry {
  id: string;
  action: "set" | "clear" | string;
  status: FlagStatus | null;
  previousStatus: FlagStatus | null;
  actorId: string | null;
  actorName: string | null;
  createdAt: string;
}
interface FlagAuditResponse {
  entries: FlagAuditEntry[];
}

const FLAG_STATUS_LABEL: Record<FlagStatus, string> = {
  lest: "lest",
  oppfolging: "krever oppfølging",
};

function fmtFlagTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const hh = d.toLocaleTimeString("no-NO", { hour: "2-digit", minute: "2-digit" });
  if (sameDay) return hh;
  return `${d.toLocaleDateString("no-NO", { day: "2-digit", month: "2-digit" })} ${hh}`;
}

function fmtFlagFullTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString("no-NO", { day: "2-digit", month: "2-digit", year: "numeric" })} ${d.toLocaleTimeString("no-NO", { hour: "2-digit", minute: "2-digit" })}`;
}

// Task #875 — flagg-API. POST er idempotent; sender frontId fra
// kommentaren slik at backend kan håndheve front-tilgang.
const FLAGS_URL = "/api/admin/survey-response-flags";

async function postFlag(body: { responseId: string; frontId: string; status: FlagStatus | null }): Promise<void> {
  const res = await fetch(FLAGS_URL, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${res.status} ${res.statusText}${text ? ` — ${text}` : ""}`);
  }
}

export default function Undersokelser() {
  const [front, setFront] = useState<FrontKey>("vita-pura");
  const [vindu, setVindu] = useState<WindowKey>("8uker");
  // Task #871 — produkt/SKU-filter. "alle" = ingen filter (samme aggregat
  // som før). Når et spesifikt produkt er valgt sender vi slug-en til
  // backend som filtrerer survey_invitations.product_id.
  const [product, setProduct] = useState<string>("alle");
  const queryClient = useQueryClient();
  // Task #876 — AI-sentiment + tema-filter for fritekst-listen.
  const [sentimentFilter, setSentimentFilter] = useState<"alle" | SentimentKey>("alle");
  const [themeFilter, setThemeFilter] = useState<ThemeKey>("alle");
  // Task #1390 — status-filter (alle / uleste / til oppfølging) for kommentar-listen.
  // Kombineres med sentiment- og tema-filteret over, slik at redaktørene kan
  // fokusere på rader som faktisk krever oppmerksomhet.
  const [statusFilter, setStatusFilter] = useState<"alle" | "uleste" | "oppfolging">("alle");

  // Lest- og oppfølgings-flagg hentes fra DB ved load og persisteres
  // ved toggle. Optimistisk oppdatering speiles i cachen via setQueryData.
  const flagsQuery = useQuery<FlagsResponse>({
    queryKey: [FLAGS_URL],
    queryFn: () => fetchJson<FlagsResponse>(FLAGS_URL),
    refetchInterval: 60_000,
  });
  const commentStatus: FlagsMap = useMemo(() => {
    const out: FlagsMap = {};
    const flags = flagsQuery.data?.flags ?? {};
    for (const [k, v] of Object.entries(flags)) out[k] = v.status;
    return out;
  }, [flagsQuery.data]);
  const flagMetaMap: Record<string, FlagMeta> = useMemo(
    () => flagsQuery.data?.flags ?? {},
    [flagsQuery.data],
  );

  // Hvilken kommentar har popover åpen for audit-historikk.
  const [auditOpenFor, setAuditOpenFor] = useState<string | null>(null);
  const auditUrl = auditOpenFor
    ? `${FLAGS_URL}/${encodeURIComponent(auditOpenFor)}/audit`
    : null;
  const auditQuery = useQuery<FlagAuditResponse>({
    queryKey: auditUrl ? [auditUrl] : ["audit-disabled"],
    queryFn: () => fetchJson<FlagAuditResponse>(auditUrl as string),
    enabled: !!auditUrl,
    staleTime: 15_000,
  });

  const flagMutation = useMutation({
    mutationFn: postFlag,
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: [FLAGS_URL] });
      const prev = queryClient.getQueryData<FlagsResponse>([FLAGS_URL]);
      queryClient.setQueryData<FlagsResponse>([FLAGS_URL], (old) => {
        const next: FlagsResponse = { flags: { ...(old?.flags ?? {}) } };
        if (vars.status === null) {
          delete next.flags[vars.responseId];
        } else {
          next.flags[vars.responseId] = {
            status: vars.status,
            frontId: vars.frontId,
            updatedAt: new Date().toISOString(),
            actorId: null,
            actorName: null,
          };
        }
        return next;
      });
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData([FLAGS_URL], ctx.prev);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: [FLAGS_URL] });
    },
  });

  const toggleStatus = (id: string, frontId: string, s: FlagStatus) => {
    const current = commentStatus[id];
    const desired = current === s ? null : s;
    flagMutation.mutate({ responseId: id, frontId, status: desired });
  };

  const weeks = WINDOW_WEEKS[vindu];
  const frontParam = front === "alle" ? "all" : front;
  const productParam = product === "alle" ? "all" : product;
  const url = `/api/admin/surveys-weekly-aggregate?front=${encodeURIComponent(frontParam)}&weeks=${weeks}&product=${encodeURIComponent(productParam)}`;
  const { data, isLoading, error } = useQuery<WeeklyAggregateResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<WeeklyAggregateResponse>(url),
    refetchInterval: 60_000,
  });

  // Produkt-velger fylles fra invitasjoner i valgt front. Henter på nytt
  // når front-en endres slik at velgeren kun viser produkter som faktisk
  // har invitasjoner i det aktuelle scope-et.
  const productsUrl = `/api/admin/surveys-products-list?front=${encodeURIComponent(frontParam)}`;
  const { data: productsData } = useQuery<ProductsListResponse>({
    queryKey: [productsUrl],
    queryFn: () => fetchJson<ProductsListResponse>(productsUrl),
    refetchInterval: 5 * 60_000,
  });
  const productOptions = productsData?.rows ?? [];

  // Hvis valgt produkt forsvinner fra listen (f.eks. når front byttes),
  // faller vi tilbake til "alle" så vi ikke ender med tomt aggregat
  // pga. et ubrukelig filter.
  const selectedProductExists = product === "alle" || productOptions.some((p) => p.slug === product);
  useEffect(() => {
    if (!selectedProductExists) setProduct("alle");
  }, [selectedProductExists]);

  const filtered: WeeklyAggregateRow[] = useMemo(() => data?.rows ?? [], [data]);

  const sum = useMemo(() => {
    return filtered.reduce(
      (acc, r) => ({
        invitasjoner: acc.invitasjoner + r.invitasjoner,
        paaminnelser: acc.paaminnelser + r.paaminnelser,
        svarFor:      acc.svarFor      + r.svarFor,
        svarEtter:    acc.svarEtter    + r.svarEtter,
      }),
      { invitasjoner: 0, paaminnelser: 0, svarFor: 0, svarEtter: 0 },
    );
  }, [filtered]);

  const totalSvar = sum.svarFor + sum.svarEtter;
  const svarprosent = sum.invitasjoner > 0 ? (totalSvar / sum.invitasjoner) * 100 : 0;
  const lift = sum.paaminnelser > 0 ? (sum.svarEtter / sum.paaminnelser) * 100 : 0;

  // Bars: svar-% per uke (eldst → nyest for lesbar trend)
  const trendUker = [...filtered].reverse();
  const trendData = (trendUker ?? []).map((r) => {
    const tot = r.svarFor + r.svarEtter;
    return r.invitasjoner > 0 ? Math.round((tot / r.invitasjoner) * 1000) / 10 : 0;
  });
  const trendLabels = (trendUker ?? []).map((r) => r.isoWeek.slice(5));

  const errorMessage = error instanceof Error ? error.message : error ? String(error) : null;
  const isEmpty = !isLoading && !errorMessage && filtered.length === 0;
  // Task #871 — egen tom-tilstand-tekst når et produkt-filter er aktivt slik
  // at admin forstår hvorfor tabellen er tom (ingen invitasjoner for det
  // produktet i valgt periode), ikke at hele undersøkelsen mangler data.
  const productLabel = data?.productName ?? productOptions.find((p) => p.slug === product)?.name ?? product;
  const emptyCopy = product !== "alle"
    ? `Ingen invitasjoner for «${productLabel}» i valgt periode.`
    : "Ingen invitasjoner i valgt periode.";

  // Per-spørsmål-aggregat + fritekst-feed fra ekte database (Task #874).
  // Backend filtrerer på samme front + dato-vindu (weeks), beregner trend
  // mot forrige periode på server-siden, og leverer kunde-alias + rating
  // hentet fra samme respons.
  // Task #1375 — produkt-filteret må også sendes til question-feed-endepunktet
  // slik at "Snitt-score per spørsmål" og fritekst-kommentarene speiler det
  // valgte produktet, ikke bare front-en.
  const feedUrl = `/api/admin/surveys-question-feed?front=${encodeURIComponent(frontParam)}&weeks=${weeks}&product=${encodeURIComponent(productParam)}`;
  const { data: feedData, isLoading: feedLoading, error: feedError } = useQuery<QuestionFeedResponse>({
    queryKey: [feedUrl],
    queryFn: () => fetchJson<QuestionFeedResponse>(feedUrl),
    refetchInterval: 60_000,
  });
  const feedErrorMessage = feedError instanceof Error ? feedError.message : feedError ? String(feedError) : null;

  const questionStats = useMemo(() => feedData?.questions ?? [], [feedData]);
  // Task #876: røde flagg (krever_oppfolging + negativ) prioriteres øverst,
  // resten sorteres kronologisk innen samme sentiment-rang. Backend (Task #874)
  // scoper allerede kommentarene per front + dato-vindu, så vi bruker
  // feedData.comments direkte som basis for sentiment/tema-filtreringen.
  const baseComments = useMemo(() => feedData?.comments ?? [], [feedData]);

  // Sentiment + tema filtreres først; status-filteret (Task #1390) legges på
  // toppen slik at status-tellerne reflekterer det "scope-et" admin allerede
  // har valgt med sentiment/tema, ikke hele basen.
  const sentimentThemeFiltered = useMemo(() => {
    return baseComments
      .filter((c) => sentimentFilter === "alle" || c.sentiment === sentimentFilter)
      .filter((c) => themeFilter === "alle" || c.theme === themeFilter)
      .sort((a, b) => {
        const rd = SENTIMENT_RANK[a.sentiment] - SENTIMENT_RANK[b.sentiment];
        if (rd !== 0) return rd;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [baseComments, sentimentFilter, themeFilter]);

  const filteredComments = useMemo(() => {
    if (statusFilter === "alle") return sentimentThemeFiltered;
    if (statusFilter === "uleste") return sentimentThemeFiltered.filter((c) => !commentStatus[c.id]);
    return sentimentThemeFiltered.filter((c) => commentStatus[c.id] === "oppfolging");
  }, [sentimentThemeFiltered, statusFilter, commentStatus]);

  // Tellinger per sentiment + tema (basert på base, slik at filtrene viser
  // total-volum, ikke det allerede filtrerte resultatet).
  const sentimentCounts = useMemo(() => {
    const counts: Record<SentimentKey, number> = {
      veldig_positiv: 0, positiv: 0, noytral: 0, negativ: 0, krever_oppfolging: 0,
    };
    for (const c of baseComments) counts[c.sentiment] += 1;
    return counts;
  }, [baseComments]);
  const themeCounts = useMemo(() => {
    const counts: Record<Exclude<ThemeKey, "alle">, number> = {
      leveranse: 0, pris: 0, smak: 0, kundeservice: 0, produkt: 0, annet: 0,
    };
    for (const c of baseComments) counts[c.theme] += 1;
    return counts;
  }, [baseComments]);
  const redFlagCount = sentimentCounts.krever_oppfolging + sentimentCounts.negativ;

  // Status-tellere bruker sentiment/tema-filtrert basis (ikke det status-filtrerte
  // resultatet) slik at "Uleste 3 · Til oppfølging 1" alltid viser hvor mange
  // som finnes innenfor valgt scope, uavhengig av hvilket status-filter som er aktivt.
  const followupCount = sentimentThemeFiltered.filter((c) => commentStatus[c.id] === "oppfolging").length;
  const unreadCount = sentimentThemeFiltered.filter((c) => !commentStatus[c.id]).length;

  return (
    <NerveShell
      activeHub="marked"
      brand="Ditt Selskap"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Undersøkelser"]}
      pageTitle="Tilfredshets-undersøkelser"
      pageSubtitle="Status på utsendte invitasjoner, påminnelser og svarprosent"
      nav={markedNav("und")}
      accent={accent}
      headerActions={
        <>
          <button
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="btn-export-csv"
            onClick={() => {
              const exportUrl = `/api/admin/surveys-weekly-aggregate?front=${encodeURIComponent(frontParam)}&weeks=${weeks}&format=csv`;
              window.location.href = exportUrl;
            }}
          >
            ↓ Eksport CSV
          </button>
          <button
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
            data-testid="btn-open-survey-builder"
          >
            ✎ Rediger undersøkelse
          </button>
        </>
      }
    >
      {/* Tittel-fronten avledes fra API-responsen så ikke-superadmins ikke
          ser misvisende navn når backend tvinger session.frontId. */}
      {(() => {
        const apiSlug = data?.frontSlug ?? null;
        const isAll = data?.front === null && (front === "alle" || !apiSlug);
        const effectiveLabel = isAll
          ? FRONT_LABELS["alle"]
          : (apiSlug && (FRONT_LABELS as Record<string, string>)[apiSlug]) ?? FRONT_LABELS[front];
        const scopeNote = !isLoading && apiSlug && front !== "alle" && front !== apiSlug
          ? ` (begrenset til ${effectiveLabel} av tilgangsnivå)`
          : "";
        return (
          <div>
            <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">
              {effectiveLabel} · {WINDOW_LABELS[vindu]}
            </div>
            <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
              Invitasjon utløses 14 dg etter levert ordre · påminnelse 5 dg etter invitasjon dersom svar mangler.{scopeNote}
            </div>
          </div>
        );
      })()}

      {/* Filtre */}
      <div className="flex flex-wrap items-center gap-3 bg-white border border-slate-200 rounded-md px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">Front</span>
          <div className="inline-flex rounded-md border border-slate-200 overflow-hidden">
            {(Object.keys(FRONT_LABELS) as FrontKey[]).map((k) => (
              <button
                key={k}
                onClick={() => setFront(k)}
                data-testid={`btn-filter-front-${k}`}
                className={`text-[12px] px-2.5 py-1 border-r border-slate-200 last:border-r-0 transition ${
                  front === k ? `${accent.bg} text-white` : "text-slate-700 hover:bg-slate-50"
                }`}
              >
                {FRONT_LABELS[k]}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">Dato-vindu</span>
          <div className="inline-flex rounded-md border border-slate-200 overflow-hidden">
            {(Object.keys(WINDOW_LABELS) as WindowKey[]).map((k) => (
              <button
                key={k}
                onClick={() => setVindu(k)}
                data-testid={`btn-filter-window-${k}`}
                className={`text-[12px] px-2.5 py-1 border-r border-slate-200 last:border-r-0 transition ${
                  vindu === k ? `${accent.bg} text-white` : "text-slate-700 hover:bg-slate-50"
                }`}
              >
                {WINDOW_LABELS[k]}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">Produkt</span>
          <select
            value={product}
            onChange={(e) => setProduct(e.target.value)}
            data-testid="select-product-filter"
            className="text-[12px] rounded-md border border-slate-200 px-2 py-1 bg-white text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-1 focus:ring-slate-300"
          >
            <option value="alle">Alle produkter</option>
            {(productOptions ?? []).map((p) => (
              <option key={p.id} value={p.slug} data-testid={`option-product-${p.slug}`}>
                {p.name} ({p.invitationCount.toLocaleString("no-NO")})
              </option>
            ))}
          </select>
        </div>
        <div className="ml-auto text-[11px] text-slate-500" data-testid="text-row-count">
          {isLoading ? "Henter…" : `${filtered.length} uker · ${sum.invitasjoner.toLocaleString("no-NO")} invitasjoner`}
        </div>
      </div>

      {errorMessage && (
        <div
          className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-3 py-2"
          data-testid="text-load-error"
        >
          Kunne ikke hente aggregat fra databasen: {errorMessage}
        </div>
      )}

      <div className="grid grid-cols-4 gap-4">
        <KpiCard
          accent={accent}
          label="INVITASJONER SENDT"
          value={sum.invitasjoner.toLocaleString("no-NO")}
          sub="i valgt periode"
          delta={`${(sum.invitasjoner / Math.max(filtered.length, 1)).toFixed(0)} per uke`}
          deltaTone="neutral"
          icon="✉"
        />
        <KpiCard
          accent={accent}
          label="PÅMINNELSER SENDT"
          value={sum.paaminnelser.toLocaleString("no-NO")}
          sub={`${pct(sum.paaminnelser, sum.invitasjoner)} av invitasjoner`}
          delta="5 dg etter invitasjon"
          deltaTone="neutral"
          icon="↻"
        />
        <KpiCard
          accent={accent}
          label="SVAR TOTALT"
          value={totalSvar.toLocaleString("no-NO")}
          sub={`før: ${sum.svarFor} · etter: ${sum.svarEtter}`}
          delta={`+${sum.svarEtter} fra påminnelse`}
          deltaTone={sum.svarEtter > 0 ? "up" : "neutral"}
          icon="◉"
        />
        <KpiCard
          accent={accent}
          label="SVARPROSENT"
          value={(svarprosent ?? 0).toFixed(1).replace(".", ",") + "%"}
          sub="av invitasjoner"
          delta={sum.paaminnelser > 0 ? `påminnelses-lift: ${(lift ?? 0).toFixed(1).replace(".", ",")}%` : "ingen påminnelser"}
          deltaTone={lift > 15 ? "up" : "neutral"}
          icon="◎"
        />
      </div>

      <AiInsightRow
        items={[
          {
            tone: lift > 15 ? "mulighet" : "advarsel",
            label: "PÅMINNELSE-EFFEKT",
            text:
              sum.paaminnelser > 0
                ? `${sum.svarEtter} av ${sum.paaminnelser} påminnelser ga svar (${(lift ?? 0).toFixed(1).replace(".", ",")}%)`
                : "Ingen påminnelser sendt i valgt periode",
            sub:
              sum.paaminnelser > 0
                ? `Påminnelsen gir ca. ${Math.round((sum.svarEtter / Math.max(totalSvar, 1)) * 100)}% av alle svar — bekrefter hypotesen i Task #850.`
                : "Velg et lengre vindu for å se påminnelses-data.",
            testId: "ai-und-0",
          },
          {
            tone: svarprosent >= 25 ? "mulighet" : "advarsel",
            label: "SVARPROSENT",
            text: `${(svarprosent ?? 0).toFixed(1).replace(".", ",")}% av inviterte svarer`,
            sub:
              svarprosent >= 25
                ? "Over bransje-snitt (20–25%). Hold gjeldende kadens."
                : "Under mål (25%). Vurder tekst-justering eller bedre tidspunkt.",
            testId: "ai-und-1",
          },
        ]}
      />

      {/* Snitt-score per kvantitativt spørsmål */}
      <Card
        title="Snitt-score per spørsmål"
        subtitle={`Aggregert for ${(FRONT_LABELS[front] ?? "").toLowerCase()} · trend mot forrige periode (${(WINDOW_LABELS[vindu] ?? "").toLowerCase()})`}
      >
        {feedErrorMessage && (
          <div
            className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-3 py-2 mb-2"
            data-testid="text-question-feed-error"
          >
            Kunne ikke hente per-spørsmål-aggregat: {feedErrorMessage}
          </div>
        )}
        {!feedErrorMessage && !feedLoading && questionStats.length === 0 && (
          <div
            className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded mb-2"
            data-testid="text-question-feed-empty"
          >
            Ingen kvantitative svar i valgt periode.
          </div>
        )}
        {feedLoading && questionStats.length === 0 && (
          <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded mb-2" data-testid="text-question-feed-loading">
            Henter snitt-score fra databasen…
          </div>
        )}
        <table className="w-full text-sm" data-testid="table-quant-questions">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">Spørsmål</th>
              <th className="text-left">Type</th>
              <th className="text-right">Svar</th>
              <th className="text-right">Snitt-score</th>
              <th className="text-left pl-4 w-[28%]">Skala</th>
              <th className="text-right pr-2">Trend</th>
            </tr>
          </thead>
          <tbody>
            {(questionStats ?? []).map((q) => {
              const max = q.type === "nps" ? 10 : 5;
              const pctFill = q.responseCount > 0 ? (q.current / max) * 100 : 0;
              const delta = fmtDelta(q.current, q.previous);
              const tone =
                delta.sign === "up" ? "ok" : delta.sign === "down" ? "warn" : "neutral";
              return (
                <tr
                  key={q.id}
                  className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60 align-middle"
                  data-testid={`row-question-${q.id}`}
                >
                  <td className="py-2.5 text-slate-800" data-testid={`text-question-${q.id}`}>
                    {q.text}
                  </td>
                  <td className="text-[11px] text-slate-500 uppercase tracking-wider">
                    {q.type === "nps" ? "NPS" : "Stjerner"}
                  </td>
                  <td className="text-right tabular-nums text-slate-500" data-testid={`text-question-n-${q.id}`}>
                    {q.responseCount.toLocaleString("no-NO")}
                  </td>
                  <td
                    className="text-right tabular-nums font-semibold text-slate-900"
                    data-testid={`text-question-score-${q.id}`}
                  >
                    {q.responseCount > 0 ? fmtScore(q.current, q.type) : "—"}
                  </td>
                  <td className="pl-4">
                    <div className="h-1.5 bg-slate-100 rounded overflow-hidden">
                      <div
                        className={`h-full ${accent.bg}`}
                        style={{ width: `${pctFill}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] text-slate-400 mt-0.5 tabular-nums">
                      <span>0</span>
                      <span>{max}</span>
                    </div>
                  </td>
                  <td className="text-right pr-2" data-testid={`text-question-trend-${q.id}`}>
                    <StatusPill tone={tone}>
                      {delta.sign === "up" ? "▲ " : delta.sign === "down" ? "▼ " : "● "}
                      {delta.text}
                    </StatusPill>
                    <div className="text-[10px] text-slate-400 mt-0.5 tabular-nums">
                      forrige: {(q.previous ?? 0).toFixed(1).replace(".", ",")}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      {/* Fritekst-kommentarer */}
      <Card
        title="Fritekst-kommentarer"
        subtitle={`AI-sortert: røde flagg først · ${filteredComments.length} kommentarer i valgt periode`}
        action={
          <div className="flex items-center gap-2 text-[11px]">
            {redFlagCount > 0 && (
              <span className="inline-flex items-center gap-1 text-rose-700 font-medium" data-testid="text-comments-redflags">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                {redFlagCount} røde flagg
              </span>
            )}
            {/* Task #1390 — tellerne fungerer som klikkbare snarveier til status-filteret. */}
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === "uleste" ? "alle" : "uleste")}
              data-testid="text-comments-unread"
              aria-pressed={statusFilter === "uleste"}
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition ${
                statusFilter === "uleste"
                  ? "bg-slate-100 text-slate-800 font-medium"
                  : "text-slate-500 hover:bg-slate-50"
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
              {unreadCount} uleste
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === "oppfolging" ? "alle" : "oppfolging")}
              data-testid="text-comments-followup"
              aria-pressed={statusFilter === "oppfolging"}
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition ${
                statusFilter === "oppfolging"
                  ? "bg-amber-100 text-amber-800 font-medium"
                  : "text-amber-700 hover:bg-amber-50"
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              {followupCount} til oppfølging
            </button>
          </div>
        }
      >
        {/* Task #876 — AI-sentiment + tema-bucket-filter. Task #1390 legger til status-filter. */}
        <div className="flex flex-wrap items-center gap-3 pb-3 mb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">Status</span>
            <div className="inline-flex rounded-md border border-slate-200 overflow-hidden">
              {([
                { k: "alle", label: "Alle", count: sentimentThemeFiltered.length },
                { k: "uleste", label: "Uleste", count: unreadCount },
                { k: "oppfolging", label: "Til oppfølging", count: followupCount },
              ] as const).map(({ k, label, count }) => {
                const isActive = statusFilter === k;
                return (
                  <button
                    key={k}
                    onClick={() => setStatusFilter(k)}
                    data-testid={`btn-filter-status-${k}`}
                    aria-pressed={isActive}
                    className={`text-[11px] px-2.5 py-1 border-r border-slate-200 last:border-r-0 transition inline-flex items-center gap-1.5 ${
                      isActive ? `${accent.bg} text-white` : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <span>{label}</span>
                    <span className={`tabular-nums text-[10px] ${isActive ? "text-white/80" : "text-slate-400"}`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">AI-sentiment</span>
            <div className="inline-flex flex-wrap rounded-md border border-slate-200 overflow-hidden">
              {(SENTIMENT_FILTERS ?? []).map((k) => {
                const isActive = sentimentFilter === k;
                const count = k === "alle" ? baseComments.length : sentimentCounts[k];
                const tone = k !== "alle" ? SENTIMENT_TONE[k] : null;
                return (
                  <button
                    key={k}
                    onClick={() => setSentimentFilter(k)}
                    data-testid={`btn-filter-sentiment-${k}`}
                    className={`text-[11px] px-2.5 py-1 border-r border-slate-200 last:border-r-0 transition inline-flex items-center gap-1.5 ${
                      isActive ? `${accent.bg} text-white` : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {tone && (
                      <span className={`w-1.5 h-1.5 rounded-full ${isActive ? "bg-white/80" : tone.dot}`} />
                    )}
                    <span>{k === "alle" ? "Alle" : SENTIMENT_LABELS[k]}</span>
                    <span className={`tabular-nums text-[10px] ${isActive ? "text-white/80" : "text-slate-400"}`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">Tema</span>
            <div className="inline-flex flex-wrap rounded-md border border-slate-200 overflow-hidden">
              {(Object.keys(THEME_LABELS) as ThemeKey[]).map((k) => {
                const isActive = themeFilter === k;
                const count = k === "alle" ? baseComments.length : themeCounts[k];
                return (
                  <button
                    key={k}
                    onClick={() => setThemeFilter(k)}
                    data-testid={`btn-filter-theme-${k}`}
                    className={`text-[11px] px-2.5 py-1 border-r border-slate-200 last:border-r-0 transition inline-flex items-center gap-1.5 ${
                      isActive ? `${accent.bg} text-white` : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <span>{THEME_LABELS[k]}</span>
                    <span className={`tabular-nums text-[10px] ${isActive ? "text-white/80" : "text-slate-400"}`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          {(sentimentFilter !== "alle" || themeFilter !== "alle" || statusFilter !== "alle") && (
            <button
              onClick={() => { setSentimentFilter("alle"); setThemeFilter("alle"); setStatusFilter("alle"); }}
              data-testid="btn-filter-clear"
              className="text-[11px] text-slate-500 hover:text-slate-800 underline ml-auto"
            >
              Nullstill filter
            </button>
          )}
        </div>

        {filteredComments.length === 0 ? (
          <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid="text-comments-empty">
            {statusFilter === "uleste"
              ? "Ingen uleste kommentarer i valgt scope."
              : statusFilter === "oppfolging"
              ? "Ingen kommentarer er merket til oppfølging i valgt scope."
              : "Ingen fritekst-kommentarer i valgt periode."}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100" data-testid="list-comments">
            {(filteredComments ?? []).map((c) => {
              const status = commentStatus[c.id];
              const isLest = status === "lest";
              const isOppfolging = status === "oppfolging";
              const isRedFlag = c.sentiment === "krever_oppfolging";
              const containerCls = isRedFlag
                ? "bg-rose-50/40 border-l-2 border-rose-400 pl-2"
                : isOppfolging
                ? "bg-amber-50/40"
                : isLest
                ? "opacity-70"
                : "";
              const tone = SENTIMENT_TONE[c.sentiment];
              const meta = flagMetaMap[c.id];
              const actorLabel = meta?.actorName ?? (meta?.actorId ? `bruker ${meta.actorId.slice(0, 6)}` : "ukjent");
              const isAuditOpen = auditOpenFor === c.id;
              return (
                <li
                  key={c.id}
                  className={`py-3 px-1 ${containerCls}`}
                  data-testid={`comment-${c.id}`}
                  data-sentiment={c.sentiment}
                  data-theme={c.theme}
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 flex-wrap">
                      <span
                        className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-700"
                        data-testid={`text-comment-front-${c.id}`}
                      >
                        {(c.frontSlug && (FRONT_LABELS as Record<string, string>)[c.frontSlug]) ?? c.frontSlug ?? "—"}
                      </span>
                      <span className="font-medium text-slate-700" data-testid={`text-comment-customer-${c.id}`}>
                        {c.customerAlias}
                      </span>
                      <span>·</span>
                      <span data-testid={`text-comment-date-${c.id}`}>{c.date}</span>
                      <span>·</span>
                      <span data-testid={`text-comment-rating-${c.id}`}>
                        <Stars rating={c.rating} />
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded ${tone.text} bg-white border border-slate-200`}
                        data-testid={`text-comment-sentiment-${c.id}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${tone.dot}`} />
                        {SENTIMENT_LABELS[c.sentiment]}
                      </span>
                      <span
                        className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-50 border border-slate-200 text-slate-600"
                        data-testid={`text-comment-theme-${c.id}`}
                      >
                        {THEME_LABELS[c.theme]}
                      </span>
                      {isRedFlag && (
                        <StatusPill tone="warn">⚠ Rødt flagg</StatusPill>
                      )}
                      {isLest && (
                        <StatusPill tone="info">Lest</StatusPill>
                      )}
                      {isOppfolging && (
                        <StatusPill tone="warn">Krever oppfølging</StatusPill>
                      )}
                      {meta && (
                        <span className="relative inline-flex">
                          <button
                            type="button"
                            onClick={() => setAuditOpenFor(isAuditOpen ? null : c.id)}
                            data-testid={`btn-flag-actor-${c.id}`}
                            title={`Markert ${FLAG_STATUS_LABEL[meta.status]} av ${actorLabel} · ${fmtFlagFullTime(meta.updatedAt)} · klikk for historikk`}
                            className="inline-flex items-center gap-1 text-[10px] text-slate-600 hover:text-slate-900 underline decoration-dotted underline-offset-2"
                          >
                            <span>
                              Markert {FLAG_STATUS_LABEL[meta.status]} av{" "}
                              <span className="font-medium text-slate-700" data-testid={`text-flag-actor-${c.id}`}>{actorLabel}</span>{" "}
                              · <span data-testid={`text-flag-time-${c.id}`}>{fmtFlagTime(meta.updatedAt)}</span>
                            </span>
                          </button>
                          {isAuditOpen && (
                            <div
                              className="absolute z-30 top-full mt-1 left-0 w-[320px] bg-white border border-slate-200 rounded-md shadow-lg p-3 text-[11px]"
                              data-testid={`popover-flag-audit-${c.id}`}
                            >
                              <div className="flex items-center justify-between mb-2">
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                  Historikk
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setAuditOpenFor(null)}
                                  data-testid={`btn-popover-close-${c.id}`}
                                  className="text-slate-400 hover:text-slate-700"
                                >
                                  ✕
                                </button>
                              </div>
                              {auditQuery.isLoading && (
                                <div className="text-slate-500" data-testid={`text-audit-loading-${c.id}`}>
                                  Henter historikk…
                                </div>
                              )}
                              {auditQuery.error && (
                                <div className="text-rose-700" data-testid={`text-audit-error-${c.id}`}>
                                  Kunne ikke hente historikk.
                                </div>
                              )}
                              {!auditQuery.isLoading && !auditQuery.error && (auditQuery.data?.entries.length ?? 0) === 0 && (
                                <div className="text-slate-500" data-testid={`text-audit-empty-${c.id}`}>
                                  Ingen historikk-rader.
                                </div>
                              )}
                              {!auditQuery.isLoading && !auditQuery.error && (auditQuery.data?.entries.length ?? 0) > 0 && (
                                <ul className="space-y-1.5" data-testid={`list-audit-${c.id}`}>
                                  {[...(auditQuery.data?.entries ?? [])].reverse().map((e) => {
                                    const who = e.actorName ?? (e.actorId ? `bruker ${e.actorId.slice(0, 6)}` : "ukjent");
                                    const verb =
                                      e.action === "clear"
                                        ? `fjernet ${e.previousStatus ? FLAG_STATUS_LABEL[e.previousStatus] : "flagg"}`
                                        : e.previousStatus
                                        ? `endret til ${e.status ? FLAG_STATUS_LABEL[e.status] : "?"} (var ${FLAG_STATUS_LABEL[e.previousStatus]})`
                                        : `markerte ${e.status ? FLAG_STATUS_LABEL[e.status] : "?"}`;
                                    return (
                                      <li
                                        key={e.id}
                                        className="flex items-start gap-2 leading-snug"
                                        data-testid={`row-audit-${e.id}`}
                                      >
                                        <span className={`mt-1 w-1.5 h-1.5 rounded-full shrink-0 ${e.action === "clear" ? "bg-slate-400" : e.status === "oppfolging" ? "bg-amber-500" : "bg-blue-500"}`} />
                                        <div className="flex-1">
                                          <div className="text-slate-700">
                                            <span className="font-medium">{who}</span> {verb}
                                          </div>
                                          <div className="text-[10px] text-slate-400 tabular-nums">
                                            {fmtFlagFullTime(e.createdAt)}
                                          </div>
                                        </div>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>
                          )}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => toggleStatus(c.id, c.frontId, "lest")}
                        data-testid={`btn-mark-read-${c.id}`}
                        className={`text-[11px] px-2 py-1 rounded border transition ${
                          isLest
                            ? "bg-blue-50 border-blue-200 text-blue-700"
                            : "border-slate-200 text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        {isLest ? "✓ Lest" : "Marker som lest"}
                      </button>
                      <button
                        onClick={() => toggleStatus(c.id, c.frontId, "oppfolging")}
                        data-testid={`btn-mark-followup-${c.id}`}
                        className={`text-[11px] px-2 py-1 rounded border transition ${
                          isOppfolging
                            ? "bg-amber-100 border-amber-300 text-amber-800"
                            : "border-slate-200 text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        {isOppfolging ? "⚑ Følges opp" : "Krever oppfølging"}
                      </button>
                    </div>
                  </div>
                  <p
                    className="text-[13px] text-slate-700 mt-1.5 leading-snug"
                    data-testid={`text-comment-body-${c.id}`}
                  >
                    {c.text}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Status per uke"
          subtitle={`Invitasjoner, påminnelser og svar (før / etter påminnelse) — ${(WINDOW_LABELS[vindu] ?? "").toLowerCase()}`}
          className="col-span-12"
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Uke</th>
                <th className="text-right">Invitasjoner</th>
                <th className="text-right">Påminnelser</th>
                <th className="text-right">Svar før</th>
                <th className="text-right">Svar etter</th>
                <th className="text-right">Svar totalt</th>
                <th className="text-right">Svar-%</th>
                <th className="text-right pr-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-[12px] text-slate-500" data-testid="row-loading">
                    Henter aggregat fra databasen…
                  </td>
                </tr>
              )}
              {isEmpty && (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-[12px] text-slate-500" data-testid="row-empty">
                    {emptyCopy}
                  </td>
                </tr>
              )}
              {(filtered ?? []).map((r) => {
                const tot = r.svarFor + r.svarEtter;
                const p = r.invitasjoner > 0 ? (tot / r.invitasjoner) * 100 : 0;
                const tone: "ok" | "warn" | "neutral" =
                  r.paaminnelser === 0 ? "neutral" : p >= 25 ? "ok" : "warn";
                const label =
                  r.paaminnelser === 0 ? "Ingen påminnelse" : p >= 25 ? "På mål" : "Under mål";
                return (
                  <tr
                    key={r.isoWeek}
                    className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60"
                    data-testid={`row-week-${r.isoWeek}`}
                  >
                    <td className="py-2 text-slate-800 font-medium">{r.uke}</td>
                    <td className="text-right tabular-nums text-slate-700" data-testid={`text-invitasjoner-${r.isoWeek}`}>
                      {r.invitasjoner.toLocaleString("no-NO")}
                    </td>
                    <td className="text-right tabular-nums text-slate-700" data-testid={`text-paaminnelser-${r.isoWeek}`}>
                      {r.paaminnelser > 0 ? r.paaminnelser.toLocaleString("no-NO") : "—"}
                    </td>
                    <td className="text-right tabular-nums text-slate-500" data-testid={`text-svar-for-${r.isoWeek}`}>
                      {r.svarFor}
                    </td>
                    <td className={`text-right tabular-nums font-semibold ${r.svarEtter > 0 ? accent.text : "text-slate-400"}`} data-testid={`text-svar-etter-${r.isoWeek}`}>
                      {r.svarEtter > 0 ? `+${r.svarEtter}` : "—"}
                    </td>
                    <td className="text-right tabular-nums font-semibold text-slate-900" data-testid={`text-svar-totalt-${r.isoWeek}`}>
                      {tot}
                    </td>
                    <td className="text-right tabular-nums font-semibold text-slate-900" data-testid={`text-svar-pct-${r.isoWeek}`}>
                      {pct(tot, r.invitasjoner)}
                    </td>
                    <td className="text-right pr-2">
                      <StatusPill tone={tone}>{label}</StatusPill>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200">
                <td className="py-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Sum</td>
                <td className="text-right tabular-nums font-semibold text-slate-900" data-testid="text-sum-invitasjoner">{sum.invitasjoner.toLocaleString("no-NO")}</td>
                <td className="text-right tabular-nums font-semibold text-slate-900" data-testid="text-sum-paaminnelser">{sum.paaminnelser.toLocaleString("no-NO")}</td>
                <td className="text-right tabular-nums font-semibold text-slate-900" data-testid="text-sum-svar-for">{sum.svarFor}</td>
                <td className={`text-right tabular-nums font-semibold ${accent.text}`} data-testid="text-sum-svar-etter">+{sum.svarEtter}</td>
                <td className="text-right tabular-nums font-semibold text-slate-900" data-testid="text-sum-svar-totalt">{totalSvar}</td>
                <td className="text-right tabular-nums font-semibold text-slate-900" data-testid="text-sum-svar-pct">{pct(totalSvar, sum.invitasjoner)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </Card>

        <Card
          title="Svarprosent per uke"
          subtitle="Trend (eldst → nyest)"
          className="col-span-7"
        >
          {trendData.length > 0 ? (
            <>
              <Bars data={trendData} color={accent.hex} labels={trendLabels} height={160} highlight={trendData.length - 1} />
              <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
                Snitt for valgt periode: <span className="font-semibold text-slate-800">{(svarprosent ?? 0).toFixed(1).replace(".", ",")}%</span>
                {" · "}Beste uke: <span className="font-semibold text-slate-800">{Math.max(...trendData).toFixed(1).replace(".", ",")}%</span>
              </div>
            </>
          ) : (
            <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded">
              {isLoading ? "Henter trend…" : "Ingen data i valgt periode."}
            </div>
          )}
        </Card>

        <Card
          title="Fordeling før / etter påminnelse"
          subtitle="Hvor svarene faktisk kommer fra"
          className="col-span-5"
        >
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-[12px] mb-1">
                <span className="text-slate-700">Før påminnelse</span>
                <span className="font-semibold text-slate-900 tabular-nums" data-testid="text-share-for">
                  {pct(sum.svarFor, totalSvar)} ({sum.svarFor})
                </span>
              </div>
              <div className="h-2 bg-slate-100 rounded overflow-hidden">
                <div
                  className="h-full bg-slate-400"
                  style={{ width: totalSvar > 0 ? `${(sum.svarFor / totalSvar) * 100}%` : "0%" }}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between text-[12px] mb-1">
                <span className="text-slate-700">Etter påminnelse</span>
                <span className={`font-semibold tabular-nums ${accent.text}`} data-testid="text-share-etter">
                  {pct(sum.svarEtter, totalSvar)} ({sum.svarEtter})
                </span>
              </div>
              <div className="h-2 bg-slate-100 rounded overflow-hidden">
                <div
                  className={`h-full ${accent.bg}`}
                  style={{ width: totalSvar > 0 ? `${(sum.svarEtter / totalSvar) * 100}%` : "0%" }}
                />
              </div>
            </div>

            <div className="pt-3 mt-2 border-t border-slate-100 text-[11px] text-slate-500 space-y-1.5">
              <div className="flex justify-between">
                <span>Konvertering invitasjon → svar</span>
                <span className="font-semibold text-slate-800 tabular-nums">{pct(sum.svarFor + sum.svarEtter, sum.invitasjoner)}</span>
              </div>
              <div className="flex justify-between">
                <span>Konvertering påminnelse → svar</span>
                <span className="font-semibold text-slate-800 tabular-nums">{pct(sum.svarEtter, sum.paaminnelser)}</span>
              </div>
              <div className="flex justify-between">
                <span>Andel ekstra svar fra påminnelse</span>
                <span className={`font-semibold tabular-nums ${accent.text}`}>{pct(sum.svarEtter, totalSvar)}</span>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
