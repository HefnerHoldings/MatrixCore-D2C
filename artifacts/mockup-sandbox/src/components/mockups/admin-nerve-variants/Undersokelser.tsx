import { useMemo, useState } from "react";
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
  rows: WeeklyAggregateRow[];
}

const FRONT_LABELS: Record<FrontKey, string> = {
  "alle": "Alle fronter",
  "vita-pura": "Vita Pura",
  "royal-tan": "Royal Tan",
  "nordic-glow": "Nordic Glow",
};

// =============================================================
// Snitt-score per kvantitativt spørsmål (star + nps).
// Verdiene under er ferdig-aggregerte mockup-tall — i et ekte
// uttrekk hentes de fra `survey_responses.starScores` per
// `versionId` og question-id, gruppert på iso-uke + front.
// =============================================================
type QuantQuestion = { id: string; text: string; type: "star" | "nps" };
const QUANT_QUESTIONS: QuantQuestion[] = [
  { id: "q1", text: "Hvor fornøyd er du med produktet samlet sett?", type: "star" },
  { id: "q2", text: "Hvor sannsynlig er det at du anbefaler oss til en venn?", type: "nps" },
  { id: "q3", text: "Hvor lett var det å forstå dosering og bruk?", type: "star" },
  { id: "q4", text: "Hvor fornøyd er du med leveransen?", type: "star" },
  { id: "q5", text: "Hvor enkelt var det å gjennomføre kjøpet?", type: "star" },
];

type QuantBucket = { cur: number; prev: number; n: number };
const QUANT_BASE: Record<Exclude<FrontKey, "alle">, Record<string, QuantBucket>> = {
  "vita-pura": {
    q1: { cur: 4.6, prev: 4.4, n: 312 },
    q2: { cur: 8.4, prev: 7.9, n: 308 },
    q3: { cur: 4.1, prev: 4.3, n: 296 },
    q4: { cur: 4.7, prev: 4.6, n: 314 },
    q5: { cur: 4.5, prev: 4.5, n: 311 },
  },
  "royal-tan": {
    q1: { cur: 4.3, prev: 4.5, n: 71 },
    q2: { cur: 7.8, prev: 7.6, n: 70 },
    q3: { cur: 4.0, prev: 3.9, n: 69 },
    q4: { cur: 4.6, prev: 4.5, n: 71 },
    q5: { cur: 4.4, prev: 4.3, n: 70 },
  },
  "nordic-glow": {
    q1: { cur: 4.5, prev: 4.4, n: 46 },
    q2: { cur: 8.0, prev: 8.1, n: 45 },
    q3: { cur: 4.2, prev: 4.1, n: 44 },
    q4: { cur: 4.7, prev: 4.7, n: 46 },
    q5: { cur: 4.5, prev: 4.4, n: 46 },
  },
};

// =============================================================
// Fritekst-kommentarer (questionId = "qf"). Hver kommentar er
// låst til samme iso-uke som responsen, slik at dato-vinduet
// over kan filtrere både volum-tabell og kommentar-listen.
// =============================================================
type Comment = {
  id: string;
  iso: string;
  createdAt: string;   // ISO timestamp — autoritativ kronologisk sortering
  date: string;        // human-readable (kun visning)
  front: Exclude<FrontKey, "alle">;
  customerAlias: string;
  rating: number;      // 1..5 (snitt av star-spørsmål for samme respons)
  text: string;
};
const COMMENTS: Comment[] = [
  { id: "c-2026-w18-vp-1", iso: "2026-W18", createdAt: "2026-04-29T14:12:00Z", date: "29. apr", front: "vita-pura",  customerAlias: "Kunde 1284", rating: 5, text: "Perfekt resultat etter 4 uker. Hud-en min har aldri vært bedre. Anbefaler virkelig." },
  { id: "c-2026-w18-vp-2", iso: "2026-W18", createdAt: "2026-04-28T19:47:00Z", date: "28. apr", front: "vita-pura",  customerAlias: "Kunde 1276", rating: 2, text: "Fungerte ikke for meg — fikk utslett etter 3 dager. Sluttet å bruke det. Skulle gjerne hatt et alternativ." },
  { id: "c-2026-w18-rt-1", iso: "2026-W18", createdAt: "2026-04-28T09:21:00Z", date: "28. apr", front: "royal-tan",  customerAlias: "Kunde 0942", rating: 4, text: "Liker fargen og det dufter godt, men flasken er litt vanskelig å holde i dusjen." },
  { id: "c-2026-w18-ng-1", iso: "2026-W18", createdAt: "2026-04-27T16:03:00Z", date: "27. apr", front: "nordic-glow",customerAlias: "Kunde 0413", rating: 5, text: "Veldig fornøyd! Dosering var lett å forstå takket være den lille kalkulatoren på nettsiden." },
  { id: "c-2026-w17-vp-1", iso: "2026-W17", createdAt: "2026-04-24T11:08:00Z", date: "24. apr", front: "vita-pura",  customerAlias: "Kunde 1259", rating: 3, text: "Greit produkt, men leveringen tok 8 dager. Trodde det skulle gå raskere basert på det som sto på siden." },
  { id: "c-2026-w17-vp-2", iso: "2026-W17", createdAt: "2026-04-22T20:14:00Z", date: "22. apr", front: "vita-pura",  customerAlias: "Kunde 1244", rating: 5, text: "Beste vita-tilskuddet jeg har prøvd. Skal definitivt fortsette med abonnement." },
  { id: "c-2026-w17-rt-1", iso: "2026-W17", createdAt: "2026-04-22T08:52:00Z", date: "22. apr", front: "royal-tan",  customerAlias: "Kunde 0934", rating: 4, text: "Fin farge og dufter behagelig. Holder ca. 4 dager før jeg må påføre på nytt." },
  { id: "c-2026-w17-ng-1", iso: "2026-W17", createdAt: "2026-04-21T13:36:00Z", date: "21. apr", front: "nordic-glow",customerAlias: "Kunde 0407", rating: 4, text: "God effekt etter ca. 2 uker. Ønsker meg en større pakning." },
  { id: "c-2026-w16-vp-1", iso: "2026-W16", createdAt: "2026-04-17T10:24:00Z", date: "17. apr", front: "vita-pura",  customerAlias: "Kunde 1218", rating: 1, text: "Ikke fornøyd. Pakken kom ødelagt og kundeservice svarte ikke før etter 5 dager. Dette må dere fikse." },
  { id: "c-2026-w16-vp-2", iso: "2026-W16", createdAt: "2026-04-16T18:09:00Z", date: "16. apr", front: "vita-pura",  customerAlias: "Kunde 1203", rating: 4, text: "Bra produkt, men prisen begynner å bli litt høy med abonnement." },
  { id: "c-2026-w16-rt-1", iso: "2026-W16", createdAt: "2026-04-15T07:41:00Z", date: "15. apr", front: "royal-tan",  customerAlias: "Kunde 0921", rating: 5, text: "Veldig naturlig farge! Ingen som ser at det er selvbruning." },
  { id: "c-2026-w15-vp-1", iso: "2026-W15", createdAt: "2026-04-10T15:55:00Z", date: "10. apr", front: "vita-pura",  customerAlias: "Kunde 1178", rating: 2, text: "Smaken er ikke bra. Måtte slutte å ta det fordi jeg ble kvalm hver morgen." },
  { id: "c-2026-w15-ng-1", iso: "2026-W15", createdAt: "2026-04-09T12:17:00Z", date: "9. apr",  front: "nordic-glow",customerAlias: "Kunde 0392", rating: 5, text: "Anbefaler! Hud-en glød-er etter en uke." },
  { id: "c-2026-w14-vp-1", iso: "2026-W14", createdAt: "2026-04-03T09:48:00Z", date: "3. apr",  front: "vita-pura",  customerAlias: "Kunde 1142", rating: 3, text: "Ok produkt. Ingenting å klage på, men heller ikke noe spesielt." },
  { id: "c-2026-w13-vp-1", iso: "2026-W13", createdAt: "2026-03-27T17:32:00Z", date: "27. mar", front: "vita-pura",  customerAlias: "Kunde 1108", rating: 5, text: "Fantastisk! Skal bestille til mor også." },
  { id: "c-2026-w12-rt-1", iso: "2026-W12", createdAt: "2026-03-20T11:25:00Z", date: "20. mar", front: "royal-tan",  customerAlias: "Kunde 0888", rating: 4, text: "Fin farge og glir godt på huden. Kunne hatt en svakere variant også." },
];

function fmtScore(n: number, type: "star" | "nps"): string {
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
interface FlagsResponse {
  flags: Record<string, { status: FlagStatus; frontId: string; updatedAt: string; actorId: string | null }>;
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
  const queryClient = useQueryClient();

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
  const url = `/api/admin/surveys-weekly-aggregate?front=${encodeURIComponent(frontParam)}&weeks=${weeks}`;
  const { data, isLoading, error } = useQuery<WeeklyAggregateResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<WeeklyAggregateResponse>(url),
    refetchInterval: 60_000,
  });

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

  // Snitt-score per kvantitativt spørsmål (vektet gjennomsnitt på tvers av valgte fronter)
  const questionStats = useMemo(() => {
    const fronts: Exclude<FrontKey, "alle">[] =
      front === "alle" ? ["vita-pura", "royal-tan", "nordic-glow"] : [front];
    return (QUANT_QUESTIONS ?? []).map((q) => {
      let curSum = 0;
      let prevSum = 0;
      let n = 0;
      for (const f of fronts) {
        const b = QUANT_BASE[f][q.id];
        if (!b) continue;
        curSum += b.cur * b.n;
        prevSum += b.prev * b.n;
        n += b.n;
      }
      return {
        ...q,
        current: n > 0 ? curSum / n : 0,
        previous: n > 0 ? prevSum / n : 0,
        responseCount: n,
      };
    });
  }, [front]);

  // Fritekst-kommentarer filtrert per front + dato-vindu (samme iso-uker som tabellen).
  const allowedIsos = useMemo(() => new Set((filtered ?? []).map((r) => r.isoWeek)), [filtered]);
  const filteredComments = useMemo(() => {
    const rows = front === "alle" ? COMMENTS : COMMENTS.filter((c) => c.front === front);
    return rows
      .filter((c) => allowedIsos.has(c.iso))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [front, allowedIsos]);

  const followupCount = filteredComments.filter((c) => commentStatus[c.id] === "oppfolging").length;
  const unreadCount = filteredComments.filter((c) => !commentStatus[c.id]).length;

  return (
    <NerveShell
      activeHub="marked"
      brand="Vita Pura"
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
        subtitle={`Nyeste først · ${filteredComments.length} kommentarer i valgt periode`}
        action={
          <div className="flex items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1 text-slate-500" data-testid="text-comments-unread">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
              {unreadCount} uleste
            </span>
            <span className="inline-flex items-center gap-1 text-amber-700" data-testid="text-comments-followup">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              {followupCount} til oppfølging
            </span>
          </div>
        }
      >
        {filteredComments.length === 0 ? (
          <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded">
            Ingen fritekst-kommentarer i valgt periode.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100" data-testid="list-comments">
            {(filteredComments ?? []).map((c) => {
              const status = commentStatus[c.id];
              const isLest = status === "lest";
              const isOppfolging = status === "oppfolging";
              const containerCls = isOppfolging
                ? "bg-amber-50/40"
                : isLest
                ? "opacity-70"
                : "";
              return (
                <li
                  key={c.id}
                  className={`py-3 px-1 ${containerCls}`}
                  data-testid={`comment-${c.id}`}
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <span
                        className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-700"
                        data-testid={`text-comment-front-${c.id}`}
                      >
                        {FRONT_LABELS[c.front]}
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
                      {isLest && (
                        <StatusPill tone="info">Lest</StatusPill>
                      )}
                      {isOppfolging && (
                        <StatusPill tone="warn">Krever oppfølging</StatusPill>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => toggleStatus(c.id, c.front, "lest")}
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
                        onClick={() => toggleStatus(c.id, c.front, "oppfolging")}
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
                    Ingen invitasjoner i valgt periode.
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
