// Task #937 — Søke-analyse-side. Lar editorer se hvilke søk som leder
// til klikk og hvilke som returnerer treff men ingen klikker. Henter
// data fra `/api/admin/reports/search-analytics` (siste 30 dager) og
// `/api/admin/reports/search-analytics/queries/:queryNorm` for drill-
// down per spørring.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { fetchJson } from "@/hooks/useAdminApi";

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
  if (m < 1) return t("sokeanalyse:naa");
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
              <span className="text-slate-500">{t("sokeanalyse:soek")}</span>{" "}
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
  const [selected, setSelected] = useState<string | null>(null);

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
      pageCrumbs={["Nettbutikk", t("sokeanalyse:soekeAnalyse")]}
      pageTitle={t("sokeanalyse:soekeAnalyse")}
      pageSubtitle={t("sokeanalyse:hvilkeSoekPaaSokSiden")}
      nav={nav}
      accent={accent}
    >
      <div data-testid="page-search-analytics">
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">
          {t("sokeanalyse:toppSpoerringer")}
        </div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
          {data
            ? t("sokeanalyse:dataTotalsUniquequeriesUnikeSoek", { formatPctdatatotalsc: formatPct(data.totals.ctr) })
            : t("sokeanalyse:henterSoekeData")}
        </div>

        <div className="grid grid-cols-4 gap-4 mt-4">
          <KpiCard
            accent={accent}
            label={t("sokeanalyse:uNIKESoek")}
            value={data ? String(data.totals.uniqueQueries) : "—"}
            sub={t("sokeanalyse:distinkteSpoerringer")}
            delta="siste 30 dager"
            deltaTone="neutral"
            icon="⌕"
          />
          <KpiCard
            accent={accent}
            label={t("sokeanalyse:soeKTotalt")}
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
            sub={t("sokeanalyse:klikkSoek")}
            delta={data && data.totals.ctr >= 0.2 ? "sterk" : "vurder synonymer"}
            deltaTone={data && data.totals.ctr >= 0.2 ? "up" : "down"}
            icon="◐"
          />
          <KpiCard
            accent={accent}
            label="UTEN KLIKK"
            value={data ? String(data.zeroClickQueries.length) : "—"}
            sub={t("sokeanalyse:soekUtenEttEnesteKlikk")}
            delta={data && data.zeroClickQueries.length > 0 ? "kandidater" : "ingen"}
            deltaTone={data && data.zeroClickQueries.length > 0 ? "down" : "neutral"}
            icon="!"
          />
        </div>

        <div className="grid grid-cols-12 gap-4 mt-4">
          <Card
            title={t("sokeanalyse:toppSpoerringer")}
            subtitle={data ? t("sokeanalyse:dataTopQueriesLengthSpoerringer", { count: data.topQueries.length }) : "—"}
            className="col-span-7"
          >
            {reportQ.isLoading && <StateNote testId="state-search-loading">{t("sokeanalyse:henterSoekeData")}</StateNote>}
            {reportQ.isError && (
              <StateNote testId="state-search-error">
                {t("sokeanalyse:kunneIkkeHenteSoekeData")}: {(reportQ.error as Error).message}
              </StateNote>
            )}
            {data && data.topQueries.length === 0 && (
              <StateNote testId="state-search-empty">
                {t("sokeanalyse:ingenSoekRegistrertIPerioden")}
                {t("sokeanalyse:kunderSoekerOgKlikkerPaa")}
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
            subtitle={selected ? "Hvilke produkter ble klikket?" : t("sokeanalyse:velgEnSpoerringForAa")}
            className="col-span-5"
          >
            {!selected && (
              <StateNote testId="state-drill-empty">
                {t("sokeanalyse:klikkEnSpoerringIListen")}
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
                    {drillQ.data.searches} {t("sokeanalyse:soek")} · {drillQ.data.clicks} {t("sokeanalyse:klikk")} ·{" "}
                    <span className="font-semibold text-slate-800" data-testid="text-drill-ctr">
                      CTR {formatPct(drillQ.data.ctr)}
                    </span>
                  </span>
                </div>
                {drillQ.data.products.length === 0 ? (
                  <StateNote testId="state-drill-no-clicks">
                    {t("sokeanalyse:ingenKlikkForDenneSpoerringen")}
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
            title={t("sokeanalyse:soekUtenKlikk")}
            subtitle={
              data && data.zeroClickQueries.length > 0
                ? t("sokeanalyse:datazeroClickQueriesSpoerringerHvorIngenKlikket", { datazeroClickQueries: data.zeroClickQueries.length })
                : t("sokeanalyse:ingenNoClickSpoerringerI")
            }
            className="col-span-12"
          >
            {reportQ.isLoading && <StateNote testId="state-zero-loading">Henter…</StateNote>}
            {data && data.zeroClickQueries.length === 0 && (
              <StateNote testId="state-zero-empty">
                {t("sokeanalyse:alleSoekFikkMinstEtt")}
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
      </div>
    </NerveShell>
  );
}
