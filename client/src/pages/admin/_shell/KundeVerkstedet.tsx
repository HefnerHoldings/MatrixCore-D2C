import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, Donut, StatusPill, Sparkline, ACCENTS, useNerveNavSelect } from "./_shell";
import { Kunde360DrawerOverlay, KundeRecord } from "./Kunde360Drawer";
import { useOverlayParam } from "./useOverlayParam";
import { ErrorBanner, describeError } from "./_states";
import { useCustomerStats, useCustomers, useOrderStats, customerName, customerInitials, formatNok, formatOreAsKr, formatRelative, rowKeyboardProps, type CustomerRow } from "@/hooks/useAdminApi";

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

function useSegmentLabel() {
  const { t } = useTranslation();
  return useCallback((seg: string | null): string => {
    if (!seg) return t("customers.segmentLabels.new");
    const s = seg.toLowerCase();
    if (s.includes("champ") || s === "vip") return t("customers.segmentLabels.vip");
    if (s.includes("loyal") || s.includes("lojal")) return t("customers.segmentLabels.loyal");
    if (s.includes("risk") || s.includes("risiko")) return t("customers.segmentLabels.risk");
    if (s.includes("block")) return t("customers.segmentLabels.blocked");
    if (s.includes("new") || s === "ny") return t("customers.segmentLabels.new");
    return seg;
  }, [t]);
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
  const { t } = useTranslation();
  const segmentLabel = useSegmentLabel();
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
    if (!stats) return [
      { c: "bg-emerald-500", l: t("customers.rfm.vip"), v: "—" },
      { c: accent.bg, l: t("customers.rfm.loyal"), v: "—" },
      { c: "bg-amber-500", l: t("customers.rfm.risk"), v: "—" },
      { c: "bg-rose-500", l: t("customers.rfm.blocked"), v: "—" },
    ];
    return [
      { c: "bg-emerald-500", l: t("customers.rfm.vip"), v: String(stats.champions) },
      { c: accent.bg, l: t("customers.rfm.loyal"), v: String(stats.loyal) },
      { c: "bg-amber-500", l: t("customers.rfm.risk"), v: String(stats.atRisk) },
      { c: "bg-rose-500", l: t("customers.rfm.blocked"), v: String(stats.blocked) },
    ];
  }, [stats, t]);

  const lonsommeAndel = useMemo(() => {
    if (!stats || !stats.total) return 0;
    return Math.round(((stats.champions + stats.loyal) / stats.total) * 100);
  }, [stats]);

  const newSegmentName = t("customers.newSegmentName");
  const segmentBuilderName = t("customers.segmentBuilder");

  const resolveKunde = useCallback((id: string): KundeRecord | null => {
    if (id === "nytt-segment") return { id: "nytt-segment", navn: newSegmentName, initialer: "++", segment: segmentBuilderName };
    const r = topp.find((x) => x.id === id);
    if (!r) return null;
    return { id: r.id, navn: customerName(r), initialer: customerInitials(r), segment: segmentLabel(r.rfmSegment) };
  }, [topp, segmentLabel, newSegmentName, segmentBuilderName]);
  const [valgtKunde, setValgtKunde] = useOverlayParam<KundeRecord>("kunde", resolveKunde);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={[t("customers.crumbWorkshop"), t("customers.crumbOverview")]}
      pageTitle={t("customers.pageTitle")}
      pageSubtitle={t("customers.pageSubtitle")}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export">{t("customers.export")}</button>
          <button onClick={() => setValgtKunde({ id: "nytt-segment", navn: newSegmentName, initialer: "++", segment: segmentBuilderName }, "nytt-segment")} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-segment">{t("customers.buildSegment")}</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">{t("customers.portfolioTitle")}</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
          {stats ? t("customers.summary.totalCustomers", { count: stats.total.toLocaleString("nb-NO") as unknown as number }) : t("customers.summary.loading")}
          {oStats ? t("customers.summary.openOrders", { count: oStats.pendingOrders }) : ""}
          {stats ? t("customers.summary.atRisk", { count: stats.atRisk }) : ""}.
        </div>
      </div>

      {customerStats.isError && (
        <ErrorBanner
          title={t("customers.errors.stats")}
          detail={describeError(customerStats.error)}
          onRetry={() => customerStats.refetch()}
        />
      )}
      {topCustomers.isError && (
        <ErrorBanner
          title={t("customers.errors.top")}
          detail={describeError(topCustomers.error)}
          onRetry={() => topCustomers.refetch()}
        />
      )}
      {orderStats.isError && (
        <ErrorBanner
          title={t("customers.errors.orderStats")}
          detail={describeError(orderStats.error)}
          onRetry={() => orderStats.refetch()}
        />
      )}

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label={t("customers.kpi.active")} value={stats ? stats.total.toLocaleString("nb-NO") : "—"} sub={t("customers.kpi.activeSub")} delta={stats ? t("customers.kpi.activeDelta", { count: stats.champions + stats.loyal }) : t("customers.kpi.fetching")} deltaTone={stats ? "up" : "neutral"} icon="◉"
          onClick={goto("loyal")} testId="kpi-aktive-kunder" />
        <KpiCard accent={accent} label={t("customers.kpi.newToday")} value={topp.length ? String(newToday) : "—"} sub={topp.length ? t("customers.kpi.newTodaySub") : t("customers.kpi.fetching")} delta={topp.length ? t("customers.kpi.newTodayDelta", { count: topp.length }) : ""} deltaTone="neutral" icon="+"
          onClick={goto("loyal")} testId="kpi-nye-kunder" />
        <KpiCard accent={accent} label={t("customers.kpi.vip")} value={stats ? String(stats.champions) : "—"} sub={t("customers.kpi.vipSub")} delta={stats && stats.total ? t("customers.kpi.vipDelta", { percent: Math.round((stats.champions / stats.total) * 100) }) : ""} deltaTone="up" icon="★"
          onClick={goto("loyal")} testId="kpi-vip" />
        <KpiCard accent={accent} label={t("customers.kpi.openOrders")} value={oStats ? String(oStats.pendingOrders) : "—"} sub={oStats ? t("customers.kpi.openOrdersSub", { count: oStats.completedOrders }) : t("customers.kpi.fetching")} delta={oStats ? t("customers.kpi.openOrdersDelta", { amount: formatOreAsKr(oStats.pendingRevenue) }) : ""} deltaTone={oStats && oStats.pendingOrders > 0 ? "up" : "neutral"} icon="▤"
          onClick={goto("ordre")} testId="kpi-aapne-ordre" />
      </div>

      <AiInsightRow
        items={[
          { tone: "kritisk", label: t("customers.insight.criticalLabel"),
            text: customerStats.isError ? t("customers.insight.criticalUnavailable") : (stats ? t("customers.insight.criticalText", { count: stats.atRisk }) : t("customers.insight.criticalLoading")),
            sub: customerStats.isError ? `${t("customers.insight.errorPrefix")}: ${(customerStats.error as Error).message}` : t("customers.insight.criticalSub"),
            onClick: goto("loyal"), testId: "ai-insight-vip-winback" },
          { tone: "mulighet", label: t("customers.insight.opportunityLabel"),
            text: customerStats.isError ? t("customers.insight.opportunityUnavailable") : (stats ? t("customers.insight.opportunityText", { count: stats.loyal }) : t("customers.insight.opportunityLoading")),
            sub: customerStats.isError ? `${t("customers.insight.errorPrefix")}: ${(customerStats.error as Error).message}` : t("customers.insight.opportunitySub"),
            onClick: goto("seg"), testId: "ai-insight-rfm-segment" },
          { tone: "advarsel", label: t("customers.insight.warningLabel"),
            text: orderStats.isError ? t("customers.insight.warningUnavailable") : (orderStats.isSuccess ? (oStats!.cancelledOrders > 0 ? t("customers.insight.warningCancelled", { count: oStats!.cancelledOrders }) : t("customers.insight.warningNone")) : t("customers.insight.warningLoading")),
            sub: orderStats.isError ? `${t("customers.insight.errorPrefix")}: ${(orderStats.error as Error).message}` : t("customers.insight.warningSub"),
            onClick: goto("anm"), testId: "ai-insight-nps-frakt" },
        ]}
      />

      <div className="grid grid-cols-3 gap-4">
        <Card title={t("customers.topCustomers.title")} subtitle={t("customers.topCustomers.subtitle")} className="col-span-2"
          action={<div className="flex gap-1 text-[11px]"><span className={`px-2 py-0.5 rounded-full ${accent.soft} ${accent.text}`}>{t("customers.topCustomers.tagLtv")}</span><span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">{t("customers.topCustomers.tagFreq")}</span><span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">{t("customers.topCustomers.tagRecency")}</span></div>}
        >
          {topCustomers.isLoading && <StateNote testId="state-topkunder-loading">{t("customers.topCustomers.loading")}</StateNote>}
          {topCustomers.error && <StateNote testId="state-topkunder-error">{t("customers.topCustomers.errorPrefix")} {String((topCustomers.error as Error).message)}</StateNote>}
          {!topCustomers.isLoading && !topCustomers.error && topp.length === 0 && (
            <StateNote testId="state-topkunder-empty">{t("customers.topCustomers.empty")}</StateNote>
          )}
          {topp.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">{t("customers.topCustomers.col.customer")}</th>
                  <th className="text-left">{t("customers.topCustomers.col.segment")}</th>
                  <th className="text-right">{t("customers.topCustomers.col.orders")}</th>
                  <th className="text-right">{t("customers.topCustomers.col.revenue")}</th>
                  <th className="text-right">{t("customers.topCustomers.col.aov")}</th>
                  <th className="text-right">{t("customers.topCustomers.col.last")}</th>
                  <th className="text-right">{t("customers.topCustomers.col.trend")}</th>
                </tr>
              </thead>
              <tbody>
                {topp.map((r) => {
                  const navn = customerName(r);
                  const init = customerInitials(r);
                  const aov = r.totalOrders > 0 ? Math.round(r.totalRevenue / r.totalOrders) : 0;
                  const activate = () => setValgtKunde({ id: r.id, navn, initialer: init, segment: segmentLabel(r.rfmSegment) }, r.id);
                  return (
                    <tr key={r.id} className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60 focus:outline-none focus:bg-slate-100" onClick={activate} {...rowKeyboardProps(activate)} aria-label={t("customers.topCustomers.openAria", { name: navn })} data-testid={`row-kunde-${r.id}`}>
                      <td className="py-2.5">
                        <div className="flex items-center gap-2">
                          <div className={`w-7 h-7 rounded-full ${accent.bg} text-white text-[10px] grid place-items-center font-semibold`}>{init}</div>
                          <span className="font-medium text-slate-800">{navn}</span>
                        </div>
                      </td>
                      <td><StatusPill tone={rfmRowTone(r)}>{segmentLabel(r.rfmSegment)}</StatusPill></td>
                      <td className="text-right tabular-nums">{r.totalOrders}</td>
                      <td className="text-right font-semibold tabular-nums">{formatOreAsKr(r.totalRevenue)}</td>
                      <td className="text-right tabular-nums text-slate-500">{aov ? formatOreAsKr(aov) : "—"}</td>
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
          <Card title={t("customers.rfm.title")} subtitle={stats ? t("customers.rfm.subtitleCount", { count: stats.total.toLocaleString("nb-NO") as unknown as number }) : t("customers.rfm.subtitleLoading")}>
            <div className="flex justify-center"><Donut value={lonsommeAndel} label={`${lonsommeAndel}%`} sub={t("customers.rfm.lonsomme")} color={accent.hex} /></div>
            <ul className="text-[12px] mt-3 space-y-1.5">
              {rfmDist.map((seg, i) => (
                <li key={i} className="flex items-center justify-between">
                  <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${seg.c}`} />{seg.l}</span>
                  <span className="text-slate-500 tabular-nums">{seg.v}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card title={t("customers.sources.title")} subtitle={t("customers.sources.subtitle")}>
            {!oStats && <StateNote testId="state-kilder-loading">{t("customers.sources.loading")}</StateNote>}
            {oStats && oStats.ordersBySource.length === 0 && (
              <StateNote testId="state-kilder-empty">{t("customers.sources.empty")}</StateNote>
            )}
            {oStats && oStats.ordersBySource.length > 0 && (
              <ul className="text-[12px] space-y-1.5">
                {oStats.ordersBySource.slice(0, 5).map((s, i) => (
                  <li key={i} className="flex items-center justify-between">
                    <span className="text-slate-700">{s.source || "direct"}</span>
                    <span className="text-slate-500 tabular-nums">{s.count} {t("customers.sources.ordersShort")} · kr {formatOreAsKr(s.revenue)}</span>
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
