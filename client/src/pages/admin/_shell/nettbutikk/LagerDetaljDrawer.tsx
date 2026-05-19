import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { useEscClose, StatusPill, Sparkline } from "../shared/_shell";
import { getLagerDrawerData } from "../shared/drawerData";

// Task #1970 — readonly stykk-forecast graf hentet fra
// `/api/admin/inventory/forecast`. Vises kun i ekte admin-flyt; mockup-
// preview-grenen i `LagerDetaljDrawer` (uten record) treffer fortsatt
// stub-dataene fra `drawerData.ts` slik som før.
type ForecastPayload = {
  forecast: {
    sku: string;
    warehouseId: string | null;
    horizonDays: number;
    modelVersion: string;
    generatedAt: string;
    historyDates: string[];
    historyUnits: number[];
    forecastDates: string[];
    forecastP50: number[];
    forecastP90: number[];
    total30P50: number;
    total30P90: number;
    total60P50: number;
    total90P50: number;
    total90P90: number;
    avgDailySubscriptionUnits: number;
    avgDailyOneTimeUnits: number;
  };
  source: "cache" | "fresh";
};

// Task #1978 — stockout-risiko + foreslått auto-påfyll fra prognosen.
type StockoutRiskPayload = {
  risk: {
    sku: string;
    warehouseId: string | null;
    currentStock: number;
    safetyStock: number | null;
    reorderPoint: number | null;
    maxStock: number | null;
    leadTimeDays: number;
    leadTimeSource: "override" | "supplier" | "default";
    daysToStockoutP50: number | null;
    daysToStockoutP90: number | null;
    daysToSafetyP50: number | null;
    daysToSafetyP90: number | null;
    suggestedReorderQty: number;
    expectedDemandDuringLeadP90: number;
    openIncomingQty: number;
    status: "ok" | "warn" | "critical";
    forecastGeneratedAt: string;
    forecastSource: "cache" | "fresh";
  };
};

function useStockoutRisk(sku: string | undefined, warehouseId: string | null | undefined) {
  return useQuery<StockoutRiskPayload>({
    queryKey: ["/api/admin/inventory/stockout-risk", sku, warehouseId ?? "global"],
    enabled: !!sku,
    queryFn: async () => {
      const params = new URLSearchParams({ sku: sku!, horizon: "90" });
      if (warehouseId) params.set("warehouseId", warehouseId);
      const r = await fetch(`/api/admin/inventory/stockout-risk?${params.toString()}`, {
        credentials: "include",
      });
      if (!r.ok) throw new Error(`stockout-risk http ${r.status}`);
      return r.json();
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

function StockoutRiskSection({ sku, warehouseId }: { sku: string; warehouseId?: string | null }) {
  const { t } = useTranslation();
  const q = useStockoutRisk(sku, warehouseId ?? null);

  if (q.isLoading) {
    return (
      <section data-testid="section-stockout-loading">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
          {t("lager.drawer.stockoutTitle", "Utsolgt-risiko")}
        </div>
        <div className="rounded-md border border-slate-200 p-3 text-[12px] text-slate-500">
          {t("lager.drawer.stockoutLoading", "Beregner risiko…")}
        </div>
      </section>
    );
  }
  if (q.isError || !q.data) {
    return (
      <section data-testid="section-stockout-error">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
          {t("lager.drawer.stockoutTitle", "Utsolgt-risiko")}
        </div>
        <div className="rounded-md border border-amber-200 bg-amber-50/40 p-3 text-[12px] text-amber-800">
          {t("lager.drawer.stockoutUnavailable", "Risiko ikke tilgjengelig for dette SKU enda.")}
        </div>
      </section>
    );
  }

  const r = q.data.risk;
  const tone =
    r.status === "critical" ? { box: "border-rose-300 bg-rose-50/60", text: "text-rose-700", chip: "bg-rose-100 text-rose-700" }
    : r.status === "warn"   ? { box: "border-amber-300 bg-amber-50/60", text: "text-amber-700", chip: "bg-amber-100 text-amber-800" }
    :                          { box: "border-emerald-200 bg-emerald-50/40", text: "text-emerald-700", chip: "bg-emerald-100 text-emerald-700" };

  const fmtDays = (n: number | null) =>
    n == null
      ? t("lager.drawer.stockoutBeyondHorizon", ">{{d}}d", { d: 90 })
      : t("lager.drawer.stockoutDays", "{{n}}d", { n });

  const leadTimeSourceLabel =
    r.leadTimeSource === "override"
      ? t("lager.drawer.stockoutLeadOverride", "egen override")
      : r.leadTimeSource === "supplier"
        ? t("lager.drawer.stockoutLeadSupplier", "leverandør")
        : t("lager.drawer.stockoutLeadDefault", "default");

  const statusLabel =
    r.status === "critical"
      ? t("lager.drawer.stockoutCritical", "Kritisk")
      : r.status === "warn"
        ? t("lager.drawer.stockoutWarn", "Bør bestilles")
        : t("lager.drawer.stockoutOk", "OK");

  return (
    <section data-testid="section-stockout">
      <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
        {t("lager.drawer.stockoutTitle", "Utsolgt-risiko")}
      </div>
      <div className={`rounded-md border ${tone.box} p-3 space-y-2`}>
        <div className="flex items-center justify-between">
          <div className="text-[12px] text-slate-700">
            {t("lager.drawer.stockoutLead", "Ledetid")}:
            <span className="ml-1 font-semibold tabular-nums">{r.leadTimeDays} {t("lager.drawer.days", "dager")}</span>
            <span className="ml-1 text-[10px] text-slate-500">({leadTimeSourceLabel})</span>
          </div>
          <span className={`text-[10px] uppercase tracking-wider px-2 py-0.5 rounded ${tone.chip}`} data-testid="chip-stockout-status">
            {statusLabel}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded border border-slate-200 bg-white/60 p-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("lager.drawer.stockoutP50", "Tom om (P50)")}</div>
            <div className={`text-base font-semibold tabular-nums ${tone.text}`} data-testid="text-stockout-p50">{fmtDays(r.daysToStockoutP50)}</div>
          </div>
          <div className="rounded border border-slate-200 bg-white/60 p-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("lager.drawer.stockoutP90", "Tom om (P90)")}</div>
            <div className={`text-base font-semibold tabular-nums ${tone.text}`} data-testid="text-stockout-p90">{fmtDays(r.daysToStockoutP90)}</div>
          </div>
        </div>
        {r.safetyStock != null && (
          <div className="text-[11px] text-slate-600 pt-1 border-t border-slate-200">
            {t(
              "lager.drawer.stockoutSafetyLine",
              "Når sikkerhetslager ({{safety}} stk) — P50 {{p50}} · P90 {{p90}}",
              {
                safety: r.safetyStock,
                p50: fmtDays(r.daysToSafetyP50),
                p90: fmtDays(r.daysToSafetyP90),
              },
            )}
          </div>
        )}
        {r.openIncomingQty > 0 && (
          <div className="text-[11px] text-slate-600">
            {t(
              "lager.drawer.stockoutIncoming",
              "Åpne innkjøp på vei: {{qty}} stk (allerede trukket fra forslaget)",
              { qty: r.openIncomingQty },
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function ForecastSection({ sku, warehouseId }: { sku: string; warehouseId?: string | null }) {
  const { t } = useTranslation();
  const params = new URLSearchParams({ sku, horizon: "90" });
  if (warehouseId) params.set("warehouseId", warehouseId);
  const q = useQuery<ForecastPayload>({
    queryKey: ["/api/admin/inventory/forecast", sku, warehouseId ?? "global"],
    queryFn: async () => {
      const r = await fetch(`/api/admin/inventory/forecast?${params.toString()}`, {
        credentials: "include",
      });
      if (!r.ok) throw new Error(`forecast http ${r.status}`);
      return r.json();
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  if (q.isLoading) {
    return (
      <section data-testid="section-forecast-loading">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
          {t("lager.drawer.forecastTitle", "Stykk-prognose · 90d")}
        </div>
        <div className="rounded-md border border-slate-200 p-3 text-[12px] text-slate-500">
          {t("lager.drawer.forecastLoading", "Beregner prognose…")}
        </div>
      </section>
    );
  }
  if (q.isError || !q.data) {
    return (
      <section data-testid="section-forecast-error">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
          {t("lager.drawer.forecastTitle", "Stykk-prognose · 90d")}
        </div>
        <div className="rounded-md border border-amber-200 bg-amber-50/40 p-3 text-[12px] text-amber-800">
          {t("lager.drawer.forecastUnavailable", "Prognose ikke tilgjengelig for dette SKU enda.")}
        </div>
      </section>
    );
  }

  const f = q.data.forecast;
  const next30P50 = f.total30P50;
  const next30P90 = f.total30P90;
  return (
    <section data-testid="section-forecast">
      <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2 flex items-center justify-between">
        <span>{t("lager.drawer.forecastTitle", "Stykk-prognose · 90d")}</span>
        <span className="text-[10px] text-slate-400 normal-case tracking-normal">
          {t("lager.drawer.forecastModel", "Modell")}: {f.modelVersion}
          {q.data.source === "cache" ? "" : ` · ${t("lager.drawer.forecastFresh", "fersk")}`}
        </span>
      </div>
      <div className="rounded-md border border-slate-200 p-3 space-y-2">
        <div className="flex items-center gap-3">
          <Sparkline data={f.forecastP50.slice(0, 30).map((v) => Math.round(v))} color="#2563EB" height={40} />
          <div className="text-[11px] text-slate-500 leading-tight">
            <div>
              {t("lager.drawer.forecastNext30", "Neste 30 dager")}:
              <span className="ml-1 font-semibold text-slate-800 tabular-nums">{next30P50}</span>
              <span className="text-slate-500"> {t("lager.drawer.pieces", "stk")} (P50)</span>
            </div>
            <div>
              {t("lager.drawer.forecastP90", "Verstefall (P90)")}:
              <span className="ml-1 font-semibold text-slate-800 tabular-nums">{next30P90}</span>
              <span className="text-slate-500"> {t("lager.drawer.pieces", "stk")}</span>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center pt-1 border-t border-slate-100">
          <div>
            <div className="text-[10px] text-slate-500 uppercase tracking-wider">30d P50</div>
            <div className="text-sm font-semibold text-slate-800 tabular-nums">{f.total30P50}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 uppercase tracking-wider">60d P50</div>
            <div className="text-sm font-semibold text-slate-800 tabular-nums">{f.total60P50}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 uppercase tracking-wider">90d P50</div>
            <div className="text-sm font-semibold text-slate-800 tabular-nums">{f.total90P50}</div>
          </div>
        </div>
        <div className="text-[10px] text-slate-500 pt-1 border-t border-slate-100">
          {t(
            "lager.drawer.forecastBreakdown",
            "Snitt per dag: {{sub}} fra abo · {{one}} engangs",
            { sub: f.avgDailySubscriptionUnits, one: f.avgDailyOneTimeUnits },
          )}
        </div>
      </div>
    </section>
  );
}

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="h-40 bg-white rounded border border-slate-200" />
        </div>
      </div>
    </div>
  );
}

export type LagerRecord = {
  sku: string;
  produkt: string;
  beholdning: number;
  maks: number;
  lager: string | null;
  // Task #1970 — warehouse-id (UUID) for det aktive lageret. Brukes til
  // å hente per-warehouse stykk-prognose. Optional fordi mockup-grenen
  // og deep-links via slug ikke alltid har id-en for hånden — da faller
  // forecast-seksjonen tilbake til global (krever superadmin server-side).
  warehouseId?: string | null;
  hastighet: string;
  eta: string;
  kritisk: boolean;
  // Task #1973 — Sum reservert / ledig nå / in-transit (≤30d) for SKU-en.
  // Optional — populeres av admin-flyt; mockup-grenen lar dem være tomme.
  reserved?: number;
  available?: number;
  inTransit30d?: number;
  // Task #2240 — Ekte per-warehouse-fordeling fra
  // `/api/admin/inventory/by-warehouse`. Drawer viser denne i stedet
  // for seedet "Oslo/Bergen/Trondheim"-mock når den er satt. Tom array
  // betyr "ingen registrerte lokasjoner" og rendres som tom-state.
  fordeling?: { lokasjon: string; antall: number }[];
};

const standardRecord: LagerRecord = {
  sku: "RT-SP-080",
  produkt: "SPF50 Mineral",
  beholdning: 12,
  maks: 200,
  lager: "Oslo",
  hastighet: "8 / dag",
  eta: "om 4 dager",
  kritisk: true,
};

function fullSideUrl(r: LagerRecord) {
  return `${import.meta.env.BASE_URL}preview/admin-nerve-variants/Lager?lager=${encodeURIComponent(r.sku)}`;
}

export function LagerDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: LagerRecord }) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const r: LagerRecord = record ?? standardRecord;
  const data = getLagerDrawerData(r);
  const pct = r.maks > 0 ? Math.round((r.beholdning / r.maks) * 100) : 0;
  const totalt = data.fordeling.reduce((sum, l) => sum + l.antall, 0);
  // Task #1978 — Bytt ut det naive `maks - beholdning` med foreslått antall
  // fra prognose-endepunktet når vi har et ekte SKU. Faller tilbake til
  // gammel beregning hvis risiko-data mangler (mockup/preview).
  const riskQuery = useStockoutRisk(record?.sku, record?.warehouseId ?? null);
  const suggestedQty = riskQuery.data?.risk.suggestedReorderQty;
  const innkjopAntall = typeof suggestedQty === "number"
    ? suggestedQty
    : Math.max(r.maks - r.beholdning, 0);
  const innkjopKilde = typeof suggestedQty === "number"
    ? t("lager.drawer.purchaseSourceForecast", "fra prognose")
    : t("lager.drawer.purchaseSourceFallback", "maks − beholdning");
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-lager-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-lager-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-lager-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="text-base font-semibold text-slate-900 truncate" data-testid="text-lager-produkt">{r.produkt}</div>
              {r.kritisk && <StatusPill tone="crit">{t("lager.drawer.critical", "Kritisk")}</StatusPill>}
            </div>
            <div className="text-[12px] text-slate-500 mt-0.5">
              {t("lager.drawer.sku", "SKU")}: <span className="font-mono">{r.sku}</span> · {t("lager.drawer.warehouse", "Lager")} <span className="font-medium text-slate-700">{r.lager ?? "—"}</span>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <a
              href={fullSideUrl(r)}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-blue-600 hover:underline px-2 py-1"
              data-testid="link-apne-full-side"
            >
              {t("lager.drawer.openFullPage", "Åpne full side ↗")}
            </a>
            <button
              onClick={onClose}
              className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100"
              data-testid="btn-lukk-drawer"
            >
              {t("lager.drawer.close", "Lukk")}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
              {r.lager
                ? t("lager.drawer.stockAt", "Beholdning på {{location}}", { location: r.lager })
                : t("lager.drawer.stockNoLocation", "Beholdning")}
            </div>
            <div className="flex items-baseline gap-3">
              <span className="text-3xl font-semibold text-slate-900 tabular-nums leading-none" data-testid="text-beholdning">{r.beholdning}</span>
              <span className="text-[12px] text-slate-500">{t("lager.drawer.ofMax", "av {{max}} maks", { max: r.maks })}</span>
              <span className="ml-auto text-[11px] tabular-nums text-slate-500">{pct} %</span>
            </div>
            <div className="mt-2 h-2 bg-slate-100 rounded">
              <div className={`h-2 rounded ${r.kritisk ? "bg-rose-500" : "bg-amber-500"}`} style={{ width: `${Math.max(pct, 4)}%` }} />
            </div>
          </section>

          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-md border border-slate-200 p-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t("lager.drawer.salesRate", "Salgshastighet")}</div>
              <div className="text-sm font-semibold text-slate-800 tabular-nums mt-1">{r.hastighet}</div>
            </div>
            <div className="rounded-md border border-slate-200 p-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t("lager.drawer.etaEmpty", "ETA tom")}</div>
              <div className={`text-sm font-semibold mt-1 ${r.kritisk ? "text-rose-600" : "text-slate-800"}`} data-testid="text-eta">{r.eta}</div>
            </div>
            <div className="rounded-md border border-slate-200 p-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t("lager.drawer.refillThreshold", "Påfyll-grense")}</div>
              <div className="text-sm font-semibold text-slate-800 tabular-nums mt-1">
                {data.pafyllGrense} {t("lager.drawer.pieces", "stk")}
              </div>
            </div>
          </div>

          {/* Task #1973 — Synlighet: Ledig nå (sum − reservert) + reservert + in-transit. */}
          {(r.available != null || r.reserved != null || r.inTransit30d != null) && (
            <div className="grid grid-cols-3 gap-3" data-testid="grid-availability-breakdown">
              <div className="rounded-md border border-slate-200 p-3">
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">Ledig nå</div>
                <div className="text-sm font-semibold text-slate-800 tabular-nums mt-1" data-testid="text-drawer-available">
                  {r.available ?? "—"} {t("lager.drawer.pieces", "stk")}
                </div>
              </div>
              <div className="rounded-md border border-slate-200 p-3">
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">Reservert</div>
                <div className="text-sm font-semibold text-slate-800 tabular-nums mt-1" data-testid="text-drawer-reserved">
                  {r.reserved ?? "—"} {t("lager.drawer.pieces", "stk")}
                </div>
              </div>
              <div className="rounded-md border border-slate-200 p-3">
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">I transit ≤30d</div>
                <div className="text-sm font-semibold text-slate-800 tabular-nums mt-1" data-testid="text-drawer-intransit">
                  {r.inTransit30d ?? "—"} {t("lager.drawer.pieces", "stk")}
                </div>
              </div>
            </div>
          )}

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("lager.drawer.historyTitle", "Lager-historikk · 30d")}</div>
            <div className="rounded-md border border-slate-200 p-3 flex items-center gap-3">
              <Sparkline data={data.historikk} color="#E11D48" height={40} />
              <div className="text-[11px] text-slate-500">
                {t("lager.drawer.from", "Fra")} <span className="font-semibold text-slate-800 tabular-nums">{data.historikk[0]} {t("lager.drawer.pieces", "stk")}</span> {t("lager.drawer.to", "til")} <span className="font-semibold text-rose-600 tabular-nums">{r.beholdning} {t("lager.drawer.pieces", "stk")}</span>
                <br /><span className="text-rose-600">{data.historikkDelta}</span>
              </div>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
              {t("lager.drawer.distributionTitle", "Lager-fordeling — {{total}} totalt", { total: totalt })}
            </div>
            {data.fordeling.length === 0 ? (
              <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid="state-fordeling-empty">
                {t("lager.drawer.distributionEmpty", "Ingen registrerte lokasjoner for dette SKU-et.")}
              </div>
            ) : (
              <ul className="space-y-1.5">
                {data.fordeling.map((l, i) => (
                  <li key={i} className="flex items-center gap-3" data-testid={`row-fordeling-${l.lokasjon.toLowerCase()}`}>
                    <div className="w-24 text-[12px] text-slate-700 truncate">{l.lokasjon}</div>
                    <div className="flex-1 h-2 bg-slate-100 rounded">
                      <div className="h-2 rounded bg-blue-600" style={{ width: `${Math.min(l.andel * 1.8, 100)}%` }} />
                    </div>
                    <div className="text-[11px] tabular-nums text-slate-700 w-16 text-right">
                      {l.antall} {t("lager.drawer.pieces", "stk")}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {record && record.sku ? (
            <>
              <ForecastSection sku={record.sku} warehouseId={record.warehouseId ?? null} />
              <StockoutRiskSection sku={record.sku} warehouseId={record.warehouseId ?? null} />
            </>
          ) : null}

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("lager.drawer.proposedPurchase", "Foreslått innkjøp")}</div>
            {data.leverandor ? (
              <div className="rounded-md border border-slate-200 p-3 text-sm space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">{t("lager.drawer.supplier", "Leverandør")}</span>
                  <span className="font-medium text-slate-800">{data.leverandor.navn}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t("lager.drawer.quantity", "Antall")}</span>
                  <span className="font-semibold tabular-nums" data-testid="text-foreslatt-antall">
                    {innkjopAntall} {t("lager.drawer.pieces", "stk")}
                    <span className="ml-1 text-[10px] font-normal text-slate-500">({innkjopKilde})</span>
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t("lager.drawer.leadTime", "Ledetid")}</span>
                  <span className="font-medium text-slate-800">{data.leverandor.ledetid}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t("lager.drawer.estimatedCost", "Estimert kostnad")}</span>
                  <span className="font-semibold tabular-nums">kr {(innkjopAntall * data.leverandor.stykkpris).toLocaleString("nb-NO")}</span>
                </div>
              </div>
            ) : (
              <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid="state-leverandor-empty">
                {t("lager.drawer.supplierEmpty", "Ingen leverandør registrert for dette SKU-et.")}
                {" "}
                <span className="font-semibold tabular-nums" data-testid="text-foreslatt-antall">
                  {innkjopAntall} {t("lager.drawer.pieces", "stk")}
                </span>{" "}
                <span className="text-[10px] text-slate-500">({innkjopKilde})</span>
              </div>
            )}
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("lager.drawer.purchaseHistory", "Innkjøps-historikk")}</div>
            {data.innkjop.length === 0 ? (
              <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid="state-innkjop-empty">
                {t("lager.drawer.purchaseHistoryEmpty", "Ingen registrerte innkjøpsordrer for dette SKU-et.")}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {data.innkjop.map((p, i) => (
                  <li key={i} className="flex items-center justify-between px-3 py-2.5" data-testid={`row-po-${p.kode}`}>
                    <div>
                      <div className="text-sm font-medium text-slate-800 font-mono">{p.kode}</div>
                      <div className="text-[11px] text-slate-500">{p.antall} {t("lager.drawer.pieces", "stk")} · {p.dato}</div>
                    </div>
                    <StatusPill tone={p.status === "neutral" ? "neutral" : p.status}>{p.statusLabel}</StatusPill>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-flytt-lager">
            {t("lager.drawer.moveFromWarehouse", "Flytt fra annet lager")}
          </button>
          <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-bestill-na">
            {t("lager.drawer.orderNow", "+ Bestill nå")}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function LagerDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <LagerDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
