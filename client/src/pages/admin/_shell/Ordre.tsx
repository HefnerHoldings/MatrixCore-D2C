import { useCallback, useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, Donut, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { NyOrdreModalOverlay } from "./NyOrdreModal";
import { OrdreDetaljDrawerOverlay, OrdreRecord } from "./OrdreDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import { useOrders, useOrderStats, formatNok, formatRelative, customerName, rowKeyboardProps, type OrderRow } from "@/hooks/useAdminApi";

// Plattform-modus styrer hvilke ordre-funksjoner som vises:
//  - woo_only:   skjul "+ Ny manuell ordre" (alle ordre kommer fra Woo)
//  - hybrid:     vis alt + plattform-kolonnen for å skille S/W
//  - standalone: skjul plattform-kolonnen (alle ordre er Matrixcore-native)
type PlatformMode = "woo_only" | "hybrid" | "standalone";

function usePlatformMode(): PlatformMode | null {
  const [mode, setMode] = useState<PlatformMode | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/setup/health", { credentials: "include" })
      .then((r) => r.ok ? r.json() : null)
      .then((d) => {
        if (cancelled || !d) return;
        const m = d.platformMode;
        if (m === "woo_only" || m === "hybrid" || m === "standalone") setMode(m);
        else setMode("hybrid");
      })
      .catch(() => { if (!cancelled) setMode("hybrid"); });
    return () => { cancelled = true; };
  }, []);
  return mode;
}

const accent = ACCENTS.blue;

const nav = nettbutikkNav("ordre");

const PENDING_STATUSES = new Set(["pending", "woo_created", "processing"]);
const SENT_STATUSES = new Set(["completed", "shipped", "delivered"]);
const CANCELLED_STATUSES = new Set(["cancelled", "refunded", "fraud_held", "failed", "woo_failed", "woo_failed_permanent"]);

function statusLabel(s: string): "Ny" | "Behandles" | "Sendt" | "Levert" | "Returnert" | "Avbrutt" {
  if (s === "pending") return "Ny";
  if (s === "woo_created" || s === "processing") return "Behandles";
  if (s === "shipped") return "Sendt";
  if (s === "completed" || s === "delivered") return "Levert";
  if (s === "refunded") return "Returnert";
  if (CANCELLED_STATUSES.has(s)) return "Avbrutt";
  return "Behandles";
}

function statusTone(s: string): "info" | "warn" | "ok" | "neutral" | "crit" {
  if (s === "pending") return "info";
  if (s === "woo_created" || s === "processing") return "warn";
  if (s === "shipped") return "ok";
  if (s === "completed" || s === "delivered") return "neutral";
  if (CANCELLED_STATUSES.has(s)) return "crit";
  return "neutral";
}

function platformOf(o: OrderRow): "S" | "W" {
  return (o.source && o.source.toLowerCase().includes("woo")) ? "W" : "S";
}

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

function buildHourlyBuckets(orders: OrderRow[]): { series: number[]; labels: string[]; total: number } {
  const buckets = new Array(24).fill(0);
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  let total = 0;
  for (const o of orders) {
    const t = new Date(o.createdAt).getTime();
    if (t < cutoff) continue;
    const h = new Date(t).getHours();
    buckets[h] += 1;
    total += 1;
  }
  const reduced: number[] = [];
  const labels: string[] = [];
  for (let i = 0; i < 24; i += 2) {
    reduced.push(buckets[i] + (buckets[i + 1] || 0));
    labels.push(String(i).padStart(2, "0"));
  }
  return { series: reduced, labels, total };
}

export default function Ordre() {
  const [showNyOrdre, setShowNyOrdre] = useState(false);
  const platformMode = usePlatformMode();
  const showPlatformColumn = platformMode === null || platformMode === "hybrid";
  const showManualOrderButton = platformMode === null || platformMode !== "woo_only";
  const ordersQ = useOrders({ limit: 50 });
  const statsQ = useOrderStats(30);

  const all = ordersQ.data || [];
  const stats = statsQ.data;

  const counts = useMemo(() => {
    const c = { ny: 0, behandles: 0, sendt: 0, levert: 0, avbrutt: 0 };
    for (const o of all) {
      const lab = statusLabel(o.status);
      if (lab === "Ny") c.ny += 1;
      else if (lab === "Behandles") c.behandles += 1;
      else if (lab === "Sendt") c.sendt += 1;
      else if (lab === "Levert") c.levert += 1;
      else if (lab === "Avbrutt") c.avbrutt += 1;
    }
    return c;
  }, [all]);

  const open = useMemo(() => all.filter((o) => PENDING_STATUSES.has(o.status) || o.status === "shipped"), [all]);
  const visible = useMemo(() => all.slice(0, 10), [all]);

  const hourly = useMemo(() => buildHourlyBuckets(all), [all]);

  const lateRisk = useMemo(() => {
    const cutoff = Date.now() - 48 * 60 * 60 * 1000;
    return all.filter((o) => PENDING_STATUSES.has(o.status) && new Date(o.createdAt).getTime() < cutoff).length;
  }, [all]);

  const filterChips = [
    { label: "Alle",      count: all.length, active: true },
    { label: "Ny",        count: counts.ny },
    { label: "Behandles", count: counts.behandles },
    { label: "Sendt",     count: counts.sendt },
  ];

  const resolveOrdre = useCallback((id: string): OrdreRecord | null => {
    const o = all.find((x) => x.id === id);
    if (!o) return null;
    const navn = customerName(o);
    return { id: `#${o.orderNumber || o.id.slice(0, 6)}`, kunde: navn, tid: formatRelative(o.createdAt), belop: `kr ${formatNok(o.orderValue)}`, status: statusLabel(o.status) };
  }, [all]);
  const [valgtOrdre, setValgtOrdre] = useOverlayParam<OrdreRecord>("ordre", resolveOrdre);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Ordre"]}
      pageTitle="Ordre"
      pageSubtitle={stats ? `${stats.totalOrders} ordre siste 30 dager — kr ${formatNok(stats.totalRevenue)} omsetning` : "Henter ordre…"}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksporter-csv">↧ Eksporter CSV</button>
          {showManualOrderButton && (
            <button onClick={() => setShowNyOrdre(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-ordre">+ Ny manuell ordre</button>
          )}
          {platformMode && platformMode !== "hybrid" && (
            <span className="text-[11px] text-slate-500 self-center font-mono" data-testid="text-platform-mode-badge">{platformMode}</span>
          )}
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Ordre</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
          {stats ? `${stats.pendingOrders} åpne, ${stats.completedOrders} fullført, ${stats.cancelledOrders} avbrutt` : "Henter statistikk…"}.
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ÅPNE" value={stats ? String(stats.pendingOrders) : "—"} sub="ikke ferdig pakket" delta={stats ? `kr ${formatNok(stats.pendingRevenue)} pendende` : "henter…"} deltaTone={stats && stats.pendingOrders > 0 ? "up" : "neutral"} icon="$" />
        <KpiCard accent={accent} label="FULLFØRT 30 D" value={stats ? String(stats.completedOrders) : "—"} sub="leverte ordre" delta={stats ? `snitt kr ${formatNok(stats.averageOrderValue)}` : "henter…"} deltaTone="up" icon="↻" />
        <KpiCard accent={accent} label="OMSETNING 30 D" value={stats ? `kr ${formatNok(stats.totalRevenue)}` : "—"} sub="kun fullførte" delta={stats ? `${stats.totalOrders} ordre i alt` : ""} deltaTone="up" icon="▦" />
        <KpiCard accent={accent} label="SENT-LEVERANSE" value={ordersQ.data ? String(lateRisk) : "—"} sub="over 48 t i pendende" delta={lateRisk > 0 ? "krever handling" : "ingen forsinkelser"} deltaTone={lateRisk > 0 ? "down" : "up"} icon="!" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "ADVARSEL",
            text: ordersQ.isError ? "Ordredata utilgjengelig" : (ordersQ.isSuccess ? (lateRisk > 0 ? `${lateRisk} ordre over 48 timer i pending` : "Ingen ordre over 48 t i pending") : "Henter forsinkelsesdata…"),
            sub: ordersQ.isError ? `Feil: ${(ordersQ.error as Error).message}` : "Sjekk lager-bekreftelse og fraktstatus.", onClick: goto("lager"), testId: "ai-ordre-0" },
          { tone: "mulighet", label: "MULIGHET",
            text: ordersQ.isError ? "Aktivitetsdata utilgjengelig" : (ordersQ.isSuccess && hourly.total > 0 ? `Topp-time siste døgn med ${Math.max(...hourly.series)} ordre` : "Henter aktivitetsmønster…"),
            sub: ordersQ.isError ? "Kan ikke beregne topp-timer før ordrene er hentet." : "Vurder å skalere lager-bemanning rundt topp-timer.", onClick: goto("lager"), testId: "ai-ordre-1" },
        ]}
      />

      <Card title="Ordre" subtitle={ordersQ.data ? `${visible.length} av ${all.length} hentet — sortert nyeste først` : "Henter…"} className="col-span-12"
        action={
          <div className="flex gap-1.5">
            {filterChips.map((c, i) => (
              <button
                key={i}
                className={`text-[11px] px-2.5 py-1 rounded-full border ${c.active ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid={`chip-filter-${c.label.toLowerCase()}`}
              >
                {c.label} ({c.count})
              </button>
            ))}
          </div>
        }
      >
        {ordersQ.isLoading && <StateNote testId="state-ordre-loading">Henter ordre fra databasen…</StateNote>}
        {ordersQ.error && <StateNote testId="state-ordre-error">Kunne ikke hente ordre: {String((ordersQ.error as Error).message)}</StateNote>}
        {!ordersQ.isLoading && !ordersQ.error && visible.length === 0 && (
          <StateNote testId="state-ordre-empty">Ingen ordre funnet i databasen.</StateNote>
        )}
        {visible.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">#</th>
                <th className="text-left">Tid</th>
                <th className="text-left">Kunde</th>
                <th className="text-left">Linjer</th>
                <th className="text-right">Beløp</th>
                <th className="text-left pl-4">Status</th>
                {showPlatformColumn && <th className="text-center">Plattform</th>}
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((o) => {
                const display = `#${o.orderNumber || o.id.slice(0, 6).toUpperCase()}`;
                const lab = statusLabel(o.status);
                const navn = customerName(o);
                const linjer = o.itemCount ? `${o.itemCount} ${o.itemCount === 1 ? "produkt" : "produkter"}` : "—";
                const plat = platformOf(o);
                const activate = () => setValgtOrdre({ id: display, kunde: navn, tid: formatRelative(o.createdAt), belop: `kr ${formatNok(o.orderValue)}`, status: lab }, o.id);
                return (
                  <tr key={o.id} className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60 focus:outline-none focus:bg-slate-100" onClick={activate} {...rowKeyboardProps(activate)} aria-label={`Åpne ordre ${display}`} data-testid={`row-ordre-${o.id.slice(0, 8)}`}>
                    <td className="py-2.5 font-medium text-slate-800 tabular-nums">{display}</td>
                    <td className="text-slate-500 text-xs">{formatRelative(o.createdAt)}</td>
                    <td className="text-slate-800">{navn}</td>
                    <td className="text-slate-500 text-xs">{linjer}</td>
                    <td className="text-right font-semibold tabular-nums">kr {formatNok(o.orderValue)}</td>
                    <td className="pl-4"><StatusPill tone={statusTone(o.status)}>{lab}</StatusPill></td>
                    {showPlatformColumn && (
                      <td className="text-center">
                        <span className={`inline-grid place-items-center w-5 h-5 rounded text-[10px] font-bold text-white ${plat === "S" ? "bg-[#95BF47]" : "bg-[#7F54B3]"}`}>{plat}</span>
                      </td>
                    )}
                    <td className="text-right">
                      <button onClick={(e) => { e.stopPropagation(); activate(); }} className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-vis-${o.id.slice(0, 8)}`}>Vis →</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Ordre per time" subtitle="Siste 24 timer (2-timers binner)" className="col-span-6">
          {ordersQ.isLoading && <StateNote testId="state-time-loading">Henter…</StateNote>}
          {ordersQ.data && hourly.total === 0 && <StateNote testId="state-time-empty">Ingen ordre siste 24 t.</StateNote>}
          {ordersQ.data && hourly.total > 0 && (
            <>
              <LineChart series={hourly.series} color={accent.hex} labels={hourly.labels} />
              <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
                <div>Total siste 24 t: <span className="font-semibold text-slate-800">{hourly.total}</span></div>
                <div>{open.length} aktive nå</div>
              </div>
            </>
          )}
        </Card>

        <Card title="Status-fordeling" subtitle={stats ? `${stats.totalOrders} ordre siste 30 d` : "Laster…"} className="col-span-6">
          {statsQ.isLoading && <StateNote testId="state-status-loading">Henter status-fordeling…</StateNote>}
          {statsQ.isError && <StateNote testId="state-status-error">Kunne ikke hente status-fordeling: {String((statsQ.error as Error).message)}</StateNote>}
          {stats && (
            <div className="flex items-center gap-6">
              <Donut value={stats.totalOrders > 0 ? Math.round((stats.completedOrders / stats.totalOrders) * 100) : 0} label={String(stats.completedOrders)} sub="FULLFØRT" color={accent.hex} />
              <ul className="flex-1 text-[12px] space-y-2">
                {stats.ordersByStatus.slice(0, 5).map((s, i) => (
                  <li key={i} className="flex items-center justify-between">
                    <span className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-blue-500" />{statusLabel(s.status)}</span>
                    <span className="text-slate-500 tabular-nums">{s.count}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>
    </NerveShell>
    {showNyOrdre && <NyOrdreModalOverlay onClose={() => setShowNyOrdre(false)} />}
    {valgtOrdre && <OrdreDetaljDrawerOverlay record={valgtOrdre} onClose={() => setValgtOrdre(null)} />}
    </>
  );
}
