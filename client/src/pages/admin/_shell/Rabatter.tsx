import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, ACCENTS, useNerveNavSelect } from "./_shell";
import { HubTabs, RABATT_HUB_TABS } from "./HubTabs";
import { RabattSkaperOverlay } from "./RabattSkaper";
import { RabattKodeDetaljDrawerOverlay } from "./RabattKodeDetaljDrawer";
import {
  useDiscountCodes,
  useOrderStats,
  useFronts,
  useDiscountCodesTopByRevenue,
  formatCurrency,
  type DiscountCodeRow,
} from "@/hooks/useAdminApi";
import { AdminEmptyState } from "./_states";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
const nav = nettbutikkNav("rabatt");

type StatusFilter = "all" | "active" | "paused" | "scheduled" | "expired";
type TypeFilter = "all" | DiscountCodeRow["discountType"];

// Task #1966 — Avanserte typer (R-4): tiered/bxgy/bundle_fixed.
const TYPE_LABEL: Record<DiscountCodeRow["discountType"], string> = {
  percentage: "%",
  fixed_amount: "kr",
  free_shipping: "Frakt-fri",
  tiered: "Trapp",
  bxgy: "BxGy",
  bundle_fixed: "Bundle",
};

const TYPE_CHIP: Record<DiscountCodeRow["discountType"], string> = {
  percentage: "bg-blue-50 text-blue-700",
  fixed_amount: "bg-emerald-50 text-emerald-700",
  free_shipping: "bg-cyan-50 text-cyan-700",
  tiered: "bg-violet-50 text-violet-700",
  bxgy: "bg-rose-50 text-rose-700",
  bundle_fixed: "bg-amber-50 text-amber-700",
};

function statusFor(r: DiscountCodeRow): { key: StatusFilter; label: string; tone: string; bg: string } {
  const now = Date.now();
  if (!r.isActive) return { key: "paused", label: "Pauset", tone: "text-amber-700", bg: "bg-amber-50" };
  if (r.expiresAt && new Date(r.expiresAt).getTime() < now) return { key: "expired", label: "Utløpt", tone: "text-slate-500", bg: "bg-slate-100" };
  if (r.startsAt && new Date(r.startsAt).getTime() > now) return { key: "scheduled", label: "Planlagt", tone: "text-blue-700", bg: "bg-blue-50" };
  return { key: "active", label: "Aktiv", tone: "text-emerald-700", bg: "bg-emerald-50" };
}

function formatVerdi(r: DiscountCodeRow): string {
  if (r.discountType === "percentage") return `${r.discountValue} %`;
  if (r.discountType === "fixed_amount") return `kr ${r.discountValue}`;
  if (r.discountType === "free_shipping") return "Frakt gratis";
  // Task #1966 — Avanserte typer.
  if (r.discountType === "tiered") return `${(r.tiers ?? []).length} trinn`;
  if (r.discountType === "bxgy") return `Kjøp ${r.buyQuantity ?? 0} få ${r.getQuantity ?? 0}`;
  if (r.discountType === "bundle_fixed") return `Bundle kr ${Math.floor((r.bundleTotalOre ?? 0) / 100)}`;
  return "—";
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
}

// URL state helpers — Task #1964: filtre i query-string for delbarhet.
function readUrlParam(name: string): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get(name) ?? "";
}
function writeUrlParams(updates: Record<string, string | null>) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(updates)) {
    if (v == null || v === "") params.delete(k);
    else params.set(k, v);
  }
  const qs = params.toString();
  const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  window.history.replaceState(null, "", url);
}

export default function Rabatter() {
  const { t } = useTranslation();
  const [visSkaper, setVisSkaper] = useState(false);
  const [valgtId, setValgtId] = useState<string | null>(null);
  const codesQuery = useDiscountCodes();
  const statsQ = useOrderStats(30);
  const frontsQ = useFronts();
  const fronts = frontsQ.data ?? [];
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  const stats = statsQ.data;
  const queryClient = useQueryClient();

  // Filtre — initialiseres fra URL-query for å bevare delbar state.
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(() => (readUrlParam("status") as StatusFilter) || "all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>(() => (readUrlParam("type") as TypeFilter) || "all");
  const [frontFilter, setFrontFilter] = useState<string>(() => readUrlParam("front"));
  const [search, setSearch] = useState<string>(() => readUrlParam("q"));
  const [dateFrom, setDateFrom] = useState<string>(() => readUrlParam("from"));
  const [dateTo, setDateTo] = useState<string>(() => readUrlParam("to"));

  // Top-10 — vinduet kan justeres (samme query-param hentes også i URL).
  const [topDays, setTopDays] = useState<number>(() => Number(readUrlParam("topDays")) || 30);
  const topQ = useDiscountCodesTopByRevenue(topDays, 10);

  // Synk URL ved endring i filtre.
  useEffect(() => {
    writeUrlParams({
      status: statusFilter === "all" ? null : statusFilter,
      type: typeFilter === "all" ? null : typeFilter,
      front: frontFilter || null,
      q: search.trim() || null,
      from: dateFrom || null,
      to: dateTo || null,
      topDays: topDays === 30 ? null : String(topDays),
    });
  }, [statusFilter, typeFilter, frontFilter, search, dateFrom, dateTo, topDays]);

  // Direkte aktiver/pause-toggle for rabatt-koder rett i tabellraden.
  const toggleMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const res = await fetch(`/api/admin/discount-codes/${id}`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      if (!res.ok) throw new Error("Kunne ikke oppdatere status");
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] }),
  });

  const codes = codesQuery.data ?? [];
  const valgt = codes.find((c) => c.id === valgtId) ?? null;

  const aktiveAntall = useMemo(() => codes.filter((c) => statusFor(c).key === "active").length, [codes]);
  const totalBruk = useMemo(() => codes.reduce((sum, c) => sum + c.usesCount, 0), [codes]);

  // Filtrert liste (klient-side; antallet koder er typisk lavt).
  const filteredCodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromTs = dateFrom ? new Date(dateFrom).getTime() : null;
    const toTs = dateTo ? new Date(dateTo).getTime() + 86400_000 : null;
    return codes.filter((c) => {
      if (statusFilter !== "all" && statusFor(c).key !== statusFilter) return false;
      if (typeFilter !== "all" && c.discountType !== typeFilter) return false;
      if (frontFilter && (c.frontId ?? "") !== frontFilter) return false;
      if (q && !c.code.toLowerCase().includes(q) && !(c.description ?? "").toLowerCase().includes(q)) return false;
      if (fromTs != null) {
        const created = new Date(c.createdAt).getTime();
        if (created < fromTs) return false;
      }
      if (toTs != null) {
        const created = new Date(c.createdAt).getTime();
        if (created >= toTs) return false;
      }
      return true;
    });
  }, [codes, statusFilter, typeFilter, frontFilter, search, dateFrom, dateTo]);

  // CSV-eksport via server: lar brukeren velge "alle" eller siste 365d.
  // Endepunktet streamer rader uten øvre tak.
  const [csvOpen, setCsvOpen] = useState(false);
  const exportCsv = (days: number) => {
    const params = new URLSearchParams();
    params.set("days", String(days));
    window.open(`/api/admin/discount-codes/export-uses-csv?${params.toString()}`, "_blank");
    setCsvOpen(false);
  };

  const resetFilters = () => {
    setStatusFilter("all");
    setTypeFilter("all");
    setFrontFilter("");
    setSearch("");
    setDateFrom("");
    setDateTo("");
  };

  const filtersDirty = statusFilter !== "all" || typeFilter !== "all" || frontFilter !== "" || search !== "" || dateFrom !== "" || dateTo !== "";

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Rabatter & gavekort", "Rabatt-koder"]}
      pageTitle="Rabatt-koder"
      pageSubtitle={"Administrer rabatt-koder, mål konverterings-løft og overvåk misbruk"}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <div className="relative inline-block">
            <button
              className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
              data-testid="btn-export-csv"
              onClick={() => setCsvOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={csvOpen}
            >{t("rabatt.eksporterCsv")} ▾</button>
            {csvOpen && (
              <div className="absolute right-0 mt-1 z-30 bg-white border border-slate-200 rounded-md shadow-lg w-48 py-1" role="menu" data-testid="menu-export-csv">
                <button onClick={() => exportCsv(30)} className="w-full text-left px-3 py-1.5 text-[12px] hover:bg-slate-50" data-testid="btn-export-csv-30">{t("rabatt.csvSiste30d")}</button>
                <button onClick={() => exportCsv(90)} className="w-full text-left px-3 py-1.5 text-[12px] hover:bg-slate-50" data-testid="btn-export-csv-90">{t("rabatt.csvSiste90d")}</button>
                <button onClick={() => exportCsv(365)} className="w-full text-left px-3 py-1.5 text-[12px] hover:bg-slate-50" data-testid="btn-export-csv-365">{t("rabatt.csvSiste365d")}</button>
                <button onClick={() => exportCsv(3650)} className="w-full text-left px-3 py-1.5 text-[12px] hover:bg-slate-50 font-medium" data-testid="btn-export-csv-all">{t("rabatt.csvAlle")}</button>
              </div>
            )}
          </div>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-import-codes">↥ Importer fra fil</button>
          <button onClick={() => setVisSkaper(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-code">+ Ny kode</button>
        </>
      }
    >
      <HubTabs activeId="rabatt" tabs={RABATT_HUB_TABS} />
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Rabatt-koder</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-rabatt-summary">
          {codesQuery.isLoading ? "Henter rabatt-koder …" : t("rabatter.codeslengthKoderAktiveantallAktiveTotalbruk", { codeslength: codes.length, aktiveAntall: aktiveAntall, totalBruk: totalBruk })}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE KODER"          value={String(aktiveAntall)} sub={t("rabatter.avCodesLengthTotalt", { total: codes.length })} delta={codesQuery.isLoading ? "henter…" : "live"} deltaTone="neutral" icon="%" />
        <KpiCard accent={accent} label="ORDRE 30d"             value={stats ? String(stats.totalOrders) : "—"} sub={t("rabatter.basisForMaaling")} delta={stats ? t("rabatter.completedFullfoert", { count: stats.completedOrders }) : t("rabatter.henter")} deltaTone="up" icon="◎" />
        <KpiCard accent={accent} label="OMSETNING 30d"         value={stats ? `${Math.round(stats.totalRevenue / 1000)}k` : "—"} sub="NOK · alle ordre" delta="ref-tall" deltaTone="neutral" icon="$" />
        <KpiCard accent={accent} label={"INNLØSNINGER"}          value={String(totalBruk)} sub={"alle koder · all-time"} delta="rå-tall" deltaTone="neutral" icon="↗" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "STATUS",
            text: codesQuery.isLoading ? "Henter rabatt-koder …" : t("rabatter.aktiveAntallAktiveKoderKlareFor", { aktiveAntall: aktiveAntall }),
            sub: "Bruk «+ Ny kode» for å sette opp en ny kupong.",
            onClick: () => setVisSkaper(true), testId: "ai-rabatt-0" },
          { tone: "mulighet", label: "POTENSIAL",
            text: stats ? `${stats.totalOrders} ordre / 30d kan måles for kampanje-effekt` : "Henter ordre …",
            sub: "Knytt rabatt-bruk til ordre for å fordele AOV-løft per kode.",
            onClick: goto("rapport"), testId: "ai-rabatt-1" },
        ]}
      />

      {/* Top 10 koder etter omsetning — Task #1964 */}
      <Card
        title={t("rabatt.topp10Tittel")}
        subtitle={t("rabatt.topp10Undertittel", { days: topDays })}
        className="col-span-12"
      >
        <div className="flex items-center gap-2 mb-3">
          <label className="text-[11px] tracking-wider text-slate-500 uppercase">{t("rabatt.vindu")}</label>
          <select
            value={topDays}
            onChange={(e) => setTopDays(Number(e.target.value))}
            className="text-[12px] border border-slate-200 rounded-md px-2 py-1 bg-white"
            data-testid="select-top-window"
          >
            <option value={7}>7d</option>
            <option value={30}>30d</option>
            <option value={90}>90d</option>
            <option value={365}>365d</option>
          </select>
        </div>
        {topQ.isLoading && <div className="text-[12px] text-slate-500 py-4" data-testid="text-top-loading">{t("rabatt.henter")}</div>}
        {topQ.isError && <div className="text-[12px] text-rose-600 py-4" data-testid="text-top-error">{t("rabatt.kunneIkkeHenteTopp")}</div>}
        {!topQ.isLoading && !topQ.isError && (topQ.data?.rows.length ?? 0) === 0 && (
          <div className="text-[12px] text-slate-500 py-4" data-testid="text-top-empty">{t("rabatt.ingenInnlosningerEnda")}</div>
        )}
        {!topQ.isLoading && !topQ.isError && (topQ.data?.rows.length ?? 0) > 0 && (
          <table className="w-full text-sm" data-testid="table-top-codes">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">#</th>
                <th className="text-left">{t("rabatt.kode")}</th>
                <th className="text-right">{t("rabatt.innlosninger")}</th>
                <th className="text-right">{t("rabatt.omsetning")}</th>
                <th className="text-right">{t("rabatt.gittRabatt")}</th>
              </tr>
            </thead>
            <tbody>
              {topQ.data!.rows.map((r, i) => (
                <tr key={r.code ?? i} className="border-b border-slate-50 last:border-0" data-testid={`row-top-${r.code ?? i}`}>
                  <td className="py-2 text-slate-400 tabular-nums">{i + 1}</td>
                  <td><button
                    className="font-mono font-semibold text-blue-700 hover:underline"
                    onClick={() => {
                      const found = codes.find((c) => c.code === r.code);
                      if (found) setValgtId(found.id);
                    }}
                    data-testid={`btn-top-open-${r.code}`}
                  >{r.code}</button></td>
                  <td className="text-right tabular-nums">{r.uses}</td>
                  <td className="text-right tabular-nums text-slate-800">{formatCurrency(r.revenueOre)}</td>
                  <td className="text-right tabular-nums text-rose-700">−{formatCurrency(r.discountOre)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card
        title="Rabatt-koder"
        subtitle={codes.length > 0 ? `${filteredCodes.length} av ${codes.length} koder` : "Ingen koder enda"}
        className="col-span-12"
      >
        {/* Filter-bar — Task #1964 */}
        <div className="flex flex-wrap items-end gap-2 mb-4 pb-3 border-b border-slate-100" data-testid="filter-bar">
          <div className="flex flex-col">
            <label className="text-[10px] tracking-wider text-slate-500 uppercase">{t("rabatt.status")}</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="text-[12px] border border-slate-200 rounded-md px-2 py-1 bg-white"
              data-testid="filter-status"
            >
              <option value="all">{t("rabatt.alle")}</option>
              <option value="active">{t("rabatt.aktive")}</option>
              <option value="paused">{t("rabatt.pausede")}</option>
              <option value="scheduled">{t("rabatt.planlagte")}</option>
              <option value="expired">{t("rabatt.utlopte")}</option>
            </select>
          </div>
          <div className="flex flex-col">
            <label className="text-[10px] tracking-wider text-slate-500 uppercase">{t("rabatt.type")}</label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
              className="text-[12px] border border-slate-200 rounded-md px-2 py-1 bg-white"
              data-testid="filter-type"
            >
              <option value="all">{t("rabatt.alle")}</option>
              <option value="percentage">{t("rabatt.typeProsent")}</option>
              <option value="fixed_amount">{t("rabatt.typeKronebeloep")}</option>
              <option value="free_shipping">{t("rabatt.typeFraktgratis")}</option>
            </select>
          </div>
          <div className="flex flex-col">
            <label className="text-[10px] tracking-wider text-slate-500 uppercase">{t("rabatt.front")}</label>
            <select
              value={frontFilter}
              onChange={(e) => setFrontFilter(e.target.value)}
              className="text-[12px] border border-slate-200 rounded-md px-2 py-1 bg-white"
              data-testid="filter-front"
            >
              <option value="">{t("rabatt.alleFronter")}</option>
              {fronts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
          <div className="flex flex-col">
            <label className="text-[10px] tracking-wider text-slate-500 uppercase">{t("rabatt.opprettetFra")}</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="text-[12px] border border-slate-200 rounded-md px-2 py-1 bg-white"
              data-testid="filter-date-from"
            />
          </div>
          <div className="flex flex-col">
            <label className="text-[10px] tracking-wider text-slate-500 uppercase">{t("rabatt.opprettetTil")}</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="text-[12px] border border-slate-200 rounded-md px-2 py-1 bg-white"
              data-testid="filter-date-to"
            />
          </div>
          <div className="flex flex-col flex-1 min-w-[160px]">
            <label className="text-[10px] tracking-wider text-slate-500 uppercase">{t("rabatt.soek")}</label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("rabatt.soekPlaceholder")}
              className="text-[12px] border border-slate-200 rounded-md px-2 py-1 bg-white"
              data-testid="filter-search"
            />
          </div>
          {filtersDirty && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-[12px] text-slate-600 underline px-2 py-1 self-end"
              data-testid="btn-reset-filters"
            >{t("rabatt.nullstillFiltre")}</button>
          )}
        </div>

        {codesQuery.isLoading && (
          <div className="text-[12px] text-slate-500 py-6 text-center" data-testid="text-rabatt-loading">Henter rabatt-koder …</div>
        )}
        {codesQuery.isError && (
          <div className="text-[12px] text-rose-600 py-6 text-center" data-testid="text-rabatt-error">Kunne ikke hente rabatt-koder.</div>
        )}
        {!codesQuery.isLoading && !codesQuery.isError && codes.length === 0 && (
          <AdminEmptyState />
        )}
        {!codesQuery.isLoading && !codesQuery.isError && codes.length > 0 && filteredCodes.length === 0 && (
          <div className="text-[12px] text-slate-500 py-6 text-center" data-testid="text-rabatt-no-match">{t("rabatt.ingenTrefferFiltre")}</div>
        )}
        {!codesQuery.isLoading && !codesQuery.isError && filteredCodes.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Kode</th>
                <th className="text-left">Type</th>
                <th className="text-left">Verdi</th>
                <th className="text-left">Bruk</th>
                <th className="text-left">Gyldig til</th>
                <th className="text-left">Status</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {filteredCodes.map((c) => {
                const status = statusFor(c);
                const usesLabel = c.maxUses != null ? `${c.usesCount} / ${c.maxUses}` : `${c.usesCount}`;
                return (
                  <tr key={c.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60" data-testid={`row-rabatt-${c.id}`}>
                    <td className="py-2.5">
                      <div className="font-mono text-slate-900 font-semibold" data-testid={`text-rabatt-code-${c.id}`}>{c.code}</div>
                      {c.description && <div className="text-[11px] text-slate-500 truncate max-w-xs">{c.description}</div>}
                    </td>
                    <td>
                      <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${TYPE_CHIP[c.discountType]}`}>{TYPE_LABEL[c.discountType]}</span>
                    </td>
                    <td className="tabular-nums text-slate-800">{formatVerdi(c)}</td>
                    <td className="tabular-nums text-slate-700">{usesLabel}</td>
                    <td className="text-[12px] text-slate-600">{formatDate(c.expiresAt)}</td>
                    <td>
                      <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${status.bg} ${status.tone}`} data-testid={`text-rabatt-status-${c.id}`}>{status.label}</span>
                    </td>
                    <td className="text-right">
                      <div className="inline-flex gap-1">
                        <button
                          onClick={(e) => { e.stopPropagation(); toggleMutation.mutate({ id: c.id, isActive: !c.isActive }); }}
                          disabled={toggleMutation.isPending}
                          className={`text-[11px] rounded-md px-2.5 py-1 border disabled:opacity-50 ${c.isActive ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100" : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"}`}
                          data-testid={`btn-rabatt-toggle-${c.id}`}
                          aria-pressed={c.isActive}
                        >{c.isActive ? "Pause" : "Aktiver"}</button>
                        <button
                          onClick={() => setValgtId(c.id)}
                          className="text-[11px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 text-slate-700"
                          data-testid={`btn-rabatt-aapne-${c.id}`}
                        >{"Åpne →"}</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </NerveShell>
    {visSkaper && <RabattSkaperOverlay onClose={() => setVisSkaper(false)} />}
    {valgt && <RabattKodeDetaljDrawerOverlay record={valgt} onClose={() => setValgtId(null)} />}
    </>
  );
}
