import { useMemo } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, Bars, Donut, StatusPill, Sparkline, ACCENTS, useNerveNavSelect } from "./_shell";
import {
  useOrderStats,
  useDailySnapshot,
  useMonthlyRevenue,
  useTopProducts,
  useChannelSplit,
  useActivityStream,
  useInventoryAlerts,
  formatNok,
  formatRelative,
  rowKeyboardProps,
  type ActivityEvent,
  type ChannelSplitRow,
  type TopProductRow,
} from "../../../hooks/useAdminApi";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("puls");

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

function deltaPct(curr: number, prev: number): { text: string; tone: "up" | "down" | "neutral" } {
  if (prev === 0 && curr === 0) return { text: "0% vs i går", tone: "neutral" };
  if (prev === 0) return { text: curr > 0 ? "ny aktivitet vs i går" : "—", tone: curr > 0 ? "up" : "neutral" };
  const v = ((curr - prev) / prev) * 100;
  const sign = v > 0 ? "+" : "";
  return { text: `${sign}${(v ?? 0).toFixed(1)}% vs i går`, tone: v >= 0 ? "up" : "down" };
}

function stockTone(s: TopProductRow["stockStatus"]): "ok" | "warn" | "crit" | "neutral" {
  if (s === "ok") return "ok";
  if (s === "low") return "warn";
  if (s === "out") return "crit";
  return "neutral";
}
function stockText(s: TopProductRow["stockStatus"]): string {
  if (s === "ok") return "OK";
  if (s === "low") return "Lav";
  if (s === "out") return "Tom";
  return "—";
}

export default function AdminNerveVariantsCopyI7tA68X4() {
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  const todayQ = useOrderStats(1);
  const snapQ = useDailySnapshot(7);
  const monthQ = useMonthlyRevenue(12);
  const topQ = useTopProducts({ range: "today", limit: 5 });
  const chQ = useChannelSplit(1);
  const actQ = useActivityStream(8);
  const invQ = useInventoryAlerts();

  const today = todayQ.data;
  const snap = snapQ.data;
  const monthly = monthQ.data;

  const todayB = snap?.today;
  const yestB = snap?.yesterday;

  const omsetningKr = todayB?.revenue ?? 0;
  const omsetningDelta = useMemo(() => {
    if (!todayB || !yestB) return { text: "henter…", tone: "neutral" as const };
    return deltaPct(todayB.revenue, yestB.revenue);
  }, [todayB, yestB]);

  const ordreI = todayB?.orders ?? 0;
  const ordreDelta = useMemo(() => {
    if (!todayB || !yestB) return { text: "henter…", tone: "neutral" as const };
    return deltaPct(todayB.orders, yestB.orders);
  }, [todayB, yestB]);

  const konvI = todayB && todayB.orders > 0 ? Math.round((todayB.completed / todayB.orders) * 100) : 0;
  const konvY = yestB && yestB.orders > 0 ? Math.round((yestB.completed / yestB.orders) * 100) : 0;
  const konvDelta = useMemo(() => {
    if (!todayB || !yestB) return { text: "henter…", tone: "neutral" as const };
    return deltaPct(konvI, konvY);
  }, [todayB, yestB, konvI, konvY]);

  const handleI = todayB?.pending ?? 0;
  const handleY = yestB?.pending ?? 0;
  const handleDelta = useMemo(() => {
    if (!todayB || !yestB) return { text: "henter…", tone: "neutral" as const };
    return deltaPct(handleI, handleY);
  }, [todayB, yestB, handleI, handleY]);

  const ukeBars = snap ? (snap.buckets ?? []).map((b) => b.orders) : [];
  const ukeLabels = snap ? (snap.buckets ?? []).map((b) => b.label) : [];
  const ukeTotal = ukeBars.reduce((s, n) => s + n, 0);

  const channels: ChannelSplitRow[] = chQ.data?.channels ?? [];

  const insightsState = useMemo(() => {
    const sourcesLoading = invQ.isLoading || snapQ.isLoading || chQ.isLoading;
    const sourcesError = invQ.isError || snapQ.isError || chQ.isError;
    const sourcesReady = invQ.isSuccess && snapQ.isSuccess && chQ.isSuccess;
    return { sourcesLoading, sourcesError, sourcesReady };
  }, [invQ.isLoading, invQ.isError, invQ.isSuccess, snapQ.isLoading, snapQ.isError, snapQ.isSuccess, chQ.isLoading, chQ.isError, chQ.isSuccess]);

  const insights = useMemo(() => {
    const items: { tone: "kritisk" | "mulighet" | "advarsel"; label: string; text: string; sub: string; onClick: () => void; testId: string }[] = [];

    if (insightsState.sourcesError) {
      items.push({
        tone: "advarsel", label: "AI-DATA",
        text: "Klarer ikke hente alle datakilder",
        sub: "AI-analysen er pauset til lager-, ordre- og kanal-data er tilgjengelig.",
        onClick: goto("rapport"), testId: "ai-insight-error",
      });
      return items;
    }
    if (insightsState.sourcesLoading) {
      items.push({
        tone: "advarsel", label: "AI-DATA",
        text: "Henter sanntidssignaler…",
        sub: "AI-analysen kjører så snart lager-, ordre- og kanal-data er på plass.",
        onClick: goto("rapport"), testId: "ai-insight-loading",
      });
      return items;
    }

    if (invQ.data && invQ.data.alerts.length > 0) {
      const a = invQ.data.alerts[0];
      items.push({
        tone: "kritisk", label: "LAGER",
        text: a.severity === "out" ? `${a.productName} er tom` : `${a.productName} har ${a.stock} igjen`,
        sub: invQ.data.synced ? `Terskel ${a.threshold}. Vurder hastebestilling.` : "Lagerdata mangler synk — anslag fra produkthylle.",
        onClick: goto("lager"), testId: "ai-insight-lager",
      });
    } else if (invQ.data && !invQ.data.synced) {
      items.push({
        tone: "advarsel", label: "DATAKILDE",
        text: "Lagerdata ikke synket fra WooCommerce",
        sub: invQ.data.message ?? "Lagernivå er ikke tilgjengelig før synk er aktivert.",
        onClick: goto("lager"), testId: "ai-insight-lager",
      });
    }
    if (todayB && todayB.pending > 0) {
      items.push({
        tone: "advarsel", label: "ORDRE",
        text: `${todayB.pending} ordre venter behandling`,
        sub: "Sjekk ordrekøen før kl. 14 for samme-dags-forsendelse.",
        onClick: goto("ordre"), testId: "ai-insight-ordre",
      });
    }
    if (chQ.data && chQ.data.channels.length > 0) {
      const top = chQ.data.channels[0];
      items.push({
        tone: "mulighet", label: "KANAL",
        text: `${top.channel} står for ${(top.share ?? 0).toFixed(0)}% av omsetningen`,
        sub: `${formatNok(top.revenue)} kr siste døgn — ${top.orders} ordre.`,
        onClick: goto("rapport"), testId: "ai-insight-kanal",
      });
    }
    if (insightsState.sourcesReady && items.length === 0) {
      items.push({
        tone: "advarsel", label: "STATUS",
        text: "Ingen kritiske varsler",
        sub: "AI-analysen finner ingen umiddelbare problemer i sanntidsdataene.",
        onClick: goto("rapport"), testId: "ai-insight-ok",
      });
    }
    return items.slice(0, 3);
  }, [insightsState, invQ.data, todayB, chQ.data]);

  const anyKpiLoading = snapQ.isLoading;
  const kpiErr = (snapQ.error as Error | undefined);

  const aov = today && today.totalOrders > 0 ? Math.round(today.totalRevenue / today.totalOrders) : 0;

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Butikk-puls", "Hovedoversikt"]}
      pageTitle="Butikk-puls"
      pageSubtitle="Salgs-kommandobro — sanntid fra ordre-tabellen"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-rapport" onClick={goto("rapport")}>≡ Generer rapport</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ai" onClick={goto("rapport")}>◎ Kjør AI-analyse</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Butikk-puls</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
          {todayB ? `${todayB.orders} ordre i dag — ${formatNok(todayB.revenue)} kr i omsetning. Snitt ${formatNok(aov)} kr/ordre.` : "Henter dagens tall…"}
        </div>
      </div>

      {kpiErr && <StateNote testId="state-kpi-error">Kunne ikke hente daglig oversikt: {kpiErr.message}</StateNote>}

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="OMSETNING I DAG" value={todayB ? formatNok(omsetningKr) : "—"} sub="NOK"
          delta={anyKpiLoading ? "henter…" : omsetningDelta.text} deltaTone={omsetningDelta.tone} icon="$"
          onClick={goto("rapport")} testId="kpi-omsetning" />
        <KpiCard accent={accent} label="ORDRE I DAG" value={todayB ? String(ordreI) : "—"} sub={todayB ? `${todayB.completed} fullført` : "—"}
          delta={anyKpiLoading ? "henter…" : ordreDelta.text} deltaTone={ordreDelta.tone} icon="▤"
          onClick={goto("ordre")} testId="kpi-ordre" />
        <KpiCard accent={accent} label="KONVERTERINGSRATE" value={todayB ? `${konvI}%` : "—"} sub="fullført / totalt i dag"
          delta={anyKpiLoading ? "henter…" : konvDelta.text} deltaTone={konvDelta.tone} icon="◎"
          onClick={goto("rapport")} testId="kpi-konvertering" />
        <KpiCard accent={accent} label="AKTIVE HANDLEKURVER" value={todayB ? String(handleI) : "—"} sub="ordre under behandling i dag"
          delta={anyKpiLoading ? "henter…" : handleDelta.text} deltaTone={handleDelta.tone} icon="!"
          onClick={goto("ordre")} testId="kpi-handlekurver" />
      </div>

      <StateNote testId="state-kpi-disclaimer">
        Konverteringsrate måles som fullførte ordre delt på alle ordre i dag — ikke besøkende-til-kjøp. Aktive handlekurver er proxy basert på ordre i status pending/processing; ekte handlekurv-telemetri krever WooCommerce-synk.
      </StateNote>

      <AiInsightRow items={insights} />

      <div className="grid grid-cols-3 gap-4">
        <Card title="Omsetning" subtitle="Siste 12 mnd vs. forrige år (NOK ÷ 1000)" className="col-span-2"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className="w-2 h-2 bg-blue-600 rounded-full" />I år</span><span className="flex items-center gap-1"><span className="w-2 h-0.5 bg-slate-400 rounded-full" />I fjor</span></div>}
        >
          {monthQ.isLoading && <StateNote testId="state-omsetning-loading">Henter månedsomsetning…</StateNote>}
          {monthQ.isError && <StateNote testId="state-omsetning-error">Kunne ikke hente månedsomsetning: {(monthQ.error as Error).message}</StateNote>}
          {monthly && monthly.current.every((v) => v === 0) && monthly.previous.every((v) => v === 0) && (
            <StateNote testId="state-omsetning-empty">Ingen ordre i siste 12 mnd ennå.</StateNote>
          )}
          {monthly && (monthly.current.some((v) => v > 0) || monthly.previous.some((v) => v > 0)) && (
            <LineChart
              series={(monthly.current ?? []).map((v) => Math.round(v / 1000))}
              previousSeries={(monthly.previous ?? []).map((v) => Math.round(v / 1000))}
              color={accent.hex}
              labels={monthly.labels}
            />
          )}
        </Card>
        <Card title="Ukens ordre" subtitle="Daglig volum — siste 7 dager">
          {snapQ.isLoading && <StateNote testId="state-bars-loading">Henter…</StateNote>}
          {snapQ.isError && <StateNote testId="state-bars-error">Feil: {(snapQ.error as Error).message}</StateNote>}
          {snap && ukeTotal === 0 && (
            <StateNote testId="state-bars-empty">Ingen ordre siste 7 dager ennå.</StateNote>
          )}
          {snap && ukeTotal > 0 && (
            <>
              <Bars data={ukeBars} color={accent.hex} labels={ukeLabels} highlight={ukeBars.length - 1} />
              <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
                <div>Total siste 7 dager: <span className="font-semibold text-slate-800">{ukeTotal}</span></div>
                <div className="text-slate-400">aggregert pr. dag</div>
              </div>
            </>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Card title="Topp-produkter i dag" subtitle="Etter omsetning" className="col-span-2">
          {topQ.isLoading && <StateNote testId="state-top-loading">Henter topp-produkter…</StateNote>}
          {topQ.isError && <StateNote testId="state-top-error">Kunne ikke hente topp-produkter: {(topQ.error as Error).message}</StateNote>}
          {topQ.isSuccess && topQ.data.products.length === 0 && (
            <StateNote testId="state-top-empty">Ingen produktsalg registrert i dag ennå.</StateNote>
          )}
          {topQ.isSuccess && topQ.data.products.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Produkt</th>
                  <th className="text-left">Kategori</th>
                  <th className="text-right">Solgt</th>
                  <th className="text-right">Omsetning</th>
                  <th className="text-right">Trend</th>
                  <th className="text-right">Lager</th>
                </tr>
              </thead>
              <tbody className="text-sm">
                {(topQ.data.products ?? []).map((r) => {
                  const target = r.stockStatus === "low" || r.stockStatus === "out" ? "lager" : "prod";
                  const activate = goto(target);
                  return (
                    <tr
                      key={r.id}
                      className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60 focus:outline-none focus:bg-slate-100"
                      onClick={activate}
                      {...rowKeyboardProps(activate)}
                      aria-label={`Åpne produkt ${r.name}`}
                      data-testid={`row-produkt-${r.slug}`}
                    >
                      <td className="py-2.5 font-medium text-slate-800">{r.name}</td>
                      <td className="text-slate-500 text-xs">{r.category || "—"}</td>
                      <td className="text-right">{r.units}</td>
                      <td className="text-right font-semibold">{formatNok(r.revenue)}</td>
                      <td className="text-right">
                        <div className="inline-block">
                          {r.trend.length > 0 ? <Sparkline data={(r.trend ?? []).map((p) => p.units)} color={accent.hex} /> : <span className="text-[10px] text-slate-400">—</span>}
                        </div>
                      </td>
                      <td className="text-right">
                        <StatusPill tone={stockTone(r.stockStatus)}>{stockText(r.stockStatus)}</StatusPill>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        <div className="space-y-4">
          <Card title="Konvertering" subtitle="Fullførte ordre / totalt i dag">
            {snapQ.isLoading && <StateNote testId="state-konv-loading">Henter…</StateNote>}
            {snapQ.isError && <StateNote testId="state-konv-error">Feil: {(snapQ.error as Error).message}</StateNote>}
            {todayB && (
              <>
                <div className="flex justify-center">
                  <Donut
                    value={konvI}
                    label={`${konvI}%`}
                    sub="FULLFØRT I DAG"
                    color={accent.hex}
                  />
                </div>
                <div className="text-[11px] text-slate-500 text-center mt-2">{todayB.completed} av {todayB.orders} ordre fullført</div>
              </>
            )}
          </Card>
          <Card title="Live-aktivitet" subtitle="Siste hendelser — oppfrisker hvert 15. sek">
            {actQ.isLoading && <StateNote testId="state-act-loading">Henter aktivitet…</StateNote>}
            {actQ.isError && <StateNote testId="state-act-error">Feil: {(actQ.error as Error).message}</StateNote>}
            {actQ.isSuccess && actQ.data.length === 0 && (
              <StateNote testId="state-act-empty">Ingen aktivitet siste tiden.</StateNote>
            )}
            {actQ.isSuccess && actQ.data.length > 0 && (
              <ul className="space-y-2 text-[12px]">
                {actQ.data.slice(0, 6).map((e: ActivityEvent) => {
                  const tone = e.kind === "order" ? accent.text : e.kind === "customer" ? "text-emerald-600" : "text-amber-600";
                  return (
                    <li key={e.id} className="flex gap-2 items-start" data-testid={`row-aktivitet-${e.id}`}>
                      <span className="text-[10px] tabular-nums text-slate-400 pt-0.5">{formatRelative(e.ts)}</span>
                      <div className="flex-1 min-w-0">
                        <div className={`font-medium ${tone} truncate`}>{e.label}</div>
                        <div className="text-slate-500 truncate">{e.sub}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Card title="Kanal-fordeling" subtitle="Siste døgn — andel av omsetning">
        {chQ.isLoading && <StateNote testId="state-kanal-loading">Henter kanal-fordeling…</StateNote>}
        {chQ.isError && <StateNote testId="state-kanal-error">Kunne ikke hente kanal-fordeling: {(chQ.error as Error).message}</StateNote>}
        {chQ.isSuccess && channels.length === 0 && (
          <StateNote testId="state-kanal-empty">Ingen kanaltrafikk registrert siste døgn.</StateNote>
        )}
        {chQ.isSuccess && channels.length > 0 && (
          <div className="grid grid-cols-4 gap-4">
            {channels.slice(0, 4).map((c) => (
              <div key={c.channel} className="bg-white rounded-lg border border-slate-200 p-4" data-testid={`card-kanal-${c.channel}`}>
                <div className="flex items-center justify-between">
                  <div className="text-[10px] tracking-wider text-slate-500 uppercase truncate">{c.channel}</div>
                  <div className="text-lg">◎</div>
                </div>
                <div className="text-2xl font-semibold mt-2">{Math.round(c.share)}%</div>
                <div className="text-[11px] text-slate-500">{formatNok(c.revenue)} kr — {c.orders} ordre</div>
                <div className="mt-3 h-1.5 bg-slate-100 rounded">
                  <div className={`h-1.5 ${accent.bg} rounded`} style={{ width: `${Math.min(100, Math.max(0, c.share))}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </NerveShell>
  );
}
