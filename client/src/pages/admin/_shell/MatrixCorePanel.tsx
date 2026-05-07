import { useMemo } from "react";
import { useLocation } from "wouter";
import { useQueries, useQuery } from "@tanstack/react-query";
import { ACCENTS, AiInsightRow, Card, NerveShell, Sparkline, StatusPill, matrixcoreNav, useNerveHubSelect, useNerveNavSelect } from "./_shell";
import FrontOnboardingChecklist from "./FrontOnboardingChecklist";
import { AiCopilotWidget } from "./AiCopilotWidget";
import type { HubKey } from "./_shell";
import { ErrorBanner, LoadingPanel, describeError, AdminEmptyState } from "./_states";
import PulseToppen from "./_PulseToppen";
import {
  fetchJson,
  formatNok,
  formatOreAsKr,
  formatRelative,
  useActivityStream,
  useChannelSplit,
  useContentStats,
  useIntegrationsStats,
  useInventoryAlerts,
  useMarketingStats,
  useOrderStats,
  useSystemStats,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
type HealthState = "ok" | "warn" | "crit" | "info" | "neutral";
type HubTileKey = Exclude<HubKey, "matrixcore">;

const accent = ACCENTS.cyan;

const HUB_META: Record<HubTileKey, { name: string; tag: string; color: string; soft: string }> = {
  nettbutikk: { name: "Nettbutikk",     tag: "Daglig drift av e-handel",      color: "#2563EB", soft: "bg-blue-50" },
  innhold:    { name: "Innhold & SEO",  tag: "Skap, planlegg, optimaliser",   color: "#7C3AED", soft: "bg-violet-50" },
  marked:     { name: t("matrixCorePanel:markedsfoering"),  tag: t("matrixCorePanel:driftTrafikkMaalAlt"),        color: "#DB2777", soft: "bg-pink-50" },
  koblinger:  { name: "Koblinger",      tag: "Koble til, bygg landingssider", color: "#059669", soft: "bg-emerald-50" },
};

const HUB_ICON: Record<HubTileKey, string> = {
  nettbutikk: "$",
  innhold: "✎",
  marked: "◎",
  koblinger: "⊕",
};

const HUB_LABEL: Record<HubTileKey, string> = {
  nettbutikk: "Nettbutikk",
  innhold: "Innhold",
  marked: "Marked",
  koblinger: "Koblinger",
};

const HUB_DOT_BG: Record<HubTileKey, string> = {
  nettbutikk: "bg-blue-500",
  innhold: "bg-violet-500",
  marked: "bg-pink-500",
  koblinger: "bg-emerald-500",
};


export default function MatrixCorePanel() {
  const onHubSelect = useNerveHubSelect();
  const handleHub = onHubSelect ?? (() => {});
  const onNavSelect = useNerveNavSelect();
  const handleNav = (id: string) => () => onNavSelect?.(id, "matrixcore");

  const systemStats = useSystemStats();
  const orderStats = useOrderStats(1);
  const orderStats30 = useOrderStats(30);
  const contentStats = useContentStats();
  const marketingStats = useMarketingStats();
  const channelSplit = useChannelSplit(7);
  const integrations = useIntegrationsStats();
  const inventory = useInventoryAlerts();
  const activity = useActivityStream(8);

  const isLoading =
    systemStats.isLoading ||
    orderStats.isLoading ||
    contentStats.isLoading ||
    marketingStats.isLoading ||
    integrations.isLoading;

  const errorList = [
    systemStats.error,
    orderStats.error,
    orderStats30.error,
    contentStats.error,
    marketingStats.error,
    channelSplit.error,
    integrations.error,
    inventory.error,
    activity.error,
  ].filter(Boolean) as Error[];

  const refetchAll = () => {
    systemStats.refetch();
    orderStats.refetch();
    orderStats30.refetch();
    contentStats.refetch();
    marketingStats.refetch();
    channelSplit.refetch();
    integrations.refetch();
    inventory.refetch();
    activity.refetch();
  };

  const integrationsLive = integrations.data?.statusCounts?.live ?? 0;
  const integrationsTotal = integrations.data
    ? (integrations.data.statusCounts.live ?? 0) +
      (integrations.data.statusCounts.ok ?? 0) +
      (integrations.data.statusCounts.warn ?? 0) +
      (integrations.data.statusCounts.down ?? 0)
    : 0;
  const integrationsBucket: HealthState =
    (integrations.data?.statusCounts.down ?? 0) > 0
      ? "crit"
      : (integrations.data?.statusCounts.warn ?? 0) > 0
      ? "warn"
      : integrations.data
      ? "ok"
      : "neutral";

  const channelSpark = channelSplit.data?.channels.slice(0, 7).map((c) => c.revenue) ?? [];

  const orderTrend = orderStats30.data?.totalRevenue ?? 0;
  const orderTrendSpark = (() => {
    const sources = orderStats30.data?.ordersBySource ?? [];
    if (sources.length === 0) return [0, 0];
    return sources.slice(-12).map((s) => s.revenue);
  })();

  const inventoryLow = inventory.data?.alerts.length ?? 0;
  const inventoryHubBucket: HealthState = inventoryLow > 0 ? "warn" : "ok";

  const hubTiles: {
    id: HubTileKey;
    stats: { label: string; value: string; sub: string; trend: string; tone: "up" | "down" | "neutral" }[];
    spark: number[];
    breadcrumb: string;
  }[] = [
    {
      id: "nettbutikk",
      stats: [
        {
          label: "OMSETNING I DAG",
          value: orderStats.data ? `kr ${formatOreAsKr(orderStats.data.totalRevenue)}` : "—",
          sub: orderStats.data ? `${orderStats.data.completedOrders} fullførte` : "",
          trend: orderStats.data ? `${orderStats.data.totalOrders} ordre i dag` : "",
          tone: "neutral",
        },
        {
          label: t("matrixCorePanel:aaPNEOrdre"),
          value: orderStats.data ? String(orderStats.data.pendingOrders) : "—",
          sub: orderStats.data && orderStats.data.failedOrders > 0 ? `${orderStats.data.failedOrders} feilede` : "venter behandling",
          trend: orderStats.data ? `kr ${formatOreAsKr(orderStats.data.pendingRevenue)} i pipeline` : "",
          tone: orderStats.data && orderStats.data.failedOrders > 0 ? "down" : "neutral",
        },
      ],
      spark: orderTrendSpark.length > 0 ? orderTrendSpark : [0, 0, 0, 0],
      breadcrumb: orderStats30.data
        ? `30 d: ${orderStats30.data.totalOrders} ordre · kr ${formatOreAsKr(orderTrend)}`
        : "—",
    },
    {
      id: "innhold",
      stats: [
        {
          label: "PUBLISERT TOTALT",
          value: contentStats.data ? String(contentStats.data.published) : "—",
          sub: contentStats.data ? `av ${contentStats.data.totalArticles} artikler` : "",
          trend: contentStats.data ? `${contentStats.data.drafts} utkast` : "",
          tone: "neutral",
        },
        {
          label: t("matrixCorePanel:iReviewKoe"),
          value: contentStats.data ? String(contentStats.data.needsReview + contentStats.data.queued) : "—",
          sub: contentStats.data ? `${contentStats.data.needsReview} trenger gjennomgang` : "",
          trend: contentStats.data?.lastPublished?.title
            ? `Sist: ${contentStats.data.lastPublished.title}`
            : "—",
          tone: "neutral",
        },
      ],
      spark: [],
      breadcrumb: contentStats.data?.lastPublished?.publishedAt
        ? `Sist publisert ${formatRelative(contentStats.data.lastPublished.publishedAt)}`
        : "Ingen publiseringer",
    },
    {
      id: "marked",
      stats: [
        {
          label: t("matrixCorePanel:aKTIVEKampanjer"),
          value: marketingStats.data ? String(marketingStats.data.activeCampaigns) : "—",
          sub: marketingStats.data ? `${marketingStats.data.activeEmailFlows} e-post-flows` : "",
          trend: marketingStats.data ? `ROAS ${marketingStats.data.roas.toFixed(1)}x` : "",
          tone: "neutral",
        },
        {
          label: "SPEND 30d",
          value: marketingStats.data ? `kr ${formatNok(marketingStats.data.totalSpend30d)}` : "—",
          sub: marketingStats.data ? `${marketingStats.data.totalConversions} konv.` : "",
          trend: marketingStats.data ? `kr ${formatOreAsKr(marketingStats.data.cumulativeRevenue)} omsetn.` : "",
          tone: "neutral",
        },
      ],
      spark: channelSpark.length > 0 ? channelSpark : [0, 0, 0, 0],
      breadcrumb: channelSplit.data
        ? `${channelSplit.data.channels.length} kanaler · ${channelSplit.data.totalOrders} ordre 7d`
        : "—",
    },
    {
      id: "koblinger",
      stats: [
        {
          label: t("matrixCorePanel:aKTIVEKoblinger"),
          value: integrations.data ? `${integrationsLive}/${integrationsTotal}` : "—",
          sub: integrations.data ? `${integrations.data.statusCounts.warn ?? 0} advarsler` : "",
          trend: integrations.data
            ? `${integrations.data.statusCounts.down ?? 0} nede`
            : "",
          tone:
            (integrations.data?.statusCounts.down ?? 0) > 0
              ? "down"
              : (integrations.data?.statusCounts.warn ?? 0) > 0
              ? "neutral"
              : "up",
        },
        {
          label: t("matrixCorePanel:wEBHOOKSAktive"),
          value: integrations.data ? `${integrations.data.webhooksActive}/${integrations.data.webhooksTotal}` : "—",
          sub: integrations.data ? `${integrations.data.syncErrors24h} sync-feil 24t` : "",
          trend: integrations.data?.lastSync?.startedAt
            ? `Sist sync ${formatRelative(integrations.data.lastSync.startedAt)}`
            : "—",
          tone: "neutral",
        },
      ],
      spark: [],
      breadcrumb: integrations.data
        ? `${integrations.data.platforms.length} plattformer`
        : "—",
    },
  ];

  const TONE_STYLES: Record<"up" | "down" | "neutral", { color: string; arrow: string }> = {
    up: { color: "text-emerald-600", arrow: "↗" },
    down: { color: "text-rose-600", arrow: "↘" },
    neutral: { color: "text-slate-500", arrow: "→" },
  };

  const aiInsights: { tone: "kritisk" | "advarsel" | "mulighet"; label: string; text: string; sub: string; hubKey: HubTileKey; testId: string }[] = [];

  if (inventory.data && inventory.data.alerts.length > 0) {
    const top = inventory.data.alerts[0];
    aiInsights.push({
      tone: top.severity === "out" ? "kritisk" : "advarsel",
      label: `${top.severity === "out" ? "KRITISK" : "ADVARSEL"} · NETTBUTIKK`,
      text: `${top.productName} — ${top.severity === "out" ? "tom på lager" : `${top.stock} stk igjen (terskel ${top.threshold})`}`,
      sub: t("matrixCorePanel:vurderInnkjoepEllerPauseI"),
      hubKey: "nettbutikk",
      testId: "ai-insight-inventory",
    });
  }
  if (marketingStats.data && marketingStats.data.roas > 0) {
    aiInsights.push({
      tone: marketingStats.data.roas >= 4 ? "mulighet" : "advarsel",
      label: marketingStats.data.roas >= 4 ? "MULIGHET · MARKED" : "ADVARSEL · MARKED",
      text: t("matrixCorePanel:snittRoasErMarketingstatsData", { marketingStatsdataac: marketingStats.data.activeCampaigns }),
      sub: t("matrixCorePanel:marketingStatsDataTotalconversionsKonverteringerPa", { formatNokmarketingSt: formatNok(marketingStats.data.totalSpend30d) }),
      hubKey: "marked",
      testId: "ai-insight-marketing-roas",
    });
  }
  if (integrations.data && (integrations.data.statusCounts.down ?? 0) > 0) {
    aiInsights.push({
      tone: "kritisk",
      label: "KRITISK · KOBLINGER",
      text: `${integrations.data.statusCounts.down} integrasjon(er) nede`,
      sub: t("matrixCorePanel:integrationsdatasyncSyncFeilSiste24", { integrationsdatasync: integrations.data.syncErrors24h }),
      hubKey: "koblinger",
      testId: "ai-insight-integrations-down",
    });
  } else if (integrations.data && (integrations.data.statusCounts.warn ?? 0) > 0) {
    aiInsights.push({
      tone: "advarsel",
      label: "ADVARSEL · KOBLINGER",
      text: `${integrations.data.statusCounts.warn} integrasjon(er) gir advarsel`,
      sub: t("matrixCorePanel:integrationsdatasyncSyncFeil24T", { integrationsdatasync: integrations.data.syncErrors24h }),
      hubKey: "koblinger",
      testId: "ai-insight-integrations-warn",
    });
  }

  const healthRows: ({ kind: "hub"; name: string; state: HealthState; n: string; hubKey: HubTileKey; testId: string }
    | { kind: "nav"; name: string; state: HealthState; n: string; navId: string; testId: string })[] = [
    { kind: "hub", name: "Nettbutikk-hub", state: orderStats.data ? "ok" : "neutral",
      n: orderStats.data ? `${orderStats.data.totalOrders} ordre i dag` : "—", hubKey: "nettbutikk", testId: "health-nettbutikk" },
    { kind: "hub", name: "Innhold-hub", state: contentStats.data ? "ok" : "neutral",
      n: contentStats.data ? `${contentStats.data.published} publisert` : "—", hubKey: "innhold", testId: "health-innhold" },
    { kind: "hub", name: "Marked-hub", state: marketingStats.data ? "ok" : "neutral",
      n: marketingStats.data ? `${marketingStats.data.activeCampaigns} kampanjer` : "—", hubKey: "marked", testId: "health-marked" },
    { kind: "hub", name: "Koblinger-hub", state: integrationsBucket,
      n: integrations.data ? `${integrationsLive}/${integrationsTotal} live` : "—", hubKey: "koblinger", testId: "health-koblinger" },
    { kind: "hub", name: "Lager (Nettbutikk)", state: inventoryHubBucket,
      n: inventory.data ? `${inventoryLow} varsler` : "—", hubKey: "nettbutikk", testId: "health-inventory" },
  ];

  if (systemStats.data?.autopilot) {
    healthRows.push({
      kind: "nav",
      name: "AI-autopilot",
      state: systemStats.data.autopilot.enabled ? "ok" : "neutral",
      n: systemStats.data.autopilot.enabled ? "Aktiv" : "Av",
      navId: "auto",
      testId: "health-autopilot",
    });
  }

  const quickActions: { label: string; icon: string; color: string; hub: HubTileKey; hubLabel: string }[] = [
    { label: "Generer artikkel",   icon: "✎", color: "#7C3AED", hub: "innhold",    hubLabel: "Innhold & SEO" },
    { label: t("matrixCorePanel:nyKampanje"),        icon: "◎", color: "#DB2777", hub: "marked",     hubLabel: t("matrixCorePanel:markedsfoering") },
    { label: "Koble butikk",       icon: "⊕", color: "#059669", hub: "koblinger",  hubLabel: "Koblinger" },
    { label: "Bygg landingsside",  icon: "▦", color: "#059669", hub: "koblinger",  hubLabel: "Koblinger" },
    { label: t("matrixCorePanel:eksporterRapport"),  icon: "↓", color: "#2563EB", hub: "nettbutikk", hubLabel: "Nettbutikk" },
  ];

  const subtitle = systemStats.data
    ? t("matrixCorePanel:statusFraAlle4Hubs", { systemStatsdataunrea: systemStats.data.unreadNotifications, systemStatsdataaudit: systemStats.data.auditEvents24h })
    : "Status fra alle 4 hubs — sanntid";

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Start"]}
      pageTitle="MatrixCore-panel"
      pageSubtitle={subtitle}
      nav={matrixcoreNav("start")}
      accent={accent}
      liveLabel={isLoading ? "LASTER …" : "ALLE HUBS LIVE"}
      headerActions={
        <button className="px-3 py-1.5 text-xs bg-slate-900 text-white rounded-md hover:bg-slate-800 font-mono tracking-wider" data-testid="btn-ny-kilde">+ KOBLE NY KILDE</button>
      }
    >
      {errorList.length > 0 && (
        <ErrorBanner
          title="Kunne ikke hente full statusoversikt"
          detail={errorList.map((e) => describeError(e)).join(" · ")}
          onRetry={refetchAll}
        />
      )}

      <PulseToppen />

      <AiCopilotWidget />

      {/* Task #483 — onboarding-sjekkliste for fronter med åpne provisjonerings-steg. */}
      <FrontOnboardingChecklist />

      {/* Task #721 — rollout-gap-kort: viser hvor mange storefront-funksjoner som
          mangler på minst én front. Klikk åpner Funksjoner-per-front og auto-
          åpner utrullings-drawer-en for første feature med gap. Skjules helt
          når alle fronter har alle funksjoner aktivert. */}
      <RolloutGapCard />

      <div>
        <div className="flex items-center justify-between mb-3">
          <div>
            <div className="text-[11px] tracking-[0.2em] text-slate-500 font-mono uppercase">Hubs</div>
            <div className="text-base font-semibold text-slate-800">{t("matrixCorePanel:velgPerspektivAlleDelerSamme")}</div>
          </div>
          <div className="text-[11px] text-slate-400 font-mono">SOURCE · ALLE KILDER</div>
        </div>
        <div className="grid grid-cols-4 gap-4">
          {hubTiles.map((h) => {
            const meta = HUB_META[h.id];
            return (
              <button
                key={h.id}
                onClick={() => handleHub(h.id)}
                data-testid={`tile-hub-${h.id}`}
                className="group relative bg-white rounded-xl border border-slate-200 p-5 text-left hover:shadow-lg transition overflow-hidden"
                style={{ boxShadow: `inset 4px 0 0 ${meta.color}` }}
              >
                <div
                  aria-hidden
                  className="absolute -top-12 -right-8 w-32 h-32 rounded-full opacity-10 blur-2xl pointer-events-none"
                  style={{ background: meta.color }}
                />
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <div className="text-[10px] tracking-[0.2em] uppercase font-mono" style={{ color: meta.color }}>HUB</div>
                    <div className="text-lg font-semibold text-slate-900 leading-tight">{meta.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{meta.tag}</div>
                  </div>
                  <div className={`w-9 h-9 rounded-md ${meta.soft} grid place-items-center`} style={{ color: meta.color }}>→</div>
                </div>
                <div className="space-y-2.5 mb-3">
                  {h.stats.map((s, i) => {
                    const ts = TONE_STYLES[s.tone];
                    return (
                      <div key={i}>
                        <div className="text-[9px] tracking-[0.15em] uppercase text-slate-400 font-mono">{s.label}</div>
                        <div className="flex items-baseline gap-2 mt-0.5">
                          <span className="text-xl font-semibold text-slate-900 tabular-nums">{s.value}</span>
                          <span className="text-[10px] text-slate-500">{s.sub}</span>
                        </div>
                        <div className={`text-[10px] mt-0.5 ${ts.color}`}>{ts.arrow} {s.trend}</div>
                      </div>
                    );
                  })}
                </div>
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                  <div className="text-[10px] text-slate-400 font-mono truncate">{h.breadcrumb}</div>
                  {h.spark.length > 0 && <Sparkline data={h.spark} color={meta.color} height={20} />}
                </div>
                {/* Direkte-lenker til typiske underviser (Task #1: åpne hele ordre-listen i ett klikk).
                    e.preventDefault/stopPropagation så vi ikke utløser tile-button. */}
                {h.id === "nettbutikk" && (
                  <div className="mt-2 flex items-center justify-end">
                    <span
                      role="link"
                      tabIndex={0}
                      data-testid="link-vis-alle-ordre"
                      onClick={(e) => { e.stopPropagation(); e.preventDefault(); onNavSelect?.("ordre", "nettbutikk"); }}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.stopPropagation(); e.preventDefault(); onNavSelect?.("ordre", "nettbutikk"); } }}
                      className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                    >
                      Vis alle ordre →
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {aiInsights.length > 0 && (
        <AiInsightRow
          title={t("matrixCorePanel:aIInnsiktPaaTversAv")}
          updated="OPPDATERT NETTOPP"
          items={aiInsights.map((it) => ({
            tone: it.tone,
            label: it.label,
            text: it.text,
            sub: it.sub,
            onClick: () => handleHub(it.hubKey),
            testId: it.testId,
          }))}
        />
      )}

      <div className="grid grid-cols-3 gap-4">
        <Card title={t("matrixCorePanel:aktivitetPaaTvers")} subtitle="Siste hendelser" className="col-span-2"
          action={<button className={`text-[11px] ${accent.text} font-mono`} onClick={handleNav("aktivitet")} data-testid="btn-all-activity">SE ALL LOGG →</button>}
        >
          {activity.isLoading && <LoadingPanel label={t("matrixCorePanel:lasterAktivitet")} />}
          {activity.error && (
            <ErrorBanner
              title="Kunne ikke hente aktivitet"
              detail={describeError(activity.error)}
              onRetry={() => activity.refetch()}
            />
          )}
          {activity.data && activity.data.length === 0 && (
            <AdminEmptyState />
          )}
          {activity.data && activity.data.length > 0 && (
            <ul className="space-y-3">
              {activity.data.map((a) => {
                const hubKey: HubTileKey = a.hub === "innhold" ? "innhold" : "nettbutikk";
                const meta = HUB_META[hubKey];
                return (
                  <li key={a.id} className="border-b border-slate-100 last:border-0">
                    <button
                      type="button"
                      onClick={() => handleHub(hubKey)}
                      data-testid={`activity-${a.id}`}
                      className="w-full text-left flex items-start gap-3 pb-3 last:pb-0 -mx-2 px-2 py-1 rounded-md hover:bg-slate-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                    >
                      <div className={`w-7 h-7 rounded-md ${HUB_DOT_BG[hubKey]} text-white grid place-items-center text-xs shrink-0`}>{HUB_ICON[hubKey]}</div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 text-[10px] mb-0.5">
                          <span className="text-slate-400 font-mono uppercase tracking-wider">{formatRelative(a.ts)}</span>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono uppercase tracking-wider text-slate-500">{meta.name}</span>
                        </div>
                        <div className="text-sm text-slate-800">{a.label}</div>
                        {a.sub && <div className="text-[11px] text-slate-500 truncate">{a.sub}</div>}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <div className="space-y-4">
          <Card title="Hurtig-handlinger" subtitle="Hopper rett til riktig hub">
            <div className="space-y-2">
              {quickActions.map((q, i) => (
                <button
                  key={i}
                  onClick={() => handleHub(q.hub)}
                  data-testid={`btn-quick-${q.hub}-${i}`}
                  className="w-full flex items-center gap-3 p-2.5 rounded-md border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition text-left"
                >
                  <div className="w-8 h-8 rounded-md grid place-items-center text-white text-sm" style={{ background: q.color }}>{q.icon}</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800">{q.label}</div>
                    <div className="text-[10px] text-slate-500 font-mono uppercase tracking-wider">→ {HUB_LABEL[q.hub]}-hub</div>
                  </div>
                  <span className="text-slate-300">→</span>
                </button>
              ))}
            </div>
          </Card>

          <Card title="Helse — alle systemer">
            <ul className="space-y-1 text-[12px]">
              {healthRows.map((s, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={s.kind === "hub" ? () => handleHub(s.hubKey) : handleNav(s.navId)}
                    data-testid={s.testId}
                    className="w-full flex items-center justify-between -mx-2 px-2 py-1.5 rounded-md hover:bg-slate-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                  >
                    <span className="text-slate-700">{s.name}</span>
                    <StatusPill tone={s.state}>{s.n}</StatusPill>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </NerveShell>
  );
}

// Task #721 — Rollout-gap-kort.
//
// Henter `/api/admin/fronts` + `/api/admin/front-features/:id` for hver
// front parallelt (samme useQueries-mønster som FunksjonerPerFront), og
// regner ut hvilke storefront-funksjoner som ikke er effektivt påslått
// på minst én front. Viser et lite kort som lenker direkte inn i
// Funksjoner-per-front med ?rollout=<key> for første feature med gap —
// FunksjonerPerFront leser query-paramen ved mount og åpner utrullings-
// drawer-en automatisk.
//
// Kortet skjules helt når alt er rullet ut (ingen gap), så det ikke
// støyer på sentralpanelet i hverdagen. Mens data laster viser det
// heller ingenting (unngår å blinke "0 funksjoner" før vi vet svaret).
interface RolloutGapFront {
  id: string;
  slug: string;
  name: string;
  domain: string | null;
  isDefault: boolean;
  isActive: boolean;
}

// Task #723 — severity-rangering så gaps kan sorteres "kritiske først".
// Lavere tall = høyere prioritet. Holdes som ren konstant her i UI-laget
// (klienten trenger ikke importere `STOREFRONT_FEATURE_SEVERITIES` for å
// sortere ett enum med tre verdier).
type GapSeverity = "required" | "recommended" | "optional";
const SEVERITY_RANK: Record<GapSeverity, number> = {
  required: 0,
  recommended: 1,
  optional: 2,
};

interface RolloutGapFeatureRow {
  key: string;
  label: string;
  isEnabled: boolean;
  // Task #723 — propageres fra serveren (`ResolvedFeatureRow.severity`).
  // Eldre svar uten feltet behandles som "optional" så vi ikke krasjer.
  severity?: GapSeverity;
}

interface RolloutGapFeaturesResponse {
  front: { id: string; slug: string; name: string };
  rows: RolloutGapFeatureRow[];
}

export function RolloutGapCard() {
  const [, setLocation] = useLocation();

  const frontsQ = useQuery<RolloutGapFront[]>({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<RolloutGapFront[]>("/api/admin/fronts"),
    staleTime: 60_000,
  });

  const fronts = frontsQ.data ?? [];

  const featuresQs = useQueries({
    queries: fronts.map((f) => ({
      queryKey: ["/api/admin/front-features", f.id],
      queryFn: () =>
        fetchJson<RolloutGapFeaturesResponse>(`/api/admin/front-features/${f.id}`),
      staleTime: 30_000,
    })),
  });

  // Bygg liste over features med minst én front som mangler dem.
  // Vi bruker first-loaded response til å lære katalog-radene (label +
  // key + severity) — alle fronter får samme katalog fra samme storefront-
  // katalog, så det er trygt å plukke fra hvilken som helst respons.
  //
  // Task #723 — sorter kritiske gap først (required → recommended →
  // optional), så flest-mangler innenfor samme severity. Drift skal
  // se "dette må fikses" øverst uten å åpne drawer-en.
  const gaps = useMemo(() => {
    type Gap = { key: string; label: string; missing: number; severity: GapSeverity };
    const loaded = featuresQs
      .map((q) => q.data)
      .filter((d): d is RolloutGapFeaturesResponse => !!d);
    if (loaded.length === 0) return [] as Gap[];
    const catalog = loaded[0].rows;
    const out: Gap[] = [];
    for (const meta of catalog) {
      let missing = 0;
      for (const resp of loaded) {
        const row = resp.rows.find((r) => r.key === meta.key);
        if (!row || !row.isEnabled) missing += 1;
      }
      if (missing > 0) {
        out.push({
          key: meta.key,
          label: meta.label,
          missing,
          severity: meta.severity ?? "optional",
        });
      }
    }
    out.sort((a, b) => {
      const sev = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
      if (sev !== 0) return sev;
      return b.missing - a.missing;
    });
    return out;
  }, [featuresQs]);

  const allLoading =
    frontsQ.isLoading ||
    (fronts.length > 0 && featuresQs.every((q) => q.isLoading));
  const anyError =
    frontsQ.isError || featuresQs.some((q) => q.isError);

  // Vent med å rendre noe før vi har ekte svar — unngår "blink".
  if (allLoading) return null;
  // Skjul ved tom front-liste (ingenting å rulle ut til).
  if (fronts.length === 0) return null;
  // Skjul når alt er på plass.
  if (gaps.length === 0 && !anyError) return null;
  // Hvis alle queries feilet og vi ikke har noen data, skjul også (vi
  // kan ikke si noe meningsfylt). FunksjonerPerFront viser uansett egen
  // feil-banner når brukeren går dit.
  if (gaps.length === 0 && anyError) return null;

  const first = gaps[0];
  const totalFronts = fronts.length;
  const target = `/admin/matrixcore/funksjoner-per-front?rollout=${encodeURIComponent(first.key)}`;

  // Task #723 — del gap-tellerne pr. severity slik at admin ser
  // umiddelbart hvor mange av "mangler"-tallet som faktisk er kritiske.
  const requiredCount = gaps.filter((g) => g.severity === "required").length;
  const recommendedCount = gaps.filter((g) => g.severity === "recommended").length;
  const optionalCount = gaps.filter((g) => g.severity === "optional").length;
  const hasCritical = requiredCount > 0;

  // Task #723 — eskaler farge til rød (rose) når minst én kritisk feature
  // mangler. Amber brukes fortsatt når kun anbefalte/valgfrie gjenstår,
  // slik at amber beholdes som "drift bør se på" og rose blir "drift må
  // fikse nå".
  const cardCls = hasCritical
    ? "w-full text-left bg-white rounded-xl border border-rose-300 p-4 hover:shadow-md hover:border-rose-400 transition flex items-center gap-4"
    : "w-full text-left bg-white rounded-xl border border-amber-200 p-4 hover:shadow-md hover:border-amber-300 transition flex items-center gap-4";
  const cardStyle = { boxShadow: hasCritical ? "inset 4px 0 0 #BE123C" : "inset 4px 0 0 #D97706" };
  const iconCls = hasCritical
    ? "w-10 h-10 rounded-md bg-rose-50 text-rose-700 grid place-items-center text-lg shrink-0"
    : "w-10 h-10 rounded-md bg-amber-50 text-amber-700 grid place-items-center text-lg shrink-0";
  const labelCls = hasCritical
    ? "text-[10px] tracking-[0.2em] uppercase font-mono text-rose-700"
    : "text-[10px] tracking-[0.2em] uppercase font-mono text-amber-700";
  const ctaCls = hasCritical
    ? "text-[11px] font-mono uppercase tracking-wider text-rose-700 shrink-0"
    : "text-[11px] font-mono uppercase tracking-wider text-amber-700 shrink-0";

  return (
    <div>
      <button
        type="button"
        onClick={() => setLocation(target)}
        data-testid="card-rollout-gap"
        data-severity={hasCritical ? "required" : recommendedCount > 0 ? "recommended" : "optional"}
        className={cardCls}
        style={cardStyle}
      >
        <div className={iconCls} aria-hidden="true">
          {hasCritical ? "■" : "⚠"}
        </div>
        <div className="flex-1 min-w-0">
          <div className={labelCls}>
            {hasCritical ? "Utrullings-gap · kritisk" : "Utrullings-gap"}
          </div>
          <div
            className="text-sm font-semibold text-slate-900"
            data-testid="text-rollout-gap-summary"
          >
            <span className="tabular-nums" data-testid="text-rollout-gap-count">
              {gaps.length}
            </span>{" "}
            {gaps.length === 1 ? "funksjon mangler" : "funksjoner manglert("matrixCorePanel:paaMinstNAvTotalfronts") "}
            {totalFronts === 1 ? "front" : "fronter"}
          </div>
          <div
            className="text-[11px] text-slate-500 truncate mt-0.5"
            data-testid="text-rollout-gap-breakdown"
          >
            <span
              className={
                requiredCount > 0
                  ? "font-semibold text-rose-700"
                  : "text-slate-400"
              }
              data-testid="text-rollout-gap-required"
            >
              {requiredCount} kritisk{requiredCount === 1 ? "" : "e"}
            </span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span data-testid="text-rollout-gap-recommended">
              {recommendedCount} anbefalt{recommendedCount === 1 ? "" : "e"}
            </span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span data-testid="text-rollout-gap-optional">
              {optionalCount} valgfri{optionalCount === 1 ? "" : "e"}
            </span>
          </div>
          <div
            className="text-[11px] text-slate-500 truncate mt-0.5"
            data-testid="text-rollout-gap-first"
          >
            {t("matrixCorePanel:foerstUt")}: {first.label}
            {first.severity === "required" && (
              <span
                className="ml-1.5 inline-flex items-center rounded border border-rose-200 bg-rose-50 px-1 py-0 text-[10px] font-semibold uppercase tracking-wider text-rose-700"
                data-testid="badge-rollout-gap-first-severity"
              >
                Kritisk
              </span>
            )}
            {first.severity === "recommended" && (
              <span
                className="ml-1.5 inline-flex items-center rounded border border-amber-200 bg-amber-50 px-1 py-0 text-[10px] font-semibold uppercase tracking-wider text-amber-700"
                data-testid="badge-rollout-gap-first-severity"
              >
                Anbefalt
              </span>
            )}
            {first.severity === "optional" && (
              <span
                className="ml-1.5 inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1 py-0 text-[10px] font-semibold uppercase tracking-wider text-slate-600"
                data-testid="badge-rollout-gap-first-severity"
              >
                Valgfri
              </span>
            )}
            {" t("matrixCorePanel:manglerPaaFirstMissing") "}
            {first.missing === 1 ? "front" : "fronter"}
          </div>
        </div>
        <span className={ctaCls}>Se gap →</span>
      </button>
    </div>
  );
}
