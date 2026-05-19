import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, ACCENTS } from "../../shared/_shell";
import { AdminEmptyState } from "../../shared/_states";
import { ProductThumb } from "../../shared/_thumb";
import { ThresholdEditor } from "./ThresholdEditor";
import type { MatrixResponse } from "./types";
import { buildProduktRecord, type ProduktRecord } from "../ProduktDetaljDrawer";
import i18n from "@/i18n";

const accent = ACCENTS.blue;

type AvailabilityResp = {
  items: Array<{
    sku: string;
    warehouseId: string;
    currentStock: number;
    inTransit30d: number;
    forecast30dP50: number;
    availableIn30d: number;
  }>;
};

// Task #1973 — Matrix-fane: SKU × lager med Reservert / Ledig nå /
// I transit / Tilg. 30d / Terskel kolonner. Klikk på "Ny overføring"
// håndteres av forelder som åpner overlay.
export function MatrixCard({
  matrix,
  onOpenProdukt,
  onNewTransfer,
}: {
  matrix: MatrixResponse;
  onOpenProdukt: (rec: ProduktRecord, slug: string) => void;
  onNewTransfer: () => void;
}) {
  const qc = useQueryClient();
  const availabilityQ = useQuery<AvailabilityResp>({
    queryKey: ["/api/admin/inventory/availability-30d"],
    queryFn: async () => {
      const r = await fetch("/api/admin/inventory/availability-30d", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const availabilityBySku = useMemo(() => {
    const map = new Map<string, { inTransit30d: number; forecast30dP50: number; availableIn30d: number }>();
    for (const it of availabilityQ.data?.items ?? []) {
      const cur = map.get(it.sku) ?? { inTransit30d: 0, forecast30dP50: 0, availableIn30d: 0 };
      map.set(it.sku, {
        inTransit30d: cur.inTransit30d + it.inTransit30d,
        forecast30dP50: cur.forecast30dP50 + it.forecast30dP50,
        availableIn30d: cur.availableIn30d + it.availableIn30d,
      });
    }
    return map;
  }, [availabilityQ.data]);

  const updateThresholdMut = useMutation({
    mutationFn: async ({ sku, lowStockThreshold }: { sku: string; lowStockThreshold: number }) => {
      const r = await fetch(`/api/admin/inventory/${encodeURIComponent(sku)}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lowStockThreshold }),
      });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/by-warehouse"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/alerts"] });
    },
  });

  return (
    <Card
      title="Lager pr. lokasjon"
      subtitle={`${matrix.rows.length} ${i18n.t("adminI18n.matrixCard.skuPaTversAv", "SKU på tvers av")} ${matrix.warehouses.length} ${i18n.t("adminI18n.matrixCard.lokasjonEr", "lokasjon(er)")}`}
      className="col-span-12"
      action={
        <button
          className={`text-sm ${accent.bg} text-white px-3 py-1.5`}
          onClick={onNewTransfer}
          disabled={matrix.warehouses.length < 2}
          data-testid="btn-ny-transfer"
        >{i18n.t("adminI18n.matrixCard.nyOverforing", "+ Ny overføring")}</button>
      }
    >
      {matrix.rows.length === 0 && <AdminEmptyState />}
      <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="matrix-aria-live">
        {i18n.t("adminI18n.matrixCard.lagerMatriseOppdatertPrefix", "Lager-matrise oppdatert:")} {matrix.rows.length} {i18n.t("adminI18n.matrixCard.produkterPaTversAv", "produkter på tvers av")} {matrix.warehouses.length} {i18n.t("adminI18n.matrixCard.lokasjonerEnding", "lokasjoner.")}
      </div>
      {matrix.rows.length > 0 && (
        <div className="overflow-x-auto">
          <table
            className="w-full text-sm"
            role="grid"
            aria-label={`Lager-matrise med ${matrix.rows.length} produkter og ${matrix.warehouses.length} lokasjoner`}
            aria-rowcount={Math.min(matrix.rows.length, 50) + 1}
            aria-colcount={6 + matrix.warehouses.length}
          >
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr role="row">
                <th role="columnheader" className="text-left py-2">SKU</th>
                <th role="columnheader" className="text-left">Produkt</th>
                {matrix.warehouses.map((w) => <th role="columnheader" key={w.id} className="text-right">{w.code}</th>)}
                <th role="columnheader" className="text-right">Sum</th>
                <th role="columnheader" className="text-right" title={i18n.t("adminI18n.matrixCard.tooltipReservert", "Sum reservert på tvers av lagre")}>Reservert</th>
                <th role="columnheader" className="text-right" title={i18n.t("adminI18n.matrixCard.tooltipLedig", "Ledig nå = sum − reservert")}>Ledig</th>
                <th role="columnheader" className="text-right" title={i18n.t("adminI18n.matrixCard.tooltipITransit", "Sum åpne PO-linjer som ennå ikke er mottatt (ETA ≤ 30d)")}>I transit</th>
                <th role="columnheader" className="text-right" title="Tilgjengelig om 30 dager: lager + innkommende (ETA ≤ 30d) − forecast P50 30d">Tilg. 30d</th>
                <th role="columnheader" className="text-right" title="Lagerterskel — varslingsgrense per SKU">Terskel</th>
              </tr>
            </thead>
            <tbody>
              {matrix.rows.slice(0, 50).map((r, rowIdx) => {
                const isBelow = (r.totalStock ?? 0) <= (r.threshold ?? 0);
                const avail = availabilityBySku.get(r.sku);
                const totalReserved = r.perWarehouse.reduce((a, c) => a + (c.reserved ?? 0), 0);
                const totalAvailable = Math.max(0, r.totalStock - totalReserved);
                const totalInTransit = r.perWarehouse.reduce((a, c) => a + (c.inTransit30d ?? 0), 0);
                return (
                  <tr key={r.sku} role="row" aria-rowindex={rowIdx + 2} className="border-b border-slate-50" data-testid={`row-matrix-${r.sku}`}>
                    <td className="py-2 font-mono text-xs">{r.sku}</td>
                    <td className="font-medium text-slate-800">
                      <div className="flex items-center gap-2">
                        <ProductThumb
                          url={r.primaryImageUrl}
                          name={r.productName}
                          fallbackKey={r.sku}
                          testIdPrefix="matrix"
                          testIdSuffix={r.sku}
                          onActivate={() => onOpenProdukt(buildProduktRecord({ id: r.sku, navn: r.productName, sku: r.sku }), r.sku)}
                        />
                        <span>{r.productName}</span>
                      </div>
                    </td>
                    {matrix.warehouses.map((w) => {
                      const cell = r.perWarehouse.find((c) => c.warehouseId === w.id);
                      const cellAvail = cell ? Math.max(0, cell.quantity - cell.reserved) : 0;
                      const cellInTransit = cell?.inTransit30d ?? 0;
                      return (
                        <td
                          key={w.id}
                          className="text-right tabular-nums"
                          data-testid={`cell-${r.sku}-${w.code}`}
                          title={cell ? `Lager ${cell.quantity} · Reservert ${cell.reserved} · Ledig ${cellAvail} · I transit ${cellInTransit}` : "Ingen data"}
                        >
                          {cell?.quantity ?? 0}
                        </td>
                      );
                    })}
                    <td className={`text-right tabular-nums font-medium ${isBelow ? "text-rose-700" : ""}`}>{r.totalStock}</td>
                    <td className="text-right tabular-nums text-slate-600" data-testid={`cell-reserved-${r.sku}`}>{totalReserved}</td>
                    <td className="text-right tabular-nums text-slate-700" data-testid={`cell-available-${r.sku}`}>{totalAvailable}</td>
                    <td className="text-right tabular-nums text-slate-600" data-testid={`cell-intransit-${r.sku}`}>{totalInTransit}</td>
                    <td
                      className={`text-right tabular-nums ${avail && avail.availableIn30d < 0 ? "text-rose-700 font-medium" : "text-slate-700"}`}
                      title={avail ? `Lager: ${r.totalStock} + I transit ≤30d: ${avail.inTransit30d} − Forecast P50: ${avail.forecast30dP50}` : "Ingen forecast"}
                      data-testid={`cell-avail30-${r.sku}`}
                    >
                      {avail ? avail.availableIn30d : "—"}
                    </td>
                    <td className="text-right">
                      <ThresholdEditor
                        sku={r.sku}
                        value={r.threshold ?? 0}
                        onSave={(next) => updateThresholdMut.mutateAsync({ sku: r.sku, lowStockThreshold: next })}
                      />
                    </td>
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
