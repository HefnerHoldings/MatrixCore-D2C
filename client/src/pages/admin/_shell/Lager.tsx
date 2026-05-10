import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { HubTabs, LAGER_HUB_TABS } from "./HubTabs";
import { LagerDetaljDrawerOverlay, LagerRecord } from "./LagerDetaljDrawer";
import { ProduktDetaljDrawerOverlay, ProduktRecord, buildProduktRecord } from "./ProduktDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import { useProducts, useProductStats, useWooSyncStatus, formatRelative, rowKeyboardProps, type ProductRow } from "@/hooks/useAdminApi";
import { AdminEmptyState } from "./_states";
import { ProductThumb } from "./_thumb";
import { useTranslation } from "react-i18next";

// Task #450 — multi-warehouse matrise + transfer-wizard.
// Task #727 — `frontId` (kobling til en partner-front; null = arves til default).
interface WarehouseRow { id: string; code: string; name: string; isDefault: boolean; isActive: boolean; frontId: string | null; frontName: string | null }
interface InvCell { warehouseId: string; warehouseCode: string; quantity: number; reserved: number }
interface InvRow { sku: string; productName: string; totalStock: number; priceOre: number | null; threshold: number; perWarehouse: InvCell[]; primaryImageUrl?: string | null }
interface MatrixResponse { warehouses: WarehouseRow[]; rows: InvRow[] }
interface FrontLite { id: string; name: string; slug: string; isDefault: boolean | null; isActive: boolean | null }

interface TransferLine { sku: string; quantity: number }
function NyTransferOverlay({ warehouses, onClose, onCreated }: { warehouses: WarehouseRow[]; onClose: () => void; onCreated: () => void }) {
  const [fromId, setFromId] = useState(warehouses[0]?.id ?? "");
  const [toId, setToId] = useState(warehouses[1]?.id ?? warehouses[0]?.id ?? "");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<TransferLine[]>([{ sku: "", quantity: 1 }]);
  const [error, setError] = useState<string | null>(null);
  const accent = ACCENTS.blue;
  const submit = async () => {
    setError(null);
    if (fromId === toId) { setError("Fra og til må være ulike"); return; }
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
          <div className="text-lg font-semibold">{"Ny lager-overføring"}</div>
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
          <button className={`text-sm ${accent.bg} text-white px-4 py-1.5`} onClick={submit} data-testid="btn-opprett-transfer">{"Opprett overføring"}</button>
        </div>
      </div>
    </div>
  );
}

const accent = ACCENTS.blue;

const nav = nettbutikkNav("lager");

function statusTone(s: string): "ok" | "warn" | "crit" | "neutral" {
  if (s === "active") return "ok";
  if (s === "draft") return "warn";
  if (s === "archived") return "crit";
  return "neutral";
}

function statusText(s: string): string {
  if (s === "active") return "Aktiv";
  if (s === "draft") return "Utkast";
  if (s === "archived") return "Utgått";
  return s;
}

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

// Task #2010 — Konfig + manuell trigger for auto-rerute-jobben.
interface RerouteSettings {
  enabled: boolean;
  batchSize: number;
  perFrontEnabled: Record<string, boolean>;
  lastRunAt: string | null;
  lastTriggerSource: "scheduler" | "manual" | null;
  lastResult: { evaluated: number; rerouted: number; unchanged: number; alerted: number; failed: number } | null;
  lastError: string | null;
  updatedAt?: string;
  updatedBy?: string | null;
}

function RerouteSettingsCard({ fronts }: { fronts: FrontLite[] }) {
  const qc = useQueryClient();
  const cfgQ = useQuery<RerouteSettings>({
    queryKey: ["admin/warehouse-reroute/settings"],
    queryFn: async () => {
      const r = await fetch("/api/admin/warehouse-reroute/settings", { credentials: "include" });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
  });
  const [enabled, setEnabled] = useState<boolean>(true);
  const [batchSize, setBatchSize] = useState<number>(200);
  const [perFront, setPerFront] = useState<Record<string, boolean>>({});
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (cfgQ.data && !dirty) {
      setEnabled(cfgQ.data.enabled);
      setBatchSize(cfgQ.data.batchSize);
      setPerFront(cfgQ.data.perFrontEnabled ?? {});
    }
  }, [cfgQ.data, dirty]);

  const saveMut = useMutation({
    mutationFn: async () => {
      const r = await fetch("/api/admin/warehouse-reroute/settings", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, batchSize, perFrontEnabled: perFront }),
      });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    onSuccess: () => {
      setDirty(false);
      qc.invalidateQueries({ queryKey: ["admin/warehouse-reroute/settings"] });
    },
  });
  const runMut = useMutation({
    mutationFn: async () => {
      const r = await fetch("/api/admin/warehouse-reroute/run", { method: "POST", credentials: "include" });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin/warehouse-reroute/settings"] }),
  });

  const data = cfgQ.data;
  const last = data?.lastResult;
  return (
    <Card
      title="Auto-rerute (lager)"
      subtitle="Hourly-jobb som flytter ordrer fra inaktive eller tomme lagre"
      className="col-span-12"
      action={
        <button
          type="button"
          className="text-sm bg-blue-600 text-white px-3 py-1.5 disabled:opacity-50"
          onClick={() => runMut.mutate()}
          disabled={runMut.isPending}
          data-testid="btn-warehouse-reroute-run"
        >
          {runMut.isPending ? "Kjører…" : "Re-evaluer nå"}
        </button>
      }
    >
      {cfgQ.isLoading && <StateNote testId="state-warehouse-reroute-loading">Henter konfig…</StateNote>}
      {cfgQ.isError && (
        <StateNote testId="state-warehouse-reroute-error">
          Kunne ikke hente konfig: {(cfgQ.error as Error).message}
        </StateNote>
      )}
      {data && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => { setEnabled(e.target.checked); setDirty(true); }}
                data-testid="checkbox-warehouse-reroute-enabled"
              />
              <span>Hourly-jobb aktiv</span>
            </label>
            <label className="block text-sm">
              <div className="text-slate-500 mb-1">Batch-grense pr. kjøring</div>
              <input
                type="number"
                min={10}
                max={5000}
                value={batchSize}
                onChange={(e) => { setBatchSize(Math.max(10, Math.min(5000, Number(e.target.value) || 200))); setDirty(true); }}
                className="w-32 border border-slate-200 px-2 py-1.5"
                data-testid="input-warehouse-reroute-batch-size"
              />
            </label>
            <div className="text-xs text-slate-500 self-end">
              {data.updatedAt ? `Sist endret: ${formatRelativeFromNow(data.updatedAt)}${data.updatedBy ? ` (${data.updatedBy})` : ""}` : "Ingen endringer registrert"}
            </div>
          </div>
          {fronts.length > 0 && (
            <div>
              <div className="text-sm text-slate-700 font-medium mb-2">Per front</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {fronts.map((f) => {
                  const isOn = perFront[f.id] !== false;
                  return (
                    <label key={f.id} className="flex items-center gap-2 text-sm border border-slate-100 px-3 py-2">
                      <input
                        type="checkbox"
                        checked={isOn}
                        onChange={(e) => {
                          setPerFront((prev) => ({ ...prev, [f.id]: e.target.checked }));
                          setDirty(true);
                        }}
                        data-testid={`checkbox-warehouse-reroute-front-${f.slug}`}
                      />
                      <span>{f.name}{f.isDefault ? " (default)" : ""}</span>
                    </label>
                  );
                })}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">Av = jobben hopper over ordrer fra denne fronten.</div>
            </div>
          )}
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="text-sm bg-slate-900 text-white px-4 py-1.5 disabled:opacity-50"
              onClick={() => saveMut.mutate()}
              disabled={!dirty || saveMut.isPending}
              data-testid="btn-warehouse-reroute-save"
            >
              {saveMut.isPending ? "Lagrer…" : "Lagre konfig"}
            </button>
            {dirty && <span className="text-xs text-amber-700">Du har ulagrede endringer</span>}
            {saveMut.isError && (
              <span className="text-xs text-rose-700" data-testid="error-warehouse-reroute-save">
                {(saveMut.error as Error).message}
              </span>
            )}
            {runMut.isError && (
              <span className="text-xs text-rose-700" data-testid="error-warehouse-reroute-run">
                {(runMut.error as Error).message}
              </span>
            )}
          </div>
          <div className="border-t border-slate-100 pt-3">
            <div className="text-sm text-slate-700 font-medium mb-2">Siste kjøring</div>
            {last ? (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-sm">
                <div data-testid="text-warehouse-reroute-evaluated">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">Vurdert</div>
                  <div className="text-lg font-semibold">{last.evaluated}</div>
                </div>
                <div data-testid="text-warehouse-reroute-rerouted">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">Re-rutet</div>
                  <div className="text-lg font-semibold text-emerald-700">{last.rerouted}</div>
                </div>
                <div data-testid="text-warehouse-reroute-unchanged">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">Uendret</div>
                  <div className="text-lg font-semibold">{last.unchanged}</div>
                </div>
                <div data-testid="text-warehouse-reroute-alerted">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">Varslet</div>
                  <div className="text-lg font-semibold text-amber-700">{last.alerted}</div>
                </div>
                <div data-testid="text-warehouse-reroute-failed">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">Feilet</div>
                  <div className="text-lg font-semibold text-rose-700">{last.failed}</div>
                </div>
                <div className="col-span-2 sm:col-span-5 text-[12px] text-slate-500">
                  {data.lastRunAt ? `Kjørt ${formatRelativeFromNow(data.lastRunAt)}` : "—"}
                  {data.lastTriggerSource ? ` · ${data.lastTriggerSource === "manual" ? "manuell trigger" : "automatisk (cron)"}` : ""}
                  {data.lastError ? ` · feil: ${data.lastError}` : ""}
                </div>
              </div>
            ) : (
              <StateNote testId="state-warehouse-reroute-no-runs">Ingen kjøringer registrert ennå.</StateNote>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

function formatRelativeFromNow(iso: string | null | undefined): string {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "—";
  const diffMin = Math.floor((Date.now() - t) / 60000);
  if (diffMin < 1) return "akkurat nå";
  if (diffMin < 60) return `${diffMin} min siden`;
  const h = Math.floor(diffMin / 60);
  if (h < 24) return `${h} t siden`;
  const d = Math.floor(h / 24);
  return `${d} d siden`;
}

export default function Lager() {
  const { t } = useTranslation();
  const productsQ = useProducts({ limit: 100 });
  const statsQ = useProductStats();
  const syncQ = useWooSyncStatus();
  const qc = useQueryClient();
  const [showTransfer, setShowTransfer] = useState(false);
  const matrixQ = useQuery<MatrixResponse>({
    queryKey: ["/api/admin/inventory/by-warehouse"],
    queryFn: async () => {
      const r = await fetch("/api/admin/inventory/by-warehouse", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  // Task #1972 — tilgjengelighet 30d (stock + in-transit < 30d − forecast P50).
  // Aggregeres pr. SKU på tvers av lagre for matrise-kolonnen.
  const availabilityQ = useQuery<{ items: Array<{ sku: string; warehouseId: string; currentStock: number; inTransit30d: number; forecast30dP50: number; availableIn30d: number }> }>({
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
  const transfersQ = useQuery<{ transfers: Array<{ id: string; reference: string; status: string; fromWarehouseId: string; toWarehouseId: string; createdAt: string; items: Array<{ sku: string; quantity: number }> }> }>({
    queryKey: ["/api/admin/inventory/transfers"],
    queryFn: async () => {
      const r = await fetch("/api/admin/inventory/transfers", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const transferAction = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "ship" | "receive" | "cancel" }) => {
      const r = await fetch(`/api/admin/inventory/transfers/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!r.ok) throw new Error(await r.text());
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/transfers"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/by-warehouse"] });
    },
  });
  // Task #727 — Liste over fronter brukes til "Front"-velgeren i Lokasjoner-tabellen.
  const frontsQ = useQuery<FrontLite[]>({
    queryKey: ["/api/admin/fronts"],
    queryFn: async () => {
      const r = await fetch("/api/admin/fronts", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const frontById = useMemo(() => {
    const m = new Map<string, FrontLite>();
    for (const f of frontsQ.data ?? []) m.set(f.id, f);
    return m;
  }, [frontsQ.data]);
  const setFrontMut = useMutation({
    mutationFn: async ({ warehouseId, frontId }: { warehouseId: string; frontId: string | null }) => {
      const r = await fetch(`/api/admin/warehouses/${warehouseId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ frontId }),
      });
      if (!r.ok) throw new Error(await r.text());
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/by-warehouse"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/warehouses"] });
    },
  });
  const matrix = matrixQ.data;
  const warehousesForOverlay = matrix?.warehouses ?? [];

  // Task #167 — Inline-redigering av per-SKU `low_stock_threshold`. Bruker
  // PATCH /api/admin/inventory/:sku som kun oppdaterer terskel (og evt.
  // expiresAt). Endringen overlever neste Woo-synk fordi `syncInventory()`
  // ikke skriver lowStockThreshold på UPDATE.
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

  // Task #979 — Filter/sort på front i Lokasjoner-tabellen, slik at
  // super-admin raskt kan revidere hvilken partner-front et lager hører til.
  const [frontFilter, setFrontFilter] = useState<string>("");
  const [frontSortDir, setFrontSortDir] = useState<"asc" | "desc">("asc");
  const visibleWarehouses = useMemo(() => {
    const wh = matrix?.warehouses ?? [];
    const filtered = frontFilter
      ? wh.filter((w) => (frontFilter === "__none__" ? !w.frontId : w.frontId === frontFilter))
      : wh;
    const sorted = [...filtered].sort((a, b) => {
      const an = (a.frontName ?? "").toLocaleLowerCase("no");
      const bn = (b.frontName ?? "").toLocaleLowerCase("no");
      if (an === bn) return a.name.localeCompare(b.name, "no");
      // Tomt felt skal alltid sorteres sist (uavhengig av retning) for å
      // unngå at "ingen front"-rader skygger for de tilordnede.
      if (!an) return 1;
      if (!bn) return -1;
      return frontSortDir === "asc" ? an.localeCompare(bn, "no") : bn.localeCompare(an, "no");
    });
    return sorted;
  }, [matrix, frontFilter, frontSortDir]);

  const all: ProductRow[] = productsQ.data || [];
  const stats = statsQ.data;
  const sync = syncQ.data;
  const inv = sync?.latestInventory;
  const lagerKoblingValue = syncQ.isLoading
    ? "—"
    : inv
    ? `${sync.successLast24h}/${sync.totalLast24h}`
    : sync?.connected
    ? "0/0"
    : "0/1";
  const lagerKoblingSub = syncQ.isLoading
    ? "henter…"
    : inv
    ? `siste inventory-sync ${formatRelativeFromNow(inv.startedAt)} (${inv.status})`
    : "ingen inventory-sync registrert";
  const lagerKoblingDelta = syncQ.isLoading
    ? "henter…"
    : sync && sync.failuresLast24h > 0
    ? t("lager.syncfailuresLast24hFeilSiste24t", { syncfailuresLast24h: sync.failuresLast24h })
    : sync?.connected
    ? "OK"
    : "kobling pågår";
  const lagerKoblingTone: "up" | "down" | "neutral" =
    sync && sync.failuresLast24h > 0 ? "down" : sync?.connected ? "up" : "neutral";

  const sliceArchived = useMemo(() => all.filter((p) => p.status === "archived"), [all]);
  const sliceDrafts = useMemo(() => all.filter((p) => p.status === "draft"), [all]);
  const sliceActive = useMemo(() => all.filter((p) => p.status === "active"), [all]);

  const resolveLager = useCallback((id: string): LagerRecord | null => {
    const p = all.find((x) => x.slug === id);
    if (!p) return null;
    // Task #1970 — finn aktivt warehouse for SKU-en så stykk-prognose-
    // seksjonen i drawer'en treffer per-warehouse-cachen, ikke global.
    // Fallback: første warehouse i matrisen (eller null = global).
    const matrixRow = matrix?.rows.find((r) => r.sku === p.slug);
    const warehouseWithStock = matrixRow?.cells.find((c) => c.quantity > 0);
    const warehouseId =
      warehouseWithStock?.warehouseId ??
      matrixRow?.cells[0]?.warehouseId ??
      matrix?.warehouses[0]?.id ??
      null;
    const warehouseName =
      matrix?.warehouses.find((w) => w.id === warehouseId)?.name ?? "Oslo";
    return {
      sku: p.slug,
      produkt: p.name,
      beholdning: 0,
      maks: 0,
      lager: warehouseName,
      warehouseId,
      hastighet: "—",
      eta: "—",
      kritisk: p.status === "archived",
    };
  }, [all, matrix]);
  const [valgtLager, setValgtLager] = useOverlayParam<LagerRecord>("lager", resolveLager);
  // Task #1600 — Produkt-drawer åpnes når brukeren klikker thumbnailen i
  // katalog-tabellen eller matrise-tabellen. Resolve søker først i katalog
  // (slug), så i matrise (sku) slik at deep-linking fra begge tabellene
  // fungerer ved sideoppfrisking.
  const resolveProdukt = useCallback((id: string): ProduktRecord | null => {
    const p = all.find((x) => x.slug === id);
    if (p) return buildProduktRecord({ id: p.slug, navn: p.name, sku: p.slug });
    const m = matrix?.rows.find((r) => r.sku === id);
    if (m) return buildProduktRecord({ id: m.sku, navn: m.productName, sku: m.sku });
    return null;
  }, [all, matrix]);
  const [valgtProdukt, setValgtProdukt] = useOverlayParam<ProduktRecord>("produkt", resolveProdukt);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Lager"]}
      pageTitle={t("inventory.page.title")}
      pageSubtitle={t("inventory.page.subtitle")}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-importer-leverandor">{"↧ Importer fra leverandør"}</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 opacity-50 cursor-not-allowed`} disabled data-testid="btn-bestill-alle">+ Bestill alle kritiske</button>
        </>
      }
    >
      <HubTabs activeId="lager" tabs={LAGER_HUB_TABS} />
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Lager</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
          {stats ? t("lager.statsTotalProdukterIKatalog", { count: stats.total }) : "Henter katalog…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="TOTALT SKUer" value={stats ? String(stats.total) : "—"} sub="aktive varenummer" delta={stats ? `${stats.active} publisert` : "henter…"} deltaTone="neutral" icon="▦" />
        <KpiCard accent={accent} label={"UTGÅTT"} value={stats ? String(stats.archived) : "—"} sub="ute av sortiment" delta={stats && stats.archived > 0 ? "se nedenfor" : "ingen"} deltaTone="neutral" icon="◯" />
        <KpiCard accent={accent} label="UTKAST" value={stats ? String(stats.draft) : "—"} sub="venter publisering" delta={stats && stats.draft > 0 ? "krever oppfølging" : "ingen"} deltaTone="neutral" icon="✎" />
        <KpiCard accent={accent} label="LAGER-KOBLING" value={lagerKoblingValue} sub={lagerKoblingSub} delta={lagerKoblingDelta} deltaTone={lagerKoblingTone} icon="!" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "DATAKILDE", text: "Lokal lagerdata ikke tilgjengelig", sub: "Lager hentes fra WooCommerce — synkronisering ennå ikke aktivert i admin. Tall vises når koblingen er i drift.", onClick: goto("rapport"), testId: "ai-lager-0" },
          { tone: "kritisk", label: "ARKIVERT",
            text: statsQ.isError ? "Arkiv-status utilgjengelig" : (statsQ.isSuccess ? (stats!.archived > 0 ? `${stats!.archived} produkter er arkivert` : "Ingen arkiverte produkter") : "Henter arkivstatus…"),
            sub: statsQ.isError ? `Feil: ${(statsQ.error as Error).message}` : "Arkiverte SKU-er bør fjernes fra produkthylle og leverandør-bestillinger.", onClick: goto("prod"), testId: "ai-lager-1" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Katalog-status" subtitle={all.length ? `${all.length} produkter — sortert etter status` : "Henter…"} className="col-span-8">
          {productsQ.isLoading && <StateNote testId="state-lager-loading">Henter produktkatalog…</StateNote>}
          {productsQ.error && <StateNote testId="state-lager-error">Kunne ikke hente produkter: {String((productsQ.error as Error).message)}</StateNote>}
          {!productsQ.isLoading && !productsQ.error && all.length === 0 && (
            <StateNote testId="state-lager-empty">{"Ingen produkter i databasen ennå."}</StateNote>
          )}
          {all.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Produkt</th>
                  <th className="text-left">Slug</th>
                  <th className="text-left">Status</th>
                  <th className="text-right">Sist oppdatert</th>
                  <th className="text-right"></th>
                </tr>
              </thead>
              <tbody>
                {all.slice(0, 12).map((r) => {
                  const activate = () => setValgtLager({ sku: r.slug, produkt: r.name, beholdning: 0, maks: 0, lager: "Oslo", hastighet: "—", eta: "—", kritisk: r.status === "archived" }, r.slug);
                  return (
                  <tr
                    key={r.id}
                    className={`border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60 focus:outline-none focus:bg-slate-100 ${r.status === "archived" ? "bg-rose-50/40" : ""}`}
                    onClick={activate}
                    {...rowKeyboardProps(activate)}
                    aria-label={t("lager.aapneSku", { rslug: r.slug })}
                    data-testid={`row-lager-${r.slug}`}
                  >
                    <td className="py-2.5 font-medium text-slate-800">
                      <div className="flex items-center gap-2">
                        <ProductThumb
                          url={r.primaryImageUrl}
                          name={r.name}
                          fallbackKey={r.slug}
                          testIdPrefix="lager"
                          testIdSuffix={r.slug}
                          onActivate={() => setValgtProdukt(buildProduktRecord({ id: r.slug, navn: r.name, sku: r.slug }), r.slug)}
                        />
                        <span>{r.name}</span>
                      </div>
                    </td>
                    <td className="text-slate-500 text-xs">{r.slug}</td>
                    <td><StatusPill tone={statusTone(r.status)}>{statusText(r.status)}</StatusPill></td>
                    <td className="text-right text-xs text-slate-500">{formatRelative(r.updatedAt)}</td>
                    <td className="text-right">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); activate(); }}
                        className={`text-[11px] ${accent.text} font-medium hover:underline`}
                        data-testid={`btn-vis-${r.slug}`}
                      >
                        Vis →
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Status-fordeling" subtitle={stats ? `${stats.total} produkter (aggregert)` : "Henter…"} className="col-span-4">
          {statsQ.isLoading && <StateNote testId="state-fordeling-loading">Laster fordeling…</StateNote>}
          {statsQ.isError && <StateNote testId="state-fordeling-error">Kunne ikke hente fordeling: {String((statsQ.error as Error).message)}</StateNote>}
          {stats && (
            <>
              <ul className="space-y-3">
                <li className="flex items-center justify-between pb-2 border-b border-slate-50">
                  <span className="flex items-center gap-2 text-sm"><span className="w-2 h-2 rounded-full bg-emerald-500" />Aktive</span>
                  <span className="text-slate-500 tabular-nums">{stats.active}</span>
                </li>
                <li className="flex items-center justify-between pb-2 border-b border-slate-50">
                  <span className="flex items-center gap-2 text-sm"><span className="w-2 h-2 rounded-full bg-amber-500" />Utkast</span>
                  <span className="text-slate-500 tabular-nums">{stats.draft}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-sm"><span className="w-2 h-2 rounded-full bg-rose-500" />{"Utgått"}</span>
                  <span className="text-slate-500 tabular-nums">{stats.archived}</span>
                </li>
              </ul>
              {all.length > 0 && stats.total > Math.min(all.length, 12) && (
                <div className="text-[11px] text-slate-400 mt-3 pt-3 border-t border-slate-50">
                  Tabell viser {Math.min(all.length, 12)} av {stats.total}. Tallene over er aggregert fra hele katalogen.
                </div>
              )}
              {sliceActive.length + sliceDrafts.length + sliceArchived.length === 0 && stats.total === 0 && (
                <div className="text-[11px] text-slate-400 mt-3">{"Ingen produkter ennå."}</div>
              )}
            </>
          )}
        </Card>
      </div>

      {/* Task #1024 — Per-front lavt-lager-varslings-konfig. Hver front kan
          sette egen terskel-overstyring, varslings-time (Oslo) og frekvens
          (daglig/ukentlig/av) uten kode-endring. */}
      <Card
        title="Lavt-lager-varsler pr. front"
        subtitle={frontsQ.data ? `${frontsQ.data.length} front(er) — sett terskel og varslings-tid` : "Henter…"}
        className="col-span-12"
      >
        {frontsQ.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-alerts-loading">Henter fronter…</div>}
        {frontsQ.data && frontsQ.data.length === 0 && <AdminEmptyState />}
        {frontsQ.data && frontsQ.data.length > 0 && (
          <div className="space-y-2">
            {frontsQ.data.map((f) => (
              <FrontAlertSettingsRow key={f.id} front={f} />
            ))}
          </div>
        )}
        <p className="text-[11px] text-slate-400 mt-3">
          Terskel-overstyring brukes som golv: jobben varsler ved
          <code className="bg-slate-100 px-1 rounded mx-1">≤ MAX(per-SKU-grense, overstyring)</code>
          {"slik at en front med høyere overstyring varsles tidligere."}
          Standard er daglig 06:00 Oslo.
        </p>
      </Card>

      {/* Task #727 — Lokasjon × Front-tilordning. Lar admin koble et lager til
          riktig partner-front så natt-rapporten kan splitte lavt-lager-varsler
          på rett mottaker. Tomt valg = arves til default-fronten. */}
      <Card
        title="Lokasjoner & fronter"
        subtitle={matrix ? `${matrix.warehouses.length} lokasjon(er) — knytt hver til en partner-front` : "Henter…"}
        className="col-span-12"
      >
        {matrixQ.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-locations-loading">Henter lokasjoner…</div>}
        {matrix && matrix.warehouses.length === 0 && <AdminEmptyState />}
        {matrix && matrix.warehouses.length > 0 && (
          <>
            {/* Task #979 — Filter på front + sort-knapp så super-admin
                raskt kan finne lagre tilhørende en bestemt partner. */}
            <div className="flex items-center gap-3 mb-3 text-sm">
              <label className="flex items-center gap-2">
                <span className="text-slate-500">{"Filtrer på front:"}</span>
                <select
                  className="border border-slate-200 px-2 py-1"
                  value={frontFilter}
                  onChange={(e) => setFrontFilter(e.target.value)}
                  data-testid="select-warehouses-filter-front"
                >
                  <option value="">Alle fronter</option>
                  <option value="__none__">— Uten front —</option>
                  {(frontsQ.data ?? []).map((f) => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
              </label>
              {frontFilter && (
                <button
                  type="button"
                  className="text-[11px] text-slate-500 hover:text-slate-800 underline"
                  onClick={() => setFrontFilter("")}
                  data-testid="btn-warehouses-filter-clear"
                >Nullstill</button>
              )}
              <span className="text-[11px] text-slate-400 ml-auto" data-testid="text-warehouses-count">
                {visibleWarehouses.length} av {matrix.warehouses.length}
              </span>
            </div>
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Kode</th>
                  <th className="text-left">Navn</th>
                  <th className="text-left">Status</th>
                  <th className="text-left">
                    <button
                      type="button"
                      className="uppercase tracking-wider hover:text-slate-800 inline-flex items-center gap-1"
                      onClick={() => setFrontSortDir((d) => (d === "asc" ? "desc" : "asc"))}
                      data-testid="btn-sort-warehouses-front"
                      title="Sorter etter front-navn"
                    >
                      Front <span aria-hidden>{frontSortDir === "asc" ? "▲" : "▼"}</span>
                    </button>
                  </th>
                  <th className="text-left">Tilordning</th>
                </tr>
              </thead>
              <tbody>
                {visibleWarehouses.map((w) => {
                  const linkedFront = w.frontId ? frontById.get(w.frontId) : null;
                  return (
                    <tr key={w.id} className="border-b border-slate-50" data-testid={`row-warehouse-${w.code}`}>
                      <td className="py-2 font-mono text-xs">{w.code}</td>
                      <td className="font-medium text-slate-800">
                        {w.name}
                        {w.isDefault && <span className="ml-2 text-[10px] uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5">default</span>}
                      </td>
                      <td>
                        <StatusPill tone={w.isActive ? "ok" : "neutral"}>{w.isActive ? "Aktiv" : "Inaktiv"}</StatusPill>
                      </td>
                      <td data-testid={`cell-warehouse-frontname-${w.code}`}>
                        {w.frontName ? (
                          <span className="text-slate-800">{w.frontName}</span>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">— ingen —</span>
                        )}
                      </td>
                      <td>
                        <div className="flex items-center gap-2">
                          <select
                            className="border border-slate-200 px-2 py-1 text-sm min-w-[180px] disabled:opacity-50"
                            value={w.frontId ?? ""}
                            disabled={frontsQ.isLoading || (setFrontMut.isPending && setFrontMut.variables?.warehouseId === w.id)}
                            onChange={(e) => {
                              const next = e.target.value || null;
                              setFrontMut.mutate({ warehouseId: w.id, frontId: next });
                            }}
                            data-testid={`select-warehouse-front-${w.code}`}
                          >
                            <option value="">— Default-front (arves) —</option>
                            {(frontsQ.data ?? []).map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.name}{f.isDefault ? " (default)" : ""}{f.isActive === false ? " — inaktiv" : ""}
                              </option>
                            ))}
                          </select>
                          {linkedFront && (
                            <span className="text-[11px] text-slate-500" data-testid={`text-warehouse-front-${w.code}`}>
                              → {linkedFront.slug}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
        {setFrontMut.isError && (
          <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 mt-2" data-testid="error-warehouse-front">
            Kunne ikke oppdatere front: {(setFrontMut.error as Error).message}
          </div>
        )}
      </Card>

      <RerouteSettingsCard fronts={frontsQ.data ?? []} />

      <Card
        title="Lager pr. lokasjon"
        subtitle={matrix ? t("lager.matrixRowsLengthSkuEr", { matrixwarehousesleng: matrix.warehouses.length }) : "Henter…"}
        className="col-span-12"
        action={
          <button
            className={`text-sm ${accent.bg} text-white px-3 py-1.5`}
            onClick={() => setShowTransfer(true)}
            disabled={!matrix || matrix.warehouses.length < 2}
            data-testid="btn-ny-transfer"
          >{"+ Ny overføring"}</button>
        }
      >
        {matrixQ.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-matrix-loading">Henter lager-matrise…</div>}
        {matrixQ.error && <div className="text-sm text-rose-700 px-3 py-2" data-testid="state-matrix-error">Kunne ikke hente: {(matrixQ.error as Error).message}</div>}
        {matrix && matrix.rows.length === 0 && (
          <AdminEmptyState />
        )}
        {/* Task #1885 — aria-live varsler skjermlesere når rader oppdateres
            (terskel-endringer, transfer-mottak); role=grid + role=row gir
            tastatur-navigasjon kontekst for AT-brukere. */}
        <div
          className="sr-only"
          aria-live="polite"
          aria-atomic="true"
          data-testid="matrix-aria-live"
        >
          {matrix
            ? `Lager-matrise oppdatert: ${matrix.rows.length} produkter på tvers av ${matrix.warehouses.length} lokasjoner.`
            : ""}
        </div>
        {matrix && matrix.rows.length > 0 && (
          <div className="overflow-x-auto">
            <table
              className="w-full text-sm"
              role="grid"
              aria-label={`Lager-matrise med ${matrix.rows.length} produkter og ${matrix.warehouses.length} lokasjoner`}
              aria-rowcount={Math.min(matrix.rows.length, 50) + 1}
              aria-colcount={3 + matrix.warehouses.length}
            >
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr role="row">
                  <th role="columnheader" className="text-left py-2">SKU</th>
                  <th role="columnheader" className="text-left">Produkt</th>
                  {matrix.warehouses.map((w) => <th role="columnheader" key={w.id} className="text-right">{w.code}</th>)}
                  <th role="columnheader" className="text-right">Sum</th>
                  <th role="columnheader" className="text-right" title="Tilgjengelig om 30 dager: lager + innkommende (ETA ≤ 30d) − forecast P50 30d">Tilg. 30d</th>
                  <th role="columnheader" className="text-right" title="Lagerterskel — varslingsgrense per SKU">Terskel</th>
                </tr>
              </thead>
              <tbody>
                {matrix.rows.slice(0, 50).map((r, rowIdx) => {
                  const isBelow = (r.totalStock ?? 0) <= (r.threshold ?? 0);
                  const avail = availabilityBySku.get(r.sku);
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
                          onActivate={() => setValgtProdukt(buildProduktRecord({ id: r.sku, navn: r.productName, sku: r.sku }), r.sku)}
                        />
                        <span>{r.productName}</span>
                      </div>
                    </td>
                    {matrix.warehouses.map((w) => {
                      const cell = r.perWarehouse.find((c) => c.warehouseId === w.id);
                      return <td key={w.id} className="text-right tabular-nums" data-testid={`cell-${r.sku}-${w.code}`}>{cell?.quantity ?? 0}</td>;
                    })}
                    <td className={`text-right tabular-nums font-medium ${isBelow ? "text-rose-700" : ""}`}>{r.totalStock}</td>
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

      <Card title={"Lager-overføringer"} subtitle={transfersQ.data ? t("lager.transfersLengthOverfoeringer", { count: transfersQ.data.transfers.length }) : "Henter…"} className="col-span-12">
        {transfersQ.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-transfers-loading">Henter…</div>}
        {transfersQ.data && transfersQ.data.transfers.length === 0 && (
          <AdminEmptyState />
        )}
        {transfersQ.data && transfersQ.data.transfers.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr><th className="text-left py-2">Ref</th><th className="text-left">Status</th><th className="text-left">Linjer</th><th className="text-right">Opprettet</th><th className="text-right">Handlinger</th></tr>
            </thead>
            <tbody>
              {transfersQ.data.transfers.map((t) => (
                <tr key={t.id} className="border-b border-slate-50" data-testid={`row-transfer-${t.reference}`}>
                  <td className="py-2 font-mono text-xs">{t.reference}</td>
                  <td>
                    <StatusPill tone={t.status === "received" ? "ok" : t.status === "in_transit" ? "info" : t.status === "cancelled" ? "crit" : "neutral"}>
                      {t.status === "draft" ? "Utkast" : t.status === "in_transit" ? "Underveis" : t.status === "received" ? "Mottatt" : "Kansellert"}
                    </StatusPill>
                  </td>
                  <td className="text-xs text-slate-500">{t.items.map((i) => `${i.sku}×${i.quantity}`).join(", ")}</td>
                  <td className="text-right text-xs text-slate-500">{new Date(t.createdAt).toLocaleString("nb-NO")}</td>
                  <td className="text-right">
                    <div className="flex justify-end gap-2 text-xs">
                      {t.status === "draft" && <button className={`${accent.text} hover:underline`} onClick={() => transferAction.mutate({ id: t.id, action: "ship" })} data-testid={`btn-ship-${t.reference}`}>Send</button>}
                      {t.status === "in_transit" && <button className={`${accent.text} hover:underline`} onClick={() => transferAction.mutate({ id: t.id, action: "receive" })} data-testid={`btn-receive-${t.reference}`}>Motta</button>}
                      {(t.status === "draft" || t.status === "in_transit") && <button className="text-rose-600 hover:underline" onClick={() => transferAction.mutate({ id: t.id, action: "cancel" })} data-testid={`btn-cancel-${t.reference}`}>Kanseller</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <BulkPriceImportCard />

      <LagerHistorikkCard />

      <Card title="Datakilde" subtitle="Hvor henter vi lagerdata fra?" className="col-span-12">
        <div className="text-sm text-slate-600 leading-relaxed space-y-2">
          <p>{"Denne siden viser kun katalog-metadata fra hovedappens products-tabell. Faktiske beholdninger (antall på lager, plassering, etterforsyning, leverandør-ledetid) hentes ikke ennå."}</p>
          <p>{"Lagerdata kommer fra WooCommerce. For å aktivere full lagervisning må vi koble en synkroniseringsjobb som henter"} <code className="bg-slate-100 px-1 rounded">stock_quantity</code> og <code className="bg-slate-100 px-1 rounded">manage_stock</code> per produkt fra Woo-API-et og lagrer dem lokalt.</p>
        </div>
      </Card>
    </NerveShell>
    {valgtLager && <LagerDetaljDrawerOverlay record={valgtLager} onClose={() => setValgtLager(null)} />}
    {valgtProdukt && <ProduktDetaljDrawerOverlay record={valgtProdukt} onClose={() => setValgtProdukt(null)} />}
    {showTransfer && (
      <NyTransferOverlay
        warehouses={warehousesForOverlay}
        onClose={() => setShowTransfer(false)}
        onCreated={() => {
          qc.invalidateQueries({ queryKey: ["/api/admin/inventory/transfers"] });
          qc.invalidateQueries({ queryKey: ["/api/admin/inventory/by-warehouse"] });
        }}
      />
    )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Task #1884 — Two-step bulk price import med scroll-gated confirm + rollback
// ---------------------------------------------------------------------------
interface BulkPriceDiffEntry {
  sku: string;
  productName: string | null;
  oldPriceOre: number | null;
  newPriceOre: number | null;
  kind: "increase" | "decrease" | "new" | "unknown" | "unchanged";
}
interface BulkPriceDraft {
  id: string;
  filename: string | null;
  fileHash: string | null;
  status: "draft" | "applied" | "expired" | "cancelled" | "reversed";
  rowsTotal: number;
  rowsChanged: number;
  rowsApplied: number;
  diff: BulkPriceDiffEntry[];
  createdBy: string | null;
  expiresAt: string | null;
  appliedAt: string | null;
  rollbackUntil: string | null;
  reversesId: string | null;
  reversedById: string | null;
  notes: string | null;
  createdAt: string;
}

function fmtOreAsKr(ore: number | null): string {
  if (ore == null) return "—";
  return new Intl.NumberFormat("nb-NO", { style: "currency", currency: "NOK" }).format(ore / 100);
}

function BulkPriceImportCard() {
  const qc = useQueryClient();
  const [draftPreview, setDraftPreview] = useState<{
    id: string;
    fileHash: string;
    diff: BulkPriceDiffEntry[];
    rowsTotal: number;
    rowsChanged: number;
    expiresAt: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const draftsQ = useQuery<{ drafts: BulkPriceDraft[] }>({
    queryKey: ["/api/admin/inventory/bulk-price-imports"],
    queryFn: async () => {
      const r = await fetch("/api/admin/inventory/bulk-price-imports", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });

  const uploadMut = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      const r = await fetch("/api/admin/inventory/bulk-price-imports", {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `${r.status}`);
      return r.json() as Promise<{
        id: string;
        fileHash: string;
        diff: BulkPriceDiffEntry[];
        rowsTotal: number;
        rowsChanged: number;
        expiresAt: string;
      }>;
    },
    onSuccess: (d) => {
      setError(null);
      setDraftPreview(d);
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/bulk-price-imports"] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const onFile = useCallback((file: File | undefined) => {
    if (!file) return;
    setError(null);
    uploadMut.mutate(file);
  }, [uploadMut]);

  const rollbackMut = useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(`/api/admin/inventory/bulk-price-imports/${id}/rollback`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `${r.status}`);
      return r.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/inventory/bulk-price-imports"] }),
    onError: (e: Error) => setError(e.message),
  });

  const drafts = draftsQ.data?.drafts ?? [];

  return (
    <Card
      title="Bulk-pris-import"
      subtitle="Last opp Excel/CSV → forhåndsvis diff → bekreft. 7 dagers rollback-vindu."
      className="col-span-12"
    >
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <label
            className="inline-flex items-center gap-2 px-3 py-1.5 text-xs border border-slate-300 rounded bg-white hover:bg-slate-50 cursor-pointer"
            data-testid="button-bulk-price-upload"
          >
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => onFile(e.target.files?.[0])}
              disabled={uploadMut.isPending}
              data-testid="input-bulk-price-file"
            />
            {uploadMut.isPending ? "Laster opp …" : "Last opp prisfil"}
          </label>
          <a
            href="/api/admin/inventory/bulk-price/export"
            className="text-xs text-slate-600 underline"
            data-testid="link-bulk-price-export"
          >
            Last ned mal (gjeldende priser)
          </a>
          {error && (
            <span className="text-xs text-rose-600" data-testid="text-bulk-price-error">{error}</span>
          )}
        </div>

        {drafts.length === 0 ? (
          <div className="text-xs text-slate-500" data-testid="state-bulk-price-empty">Ingen tidligere imports.</div>
        ) : (
          <table className="w-full text-xs">
            <thead className="text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-100">
              <tr>
                <th className="text-left py-1.5">Fil</th>
                <th className="text-left">Status</th>
                <th className="text-right">Rader</th>
                <th className="text-right">Endret</th>
                <th className="text-right">Applied</th>
                <th className="text-left">Av</th>
                <th className="text-right">Tid</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {drafts.map((d) => {
                const canRollback =
                  d.status === "applied" &&
                  !d.reversedById &&
                  !d.reversesId &&
                  d.rollbackUntil != null &&
                  new Date(d.rollbackUntil).getTime() > Date.now();
                return (
                  <tr key={d.id} className="border-b border-slate-50" data-testid={`row-bulk-price-${d.id}`}>
                    <td className="py-1.5 font-mono text-[10px]">{d.filename ?? d.id.slice(0, 8)}</td>
                    <td>
                      <StatusPill
                        tone={
                          d.status === "applied"
                            ? "ok"
                            : d.status === "draft"
                              ? "info"
                              : d.status === "reversed"
                                ? "warn"
                                : "neutral"
                        }
                      >
                        {d.status}
                      </StatusPill>
                    </td>
                    <td className="text-right tabular-nums">{d.rowsTotal}</td>
                    <td className="text-right tabular-nums">{d.rowsChanged}</td>
                    <td className="text-right tabular-nums">{d.rowsApplied}</td>
                    <td className="text-slate-500">{d.createdBy ?? "—"}</td>
                    <td className="text-right text-slate-500">{new Date(d.createdAt).toLocaleString("nb-NO")}</td>
                    <td className="text-right">
                      {canRollback && (
                        <button
                          className="text-rose-600 hover:underline disabled:opacity-50"
                          onClick={() => {
                            if (confirm("Rull tilbake denne pris-importen?")) rollbackMut.mutate(d.id);
                          }}
                          disabled={rollbackMut.isPending}
                          data-testid={`button-rollback-${d.id}`}
                        >
                          Rull tilbake
                        </button>
                      )}
                      {d.reversedById && <span className="text-[10px] text-slate-400">rullet tilbake</span>}
                      {d.reversesId && <span className="text-[10px] text-slate-400">reverse</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {draftPreview && (
          <BulkPriceConfirmModal
            preview={draftPreview}
            onClose={() => setDraftPreview(null)}
            onApplied={() => {
              setDraftPreview(null);
              qc.invalidateQueries({ queryKey: ["/api/admin/inventory/bulk-price-imports"] });
              qc.invalidateQueries({ queryKey: ["/api/admin/inventory/by-warehouse"] });
            }}
          />
        )}
      </div>
    </Card>
  );
}

function BulkPriceConfirmModal({
  preview,
  onClose,
  onApplied,
}: {
  preview: { id: string; fileHash: string; diff: BulkPriceDiffEntry[]; rowsTotal: number; rowsChanged: number; expiresAt: string };
  onClose: () => void;
  onApplied: () => void;
}) {
  const [scrolledToBottom, setScrolledToBottom] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const grouped = useMemo(() => {
    const groups: Record<BulkPriceDiffEntry["kind"], BulkPriceDiffEntry[]> = {
      increase: [], decrease: [], new: [], unknown: [], unchanged: [],
    };
    for (const d of preview.diff) groups[d.kind].push(d);
    return groups;
  }, [preview.diff]);

  // IntersectionObserver-pattern: en sentinel i bunnen flipper "scrolled"
  // når den blir synlig. Holder Confirm-knappen disabled inntil admin
  // har sett alle radene — sikrer informert samtykke før prisendring.
  const sentinelRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const obs = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) setScrolledToBottom(true);
    }, { threshold: 0.5 });
    obs.observe(node);
  }, []);

  const onConfirm = async () => {
    setConfirming(true);
    setErr(null);
    try {
      const r = await fetch(`/api/admin/inventory/bulk-price-imports/${preview.id}/confirm`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileHash: preview.fileHash }),
      });
      if (!r.ok) {
        const e = await r.json().catch(() => ({}));
        throw new Error(e.error || `${r.status}`);
      }
      onApplied();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setConfirming(false);
    }
  };

  const exportDiff = () => {
    const headers = ["SKU", "Produktnavn", "Gammel pris", "Ny pris", "Type"];
    const rows = preview.diff.map((d) => [
      d.sku,
      d.productName ?? "",
      d.oldPriceOre != null ? (d.oldPriceOre / 100).toFixed(2) : "",
      d.newPriceOre != null ? (d.newPriceOre / 100).toFixed(2) : "",
      d.kind,
    ]);
    const csv = [headers, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bulk-pris-diff-${preview.id.slice(0, 8)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderGroup = (label: string, kind: BulkPriceDiffEntry["kind"], tone: string) => {
    const items = grouped[kind];
    if (items.length === 0) return null;
    return (
      <div className="space-y-1" data-testid={`group-${kind}`}>
        <div className={`text-xs font-semibold uppercase tracking-wider ${tone}`}>{label} ({items.length})</div>
        <table className="w-full text-xs">
          <thead className="text-[10px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="text-left py-1">SKU</th>
              <th className="text-left">Produkt</th>
              <th className="text-right">Før</th>
              <th className="text-right">Etter</th>
            </tr>
          </thead>
          <tbody>
            {items.map((d) => (
              <tr key={`${kind}-${d.sku}`} className="border-b border-slate-50" data-testid={`row-diff-${d.sku}`}>
                <td className="py-1 font-mono text-[10px]">{d.sku}</td>
                <td>{d.productName ?? <span className="text-slate-400">(ukjent)</span>}</td>
                <td className="text-right tabular-nums">{fmtOreAsKr(d.oldPriceOre)}</td>
                <td className="text-right tabular-nums font-medium">{fmtOreAsKr(d.newPriceOre)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={onClose}
      data-testid="overlay-bulk-price-confirm"
    >
      <div
        className="bg-white rounded-lg max-w-4xl w-full max-h-[90vh] flex flex-col shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">Bekreft pris-import</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {preview.rowsTotal} rader, {preview.rowsChanged} endringer · utløper{" "}
              {new Date(preview.expiresAt).toLocaleString("nb-NO")}
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600" data-testid="button-bulk-price-close">✕</button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5" data-testid="scroll-bulk-price-diff">
          {renderGroup("Pris opp", "increase", "text-rose-700")}
          {renderGroup("Pris ned", "decrease", "text-emerald-700")}
          {renderGroup("Ny SKU", "new", "text-sky-700")}
          {renderGroup("Ukjent SKU (ignoreres)", "unknown", "text-amber-700")}
          {grouped.unchanged.length > 0 && (
            <div className="text-[11px] text-slate-400">
              {grouped.unchanged.length} rader uendret (vises ikke).
            </div>
          )}
          <div ref={sentinelRef} className="h-1" data-testid="sentinel-bulk-price-bottom" />
        </div>

        <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between bg-slate-50">
          <button onClick={exportDiff} className="text-xs text-slate-600 underline" data-testid="button-bulk-price-export-diff">
            Eksporter diff (CSV)
          </button>
          <div className="flex items-center gap-3">
            {!scrolledToBottom && (
              <span className="text-[11px] text-slate-500" data-testid="text-bulk-price-scroll-hint">
                Scroll til bunnen for å bekrefte
              </span>
            )}
            {err && <span className="text-xs text-rose-600" data-testid="text-bulk-price-confirm-error">{err}</span>}
            <button
              onClick={onClose}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded hover:bg-white"
              data-testid="button-bulk-price-cancel"
            >
              Avbryt
            </button>
            <button
              onClick={onConfirm}
              disabled={!scrolledToBottom || confirming}
              className="px-3 py-1.5 text-xs bg-amber-600 text-white rounded hover:bg-amber-700 disabled:opacity-40 disabled:cursor-not-allowed"
              data-testid="button-bulk-price-confirm"
            >
              {confirming ? "Aktiverer …" : `Bekreft ${preview.rowsChanged} endringer`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Task #1886 — Lager-historikk med før/etter-snapshots fra `inventory_event`.
// Viser hvem som endret hva og når, med før/etter-quantity og før/etter-version
// slik at lager-ansvarlig kan rekonstruere lager-tilstand på et gitt tidspunkt.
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

function LagerHistorikkCard() {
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
          ? `${total} hendelse${total === 1 ? "" : "r"} — før/etter-snapshots fra inventory_event`
          : "Før/etter-snapshots fra inventory_event"
      }
      className="col-span-12"
    >
      <div className="flex flex-wrap items-end gap-3 mb-3 text-sm">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] tracking-wider text-slate-500 uppercase">SKU</span>
          <input
            type="text"
            className="border border-slate-200 px-2 py-1 text-sm font-mono w-48"
            placeholder="Filtrer på SKU"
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
                <th className="text-left">Aktør</th>
                <th className="text-left">Årsak</th>
                <th className="text-right">Før</th>
                <th className="text-right">Δ</th>
                <th className="text-right">Etter</th>
                <th className="text-right" title="Optimistic locking version (før → etter)">Versjon</th>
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

// Task #1024 — Per-front lavt-lager-konfig-rad. Henter `alertSettings` for
// fronten, lar admin endre terskel-overstyring, time (Oslo) og frekvens, og
// patcher tilbake. Lagring er pr. rad så feil på én front ikke blokkerer de
// andre.
interface LowStockAlert {
  frequency: "daily" | "weekly" | "off";
  osloHour: number;
  weeklyDay: number;
  minThresholdOverride: number | null;
  // Task #1475 — Per-front SKU-eksklusjoner. SKU-er i denne lista filtreres
  // ut av lavt-lager-aggregatet i scheduleren slik at kampanje-/utgående-
  // varianter som bevisst kjøres tomme ikke gir støy i e-postene.
  excludedSkus: string[];
}
interface InventorySkuLite { sku: string; productName: string | null; qty: number }
const WEEKDAYS = ["Søn", "Man", "Tir", "Ons", "Tor", "Fre", "Lør"];

function FrontAlertSettingsRow({ front }: { front: FrontLite }) {
  const qc = useQueryClient();
  const cfgQ = useQuery<{ frontId: string; lowStock: LowStockAlert }>({
    queryKey: [`/api/admin/fronts/${front.id}/alert-settings`],
    queryFn: async () => {
      const r = await fetch(`/api/admin/fronts/${front.id}/alert-settings`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const [draft, setDraft] = useState<LowStockAlert | null>(null);
  const current = draft ?? cfgQ.data?.lowStock ?? null;
  const dirty = draft !== null && cfgQ.data && JSON.stringify(draft) !== JSON.stringify(cfgQ.data.lowStock);
  const saveMut = useMutation({
    mutationFn: async (next: LowStockAlert) => {
      const r = await fetch(`/api/admin/fronts/${front.id}/alert-settings`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lowStock: next }),
      });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/fronts/${front.id}/alert-settings`] });
      setDraft(null);
    },
  });

  const update = (patch: Partial<LowStockAlert>) => {
    if (!current) return;
    setDraft({ ...current, ...patch });
  };

  return (
    <div className="border border-slate-200 px-3 py-2 flex flex-wrap items-center gap-3" data-testid={`row-alert-${front.slug}`}>
      <div className="min-w-[140px]">
        <div className="text-sm font-medium text-slate-800">{front.name}</div>
        <div className="text-[11px] text-slate-500 font-mono">
          {front.slug}{front.isDefault ? " · default" : ""}{front.isActive === false ? " · inaktiv" : ""}
        </div>
      </div>
      {cfgQ.isLoading && <div className="text-xs text-slate-500">Henter…</div>}
      {cfgQ.isError && <div className="text-xs text-rose-700">Feil: {(cfgQ.error as Error).message}</div>}
      {current && (
        <>
          <label className="text-xs text-slate-600 flex items-center gap-1.5">
            Frekvens
            <select
              className="border border-slate-200 px-2 py-1 text-xs"
              value={current.frequency}
              onChange={(e) => update({ frequency: e.target.value as LowStockAlert["frequency"] })}
              data-testid={`select-alert-freq-${front.slug}`}
            >
              <option value="daily">Daglig</option>
              <option value="weekly">Ukentlig</option>
              <option value="off">Av</option>
            </select>
          </label>
          <label className="text-xs text-slate-600 flex items-center gap-1.5">
            Time (Oslo)
            <select
              className="border border-slate-200 px-2 py-1 text-xs disabled:opacity-50"
              value={current.osloHour}
              disabled={current.frequency === "off"}
              onChange={(e) => update({ osloHour: Number(e.target.value) })}
              data-testid={`select-alert-hour-${front.slug}`}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-slate-600 flex items-center gap-1.5">
            Ukedag
            <select
              className="border border-slate-200 px-2 py-1 text-xs disabled:opacity-50"
              value={current.weeklyDay}
              disabled={current.frequency !== "weekly"}
              onChange={(e) => update({ weeklyDay: Number(e.target.value) })}
              data-testid={`select-alert-day-${front.slug}`}
            >
              {WEEKDAYS.map((label, idx) => (
                <option key={idx} value={idx}>{label}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-slate-600 flex items-center gap-1.5">
            Min. terskel
            <input
              type="number"
              min={0}
              max={10000}
              className="w-20 border border-slate-200 px-2 py-1 text-xs disabled:opacity-50"
              value={current.minThresholdOverride ?? ""}
              placeholder="—"
              disabled={current.frequency === "off"}
              onChange={(e) => {
                const v = e.target.value.trim();
                update({ minThresholdOverride: v === "" ? null : Math.max(0, Math.floor(Number(v) || 0)) });
              }}
              data-testid={`input-alert-threshold-${front.slug}`}
            />
          </label>
          {/* Task #1475 — Ekskluder spesifikke SKU-er fra varselet. */}
          <ExcludedSkusPicker
            front={front}
            value={current.excludedSkus ?? []}
            disabled={current.frequency === "off"}
            onChange={(next) => update({ excludedSkus: next })}
          />
          <div className="ml-auto flex items-center gap-2">
            {saveMut.isError && (
              <span className="text-[11px] text-rose-700" data-testid={`error-alert-${front.slug}`}>
                {(saveMut.error as Error).message}
              </span>
            )}
            <button
              type="button"
              className="text-xs border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-40"
              onClick={() => setDraft(null)}
              disabled={!dirty || saveMut.isPending}
              data-testid={`btn-alert-cancel-${front.slug}`}
            >
              Forkast
            </button>
            <button
              type="button"
              className="text-xs bg-blue-600 text-white px-2 py-1 disabled:opacity-40"
              onClick={() => draft && saveMut.mutate(draft)}
              disabled={!dirty || saveMut.isPending}
              data-testid={`btn-alert-save-${front.slug}`}
            >
              {saveMut.isPending ? "Lagrer…" : "Lagre"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// Task #1475 — Multiselect for SKU-er som skal ekskluderes fra lavt-lager-
// varselet for fronten. Henter SKU-er via /api/admin/fronts/:id/inventory-skus
// (som speiler scheduler-spørringen) slik at admin ser eksakt hvilke
// SKU-er som er aktuelle. Manuell SKU-input er også tillatt for SKU-er
// som ennå ikke har stock_per_warehouse-rad (kommende kampanje-SKU).
function ExcludedSkusPicker({
  front,
  value,
  disabled,
  onChange,
}: {
  front: FrontLite;
  value: string[];
  disabled: boolean;
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [manualSku, setManualSku] = useState("");
  const skusQ = useQuery<{ frontId: string; skus: InventorySkuLite[] }>({
    queryKey: [`/api/admin/fronts/${front.id}/inventory-skus`],
    queryFn: async () => {
      const r = await fetch(`/api/admin/fronts/${front.id}/inventory-skus`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
    enabled: open,
  });

  const selected = new Set(value);
  const skus = skusQ.data?.skus ?? [];
  const filtered = filter.trim()
    ? skus.filter((s) => {
        const q = filter.trim().toLowerCase();
        return (
          s.sku.toLowerCase().includes(q) ||
          (s.productName ?? "").toLowerCase().includes(q)
        );
      })
    : skus;

  // Sørger for at SKU-er som er valgt men ikke (lenger) finnes i lager-
  // listen fortsatt vises som chips slik at admin kan fjerne dem.
  const orphanSelected = value.filter((s) => !skus.some((k) => k.sku === s));

  const toggle = (sku: string) => {
    if (selected.has(sku)) onChange(value.filter((s) => s !== sku));
    else onChange([...value, sku]);
  };

  const addManual = () => {
    const trimmed = manualSku.trim();
    if (!trimmed) return;
    if (!selected.has(trimmed)) onChange([...value, trimmed]);
    setManualSku("");
  };

  return (
    <div className="text-xs text-slate-600 relative" data-testid={`excluded-skus-${front.slug}`}>
      <button
        type="button"
        className="border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        data-testid={`btn-excluded-skus-${front.slug}`}
      >
        Ekskluder SKU
        <span className="bg-slate-100 text-slate-700 text-[10px] px-1.5 py-0.5 rounded" data-testid={`count-excluded-skus-${front.slug}`}>
          {value.length}
        </span>
      </button>
      {open && (
        <div
          className="absolute z-20 top-full mt-1 right-0 bg-white border border-slate-200 shadow-lg w-80 max-h-96 flex flex-col"
          data-testid={`panel-excluded-skus-${front.slug}`}
        >
          <div className="p-2 border-b border-slate-100 flex items-center gap-2">
            <input
              type="text"
              className="flex-1 border border-slate-200 px-2 py-1 text-xs"
              placeholder={"Søk SKU eller produkt…"}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              data-testid={`input-search-skus-${front.slug}`}
            />
            <button
              type="button"
              className="text-[11px] text-slate-500 hover:text-slate-800 underline"
              onClick={() => setOpen(false)}
              data-testid={`btn-close-excluded-skus-${front.slug}`}
            >Lukk</button>
          </div>
          {value.length > 0 && (
            <div className="px-2 py-1.5 border-b border-slate-100 flex flex-wrap gap-1">
              {value.map((s) => (
                <span
                  key={s}
                  className="inline-flex items-center gap-1 bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-mono"
                  data-testid={`chip-excluded-${front.slug}-${s}`}
                >
                  {s}
                  <button
                    type="button"
                    className="text-amber-700 hover:text-amber-900"
                    onClick={() => toggle(s)}
                    data-testid={`btn-chip-remove-${front.slug}-${s}`}
                    aria-label={`Fjern ${s}`}
                  >×</button>
                </span>
              ))}
              <button
                type="button"
                className="text-[10px] text-slate-500 hover:text-rose-700 underline ml-1"
                onClick={() => onChange([])}
                data-testid={`btn-clear-excluded-${front.slug}`}
              >{"Tøm"}</button>
            </div>
          )}
          <div className="overflow-y-auto flex-1">
            {skusQ.isLoading && <div className="px-2 py-3 text-slate-500">Henter SKU-er…</div>}
            {skusQ.isError && <div className="px-2 py-3 text-rose-700">Kunne ikke hente SKU-er.</div>}
            {skusQ.data && filtered.length === 0 && (
              <div className="px-2 py-3 text-slate-400">Ingen SKU-er funnet.</div>
            )}
            {orphanSelected
              .filter((s) => !filter.trim() || s.toLowerCase().includes(filter.trim().toLowerCase()))
              .map((s) => (
                <label
                  key={`orphan-${s}`}
                  className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 cursor-pointer border-b border-slate-50"
                  data-testid={`option-sku-${front.slug}-${s}`}
                >
                  <input
                    type="checkbox"
                    checked
                    onChange={() => toggle(s)}
                  />
                  <span className="font-mono text-[11px] text-slate-700">{s}</span>
                  <span className="text-[10px] text-slate-400 italic ml-auto">manuell</span>
                </label>
              ))}
            {filtered.map((s) => (
              <label
                key={s.sku}
                className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 cursor-pointer border-b border-slate-50"
                data-testid={`option-sku-${front.slug}-${s.sku}`}
              >
                <input
                  type="checkbox"
                  checked={selected.has(s.sku)}
                  onChange={() => toggle(s.sku)}
                />
                <span className="font-mono text-[11px] text-slate-700">{s.sku}</span>
                <span className="text-[11px] text-slate-500 truncate flex-1">{s.productName ?? "—"}</span>
                <span className="text-[10px] text-slate-400 tabular-nums">{s.qty}</span>
              </label>
            ))}
          </div>
          <div className="p-2 border-t border-slate-100 flex items-center gap-1">
            <input
              type="text"
              className="flex-1 border border-slate-200 px-2 py-1 text-xs font-mono"
              placeholder="Legg til SKU manuelt…"
              value={manualSku}
              onChange={(e) => setManualSku(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addManual(); } }}
              data-testid={`input-manual-sku-${front.slug}`}
            />
            <button
              type="button"
              className="text-xs border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-40"
              disabled={!manualSku.trim()}
              onClick={addManual}
              data-testid={`btn-add-manual-sku-${front.slug}`}
            >Legg til</button>
          </div>
        </div>
      )}
    </div>
  );
}

// Task #167 — Inline-editor for `low_stock_threshold` per SKU. Holder lokal
// `draft`-state slik at admin kan justere uten å trigge PATCH per tastetrykk;
// lagring skjer på blur eller Enter. Escape avbryter og tilbakestiller. Input-
// feltet er deaktivert mens lagring pågår.
function ThresholdEditor({ sku, value, onSave }: { sku: string; value: number; onSave: (next: number) => Promise<unknown> }) {
  const [draft, setDraft] = useState<string>(String(value));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);

  // Sync ekstern verdi (etter refetch eller successfull PATCH) til draft når
  // brukeren ikke er midt i en redigering. Uten denne ville draft beholde
  // den gamle verdien hvis terskelen endres et annet sted (f.eks. en annen
  // admin) mens raden allerede er montert.
  useEffect(() => {
    if (!focused && !saving) {
      setDraft(String(value));
    }
  }, [value, focused, saving]);

  const dirty = draft !== String(value);

  const commit = async () => {
    setError(null);
    const n = Number(draft);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
      setError("Må være et heltall ≥ 0");
      setDraft(String(value));
      return;
    }
    if (n === value) return;
    setSaving(true);
    try {
      await onSave(n);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setDraft(String(value));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="inline-flex items-center gap-1 justify-end">
      <input
        type="number"
        min={0}
        step={1}
        className="w-16 border border-slate-200 px-1.5 py-0.5 text-right text-xs tabular-nums disabled:opacity-50"
        value={draft}
        disabled={saving}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); void commit(); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); }
          if (e.key === "Escape") { e.preventDefault(); setDraft(String(value)); (e.target as HTMLInputElement).blur(); }
        }}
        aria-label={`Lagerterskel for ${sku}`}
        title={error ?? (dirty ? "Trykk Enter eller klikk utenfor for å lagre" : "Lagerterskel — varslingsgrense")}
        data-testid={`input-threshold-${sku}`}
      />
      {saving && <span className="text-[10px] text-slate-400" data-testid={`state-threshold-saving-${sku}`}>…</span>}
      {error && !saving && <span className="text-[10px] text-rose-600" title={error} data-testid={`error-threshold-${sku}`}>!</span>}
    </div>
  );
}
