import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, Bars, Donut, StatusPill, Sparkline, ACCENTS, useNerveNavSelect } from "../shared/_shell";
import { InboxSignalInfoButton } from "../shared/InboxSignalInfo";
import { PacingSignalCard } from "../shared/PacingSignalCard";
import {
  useOrderStats,
  useDailySnapshot,
  useMonthlyRevenue,
  useTopProducts,
  useChannelSplit,
  useActivityStream,
  useInventoryAlerts,
  useDefaultFront,
  useForecastToday,
  useMorningBrief,
  useAiActionsToday,
  useAnomalyBaseline,
  useProactiveInsights,
  useDashboardLive,
  useAdminUserPrefs,
  saveNettbutikkLayout,
  formatNok,
  formatOreAsKr,
  formatRelative,
  rowKeyboardProps,
  type ActivityEvent,
  type ChannelSplitRow,
  type TopProductRow,
  type AiActionTodayDto,
  type ProactiveInsightDto,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
// Task #1135 — kjente seksjons-keys for per-bruker layout (rekkefølge / skjul).
const NETTBUTIKK_SECTION_KEYS = [
  "morning-brief",
  "ai-actions-today",
  "issues-inbox",
  "kpis",
  "ai-insights",
  "charts",
  "donut-activity",
  "salg-per-produkt",
  "kanal-fordeling",
] as const;
type SectionKey = typeof NETTBUTIKK_SECTION_KEYS[number];

// Task #262 — KPI for Vipps/Stripe/Klarna-betalinger som er autorisert
// men venter på manuell capture. Brukes både i admin-dashboard og i
// PSP-fanene for å gi et tydelig "Trenger handling"-tall.
interface PaymentsNeedsActionResponse {
  ok: boolean;
  total: number;
  byProvider: Record<string, number>;
  oldestAt: string | null;
}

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
  return { text: `${sign}${v.toFixed(1)}% vs i går`, tone: v >= 0 ? "up" : "down" };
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

export default function EcomKommandoSentral() {
  const { t } = useTranslation();
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  const todayQ = useOrderStats(1);
  const snapQ = useDailySnapshot(7);
  const monthQ = useMonthlyRevenue(12);
  const chQ = useChannelSplit(1);
  const actQ = useActivityStream(8);
  const invQ = useInventoryAlerts();
  const frontQ = useDefaultFront();
  const needsActionQ = useQuery<PaymentsNeedsActionResponse>({
    queryKey: ["/api/admin/payments/needs-action"],
    queryFn: () => fetch("/api/admin/payments/needs-action", { credentials: "include" })
      .then((r) => r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))),
    refetchInterval: 60_000,
  });
  const needsAction = needsActionQ.data;
  // Task #822 — BNPL-puls (Klarna pay_later/pay_over_time + Vipps Senere)
  // for de siste 7 dagene. Vises som et eget KPI-kort her.
  const bnplPulsQ = useQuery<{ ok: true; totalCount: number; totalMinor: number; rows: Array<{ method: string; label: string; count: number }> }>({
    queryKey: ["/api/admin/bnpl/puls", 7],
    queryFn: () => fetch("/api/admin/bnpl/puls?days=7", { credentials: "include" })
      .then((r) => r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))),
    refetchInterval: 120_000,
  });
  const bnplPuls = bnplPulsQ.data;
  const frontTitle = frontQ.front?.name ?? (frontQ.isLoading ? "" : "Nettbutikk");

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

  const ukeBars = snap ? snap.buckets.map((b) => b.orders) : [];
  const ukeLabels = snap ? snap.buckets.map((b) => b.label) : [];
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
        text: t("ecomKommandoSentral.staarOmsetningen", { topchannel: top.channel, topsharetoFixed0: top.share.toFixed(0) }),
        sub: t("ecomKommandoSentral.krSisteDoegnOrdre", { toprevenueFormatted: formatNok(top.revenue), toporders: top.orders }),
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

  // Task #1135 — proaktivt + sanntidssignaler.
  // SSE-keys MÅ matche `useOrderStats(1)`, `useDailySnapshot(7)` og
  // `useActivityStream(8)` eksakt — ellers vil snapshot-events ikke
  // utløse refetch.
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  useDashboardLive(() => {
    qc.invalidateQueries({ queryKey: ["/api/orders/stats?days=1"] });
    qc.invalidateQueries({ queryKey: ["/api/analytics/daily-snapshot?days=7"] });
    qc.invalidateQueries({ queryKey: ["/api/admin/activity-stream?limit=8"] });
    qc.invalidateQueries({ queryKey: ["/api/admin/payments/needs-action"] });
    qc.invalidateQueries({ queryKey: ["/api/admin/dashboard/ai-actions-today"] });
    qc.invalidateQueries({ queryKey: ["/api/admin/dashboard/proactive-insights"] });
  });
  const forecastQ = useForecastToday();
  const anomalyQ = useAnomalyBaseline();
  const proactiveQ = useProactiveInsights();

  // Anomaly-metadata pr. KPI: brukes som rød prikk + tooltip i KpiCard.
  const anomalyByMetric = useMemo(() => {
    const m: Record<string, { z: number; expected: number; actual: number; sub: string } | null> = { revenue: null, orders: null };
    for (const a of anomalyQ.data?.metrics ?? []) {
      if (!a.isAnomaly) continue;
      m[a.metric] = {
        z: a.z,
        expected: a.expected,
        actual: a.actual,
        sub: t("ecomKommandoSentral.baselineSamme", { asampleSize: a.sampleSize }),
      };
    }
    return m;
  }, [anomalyQ.data]);

  // Innsikter: bytt ut den lokale memo-en med en kombinasjon av proactive
  // (server) + lokale signaler. Garantert ≥3 takket være server-fallbacks.
  const proactiveItems = proactiveQ.data?.items ?? [];
  const mergedInsights = proactiveItems.slice(0, 3).map((it: ProactiveInsightDto) => ({
    tone: it.tone,
    label: it.label,
    text: it.text,
    sub: it.sub,
    onClick: it.href ? () => setLocation(it.href!) : undefined,
    testId: `ai-insight-${it.id}`,
  }));

  // Layout-prefs: per-bruker rekkefølge + skjulte seksjoner.
  const prefsQ = useAdminUserPrefs();
  const layout = prefsQ.data?.nettbutikkLayout ?? null;
  const [editLayout, setEditLayout] = useState(false);
  const orderedKeys = useMemo<SectionKey[]>(() => {
    const known = new Set<string>(NETTBUTIKK_SECTION_KEYS);
    const fromLayout = (layout?.order ?? []).filter((k): k is SectionKey => known.has(k));
    const tail = NETTBUTIKK_SECTION_KEYS.filter((k) => !fromLayout.includes(k));
    return [...fromLayout, ...tail];
  }, [layout]);
  const hiddenSet = useMemo(() => new Set(layout?.hidden ?? []), [layout]);
  const isHidden = (k: SectionKey) => hiddenSet.has(k);
  const toggleHidden = async (k: SectionKey) => {
    const next = new Set(hiddenSet);
    if (next.has(k)) next.delete(k); else next.add(k);
    await saveNettbutikkLayout({ order: orderedKeys, hidden: Array.from(next) });
    qc.invalidateQueries({ queryKey: ["/api/admin/user-prefs"] });
  };
  // dnd-kit-sensorer: pointer + tastatur for tilgjengelighet (a11y).
  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = async (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIdx = orderedKeys.indexOf(active.id as SectionKey);
    const newIdx = orderedKeys.indexOf(over.id as SectionKey);
    if (oldIdx < 0 || newIdx < 0) return;
    const next = arrayMove(orderedKeys, oldIdx, newIdx);
    await saveNettbutikkLayout({ order: next, hidden: Array.from(hiddenSet) });
    qc.invalidateQueries({ queryKey: ["/api/admin/user-prefs"] });
  };

  // Forecast-fill: når dagens omsetning/ordrer er 0, viser vi forventet
  // verdi i selve KPI-feltet i stedet for "0" — slik at dashbordet er
  // "alive" selv kl. 06 før første ordre. Vi viser også en "førsteordre-
  // pekepinn" når dagen ennå er tom.
  const forecast = forecastQ.data;
  const isEmptyDay = !!todayB && todayB.revenue === 0 && todayB.orders === 0;
  const fcRev = forecast?.expectedRevenue ?? null;
  // Estimer forventet ordreantall som forventet revenue / siste-7d-AOV
  // (faller tilbake til forrige dag eller 1).
  const last7Aov = monthly && monthly.current.length > 0 && today && today.totalOrders > 0
    ? today.totalRevenue / Math.max(1, today.totalOrders)
    : (yestB && yestB.orders > 0 ? yestB.revenue / yestB.orders : 0);
  const fcOrders = fcRev !== null && last7Aov > 0 ? Math.round(fcRev / last7Aov) : null;

  const omsetningValue = isEmptyDay && fcRev !== null
    ? `≈ ${formatOreAsKr(fcRev)}`
    : (todayB ? formatOreAsKr(omsetningKr) : "—");
  const omsetningSub = isEmptyDay && fcRev !== null
    ? "Forventet i dag (P50) — venter på første ordre"
    : "NOK";
  const ordreValue = isEmptyDay && fcOrders !== null
    ? `≈ ${fcOrders}`
    : (todayB ? String(ordreI) : "—");
  const ordreSub = isEmptyDay && fcOrders !== null
    ? `Forventet ordretall — venter på første ordre`
    : (todayB ? t("ecomKommandoSentral.fullfoert", { completed: todayB.completed }) : "—");

  // Build sections map slik at vi kan rendre i rekkefølgen layout dikterer.
  const sectionMap: Record<SectionKey, React.ReactNode> = {
    "morning-brief": (
      <MorningBriefSection key="morning-brief" />
    ),
    "ai-actions-today": (
      <AiActionsTodayStripe key="ai-actions-today" />
    ),
    "issues-inbox": (
      <IssuesInboxWidget key="issues-inbox" onNavSelect={onNavSelect} />
    ),
    "kpis": (
      <div key="kpis" className="grid grid-cols-5 gap-4">
        <KpiCard accent={accent} label="OMSETNING I DAG" value={omsetningValue} sub={omsetningSub}
          delta={anyKpiLoading ? "henter…" : omsetningDelta.text} deltaTone={omsetningDelta.tone} icon="$"
          onClick={goto("rapport")} testId="kpi-omsetning" anomaly={anomalyByMetric.revenue} />
        <KpiCard accent={accent} label="ORDRE I DAG" value={ordreValue} sub={ordreSub}
          delta={anyKpiLoading ? "henter…" : ordreDelta.text} deltaTone={ordreDelta.tone} icon="▤"
          onClick={goto("ordre")} testId="kpi-ordre" anomaly={anomalyByMetric.orders} />
        <KpiCard accent={accent} label="KONVERTERINGSRATE" value={todayB ? `${konvI}%` : "—"} sub={"fullført / totalt i dag"}
          delta={anyKpiLoading ? "henter…" : konvDelta.text} deltaTone={konvDelta.tone} icon="◎"
          onClick={goto("rapport")} testId="kpi-konvertering" />
        <KpiCard accent={accent} label={"AKTIVE HANDLEKURVER"} value={todayB ? String(handleI) : "—"} sub="ordre under behandling i dag"
          delta={anyKpiLoading ? "henter…" : handleDelta.text} deltaTone={handleDelta.tone} icon="!"
          onClick={goto("ordre")} testId="kpi-handlekurver" />
        <KpiCard
          accent={(needsAction?.total ?? 0) > 0 ? ACCENTS.amber : accent}
          label="VENTER CAPTURE"
          value={needsActionQ.isLoading ? "—" : String(needsAction?.total ?? 0)}
          sub={(needsAction?.total ?? 0) === 0 ? "ingen autoriseringer venter" : `${Object.entries(needsAction?.byProvider ?? {}).map(([k, v]) => `${k}: ${v}`).join(" · ")}`}
          delta={needsAction?.oldestAt ? `eldste: ${formatRelative(needsAction.oldestAt)}` : undefined}
          deltaTone={(needsAction?.total ?? 0) > 0 ? "down" : "neutral"}
          icon="↻"
          testId="kpi-needs-action"
        />
        <KpiCard
          accent={accent}
          label="BNPL (7d)"
          value={bnplPulsQ.isLoading ? "—" : String(bnplPuls?.totalCount ?? 0)}
          sub={(bnplPuls?.totalCount ?? 0) === 0 ? "ingen delbetalinger siste uke" : (bnplPuls?.rows ?? []).filter((r) => r.count > 0).map((r) => `${r.label}: ${r.count}`).join(" · ")}
          delta={bnplPuls && bnplPuls.totalMinor > 0 ? formatNok(bnplPuls.totalMinor / 100) : undefined}
          deltaTone="neutral"
          icon="≑"
          testId="kpi-bnpl-puls"
          onClick={goto("bnpl")}
        />
      </div>
    ),
    "ai-insights": (
      <AiInsightRow key="ai-insights" items={mergedInsights.length >= 3 ? mergedInsights : insights} />
    ),
    "charts": (
      <div key="charts" className="grid grid-cols-3 gap-4">
        <Card title="Omsetning" subtitle={"Siste 12 mnd vs. forrige år (NOK ÷ 1000)"} className="col-span-2"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className="w-2 h-2 bg-blue-600 rounded-full" />{"I år"}</span><span className="flex items-center gap-1"><span className="w-2 h-0.5 bg-slate-400 rounded-full" />I fjor</span></div>}
        >
          {monthQ.isLoading && <StateNote testId="state-omsetning-loading">{"Henter månedsomsetning…"}</StateNote>}
          {monthQ.isError && <StateNote testId="state-omsetning-error">{"Kunne ikke hente månedsomsetning"}: {(monthQ.error as Error).message}</StateNote>}
          {monthly && monthly.current.every((v) => v === 0) && monthly.previous.every((v) => v === 0) && (
            <StateNote testId="state-omsetning-empty">{"Ingen ordre i siste 12 mnd ennå."}</StateNote>
          )}
          {monthly && (monthly.current.some((v) => v > 0) || monthly.previous.some((v) => v > 0)) && (
            <LineChart series={monthly.current.map((v) => Math.round(v / 1000))} previousSeries={monthly.previous.map((v) => Math.round(v / 1000))} color={accent.hex} labels={monthly.labels} />
          )}
        </Card>
        <Card title="Ukens ordre" subtitle="Daglig volum — siste 7 dager">
          {snapQ.isLoading && <StateNote testId="state-bars-loading">Henter…</StateNote>}
          {snapQ.isError && <StateNote testId="state-bars-error">Feil: {(snapQ.error as Error).message}</StateNote>}
          {snap && ukeTotal === 0 && (
            <StateNote testId="state-bars-empty">{"Ingen ordre siste 7 dager ennå."}</StateNote>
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
    ),
    "donut-activity": (
      <div key="donut-activity" className="grid grid-cols-2 gap-4">
        <Card title="Konvertering" subtitle={"Fullførte ordre / totalt i dag"}>
          {snapQ.isLoading && <StateNote testId="state-konv-loading">Henter…</StateNote>}
          {snapQ.isError && <StateNote testId="state-konv-error">Feil: {(snapQ.error as Error).message}</StateNote>}
          {todayB && (
            <>
              <div className="flex justify-center">
                <Donut value={konvI} label={`${konvI}%`} sub={"FULLFØRT I DAG"} color={accent.hex} />
              </div>
              <div className="text-[11px] text-slate-500 text-center mt-2">{t("ecomKommandoSentral.ordreFullfoert", { completed: todayB.completed, orders: todayB.orders })}</div>
            </>
          )}
        </Card>
        <Card title="Live-aktivitet" subtitle="Siste hendelser — pushet via SSE">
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
    ),
    "salg-per-produkt": <SalgPerProduktWidget key="salg-per-produkt" />,
    "kanal-fordeling": (
      <Card key="kanal-fordeling" title="Kanal-fordeling" subtitle={"Siste døgn — andel av omsetning"}>
        {chQ.isLoading && <StateNote testId="state-kanal-loading">Henter kanal-fordeling…</StateNote>}
        {chQ.isError && <StateNote testId="state-kanal-error">Kunne ikke hente kanal-fordeling: {(chQ.error as Error).message}</StateNote>}
        {chQ.isSuccess && channels.length === 0 && (
          <StateNote testId="state-kanal-empty">{"Ingen kanaltrafikk registrert siste døgn."}</StateNote>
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
                <div className="text-[11px] text-slate-500">{formatOreAsKr(c.revenue)} kr — {c.orders} ordre</div>
                <div className="mt-3 h-1.5 bg-slate-100 rounded">
                  <div className={`h-1.5 ${accent.bg} rounded`} style={{ width: `${Math.min(100, Math.max(0, c.share))}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    ),
  };

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Dashboard"]}
      pageTitle="Nettbutikk"
      pageSubtitle="Salgs-kommandobro — sanntid fra ordre-tabellen"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button
            className={`text-sm border rounded-md px-3 py-1.5 hover:bg-slate-50 ${editLayout ? "border-blue-400 text-blue-600" : "border-slate-200"}`}
            data-testid="btn-edit-layout"
            onClick={() => setEditLayout((v) => !v)}
          >
            {editLayout ? "✓ Ferdig" : "⇅ Tilpass"}
          </button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-rapport" onClick={goto("rapport")}>{"≡ Generer rapport"}</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ai" onClick={goto("rapport")}>{"◎ Kjør AI-analyse"}</button>
        </>
      }
    >
      <div>
        {frontTitle && (
          <div
            className="text-[10px] font-mono uppercase tracking-[0.15em] text-slate-500 mb-1"
            data-testid="text-page-front"
          >
            {frontTitle}
          </div>
        )}
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">
          Nettbutikk – kommandosentral
        </div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
          {todayB ? `${todayB.orders} ordre i dag — ${formatOreAsKr(todayB.revenue)} kr i omsetning. Snitt ${formatOreAsKr(aov)} kr/ordre.` : "Henter dagens tall…"}
        </div>
      </div>

      {kpiErr && <StateNote testId="state-kpi-error">Kunne ikke hente daglig oversikt: {kpiErr.message}</StateNote>}

      {!editLayout && orderedKeys.map((key) => {
        const node = sectionMap[key];
        if (!node || isHidden(key)) return null;
        return <div key={key} data-section={key}>{node}</div>;
      })}

      {editLayout && (
        <DndContext sensors={dndSensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={[...orderedKeys]} strategy={verticalListSortingStrategy}>
            {orderedKeys.map((key) => (
              <SortableSection
                key={key}
                id={key}
                hidden={isHidden(key)}
                onToggleHide={() => toggleHidden(key)}
              >
                {sectionMap[key]}
              </SortableSection>
            ))}
          </SortableContext>
        </DndContext>
      )}

      <StateNote testId="state-kpi-disclaimer">
        {"Konverteringsrate måles som fullførte ordre delt på alle ordre i dag — ikke besøkende-til-kjøp. Aktive handlekurver er proxy basert på ordre i status pending/processing; ekte handlekurv-telemetri krever WooCommerce-synk."}
      </StateNote>
      <div data-testid="container-hub-nettbutikk" className="hidden" aria-hidden="true" />
    </NerveShell>
  );
}

// =====================================================================
// Task #1135 — Sortable seksjons-wrapper for dashboard-layout (dnd-kit).
// =====================================================================
function SortableSection({
  id,
  hidden,
  onToggleHide,
  children,
}: {
  id: SectionKey;
  hidden: boolean;
  onToggleHide: () => void;
  children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      data-section={id}
      data-testid={`section-${id}`}
      className="relative border border-dashed border-slate-300 rounded p-2"
    >
      <div className="flex items-center justify-between mb-1">
        <button
          type="button"
          className="text-[10px] font-mono uppercase tracking-wider text-slate-500 cursor-grab active:cursor-grabbing px-2 py-0.5 rounded hover:bg-slate-100"
          data-testid={`drag-handle-${id}`}
          {...attributes}
          {...listeners}
        >
          ⋮⋮ {id}
        </button>
        <button
          type="button"
          className="text-[10px] font-mono px-1.5 py-0.5 border border-slate-200 rounded hover:bg-slate-50"
          onClick={onToggleHide}
          data-testid={`btn-section-hide-${id}`}
        >
          {hidden ? "Vis" : "Skjul"}
        </button>
      </div>
      <div className={hidden ? "opacity-40 pointer-events-none" : ""}>{children}</div>
    </div>
  );
}

// =====================================================================
// Task #1135 — Morgen-brief: AI-cachet daglig oppsummering.
// =====================================================================
function MorningBriefSection() {
  const { data, isLoading, isError, refresh } = useMorningBrief();
  return (
    <Card
      title="Morgen-brief"
      subtitle={data ? `Generert ${formatRelative(data.generatedAt)} ${data.cached ? "(cachet)" : "(ferskt)"}` : "AI-oppsummering av dagens viktigste"}
      action={
        <button
          type="button"
          className="text-[11px] font-mono px-2.5 py-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          onClick={() => refresh.mutate()}
          disabled={refresh.isPending}
          data-testid="btn-morning-brief-refresh"
        >
          {refresh.isPending ? "Genererer…" : "Generer på nytt"}
        </button>
      }
    >
      {isLoading && <StateNote testId="state-morning-brief-loading">Henter morgen-brief…</StateNote>}
      {isError && <StateNote testId="state-morning-brief-error">Kunne ikke hente morgen-brief.</StateNote>}
      {data && (
        <div data-testid="block-morning-brief">
          <div className="text-[14px] font-semibold text-slate-800 mb-2" data-testid="text-morning-brief-headline">{data.headline}</div>
          <ul className="text-[13px] text-slate-700 space-y-1 list-disc pl-5 mb-3">
            {data.bullets.map((b, i) => (
              <li key={i} data-testid={`text-morning-brief-bullet-${i}`}>{b}</li>
            ))}
          </ul>
          {data.priorities && data.priorities.length > 0 && (
            <div className="border-t border-slate-100 pt-3" data-testid="block-morning-brief-priorities">
              <div className="text-[10px] tracking-[0.15em] uppercase text-slate-500 mb-2">Dagens 3 prioriteringer</div>
              <div className="flex flex-wrap gap-2">
                {data.priorities.map((p, i) => (
                  <a
                    key={i}
                    href={p.href}
                    className="inline-flex items-center gap-1 text-[12px] font-medium px-3 py-1.5 rounded-md border border-blue-200 text-blue-700 bg-blue-50 hover:bg-blue-100"
                    data-testid={`btn-morning-brief-priority-${i}`}
                    title={p.reason}
                  >
                    → {p.label}
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

// =====================================================================
// Task #1135 — Stripe som viser AI-handlinger utført siste 24t med
// revert-knapp i revert-vinduet.
// =====================================================================
function AiActionsTodayStripe() {
  const { t } = useTranslation();
  const { data, isLoading, revert } = useAiActionsToday();
  const actions: AiActionTodayDto[] = data?.actions ?? [];
  if (isLoading) return <StateNote testId="state-ai-actions-loading">Henter AI-handlinger…</StateNote>;
  if (actions.length === 0) {
    return (
      <Card title="AI har gjort i dag" subtitle="Ingen automatiske handlinger siste 24 timer">
        <StateNote testId="state-ai-actions-empty">{"Ingen utførte AI-handlinger siste 24t."}</StateNote>
      </Card>
    );
  }
  return (
    <Card
      title="AI har gjort i dag"
      subtitle={t("ecomKommandoSentral.handlingUtfoert", { actionslength: actions.length, actionslength1er: actions.length === 1 ? "" : "er" })}
    >
      <ul className="divide-y divide-slate-100" data-testid="list-ai-actions-today">
        {actions.map((a) => {
          const canRevert = a.reversalToken !== null
            && a.revertableUntil !== null
            && new Date(a.revertableUntil).getTime() > Date.now()
            && a.status === "executed";
          return (
            <li key={a.id} className="flex items-start justify-between gap-3 py-2.5" data-testid={`row-ai-action-${a.id}`}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-blue-600">{a.type}</span>
                  <span className="text-[10px] text-slate-400">{formatRelative(a.executedAt)}</span>
                </div>
                <div className="text-[13px] font-medium text-slate-800" data-testid={`text-ai-action-title-${a.id}`}>{a.title}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{a.consequenceText}</div>
              </div>
              {canRevert && (
                <button
                  type="button"
                  className="text-[11px] font-mono px-2.5 py-1 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                  disabled={revert.isPending}
                  onClick={() => revert.mutate({ id: a.id, reversalToken: a.reversalToken! })}
                  data-testid={`btn-revert-${a.id}`}
                >
                  Reverser
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// Task #746 — "Det som krever handling i dag"-widget. Samler dagens
// reelle gjøremål på toppen av admin-dashbordet: mislykte abonnement-
// betalinger, ordre med SLA-risiko, ute-av-lager, ferske refusjons-
// saker, drift-varsler. Hver linje peker til riktig drawer/hub.
//
// Tallene kommer fra eksisterende hooks der det finnes (lager- og
// abonnement-data); refusjon/SLA/drift er mockup-tall i påvente av at
// de respektive endepunktene returnerer aggregat-tall.
type IssueRow = {
  id: string;
  label: string;
  count: number;
  tone: "crit" | "warn" | "info";
  hint: string;
  navId: string;
};

function IssuesInboxWidget({
  onNavSelect,
}: {
  onNavSelect: ((id: string, hub?: string) => void) | undefined;
}) {
  const { t } = useTranslation();
  const invQ = useInventoryAlerts();
  const atRiskQ = useQuery<{ rows: AtRiskRow[]; total: number }>({
    queryKey: ["/api/admin/internal-subscriptions/at-risk?limit=5"],
    queryFn: () =>
      fetch("/api/admin/internal-subscriptions/at-risk?limit=5", { credentials: "include" })
        .then((r) => (r.ok ? r.json() : { rows: [], total: 0 })),
    refetchInterval: 60_000,
  });
  const oosCount = invQ.data?.alerts.filter((a) => a.severity === "out").length ?? 0;
  const lowCount = invQ.data?.alerts.filter((a) => a.severity === "low").length ?? 0;
  const failedPayments = atRiskQ.data?.rows.filter((r) => r.status === "on-hold").length ?? 0;

  // Mockup-felt — disse hentes fra ekte aggregator når Driftsko/Refusjon-
  // endepunktene returnerer tellere. Tall vises bare hvis > 0 så
  // dashbordet ikke skriker når alt er ok.
  const slaQ = useQuery<{ items?: { id: string }[] } | null>({
    queryKey: ["/api/admin/inbox/sla-status"],
    queryFn: () =>
      fetch("/api/admin/inbox/sla-status", { credentials: "include" })
        .then((r) => (r.ok ? r.json() : null)),
    refetchInterval: 60_000,
  });
  const refundsQ = useQuery<{ rows?: unknown[] } | null>({
    queryKey: ["/api/admin/refunds?status=pending"],
    queryFn: () =>
      fetch("/api/admin/refunds?status=pending", { credentials: "include" })
        .then((r) => (r.ok ? r.json() : null)),
    refetchInterval: 60_000,
  });
  const driftQ = useQuery<{ alerts?: { severity: string }[] } | null>({
    queryKey: ["/api/admin/drift/alerts?open=1"],
    queryFn: () =>
      fetch("/api/admin/drift/alerts?open=1", { credentials: "include" })
        .then((r) => (r.ok ? r.json() : null)),
    refetchInterval: 60_000,
  });
  const slaAtRisk = Array.isArray(slaQ.data?.items) ? (slaQ.data!.items!.length) : 0;
  const refundsOpen = Array.isArray(refundsQ.data?.rows) ? (refundsQ.data!.rows!.length) : 0;
  const driftAlerts = Array.isArray(driftQ.data?.alerts)
    ? driftQ.data!.alerts!.filter((a) => a.severity === "crit" || a.severity === "warn").length
    : 0;

  const rows: IssueRow[] = [
    {
      id: "failed-payments",
      label: t("_shell.home.issuesRow"),
      count: failedPayments,
      tone: failedPayments > 0 ? "crit" : "info",
      hint: t("_shell.home.issuesRowFailed"),
      navId: "abo",
    },
    {
      id: "sla-risk",
      label: t("_shell.home.issuesRowSlaLabel"),
      count: slaAtRisk,
      tone: slaAtRisk > 0 ? "warn" : "info",
      hint: t("_shell.home.issuesRowSlaHint"),
      navId: "ordre",
    },
    {
      id: "oos",
      label: t("_shell.home.issuesRowOosLabel"),
      count: oosCount,
      tone: oosCount > 0 ? "crit" : "info",
      hint: lowCount > 0 ? t("_shell.home.issuesRowOosHintMore", { count: lowCount }) : t("_shell.home.issuesRowOosHintUrgent"),
      navId: "lager",
    },
    {
      id: "refunds",
      label: t("_shell.home.issuesRowRefundsLabel"),
      count: refundsOpen,
      tone: refundsOpen > 0 ? "warn" : "info",
      hint: t("_shell.home.issuesRowRefundsHint"),
      navId: "ordre",
    },
    {
      id: "drift",
      label: t("_shell.home.issuesRowDriftLabel"),
      count: driftAlerts,
      tone: driftAlerts > 0 ? "crit" : "info",
      hint: t("_shell.home.issuesRowDriftHint"),
      navId: "drift",
    },
  ];
  const total = rows.reduce((s, r) => s + r.count, 0);
  const visibleRows = total === 0 ? rows.slice(0, 0) : rows.filter((r) => r.count > 0);
  const defaultFront = useDefaultFront();
  const frontId = defaultFront.data?.id ?? null;

  return (
    <Card
      title={t("_shell.home.issuesInboxTitle")}
      subtitle={total === 0 ? t("_shell.home.issuesInboxNoneOpen") : (total === 1 ? t("_shell.home.issuesInboxOpen") : t("_shell.home.issuesInbox", { count: total }))}
      action={
        <span className={`text-[10px] font-mono tracking-wider ${total === 0 ? "text-emerald-600" : "text-amber-600"}`} data-testid="text-issues-total">
          {total === 0 ? t("_shell.home.issuesInboxAllClear") : t("_shell.home.issuesInboxInQueue", { count: total })}
        </span>
      }
    >
      {atRiskQ.isLoading || invQ.isLoading ? (
        <StateNote testId="state-issues-loading">{t("_shell.home.issuesInboxLoading")}</StateNote>
      ) : total === 0 ? (
        <StateNote testId="state-issues-empty">{t("_shell.home.issuesInboxEmpty")}</StateNote>
      ) : (
        <ul className="divide-y divide-slate-100">
          {visibleRows.map((row) => {
            const toneCls =
              row.tone === "crit" ? "text-rose-600 bg-rose-50 border-rose-200"
              : row.tone === "warn" ? "text-amber-700 bg-amber-50 border-amber-200"
              : "text-slate-600 bg-slate-50 border-slate-200";
            return (
              <li
                key={row.id}
                className="flex items-center justify-between gap-3 py-2.5 cursor-pointer hover:bg-slate-50 -mx-2 px-2 rounded transition"
                onClick={() => onNavSelect?.(row.navId, "nettbutikk")}
                data-testid={`row-issue-${row.id}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className={`text-[11px] font-mono font-semibold tabular-nums px-2 py-0.5 rounded border ${toneCls}`} data-testid={`count-issue-${row.id}`}>
                    {row.count}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-slate-800">{row.label}</div>
                    <div className="text-[11px] text-slate-500 truncate">{row.hint}</div>
                  </div>
                </div>
                <span className="text-[11px] text-slate-400 font-mono">→</span>
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-4 pt-3 border-t border-slate-100">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500">{t("_shell.home.aiPrioritertLabel")}</span>
          <a
            href="/admin/nettbutikk/smart-inboks?tab=smart"
            className="text-[10px] font-mono text-blue-600 hover:underline"
            data-testid="link-smart-inbox-show-all"
          >
            {t("_shell.home.visAlleLink")}
          </a>
        </div>
        <SmartInboxSection frontId={frontId} limit={5} />
      </div>
    </Card>
  );
}

// Smart inbox-AI: AI-prioritert handlings-kø med execute/snooze/dismiss.
type InboxSeverity = "info" | "warn" | "action_needed" | "crit";
interface InboxSignalDto {
  id: string;
  type: string;
  severity: InboxSeverity;
  title: string;
  body: string;
  suggestionId: string | null;
  context: Record<string, unknown>;
  generatedBy?: string;
  createdAt: string;
  dismissedAt: string | null;
  snoozedUntil: string | null;
}

function severityLabel(s: InboxSeverity, t: (k: string) => string): { label: string; cls: string } {
  switch (s) {
    case "crit":
      return { label: t("_shell.home.severityCrit"), cls: "text-rose-700 bg-rose-50 border-rose-200" };
    case "action_needed":
      return { label: t("_shell.home.severityAction"), cls: "text-amber-700 bg-amber-50 border-amber-200" };
    case "warn":
      return { label: t("_shell.home.severityWarn"), cls: "text-amber-600 bg-amber-50 border-amber-200" };
    default:
      return { label: t("_shell.home.severityInfo"), cls: "text-slate-600 bg-slate-50 border-slate-200" };
  }
}

export function SmartInboxSection({ frontId, limit = 5 }: { frontId?: string | null; limit?: number }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const queryKey = ["/api/admin/inbox/signals", frontId ?? "all", limit];
  const [confirmSignal, setConfirmSignal] = useState<InboxSignalDto | null>(null);
  const q = useQuery<{ signals: InboxSignalDto[] }>({
    queryKey,
    queryFn: () => {
      const params = new URLSearchParams({ limit: String(limit) });
      if (frontId) params.set("frontId", frontId);
      return fetch(`/api/admin/inbox/signals?${params.toString()}`, { credentials: "include" })
        .then((r) => (r.ok ? r.json() : { signals: [] }));
    },
    refetchInterval: 60_000,
  });

  const invalidate = () => qc.invalidateQueries({ queryKey });

  const execMut = useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(`/api/admin/inbox/signals/${id}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({}),
      });
      if (!r.ok) throw new Error((await r.json()).error ?? "Feilet");
      return r.json();
    },
    onSuccess: invalidate,
  });
  const dismissMut = useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(`/api/admin/inbox/signals/${id}/dismiss`, {
        method: "POST",
        credentials: "include",
      });
      if (!r.ok) throw new Error((await r.json()).error ?? "Feilet");
      return r.json();
    },
    onSuccess: invalidate,
  });
  const snoozeMut = useMutation({
    mutationFn: async (vars: { id: string; hours: number }) => {
      const r = await fetch(`/api/admin/inbox/signals/${vars.id}/snooze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ hours: vars.hours }),
      });
      if (!r.ok) throw new Error((await r.json()).error ?? "Feilet");
      return r.json();
    },
    onSuccess: invalidate,
  });

  const signals = q.data?.signals ?? [];
  // Task #1135 — proaktiv fallback: når smart-inbox-køen er tom skal
  // AI-prioritert-feltet likevel vise minst 3 forslag (anomalier,
  // prognose, lager osv.) slik at admin alltid har neste-skritt.
  const proactiveQ = useProactiveInsights();
  if (q.isLoading) return <StateNote testId="state-smart-inbox-loading">{t("_shell.home.inboxLoadingSignals")}</StateNote>;
  if (signals.length === 0) {
    // API returnerer { items: [...] } — pakk ut riktig felt før bruk.
    const items = proactiveQ.data?.items ?? [];
    if (items.length === 0) {
      return <StateNote testId="state-smart-inbox-empty">{"Ingen AI-signaler akkurat nå."}</StateNote>;
    }
    return (
      <ul className="divide-y divide-slate-100" data-testid="list-smart-inbox-proactive">
        {items.slice(0, Math.max(3, limit)).map((p) => (
          <li key={p.id} className="py-2 flex items-start gap-2" data-testid={`row-proactive-${p.id}`}>
            <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
              p.tone === "kritisk" ? "text-rose-700 bg-rose-50 border-rose-200"
              : p.tone === "advarsel" ? "text-amber-700 bg-amber-50 border-amber-200"
              : "text-emerald-700 bg-emerald-50 border-emerald-200"
            }`}>{p.label}</span>
            <div className="flex-1 min-w-0">
              <div className="text-[12px] text-slate-800 truncate">{p.text}</div>
              <div className="text-[11px] text-slate-500 truncate">{p.sub}</div>
            </div>
            {p.href && (
              <a href={p.href} className="text-[11px] text-blue-600 hover:underline" data-testid={`link-proactive-${p.id}`}>→</a>
            )}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="divide-y divide-slate-100" data-testid="list-smart-inbox">
      {signals.map((s) => {
        const sev = severityLabel(s.severity, t);
        return (
          <li key={s.id} className="py-3 -mx-2 px-2" data-testid={`row-signal-${s.id}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <span
                    className={`text-[10px] font-mono font-semibold uppercase tracking-wider px-2 py-0.5 rounded border ${sev.cls}`}
                    data-testid={`badge-severity-${s.id}`}
                  >
                    {sev.label}
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">{s.type}</span>
                </div>
                <div className="text-[13px] font-semibold text-slate-800" data-testid={`text-signal-title-${s.id}`}>{s.title}</div>
                <div className="text-[12px] text-slate-600 mt-0.5">{s.body}</div>
                {s.type === "budget_pacing_burnout" ? (
                  <PacingSignalCard signalId={s.id} context={s.context} onAction={invalidate} />
                ) : null}
              </div>
              <InboxSignalInfoButton signal={s} />
            </div>
            <div className="flex items-center gap-2 mt-2">
              {s.suggestionId ? (
                <button
                  type="button"
                  className="text-[11px] font-mono px-2.5 py-1 rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                  disabled={execMut.isPending}
                  onClick={() => setConfirmSignal(s)}
                  data-testid={`button-execute-${s.id}`}
                >
                  {"Utfør"}
                </button>
              ) : null}
              <button
                type="button"
                className="text-[11px] font-mono px-2.5 py-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                disabled={snoozeMut.isPending}
                onClick={() => snoozeMut.mutate({ id: s.id, hours: 24 })}
                data-testid={`button-snooze-${s.id}`}
              >
                Utsett 24t
              </button>
              <button
                type="button"
                className="text-[11px] font-mono px-2.5 py-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                disabled={dismissMut.isPending}
                onClick={() => dismissMut.mutate(s.id)}
                data-testid={`button-dismiss-${s.id}`}
              >
                Skjul
              </button>
            </div>
          </li>
        );
      })}
      {confirmSignal ? (
        <li className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 list-none" data-testid="modal-confirm-execute">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4 p-5">
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-1">{"Bekreft handling"}</div>
            <div className="text-[15px] font-semibold text-slate-900 mb-2" data-testid="text-confirm-title">{confirmSignal.title}</div>
            <div className="text-[13px] text-slate-700 mb-3" data-testid="text-confirm-body">{confirmSignal.body}</div>
            <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5 mb-4">
              {"Reverserbart i 24 timer fra utførelse."}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className="text-[12px] font-mono px-3 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                onClick={() => setConfirmSignal(null)}
                data-testid="button-confirm-cancel"
              >
                {"Avbryt"}
              </button>
              <button
                type="button"
                className="text-[12px] font-mono px-3 py-1.5 rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                disabled={execMut.isPending}
                onClick={() => {
                  const id = confirmSignal.id;
                  setConfirmSignal(null);
                  execMut.mutate(id);
                }}
                data-testid="button-confirm-execute"
              >
                {execMut.isPending ? "Utfører…" : "Bekreft og utfør"}
              </button>
            </div>
          </div>
        </li>
      ) : null}
    </ul>
  );
}

type AtRiskRow = { id: string; status: string };

type RangeKey = "today" | "week" | "month";
type SortKey = "units" | "revenue" | "name";

const RANGE_OPTIONS: { key: RangeKey; label: string; sub: string }[] = [
  { key: "today", label: "I dag", sub: "Siste 24 timer" },
  { key: "week", label: "Uke", sub: "Siste 7 dager" },
  { key: "month", label: "Måned", sub: "Siste 30 dager" },
];

function SalgPerProduktWidget() {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const [range, setRange] = useState<RangeKey>("week");
  const [sortKey, setSortKey] = useState<SortKey>("revenue");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");

  const q = useTopProducts({ range, limit: 25 });
  const products = q.data?.products ?? [];
  const rangeMeta = RANGE_OPTIONS.find((r) => r.key === range)!;

  const sorted = useMemo(() => {
    const copy = [...products];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "name") {
        cmp = a.name.localeCompare(b.name, "nb");
      } else if (sortKey === "units") {
        cmp = a.units - b.units;
      } else {
        cmp = a.revenue - b.revenue;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [products, sortKey, sortDir]);

  const totalUnits = products.reduce((s, p) => s + p.units, 0);
  const totalRevenue = products.reduce((s, p) => s + p.revenue, 0);

  const setSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir(key === "name" ? "asc" : "desc");
    }
  };

  const sortIndicator = (key: SortKey) => {
    if (key !== sortKey) return <span className="text-slate-300">↕</span>;
    return <span className="text-slate-700">{sortDir === "desc" ? "↓" : "↑"}</span>;
  };

  const openProductDetail = (slug: string, name: string) => {
    // Tidligere standalone-side ProduktDetalj er fjernet — bruk Produkter-
    // listen i nettbutikk-huben. ProduktDetaljDrawer åpnes derfra ved klikk
    // på rad. ?focus=<slug> brukes som hint slik at listen kan auto-åpne
    // drawer for valgt produkt.
    setLocation(`/admin/nettbutikk/prod?focus=${encodeURIComponent(slug)}&from=salgs-dashbord&name=${encodeURIComponent(name)}`);
  };

  return (
    <Card
      title="Salg per produkt"
      subtitle={t("ecomKommandoSentral.sortbarOversiktHverSku", { rangeMetasub: rangeMeta.sub })}
      action={
        <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-md p-0.5" data-testid="group-range">
          {RANGE_OPTIONS.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRange(r.key)}
              className={`text-[11px] px-2.5 py-1 rounded ${range === r.key ? `${accent.bg} text-white` : "text-slate-600 hover:bg-white"}`}
              data-testid={`btn-range-${r.key}`}
              aria-pressed={range === r.key}
            >
              {r.label}
            </button>
          ))}
        </div>
      }
    >
      {q.isLoading && <StateNote testId="state-salg-prod-loading">Henter salg per produkt…</StateNote>}
      {q.isError && (
        <StateNote testId="state-salg-prod-error">
          Kunne ikke hente salg per produkt: {(q.error as Error).message}
        </StateNote>
      )}
      {q.isSuccess && products.length === 0 && (
        <StateNote testId="state-salg-prod-empty">Ingen produktsalg registrert i valgt periode.</StateNote>
      )}
      {q.isSuccess && products.length > 0 && (
        <>
          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-2">
            <div data-testid="text-salg-prod-summary">
              {products.length} produkt{products.length === 1 ? "" : "er"} · {totalUnits} solgte enheter ·{" "}
              <span className="text-slate-700 font-semibold">{formatOreAsKr(totalRevenue)} kr</span> totalt
            </div>
            <div className="text-slate-400">{"Klikk en rad for å åpne produkt-detaljside i Creative Intelligence"}</div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="table-salg-per-produkt">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">
                    <button
                      type="button"
                      onClick={() => setSort("name")}
                      className="inline-flex items-center gap-1 hover:text-slate-700"
                      data-testid="btn-sort-name"
                    >
                      Produkt {sortIndicator("name")}
                    </button>
                  </th>
                  <th className="text-left">Kategori</th>
                  <th className="text-right">
                    <button
                      type="button"
                      onClick={() => setSort("units")}
                      className="inline-flex items-center gap-1 hover:text-slate-700"
                      data-testid="btn-sort-units"
                    >
                      Solgt {sortIndicator("units")}
                    </button>
                  </th>
                  <th className="text-right">
                    <button
                      type="button"
                      onClick={() => setSort("revenue")}
                      className="inline-flex items-center gap-1 hover:text-slate-700"
                      data-testid="btn-sort-revenue"
                    >
                      Omsetning {sortIndicator("revenue")}
                    </button>
                  </th>
                  <th className="text-right">7d trend</th>
                  <th className="text-right">Lager</th>
                  <th className="text-right">CI</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => {
                  const sharePct = totalRevenue > 0 ? Math.round((r.revenue / totalRevenue) * 100) : 0;
                  const activate = () => openProductDetail(r.slug || r.id, r.name);
                  return (
                    <tr
                      key={r.id}
                      className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60 focus:outline-none focus:bg-slate-100"
                      onClick={activate}
                      {...rowKeyboardProps(activate)}
                      aria-label={t("ecomKommandoSentral.aapneProdukt", { rname: r.name })}
                      data-testid={`row-salg-prod-${r.slug || r.id}`}
                    >
                      <td className="py-2.5 font-medium text-slate-800">{r.name}</td>
                      <td className="text-slate-500 text-xs">{r.category || "—"}</td>
                      <td className="text-right tabular-nums">{r.units}</td>
                      <td className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          <span className="text-[10px] text-slate-400 tabular-nums">{sharePct}%</span>
                          <span className="font-semibold tabular-nums" data-testid={`text-revenue-${r.slug || r.id}`}>{formatOreAsKr(r.revenue)}</span>
                        </div>
                      </td>
                      <td className="text-right">
                        <div className="inline-block" data-testid={`spark-${r.slug || r.id}`}>
                          {r.trend.length > 1
                            ? <Sparkline data={r.trend.map((p) => p.units)} color={accent.hex} />
                            : <span className="text-[10px] text-slate-400">—</span>}
                        </div>
                      </td>
                      <td className="text-right">
                        <StatusPill tone={stockTone(r.stockStatus)}>{stockText(r.stockStatus)}</StatusPill>
                      </td>
                      <td className="text-right">
                        <button
                          type="button"
                          className={`text-[11px] ${accent.text} hover:underline`}
                          onClick={(e) => { e.stopPropagation(); activate(); }}
                          data-testid={`btn-open-ci-${r.slug || r.id}`}
                          aria-label={t("ecomKommandoSentral.aapne2", { rname: r.name })}
                        >
                          {"Åpne →"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}
