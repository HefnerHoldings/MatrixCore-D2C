// Task #450 — Innkjøps-ordrer mot leverandør.
//
// Viser PO-liste, lar deg opprette nye PO med flere linjer, sende dem
// (status: sent), motta varer (delvis eller fullt — som oppdaterer lager
// via /receipts) og laste ned PDF.

import { useCallback, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "./_shell";
import { HubTabs, LAGER_HUB_TABS } from "./HubTabs";
import { AdminEmptyState } from "./_states";
import { ProductThumb } from "./_thumb";
import { ProduktDetaljDrawerOverlay, ProduktRecord, buildProduktRecord } from "./ProduktDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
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

function NyPOSkjema({ warehouses, onClose, onCreated }: { warehouses: Warehouse[]; onClose: () => void; onCreated: () => void }) {
  const [supplierName, setSupplierName] = useState("");
  const [supplierEmail, setSupplierEmail] = useState("");
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
  const [expectedDelivery, setExpectedDelivery] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<NewLine[]>([{ sku: "", productName: "", quantity: 1, unitPriceOre: 0 }]);
  const [error, setError] = useState<string | null>(null);

  const total = lines.reduce((s, l) => s + l.quantity * l.unitPriceOre, 0);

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
          supplierName,
          supplierEmail: supplierEmail || null,
          warehouseId: warehouseId || null,
          expectedDelivery: expectedDelivery || null,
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
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">{"Leverandør *"}</div>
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
        brand="Royal Tan"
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
      </NerveShell>
      {showNew && <NyPOSkjema warehouses={warehouses} onClose={() => setShowNew(false)} onCreated={() => qc.invalidateQueries({ queryKey: ["/api/admin/purchase-orders"] })} />}
      {receivePO && <MottakSkjema po={receivePO} onClose={() => setReceivePO(null)} onReceived={() => qc.invalidateQueries({ queryKey: ["/api/admin/purchase-orders"] })} />}
    </>
  );
}
