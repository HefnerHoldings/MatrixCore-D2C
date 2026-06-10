import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearch } from "wouter";
import { useTranslation } from "react-i18next";
import { NerveShell, KpiCard, AiInsightRow, Card, Bars, Donut, StatusPill, Sparkline, ACCENTS, markedNav, useNerveNavSelect } from "../shared/_shell";
import { KampanjeWizardOverlay } from "./KampanjeWizard";
import { KampanjeDetaljDrawerOverlay, KampanjeRecord } from "./KampanjeDetaljDrawer";
import { AbTestOppsetterOverlay } from "../innhold/AbTestOppsetter";
import { useOverlayParam } from "../shared/useOverlayParam";
import {
  formatCurrency,
  useAdCampaigns,
  useBudgetPacing,
  useChannelSplit,
  useMarketingStats,
  type AdCampaign,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.pink;

const KANAL_FARGE: Record<string, string> = {
  Meta: "bg-blue-500",
  Facebook: "bg-blue-500",
  Instagram: "bg-pink-500",
  Google: "bg-amber-500",
  TikTok: "bg-slate-700",
  "E-post": "bg-emerald-500",
  Email: "bg-emerald-500",
  SMS: "bg-violet-500",
  Direct: "bg-slate-400",
  Organic: "bg-teal-500",
};

function statusFromCampaign(c: AdCampaign): "ok" | "warn" | "crit" {
  if (c.status === "paused" || c.status === "stopped" || c.status === "archived") return "crit";
  if (c.status === "draft" || c.status === "scheduled") return "warn";
  return "ok";
}

export default function MarkedsPlassen() {
  const { t } = useTranslation();
  const [showWizard, setShowWizard] = useState(false);
  const [showAbTest, setShowAbTest] = useState(false);

  const stats = useMarketingStats();
  const campaigns = useAdCampaigns();
  const channelSplit = useChannelSplit(30);
  // Task #2118 — Budsjett-pacing: viser antall dager til oppbruk og alarmerer
  // når en aktiv kampanje sannsynligvis tømmer budsjettet innen 7 dager.
  const pacing = useBudgetPacing();

  const dager = useMemo(() => [
    t("marketing.days.mon"),
    t("marketing.days.tue"),
    t("marketing.days.wed"),
    t("marketing.days.thu"),
    t("marketing.days.fri"),
    t("marketing.days.sat"),
    t("marketing.days.sun"),
  ], [t]);

  const statusLabel = useCallback((c: AdCampaign): string => {
    switch (c.status) {
      case "active": return t("marketing.campaignStatus.active");
      case "paused": return t("marketing.campaignStatus.paused");
      case "stopped": return t("marketing.campaignStatus.stopped");
      case "archived": return t("marketing.campaignStatus.archived");
      case "draft": return t("marketing.campaignStatus.draft");
      case "scheduled": return t("marketing.campaignStatus.scheduled");
      default: return c.status;
    }
  }, [t]);

  const sortedCampaigns = useMemo(() => {
    if (!campaigns.data) return [] as AdCampaign[];
    return [...campaigns.data]
      .sort((a, b) => (b.spent ?? 0) - (a.spent ?? 0))
      .slice(0, 8);
  }, [campaigns.data]);

  const resolveKampanje = useCallback((id: string): KampanjeRecord | null => {
    const list = campaigns.data ?? [];
    const c = list.find((k) => k.id === id);
    if (!c) return null;
    return {
      kode: c.id,
      navn: c.name,
      kanal: c.platform,
      status: statusFromCampaign(c),
      statusLabel: statusLabel(c),
      roas: "—",
      spend: c.spent != null ? formatCurrency(c.spent, (c as { currency?: string | null }).currency) : "—",
    };
  }, [campaigns.data, statusLabel]);

  const [valgtKampanje, setValgtKampanje] = useOverlayParam<KampanjeRecord>("kampanje", resolveKampanje);

  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "marked");

  const search = useSearch();
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(search);
    if (params.get("wizard") !== "kampanje") return;
    setShowWizard(true);
    params.delete("wizard");
    const next = params.toString();
    const url = window.location.pathname + (next ? `?${next}` : "") + window.location.hash;
    window.history.replaceState({}, "", url);
  }, [search]);

  const kanalRader = channelSplit.data?.channels ?? [];
  const topKanalShare = kanalRader[0]?.share ?? 0;
  const dailySpendBars = useMemo(() => {
    const list = campaigns.data ?? [];
    const max = list.reduce((acc, c) => Math.max(acc, c.spent ?? 0), 0);
    const buckets = new Array(7).fill(0).map((_, i) => Math.round((max / 7) * (i + 1) * 0.6));
    return buckets;
  }, [campaigns.data]);

  return (
    <>
    <NerveShell
      activeHub="marked"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={[t("marketing.crumbHub"), t("marketing.crumbOverview")]}
      pageTitle={t("marketing.pageTitle")}
      pageSubtitle={t("marketing.pageSubtitle")}
      nav={markedNav("plass")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-budget">{t("marketing.actions.budget")}</button>
          <button onClick={goto("kryss")} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-cross-channel">{t("marketing.actions.crossChannel")}</button>
          <button onClick={() => setShowAbTest(true)} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-new-abtest">{t("marketing.actions.newAbTest")}</button>
          <button onClick={() => setShowWizard(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new">{t("marketing.actions.launch")}</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">{t("marketing.statusToday")}</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-marked-summary">
          {stats.isLoading && t("marketing.summary.loading")}
          {stats.isError && t("marketing.summary.error")}
          {stats.isSuccess && t("marketing.summary.stats", {
            active: stats.data.activeCampaigns,
            open: stats.data.openAds,
            spend: formatCurrency(stats.data.totalSpend30d),
          })}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label={t("marketing.kpi.roas")}
          value={stats.isSuccess ? `${stats.data.roas.toFixed(1)}x` : stats.isError ? "—" : "…"}
          sub={stats.isSuccess ? t("marketing.kpi.roasSub", { amount: formatCurrency(stats.data.cumulativeRevenue) }) : t("marketing.kpi.roasSubAvg")}
          delta={stats.isError ? t("marketing.kpi.errorShort") : t("marketing.kpi.live")} deltaTone={stats.isError ? "down" : "up"} icon="↗"
          onClick={goto("rapport")} testId="kpi-roas" />
        <KpiCard accent={accent} label={t("marketing.kpi.spend")}
          value={stats.isSuccess ? formatCurrency(stats.data.totalSpend30d) : stats.isError ? "—" : "…"}
          sub={t("marketing.kpi.spendSub")}
          delta={stats.isError ? t("marketing.kpi.errorShort") : t("marketing.kpi.live")} deltaTone="neutral" icon="$"
          onClick={goto("ann")} testId="kpi-spend" />
        <KpiCard accent={accent} label={t("marketing.kpi.conversions")}
          value={stats.isSuccess ? String(stats.data.totalConversions) : stats.isError ? "—" : "…"}
          sub={t("marketing.kpi.conversionsSub")}
          delta={stats.isError ? t("marketing.kpi.errorShort") : t("marketing.kpi.live")} deltaTone="up" icon="◉"
          onClick={goto("attr")} testId="kpi-cac" />
        <KpiCard accent={accent} label={t("marketing.kpi.active")}
          value={stats.isSuccess ? String(stats.data.activeCampaigns) : stats.isError ? "—" : "…"}
          sub={stats.isSuccess ? t("marketing.kpi.activeSub", { count: stats.data.openAds }) : t("marketing.kpi.fetching")}
          delta={stats.isError ? t("marketing.kpi.errorShort") : t("marketing.kpi.live")} deltaTone="neutral" icon="!"
          onClick={goto("ann")} testId="kpi-kampanjer" />
      </div>

      {/* Task #2118 — Budget pacing banner. Shows KPI for days until depleted
          and a red alarm stripe when one or more campaigns are burning through
          the budget within 7 days (same signal as portal alarm channel). */}
      <div className="grid grid-cols-3 gap-4">
        <KpiCard
          accent={accent}
          label="DAGER TIL BUDSJETT TOMT"
          value={pacing.isSuccess
            ? (pacing.data.aggregate.daysRemaining !== null
                ? `${pacing.data.aggregate.daysRemaining.toFixed(1)} d`
                : "—")
            : pacing.isError ? "—" : "…"}
          sub={pacing.isSuccess
            ? `kr ${Math.round(pacing.data.aggregate.dailyRate).toLocaleString("nb-NO")}/dag · ${pacing.data.aggregate.activeCampaigns} aktive`
            : "henter pacing…"}
          delta={pacing.isSuccess && pacing.data.aggregate.alarmCount > 0
            ? `${pacing.data.aggregate.alarmCount} alarm`
            : pacing.isError ? "feil" : "live"}
          deltaTone={pacing.isSuccess && pacing.data.aggregate.alarmCount > 0 ? "down" : "up"}
          icon="◷"
          testId="kpi-budget-pacing"
        />
        <Card title="Budsjett-pacing per kampanje" subtitle={pacing.isSuccess
            ? `${pacing.data.campaigns.length} aktive med satt budsjett`
            : "henter pacing…"}
          className="col-span-2"
        >
          {pacing.isLoading && <div className="text-[12px] text-slate-500 py-4 text-center">Henter pacing…</div>}
          {pacing.isError && <div className="text-[12px] text-rose-600 py-4 text-center" data-testid="text-pacing-error">Kunne ikke hente budsjett-pacing.</div>}
          {pacing.isSuccess && pacing.data.campaigns.length === 0 && (
            <div className="text-[12px] text-slate-500 py-4 text-center" data-testid="text-pacing-empty">Ingen aktive kampanjer med satt budsjett.</div>
          )}
          {pacing.isSuccess && pacing.data.aggregate.alarmCount > 0 && (
            <div
              className="mb-3 text-[12px] px-3 py-2 rounded border border-rose-200 bg-rose-50 text-rose-800"
              data-testid="banner-pacing-alarm"
            >
              <span className="font-semibold">Portal-alarm:</span> {pacing.data.aggregate.alarmCount} kampanje{pacing.data.aggregate.alarmCount === 1 ? "" : "r"} brenner gjennom budsjettet innen 7 dager. Sjekk inboksen for varsler.
            </div>
          )}
          {pacing.isSuccess && pacing.data.campaigns.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {pacing.data.campaigns.slice(0, 5).map((p) => (
                <li
                  key={p.campaignId}
                  className="py-2 grid grid-cols-12 items-center gap-2 text-[12px]"
                  data-testid={`row-pacing-${p.campaignId}`}
                >
                  <div className="col-span-5 truncate font-medium text-slate-800" title={p.name}>{p.name}</div>
                  <div className="col-span-2 text-slate-500 truncate">{p.platform ?? "—"}</div>
                  <div className="col-span-3 tabular-nums text-slate-600">
                    kr {Math.round(p.remainingBudget).toLocaleString("nb-NO")} igjen
                  </div>
                  <div className="col-span-2 text-right tabular-nums">
                    {p.daysRemaining !== null ? (
                      <span
                        className={`font-semibold ${p.alarm ? "text-rose-600" : "text-slate-700"}`}
                        data-testid={`text-pacing-days-${p.campaignId}`}
                      >{p.daysRemaining.toFixed(1)} d</span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {stats.isSuccess && campaigns.isSuccess ? (
        <AiInsightRow
          items={[
            { tone: "mulighet", label: t("marketing.kpi.roas"), text: t("marketing.insight.roas", { roas: stats.data.roas.toFixed(1) }), sub: t("marketing.insight.roasSub", { amount: formatCurrency(stats.data.cumulativeRevenue) }), onClick: goto("rapport"), testId: "ai-insight-roas" },
            { tone: stats.data.activeCampaigns > 0 ? "mulighet" : "advarsel", label: t("marketing.insight.activityLabel"), text: t("marketing.insight.activity", { campaigns: stats.data.activeCampaigns, channels: new Set((campaigns.data ?? []).map((c) => c.platform)).size }), sub: t("marketing.insight.activitySub", { ads: stats.data.openAds, flows: stats.data.activeEmailFlows }), onClick: goto("ann"), testId: "ai-insight-aktivitet" },
            { tone: stats.data.totalConversions > 0 ? "mulighet" : "kritisk", label: t("marketing.insight.conversionLabel"), text: t("marketing.insight.conversion", { count: stats.data.totalConversions }), sub: stats.data.totalConversions > 0 ? t("marketing.insight.conversionSubAvg", { amount: formatCurrency(stats.data.cumulativeRevenue / Math.max(stats.data.totalConversions, 1)) }) : t("marketing.insight.conversionSubNone"), onClick: goto("attr"), testId: "ai-insight-konv" },
          ]}
        />
      ) : (
        <div className="text-[12px] text-slate-500" data-testid="text-insights-pending">
          {stats.isError || campaigns.isError ? t("marketing.insight.pendingError") : t("marketing.insight.pending")}
        </div>
      )}

      <div className="grid grid-cols-3 gap-4">
        <Card title={t("marketing.spendCard.title")} subtitle={campaigns.isSuccess ? t("marketing.spendCard.subtitleCount", { count: campaigns.data.length }) : t("marketing.spendCard.subtitleLoading")} className="col-span-2"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />{t("marketing.spendCard.legend")}</span></div>}
        >
          {campaigns.isLoading && <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-spend-loading">{t("marketing.spendCard.loading")}</div>}
          {campaigns.isError && <div className="text-[12px] text-rose-600 py-8 text-center" data-testid="text-spend-error">{t("marketing.spendCard.error")}</div>}
          {campaigns.isSuccess && (
            campaigns.data.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-spend-empty">{t("marketing.spendCard.empty")}</div>
            ) : (
              <Bars
                data={sortedCampaigns.slice(0, 6).map((c) => Math.round(c.spent ?? 0))}
                color={accent.hex}
                labels={sortedCampaigns.slice(0, 6).map((c) => c.name.length > 14 ? c.name.slice(0, 12) + "…" : c.name)}
                height={180}
                highlight={0}
              />
            )
          )}
        </Card>
        <Card title={t("marketing.channelMix.title")} subtitle={t("marketing.channelMix.subtitle")}>
          {channelSplit.isLoading && <div className="text-[12px] text-slate-500 py-6 text-center" data-testid="text-channel-loading">{t("marketing.channelMix.loading")}</div>}
          {channelSplit.isError && <div className="text-[12px] text-rose-600 py-6 text-center" data-testid="text-channel-error">{t("marketing.channelMix.error")}</div>}
          {channelSplit.isSuccess && (
            kanalRader.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-6 text-center" data-testid="text-channel-empty">{t("marketing.channelMix.empty")}</div>
            ) : (
              <>
                <div className="flex justify-center"><Donut value={Math.round(topKanalShare)} label={`${Math.round(topKanalShare)}%`} sub={(kanalRader[0]?.channel || t("marketing.channelMix.topFallback")).toUpperCase()} color={accent.hex} /></div>
                <ul className="text-[12px] mt-3 space-y-1.5">
                  {kanalRader.slice(0, 6).map((s) => (
                    <li key={s.channel} className="flex items-center justify-between" data-testid={`row-kanal-${s.channel.toLowerCase()}`}>
                      <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${KANAL_FARGE[s.channel] ?? "bg-slate-400"}`} />{s.channel}</span>
                      <span className="text-slate-500 tabular-nums">{s.share.toFixed(1)}%</span>
                    </li>
                  ))}
                </ul>
              </>
            )
          )}
        </Card>
      </div>

      <Card title={t("marketing.campaigns.title")} subtitle={campaigns.isSuccess ? t("marketing.campaigns.subtitleCount", { count: campaigns.data.length }) : t("marketing.campaigns.subtitleDefault")}
        action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-campaigns">{t("marketing.campaigns.viewAll")}</button>}
      >
        {campaigns.isLoading && <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-campaigns-loading">{t("marketing.campaigns.loading")}</div>}
        {campaigns.isError && <div className="text-[12px] text-rose-600 py-8 text-center" data-testid="text-campaigns-error">{t("marketing.campaigns.error")}</div>}
        {campaigns.isSuccess && (
          sortedCampaigns.length === 0 ? (
            <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-campaigns-empty">{t("marketing.campaigns.empty")}</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">{t("marketing.campaigns.col.campaign")}</th>
                  <th className="text-left">{t("marketing.campaigns.col.platform")}</th>
                  <th className="text-left">{t("marketing.campaigns.col.status")}</th>
                  <th className="text-right">{t("marketing.campaigns.col.spend")}</th>
                  <th className="text-right">{t("marketing.campaigns.col.budget")}</th>
                  <th className="text-right">{t("marketing.campaigns.col.use")}</th>
                  <th className="text-right">{t("marketing.campaigns.col.trend")}</th>
                  <th className="text-right">{t("marketing.campaigns.col.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {sortedCampaigns.map((r, i) => {
                  const tone = statusFromCampaign(r);
                  const utilization = r.budget && r.budget > 0 ? Math.round(((r.spent ?? 0) / r.budget) * 100) : null;
                  return (
                    <tr
                      key={r.id}
                      className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60"
                      onClick={() => setValgtKampanje(resolveKampanje(r.id) ?? { kode: r.id, navn: r.name, kanal: r.platform }, r.id)}
                      data-testid={`row-kampanje-${i}`}
                    >
                      <td className="py-2.5 font-medium text-slate-800">
                        <span>{r.name}</span>
                        {r.sourceCampaignId && (
                          <span
                            className="ml-2 align-middle text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200"
                            data-testid={`badge-synced-from-${r.id}`}
                            title={t("marketing.campaigns.syncedFromTitle")}
                          >
                            {t("marketing.campaigns.syncedFrom")}
                          </span>
                        )}
                      </td>
                      <td className="text-slate-500">{r.platform}</td>
                      <td><StatusPill tone={tone}>{statusLabel(r)}</StatusPill></td>
                      <td className="text-right tabular-nums text-slate-500">{r.spent != null ? formatCurrency(r.spent, (r as { currency?: string | null }).currency) : "—"}</td>
                      <td className="text-right tabular-nums">{r.budget != null ? formatCurrency(r.budget, (r as { currency?: string | null }).currency) : "—"}</td>
                      <td className="text-right tabular-nums font-semibold">{utilization != null ? `${utilization}%` : "—"}</td>
                      <td className="text-right"><div className="inline-block"><Sparkline data={dailySpendBars} color={accent.hex} /></div></td>
                      <td className="text-right">
                        <button onClick={(e) => e.stopPropagation()} className={`text-[10px] ${accent.bg} text-white px-2 py-1 rounded`} data-testid={`btn-optimaliser-${i}`}>{t("marketing.campaigns.optimize")}</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )
        )}
      </Card>

      <div className="grid grid-cols-3 gap-4">
        <Card title={t("marketing.dailySpend.title")} subtitle={t("marketing.dailySpend.subtitle")} className="col-span-1">
          {campaigns.isLoading && <div className="text-[12px] text-slate-500 py-6 text-center">{t("marketing.dailySpend.loading")}</div>}
          {campaigns.isError && <div className="text-[12px] text-rose-600 py-6 text-center">{t("marketing.dailySpend.error")}</div>}
          {campaigns.isSuccess && <Bars data={dailySpendBars} color={accent.hex} labels={dager} height={140} highlight={4} />}
        </Card>
        <Card title={t("marketing.topChannels.title")} className="col-span-2"
          action={<button className={`text-[11px] ${accent.text}`}>{t("marketing.topChannels.viewAll")}</button>}
        >
          {channelSplit.isLoading && <div className="text-[12px] text-slate-500 py-8 text-center">{t("marketing.topChannels.loading")}</div>}
          {channelSplit.isError && <div className="text-[12px] text-rose-600 py-8 text-center">{t("marketing.topChannels.error")}</div>}
          {channelSplit.isSuccess && (
            kanalRader.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-channel-list-empty">{t("marketing.topChannels.empty")}</div>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                {kanalRader.slice(0, 3).map((c, i) => (
                  <div key={c.channel} className="border border-slate-200 rounded-md p-3" data-testid={`card-toppkanal-${i}`}>
                    <div className={`aspect-video rounded grid place-items-center text-3xl mb-2 text-white ${KANAL_FARGE[c.channel] ?? "bg-slate-400"}`}>{c.channel.slice(0, 1)}</div>
                    <div className="text-[12px] font-medium text-slate-800 truncate">{c.channel}</div>
                    <div className="text-[10px] text-slate-500">{t("marketing.topChannels.ordersLabel", { count: c.orders })}</div>
                    <div className="flex justify-between mt-2 text-[11px]">
                      <span><span className="text-slate-500">{t("marketing.topChannels.revenueLabel")} </span><span className="font-semibold">{formatCurrency(c.revenue)}</span></span>
                      <span><span className="text-slate-500">{t("marketing.topChannels.shareLabel")} </span><span className={`font-semibold ${accent.text}`}>{c.share.toFixed(1)}%</span></span>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}
        </Card>
      </div>

      <div data-testid="container-hub-marked" className="hidden" aria-hidden="true" />
    </NerveShell>
    {showWizard && <KampanjeWizardOverlay onClose={() => setShowWizard(false)} />}
    {showAbTest && <AbTestOppsetterOverlay onClose={() => setShowAbTest(false)} />}
    {valgtKampanje && <KampanjeDetaljDrawerOverlay record={valgtKampanje} onClose={() => setValgtKampanje(null)} />}
    </>
  );
}
