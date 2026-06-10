// Task #450 — Innkjøps-ordrer mot leverandør.
//
// Viser PO-liste, lar deg opprette nye PO med flere linjer, sende dem
// (status: sent), motta varer (delvis eller fullt — som oppdaterer lager
// via /receipts) og laste ned PDF.

import { useCallback, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "../shared/_shell";
import { HubTabs, LAGER_HUB_TABS } from "../shared/HubTabs";
import { AdminEmptyState } from "../shared/_states";
import { ProductThumb } from "../shared/_thumb";
import { ProduktDetaljDrawerOverlay, ProduktRecord, buildProduktRecord } from "./ProduktDetaljDrawer";
import { useOverlayParam } from "../shared/useOverlayParam";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("lager");

interface POLine {
  id: string;
  sku: string;
  productName: string;
  quantity: number;
  receivedQuantity: number;
  unitPriceOre: number;
  /** Task #1561 — primær-bilde-URL for produktet (null hvis ingen). */
  primaryImageUrl?: string | null;
}

interface POReceipt {
  id: string;
  receivedAt: string;
  receivedBy: string | null;
  notes: string | null;
  lines: Array<{ lineId: string; sku: string; quantity: number }>;
}

interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierName: string;
  supplierEmail: string | null;
  status: string;
  expectedDelivery: string | null;
  totalOre: number;
  currency: string;
  notes: string | null;
  warehouseId: string | null;
  frontId: string | null;
  frontName: string | null;
  createdAt: string;
  lines: POLine[];
  receipts: POReceipt[];
}

interface Warehouse {
  id: string;
  code: string;
  name: string;
}

function statusTone(s: string): "ok" | "warn" | "crit" | "neutral" | "info" {
  if (s === "received") return "ok";
  if (s === "partially_received") return "info";
  if (s === "sent") return "warn";
  if (s === "cancelled") return "crit";
  return "neutral";
}

function statusLabel(s: string): string {
  switch (s) {
    case "draft": return "Utkast";
    case "sent": return "Sendt";
    case "partially_received": return "Delvis mottatt";
    case "received": return "Mottatt";
    case "cancelled": return "Kansellert";
    default: return s;
  }
}

function formatKr(ore: number): string {
  return `${(ore / 100).toFixed(2)} kr`;
}

interface NewLine {
  sku: string;
  productName: string;
  quantity: number;
  unitPriceOre: number;
}

// Task #1972 — leverandør, transport-modus, ETD/ETA, Incoterm og toll-grunnlag.
interface SupplierLite {
  id: string;
  name: string;
  country: string | null;
  defaultTransportModes: string[] | null;
  leadTimeMinDays: number | null;
  leadTimeMaxDays: number | null;
  currency: string | null;
  incoterm: string | null;
}
type TransportMode = "air_express" | "air_freight" | "sea_freight" | "truck_eu";
const TRANSPORT_LABELS: Record<TransportMode, string> = {
  air_express: "Fly express (3 dg)",
  air_freight: "Fly frakt (7 dg)",
  sea_freight: "Båt (35 dg)",
  truck_eu: "Lastebil EU (10 dg)",
};

function NyPOSkjema({ warehouses, onClose, onCreated }: { warehouses: Warehouse[]; onClose: () => void; onCreated: () => void }) {
  const [supplierId, setSupplierId] = useState<string>("");
  const [supplierName, setSupplierName] = useState("");
  const [supplierEmail, setSupplierEmail] = useState("");
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
  const [expectedDelivery, setExpectedDelivery] = useState("");
  const [needByDays, setNeedByDays] = useState<number>(30);
  const [transportMode, setTransportMode] = useState<TransportMode | "">("");
  const [etd, setEtd] = useState("");
  const [eta, setEta] = useState("");
  const [incoterm, setIncoterm] = useState("");
  const [customsValueOre, setCustomsValueOre] = useState<number>(0);
  const [customsCurrency, setCustomsCurrency] = useState("NOK");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<NewLine[]>([{ sku: "", productName: "", quantity: 1, unitPriceOre: 0 }]);
  const [error, setError] = useState<string | null>(null);

  const suppliersQ = useQuery<{ suppliers: SupplierLite[] }>({
    queryKey: ["/api/admin/suppliers"],
    queryFn: async () => {
      const r = await fetch("/api/admin/suppliers", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const suppliers = suppliersQ.data?.suppliers ?? [];

  // Forslag-hint basert på need-by + valgt leverandørs default-modi.
  const suggestQ = useQuery<{ mode: TransportMode; reason: string }>({
    queryKey: ["/api/admin/purchase-orders/suggest-transport", supplierId, needByDays],
    queryFn: async () => {
      const params = new URLSearchParams({ needByDays: String(needByDays) });
      if (supplierId) params.set("supplierId", supplierId);
      const r = await fetch(`/api/admin/purchase-orders/suggest-transport?${params}`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
    enabled: needByDays > 0,
  });

  const total = lines.reduce((s, l) => s + l.quantity * l.unitPriceOre, 0);

  const onPickSupplier = (id: string) => {
    setSupplierId(id);
    const s = suppliers.find((x) => x.id === id);
    if (s) {
      setSupplierName(s.name);
      if (s.incoterm && !incoterm) setIncoterm(s.incoterm);
      if (s.currency && customsCurrency === "NOK") setCustomsCurrency(s.currency);
    }
  };

  const submit = async () => {
    setError(null);
    if (!supplierName.trim()) { setError("Leverandør-navn kreves"); return; }
    const cleanLines = lines.filter((l) => l.sku.trim() && l.productName.trim() && l.quantity > 0);
    if (cleanLines.length === 0) { setError("Minst én linje kreves"); return; }
    try {
      const res = await fetch("/api/admin/purchase-orders", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplierId: supplierId || null,
          supplierName,
          supplierEmail: supplierEmail || null,
          warehouseId: warehouseId || null,
          expectedDelivery: expectedDelivery || null,
          transportMode: transportMode || null,
          etd: etd || null,
          eta: eta || null,
          incoterm: incoterm || null,
          customsValueOre: customsValueOre || null,
          customsCurrency: customsValueOre > 0 ? customsCurrency : null,
          notes: notes || null,
          lines: cleanLines,
        }),
      });
      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || `${res.status}`);
      }
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-start justify-center pt-12 overflow-auto" data-testid="overlay-ny-po">
      <div className="bg-white border border-slate-200 w-full max-w-3xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="text-lg font-semibold">{"Ny innkjøpsordre"}</div>
          <button className="text-slate-400 hover:text-slate-700" onClick={onClose} data-testid="btn-lukk-ny-po">×</button>
        </div>
        {error && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2" data-testid="text-feil-ny-po">{error}</div>}
        <div className="grid grid-cols-2 gap-3">
          {suppliers.length > 0 && (
            <label className="block text-sm col-span-2">
              <div className="text-slate-500 mb-1">Leverandør (fra register)</div>
              <select className="w-full border border-slate-200 px-2 py-1.5" value={supplierId} onChange={(e) => onPickSupplier(e.target.value)} data-testid="select-supplier">
                <option value="">— velg eller fyll ut manuelt —</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}{s.country ? ` (${s.country})` : ""}{s.leadTimeMinDays && s.leadTimeMaxDays ? ` · ${s.leadTimeMinDays}–${s.leadTimeMaxDays} dg` : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">{"Leverandør-navn *"}</div>
            <input className="w-full border border-slate-200 px-2 py-1.5" value={supplierName} onChange={(e) => setSupplierName(e.target.value)} data-testid="input-supplier-name" />
          </label>
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">E-post</div>
            <input type="email" className="w-full border border-slate-200 px-2 py-1.5" value={supplierEmail} onChange={(e) => setSupplierEmail(e.target.value)} data-testid="input-supplier-email" />
          </label>
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">Mottakslokasjon</div>
            <select className="w-full border border-slate-200 px-2 py-1.5" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} data-testid="select-warehouse">
              <option value="">— ingen —</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">Forventet levering</div>
            <input type="date" className="w-full border border-slate-200 px-2 py-1.5" value={expectedDelivery} onChange={(e) => setExpectedDelivery(e.target.value)} data-testid="input-expected" />
          </label>
        </div>

        {/* Task #1972 — transport-strategi */}
        <div className="border border-slate-100 bg-slate-50/50 p-3 rounded space-y-2">
          <div className="text-xs font-semibold text-slate-700 uppercase tracking-wider">Transport & toll</div>
          <div className="grid grid-cols-3 gap-3">
            <label className="block text-sm">
              <div className="text-slate-500 mb-1">Behov om (dager)</div>
              <input type="number" min={1} className="w-full border border-slate-200 px-2 py-1.5" value={needByDays} onChange={(e) => setNeedByDays(Math.max(1, Number(e.target.value) || 1))} data-testid="input-need-by-days" />
            </label>
            <label className="block text-sm col-span-2">
              <div className="text-slate-500 mb-1">
                Transport-modus
                {suggestQ.data && (
                  <button
                    type="button"
                    className="ml-2 text-[11px] text-blue-600 hover:underline"
                    onClick={() => setTransportMode(suggestQ.data!.mode)}
                    data-testid="btn-bruk-foreslatt-transport"
                  >Foreslått: {TRANSPORT_LABELS[suggestQ.data.mode]} ({suggestQ.data.reason})</button>
                )}
              </div>
              <select className="w-full border border-slate-200 px-2 py-1.5" value={transportMode} onChange={(e) => setTransportMode(e.target.value as TransportMode | "")} data-testid="select-transport-mode">
                <option value="">— ikke spesifisert —</option>
                {(Object.keys(TRANSPORT_LABELS) as TransportMode[]).map((m) => (
                  <option key={m} value={m}>{TRANSPORT_LABELS[m]}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <div className="text-slate-500 mb-1">ETD</div>
              <input type="date" className="w-full border border-slate-200 px-2 py-1.5" value={etd} onChange={(e) => setEtd(e.target.value)} data-testid="input-etd" />
            </label>
            <label className="block text-sm">
              <div className="text-slate-500 mb-1">ETA</div>
              <input type="date" className="w-full border border-slate-200 px-2 py-1.5" value={eta} onChange={(e) => setEta(e.target.value)} data-testid="input-eta" />
            </label>
            <label className="block text-sm">
              <div className="text-slate-500 mb-1">Incoterm</div>
              <input className="w-full border border-slate-200 px-2 py-1.5" placeholder="DDP, EXW, FOB…" value={incoterm} onChange={(e) => setIncoterm(e.target.value.toUpperCase())} data-testid="input-incoterm" />
            </label>
            <label className="block text-sm">
              <div className="text-slate-500 mb-1">Toll-grunnlag (kr)</div>
              <input type="number" min={0} step="0.01" className="w-full border border-slate-200 px-2 py-1.5" value={(customsValueOre / 100).toFixed(2)} onChange={(e) => setCustomsValueOre(Math.round(Number(e.target.value) * 100) || 0)} data-testid="input-customs-value" />
            </label>
            <label className="block text-sm">
              <div className="text-slate-500 mb-1">Valuta</div>
              <input className="w-full border border-slate-200 px-2 py-1.5" value={customsCurrency} onChange={(e) => setCustomsCurrency(e.target.value.toUpperCase().slice(0, 3))} data-testid="input-customs-currency" />
            </label>
          </div>
        </div>
        <div>
          <div className="text-sm text-slate-700 font-medium mb-2">Linjer</div>
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase">
              <tr><th className="text-left">SKU</th><th className="text-left">Produkt</th><th className="text-right">Antall</th><th className="text-right">Pris/stk (kr)</th><th /></tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} className="border-b border-slate-50">
                  <td><input className="w-full border border-slate-200 px-2 py-1" value={l.sku} onChange={(e) => setLines((arr) => arr.map((x, j) => j === i ? { ...x, sku: e.target.value } : x))} data-testid={`input-line-sku-${i}`} /></td>
                  <td><input className="w-full border border-slate-200 px-2 py-1" value={l.productName} onChange={(e) => setLines((arr) => arr.map((x, j) => j === i ? { ...x, productName: e.target.value } : x))} data-testid={`input-line-name-${i}`} /></td>
                  <td><input type="number" min={1} className="w-20 text-right border border-slate-200 px-2 py-1" value={l.quantity} onChange={(e) => setLines((arr) => arr.map((x, j) => j === i ? { ...x, quantity: Number(e.target.value) || 0 } : x))} data-testid={`input-line-qty-${i}`} /></td>
                  <td><input type="number" min={0} step="0.01" className="w-28 text-right border border-slate-200 px-2 py-1" value={(l.unitPriceOre / 100).toFixed(2)} onChange={(e) => setLines((arr) => arr.map((x, j) => j === i ? { ...x, unitPriceOre: Math.round(Number(e.target.value) * 100) || 0 } : x))} data-testid={`input-line-price-${i}`} /></td>
                  <td className="text-right"><button className="text-rose-600 text-xs" onClick={() => setLines((arr) => arr.filter((_, j) => j !== i))} data-testid={`btn-fjern-linje-${i}`}>Fjern</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="text-xs text-blue-600 mt-2" onClick={() => setLines((arr) => [...arr, { sku: "", productName: "", quantity: 1, unitPriceOre: 0 }])} data-testid="btn-legg-til-linje">+ Legg til linje</button>
        </div>
        <label className="block text-sm">
          <div className="text-slate-500 mb-1">Notater</div>
          <textarea className="w-full border border-slate-200 px-2 py-1.5" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="textarea-notes" />
        </label>
        <div className="flex items-center justify-between pt-3 border-t border-slate-100">
          <div className="text-sm font-medium" data-testid="text-total-ny-po">Totalt: {formatKr(total)}</div>
          <div className="flex gap-2">
            <button className="text-sm border border-slate-200 px-4 py-1.5 hover:bg-slate-50" onClick={onClose} data-testid="btn-avbryt-ny-po">{"Avbryt"}</button>
            <button className={`text-sm ${accent.bg} text-white px-4 py-1.5`} onClick={submit} data-testid="btn-opprett-po">{"Opprett PO"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function MottakSkjema({ po, onClose, onReceived }: { po: PurchaseOrder; onClose: () => void; onReceived: () => void }) {
  const [quantities, setQuantities] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const l of po.lines) init[l.id] = Math.max(0, l.quantity - l.receivedQuantity);
    return init;
  });
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Task #1600 — Klikkbar produkt-thumbnail i mottak-modalen åpner produkt-
  // drawer over modalen. Resolve søker i PO-linjene basert på sku.
  const resolveProdukt = useCallback((id: string): ProduktRecord | null => {
    const l = po.lines.find((x) => x.sku === id);
    if (!l) return null;
    return buildProduktRecord({ id: l.sku, navn: l.productName, sku: l.sku });
  }, [po.lines]);
  const [valgtProdukt, setValgtProdukt] = useOverlayParam<ProduktRecord>("produkt", resolveProdukt);

  const submit = async () => {
    setError(null);
    const lines = po.lines
      .map((l) => ({ lineId: l.id, sku: l.sku, quantity: Number(quantities[l.id] ?? 0) }))
      .filter((l) => l.quantity > 0);
    if (lines.length === 0) {
      setError("Ingen mengder å motta");
      return;
    }
    try {
      const res = await fetch(`/api/admin/purchase-orders/${po.id}/receipts`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines, notes: notes || null }),
      });
      if (!res.ok) throw new Error(await res.text());
      onReceived();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-start justify-center pt-12 overflow-auto" data-testid="overlay-mottak">
      <div className="bg-white border border-slate-200 w-full max-w-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="text-lg font-semibold">Motta {po.poNumber}</div>
          <button className="text-slate-400 hover:text-slate-700" onClick={onClose} data-testid="btn-lukk-mottak">×</button>
        </div>
        {error && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2">{error}</div>}
        <table className="w-full text-sm">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase">
            <tr><th className="text-left">SKU</th><th className="text-left">Produkt</th><th className="text-right">Bestilt</th><th className="text-right">Mottatt</th><th className="text-right">{"Mottar nå"}</th></tr>
          </thead>
          <tbody>
            {po.lines.map((l) => (
              <tr key={l.id} className="border-b border-slate-50">
                <td className="py-2 font-mono text-xs">{l.sku}</td>
                <td>
                  <div className="flex items-center gap-2">
                    <ProductThumb
                      url={l.primaryImageUrl}
                      name={l.productName}
                      fallbackKey={l.sku}
                      testIdPrefix="po-line"
                      testIdSuffix={l.id}
                      onActivate={() => setValgtProdukt(buildProduktRecord({ id: l.sku, navn: l.productName, sku: l.sku }), l.sku)}
                    />
                    <span>{l.productName}</span>
                  </div>
                </td>
                <td className="text-right tabular-nums">{l.quantity}</td>
                <td className="text-right tabular-nums">{l.receivedQuantity}</td>
                <td className="text-right">
                  <input type="number" min={0} max={l.quantity - l.receivedQuantity} className="w-20 text-right border border-slate-200 px-2 py-1" value={quantities[l.id] ?? 0} onChange={(e) => setQuantities((q) => ({ ...q, [l.id]: Math.max(0, Number(e.target.value) || 0) }))} data-testid={`input-mottak-${l.id}`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <label className="block text-sm">
          <div className="text-slate-500 mb-1">Notater</div>
          <textarea className="w-full border border-slate-200 px-2 py-1.5" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="textarea-mottak-notes" />
        </label>
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
          <button className="text-sm border border-slate-200 px-4 py-1.5 hover:bg-slate-50" onClick={onClose} data-testid="btn-avbryt-mottak">{"Avbryt"}</button>
          <button className={`text-sm ${accent.bg} text-white px-4 py-1.5`} onClick={submit} data-testid="btn-bekreft-mottak">{"Bekreft mottak"}</button>
        </div>
      </div>
      {valgtProdukt && <ProduktDetaljDrawerOverlay record={valgtProdukt} onClose={() => setValgtProdukt(null)} />}
    </div>
  );
}

// Task #1972 — Strategi-simulator: sammenligner fly/båt/split for et kvantum.
interface StrategyScenario {
  name: string;
  mode: TransportMode | "split";
  totalLeadDays: number;
  freightCostOre: number;
  meetsNeedBy: boolean;
  description: string;
  splits?: Array<{ mode: TransportMode; qty: number; leadDays: number; freightOre: number }>;
}
function StrategiSimulator() {
  const [qty, setQty] = useState<number>(1000);
  const [needByDays, setNeedByDays] = useState<number>(21);
  const [unitWeightGrams, setUnitWeightGrams] = useState<number>(500);
  const [result, setResult] = useState<StrategyScenario[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setLoading(true); setError(null);
    try {
      const r = await fetch("/api/admin/purchase-orders/simulate-strategy", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ qty, needByDays, unitWeightGrams }),
      });
      if (!r.ok) throw new Error(await r.text());
      const data = await r.json();
      setResult(data.scenarios as StrategyScenario[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally { setLoading(false); }
  };
  return (
    <Card title="Strategi-simulator" subtitle="Sammenlign fly, båt og split for et kvantum og leveringsfrist" className="col-span-12">
      <div className="px-3 pb-3 space-y-3">
        <div className="grid grid-cols-4 gap-3">
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">Antall stk</div>
            <input type="number" min={1} className="w-full border border-slate-200 px-2 py-1.5" value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))} data-testid="input-sim-qty" />
          </label>
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">Behov om (dager)</div>
            <input type="number" min={1} className="w-full border border-slate-200 px-2 py-1.5" value={needByDays} onChange={(e) => setNeedByDays(Math.max(1, Number(e.target.value) || 1))} data-testid="input-sim-need" />
          </label>
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">Vekt/stk (g)</div>
            <input type="number" min={1} className="w-full border border-slate-200 px-2 py-1.5" value={unitWeightGrams} onChange={(e) => setUnitWeightGrams(Math.max(1, Number(e.target.value) || 1))} data-testid="input-sim-weight" />
          </label>
          <div className="flex items-end">
            <button className={`text-sm ${accent.bg} text-white px-4 py-1.5`} onClick={run} disabled={loading} data-testid="btn-simulate-strategy">{loading ? "Beregner…" : "Simuler"}</button>
          </div>
        </div>
        {error && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2">{error}</div>}
        {result && result.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Strategi</th>
                <th className="text-left">Beskrivelse</th>
                <th className="text-right">Lead-tid</th>
                <th className="text-right">Frakt-kost</th>
                <th className="text-right">Møter frist?</th>
              </tr>
            </thead>
            <tbody>
              {result.map((s) => (
                <tr key={s.name} className="border-b border-slate-50" data-testid={`row-strategy-${s.name}`}>
                  <td className="py-2 font-medium">{s.name}</td>
                  <td className="text-xs text-slate-600">{s.description}</td>
                  <td className="text-right tabular-nums">{s.totalLeadDays} dg</td>
                  <td className="text-right tabular-nums">{formatKr(s.freightCostOre)}</td>
                  <td className="text-right">
                    <StatusPill tone={s.meetsNeedBy ? "ok" : "warn"}>{s.meetsNeedBy ? "Ja" : "Nei"}</StatusPill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}

// Task #1972 — In-transit kanban: åpne PO-er gruppert pr. ankomst-uke.
interface KanbanColumn {
  weekKey: string;
  itemCount: number;
  totalOutstandingUnits: number;
  orders: Array<{
    id: string;
    poNumber: string;
    supplierName: string;
    status: string;
    transportMode: string | null;
    eta: string | null;
    expectedDelivery: string | null;
    arrivalIso: string | null;
    frontName: string | null;
    lines: Array<{ sku: string; productName: string; outstanding: number }>;
  }>;
}
function InTransitKanban() {
  const q = useQuery<{ columns: KanbanColumn[] }>({
    queryKey: ["/api/admin/purchase-orders/in-transit"],
    queryFn: async () => {
      const r = await fetch("/api/admin/purchase-orders/in-transit", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const cols = q.data?.columns ?? [];
  return (
    <Card title="Underveis (kanban)" subtitle={cols.length ? `${cols.length} ankomst-uker` : "Ingen åpne PO-er"} className="col-span-12">
      {q.isLoading && <div className="text-sm text-slate-500 px-3 py-2">Henter…</div>}
      {!q.isLoading && cols.length === 0 && <AdminEmptyState />}
      {cols.length > 0 && (
        <div className="overflow-x-auto px-3 pb-3">
          <div className="flex gap-3 min-w-max">
            {cols.map((c) => (
              <div key={c.weekKey} className="w-72 flex-shrink-0 border border-slate-200 bg-slate-50/40 rounded" data-testid={`kanban-col-${c.weekKey}`}>
                <div className="px-3 py-2 border-b border-slate-200 bg-white text-xs uppercase tracking-wider text-slate-700 font-semibold flex items-center justify-between">
                  <span>Uke {c.weekKey === "ukjent" ? "ukjent" : c.weekKey.replace("-W", " · uke ")}</span>
                  <span className="text-slate-500 normal-case font-normal">{c.itemCount} PO · {c.totalOutstandingUnits} stk</span>
                </div>
                <div className="p-2 space-y-2">
                  {c.orders.map((o) => (
                    <div key={o.id} className="bg-white border border-slate-200 p-2 text-xs" data-testid={`kanban-card-${o.poNumber}`}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-mono text-slate-700">{o.poNumber}</span>
                        <StatusPill tone={statusTone(o.status)}>{statusLabel(o.status)}</StatusPill>
                      </div>
                      <div className="font-medium text-slate-800">{o.supplierName}</div>
                      <div className="text-slate-500 text-[11px]">
                        {o.frontName ? `${o.frontName} · ` : ""}
                        {o.transportMode ? TRANSPORT_LABELS[o.transportMode as TransportMode] ?? o.transportMode : "uten modus"}
                      </div>
                      <div className="text-slate-500 text-[11px] mt-1">
                        ETA: {o.arrivalIso ?? "ukjent"}
                      </div>
                      {o.lines.length > 0 && (
                        <ul className="mt-1 text-[11px] text-slate-600 space-y-0.5">
                          {o.lines.slice(0, 4).map((l) => (
                            <li key={l.sku}><span className="font-mono">{l.sku}</span> · {l.outstanding} stk</li>
                          ))}
                          {o.lines.length > 4 && <li className="text-slate-400">+{o.lines.length - 4} flere…</li>}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

export default function Innkjopsordrer() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [showNew, setShowNew] = useState(false);
  const [receivePO, setReceivePO] = useState<PurchaseOrder | null>(null);
  // Task #1558 — Filter PO-listen på partner-front, slik at super-admin
  // kan zoome inn på en spesifikk front uten å lese warehouse-kodene.
  const [frontFilter, setFrontFilter] = useState<string>("all");

  const poQ = useQuery<{ purchaseOrders: PurchaseOrder[] }>({
    queryKey: ["/api/admin/purchase-orders"],
    queryFn: async () => {
      const r = await fetch("/api/admin/purchase-orders", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const whQ = useQuery<{ warehouses: Warehouse[] }>({
    queryKey: ["/api/admin/warehouses"],
    queryFn: async () => {
      const r = await fetch("/api/admin/warehouses", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });

  const sendMut = useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(`/api/admin/purchase-orders/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send" }),
      });
      if (!r.ok) throw new Error(`${r.status}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/purchase-orders"] }),
  });

  const cancelMut = useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(`/api/admin/purchase-orders/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel" }),
      });
      if (!r.ok) throw new Error(`${r.status}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/purchase-orders"] }),
  });

  const allOrders = poQ.data?.purchaseOrders ?? [];
  const warehouses = whQ.data?.warehouses ?? [];

  // Task #1558 — Bygg en unik front-liste fra PO-radene slik at filteret
  // bare viser fronter som faktisk har innkjøp. "__none__" representerer PO
  // uten lager (og dermed uten front).
  const frontOptions = (() => {
    const map = new Map<string, string>();
    let hasNone = false;
    for (const o of allOrders) {
      if (o.frontId && o.frontName) map.set(o.frontId, o.frontName);
      else hasNone = true;
    }
    const list = Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "nb"));
    if (hasNone) list.push({ id: "__none__", name: "Uten front" });
    return list;
  })();

  const orders = frontFilter === "all"
    ? allOrders
    : frontFilter === "__none__"
      ? allOrders.filter((o) => !o.frontId)
      : allOrders.filter((o) => o.frontId === frontFilter);

  const counts = {
    total: orders.length,
    draft: orders.filter((o) => o.status === "draft").length,
    pending: orders.filter((o) => o.status === "sent" || o.status === "partially_received").length,
    received: orders.filter((o) => o.status === "received").length,
  };

  return (
    <>
      <NerveShell
        activeHub="nettbutikk"
        brand="Ditt Produkt"
        productName="MATRIX"
        pageCrumbs={["Nettbutikk", "Lager", "Innkjøps-ordrer"]}
        pageTitle={t("inventory.purchaseOrders.title")}
        pageSubtitle={t("inventory.purchaseOrders.subtitle")}
        nav={nav}
        accent={accent}
        headerActions={
          <button
            className={`text-sm ${accent.bg} text-white px-3 py-1.5`}
            onClick={() => setShowNew(true)}
            data-testid="btn-ny-po"
          >{"+ Ny innkjøpsordre"}</button>
        }
      >
        <HubTabs activeId="innkjop" tabs={LAGER_HUB_TABS} />
        <div className="grid grid-cols-4 gap-4">
          <KpiCard accent={accent} label="TOTALT" value={String(counts.total)} sub={"alle ordrer"} delta="" deltaTone="neutral" icon="⊞" />
          <KpiCard accent={accent} label="UTKAST" value={String(counts.draft)} sub={"ikke sendt"} delta={counts.draft > 0 ? "krever oppfølging" : "ingen"} deltaTone="neutral" icon="✎" />
          <KpiCard accent={accent} label="VENTER" value={String(counts.pending)} sub={"sendt / delvis mottatt"} delta="" deltaTone="neutral" icon="↻" />
          <KpiCard accent={accent} label="MOTTATT" value={String(counts.received)} sub={"fullført"} delta="" deltaTone="up" icon="✓" />
        </div>

        <Card title={"Alle innkjøpsordrer"} subtitle={orders.length ? t("innkjopsordrer.ordersLengthOrdrer", { count: orders.length }) : "Ingen ordrer ennå"} className="col-span-12">
          {frontOptions.length > 0 && (
            <div className="flex items-center gap-2 px-3 pt-1 pb-3 text-xs text-slate-500">
              <span>Front:</span>
              <select
                className="border border-slate-200 px-2 py-1 text-xs"
                value={frontFilter}
                onChange={(e) => setFrontFilter(e.target.value)}
                data-testid="select-front-filter"
              >
                <option value="all">Alle fronter</option>
                {frontOptions.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </div>
          )}
          {poQ.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-po-loading">Henter…</div>}
          {poQ.error && <div className="text-sm text-rose-700 px-3 py-2" data-testid="state-po-error">Kunne ikke hente: {(poQ.error as Error).message}</div>}
          {!poQ.isLoading && orders.length === 0 && (
            <AdminEmptyState />
          )}
          {orders.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">PO-nr</th>
                  <th className="text-left">{"Leverandør"}</th>
                  <th className="text-left">Front</th>
                  <th className="text-left">Status</th>
                  <th className="text-right">Linjer</th>
                  <th className="text-right">Totalt</th>
                  <th className="text-right">Forventet</th>
                  <th className="text-right">Handlinger</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} className="border-b border-slate-50" data-testid={`row-po-${o.poNumber}`}>
                    <td className="py-2.5 font-mono text-xs">{o.poNumber}</td>
                    <td className="font-medium text-slate-800">{o.supplierName}</td>
                    <td className="text-xs text-slate-600" data-testid={`text-front-${o.poNumber}`}>{o.frontName ?? "—"}</td>
                    <td><StatusPill tone={statusTone(o.status)}>{statusLabel(o.status)}</StatusPill></td>
                    <td className="text-right tabular-nums">{o.lines.length}</td>
                    <td className="text-right tabular-nums">{formatKr(o.totalOre)}</td>
                    <td className="text-right text-xs text-slate-500">{o.expectedDelivery ? new Date(o.expectedDelivery).toLocaleDateString("nb-NO") : "—"}</td>
                    <td className="text-right">
                      <div className="flex justify-end gap-2 text-xs">
                        <a className={`${accent.text} hover:underline`} href={`/api/admin/purchase-orders/${o.id}/pdf`} target="_blank" rel="noreferrer" data-testid={`link-pdf-${o.poNumber}`}>PDF</a>
                        {o.status === "draft" && (
                          <>
                            <button className={`${accent.text} hover:underline`} onClick={() => sendMut.mutate(o.id)} data-testid={`btn-send-${o.poNumber}`}>Send</button>
                            <button className="text-rose-600 hover:underline" onClick={() => cancelMut.mutate(o.id)} data-testid={`btn-avbryt-${o.poNumber}`}>{"Avbryt"}</button>
                          </>
                        )}
                        {(o.status === "sent" || o.status === "partially_received") && (
                          <button className={`${accent.text} hover:underline`} onClick={() => setReceivePO(o)} data-testid={`btn-motta-${o.poNumber}`}>Motta</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <InTransitKanban />
        <StrategiSimulator />
      </NerveShell>
      {showNew && <NyPOSkjema warehouses={warehouses} onClose={() => setShowNew(false)} onCreated={() => qc.invalidateQueries({ queryKey: ["/api/admin/purchase-orders"] })} />}
      {receivePO && <MottakSkjema po={receivePO} onClose={() => setReceivePO(null)} onReceived={() => qc.invalidateQueries({ queryKey: ["/api/admin/purchase-orders"] })} />}
    </>
  );
}
