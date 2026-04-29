import { useCallback, useMemo } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, Donut, StatusPill, Sparkline, ACCENTS, useNerveNavSelect } from "./_shell";
import { Kunde360DrawerOverlay, KundeRecord } from "./Kunde360Drawer";
import { useOverlayParam } from "./useOverlayParam";
import { ErrorBanner, describeError } from "./_states";
import { useCustomerStats, useCustomers, useOrderStats, customerName, customerInitials, formatNok, formatRelative, rowKeyboardProps, type CustomerRow } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("kunder");

function segmentTone(seg: string | null): "ok" | "info" | "warn" | "crit" | "neutral" {
  switch ((seg || "").toLowerCase()) {
    case "champion":
    case "champions":
    case "vip":
      return "ok";
    case "loyal":
    case "lojal":
      return "ok";
    case "atrisk":
    case "at_risk":
    case "risiko":
      return "warn";
    case "blocked":
    case "blokkert":
      return "crit";
    case "new":
    case "ny":
      return "info";
    default:
      return "neutral";
  }
}

function segmentLabel(seg: string | null): string {
  if (!seg) return "Ny";
  const s = seg.toLowerCase();
  if (s.includes("champ") || s === "vip") return "VIP";
  if (s.includes("loyal") || s.includes("lojal")) return "Loyal";
  if (s.includes("risk") || s.includes("risiko")) return "Risiko";
  if (s.includes("block")) return "Blokkert";
  if (s.includes("new") || s === "ny") return "Ny";
  return seg;
}

function rfmTrend(c: CustomerRow): number[] {
  const r = Number(c.rfmRecency || 0);
  const f = Number(c.rfmFrequency || 0);
  const m = Number(c.rfmMonetary || 0);
  const base = Math.max(2, f * 4);
  return [base, base + r, base + r + 2, base + f, base + f + 4, base + m, Math.max(2, base + (m + f) - r)];
}

function rfmRowTone(c: CustomerRow): "ok" | "warn" | "crit" | "info" | "neutral" {
  if (c.isBlocked) return "crit";
  const seg = (c.rfmSegment || "").toLowerCase();
  if (seg.includes("risk")) return "warn";
  if (seg.includes("champ") || seg.includes("loyal") || seg === "vip") return "ok";
  if (seg === "new" || seg === "ny") return "info";
  return "neutral";
}

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>
      {children}
    </div>
  );
}

export default function KundeVerkstedet() {
  const customerStats = useCustomerStats();
  const orderStats = useOrderStats(30);
  const topCustomers = useCustomers({ limit: 6 });

  const stats = customerStats.data;
  const oStats = orderStats.data;
  const topp = topCustomers.data || [];

  const newToday = useMemo(() => {
    if (!topp.length) return 0;
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    return topp.filter((c) => new Date(c.createdAt).getTime() >= cutoff).length;
  }, [topp]);

  const rfmDist = useMemo(() => {
    if (!stats) return [{ c: "bg-emerald-500", l: "VIP", v: "—" }, { c: accent.bg, l: "Loyal", v: "—" }, { c: "bg-amber-500", l: "Risiko", v: "—" }, { c: "bg-rose-500", l: "Blokkert", v: "—" }];
    return [
      { c: "bg-emerald-500", l: "VIP", v: String(stats.champions) },
      { c: accent.bg, l: "Loyal", v: String(stats.loyal) },
      { c: "bg-amber-500", l: "Risiko", v: String(stats.atRisk) },
      { c: "bg-rose-500", l: "Blokkert", v: String(stats.blocked) },
    ];
  }, [stats]);

  const lonsommeAndel = useMemo(() => {
    if (!stats || !stats.total) return 0;
    return Math.round(((stats.champions + stats.loyal) / stats.total) * 100);
  }, [stats]);

  const resolveKunde = useCallback((id: string): KundeRecord | null => {
    if (id === "nytt-segment") return { id: "nytt-segment", navn: "Nytt segment", initialer: "++", segment: "Segment-bygger" };
    const r = topp.find((x) => x.id === id);
    if (!r) return null;
    return { id: r.id, navn: customerName(r), initialer: customerInitials(r), segment: segmentLabel(r.rfmSegment) };
  }, [topp]);
  const [valgtKunde, setValgtKunde] = useOverlayParam<KundeRecord>("kunde", resolveKunde);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Kundeverksted", "Hovedoversikt"]}
      pageTitle="Kundeverkstedet"
      pageSubtitle="Kunder, lojalitet og ordreoppfølging — sanntid"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export">↧ Eksporter</button>
          <button onClick={() => setValgtKunde({ id: "nytt-segment", navn: "Nytt segment", initialer: "++", segment: "Segment-bygger" }, "nytt-segment")} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-segment">◎ Bygg segment</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Kundeporteføljen</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
          {stats ? `${stats.total.toLocaleString("nb-NO")} kunder totalt` : "Laster kundebase…"}
          {oStats ? `, ${oStats.pendingOrders} åpne ordre` : ""}
          {stats ? `, ${stats.atRisk} kunder i risiko` : ""}.
        </div>
      </div>

      {/* Topp-banner ved 5xx eller nettverksfeil — bryter "evig skeleton"-loopen
          ved at brukeren får en eksplisitt "Prøv igjen"-knapp. */}
      {customerStats.isError && (
        <ErrorBanner
          title="Kunne ikke hente kundestatistikk"
          detail={describeError(customerStats.error)}
          onRetry={() => customerStats.refetch()}
        />
      )}
      {topCustomers.isError && (
        <ErrorBanner
          title="Kunne ikke hente topp-kunder"
          detail={describeError(topCustomers.error)}
          onRetry={() => topCustomers.refetch()}
        />
      )}
      {orderStats.isError && (
        <ErrorBanner
          title="Kunne ikke hente ordrestatistikk"
          detail={describeError(orderStats.error)}
          onRetry={() => orderStats.refetch()}
        />
      )}

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE KUNDER" value={stats ? stats.total.toLocaleString("nb-NO") : "—"} sub="hele basen" delta={stats ? `${stats.champions + stats.loyal} lønnsomme` : "henter…"} deltaTone={stats ? "up" : "neutral"} icon="◉"
          onClick={goto("loyal")} testId="kpi-aktive-kunder" />
        <KpiCard accent={accent} label="NYE I DAG" value={topp.length ? String(newToday) : "—"} sub={topp.length ? "siste 24 t" : "henter…"} delta={topp.length ? `topp ${topp.length} viste` : ""} deltaTone="neutral" icon="+"
          onClick={goto("loyal")} testId="kpi-nye-kunder" />
        <KpiCard accent={accent} label="VIP-KUNDER" value={stats ? String(stats.champions) : "—"} sub="champions" delta={stats && stats.total ? `${Math.round((stats.champions / stats.total) * 100)}% av base` : ""} deltaTone="up" icon="★"
          onClick={goto("loyal")} testId="kpi-vip" />
        <KpiCard accent={accent} label="ÅPNE ORDRE" value={oStats ? String(oStats.pendingOrders) : "—"} sub={oStats ? `${oStats.completedOrders} fullført 30 d` : "henter…"} delta={oStats ? `kr ${formatNok(oStats.pendingRevenue)} ventende` : ""} deltaTone={oStats && oStats.pendingOrders > 0 ? "up" : "neutral"} icon="▤"
          onClick={goto("ordre")} testId="kpi-aapne-ordre" />
      </div>

      <AiInsightRow
        items={[
          { tone: "kritisk", label: "KRITISK",
            text: customerStats.isError ? "Kundedata utilgjengelig" : (stats ? `${stats.atRisk} kunder i risiko-segment` : "Henter risikodata…"),
            sub: customerStats.isError ? `Feil: ${(customerStats.error as Error).message}` : "Anbefaler personlig win-back e-post med 15% kode innen kvelden.",
            onClick: goto("loyal"), testId: "ai-insight-vip-winback" },
          { tone: "mulighet", label: "MULIGHET",
            text: customerStats.isError ? "Segmentdata utilgjengelig" : (stats ? `${stats.loyal} lojale kunder klar for cross-sell` : "Henter segmentdata…"),
            sub: customerStats.isError ? `Feil: ${(customerStats.error as Error).message}` : "After-sun + balm bundle har høy relevans for dette segmentet.",
            onClick: goto("seg"), testId: "ai-insight-rfm-segment" },
          { tone: "advarsel", label: "ADVARSEL",
            text: orderStats.isError ? "Ordrestatistikk utilgjengelig" : (orderStats.isSuccess ? (oStats!.cancelledOrders > 0 ? `${oStats!.cancelledOrders} avbrutte ordre siste 30 d` : "Ingen avbrutte ordre siste 30 d") : "Henter ordrestatistikk…"),
            sub: orderStats.isError ? `Feil: ${(orderStats.error as Error).message}` : "Sjekk fraktleverandør og leveringstid hvis trenden vedvarer.",
            onClick: goto("anm"), testId: "ai-insight-nps-frakt" },
        ]}
      />

      <div className="grid grid-cols-3 gap-4">
        <Card title="Topp-kunder" subtitle="Sortert etter sist aktive" className="col-span-2"
          action={<div className="flex gap-1 text-[11px]"><span className={`px-2 py-0.5 rounded-full ${accent.soft} ${accent.text}`}>LTV</span><span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">Frekvens</span><span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">Recency</span></div>}
        >
          {topCustomers.isLoading && <StateNote testId="state-topkunder-loading">Henter kundedata fra databasen…</StateNote>}
          {topCustomers.error && <StateNote testId="state-topkunder-error">Kunne ikke hente kunder: {String((topCustomers.error as Error).message)}</StateNote>}
          {!topCustomers.isLoading && !topCustomers.error && topp.length === 0 && (
            <StateNote testId="state-topkunder-empty">Ingen kunder i databasen ennå.</StateNote>
          )}
          {topp.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Kunde</th>
                  <th className="text-left">Segment</th>
                  <th className="text-right">Ordre</th>
                  <th className="text-right">Omsetning</th>
                  <th className="text-right">Snitt-ordre</th>
                  <th className="text-right">Sist</th>
                  <th className="text-right">Trend</th>
                </tr>
              </thead>
              <tbody>
                {topp.map((r) => {
                  const navn = customerName(r);
                  const init = customerInitials(r);
                  const aov = r.totalOrders > 0 ? Math.round(r.totalRevenue / r.totalOrders) : 0;
                  const activate = () => setValgtKunde({ id: r.id, navn, initialer: init, segment: segmentLabel(r.rfmSegment) }, r.id);
                  return (
                    <tr key={r.id} className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60 focus:outline-none focus:bg-slate-100" onClick={activate} {...rowKeyboardProps(activate)} aria-label={`Åpne kunde ${navn}`} data-testid={`row-kunde-${r.id}`}>
                      <td className="py-2.5">
                        <div className="flex items-center gap-2">
                          <div className={`w-7 h-7 rounded-full ${accent.bg} text-white text-[10px] grid place-items-center font-semibold`}>{init}</div>
                          <span className="font-medium text-slate-800">{navn}</span>
                        </div>
                      </td>
                      <td><StatusPill tone={rfmRowTone(r)}>{segmentLabel(r.rfmSegment)}</StatusPill></td>
                      <td className="text-right tabular-nums">{r.totalOrders}</td>
                      <td className="text-right font-semibold tabular-nums">{formatNok(r.totalRevenue)}</td>
                      <td className="text-right tabular-nums text-slate-500">{aov ? formatNok(aov) : "—"}</td>
                      <td className="text-right text-slate-500">{formatRelative(r.lastOrderAt)}</td>
                      <td className="text-right"><div className="inline-block"><Sparkline data={rfmTrend(r)} color={accent.hex} /></div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        <div className="space-y-4">
          <Card title="RFM-fordeling" subtitle={stats ? `${stats.total.toLocaleString("nb-NO")} kunder totalt` : "Laster…"}>
            <div className="flex justify-center"><Donut value={lonsommeAndel} label={`${lonsommeAndel}%`} sub="LØNNSOMME" color={accent.hex} /></div>
            <ul className="text-[12px] mt-3 space-y-1.5">
              {rfmDist.map((seg, i) => (
                <li key={i} className="flex items-center justify-between">
                  <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${seg.c}`} />{seg.l}</span>
                  <span className="text-slate-500 tabular-nums">{seg.v}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card title="Ordrekilder 30 d" subtitle="Topp-kanaler etter omsetning">
            {!oStats && <StateNote testId="state-kilder-loading">Henter ordrekilder…</StateNote>}
            {oStats && oStats.ordersBySource.length === 0 && (
              <StateNote testId="state-kilder-empty">Ingen ordrer siste 30 dager.</StateNote>
            )}
            {oStats && oStats.ordersBySource.length > 0 && (
              <ul className="text-[12px] space-y-1.5">
                {oStats.ordersBySource.slice(0, 5).map((s, i) => (
                  <li key={i} className="flex items-center justify-between">
                    <span className="text-slate-700">{s.source || "direct"}</span>
                    <span className="text-slate-500 tabular-nums">{s.count} ord. · kr {formatNok(s.revenue)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </NerveShell>
    {valgtKunde && <Kunde360DrawerOverlay record={valgtKunde} onClose={() => setValgtKunde(null)} />}
    </>
  );
}
