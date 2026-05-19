import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "../../shared/_shell";
import { AdminEmptyState } from "../../shared/_states";
import i18n from "@/i18n";

interface MapeRow {
  sku: string;
  samples: number;
  totalForecast: number;
  totalActual: number;
  mape: number;
  bias: number;
}

// Task #1973 — Forecast-treffsikkerhet (MAPE).
// Tar daglig snapshot av forecast vs faktisk salg og rapporterer MAPE pr. SKU.
export function ForecastAccuracyCard() {
  const qc = useQueryClient();
  const [days, setDays] = useState<number>(30);
  const q = useQuery<{ days: number; items: MapeRow[] }>({
    queryKey: ["/api/admin/inventory/forecast-accuracy", days],
    queryFn: async () => {
      const r = await fetch(`/api/admin/inventory/forecast-accuracy?days=${days}`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const snapshotMut = useMutation({
    mutationFn: async () => {
      const r = await fetch("/api/admin/inventory/forecast-accuracy/snapshot", { method: "POST", credentials: "include" });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/forecast-accuracy"] });
    },
  });
  const items = q.data?.items ?? [];
  return (
    <Card
      title="Forecast-treffsikkerhet (MAPE)"
      subtitle={q.data ? `${items.length} SKU(er) med data siste ${q.data.days}d` : "Henter…"}
      className="col-span-12"
      action={
        <div className="flex items-center gap-2 text-xs">
          <select
            className="border border-slate-200 px-2 py-1"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            data-testid="select-mape-days"
          >
            <option value={7}>Siste 7d</option>
            <option value={30}>Siste 30d</option>
            <option value={90}>Siste 90d</option>
          </select>
          <button
            type="button"
            className="border border-slate-200 px-2.5 py-1 hover:bg-slate-50 disabled:opacity-50"
            onClick={() => snapshotMut.mutate()}
            disabled={snapshotMut.isPending}
            data-testid="btn-mape-snapshot"
          >
            {snapshotMut.isPending ? i18n.t("adminI18n.forecastAccuracyCard.tarSnapshot", "Tar snapshot…") : i18n.t("adminI18n.forecastAccuracyCard.snapshotIGar", "Snapshot i går")}
          </button>
        </div>
      }
    >
      {snapshotMut.data && (
        <div className="text-xs text-emerald-700 mb-2" data-testid="text-mape-snapshot-result">
          Lagret {snapshotMut.data.snapshots} snapshot(s) for {snapshotMut.data.date}.
        </div>
      )}
      {snapshotMut.isError && (
        <div className="text-xs text-rose-700 mb-2" data-testid="error-mape-snapshot">Feil: {(snapshotMut.error as Error).message}</div>
      )}
      {q.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-mape-loading">Henter MAPE…</div>}
      {q.data && items.length === 0 && <AdminEmptyState />}
      {items.length > 0 && (
        <table className="w-full text-sm">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">SKU</th>
              <th className="text-right">Samples</th>
              <th className="text-right">Sum forecast</th>
              <th className="text-right">Sum faktisk</th>
              <th className="text-right" title="Bias = forecast − faktisk; positiv = overforecast">Bias</th>
              <th className="text-right" title="Mean Absolute Percentage Error — lavere er bedre">MAPE %</th>
            </tr>
          </thead>
          <tbody>
            {items.slice(0, 100).map((r) => (
              <tr key={r.sku} className="border-b border-slate-50" data-testid={`row-mape-${r.sku}`}>
                <td className="py-2 font-mono text-xs">{r.sku}</td>
                <td className="text-right tabular-nums text-xs">{r.samples}</td>
                <td className="text-right tabular-nums">{r.totalForecast}</td>
                <td className="text-right tabular-nums">{r.totalActual}</td>
                <td className={`text-right tabular-nums ${r.bias > 0 ? "text-amber-700" : r.bias < 0 ? "text-sky-700" : ""}`}>{r.bias > 0 ? `+${r.bias}` : r.bias}</td>
                <td className={`text-right tabular-nums font-medium ${r.mape > 50 ? "text-rose-700" : r.mape > 25 ? "text-amber-700" : "text-emerald-700"}`}>{r.mape.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
