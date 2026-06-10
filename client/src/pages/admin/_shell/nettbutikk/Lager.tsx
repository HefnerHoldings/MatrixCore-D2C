import { useCallback, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, ACCENTS, useNerveNavSelect } from "../shared/_shell";
import { HubTabs, LAGER_HUB_TABS } from "../shared/HubTabs";
import { LagerDetaljDrawerOverlay, LagerRecord } from "./LagerDetaljDrawer";
import { ProduktDetaljDrawerOverlay, ProduktRecord, buildProduktRecord } from "./ProduktDetaljDrawer";
import { useOverlayParam } from "../shared/useOverlayParam";
import { useProductStats, useWooSyncStatus } from "@/hooks/useAdminApi";
import { AdminEmptyState } from "../shared/_states";
import { useTranslation } from "react-i18next";
import type { FrontLite, MatrixResponse } from "./Lager/types";
import { NyTransferOverlay } from "./Lager/NyTransferOverlay";
import { BulkPriceImportCard } from "./Lager/BulkPriceImport";
import { LagerHistorikkCard } from "./Lager/LagerHistorikk";
import { FrontAlertSettingsRow } from "./Lager/FrontAlertSettings";
import { StockOutRiskCard } from "./Lager/StockOutRiskCard";
import { BalancingSuggestionsCard } from "./Lager/BalancingSuggestionsCard";
import { ForecastAccuracyCard } from "./Lager/ForecastAccuracyCard";
import { LokasjonerCard } from "./Lager/LokasjonerCard";
import { MatrixCard } from "./Lager/MatrixCard";
import { TransfersCard } from "./Lager/TransfersCard";
import { KatalogStatusCard } from "./Lager/KatalogStatusCard";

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
  const frontsQ = useQuery<FrontLite[]>({
    queryKey: ["/api/admin/fronts"],
    queryFn: async () => {
      const r = await fetch("/api/admin/fronts", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });

  const matrix = matrixQ.data;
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
    ? t("lager.syncfailuresLast", { syncfailuresLast24h: sync.failuresLast24h })
    : sync?.connected
    ? "OK"
    : "kobling pågår";
  const lagerKoblingTone: "up" | "down" | "neutral" =
    sync && sync.failuresLast24h > 0 ? "down" : sync?.connected ? "up" : "neutral";

  // Task #1973 — resolveLager populerer reserved/available/inTransit fra matrix
  // slik at drawer kan vise "Ledig nå"-bryllup.
  const resolveLager = useCallback((id: string): LagerRecord | null => {
    const matrixRow = matrix?.rows.find((r) => r.sku === id);
    if (!matrixRow) {
      return {
        sku: id,
        produkt: id,
        beholdning: 0,
        maks: 0,
        lager: matrix?.warehouses[0]?.name ?? null,
        warehouseId: matrix?.warehouses[0]?.id ?? null,
        hastighet: "—",
        eta: "—",
        kritisk: false,
      };
    }
    const warehouseWithStock = matrixRow.perWarehouse.find((c) => c.quantity > 0);
    const warehouseId =
      warehouseWithStock?.warehouseId ??
      matrixRow.perWarehouse[0]?.warehouseId ??
      matrix?.warehouses[0]?.id ??
      null;
    const warehouseName =
      matrix?.warehouses.find((w) => w.id === warehouseId)?.name ?? null;
    const totalReserved = matrixRow.perWarehouse.reduce((a, c) => a + (c.reserved ?? 0), 0);
    const totalInTransit = matrixRow.perWarehouse.reduce((a, c) => a + (c.inTransit30d ?? 0), 0);
    const totalAvailable = Math.max(0, matrixRow.totalStock - totalReserved);
    // Task #2240 — Bygg ekte fordeling fra matrix.perWarehouse + warehouse-
    // navn-oppslag, så drawer viser ekte lokasjons-fordeling i stedet for
    // den tidligere hardkodede ["Oslo","Bergen","Trondheim"]-mocken.
    const fordeling = matrixRow.perWarehouse
      .filter((c) => (c.quantity ?? 0) > 0)
      .map((c) => ({
        lokasjon:
          matrix?.warehouses.find((w) => w.id === c.warehouseId)?.name ?? c.warehouseId,
        antall: c.quantity,
      }));
    return {
      sku: matrixRow.sku,
      produkt: matrixRow.productName,
      beholdning: matrixRow.totalStock,
      maks: 0,
      lager: warehouseName,
      warehouseId,
      hastighet: "—",
      eta: "—",
      kritisk: matrixRow.totalStock <= (matrixRow.threshold ?? 0),
      reserved: totalReserved,
      available: totalAvailable,
      inTransit30d: totalInTransit,
      fordeling,
    };
  }, [matrix]);
  const [valgtLager, setValgtLager] = useOverlayParam<LagerRecord>("lager", resolveLager);

  const resolveProdukt = useCallback((id: string): ProduktRecord | null => {
    const m = matrix?.rows.find((r) => r.sku === id);
    if (m) return buildProduktRecord({ id: m.sku, navn: m.productName, sku: m.sku });
    return null;
  }, [matrix]);
  const [valgtProdukt, setValgtProdukt] = useOverlayParam<ProduktRecord>("produkt", resolveProdukt);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Lager"]}
      pageTitle={t("inventory.page.title")}
      pageSubtitle={t("inventory.page.subtitle")}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-importer-leverandor">↧ Importer fra leverandør</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 opacity-50 cursor-not-allowed`} disabled data-testid="btn-bestill-alle">+ Bestill alle kritiske</button>
        </>
      }
    >
      <HubTabs activeId="lager" tabs={LAGER_HUB_TABS} />
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Lager</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
          {stats ? t("lager.statsTotal", { count: stats.total }) : "Henter katalog…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="TOTALT SKUer" value={stats ? String(stats.total) : "—"} sub="aktive varenummer" delta={stats ? `${stats.active} publisert` : "henter…"} deltaTone="neutral" icon="▦" />
        <KpiCard accent={accent} label="UTGÅTT" value={stats ? String(stats.archived) : "—"} sub="ute av sortiment" delta={stats && stats.archived > 0 ? "se nedenfor" : "ingen"} deltaTone="neutral" icon="◯" />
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

      <KatalogStatusCard
        onOpenLager={(rec, slug) => setValgtLager(rec, slug)}
        onOpenProdukt={(rec, slug) => setValgtProdukt(rec, slug)}
      />

      {/* Task #1024 — Per-front lavt-lager-varslings-konfig. */}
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
          slik at en front med høyere overstyring varsles tidligere. Standard er daglig 06:00 Oslo.
        </p>
      </Card>

      {matrixQ.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-locations-loading">Henter lokasjoner…</div>}
      {matrixQ.error && (
        <div className="text-sm text-rose-700 px-3 py-2 flex items-center gap-3" data-testid="state-locations-error">
          <span>Kunne ikke hente lokasjoner: {(matrixQ.error as Error).message}</span>
          <button
            type="button"
            className="text-xs border border-rose-300 px-2 py-1 rounded hover:bg-rose-50"
            onClick={() => matrixQ.refetch()}
            data-testid="btn-retry-locations"
          >Prøv igjen</button>
        </div>
      )}
      {matrix && <LokasjonerCard matrix={matrix} fronts={frontsQ.data ?? []} onRefetch={() => { matrixQ.refetch(); }} />}

      <RerouteSettingsCard fronts={frontsQ.data ?? []} />

      {matrixQ.error && <div className="text-sm text-rose-700 px-3 py-2" data-testid="state-matrix-error">Kunne ikke hente: {(matrixQ.error as Error).message}</div>}
      {matrix && (
        <MatrixCard
          matrix={matrix}
          onOpenProdukt={(rec, slug) => setValgtProdukt(rec, slug)}
          onNewTransfer={() => setShowTransfer(true)}
        />
      )}

      <StockOutRiskCard />
      <BalancingSuggestionsCard />
      <ForecastAccuracyCard />
      <TransfersCard />
      <BulkPriceImportCard />
      <LagerHistorikkCard />

      <Card title="Datakilde" subtitle="Hvor henter vi lagerdata fra?" className="col-span-12">
        <div className="text-sm text-slate-600 leading-relaxed space-y-2">
          <p>Beholdning og lokasjons-fordeling hentes fra <code className="bg-slate-100 px-1 rounded">/api/admin/inventory/by-warehouse</code> (sannhetskilde i Postgres). Lokasjoner administreres via <code className="bg-slate-100 px-1 rounded">/api/admin/warehouses</code>.</p>
          <p>Leverandør-ledetid og innkjøps-historikk per SKU er ikke koblet inn i drawer-en ennå — disse seksjonene viser tom-state og fylles inn når SKU↔leverandør-bindinger er på plass.</p>
        </div>
      </Card>
    </NerveShell>
    {valgtLager && <LagerDetaljDrawerOverlay record={valgtLager} onClose={() => setValgtLager(null)} />}
    {valgtProdukt && <ProduktDetaljDrawerOverlay record={valgtProdukt} onClose={() => setValgtProdukt(null)} />}
    {showTransfer && (
      <NyTransferOverlay
        warehouses={matrix?.warehouses ?? []}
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
