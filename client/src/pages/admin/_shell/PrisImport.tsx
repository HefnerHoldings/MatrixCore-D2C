// Task #450 — Excel-basert bulk-pris-import.
//
// Flyt: last ned eksport (XLSX med SKU + Pris (kr)) → rediger lokalt →
// last opp → preview viser diff (gammel vs ny pris) → bekreft → backend
// oppdaterer product_inventory.price_ore for hver SKU og lager
// historikk-rad i bulk_price_imports.

import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { HubTabs, LAGER_HUB_TABS } from "./HubTabs";
import { AdminEmptyState } from "./_states";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("lager");

interface DiffRow {
  sku: string;
  productName: string | null;
  oldPriceOre: number | null;
  newPriceOre: number | null;
}

interface PreviewResponse {
  id: string;
  rowsTotal: number;
  rowsChanged: number;
  diff: DiffRow[];
}

interface HistoryRow {
  id: string;
  filename: string | null;
  status: string;
  rowsTotal: number;
  rowsChanged: number;
  rowsApplied: number;
  createdBy: string | null;
  appliedAt: string | null;
  createdAt: string;
}

function formatKr(ore: number | null): string {
  if (ore == null) return "—";
  return `${(ore / 100).toFixed(2)} kr`;
}

export default function PrisImport() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const historyQ = useQuery<{ imports: HistoryRow[] }>({
    queryKey: ["/api/admin/inventory/bulk-price/history"],
    queryFn: async () => {
      const r = await fetch("/api/admin/inventory/bulk-price/history", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });

  const previewMut = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      const r = await fetch("/api/admin/inventory/bulk-price/preview", { method: "POST", credentials: "include", body: fd });
      if (!r.ok) throw new Error(await r.text());
      return r.json() as Promise<PreviewResponse>;
    },
    onSuccess: (data) => {
      setPreview(data);
      setError(null);
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/bulk-price/history"] });
    },
    onError: (err: Error) => { setError(err.message); setPreview(null); },
  });

  const applyMut = useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch("/api/admin/inventory/bulk-price/apply", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!r.ok) throw new Error(await r.text());
      return r.json() as Promise<{ ok: true; applied: number }>;
    },
    onSuccess: () => {
      setPreview(null);
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/bulk-price/history"] });
    },
    onError: (err: Error) => setError(err.message),
  });

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) previewMut.mutate(f);
    if (fileRef.current) fileRef.current.value = "";
  };

  const history = historyQ.data?.imports ?? [];
  const lastApplied = history.find((h) => h.status === "applied");

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Lager", "Pris-import"]}
      pageTitle={t("inventory.priceImport.title")}
      pageSubtitle={t("inventory.priceImport.subtitle")}
      nav={nav}
      accent={accent}
      headerActions={
        <a
          className="text-sm border border-slate-200 px-3 py-1.5 hover:bg-slate-50"
          href="/api/admin/inventory/bulk-price/export"
          data-testid="link-eksport"
        >↧ Last ned mal (XLSX)</a>
      }
    >
      <HubTabs activeId="pris-import" tabs={LAGER_HUB_TABS} />
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="HISTORIKK" value={String(history.length)} sub={t("prisImport:alleImporter")} delta="" deltaTone="neutral" icon="≡" />
        <KpiCard
          accent={accent}
          label="SISTE AKTIVERT"
          value={lastApplied ? String(lastApplied.rowsApplied) : "—"}
          sub={lastApplied?.appliedAt ? new Date(lastApplied.appliedAt).toLocaleString("nb-NO") : "ingen"}
          delta=""
          deltaTone="up"
          icon="✓"
        />
        <KpiCard accent={accent} label={t("prisImport:previewNaa")} value={preview ? String(preview.rowsChanged) : "—"} sub={preview ? t("prisImport:avPreviewRowsTotalRader", { total: preview.rowsTotal }) : t("prisImport:ingenAktiv")} delta="" deltaTone="neutral" icon="◔" />
        <KpiCard accent={accent} label="STATUS" value={previewMut.isPending ? "Leser..." : applyMut.isPending ? "Aktiverer..." : preview ? "Klar" : "Inaktiv"} sub="bulk-pris-flyt" delta="" deltaTone="neutral" icon="◉" />
      </div>

      <Card title="1. Last opp Excel-fil" subtitle="Forventet kolonner: SKU + 'Pris (kr)'" className="col-span-12">
        <div className="space-y-3">
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={onFileChange}
            disabled={previewMut.isPending}
            data-testid="input-file-upload"
            className="block text-sm"
          />
          {error && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2" data-testid="text-import-feil">{error}</div>}
          {previewMut.isPending && <div className="text-sm text-slate-500" data-testid="state-import-loading">Leser fil...</div>}
        </div>
      </Card>

      {preview && (
        <Card
          title="2. Diff-preview"
          subtitle={`${preview.rowsChanged} av ${preview.rowsTotal} rader endres`}
          className="col-span-12"
          action={
            <div className="flex gap-2">
              <button
                className="text-sm border border-slate-200 px-3 py-1.5 hover:bg-slate-50"
                onClick={() => setPreview(null)}
                data-testid="btn-forkast-preview"
              >Forkast</button>
              <button
                className={`text-sm ${accent.bg} text-white px-4 py-1.5`}
                onClick={() => applyMut.mutate(preview.id)}
                disabled={applyMut.isPending || preview.diff.length === 0}
                data-testid="btn-aktiver-priser"
              >{applyMut.isPending ? "Aktiverer..." : "Aktiver priser"}</button>
            </div>
          }
        >
          {preview.diff.length === 0 && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-preview-no-changes">Ingen endringer detektert.</div>}
          {preview.diff.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">SKU</th>
                  <th className="text-left">Produkt</th>
                  <th className="text-right">Gammel pris</th>
                  <th className="text-right">Ny pris</th>
                  <th className="text-right">Endring</th>
                </tr>
              </thead>
              <tbody>
                {preview.diff.map((d) => {
                  const delta = (d.newPriceOre ?? 0) - (d.oldPriceOre ?? 0);
                  const tone = delta > 0 ? "text-emerald-700" : delta < 0 ? "text-rose-700" : "text-slate-500";
                  return (
                    <tr key={d.sku} className="border-b border-slate-50" data-testid={`row-diff-${d.sku}`}>
                      <td className="py-2 font-mono text-xs">{d.sku}</td>
                      <td>{d.productName ?? <span className="text-slate-400">— ukjent SKU —</span>}</td>
                      <td className="text-right tabular-nums text-slate-500">{formatKr(d.oldPriceOre)}</td>
                      <td className="text-right tabular-nums font-medium">{formatKr(d.newPriceOre)}</td>
                      <td className={`text-right tabular-nums ${tone}`}>{delta >= 0 ? "+" : ""}{(delta / 100).toFixed(2)} kr</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      )}

      <Card title="Tidligere importer" subtitle={history.length ? t("prisImport:historyLengthHistoriskeKjoeringer", { count: history.length }) : t("prisImport:ingenHistorikk")} className="col-span-12">
        {historyQ.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-history-loading">Henter…</div>}
        {!historyQ.isLoading && history.length === 0 && (
          <AdminEmptyState />
        )}
        {history.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Tidspunkt</th>
                <th className="text-left">Fil</th>
                <th className="text-left">Status</th>
                <th className="text-right">Endret</th>
                <th className="text-right">Aktivert</th>
                <th className="text-left">Av</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id} className="border-b border-slate-50" data-testid={`row-history-${h.id}`}>
                  <td className="py-2 text-xs text-slate-500">{new Date(h.createdAt).toLocaleString("nb-NO")}</td>
                  <td className="font-mono text-xs">{h.filename ?? "—"}</td>
                  <td className="text-xs">{h.status === "applied" ? "Aktivert" : h.status === "preview" ? "Preview" : "Kansellert"}</td>
                  <td className="text-right tabular-nums">{h.rowsChanged}</td>
                  <td className="text-right tabular-nums">{h.rowsApplied}</td>
                  <td className="text-xs text-slate-500">{h.createdBy ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </NerveShell>
  );
}
