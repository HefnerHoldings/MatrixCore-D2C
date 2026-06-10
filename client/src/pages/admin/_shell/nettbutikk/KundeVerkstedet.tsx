import i18n from "@/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS, useNerveNavSelect } from "../shared/_shell";
import { Kunde360DrawerOverlay, KundeRecord } from "../shared/Kunde360Drawer";
import { useOverlayParam } from "../shared/useOverlayParam";
import { ErrorBanner, describeError } from "../shared/_states";
import {
  useCustomerStats,
  useCustomers,
  useOrderStats,
  useFronts,
  useCustomerCohort,
  useCustomerGeoDistribution,
  useSegmentOverlap,
  useCustomerTags,
  useBulkCustomerAction,
  useExportCustomersCsv,
  customerName,
  customerInitials,
  formatCurrency,
  formatRelative,
  type CustomerRow,
  type CustomerFilters,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("kunder");

const RFM_OPTIONS = ["", "champions", "loyal", "at_risk", "lost", "new"];
const SUB_STATUS_OPTIONS = ["", "active", "on-hold", "cancelled", "expired"];
const COUNTRY_OPTIONS = ["", "NO", "SE", "DK", "FI", "DE", "NL"];

// CSV-kolonner — snake_case for å matche backend ALLOWED_COLS-allowlist.
const getCsvColumns = (): { key: string; label: string }[] => [
  { key: "id", label: "ID" },
  { key: "phone", label: "Telefon" },
  { key: "email", label: "E-post" },
  { key: "first_name", label: "Fornavn" },
  { key: "last_name", label: "Etternavn" },
  { key: "city", label: "By" },
  { key: "country_code", label: "Land" },
  { key: "postal_code", label: "Postnr." },
  { key: "total_orders", label: "Antall ordre" },
  { key: "total_revenue", label: i18n.t("adminI18n.kundeVerkstedet.labelTotalOmsetningOre", "Total omsetning (\u00f8re)") },
  { key: "rfm_segment", label: "RFM-segment" },
  { key: "fraud_score", label: "Fraud-score" },
  { key: "is_blocked", label: "Blokkert" },
  { key: "tags", label: "Tags" },
  { key: "health_score", label: "Health-score" },
  { key: "last_nps_score", label: "Siste NPS" },
  { key: "subscription_status", label: "Abo-status" },
  { key: "clv", label: "CLV" },
  { key: "predicted_next_order_at", label: "Forventet neste ordre" },
  { key: "created_at", label: "Opprettet" },
  { key: "first_order_at", label: i18n.t("adminI18n.kundeVerkstedet.labelForsteOrdre", "F\u00f8rste ordre") },
  { key: "last_order_at", label: "Sist ordre" },
];
const CSV_COLUMN_KEYS = ["id","phone","email","first_name","last_name","city","country_code","postal_code","total_orders","total_revenue","rfm_segment","fraud_score","is_blocked","tags","health_score","last_nps_score","subscription_status","clv","predicted_next_order_at","created_at","first_order_at","last_order_at"];

function segmentTone(seg: string | null): "ok" | "warn" | "crit" | "info" | "neutral" {
  const s = (seg || "").toLowerCase();
  if (s.includes("champ") || s === "vip" || s.includes("loyal") || s.includes("lojal")) return "ok";
  if (s.includes("risk") || s.includes("risiko")) return "warn";
  if (s.includes("block")) return "crit";
  if (s === "new" || s === "ny") return "info";
  return "neutral";
}

// Synkroniserer filter <-> URL-query.
function useUrlFilters(): [CustomerFilters, (next: CustomerFilters) => void] {
  const [location, setLocation] = useLocation();
  const filters = useMemo<CustomerFilters>(() => {
    const u = new URLSearchParams(window.location.search);
    return {
      search: u.get("search") || undefined,
      rfmSegment: u.get("rfmSegment") || undefined,
      countryCode: u.get("countryCode") || undefined,
      tag: u.get("tag") || undefined,
      subscriptionStatus: u.get("subscriptionStatus") || undefined,
      frontId: u.get("frontId") || undefined,
      healthMin: u.get("healthMin") ? Number(u.get("healthMin")) : undefined,
      healthMax: u.get("healthMax") ? Number(u.get("healthMax")) : undefined,
      createdFrom: u.get("createdFrom") || undefined,
      createdTo: u.get("createdTo") || undefined,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location]);

  const setFilters = useCallback((next: CustomerFilters) => {
    const u = new URLSearchParams(window.location.search);
    const set = (k: string, v: any) => {
      if (v === undefined || v === null || v === "" || (typeof v === "number" && Number.isNaN(v))) u.delete(k);
      else u.set(k, String(v));
    };
    set("search", next.search);
    set("rfmSegment", next.rfmSegment);
    set("countryCode", next.countryCode);
    set("tag", next.tag);
    set("subscriptionStatus", next.subscriptionStatus);
    set("frontId", next.frontId);
    set("healthMin", next.healthMin);
    set("healthMax", next.healthMax);
    set("createdFrom", next.createdFrom);
    set("createdTo", next.createdTo);
    const qs = u.toString();
    setLocation(window.location.pathname + (qs ? `?${qs}` : ""), { replace: true });
  }, [setLocation]);

  return [filters, setFilters];
}

function KundeFilterBar({
  filters,
  onChange,
  fronts,
  tags,
}: {
  filters: CustomerFilters;
  onChange: (next: CustomerFilters) => void;
  fronts: { id: string; name: string }[];
  tags: string[];
}) {
  const upd = (patch: Partial<CustomerFilters>) => onChange({ ...filters, ...patch });
  return (
    <div className="bg-white border border-slate-200 rounded-md p-3 grid grid-cols-12 gap-2 text-[12px]" data-testid="filter-bar">
      <input
        type="search"
        placeholder={i18n.t("adminI18n.kundeVerkstedet.phSokKunde", "Søk navn, e-post, telefon …")}
        value={filters.search ?? ""}
        onChange={(e) => upd({ search: e.target.value })}
        className="col-span-3 border border-slate-200 rounded px-2 py-1.5"
        data-testid="filter-search"
      />
      <select value={filters.rfmSegment ?? ""} onChange={(e) => upd({ rfmSegment: e.target.value || undefined })} className="col-span-2 border border-slate-200 rounded px-2 py-1.5" data-testid="filter-rfm">
        {RFM_OPTIONS.map((s) => <option key={s} value={s}>{s ? s : "Alle RFM"}</option>)}
      </select>
      <select value={filters.frontId ?? ""} onChange={(e) => upd({ frontId: e.target.value || undefined })} className="col-span-2 border border-slate-200 rounded px-2 py-1.5" data-testid="filter-front">
        <option value="">Alle fronter</option>
        {fronts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
      <select value={filters.countryCode ?? ""} onChange={(e) => upd({ countryCode: e.target.value || undefined })} className="col-span-1 border border-slate-200 rounded px-2 py-1.5" data-testid="filter-country">
        {COUNTRY_OPTIONS.map((c) => <option key={c} value={c}>{c || "Land"}</option>)}
      </select>
      <select value={filters.subscriptionStatus ?? ""} onChange={(e) => upd({ subscriptionStatus: e.target.value || undefined })} className="col-span-2 border border-slate-200 rounded px-2 py-1.5" data-testid="filter-sub">
        {SUB_STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s ? `Abo: ${s}` : "Abo: alle"}</option>)}
      </select>
      <select value={filters.tag ?? ""} onChange={(e) => upd({ tag: e.target.value || undefined })} className="col-span-2 border border-slate-200 rounded px-2 py-1.5" data-testid="filter-tag">
        <option value="">Alle tags</option>
        {tags.map((t) => <option key={t} value={t}>{t}</option>)}
      </select>
      <input type="date" value={filters.createdFrom ?? ""} onChange={(e) => upd({ createdFrom: e.target.value || undefined })} className="col-span-2 border border-slate-200 rounded px-2 py-1.5" data-testid="filter-created-from" />
      <input type="date" value={filters.createdTo ?? ""} onChange={(e) => upd({ createdTo: e.target.value || undefined })} className="col-span-2 border border-slate-200 rounded px-2 py-1.5" data-testid="filter-created-to" />
      <input type="number" placeholder="Health min" value={filters.healthMin ?? ""} onChange={(e) => upd({ healthMin: e.target.value ? Number(e.target.value) : undefined })} className="col-span-1 border border-slate-200 rounded px-2 py-1.5" data-testid="filter-health-min" />
      <input type="number" placeholder="Health maks" value={filters.healthMax ?? ""} onChange={(e) => upd({ healthMax: e.target.value ? Number(e.target.value) : undefined })} className="col-span-1 border border-slate-200 rounded px-2 py-1.5" data-testid="filter-health-max" />
      <button onClick={() => onChange({})} className="col-span-3 text-[12px] text-slate-600 hover:text-slate-900 border border-slate-200 rounded px-2 py-1.5" data-testid="filter-reset">Nullstill filtre</button>
    </div>
  );
}

function BulkActionBar({
  selectedIds,
  onCleared,
  onExport,
}: { selectedIds: string[]; onCleared: () => void; onExport: () => void }) {
  const bulk = useBulkCustomerAction();
  const [tagValue, setTagValue] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  if (selectedIds.length === 0) return null;
  const runTag = (action: "add_tag" | "remove_tag") => {
    if (!tagValue.trim()) return;
    bulk.mutate({ ids: selectedIds, action, tag: tagValue.trim() }, {
      onSuccess: () => { onCleared(); setTagValue(""); },
    });
  };
  const runFlag = (action: "block" | "unblock" | "anonymize") => {
    bulk.mutate({ ids: selectedIds, action }, { onSuccess: () => onCleared() });
  };
  const runTask = () => {
    const title = taskTitle.trim() || i18n.t("adminI18n.kundeVerkstedet.folgOppKunde", "Følg opp kunde");
    bulk.mutate({ ids: selectedIds, action: "create_task", taskTitle: title }, {
      onSuccess: () => { onCleared(); setTaskTitle(""); },
    });
  };
  return (
    <div className="bg-slate-900 text-white rounded-md px-3 py-2 flex items-center gap-3 flex-wrap" data-testid="bulk-action-bar">
      <span className="text-[12px] font-semibold tabular-nums">{selectedIds.length} valgt</span>
      <input value={tagValue} onChange={(e) => setTagValue(e.target.value)} placeholder="tag" className="text-slate-900 px-2 py-1 rounded text-[12px] w-32" data-testid="bulk-tag-input" />
      <button onClick={() => runTag("add_tag")} disabled={!tagValue || bulk.isPending} className="text-[12px] bg-emerald-600 hover:bg-emerald-500 px-2 py-1 rounded disabled:opacity-50" data-testid="btn-bulk-add-tag">Legg til tag</button>
      <button onClick={() => runTag("remove_tag")} disabled={!tagValue || bulk.isPending} className="text-[12px] bg-amber-600 hover:bg-amber-500 px-2 py-1 rounded disabled:opacity-50" data-testid="btn-bulk-remove-tag">Fjern tag</button>
      <button onClick={() => runFlag("block")} disabled={bulk.isPending} className="text-[12px] bg-rose-600 hover:bg-rose-500 px-2 py-1 rounded disabled:opacity-50" data-testid="btn-bulk-block">Blokker</button>
      <button onClick={() => runFlag("unblock")} disabled={bulk.isPending} className="text-[12px] bg-slate-700 hover:bg-slate-600 px-2 py-1 rounded disabled:opacity-50" data-testid="btn-bulk-unblock">Avblokker</button>
      <input value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder="oppgave-tittel" className="text-slate-900 px-2 py-1 rounded text-[12px] w-40" data-testid="bulk-task-input" />
      <button onClick={runTask} disabled={bulk.isPending} className="text-[12px] bg-blue-600 hover:bg-blue-500 px-2 py-1 rounded disabled:opacity-50" data-testid="btn-bulk-create-task">Opprett oppgave</button>
      <button onClick={onExport} className="text-[12px] bg-slate-700 hover:bg-slate-600 px-2 py-1 rounded" data-testid="btn-bulk-export">Eksporter CSV …</button>
      <button onClick={onCleared} className="text-[12px] text-slate-300 hover:text-white ml-auto" data-testid="btn-bulk-clear">{i18n.t("adminI18n.kundeVerkstedet.btnTomValg", "Tøm valg")}</button>
    </div>
  );
}

function ExportCsvModal({
  open,
  onClose,
  filters,
  selectedIds,
}: { open: boolean; onClose: () => void; filters: CustomerFilters; selectedIds: string[] }) {
  const exportMut = useExportCustomersCsv();
  const csvColumns = getCsvColumns();
  const [cols, setCols] = useState<Record<string, boolean>>(() => Object.fromEntries(CSV_COLUMN_KEYS.map((k) => [k, ["id", "phone", "email", "first_name", "last_name", "total_orders", "total_revenue", "rfm_segment"].includes(k)])));
  if (!open) return null;
  const selectedCols = CSV_COLUMN_KEYS.filter((k) => cols[k]);
  const submit = () => {
    if (selectedCols.length === 0) return;
    exportMut.mutate({ columns: selectedCols, filters: selectedIds.length === 0 ? filters : undefined, ids: selectedIds.length > 0 ? selectedIds : undefined }, { onSuccess: onClose });
  };
  return (
    <div className="fixed inset-0 z-50" data-testid="modal-export-csv">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-white rounded-md shadow-2xl w-[480px] max-h-[80vh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200">
          <div className="text-base font-semibold text-slate-900">Eksporter til CSV</div>
          <div className="text-[12px] text-slate-500 mt-0.5">{selectedIds.length > 0 ? `Eksporterer ${selectedIds.length} valgte kunder` : "Eksporterer alle kunder som matcher gjeldende filtre (maks 5 000)"}</div>
        </div>
        <div className="flex-1 overflow-auto px-5 py-3 grid grid-cols-2 gap-1.5">
          {csvColumns.map((c) => (
            <label key={c.key} className="flex items-center gap-2 text-[12px] text-slate-700">
              <input type="checkbox" checked={!!cols[c.key]} onChange={(e) => setCols({ ...cols, [c.key]: e.target.checked })} data-testid={`csv-col-${c.key}`} />
              <span>{c.label}</span>
            </label>
          ))}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50/60">
          <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-100" data-testid="btn-csv-cancel">Avbryt</button>
          <button onClick={submit} disabled={selectedCols.length === 0 || exportMut.isPending} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`} data-testid="btn-csv-export">{exportMut.isPending ? "Eksporterer …" : `Last ned (${selectedCols.length})`}</button>
        </div>
      </div>
    </div>
  );
}

function CohortCard() {
  const q = useCustomerCohort(12);
  return (
    <Card title={i18n.t("adminI18n.kundeVerkstedet.cohortRetensjonTitle", "Cohort-retensjon")} subtitle={i18n.t("adminI18n.kundeVerkstedet.cohortRetensjonSubtitle", "Andel som har handlet igjen pr. måned (siste 12 måneder)")}>
      {q.isLoading && <div className="text-[12px] text-slate-500" data-testid="cohort-loading">Laster cohort …</div>}
      {q.error && <div className="text-[12px] text-rose-600">Kunne ikke hente cohort: {(q.error as Error).message}</div>}
      {q.data && q.data.cohorts.length === 0 && <div className="text-[12px] text-slate-500">{i18n.t("adminI18n.kundeVerkstedet.ingenCohortData", "Ingen cohort-data ennå.")}</div>}
      {q.data && q.data.cohorts.length > 0 && (
        <div className="overflow-auto">
          <table className="text-[11px] min-w-full" data-testid="cohort-table">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-1 pr-3">Cohort</th>
                <th className="text-right pr-3">{i18n.t("adminI18n.kundeVerkstedet.storrelse", "Størrelse")}</th>
                {Array.from({ length: q.data.months }).map((_, i) => <th key={i} className="text-right pr-2">M{i}</th>)}
              </tr>
            </thead>
            <tbody>
              {q.data.cohorts.map((c) => (
                <tr key={c.cohortMonth} className="border-b border-slate-50 last:border-0" data-testid={`cohort-row-${c.cohortMonth}`}>
                  <td className="py-1 pr-3 font-mono text-slate-700">{c.cohortMonth}</td>
                  <td className="text-right pr-3 tabular-nums">{c.cohortSize}</td>
                  {Array.from({ length: q.data.months }).map((_, i) => {
                    // Backend returnerer retention som prosent (én desimal),
                    // nøkkel = month_offset. M0 = 100% (alle aktive i sin
                    // egen cohort-måned).
                    const pct = c.retention?.[String(i)] ?? 0;
                    const intensity = Math.min(100, pct);
                    const bg = pct > 0 ? `rgba(37,99,235,${0.12 + intensity / 250})` : "transparent";
                    return <td key={i} className="text-right pr-2 tabular-nums" style={{ background: bg }}>{pct > 0 ? `${Math.round(pct)}%` : "—"}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function GeoCard({ onSelectCountry }: { onSelectCountry?: (code: string) => void } = {}) {
  const q = useCustomerGeoDistribution();
  return (
    <Card title="Geografisk fordeling" subtitle="Topp land og byer etter omsetning">
      {q.isLoading && <div className="text-[12px] text-slate-500" data-testid="geo-loading">Laster …</div>}
      {q.error && <div className="text-[12px] text-rose-600">Kunne ikke hente geo-data: {(q.error as Error).message}</div>}
      {q.data && (
        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Land</div>
            <ul className="space-y-1.5 text-[12px]" data-testid="geo-countries">
              {q.data.countries.slice(0, 8).map((c) => {
                const max = q.data!.countries[0]?.customers || 1;
                const w = Math.round((c.customers / max) * 100);
                const code = c.country_code || "";
                const clickable = !!code && !!onSelectCountry;
                return (
                  <li
                    key={c.country_code ?? "ukjent"}
                    data-testid={`geo-country-${c.country_code ?? "unknown"}`}
                    onClick={clickable ? () => onSelectCountry!(code) : undefined}
                    className={clickable ? "cursor-pointer hover:bg-slate-50 -mx-1 px-1 rounded" : ""}
                    title={clickable ? i18n.t("adminI18n.kundeVerkstedet.filtrerKunderLand", "Filtrer kunder på dette landet") : undefined}
                  >
                    <div className="flex justify-between"><span>{c.country_code || "Ukjent"}</span><span className="text-slate-500 tabular-nums">{c.customers}</span></div>
                    <div className="h-1.5 bg-slate-100 rounded mt-0.5"><div className={`h-1.5 ${accent.bg} rounded`} style={{ width: `${w}%` }} /></div>
                  </li>
                );
              })}
            </ul>
          </div>
          <div>
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Byer (topp 10)</div>
            <ul className="space-y-1 text-[12px]" data-testid="geo-cities">
              {q.data.cities.slice(0, 10).map((c, i) => (
                <li key={i} className="flex justify-between" data-testid={`geo-city-${i}`}>
                  <span>{c.city || "Ukjent"}</span>
                  <span className="text-slate-500 tabular-nums">{c.customers} · {formatCurrency(c.revenueOre)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Card>
  );
}

function OverlapCard() {
  const q = useSegmentOverlap();
  return (
    <Card title="Segment-overlapp (Jaccard)" subtitle="Topp 12 aktive segmenter — felles medlemmer i %">
      {q.isLoading && <div className="text-[12px] text-slate-500" data-testid="overlap-loading">Laster …</div>}
      {q.error && <div className="text-[12px] text-rose-600">Kunne ikke hente overlapp: {(q.error as Error).message}</div>}
      {q.data && q.data.segments.length === 0 && <div className="text-[12px] text-slate-500">{i18n.t("adminI18n.kundeVerkstedet.ingenSegmenterMedMedlemmer", "Ingen segmenter med medlemmer ennå.")}</div>}
      {q.data && q.data.segments.length > 0 && (
        <div className="overflow-auto">
          <table className="text-[10px] min-w-full" data-testid="overlap-matrix">
            <thead>
              <tr>
                <th className="text-left py-1 pr-2"></th>
                {q.data.segments.map((s) => (
                  <th key={s.id} className="text-center px-1 font-normal text-slate-500" title={s.name}>
                    <div className="truncate w-12">{s.name.slice(0, 6)}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {q.data.segments.map((row, ri) => {
                const matrixRow = q.data!.matrix[ri];
                return (
                  <tr key={row.id} data-testid={`overlap-row-${row.id}`}>
                    <td className="text-right pr-2 text-slate-600 truncate max-w-[120px]" title={row.name}>{row.name}</td>
                    {(matrixRow?.cells ?? []).map((cell, ci) => {
                      const pct = Math.round((cell.jaccard ?? 0) * 100);
                      const isDiag = ri === ci;
                      const bg = isDiag ? "#1e293b" : `rgba(37,99,235,${0.05 + (pct / 100) * 0.55})`;
                      const fg = isDiag || pct > 60 ? "white" : "#0f172a";
                      const label = isDiag ? row.memberCount : (pct > 0 ? `${pct}` : "·");
                      return <td key={ci} className="text-center px-1 py-1 tabular-nums" style={{ background: bg, color: fg }} title={`${cell.shared} felles · J=${(cell.jaccard ?? 0).toFixed(3)}`}>{label}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function KundeVerkstedet() {
  const customerStats = useCustomerStats();
  const orderStats = useOrderStats(30);
  const fronts = useFronts();
  const tagsQ = useCustomerTags();
  const [filters, setFilters] = useUrlFilters();

  const customers = useCustomers({ ...filters, limit: 100 });
  const stats = customerStats.data;
  const oStats = orderStats.data;
  const rows = customers.data || [];

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [exportOpen, setExportOpen] = useState(false);

  // Tøm valg ved filter-endring slik at en bulk-action ikke blir kjørt mot en
  // skjult kunde.
  useEffect(() => { setSelected(new Set()); }, [filters]);

  const toggleRow = (id: string) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const toggleAll = () => {
    setSelected((s) => s.size === rows.length ? new Set() : new Set(rows.map((r) => r.id)));
  };

  const resolveKunde = useCallback((id: string): KundeRecord | null => {
    if (id === "nytt-segment") return { id: "nytt-segment", navn: "Nytt segment", initialer: "++", segment: "Segment-bygger" };
    const r = rows.find((x) => x.id === id);
    if (!r) return null;
    return { id: r.id, navn: customerName(r), initialer: customerInitials(r), segment: r.rfmSegment ?? "—" };
  }, [rows]);
  const [valgtKunde, setValgtKunde] = useOverlayParam<KundeRecord>("kunde", resolveKunde);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  return (
    <>
      <NerveShell
        activeHub="nettbutikk"
        brand="Ditt Produkt"
        productName="MATRIX"
        pageCrumbs={["Kunde-verksted", "Oversikt"]}
        pageTitle="Kunder"
        pageSubtitle={i18n.t("adminI18n.kundeVerkstedet.pageSubtitle", "Filtrer, segmenter og kjør bulk-aksjoner — alt i ett verktøy.")}
        nav={nav}
        accent={accent}
        headerActions={
          <>
            <button onClick={() => setExportOpen(true)} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export">Eksporter CSV</button>
            <button onClick={() => setValgtKunde({ id: "nytt-segment", navn: "Nytt segment", initialer: "++", segment: "Segment-bygger" }, "nytt-segment")} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-segment">Bygg segment</button>
          </>
        }
      >
        {customerStats.isError && <ErrorBanner title="Kunne ikke hente kundestatistikk" detail={describeError(customerStats.error)} onRetry={() => customerStats.refetch()} />}
        {customers.isError && <ErrorBanner title="Kunne ikke hente kunder" detail={describeError(customers.error)} onRetry={() => customers.refetch()} />}

        <div className="grid grid-cols-4 gap-4">
          <KpiCard accent={accent} label="Aktive kunder" value={stats ? stats.total.toLocaleString("nb-NO") : "—"} sub="Totalt i kundebasen" delta={stats ? `VIP+lojale: ${stats.champions + stats.loyal}` : ""} deltaTone="up" icon="◉" onClick={goto("loyal")} testId="kpi-aktive-kunder" />
          <KpiCard accent={accent} label={i18n.t("adminI18n.kundeVerkstedet.kpiRisikoLabel", "Risiko")} value={stats ? String(stats.atRisk) : "—"} sub={i18n.t("adminI18n.kundeVerkstedet.kpiRisikoSub", "Trenger oppfølging")} delta={stats && stats.total ? `${Math.round((stats.atRisk / stats.total) * 100)}%` : ""} deltaTone={stats && stats.atRisk > 0 ? "down" : "neutral"} icon="!" onClick={goto("loyal")} testId="kpi-risiko" />
          <KpiCard accent={accent} label="VIP" value={stats ? String(stats.champions) : "—"} sub="Champions-segment" delta={stats && stats.total ? `${Math.round((stats.champions / stats.total) * 100)}%` : ""} deltaTone="up" icon="★" onClick={goto("loyal")} testId="kpi-vip" />
          <KpiCard accent={accent} label={i18n.t("adminI18n.kundeVerkstedet.kpiAapneOrdreLabel", "Åpne ordre")} value={oStats ? String(oStats.pendingOrders) : "—"} sub={oStats ? `${oStats.completedOrders} ${i18n.t("adminI18n.kundeVerkstedet.fullfortWord", "fullført")}` : i18n.t("adminI18n.kundeVerkstedet.henterEllipsis", "Henter …")} delta={oStats ? formatCurrency(oStats.pendingRevenue) : ""} deltaTone="neutral" icon="▤" onClick={goto("ordre")} testId="kpi-aapne-ordre" />
        </div>

        <KundeFilterBar filters={filters} onChange={setFilters} fronts={fronts.data ?? []} tags={(tagsQ.data ?? []).map((t) => t.tag)} />
        <BulkActionBar selectedIds={Array.from(selected)} onCleared={() => setSelected(new Set())} onExport={() => setExportOpen(true)} />

        <Card title="Kunder" subtitle={`${rows.length} treff${customers.isFetching ? " · oppdaterer …" : ""}`}>
          {customers.isLoading && <div className="text-[12px] text-slate-500 px-3 py-2" data-testid="kunder-loading">Laster …</div>}
          {!customers.isLoading && rows.length === 0 && <div className="text-[12px] text-slate-500 px-3 py-2" data-testid="kunder-empty">Ingen kunder matcher filtrene.</div>}
          {rows.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2 pl-2 w-8"><input type="checkbox" checked={selected.size === rows.length && rows.length > 0} onChange={toggleAll} data-testid="checkbox-all" /></th>
                  <th className="text-left">Kunde</th>
                  <th className="text-left">RFM</th>
                  <th className="text-left">Land</th>
                  <th className="text-right">Ordre</th>
                  <th className="text-right">Omsetning</th>
                  <th className="text-right">Health</th>
                  <th className="text-right">NPS</th>
                  <th className="text-right">Sist</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const navn = customerName(r);
                  const init = customerInitials(r);
                  const open = () => setValgtKunde({ id: r.id, navn, initialer: init, segment: r.rfmSegment ?? "—" }, r.id);
                  const isSel = selected.has(r.id);
                  return (
                    <tr key={r.id} className={`border-b border-slate-50 last:border-0 ${isSel ? "bg-blue-50/40" : "hover:bg-slate-50/60"}`} data-testid={`row-kunde-${r.id}`}>
                      <td className="pl-2"><input type="checkbox" checked={isSel} onChange={() => toggleRow(r.id)} onClick={(e) => e.stopPropagation()} data-testid={`checkbox-${r.id}`} /></td>
                      <td
                        className="py-2 cursor-pointer"
                        onClick={open}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            open();
                          }
                        }}
                      >
                        <div className="flex items-center gap-2">
                          <div className={`w-7 h-7 rounded-full ${accent.bg} text-white text-[10px] grid place-items-center font-semibold`}>{init}</div>
                          <div>
                            <div className="font-medium text-slate-800">{navn}</div>
                            {r.tags && r.tags.length > 0 && (
                              <div className="text-[10px] text-slate-500">{r.tags.slice(0, 3).join(" · ")}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td><StatusPill tone={segmentTone(r.rfmSegment)}>{r.rfmSegment ?? "—"}</StatusPill></td>
                      <td className="text-slate-600 tabular-nums">{r.countryCode ?? "—"}</td>
                      <td className="text-right tabular-nums">{r.totalOrders}</td>
                      <td className="text-right font-semibold tabular-nums">{formatCurrency(r.totalRevenue)}</td>
                      <td className="text-right tabular-nums">{r.healthScore != null ? r.healthScore : "—"}</td>
                      <td className="text-right tabular-nums">{r.lastNpsScore != null ? r.lastNpsScore : "—"}</td>
                      <td className="text-right text-slate-500">{formatRelative(r.lastOrderAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        <div className="grid grid-cols-2 gap-4">
          <GeoCard onSelectCountry={(code) => setFilters((f) => ({ ...f, countryCode: code }))} />
          <OverlapCard />
        </div>

        <CohortCard />
        <div data-testid="container-hub-kunde" className="hidden" aria-hidden="true" />
      </NerveShell>
      {valgtKunde && <Kunde360DrawerOverlay record={valgtKunde} onClose={() => setValgtKunde(null)} />}
      <ExportCsvModal open={exportOpen} onClose={() => setExportOpen(false)} filters={filters} selectedIds={Array.from(selected)} />
    </>
  );
}
