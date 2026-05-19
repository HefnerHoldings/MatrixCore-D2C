import { useState } from "react";
import { ACCENTS } from "../../shared/_shell";
import type { WarehouseRow } from "./types";
import i18n from "@/i18n";

interface TransferLine { sku: string; quantity: number }

export function NyTransferOverlay({
  warehouses,
  onClose,
  onCreated,
}: {
  warehouses: WarehouseRow[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [fromId, setFromId] = useState(warehouses[0]?.id ?? "");
  const [toId, setToId] = useState(warehouses[1]?.id ?? warehouses[0]?.id ?? "");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<TransferLine[]>([{ sku: "", quantity: 1 }]);
  const [error, setError] = useState<string | null>(null);
  const accent = ACCENTS.blue;
  const submit = async () => {
    setError(null);
    if (fromId === toId) { setError(i18n.t("adminI18n.nyTransferOverlay.fraOgTilUlike", "Fra og til må være ulike")); return; }
    const cleanLines = lines.filter((l) => l.sku.trim() && l.quantity > 0);
    if (cleanLines.length === 0) { setError("Minst én linje kreves"); return; }
    try {
      const r = await fetch("/api/admin/inventory/transfers", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fromWarehouseId: fromId, toWarehouseId: toId, notes: notes || null, items: cleanLines }),
      });
      if (!r.ok) throw new Error(await r.text());
      onCreated();
      onClose();
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  };
  return (
    <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-start justify-center pt-12 overflow-auto" data-testid="overlay-ny-transfer">
      <div className="bg-white border border-slate-200 w-full max-w-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="text-lg font-semibold">{i18n.t("adminI18n.nyTransferOverlay.nyLagerOverforing", "Ny lager-overføring")}</div>
          <button className="text-slate-400 hover:text-slate-700" onClick={onClose} data-testid="btn-lukk-transfer">×</button>
        </div>
        {error && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2">{error}</div>}
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">Fra</div>
            <select className="w-full border border-slate-200 px-2 py-1.5" value={fromId} onChange={(e) => setFromId(e.target.value)} data-testid="select-from">
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">Til</div>
            <select className="w-full border border-slate-200 px-2 py-1.5" value={toId} onChange={(e) => setToId(e.target.value)} data-testid="select-to">
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </label>
        </div>
        <div>
          <div className="text-sm text-slate-700 font-medium mb-2">Linjer</div>
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase"><tr><th className="text-left">SKU</th><th className="text-right">Antall</th><th /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} className="border-b border-slate-50">
                  <td><input className="w-full border border-slate-200 px-2 py-1" value={l.sku} onChange={(e) => setLines((arr) => arr.map((x, j) => j === i ? { ...x, sku: e.target.value } : x))} data-testid={`input-tr-sku-${i}`} /></td>
                  <td><input type="number" min={1} className="w-20 text-right border border-slate-200 px-2 py-1" value={l.quantity} onChange={(e) => setLines((arr) => arr.map((x, j) => j === i ? { ...x, quantity: Number(e.target.value) || 0 } : x))} data-testid={`input-tr-qty-${i}`} /></td>
                  <td className="text-right"><button className="text-rose-600 text-xs" onClick={() => setLines((arr) => arr.filter((_, j) => j !== i))} data-testid={`btn-fjern-tr-${i}`}>Fjern</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="text-xs text-blue-600 mt-2" onClick={() => setLines((arr) => [...arr, { sku: "", quantity: 1 }])} data-testid="btn-legg-til-tr-linje">+ Legg til linje</button>
        </div>
        <label className="block text-sm">
          <div className="text-slate-500 mb-1">Notater</div>
          <textarea className="w-full border border-slate-200 px-2 py-1.5" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="textarea-tr-notes" />
        </label>
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
          <button className="text-sm border border-slate-200 px-4 py-1.5 hover:bg-slate-50" onClick={onClose} data-testid="btn-avbryt-transfer">{"Avbryt"}</button>
          <button className={`text-sm ${accent.bg} text-white px-4 py-1.5`} onClick={submit} data-testid="btn-opprett-transfer">{i18n.t("adminI18n.nyTransferOverlay.opprettOverforing", "Opprett overføring")}</button>
        </div>
      </div>
    </div>
  );
}
