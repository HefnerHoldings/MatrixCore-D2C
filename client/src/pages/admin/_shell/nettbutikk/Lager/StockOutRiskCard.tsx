import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, StatusPill } from "../../shared/_shell";
import { AdminEmptyState } from "../../shared/_states";
import i18n from "@/i18n";

interface RiskItem {
  sku: string;
  warehouseId: string;
  warehouseName: string;
  currentStock: number;
  reserved: number;
  availableNow: number;
  inTransitInHorizon: number;
  forecastP50InHorizon: number;
  netInHorizon: number;
  daysUntilStockOut: number | null;
  stockOutProbability: number;
  risk: "kritisk" | "hoy" | "moderat" | "ok";
}

const HORIZONS = [7, 30, 60] as const;
const THRESHOLDS = [0.3, 0.5, 0.7, 0.85] as const;

function tone(r: RiskItem["risk"]): "ok" | "warn" | "crit" | "neutral" {
  if (r === "kritisk") return "crit";
  if (r === "hoy") return "warn";
  if (r === "moderat") return "warn";
  return "neutral";
}
function label(r: RiskItem["risk"]): string {
  if (r === "kritisk") return "Kritisk";
  if (r === "hoy") return i18n.t("adminI18n.stockOutRiskCard.hoy", "Høy");
  if (r === "moderat") return "Moderat";
  return "OK";
}

// Task #1973 — Stock-out-risk dashboard.
// Bruker forecast L-2 + in-transit L-4 og en Poisson-normal-approks
// for å regne sannsynlighet for tomt-på-lager innen valgt horisont
// (7/30/60d). Admin justerer terskel (P > X) for hva som vises.
export function StockOutRiskCard() {
  const [days, setDays] = useState<number>(30);
  const [threshold, setThreshold] = useState<number>(0.5);
  const q = useQuery<{ horizonDays: number; threshold: number; items: RiskItem[] }>({
    queryKey: ["/api/admin/inventory/stock-out-risk", days, threshold],
    queryFn: async () => {
      const r = await fetch(`/api/admin/inventory/stock-out-risk?days=${days}&threshold=${threshold}`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const items = q.data?.items ?? [];
  return (
    <Card
      title={i18n.t("adminI18n.stockOutRiskCard.title", "Tomt-på-lager-risiko")}
      subtitle={q.data ? `${items.length} (sku × lager) med P(tomt) ≥ ${Math.round(q.data.threshold * 100)} % innen ${q.data.horizonDays} dager` : "Henter…"}
      className="col-span-12"
      action={
        <div className="flex items-center gap-3 text-xs">
          <div className="flex items-center gap-1" data-testid="stockout-horizon-switch">
            <span className="text-slate-500 mr-1">Horisont:</span>
            {HORIZONS.map((h) => (
              <button
                key={h}
                type="button"
                className={`px-2 py-1 border ${days === h ? "bg-slate-900 text-white border-slate-900" : "border-slate-200 hover:bg-slate-50"}`}
                onClick={() => setDays(h)}
                data-testid={`btn-stockout-horizon-${h}`}
              >{h}d</button>
            ))}
          </div>
          <div className="flex items-center gap-1" data-testid="stockout-threshold-switch">
            <span className="text-slate-500 mr-1">Terskel:</span>
            {THRESHOLDS.map((t) => (
              <button
                key={t}
                type="button"
                className={`px-2 py-1 border ${threshold === t ? "bg-slate-900 text-white border-slate-900" : "border-slate-200 hover:bg-slate-50"}`}
                onClick={() => setThreshold(t)}
                data-testid={`btn-stockout-threshold-${Math.round(t * 100)}`}
              >{Math.round(t * 100)}%</button>
            ))}
          </div>
        </div>
      }
    >
      {q.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-stockout-loading">Henter risiko…</div>}
      {q.isError && <div className="text-sm text-rose-700 px-3 py-2" data-testid="state-stockout-error">Feil: {(q.error as Error).message}</div>}
      {q.data && items.length === 0 && <AdminEmptyState />}
      {items.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">SKU</th>
                <th className="text-left">Lager</th>
                <th className="text-right">{i18n.t("adminI18n.stockOutRiskCard.ledigNa", "Ledig nå")}</th>
                <th className="text-right">I transit</th>
                <th className="text-right">Forecast P50</th>
                <th className="text-right" title="P(demand > supply) i horisonten — normal-approks av Poisson(λ=forecast)">P(tomt)</th>
                <th className="text-right" title="Estimat ut fra kumulativ daglig P50">Dager til tomt</th>
                <th className="text-left">Risiko</th>
              </tr>
            </thead>
            <tbody>
              {items.slice(0, 100).map((it) => (
                <tr key={`${it.sku}::${it.warehouseId}`} className="border-b border-slate-50" data-testid={`row-stockout-${it.sku}-${it.warehouseId}`}>
                  <td className="py-2 font-mono text-xs">{it.sku}</td>
                  <td className="text-xs text-slate-700">{it.warehouseName}</td>
                  <td className="text-right tabular-nums">{it.availableNow}</td>
                  <td className="text-right tabular-nums">{it.inTransitInHorizon}</td>
                  <td className="text-right tabular-nums">{it.forecastP50InHorizon}</td>
                  <td
                    className={`text-right tabular-nums ${it.stockOutProbability >= 0.85 ? "text-rose-700 font-medium" : it.stockOutProbability >= 0.65 ? "text-amber-700 font-medium" : ""}`}
                    data-testid={`cell-stockout-prob-${it.sku}-${it.warehouseId}`}
                  >
                    {Math.round(it.stockOutProbability * 100)} %
                  </td>
                  <td className="text-right tabular-nums">{it.daysUntilStockOut ?? "—"}</td>
                  <td><StatusPill tone={tone(it.risk)}>{label(it.risk)}</StatusPill></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
