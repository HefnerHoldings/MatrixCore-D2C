import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "../../shared/_shell";
import { AdminEmptyState } from "../../shared/_states";
import i18n from "@/i18n";

// Task #1886 — Lager-historikk med før/etter-snapshots fra `inventory_event`.
interface InventoryEventRow {
  id: string;
  actor: string | null;
  sku: string;
  warehouseId: string | null;
  warehouseCode: string | null;
  warehouseName: string | null;
  delta: number;
  beforeQty: number | null;
  afterQty: number | null;
  beforeVersion: number | null;
  afterVersion: number | null;
  reason: string;
  reference: string | null;
  notes: string | null;
  createdAt: string;
}
interface InventoryEventsResponse {
  events: InventoryEventRow[];
  total: number;
  limit: number;
  offset: number;
}

export function LagerHistorikkCard() {
  const [skuInput, setSkuInput] = useState("");
  const [sku, setSku] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);
  const pageSize = 25;

  const params = new URLSearchParams();
  if (sku) params.set("sku", sku);
  if (from) params.set("from", new Date(from).toISOString());
  if (to) params.set("to", new Date(to).toISOString());
  params.set("limit", String(pageSize));
  params.set("offset", String(page * pageSize));
  const url = `/api/admin/inventory/events?${params.toString()}`;

  const eventsQ = useQuery<InventoryEventsResponse>({
    queryKey: [url],
    queryFn: async () => {
      const r = await fetch(url, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });

  const applyFilters = () => {
    setSku(skuInput.trim());
    setPage(0);
  };
  const resetFilters = () => {
    setSkuInput("");
    setSku("");
    setFrom("");
    setTo("");
    setPage(0);
  };

  const total = eventsQ.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const showingFrom = total === 0 ? 0 : page * pageSize + 1;
  const showingTo = Math.min(total, (page + 1) * pageSize);

  return (
    <Card
      title="Lager-historikk"
      subtitle={
        eventsQ.data
          ? `${total} ${i18n.t("adminI18n.lagerHistorikk.hendelseWord", "hendelse")}${total === 1 ? "" : "r"} — ${i18n.t("adminI18n.lagerHistorikk.forEtterSnapshotsSuffix", "før/etter-snapshots fra inventory_event")}`
          : i18n.t("adminI18n.lagerHistorikk.forEtterSnapshots", "Før/etter-snapshots fra inventory_event")
      }
      className="col-span-12"
    >
      <div className="flex flex-wrap items-end gap-3 mb-3 text-sm">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] tracking-wider text-slate-500 uppercase">SKU</span>
          <input
            type="text"
            className="border border-slate-200 px-2 py-1 text-sm font-mono w-48"
            placeholder={i18n.t("adminI18n.lagerHistorikk.phFiltrerSku", "Filtrer på SKU")}
            value={skuInput}
            onChange={(e) => setSkuInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyFilters(); } }}
            data-testid="input-historikk-sku"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] tracking-wider text-slate-500 uppercase">Fra</span>
          <input
            type="datetime-local"
            className="border border-slate-200 px-2 py-1 text-sm"
            value={from}
            onChange={(e) => { setFrom(e.target.value); setPage(0); }}
            data-testid="input-historikk-from"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] tracking-wider text-slate-500 uppercase">Til</span>
          <input
            type="datetime-local"
            className="border border-slate-200 px-2 py-1 text-sm"
            value={to}
            onChange={(e) => { setTo(e.target.value); setPage(0); }}
            data-testid="input-historikk-to"
          />
        </label>
        <button
          type="button"
          className="text-sm bg-slate-900 text-white px-3 py-1.5 hover:bg-slate-800"
          onClick={applyFilters}
          data-testid="btn-historikk-filter"
        >
          Bruk filter
        </button>
        <button
          type="button"
          className="text-sm border border-slate-200 px-3 py-1.5 hover:bg-slate-50"
          onClick={resetFilters}
          data-testid="btn-historikk-reset"
        >
          Nullstill
        </button>
        <span className="ml-auto text-[11px] text-slate-500" data-testid="text-historikk-count">
          {total === 0 ? "Ingen treff" : `Viser ${showingFrom}–${showingTo} av ${total}`}
        </span>
      </div>

      {eventsQ.isLoading && (
        <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-historikk-loading">Henter historikk…</div>
      )}
      {eventsQ.isError && (
        <div className="text-sm text-rose-700 px-3 py-2" data-testid="state-historikk-error">
          Kunne ikke hente historikk: {(eventsQ.error as Error).message}
        </div>
      )}
      {eventsQ.data && eventsQ.data.events.length === 0 && (
        <AdminEmptyState />
      )}
      {eventsQ.data && eventsQ.data.events.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Tidspunkt</th>
                <th className="text-left">SKU</th>
                <th className="text-left">Lokasjon</th>
                <th className="text-left">{i18n.t("adminI18n.lagerHistorikk.aktor", "Aktør")}</th>
                <th className="text-left">{i18n.t("adminI18n.lagerHistorikk.arsak", "Årsak")}</th>
                <th className="text-right">{i18n.t("adminI18n.lagerHistorikk.for", "Før")}</th>
                <th className="text-right">Δ</th>
                <th className="text-right">Etter</th>
                <th className="text-right" title={i18n.t("adminI18n.lagerHistorikk.versjonTitle", "Optimistic locking version (før → etter)")}>Versjon</th>
                <th className="text-left">Referanse</th>
              </tr>
            </thead>
            <tbody>
              {eventsQ.data.events.map((ev) => (
                <tr key={ev.id} className="border-b border-slate-50" data-testid={`row-historikk-${ev.id}`}>
                  <td className="py-2 text-xs text-slate-600 whitespace-nowrap">
                    {new Date(ev.createdAt).toLocaleString("nb-NO")}
                  </td>
                  <td className="font-mono text-xs">{ev.sku}</td>
                  <td className="text-xs text-slate-600">
                    {ev.warehouseName ?? <span className="text-slate-400 italic">— ingen —</span>}
                    {ev.warehouseCode && <span className="text-slate-400 ml-1">({ev.warehouseCode})</span>}
                  </td>
                  <td className="text-xs text-slate-700">{ev.actor ?? <span className="text-slate-400 italic">—</span>}</td>
                  <td className="text-xs text-slate-700">{ev.reason}</td>
                  <td className="text-right tabular-nums text-xs">
                    {ev.beforeQty ?? <span className="text-slate-400">—</span>}
                  </td>
                  <td className={`text-right tabular-nums text-xs font-medium ${ev.delta < 0 ? "text-rose-700" : ev.delta > 0 ? "text-emerald-700" : "text-slate-500"}`}>
                    {ev.delta > 0 ? `+${ev.delta}` : ev.delta}
                  </td>
                  <td className="text-right tabular-nums text-xs font-medium">
                    {ev.afterQty ?? <span className="text-slate-400">—</span>}
                  </td>
                  <td className="text-right tabular-nums text-[11px] text-slate-500">
                    {ev.beforeVersion ?? "—"} → {ev.afterVersion ?? "—"}
                  </td>
                  <td className="text-xs text-slate-500 font-mono truncate max-w-[180px]" title={ev.reference ?? undefined}>
                    {ev.reference ?? <span className="text-slate-300">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > pageSize && (
        <div className="flex items-center justify-end gap-2 mt-3 text-xs">
          <button
            type="button"
            className="border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-40"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            data-testid="btn-historikk-prev"
          >
            ← Forrige
          </button>
          <span className="text-slate-500 tabular-nums" data-testid="text-historikk-page">
            Side {page + 1} av {totalPages}
          </span>
          <button
            type="button"
            className="border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-40"
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            disabled={page >= totalPages - 1}
            data-testid="btn-historikk-next"
          >
            Neste →
          </button>
        </div>
      )}
    </Card>
  );
}
