// Task #937 — Søke-analyse-side. Lar editorer se hvilke søk som leder
// til klikk og hvilke som returnerer treff men ingen klikker. Henter
// data fra `/api/admin/reports/search-analytics` (siste 30 dager) og
// `/api/admin/reports/search-analytics/queries/:queryNorm` for drill-
// down per spørring.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import SynonymsRedirectsTab from "./Sokeanalyse.SynonymsRedirects";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
const nav = nettbutikkNav("sokeanalyse");

interface TopQueryRow {
  queryNorm: string;
  queryText: string;
  searches: number;
  clicks: number;
  uniqueClickedProducts: number;
  ctr: number;
  lastSeen: string | null;
}

interface SearchAnalyticsResponse {
  rangeFrom: string;
  rangeTo: string;
  totals: {
    searches: number;
    clicks: number;
    uniqueQueries: number;
    ctr: number;
  };
  topQueries: TopQueryRow[];
  zeroClickQueries: TopQueryRow[];
}

interface QueryDrillDownRow {
  productSlug: string | null;
  productId: string | null;
  clicks: number;
  lastClickAt: string | null;
}

interface QueryDrillDownResponse {
  queryNorm: string;
  queryText: string;
  rangeFrom: string;
  rangeTo: string;
  searches: number;
  clicks: number;
  ctr: number;
  products: QueryDrillDownRow[];
}

function formatPct(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0,0 %";
  return `${(value * 100).toFixed(1).replace(".", ",")} %`;
}

function formatRelative(iso: string | null): string {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "—";
  const diffMs = Date.now() - t;
  const m = Math.round(diffMs / 60_000);
  if (m < 1) return "nå";
  if (m < 60) return `${m} min siden`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} t siden`;
  const d = Math.round(h / 24);
  return `${d} d siden`;
}

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div
      className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded"
      data-testid={testId}
    >
      {children}
    </div>
  );
}

function QueryRow({
  row,
  selected,
  onSelect,
  showCtr,
}: {
  row: TopQueryRow;
  selected: boolean;
  onSelect: () => void;
  showCtr: boolean;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className={`w-full text-left border rounded-md px-3 py-2 transition ${
          selected
            ? "border-slate-300 bg-slate-50"
            : "border-slate-100 hover:border-slate-200 bg-white"
        }`}
        data-testid={`row-search-query-${row.queryNorm}`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-slate-800 truncate" data-testid={`text-query-${row.queryNorm}`}>
              «{row.queryText}»
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Sist sett {formatRelative(row.lastSeen)} · {row.uniqueClickedProducts} unike produkter
            </div>
          </div>
          <div className="flex items-center gap-4 text-[12px] tabular-nums shrink-0">
            <span data-testid={`text-searches-${row.queryNorm}`}>
              <span className="text-slate-500">{"Søk:"}</span>{" "}
              <span className="font-semibold text-slate-800">{row.searches}</span>
            </span>
            <span data-testid={`text-clicks-${row.queryNorm}`}>
              <span className="text-slate-500">Klikk:</span>{" "}
              <span className="font-semibold text-slate-800">{row.clicks}</span>
            </span>
            {showCtr && (
              <span
                className={`font-semibold ${row.ctr === 0 ? "text-rose-600" : row.ctr >= 0.2 ? "text-emerald-700" : "text-slate-800"}`}
                data-testid={`text-ctr-${row.queryNorm}`}
              >
                {formatPct(row.ctr)}
              </span>
            )}
          </div>
        </div>
      </button>
    </li>
  );
}

export default function Sokeanalyse() {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<"analyse" | "innhold">("analyse");

  const reportQ = useQuery<SearchAnalyticsResponse>({
    queryKey: ["/api/admin/reports/search-analytics"],
    queryFn: () => fetchJson<SearchAnalyticsResponse>("/api/admin/reports/search-analytics"),
  });

  const drillQ = useQuery<QueryDrillDownResponse>({
    queryKey: ["/api/admin/reports/search-analytics/queries", selected],
    queryFn: () =>
      fetchJson<QueryDrillDownResponse>(
        `/api/admin/reports/search-analytics/queries/${encodeURIComponent(selected!)}`,
      ),
    enabled: !!selected,
  });

  const data = reportQ.data;

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Søke-analyse"]}
      pageTitle={"Søke-analyse"}
      pageSubtitle={"Hvilke søk på Sok-siden leder til produkt-klikk — og hvilke gjør det ikke?"}
      nav={nav}
      accent={accent}
    >
      <div data-testid="page-search-analytics">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">
              {tab === "analyse" ? "Topp-spørringer" : "Synonymer & redirects"}
            </div>
            <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
              {tab === "analyse"
                ? data
                  ? t("sokeanalyse.dataTotalsUniquequeriesUnikeSoek", { formatPctdatatotalsc: formatPct(data.totals.ctr) })
                  : "Henter søke-data…"
                : "Forbedre treff-rate ved å gruppere synonymer eller sende kunden direkte til en URL."}
            </div>
          </div>
          <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-[12px]">
            <button
              type="button"
              onClick={() => setTab("analyse")}
              className={`px-3 py-1.5 ${tab === "analyse" ? "bg-slate-800 text-white" : "bg-white text-slate-700"}`}
              data-testid="tab-button-analyse"
            >
              Analyse
            </button>
            <button
              type="button"
              onClick={() => setTab("innhold")}
              className={`px-3 py-1.5 border-l border-slate-200 ${tab === "innhold" ? "bg-slate-800 text-white" : "bg-white text-slate-700"}`}
              data-testid="tab-button-innhold"
            >
              Synonymer & redirects
            </button>
          </div>
        </div>

        {tab === "innhold" ? (
          <div className="mt-4">
            <SynonymsRedirectsTab />
          </div>
        ) : (
        <>
        <div className="grid grid-cols-4 gap-4 mt-4">
          <KpiCard
            accent={accent}
            label={"UNIKE SØK"}
            value={data ? String(data.totals.uniqueQueries) : "—"}
            sub={"distinkte spørringer"}
            delta="siste 30 dager"
            deltaTone="neutral"
            icon="⌕"
          />
          <KpiCard
            accent={accent}
            label={"SØK TOTALT"}
            value={data ? String(data.totals.searches) : "—"}
            sub="impressions"
            delta={data ? `${data.totals.clicks} klikk` : "henter…"}
            deltaTone="neutral"
            icon="≡"
          />
          <KpiCard
            accent={accent}
            label="KLIKK-RATE"
            value={data ? formatPct(data.totals.ctr) : "—"}
            sub={"klikk / søk"}
            delta={data && data.totals.ctr >= 0.2 ? "sterk" : "vurder synonymer"}
            deltaTone={data && data.totals.ctr >= 0.2 ? "up" : "down"}
            icon="◐"
          />
          <KpiCard
            accent={accent}
            label="UTEN KLIKK"
            value={data ? String(data.zeroClickQueries.length) : "—"}
            sub={"søk uten ett eneste klikk"}
            delta={data && data.zeroClickQueries.length > 0 ? "kandidater" : "ingen"}
            deltaTone={data && data.zeroClickQueries.length > 0 ? "down" : "neutral"}
            icon="!"
          />
        </div>

        <div className="grid grid-cols-12 gap-4 mt-4">
          <Card
            title={"Topp-spørringer"}
            subtitle={data ? t("sokeanalyse.dataTopQueriesLengthSpoerringer", { count: data.topQueries.length }) : "—"}
            className="col-span-7"
          >
            {reportQ.isLoading && <StateNote testId="state-search-loading">{"Henter søke-data…"}</StateNote>}
            {reportQ.isError && (
              <StateNote testId="state-search-error">
                {"Kunne ikke hente søke-data"}: {(reportQ.error as Error).message}
              </StateNote>
            )}
            {data && data.topQueries.length === 0 && (
              <StateNote testId="state-search-empty">
                {"Ingen søk registrert i perioden. Sok-siden begynner å rapportere når"}
                {"kunder søker og klikker på treff."}
              </StateNote>
            )}
            {data && data.topQueries.length > 0 && (
              <ul className="space-y-2" data-testid="list-top-queries">
                {data.topQueries.map((row) => (
                  <QueryRow
                    key={row.queryNorm}
                    row={row}
                    selected={selected === row.queryNorm}
                    onSelect={() => setSelected(row.queryNorm)}
                    showCtr
                  />
                ))}
              </ul>
            )}
          </Card>

          <Card
            title={selected ? `Klikk for «${drillQ.data?.queryText ?? selected}»` : "Drill-down"}
            subtitle={selected ? "Hvilke produkter ble klikket?" : "Velg en spørring for å se klikkede produkter"}
            className="col-span-5"
          >
            {!selected && (
              <StateNote testId="state-drill-empty">
                {"Klikk en spørring i listen for å se hvilke produkter som ble klikket."}
              </StateNote>
            )}
            {selected && drillQ.isLoading && <StateNote testId="state-drill-loading">Henter…</StateNote>}
            {selected && drillQ.isError && (
              <StateNote testId="state-drill-error">
                Kunne ikke hente drill-down: {(drillQ.error as Error).message}
              </StateNote>
            )}
            {selected && drillQ.data && (
              <div data-testid="drill-down-content">
                <div className="text-[12px] text-slate-600 mb-3 flex items-center justify-between gap-3">
                  <span>
                    {drillQ.data.searches} {"Søk:"} · {drillQ.data.clicks} {"klikk"} ·{" "}
                    <span className="font-semibold text-slate-800" data-testid="text-drill-ctr">
                      CTR {formatPct(drillQ.data.ctr)}
                    </span>
                  </span>
                </div>
                {drillQ.data.products.length === 0 ? (
                  <StateNote testId="state-drill-no-clicks">
                    {"Ingen klikk for denne spørringen ennå. Vurder å justere produkt-navn,"}
                    legge til synonymer eller en redaksjonell landingsside.
                  </StateNote>
                ) : (
                  <ul className="space-y-2" data-testid="list-drill-products">
                    {drillQ.data.products.map((p, i) => (
                      <li
                        key={`${p.productSlug ?? "unknown"}-${i}`}
                        className="border border-slate-100 rounded-md px-3 py-2 bg-white flex items-center justify-between gap-3"
                        data-testid={`row-drill-product-${p.productSlug ?? "unknown"}`}
                      >
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-slate-800 truncate font-mono" data-testid={`text-drill-slug-${p.productSlug ?? "unknown"}`}>
                            {p.productSlug ?? "(ingen slug)"}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Sist klikket {formatRelative(p.lastClickAt)}
                          </div>
                        </div>
                        <div
                          className="text-[12px] tabular-nums font-semibold text-slate-800 shrink-0"
                          data-testid={`text-drill-clicks-${p.productSlug ?? "unknown"}`}
                        >
                          {p.clicks} klikk
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Card>

          <Card
            title={"Søk uten klikk"}
            subtitle={
              data && data.zeroClickQueries.length > 0
                ? t("sokeanalyse.datazeroClickQueriesSpoerringerHvorIngenKlikket", { datazeroClickQueries: data.zeroClickQueries.length })
                : "Ingen no-click-spørringer i perioden"
            }
            className="col-span-12"
          >
            {reportQ.isLoading && <StateNote testId="state-zero-loading">Henter…</StateNote>}
            {data && data.zeroClickQueries.length === 0 && (
              <StateNote testId="state-zero-empty">
                {"Alle søk fikk minst ett klikk. Bra jobba med katalogen."}
              </StateNote>
            )}
            {data && data.zeroClickQueries.length > 0 && (
              <ul className="space-y-2" data-testid="list-zero-click-queries">
                {data.zeroClickQueries.map((row) => (
                  <QueryRow
                    key={`zc-${row.queryNorm}`}
                    row={row}
                    selected={selected === row.queryNorm}
                    onSelect={() => setSelected(row.queryNorm)}
                    showCtr={false}
                  />
                ))}
              </ul>
            )}
          </Card>
        </div>
        </>
        )}
      </div>
    </NerveShell>
  );
}
