import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DndContext,
  DragOverlay,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  defaultDropAnimationSideEffects,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DropAnimation,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ACCENTS,
  Card,
  NerveShell,
  StatusPill,
  matrixcoreNav,
  useNerveHubSelect,
  useNerveNavSelect,
} from "./_shell";
import type { HubKey } from "./_shell";
import { useAdminMe } from "@/hooks/useAdminMe";
import type { ActivityEvent, ChannelSplitRow, InventoryAlert } from "@/hooks/useAdminApi";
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
} from "@/hooks/useAdminApi";
import {
  ADMIN_HOME_WIDGETS,
  defaultLayoutForRole,
  widgetsForRole,
  type AdminHomeWidgetKey,
  type AdminHomeWidgetMeta,
  type AdminRole,
} from "@shared/feature-catalogs/admin-home-widgets";
import { SmartInboxSection } from "./EcomKommandoSentral";
import { useHomeConfirmTrashRemoval } from "./homeRemovePref";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

type LayoutResponse = {
  role: AdminRole;
  frontId: string | null;
  widgets: AdminHomeWidgetKey[];
  hidden: AdminHomeWidgetKey[];
  isDefault: boolean;
  updatedAt: string | null;
  // Task #869 — kilden til den returnerte layouten.
  source?: "personal" | "role" | "default";
  hasPersonal?: boolean;
  hasRoleDefault?: boolean;
};

type LayoutScope = "personal" | "role";

function useHomeLayout(role: AdminRole | null) {
  return useQuery<LayoutResponse>({
    queryKey: [`/api/admin/home/layout/${role ?? "viewer"}`],
    queryFn: () => fetchJson(`/api/admin/home/layout/${role}`),
    enabled: !!role,
    staleTime: 30_000,
  });
}

// Task #869 — `scope` styrer om layouten lagres per bruker (default) eller
// som rolle-default for alle med samme rolle. Sistnevnte krever admin.
async function putLayout(role: AdminRole, widgets: AdminHomeWidgetKey[], scope: LayoutScope = "personal"): Promise<void> {
  const res = await fetch(`/api/admin/home/layout/${role}`, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ widgets, hidden: [], scope }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Kunne ikke lagre");
}

// Task #869 — Nullstiller personlig overstyring slik at brukeren faller
// tilbake til rolle-defaulten igjen.
async function resetPersonalLayout(role: AdminRole): Promise<void> {
  const res = await fetch(`/api/admin/home/layout/${role}/reset`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scope: "personal" }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Kunne ikke nullstille");
}

type UserPrefsResponse = { recentRoutes: string[]; favorites: string[] };
function useUserPrefs() {
  return useQuery<UserPrefsResponse>({
    queryKey: ["/api/admin/user-prefs"],
    queryFn: () => fetchJson("/api/admin/user-prefs"),
    staleTime: 60_000,
  });
}

const ROUTE_LABELS: Record<string, string> = {
  "/admin": "Hjemskjerm",
  "/admin/nettbutikk": "Nettbutikk",
  "/admin/innhold": "Innhold & SEO",
  "/admin/marked": "Markedsføring",
  "/admin/koblinger": "Koblinger",
};

function labelForRoute(path: string): string {
  if (ROUTE_LABELS[path]) return ROUTE_LABELS[path];
  const parts = path.split("/").filter(Boolean);
  if (parts.length >= 3) return `${parts[1]} → ${parts[2]}`;
  if (parts.length === 2) return parts[1];
  return path;
}

// ---------------------------------------------------------------------
// Widget-renderere — små, lett-vekts vinduer som peker på ekte data.
// Større vidget-r (Smart inbox) gjenbrukes fra EcomKommandoSentral.
// ---------------------------------------------------------------------

function KpiOmsetningWidget() {
  const { t } = useTranslation();
  const q = useOrderStats(1);
  const q30 = useOrderStats(30);
  const value = q.data ? `kr ${formatOreAsKr(q.data.totalRevenue)}` : "—";
  const sub = q.data
    ? t("_shell.home.kpiOmsetningOrders", { count: q.data.totalOrders })
    : q.isLoading
      ? t("_shell.home.henter")
      : t("_shell.home.ingenData");
  const trend30 = q30.data ? t("_shell.home.kpiOmsetningTrend30", { amount: formatOreAsKr(q30.data.totalRevenue) }) : "";
  return (
    <Card title={t("_shell.home.kpiOmsetningTitle")} subtitle={t("_shell.home.kpiOmsetningSubtitle")}>
      <div className="text-2xl font-semibold tabular-nums" data-testid="text-kpi-omsetning">{value}</div>
      <div className="text-[12px] text-slate-500 mt-1">{sub}</div>
      <div className="text-[11px] text-slate-400 font-mono mt-2">{trend30}</div>
    </Card>
  );
}

function KpiOrdreWidget() {
  const { t } = useTranslation();
  const q = useOrderStats(1);
  return (
    <Card title={t("_shell.home.kpiOrdreTitle")} subtitle={t("_shell.home.kpiOrdreSubtitle")}>
      <div className="text-2xl font-semibold tabular-nums" data-testid="text-kpi-ordre">
        {q.data ? q.data.totalOrders : "—"}
      </div>
      <div className="text-[12px] text-slate-500 mt-1">
        {q.data ? t("_shell.home.kpiOrdrePending", { count: q.data.pendingOrders }) : ""}
      </div>
    </Card>
  );
}

type ConvSnap = { conversionRate?: number; rate?: number; conversion?: number };
function KpiKonverteringWidget() {
  const { t } = useTranslation();
  const q = useQuery<ConvSnap>({
    queryKey: ["/api/admin/conversion?days=7"],
    queryFn: () => fetchJson("/api/admin/conversion?days=7"),
    staleTime: 60_000,
    retry: false,
  });
  const rate = q.data?.conversionRate ?? q.data?.rate ?? q.data?.conversion ?? null;
  return (
    <Card title={t("_shell.home.kpiKonverteringTitle")} subtitle={t("_shell.home.kpiKonverteringSubtitle")}>
      <div className="text-2xl font-semibold tabular-nums" data-testid="text-kpi-konvertering">
        {rate != null ? `${(rate * 100).toFixed(2)}%` : "—"}
      </div>
      <div className="text-[12px] text-slate-500 mt-1">{t("_shell.home.kpiKonverteringSub")}</div>
    </Card>
  );
}

type AboStats = { active?: number; total?: number };
function KpiAktiveAbonnementWidget() {
  const { t } = useTranslation();
  const q = useQuery<AboStats>({
    queryKey: ["/api/admin/subscriptions/stats"],
    queryFn: () => fetchJson("/api/admin/subscriptions/stats"),
    staleTime: 60_000,
    retry: false,
  });
  return (
    <Card title={t("_shell.home.kpiAbonnementTitle")} subtitle={t("_shell.home.kpiAbonnementSubtitle")}>
      <div className="text-2xl font-semibold tabular-nums" data-testid="text-kpi-abonnement">
        {q.data?.active ?? "—"}
      </div>
      <div className="text-[12px] text-slate-500 mt-1">
        {q.data?.total != null ? t("_shell.home.kpiAbonnementTotal", { count: q.data.total }) : ""}
      </div>
    </Card>
  );
}

function SmartInboxWidget() {
  const { t } = useTranslation();
  const { user } = useAdminMe();
  return (
    <Card title={t("_shell.home.smartInboxTitle")} subtitle={t("_shell.home.smartInboxSubtitle")}>
      <SmartInboxSection frontId={user?.frontId ?? null} limit={5} />
    </Card>
  );
}

function IssuesInboxWidget() {
  const { t } = useTranslation();
  const onNavSelect = useNerveNavSelect();
  const inv = useInventoryAlerts();
  const ordr = useOrderStats(1);
  const rows: Array<{ id: string; label: string; count: number; tone: "crit" | "warn" | "info"; navId: string }> = [];
  if (inv.data?.alerts?.length) {
    rows.push({ id: "lager", label: t("_shell.home.issuesLowSku"), count: inv.data.alerts.length, tone: "warn", navId: "prod" });
  }
  if (ordr.data?.failedOrders) {
    rows.push({ id: "ordre-feil", label: t("_shell.home.issuesFailedOrders"), count: ordr.data.failedOrders, tone: "crit", navId: "ordre" });
  }
  if (ordr.data?.pendingOrders) {
    rows.push({ id: "ordre-pend", label: t("_shell.home.issuesPendingOrders"), count: ordr.data.pendingOrders, tone: "info", navId: "ordre" });
  }
  return (
    <Card title={t("_shell.home.issuesTitle")} subtitle={t("_shell.home.issuesSubtitle")}>
      {rows.length === 0 ? (
        <div className="text-[12px] text-slate-500" data-testid="state-issues-empty">{t("_shell.home.issuesEmpty")}</div>
      ) : (
        <ul className="divide-y divide-slate-100" data-testid="list-issues">
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex items-center justify-between gap-3 py-2.5 cursor-pointer hover:bg-slate-50 -mx-2 px-2 rounded"
              onClick={() => onNavSelect?.(row.navId, "nettbutikk")}
              data-testid={`row-issue-${row.id}`}
            >
              <div className="flex items-center gap-3">
                <StatusPill tone={row.tone}>{String(row.count)}</StatusPill>
                <span className="text-[13px] text-slate-800">{row.label}</span>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">→</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

type AiInsight = { id: string; title: string; body?: string; severity?: string };
function AiInsightsWidget() {
  const { t } = useTranslation();
  const q = useQuery<{ insights: AiInsight[] }>({
    queryKey: ["/api/admin/ai-insights?limit=3"],
    queryFn: () => fetchJson("/api/admin/ai-insights?limit=3"),
    staleTime: 60_000,
    retry: false,
  });
  const insights = q.data?.insights ?? [];
  return (
    <Card title={t("_shell.home.aiInsightsTitle")} subtitle={t("_shell.home.aiInsightsSubtitle")}>
      {insights.length === 0 ? (
        <div className="text-[12px] text-slate-500" data-testid="state-ai-empty">
          {q.isLoading ? t("_shell.home.henter") : t("_shell.home.aiInsightsEmpty")}
        </div>
      ) : (
        <ul className="space-y-2" data-testid="list-ai-insights">
          {insights.map((i) => (
            <li key={i.id} className="text-[12px]" data-testid={`row-ai-${i.id}`}>
              <div className="font-medium text-slate-800">{i.title}</div>
              {i.body && <div className="text-slate-500 mt-0.5">{i.body}</div>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function AktivitetWidget() {
  const { t } = useTranslation();
  const q = useActivityStream(8);
  const events = q.data ?? [];
  return (
    <Card title={t("_shell.home.aktivitetTitle")} subtitle={t("_shell.home.aktivitetSubtitle")}>
      {events.length === 0 ? (
        <div className="text-[12px] text-slate-500">{q.isLoading ? t("_shell.home.henter") : t("_shell.home.aktivitetEmpty")}</div>
      ) : (
        <ul className="space-y-1.5 text-[12px]" data-testid="list-aktivitet">
          {events.slice(0, 8).map((e: ActivityEvent) => (
            <li key={e.id} className="flex items-start gap-2">
              <span className="text-slate-300 mt-1">•</span>
              <div className="min-w-0">
                <div className="text-slate-800 truncate">{e.label}</div>
                <div className="text-[10px] text-slate-400">{e.sub} · {formatRelative(e.ts)}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function LagerVarslerWidget() {
  const { t } = useTranslation();
  const q = useInventoryAlerts();
  const alerts = q.data?.alerts ?? [];
  return (
    <Card title={t("_shell.home.lagerTitle")} subtitle={t("_shell.home.lagerSubtitle")}>
      {alerts.length === 0 ? (
        <div className="text-[12px] text-slate-500">{t("_shell.home.lagerEmpty")}</div>
      ) : (
        <ul className="space-y-1.5 text-[12px]" data-testid="list-lager-varsler">
          {alerts.slice(0, 6).map((a: InventoryAlert) => (
            <li key={a.productId} className="flex items-center justify-between" data-testid={`row-lager-${a.productId}`}>
              <span className="truncate text-slate-700">{a.productName}</span>
              <StatusPill tone={a.severity === "out" ? "crit" : "warn"}>{a.stock}</StatusPill>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function InnholdsStatusWidget() {
  const { t } = useTranslation();
  const q = useContentStats();
  const stats = q.data;
  return (
    <Card title={t("_shell.home.innholdsTitle")} subtitle={t("_shell.home.innholdsSubtitle")}>
      <div className="grid grid-cols-3 gap-3 text-center" data-testid="grid-innholds-status">
        <div>
          <div className="text-2xl font-semibold tabular-nums">{stats?.drafts ?? "—"}</div>
          <div className="text-[10px] text-slate-500 uppercase tracking-wider">{t("_shell.home.innholdsKladd")}</div>
        </div>
        <div>
          <div className="text-2xl font-semibold tabular-nums">{stats?.queued ?? "—"}</div>
          <div className="text-[10px] text-slate-500 uppercase tracking-wider">{t("_shell.home.innholdsIKo")}</div>
        </div>
        <div>
          <div className="text-2xl font-semibold tabular-nums">{stats?.published ?? "—"}</div>
          <div className="text-[10px] text-slate-500 uppercase tracking-wider">{t("_shell.home.innholdsPublisert")}</div>
        </div>
      </div>
    </Card>
  );
}

function MarketingPulsWidget() {
  const q = useMarketingStats();
  const stats = q.data;
  return (
    <Card title="Marketing-puls" subtitle={"Aktive kampanjer + spend"}>
      <div className="grid grid-cols-2 gap-3" data-testid="grid-marketing-puls">
        <div>
          <div className="text-2xl font-semibold tabular-nums">{stats?.activeCampaigns ?? "—"}</div>
          <div className="text-[10px] text-slate-500 uppercase tracking-wider">{"Aktive kampanjer"}</div>
        </div>
        <div>
          <div className="text-2xl font-semibold tabular-nums">{stats?.totalSpend30d != null ? `kr ${formatNok(stats.totalSpend30d)}` : "—"}</div>
          <div className="text-[10px] text-slate-500 uppercase tracking-wider">Spend 30d</div>
        </div>
      </div>
    </Card>
  );
}

function KanalSplitWidget() {
  const q = useChannelSplit(7);
  const channels = q.data?.channels ?? [];
  const total = channels.reduce((s, c) => s + (c.revenue ?? 0), 0);
  return (
    <Card title="Kanalsplit 7d" subtitle="Topp kanaler etter omsetning">
      {channels.length === 0 ? (
        <div className="text-[12px] text-slate-500">{q.isLoading ? "Henter…" : "Ingen data"}</div>
      ) : (
        <ul className="space-y-1.5 text-[12px]" data-testid="list-kanal-split">
          {channels.slice(0, 5).map((c: ChannelSplitRow) => {
            const pct = total > 0 ? Math.round((c.revenue / total) * 100) : 0;
            return (
              <li key={c.channel} className="flex items-center justify-between" data-testid={`row-kanal-${c.channel}`}>
                <span className="text-slate-700">{c.channel}</span>
                <span className="font-mono tabular-nums text-slate-600">{pct}%</span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function IntegrationsHelseWidget() {
  const q = useIntegrationsStats();
  const counts = q.data?.statusCounts;
  const live = counts?.live ?? 0;
  const down = counts?.down ?? 0;
  const tone = down > 0 ? "crit" : (counts?.warn ?? 0) > 0 ? "warn" : "ok";
  return (
    <Card title="Integrasjons-helse" subtitle="Koblinger live / nede">
      <div className="flex items-baseline gap-3">
        <div className="text-2xl font-semibold tabular-nums" data-testid="text-integrations-live">{live}</div>
        <StatusPill tone={tone}>{tone === "crit" ? "kritisk" : tone === "warn" ? "advarsel" : "ok"}</StatusPill>
      </div>
      <div className="text-[11px] text-slate-500 mt-2 font-mono">live: {live} · ned: {down} · advarsel: {counts?.warn ?? 0}</div>
    </Card>
  );
}

function HubSnarveierWidget() {
  const onHubSelect = useNerveHubSelect();
  const tiles: { id: HubKey; label: string; sub: string; color: string }[] = [
    { id: "nettbutikk", label: "Nettbutikk", sub: "Daglig drift", color: "#2563EB" },
    { id: "innhold", label: "Innhold & SEO", sub: "Skap, planlegg", color: "#7C3AED" },
    { id: "marked", label: "Markedsføring", sub: "Drift trafikk", color: "#DB2777" },
    { id: "koblinger", label: "Koblinger", sub: "Bygg landingssider", color: "#059669" },
  ];
  return (
    <Card title="Hub-snarveier" subtitle={"Hopp direkte til ditt arbeidsområde"}>
      <div className="grid grid-cols-2 gap-2" data-testid="grid-hub-snarveier">
        {tiles.map((t) => (
          <button
            key={t.id}
            type="button"
            className="text-left rounded border border-slate-200 hover:bg-slate-50 p-3"
            onClick={() => onHubSelect?.(t.id)}
            data-testid={`btn-hub-${t.id}`}
          >
            <div className="text-[12px] font-semibold" style={{ color: t.color }}>{t.label}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">{t.sub}</div>
          </button>
        ))}
      </div>
    </Card>
  );
}

function FavoritterWidget() {
  const q = useUserPrefs();
  const favs = q.data?.favorites ?? [];
  return (
    <Card title="Favoritter" subtitle="Stjernemerkede sider">
      {favs.length === 0 ? (
        <div className="text-[12px] text-slate-500" data-testid="state-favoritter-empty">
          {"Ingen favoritter ennå. Stjernemerk sider via Cmd+K-paletten."}
        </div>
      ) : (
        <ul className="space-y-1 text-[12px]" data-testid="list-favoritter">
          {favs.map((path) => (
            <li key={path}>
              <Link href={path} className="text-cyan-700 hover:underline" data-testid={`link-favorite-${path.replace(/\//g, "_")}`}>
                {labelForRoute(path)}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function NyligBesoktWidget() {
  const q = useUserPrefs();
  const recent = q.data?.recentRoutes ?? [];
  return (
    <Card title={"Nylig besøkt"} subtitle={"Siste sider du har vært på"}>
      {recent.length === 0 ? (
        <div className="text-[12px] text-slate-500">{"Ingen besøk registrert ennå."}</div>
      ) : (
        <ul className="space-y-1 text-[12px]" data-testid="list-nylig">
          {recent.slice(0, 8).map((path) => (
            <li key={path}>
              <Link href={path} className="text-cyan-700 hover:underline" data-testid={`link-recent-${path.replace(/\//g, "_")}`}>
                {labelForRoute(path)}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// Task #846 — Tilfredshet-widget. Henter aggregat fra
// /api/admin/surveys-widget-summary (NPS-snitt 30d + ventende godkjenninger
// + dagens svar) og rendrer mini-trend som SVG-linje.
function TilfredshetWidget() {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ["/api/admin/surveys-widget-summary"],
    queryFn: () => fetchJson<{
      pendingApprovals: number;
      todayResponses: number;
      trend30d: Array<{ date: string; score: number; count: number }>;
    }>("/api/admin/surveys-widget-summary"),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });
  const trend = q.data?.trend30d ?? [];
  const last = trend[trend.length - 1]?.score ?? 0;
  const avg = trend.length > 0 ? trend.reduce((a, t) => a + (t.score ?? 0), 0) / trend.length : 0;
  const tone = avg >= 0.4 ? "text-emerald-700" : avg >= 0 ? "text-slate-700" : "text-amber-700";
  // Mini-spark-line.
  const W = 200, H = 32;
  const max = 1, min = -1;
  const points = trend.length === 0
    ? ""
    : trend.map((t, i) => {
        const x = (i / Math.max(1, trend.length - 1)) * W;
        const y = H - ((t.score - min) / (max - min)) * H;
        return `${x},${y}`;
      }).join(" ");
  return (
    <Card
      title="Tilfredshet"
      subtitle="Snitt-sentiment siste 30d"
      action={
        <Link href="/admin/marked/tilfredshets-rapport" className="text-[11px] text-cyan-700 hover:underline" data-testid="link-tilfredshet-rapport">
          {"Åpne rapport →"}
        </Link>
      }
    >
      {q.isLoading ? (
        <div className="text-[12px] text-slate-500">Laster …</div>
      ) : (
        <div className="space-y-3" data-testid="widget-tilfredshet-body">
          <div className="flex items-end justify-between">
            <div>
              <div className={`text-2xl font-mono tabular-nums ${tone}`} data-testid="text-tilfredshet-snitt">
                {avg.toFixed(2)}
              </div>
              <div className="text-[11px] text-slate-500">snitt-bucket-vekt (-1 … +1)</div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-500">i dag</div>
              <div className="text-[14px] font-mono tabular-nums" data-testid="text-tilfredshet-idag">
                {q.data?.todayResponses ?? 0} svar
              </div>
            </div>
          </div>
          {points && (
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-8" data-testid="svg-tilfredshet-trend" preserveAspectRatio="none">
              <line x1="0" y1={H/2} x2={W} y2={H/2} stroke="#e2e8f0" strokeDasharray="2 2" />
              <polyline points={points} fill="none" stroke="#0891b2" strokeWidth="1.5" />
            </svg>
          )}
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-500">Siste dag: <span className="font-mono">{last.toFixed(2)}</span></span>
            <Link
              href="/admin/marked/godkjennings-ko"
              className="text-amber-700 hover:underline"
              data-testid="link-tilfredshet-pending"
            >
              {t("hjemskjermRouter.qDataPendingApprovalsVenterPaaGodkjenning", { count: q.data?.pendingApprovals ?? 0 })}
            </Link>
          </div>
        </div>
      )}
    </Card>
  );
}

const WIDGET_RENDERERS: Record<AdminHomeWidgetKey, () => JSX.Element> = {
  "kpi-omsetning": KpiOmsetningWidget,
  "kpi-ordre": KpiOrdreWidget,
  "kpi-konvertering": KpiKonverteringWidget,
  "kpi-aktive-abonnement": KpiAktiveAbonnementWidget,
  "smart-inbox": SmartInboxWidget,
  "issues-inbox": IssuesInboxWidget,
  "ai-insights": AiInsightsWidget,
  "aktivitet": AktivitetWidget,
  "lager-varsler": LagerVarslerWidget,
  "innholds-status": InnholdsStatusWidget,
  "marketing-puls": MarketingPulsWidget,
  "kanalsplit": KanalSplitWidget,
  "integrations-helse": IntegrationsHelseWidget,
  "hub-snarveier": HubSnarveierWidget,
  "favoritter": FavoritterWidget,
  "nylig-besokt": NyligBesoktWidget,
  "tilfredshet": TilfredshetWidget,
};

// Task #870 — én sortable tile pr. widget. Bruker @dnd-kit/sortable så samme
// kode dekker mus, touch og keyboard via sensorene satt opp i HjemskjermRouter.
// Hele tile-en fungerer som drag-target (cursor-move) for å bevare den enkle
// «trykk og dra»-opplevelsen fra HTML5-versjonen.
function SortableWidgetTile({
  widgetKey,
  meta,
  span,
  isOver,
  onRemove,
  children,
  onNativeDragOver,
  onNativeDrop,
  isAddDropTarget,
}: {
  widgetKey: AdminHomeWidgetKey;
  meta: AdminHomeWidgetMeta | undefined;
  span: string;
  isOver: boolean;
  onRemove: () => void;
  children: React.ReactNode;
  // Task #916 — HTML5-native drop handlers for å motta widgets som dras
  // inn fra «+ Legg til»-popoveren. Brukes kun når addDragKey er aktiv.
  onNativeDragOver?: (e: React.DragEvent) => void;
  onNativeDrop?: (e: React.DragEvent) => void;
  isAddDropTarget?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: widgetKey,
  });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    touchAction: "none",
  };
  // Task #1367 — når en tile dras, skjul originalen visuelt og la
  // <DragOverlay> rendre miniatyren under fingeren/musen i stedet.
  // Dette gir tydelig feedback på touch der fingeren ofte dekker tile-en.
  const editClass = `relative rounded outline-dashed outline-2 outline-offset-2 ${
    isDragging ? "outline-cyan-500 opacity-30" : (isOver || isAddDropTarget) ? "outline-cyan-400" : "outline-slate-300"
  }`;
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`${span} cursor-move`}
      data-testid={`widget-${widgetKey}`}
      {...attributes}
      {...listeners}
      onDragOver={onNativeDragOver}
      onDrop={onNativeDrop}
    >
      <div className={editClass}>
        <div
          className="absolute -top-2 left-2 z-10 rounded bg-slate-900 text-white text-[10px] font-mono px-1.5 py-0.5 shadow"
          data-testid={`drag-handle-${widgetKey}`}
        >
          ⋮⋮ {meta?.label ?? widgetKey}
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          title={`Fjern ${meta?.label ?? widgetKey}`}
          aria-label={`Fjern ${meta?.label ?? widgetKey}`}
          className="absolute -top-2 -right-2 z-10 h-6 w-6 rounded-full bg-white border border-slate-300 text-rose-600 hover:bg-rose-50 hover:border-rose-300 text-[12px] leading-none font-mono shadow flex items-center justify-center"
          data-testid={`btn-remove-widget-${widgetKey}`}
        >
          ✕
        </button>
        {children}
      </div>
    </div>
  );
}

// Task #1367 — Lett-vekts «ghost» av en widget-tile som rendres i
// <DragOverlay> mens en widget dras. Viser bare label + ramme (ikke selve
// data-vinduet) for å holde den rask og lesbar når den svever under
// fingeren/musen. Lett rotasjon + skygge gjør det tydelig at den er
// «løftet» fra grid-en.
function DragOverlayPreview({
  meta,
  widgetKey,
}: {
  meta: AdminHomeWidgetMeta | undefined;
  widgetKey: AdminHomeWidgetKey;
}) {
  return (
    <div
      className="rounded border-2 border-cyan-500 bg-white shadow-2xl px-4 py-3 min-w-[180px] max-w-[280px] rotate-1 pointer-events-none"
      data-testid={`drag-overlay-${widgetKey}`}
    >
      <div className="flex items-center gap-2 text-[12px] font-mono text-slate-900">
        <span className="text-cyan-600">⋮⋮</span>
        <span className="truncate font-medium">{meta?.label ?? widgetKey}</span>
      </div>
      {meta?.description && (
        <div className="mt-1 text-[10px] text-slate-500 truncate">{meta.description}</div>
      )}
    </div>
  );
}

// Task #1404 — egen droppable «søppelkasse»-sone. Vises bare mens en widget
// dras (`visible`) og fungerer som motstykke til drag-fra-popoveren i Task
// #916: slipper du tile-en her, fjernes den fra draft. Bruker `useDroppable`
// fra dnd-kit slik at samme sensor-stack (mus/touch/keyboard) som
// omsorteringen får drop-deteksjon gratis. `isOver` styrer hover-state, og
// fordi sonen kun er montert mens dragKey er satt, forsvinner den
// automatisk når brukeren avbryter eller slipper.
const TRASH_DROPPABLE_ID = "__trash__" as const;

function TrashDropZone({ visible, label }: { visible: boolean; label: string }) {
  const { t } = useTranslation();
  const { setNodeRef, isOver } = useDroppable({ id: TRASH_DROPPABLE_ID });
  if (!visible) return null;
  return (
    <div
      ref={setNodeRef}
      className={`fixed left-1/2 -translate-x-1/2 bottom-6 z-30 rounded-full border-2 border-dashed px-5 py-3 text-[12px] font-mono shadow-lg transition-colors ${
        isOver
          ? "border-rose-500 bg-rose-600 text-white"
          : "border-rose-300 bg-white text-rose-700"
      }`}
      data-testid="dropzone-trash"
      aria-label={"Slipp her for å fjerne widget"}
    >
      <span className="mr-2" aria-hidden>🗑</span>
      {isOver ? t("hjemskjermRouter.slippForAaFjerneLabel", { label: label }) : "Dra hit for å fjerne"}
    </div>
  );
}

// Task #1367 — fade originalen tilbake på plass når brukeren slipper, slik
// at det ikke flimrer fordi originalen var halvtransparent under draget.
const DRAG_OVERLAY_DROP_ANIMATION: DropAnimation = {
  sideEffects: defaultDropAnimationSideEffects({
    styles: {
      active: { opacity: "0.3" },
    },
  }),
};

function widgetSpan(meta: AdminHomeWidgetMeta | undefined): string {
  if (!meta) return "col-span-1";
  if (meta.size === "lg") return "col-span-1 md:col-span-2 xl:col-span-3";
  if (meta.size === "md") return "col-span-1 md:col-span-2";
  return "col-span-1";
}

export default function HjemskjermRouter() {
  const { t } = useTranslation();
  const { user } = useAdminMe();
  const role = (user?.role ?? "viewer") as AdminRole;
  const layoutQ = useHomeLayout(role);
  const qc = useQueryClient();
  // Task #869 — Alle innloggede brukere kan nå redigere sin personlige
  // layout. Kun admin/superadmin får velge "rolle-default" som scope, men
  // selve rediger-knappen er tilgjengelig for alle.
  const canEdit = !!user?.id;
  const canEditRoleDefault = role === "admin" || role === "superadmin";

  const widgets: AdminHomeWidgetKey[] = useMemo(() => {
    const allowed = new Set(widgetsForRole(role).map((w) => w.key));
    const fromLayout = (layoutQ.data?.widgets ?? defaultLayoutForRole(role));
    return fromLayout.filter((k) => allowed.has(k));
  }, [layoutQ.data, role]);

  const metaByKey = useMemo(() => {
    const map = new Map<AdminHomeWidgetKey, AdminHomeWidgetMeta>();
    ADMIN_HOME_WIDGETS.forEach((w) => map.set(w.key, w));
    return map;
  }, []);

  // Task #834 — in-place redigering: når brukeren går inn i edit-mode tas det
  // en lokal kopi av layout (`draft`) som kan dras rundt med live preview.
  // Lagring sender hele rekkefølgen til den eksisterende PUT-endpointet.
  // Task #868 — utvidet med add/remove direkte i edit-mode (✕ pr. tile,
  // «+ Legg til widget»-popover som viser ikke-aktiverte widgets).
  // Task #870 — bytter fra HTML5 native drag-and-drop til @dnd-kit slik at
  // touch-enheter (iPad/iPhone/Android) også kan flytte widgets via
  // PointerSensor + TouchSensor. KeyboardSensor bevarer tilgjengelighet.
  const [editMode, setEditMode] = useState(false);
  const [draft, setDraft] = useState<AdminHomeWidgetKey[]>([]);
  const [dragKey, setDragKey] = useState<AdminHomeWidgetKey | null>(null);
  const [overKey, setOverKey] = useState<AdminHomeWidgetKey | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  // Task #869 — Default-scope er "personal" så individuelle endringer ikke
  // sprer seg til andre med samme rolle. Admin kan veksle til "role" for å
  // oppdatere standard-oppsettet.
  const [scope, setScope] = useState<LayoutScope>("personal");
  // Task #917 — refs for klikk-utenfor-deteksjon og fokus-retur når popoveren
  // for «+ Legg til widget» lukkes.
  const addPopoverRef = useRef<HTMLDivElement | null>(null);
  const addButtonRef = useRef<HTMLButtonElement | null>(null);
  // Holder styr på om lukkingen ble trigget av brukerinteraksjon (klikk-utenfor
  // eller Esc) slik at vi kun returnerer fokus i de tilfellene — ikke når
  // popoveren lukkes som følge av at edit-modus avsluttes eller en widget
  // legges til.
  const returnFocusRef = useRef(false);
  // Task #916 — egen tilstand for widgets som dras inn fra «+ Legg til»-
  // popoveren. Skiller mellom omsortering (dragKey) og innsetting (addDragKey)
  // slik at vi kan bruke ulike drop-effekter og logikk.
  const [addDragKey, setAddDragKey] = useState<AdminHomeWidgetKey | null>(null);
  const [endDropOver, setEndDropOver] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  // Task #918 — undo-toasts ved fjerning av widgets. Hver toast husker
  // widget-nøkkelen, label-en og opprinnelig index, slik at «Angre» kan
  // sette tilen tilbake i samme posisjon i draft. Stables ved flere fjern
  // etter hverandre, og hver toast har 5 sekunders auto-timeout.
  type RemovedToast = {
    id: number;
    key: AdminHomeWidgetKey;
    label: string;
    index: number;
  };
  const [removedToasts, setRemovedToasts] = useState<RemovedToast[]>([]);
  // Task #1648 — Bekreftelse før widgets fjernes via søppelkasse-dra.
  // Holder en pending fjerning til brukeren bekrefter eller avbryter.
  // Innstillingen styres fra Hjemskjerm-oppsett (per nettleser, lagret
  // i localStorage). Hvis bekreftelse er slått av går drag-til-trash
  // direkte til `removeWidget` som før.
  const [confirmTrashRemoval] = useHomeConfirmTrashRemoval();
  const [pendingTrashKey, setPendingTrashKey] = useState<AdminHomeWidgetKey | null>(null);
  const trashConfirmButtonRef = useRef<HTMLButtonElement | null>(null);

  // Holder draft synkronisert med server-data så lenge vi ikke aktivt redigerer.
  useEffect(() => {
    if (!editMode) setDraft(widgets);
  }, [widgets, editMode]);

  // Task #1648 — Når bekreftelses-modalen åpnes, sett fokus på «Fjern»-
  // knappen så Enter umiddelbart bekrefter, og lytt globalt etter Esc for
  // å avbryte. Modalen er kontrollert av `pendingTrashKey`.
  useEffect(() => {
    if (!pendingTrashKey) return;
    trashConfirmButtonRef.current?.focus();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setPendingTrashKey(null);
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [pendingTrashKey]);

  // Task #917 — lukk popover ved klikk utenfor eller Esc, og returner fokus
  // til åpne-knappen. Bruker `mousedown` for å unngå å konkurrere med
  // tile-drag eller klikk-handlere som hub-snarveiene under.
  useEffect(() => {
    if (!addOpen) return;
    const handlePointer = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (addPopoverRef.current?.contains(target)) return;
      if (addButtonRef.current?.contains(target)) return;
      returnFocusRef.current = true;
      setAddOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      returnFocusRef.current = true;
      setAddOpen(false);
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [addOpen]);

  // Task #917 — etter at popoveren har lukket pga. klikk utenfor / Esc,
  // flytt fokus tilbake til åpne-knappen for tastatur-brukere.
  useEffect(() => {
    if (addOpen) return;
    if (!returnFocusRef.current) return;
    returnFocusRef.current = false;
    addButtonRef.current?.focus();
  }, [addOpen]);

  const dirty = useMemo(() => {
    if (draft.length !== widgets.length) return true;
    return draft.some((k, i) => widgets[i] !== k);
  }, [draft, widgets]);

  const saveMut = useMutation({
    mutationFn: () => putLayout(role, draft, scope),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/home/layout/${role}`] });
      setEditMode(false);
      setDragKey(null);
      setOverKey(null);
      setRemovedToasts([]);
    },
  });

  // Task #869 — Sletter brukerens personlige overstyring og faller tilbake
  // til rolle-defaulten. Knappen vises kun når brukeren faktisk har en
  // personlig layout lagret.
  const resetPersonalMut = useMutation({
    mutationFn: () => resetPersonalLayout(role),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/home/layout/${role}`] });
      setEditMode(false);
      setDragKey(null);
      setOverKey(null);
      setRemovedToasts([]);
    },
  });

  const enterEdit = () => {
    setDraft(widgets);
    setEditMode(true);
    setAddOpen(false);
    setScope("personal");
  };
  const cancelEdit = () => {
    setDraft(widgets);
    setEditMode(false);
    setDragKey(null);
    setOverKey(null);
    setAddOpen(false);
    setScope("personal");
    setRemovedToasts([]);
  };

  // Task #868 — fjerner widget fra draft. Selve lagringen skjer fortsatt via
  // PUT-endpointet når brukeren trykker «Lagre layout».
  // Task #918 — viser i tillegg en stable-bar undo-toast med 5s timeout
  // som lar admin angre fjerningen og sette tilen tilbake i samme posisjon.
  const removeWidget = (key: AdminHomeWidgetKey) => {
    const meta = metaByKey.get(key);
    const label = meta?.label ?? key;
    let removedIndex = -1;
    setDraft((prev) => {
      const idx = prev.indexOf(key);
      if (idx === -1) return prev;
      removedIndex = idx;
      const next = [...prev];
      next.splice(idx, 1);
      return next;
    });
    if (removedIndex === -1) return;
    const toastId = Date.now() + Math.floor(Math.random() * 1000);
    const capturedIndex = removedIndex;
    setRemovedToasts((prev) => [...prev, { id: toastId, key, label, index: capturedIndex }]);
    window.setTimeout(() => {
      setRemovedToasts((prev) => prev.filter((t) => t.id !== toastId));
    }, 5000);
  };
  const undoRemoveWidget = (toast: RemovedToast) => {
    setDraft((prev) => {
      if (prev.includes(toast.key)) return prev;
      const next = [...prev];
      const insertAt = Math.max(0, Math.min(toast.index, next.length));
      next.splice(insertAt, 0, toast.key);
      return next;
    });
    setRemovedToasts((prev) => prev.filter((t) => t.id !== toast.id));
  };
  // Task #1410 — angrer alle ventende widget-fjerninger på én gang.
  // Hver toast.index ble fanget mot draft slik den var i øyeblikket
  // widgeten ble fjernet, så vi må replaye angringen i motsatt
  // rekkefølge (LIFO) — det tilsvarer at admin trykker individuell
  // «Angre» fra nyeste til eldste, og rekonstruerer eksakt forrige
  // layout. Lukker hele toast-stabelen etterpå.
  const undoAllRemovedWidgets = () => {
    setDraft((prev) => {
      const next = [...prev];
      for (let i = removedToasts.length - 1; i >= 0; i--) {
        const toast = removedToasts[i];
        if (next.includes(toast.key)) continue;
        const insertAt = Math.max(0, Math.min(toast.index, next.length));
        next.splice(insertAt, 0, toast.key);
      }
      return next;
    });
    setRemovedToasts([]);
  };
  const dismissToast = (id: number) => {
    setRemovedToasts((prev) => prev.filter((t) => t.id !== id));
  };
  // Task #868 — legger til en widget på slutten av draft. Begrenset til
  // widgets som rollen har tilgang til (allowedKeys) og ikke allerede er
  // aktivert.
  const addWidget = (key: AdminHomeWidgetKey) => {
    setDraft((prev) => (prev.includes(key) ? prev : [...prev, key]));
    setAddOpen(false);
    // Task #918 — hvis denne widgeten nylig ble fjernet, lukk tilhørende
    // undo-toast siden brukeren har lagt den til igjen manuelt.
    setRemovedToasts((prev) => prev.filter((t) => t.key !== key));
  };

  // Tilgjengelige widgets for rollen som ikke allerede ligger i draft.
  const availableToAdd = useMemo(() => {
    const inDraft = new Set(draft);
    return widgetsForRole(role).filter((w) => !inDraft.has(w.key));
  }, [role, draft]);

  const onDndDragStart = (e: DragStartEvent) => {
    setDragKey(e.active.id as AdminHomeWidgetKey);
    setOverKey(null);
  };
  const onDndDragOver = (e: DragOverEvent) => {
    const activeId = e.active.id as AdminHomeWidgetKey;
    const rawOverId = e.over?.id;
    if (rawOverId == null) return;
    // Task #1404 — søppelkasse-sonen er ikke en widget, så unngå å markere
    // den som overKey (brukes til outline-highlight) og hopp over live-
    // reorder. Selve fjerningen håndteres i onDndDragEnd.
    if (rawOverId === TRASH_DROPPABLE_ID) return;
    const overId = rawOverId as AdminHomeWidgetKey;
    if (overKey !== overId) setOverKey(overId);
    if (activeId === overId) return;
    // Live preview: omrokker draft kontinuerlig mens brukeren drar over en
    // annen tile, slik at den nye rekkefølgen ses umiddelbart (parity med
    // den tidligere HTML5-implementasjonen).
    setDraft((prev) => {
      const fromIdx = prev.indexOf(activeId);
      const toIdx = prev.indexOf(overId);
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
      return arrayMove(prev, fromIdx, toIdx);
    });
  };
  const onDndDragEnd = (e: DragEndEvent) => {
    // Task #1404 — slipp på søppelkasse-sonen fjerner widgeten fra draft
    // (samme effekt som ✕-knappen, inkl. undo-toast).
    // Task #1648 — Hvis brukeren har bekreftelse slått på (default), åpne
    // en bekreftelses-modal i stedet for å fjerne umiddelbart. Modalen
    // håndterer Enter (bekreft) og Esc (avbryt). Innstillingen kan slås
    // av/på fra Hjemskjerm-oppsett.
    if (e.over?.id === TRASH_DROPPABLE_ID) {
      const activeId = e.active.id as AdminHomeWidgetKey;
      if (confirmTrashRemoval) {
        setPendingTrashKey(activeId);
      } else {
        removeWidget(activeId);
      }
    }
    setDragKey(null);
    setOverKey(null);
    setEndDropOver(false);
  };
  const confirmPendingTrashRemoval = () => {
    if (!pendingTrashKey) return;
    removeWidget(pendingTrashKey);
    setPendingTrashKey(null);
  };
  const cancelPendingTrashRemoval = () => {
    setPendingTrashKey(null);
  };
  const onDndDragCancel = () => {
    setDragKey(null);
    setOverKey(null);
    setAddDragKey(null);
    setEndDropOver(false);
  };

  // Task #916 — HTML5-native drag-and-drop layer for å la brukeren dra
  // widgets fra «+ Legg til»-popoveren rett inn på en posisjon i grid-en.
  // Dette lever side-om-side med @dnd-kit-baserts omsortering (Task #870):
  // dnd-kit lytter på pointer/keyboard/touch via egne sensorer, mens denne
  // layeren bruker HTML5 drag-events (`draggable`-attributtet på popover-
  // radene + drop-targets på tilene og end-sonen). Aktiveres bare når
  // `addDragKey` er satt — ellers ignorerer drop-targetsene events så
  // dnd-kit's egen flyt forblir uberørt.
  const onAddDragStart = (key: AdminHomeWidgetKey) => (e: React.DragEvent) => {
    setAddDragKey(key);
    e.dataTransfer.effectAllowed = "copy";
    try { e.dataTransfer.setData("text/plain", key); } catch { /* noop */ }
  };
  const onAddDragEnd = () => {
    setAddDragKey(null);
    setEndDropOver(false);
    setOverKey(null);
  };
  const onTileNativeDragOver = (overKeyArg: AdminHomeWidgetKey) => (e: React.DragEvent) => {
    if (!addDragKey) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (overKey !== overKeyArg) setOverKey(overKeyArg);
  };
  const onTileNativeDrop = (overKeyArg: AdminHomeWidgetKey | null) => (e: React.DragEvent) => {
    if (!addDragKey) return;
    e.preventDefault();
    const key = addDragKey;
    setDraft((prev) => {
      if (prev.includes(key)) return prev;
      if (overKeyArg == null) return [...prev, key];
      const idx = prev.indexOf(overKeyArg);
      if (idx === -1) return [...prev, key];
      const next = [...prev];
      next.splice(idx, 0, key);
      return next;
    });
    setAddDragKey(null);
    setAddOpen(false);
    setOverKey(null);
    setEndDropOver(false);
  };
  const onEndDragOver = (e: React.DragEvent) => {
    if (!addDragKey) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!endDropOver) setEndDropOver(true);
  };
  const onEndDragLeave = () => {
    if (endDropOver) setEndDropOver(false);
  };

  const nav = useMemo(() => matrixcoreNav("start"), []);
  const layoutSource = layoutQ.data?.source ?? (layoutQ.data?.isDefault ? "default" : "role");
  const hasPersonal = !!layoutQ.data?.hasPersonal;
  // Task #869 — Subtitle reflekterer hvilken kilde layouten kommer fra:
  //   personal → din egen overstyring, role → rolle-default, default → katalog-default.
  const subtitle = editMode
    ? scope === "role"
      ? `Redigeringsmodus — endrer rolle-default for ${user?.roleLabel ?? role}`
      : "Redigeringsmodus — endrer din personlige hjemskjerm"
    : layoutSource === "personal"
      ? `Personlig hjemskjerm — kun for deg`
      : layoutSource === "role"
        ? `Hjemskjerm — rolle-default for ${user?.roleLabel ?? role}`
        : `Hjemskjerm — standard oppsett for ${user?.roleLabel ?? role}`;

  const saveLabel = scope === "role" ? "Lagre for rolle" : "Lagre personlig";
  const headerActions = canEdit ? (
    editMode ? (
      <div className="flex items-center gap-2">
        {/* Task #869 — admin/superadmin kan veksle scope ved lagring. */}
        {canEditRoleDefault && (
          <div
            className="flex items-center rounded border border-slate-300 bg-white text-[11px] font-mono overflow-hidden"
            data-testid="scope-toggle"
            role="group"
            aria-label="Scope for lagring"
          >
            <button
              type="button"
              onClick={() => setScope("personal")}
              className={`px-2.5 py-1.5 ${scope === "personal" ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-50"}`}
              data-testid="btn-scope-personal"
              aria-pressed={scope === "personal"}
            >
              Personlig
            </button>
            <button
              type="button"
              onClick={() => setScope("role")}
              className={`px-2.5 py-1.5 border-l border-slate-300 ${scope === "role" ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-50"}`}
              data-testid="btn-scope-role"
              aria-pressed={scope === "role"}
            >
              Rolle-default
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={cancelEdit}
          disabled={saveMut.isPending}
          className="text-[11px] font-mono px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
          data-testid="btn-edit-cancel"
        >
          {"Avbryt"}
        </button>
        <button
          type="button"
          onClick={() => saveMut.mutate()}
          disabled={!dirty || saveMut.isPending}
          className={`text-[11px] font-mono px-3 py-1.5 rounded ${dirty && !saveMut.isPending ? "bg-emerald-600 text-white hover:bg-emerald-700" : "bg-slate-100 text-slate-400 cursor-not-allowed"}`}
          data-testid="btn-edit-save"
        >
          {saveMut.isPending ? "Lagrer…" : saveLabel}
        </button>
        <Link
          href="/admin/matrixcore/hjemskjerm-oppsett"
          className="text-[11px] font-mono px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
          data-testid="link-hjemskjerm-oppsett"
        >
          ◫ Avansert
        </Link>
      </div>
    ) : (
      <div className="flex items-center gap-2">
        {/* Task #869 — Når brukeren har en personlig overstyring, kan de
            tilbakestille for å falle tilbake til rolle-defaulten. */}
        {hasPersonal && (
          <button
            type="button"
            onClick={() => {
              if (window.confirm("Tilbakestille personlig hjemskjerm? Du vil få rolle-standarden tilbake.")) {
                resetPersonalMut.mutate();
              }
            }}
            disabled={resetPersonalMut.isPending}
            className="text-[11px] font-mono px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
            data-testid="btn-reset-personal"
            title={"Slett din personlige overstyring og bruk rolle-standarden"}
          >
            ⟲ Bruk rolle-standard
          </button>
        )}
        <button
          type="button"
          onClick={enterEdit}
          className="text-[11px] font-mono px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
          data-testid="btn-edit-enter"
        >
          {"✎ Rediger layout"}
        </button>
        <Link
          href="/admin/matrixcore/hjemskjerm-oppsett"
          className="text-[11px] font-mono px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
          data-testid="link-hjemskjerm-oppsett"
        >
          ◫ Tilpass hjemskjerm
        </Link>
      </div>
    )
  ) : null;

  const renderList = editMode ? draft : widgets;

  return (
    <NerveShell
      brand="matrixCORE"
      productName="MatrixCore"
      pageCrumbs={["MatrixCore", "Hjemskjerm"]}
      pageTitle={`Hei ${user?.name ?? ""}`.trim() || "Hjemskjerm"}
      pageSubtitle={subtitle}
      nav={nav}
      accent={accent}
      activeHub="matrixcore"
      headerActions={headerActions}
    >
      <div className="px-6 py-6" data-testid="hjemskjerm-router">
        {editMode && (
          <div
            className="mb-4 rounded border border-cyan-300 bg-cyan-50 px-3 py-2 text-[12px] text-cyan-800"
            data-testid="banner-edit-mode"
          >
            <div className="flex items-center justify-between gap-3">
              <span>
                <span className="font-mono mr-2">⋮⋮</span>
                {t("hjemskjermRouter.draWidgets", { saveContext: scope === "role" ? "som rolle-default for alle med samme rolle" : "som din personlige hjemskjerm" })}
              </span>
              <div className="flex items-center gap-2">
                {dirty && (
                  <span className="font-mono text-amber-700" data-testid="status-edit-dirty">Ulagrede endringer</span>
                )}
                <div className="relative">
                  <button
                    ref={addButtonRef}
                    type="button"
                    onClick={() => setAddOpen((v) => !v)}
                    disabled={availableToAdd.length === 0}
                    className={`text-[11px] font-mono px-2.5 py-1 rounded border ${availableToAdd.length === 0 ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed" : "border-cyan-400 bg-white text-cyan-800 hover:bg-cyan-100"}`}
                    data-testid="btn-add-widget-open"
                    aria-expanded={addOpen}
                  >
                    + Legg til widget{availableToAdd.length > 0 ? ` (${availableToAdd.length})` : ""}
                  </button>
                  {addOpen && availableToAdd.length > 0 && (
                    <div
                      ref={addPopoverRef}
                      className="absolute right-0 mt-1 w-80 max-h-80 overflow-auto rounded border border-slate-200 bg-white shadow-lg z-20"
                      data-testid="popover-add-widget"
                    >
                      <ul className="divide-y divide-slate-100">
                        {availableToAdd.map((meta) => (
                          <li
                            key={meta.key}
                            data-testid={`row-add-${meta.key}`}
                            draggable
                            onDragStart={onAddDragStart(meta.key)}
                            onDragEnd={onAddDragEnd}
                            className={addDragKey === meta.key ? "opacity-60" : ""}
                          >
                            <button
                              type="button"
                              onClick={() => addWidget(meta.key)}
                              className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-start gap-2 cursor-grab active:cursor-grabbing"
                              data-testid={`btn-add-widget-${meta.key}`}
                              title={"Klikk for å legge til på slutten, eller dra inn på ønsket posisjon"}
                            >
                              <span className="text-[11px] font-mono text-cyan-700 mt-0.5">⋮⋮</span>
                              <span className="flex-1 min-w-0">
                                <span className="block text-[12px] font-medium text-slate-800 truncate">{meta.label}</span>
                                <span className="block text-[10px] text-slate-500 truncate">{meta.description}</span>
                              </span>
                              <StatusPill tone="info">{meta.category}</StatusPill>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
        {saveMut.isError && (
          <div className="mb-4 text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-3 py-2" data-testid="error-edit-save">
            Kunne ikke lagre: {(saveMut.error as Error).message}
          </div>
        )}
        {renderList.length === 0 ? (
          <Card title="Ingen widgets aktivert" subtitle="Rollen din har ingen aktive hjemskjerm-widgets">
            <div className="text-[12px] text-slate-500">
              {"Be en admin om å konfigurere hjemskjermen for rollen"}{" "}
              <span className="font-mono">{role}</span> via <Link className="text-cyan-700 hover:underline" href="/admin/matrixcore/hjemskjerm-oppsett">Hjemskjerm-oppsett</Link>.
            </div>
          </Card>
        ) : editMode ? (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={onDndDragStart}
            onDragOver={onDndDragOver}
            onDragEnd={onDndDragEnd}
            onDragCancel={onDndDragCancel}
          >
            <SortableContext items={renderList} strategy={rectSortingStrategy}>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4" data-testid="grid-widgets">
                {renderList.map((key) => {
                  const Renderer = WIDGET_RENDERERS[key];
                  const meta = metaByKey.get(key);
                  if (!Renderer) return null;
                  return (
                    <SortableWidgetTile
                      key={key}
                      widgetKey={key}
                      meta={meta}
                      span={widgetSpan(meta)}
                      isOver={overKey === key && dragKey !== key}
                      onRemove={() => removeWidget(key)}
                      onNativeDragOver={addDragKey ? onTileNativeDragOver(key) : undefined}
                      onNativeDrop={addDragKey ? onTileNativeDrop(key) : undefined}
                      isAddDropTarget={!!addDragKey && overKey === key}
                    >
                      <Renderer />
                    </SortableWidgetTile>
                  );
                })}
                {addDragKey && (
                  <div
                    className="col-span-1 md:col-span-2 xl:col-span-3"
                    onDragOver={onEndDragOver}
                    onDragLeave={onEndDragLeave}
                    onDrop={onTileNativeDrop(null)}
                    data-testid="dropzone-add-end"
                  >
                    <div
                      className={`rounded border-2 border-dashed px-4 py-6 text-center text-[12px] font-mono ${endDropOver ? "border-cyan-500 bg-cyan-50 text-cyan-800" : "border-slate-300 text-slate-500"}`}
                    >
                      {"Slipp her for å legge til på slutten"}
                    </div>
                  </div>
                )}
              </div>
            </SortableContext>
            {/* Task #1367 — DragOverlay viser en lett miniatyr av widgeten
                som flyttes (label + ramme) slik at brukeren ser hva som
                dras, spesielt på touch der fingeren dekker selve tile-en.
                Rendret i en portal av @dnd-kit, så den følger pekeren uten
                å påvirke grid-layouten. */}
            <DragOverlay dropAnimation={DRAG_OVERLAY_DROP_ANIMATION}>
              {dragKey ? (
                <DragOverlayPreview meta={metaByKey.get(dragKey)} widgetKey={dragKey} />
              ) : null}
            </DragOverlay>
            {/* Task #1404 — søppelkasse-drop-sone vises kun mens en widget
                dras i edit-modus. Kun for tile-omsortering (dragKey), ikke
                for innsetting fra «+ Legg til»-popoveren (addDragKey). */}
            <TrashDropZone
              visible={!!dragKey && !addDragKey}
              label={dragKey ? metaByKey.get(dragKey)?.label ?? dragKey : ""}
            />
          </DndContext>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4" data-testid="grid-widgets">
            {renderList.map((key) => {
              const Renderer = WIDGET_RENDERERS[key];
              const meta = metaByKey.get(key);
              if (!Renderer) return null;
              return (
                <div key={key} className={widgetSpan(meta)} data-testid={`widget-${key}`}>
                  <Renderer />
                </div>
              );
            })}
          </div>
        )}
        {editMode && removedToasts.length > 0 && (
          <div
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2 pointer-events-none"
            data-testid="stack-undo-toasts"
          >
            {removedToasts.length > 1 && (
              <div
                className="pointer-events-auto flex items-center gap-3 rounded-md bg-slate-950 text-white text-[12px] px-3 py-2 shadow-lg border border-cyan-700"
                data-testid="bar-undo-all-removed"
                role="status"
              >
                <span>
                  <span className="font-medium">{removedToasts.length}</span> widgets fjernet
                </span>
                <button
                  type="button"
                  onClick={undoAllRemovedWidgets}
                  className="font-mono text-cyan-300 hover:text-cyan-200 underline-offset-2 hover:underline"
                  data-testid="btn-undo-all-removed"
                >
                  Angre alle
                </button>
              </div>
            )}
            {removedToasts.map((toast) => (
              <div
                key={toast.id}
                className="pointer-events-auto flex items-center gap-3 rounded-md bg-slate-900 text-white text-[12px] px-3 py-2 shadow-lg border border-slate-700"
                data-testid={`toast-removed-${toast.key}`}
                role="status"
              >
                <span className="font-mono text-slate-300">✕</span>
                <span>
                  <span className="font-medium">{toast.label}</span> fjernet
                </span>
                <button
                  type="button"
                  onClick={() => undoRemoveWidget(toast)}
                  className="font-mono text-cyan-300 hover:text-cyan-200 underline-offset-2 hover:underline"
                  data-testid={`btn-undo-remove-${toast.key}`}
                >
                  Angre
                </button>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  className="text-slate-400 hover:text-white text-[14px] leading-none"
                  aria-label="Lukk"
                  data-testid={`btn-dismiss-toast-${toast.key}`}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        {pendingTrashKey && (() => {
          const meta = metaByKey.get(pendingTrashKey);
          const label = meta?.label ?? pendingTrashKey;
          return (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="dialog-trash-title"
              data-testid="dialog-confirm-trash-removal"
              onClick={(e) => {
                if (e.target === e.currentTarget) cancelPendingTrashRemoval();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  confirmPendingTrashRemoval();
                }
              }}
            >
              <div className="rounded-lg bg-white shadow-xl border border-slate-200 max-w-sm w-full p-5">
                <div
                  id="dialog-trash-title"
                  className="text-[14px] font-semibold text-slate-900 mb-1"
                  data-testid="text-confirm-trash-title"
                >
                  Fjern «{label}»?
                </div>
                <div className="text-[12px] text-slate-600 mb-4">
                  Widgeten tas ut av draften. Du kan angre i 5 sekunder etter
                  at du har bekreftet, eller justere bekreftelsen i
                  Hjemskjerm-oppsett.
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={cancelPendingTrashRemoval}
                    className="text-[12px] font-mono px-3 py-1.5 rounded border border-slate-200 text-slate-700 hover:bg-slate-50"
                    data-testid="btn-cancel-trash-removal"
                  >
                    {"Avbryt"}
                  </button>
                  <button
                    ref={trashConfirmButtonRef}
                    type="button"
                    onClick={confirmPendingTrashRemoval}
                    className="text-[12px] font-mono px-3 py-1.5 rounded bg-rose-600 text-white hover:bg-rose-700"
                    data-testid="btn-confirm-trash-removal"
                  >
                    Fjern widget
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </NerveShell>
  );
}
