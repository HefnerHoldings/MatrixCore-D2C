import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { SakDetaljDrawerOverlay, SakRecord } from "./SakDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import { useCommunicationLog, useCommunicationLogStats, fetchJson, formatRelative, type CommunicationLogRow } from "@/hooks/useAdminApi";

interface InboxSlaItem {
  logId: string;
  type: string;
  sla: null | {
    category: string;
    firstResponseMinutes: number;
    resolutionMinutes: number;
    ageMinutes: number;
    firstResponseRemainingMinutes: number;
    resolutionRemainingMinutes: number;
    firstResponseBreached: boolean;
    resolutionBreached: boolean;
    escalateOnBreach: boolean;
  };
}

function formatSlaMinutes(min: number): string {
  const abs = Math.abs(min);
  if (abs < 60) return `${abs} min`;
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m === 0 ? `${h}t` : `${h}t ${m}m`;
}

function SlaPill({ sla }: { sla: NonNullable<InboxSlaItem["sla"]> }) {
  const { t } = useTranslation();
  // Vi viser den SLAen som er nærmest brudd / mest kritisk. Løsnings-SLA
  // brutt = rød. Første-svar brutt = oransje. Mindre enn 25 % igjen = gul.
  let tone: "crit" | "warn" | "info" | "neutral" = "neutral";
  let label = "";
  let testIdSuffix = "ok";
  if (sla.resolutionBreached) {
    tone = "crit";
    label = t("customers.serviceInbox.slaResolutionBreach", { time: formatSlaMinutes(-sla.resolutionRemainingMinutes) });
    testIdSuffix = "resolution-breach";
  } else if (sla.firstResponseBreached) {
    tone = "crit";
    label = t("customers.serviceInbox.slaFirstResponseBreach", { time: formatSlaMinutes(-sla.firstResponseRemainingMinutes) });
    testIdSuffix = "first-breach";
  } else {
    const remaining = Math.min(sla.firstResponseRemainingMinutes, sla.resolutionRemainingMinutes);
    const total = Math.min(sla.firstResponseMinutes, sla.resolutionMinutes);
    const ratio = remaining / total;
    if (ratio < 0.25) tone = "warn";
    else tone = "info";
    label = t("customers.serviceInbox.slaRemaining", { time: formatSlaMinutes(remaining) });
    testIdSuffix = "ok";
  }
  return (
    <span data-testid={`sla-pill-${sla.category}-${testIdSuffix}`}>
      <StatusPill tone={tone}>{label}</StatusPill>
    </span>
  );
}

const accent = ACCENTS.blue;
const nav = nettbutikkNav("innboks");

type Channel = "Chat" | "E-post" | "Instagram" | "Facebook" | "Telefon" | "SMS" | "WhatsApp";
type Priority = t("kundeserviceInnboks:hoey") | "Middels" | "Lav";

const channelIcon: Record<Channel, string> = {
  "Chat":      "◐",
  "E-post":    "✉",
  "Instagram": "◉",
  "Facebook":  "◈",
  "Telefon":   "◔",
  "SMS":       "◇",
  "WhatsApp":  "◐",
};

function mapChannel(raw: string): Channel {
  const k = raw.toLowerCase();
  if (k.includes("email") || k.includes("post")) return "E-post";
  if (k.includes("sms")) return "SMS";
  if (k.includes("whats")) return "WhatsApp";
  if (k.includes("chat")) return "Chat";
  if (k.includes("instagram")) return "Instagram";
  if (k.includes("facebook")) return "Facebook";
  if (k.includes("phone") || k.includes("telefon")) return "Telefon";
  return "E-post";
}

function priorityFromLog(log: CommunicationLogRow): Priority {
  if (log.status === "failed" || log.errorMessage) return t("kundeserviceInnboks:hoey");
  if (log.type === "order_confirmation" || log.type === "shipping") return "Middels";
  return "Lav";
}

const tagChip: Record<string, string> = {
  "order_confirmation": "bg-cyan-50 text-cyan-700",
  "shipping":           "bg-amber-50 text-amber-700",
  "marketing":          "bg-blue-50 text-blue-700",
  "transactional":      "bg-emerald-50 text-emerald-700",
  "review_request":     "bg-violet-50 text-violet-700",
  "_default":           "bg-slate-100 text-slate-600",
};

const prioTone: Record<Priority, "crit" | "warn" | "info" | "neutral"> = {
  t("kundeserviceInnboks:hoey"):     "crit",
  "Middels": "warn",
  "Lav":     "info",
};

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function recipientName(log: CommunicationLogRow): string {
  return log.recipientName?.trim() || log.recipientAddress || "—";
}

function recipientInitials(log: CommunicationLogRow): string {
  const n = (log.recipientName || "").trim();
  if (n) {
    const parts = n.split(/\s+/);
    return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "??";
  }
  return (log.recipientAddress || "??").slice(0, 2).toUpperCase();
}

function logToSak(log: CommunicationLogRow): SakRecord {
  return {
    id: log.id,
    navn: recipientName(log),
    initialer: recipientInitials(log),
    kanal: mapChannel(log.channel) as SakRecord["kanal"],
    preview: log.subject || `[${log.type}]`,
    tag: log.type,
    ventet: formatRelative(log.createdAt),
    prioritet: priorityFromLog(log),
    tildelt: "—",
  };
}

const STATUS_FILTER_VALUES: { key: string; value: string | undefined }[] = [
  { key: "statusAll", value: undefined },
  { key: "statusSent", value: "sent" },
  { key: "statusFailed", value: "failed" },
  { key: "statusDelivered", value: "delivered" },
];

export default function KundeserviceInnboks() {
  const { t } = useTranslation();
  const priorityLabel = (p: Priority): string =>
    p === t("kundeserviceInnboks:hoey") ? t("customers.serviceInbox.priorityHigh") :
    p === "Middels" ? t("customers.serviceInbox.priorityMedium") :
    t("customers.serviceInbox.priorityLow");
  const [statusFilter, setStatusFilter] = useState<string | undefined>(undefined);
  const [channelFilter, setChannelFilter] = useState<string | undefined>(undefined);

  const logsQ = useCommunicationLog({ status: statusFilter, channel: channelFilter, limit: 50 });
  const statsQ = useCommunicationLogStats();
  // SLA-statusen oppdaterer seg hvert minutt så countdown-pillerne i lista
  // ikke "fryser". Live-tikker er bevisst ikke gjort i UI fordi serveren
  // er den autoritative klokken (kategori-SLA + alder-på-sak).
  const slaStatusQ = useQuery<{ items: InboxSlaItem[]; configured: number }>({
    queryKey: ["/api/admin/inbox/sla-status"],
    queryFn: () => fetchJson("/api/admin/inbox/sla-status"),
    refetchInterval: 60_000,
  });

  const logs = logsQ.data?.logs || [];
  const stats = statsQ.data;
  const slaByLogId = useMemo(() => {
    const m = new Map<string, InboxSlaItem>();
    for (const it of slaStatusQ.data?.items || []) m.set(it.logId, it);
    return m;
  }, [slaStatusQ.data]);
  const slaConfigured = (slaStatusQ.data?.configured ?? 0) > 0;
  const slaBreachCount = useMemo(() => {
    return (slaStatusQ.data?.items || []).filter((i) => i.sla?.firstResponseBreached || i.sla?.resolutionBreached).length;
  }, [slaStatusQ.data]);

  const channelCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const log of logs) {
      const ch = log.channel.toLowerCase();
      counts.set(ch, (counts.get(ch) || 0) + 1);
    }
    return counts;
  }, [logs]);

  const failedLogs = useMemo(() => logs.filter((l) => l.status === "failed"), [logs]);

  const resolveSak = useCallback((id: string): SakRecord | null => {
    const log = logs.find((l) => l.id === id);
    return log ? logToSak(log) : null;
  }, [logs]);
  const [valgtSak, setValgtSak] = useOverlayParam<SakRecord>("sak", resolveSak);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={[t("customers.serviceInbox.crumbHub"), t("customers.serviceInbox.crumbInbox")]}
      pageTitle={t("customers.serviceInbox.pageTitle")}
      pageSubtitle={t("customers.serviceInbox.pageSubtitle")}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksporter">{t("customers.serviceInbox.btnExport")}</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-sak">{t("customers.serviceInbox.btnNewCase")}</button>
        </>
      }
    >
      <StateNote tone="warn" testId="state-disclaimer-innboks">
        {t("customers.serviceInbox.disclaimer")}
      </StateNote>

      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">{t("customers.serviceInbox.logTitle")}</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {stats ? t("customers.serviceInbox.statsLine", { sent: stats.totalSent, failed: stats.totalFailed, rate: stats.failureRate.toFixed(1), last24: stats.last24h }) : t("customers.serviceInbox.statsLoading")}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label={t("customers.serviceInbox.kpi.sentTotal")}   value={stats ? String(stats.totalSent) : "—"} sub={t("customers.serviceInbox.kpi.sentSub")}      delta={stats ? t("customers.serviceInbox.kpi.sentDelta", { count: stats.last7d }) : "—"} deltaTone="up"   icon="✉" />
        <KpiCard accent={accent} label={t("customers.serviceInbox.kpi.failed")}         value={stats ? String(stats.totalFailed) : "—"} sub={stats ? t("customers.serviceInbox.kpi.failedSub", { rate: stats.failureRate.toFixed(1) }) : "—"} delta={failedLogs.length > 0 ? t("customers.serviceInbox.kpi.failedDeltaCheck") : t("customers.serviceInbox.kpi.failedDeltaOk")} deltaTone={stats && stats.failureRate > 5 ? "down" : "up"} icon="!" />
        <KpiCard accent={accent} label={t("customers.serviceInbox.kpi.last24")}      value={stats ? String(stats.last24h) : "—"} sub={t("customers.serviceInbox.kpi.last24Sub")}        delta={stats && stats.last24h > 0 ? t("customers.serviceInbox.kpi.last24DeltaActive") : t("customers.serviceInbox.kpi.last24DeltaNone")} deltaTone="neutral" icon="◔" />
        <KpiCard accent={accent} label={t("customers.serviceInbox.kpi.last7d")}       value={stats ? String(stats.last7d) : "—"} sub={t("customers.serviceInbox.kpi.last7dSub")}      delta={stats ? t("customers.serviceInbox.kpi.last7dDelta", { count: Math.round(stats.last7d / 7) }) : "—"} deltaTone="up" icon="✓" />
      </div>

      <AiInsightRow
        items={[
          { tone: stats && stats.failureRate > 5 ? "kritisk" : "advarsel", label: t("customers.serviceInbox.ai.deliveryLabel"),
            text: stats ? t("customers.serviceInbox.ai.deliveryText", { failed: stats.totalFailed, rate: stats.failureRate.toFixed(1) }) : t("customers.serviceInbox.ai.deliveryFetching"),
            sub: statsQ.isError ? t("customers.serviceInbox.ai.deliveryError", { message: (statsQ.error as Error).message }) : t("customers.serviceInbox.ai.deliverySub"),
            {t("kundeserviceInnboks:onClickGotoRapportTestidAi")}
          { tone: "mulighet", label: t("customers.serviceInbox.ai.volumeLabel"),
            text: stats ? t("customers.serviceInbox.ai.volumeText", { count: stats.last7d }) : t("customers.serviceInbox.ai.volumeFetching"),
            sub: t("customers.serviceInbox.ai.volumeSub"),
            {t("kundeserviceInnboks:onClickGotoRapportTestidAi2")}
          { tone: failedLogs.length > 0 ? "advarsel" : "advarsel", label: t("customers.serviceInbox.ai.casesLabel"),
            text: t("customers.serviceInbox.ai.casesText", { count: logs.length }),
            sub: t("customers.serviceInbox.ai.casesSub"),
            onClick: goto("kunder"), testId: "ai-innboks-2" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title={t("customers.serviceInbox.filterTitle")} subtitle={t("customers.serviceInbox.filterSubtitle")} className="col-span-3">
          <div className="space-y-5 text-sm">
            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">{t("customers.serviceInbox.channelLabel")}</div>
              <ul className="space-y-1">
                <li>
                  <button
                    onClick={() => setChannelFilter(undefined)}
                    className={`w-full flex items-center justify-between px-2 py-1.5 rounded-md text-[12px] ${!channelFilter ? `${accent.soft} ${accent.text}` : "text-slate-600 hover:bg-slate-50"}`}
                    data-testid="filter-kanal-alle"
                  >
                    <span>{t("customers.serviceInbox.channelAll")}</span>
                    <span className="tabular-nums text-slate-400">{logs.length}</span>
                  </button>
                </li>
                {Array.from(channelCounts.entries()).map(([ch, n]) => (
                  <li key={ch}>
                    <button
                      onClick={() => setChannelFilter(ch)}
                      className={`w-full flex items-center justify-between px-2 py-1.5 rounded-md text-[12px] ${channelFilter === ch ? `${accent.soft} ${accent.text}` : "text-slate-600 hover:bg-slate-50"}`}
                      data-testid={`filter-kanal-${ch}`}
                    >
                      <span className="capitalize">{ch}</span>
                      <span className="tabular-nums text-slate-400">{n}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">{t("customers.serviceInbox.statusLabel")}</div>
              <div className="flex flex-wrap gap-1.5">
                {STATUS_FILTER_VALUES.map((s) => (
                  <button
                    key={s.key}
                    onClick={() => setStatusFilter(s.value)}
                    className={`text-[11px] px-2 py-1 rounded-full border ${statusFilter === s.value ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                    data-testid={`filter-status-${s.key}`}
                  >
                    {t(`customers.serviceInbox.${s.key}`)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Card>

        <Card title={t("customers.serviceInbox.logListTitle")} subtitle={t("customers.serviceInbox.logListSubtitle", { count: logs.length })} className="col-span-9">
          {logsQ.isLoading && <StateNote testId="state-logs-loading">{t("customers.serviceInbox.logsLoading")}</StateNote>}
          {logsQ.isError && <StateNote testId="state-logs-error" tone="warn">{t("customers.serviceInbox.logsErrorPrefix")} {(logsQ.error as Error).message}</StateNote>}
          {logsQ.isSuccess && logs.length === 0 && <StateNote testId="state-logs-empty">{t("customers.serviceInbox.logsEmpty")}</StateNote>}
          {logs.length > 0 && (
            <ul className="divide-y divide-slate-100 -mx-1">
              {logs.slice(0, 30).map((log) => {
                const sak = logToSak(log);
                const tagCls = tagChip[log.type] || tagChip._default;
                const activate = () => setValgtSak(sak, log.id);
                return (
                  <li key={log.id}>
                    <button
                      type="button"
                      onClick={activate}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); } }}
                      className="w-full text-left px-3 py-3 rounded-md flex items-start gap-3 hover:bg-slate-50 focus:outline-none focus:bg-slate-100"
                      aria-label={t("customers.serviceInbox.openMessageAria", { name: sak.navn })}
                      data-testid={`sak-${log.id}`}
                    >
                      <div className={`w-8 h-8 rounded-full ${accent.bg} text-white text-[11px] grid place-items-center font-semibold shrink-0`}>{sak.initialer}</div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-800 text-[13px] truncate">{sak.navn}</span>
                          <span className={`w-4 h-4 grid place-items-center rounded text-[10px] ${accent.soft} ${accent.text}`} aria-label={sak.kanal}>{channelIcon[sak.kanal as Channel] ?? "✉"}</span>
                          <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${tagCls}`}>{log.type}</span>
                          <span className="text-[10px] font-semibold tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 uppercase">{log.status}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">{sak.preview}</div>
                        {log.errorMessage && <div className="text-[11px] text-rose-600 mt-0.5 truncate">! {log.errorMessage}</div>}
                        <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                          <StatusPill tone={prioTone[sak.prioritet]}>{priorityLabel(sak.prioritet)}</StatusPill>
                          {(() => {
                            const slaItem = slaByLogId.get(log.id);
                            if (slaItem?.sla) return <SlaPill sla={slaItem.sla} />;
                            return null;
                          })()}
                          <span className="text-[10px] text-slate-400">{sak.ventet}</span>
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card title={t("customers.serviceInbox.backendStatusTitle")} subtitle={t("customers.serviceInbox.backendStatusSubtitle")} className="col-span-12">
        <ul className="grid grid-cols-3 gap-4 text-[12px] text-slate-600">
          <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>{t("customers.serviceInbox.backendCommLog")}</span><span className="text-emerald-600 font-semibold">{t("customers.serviceInbox.statusOk")}</span></li>
          <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>{t("customers.serviceInbox.backendCaseModule")}</span><span className="text-rose-600 font-semibold">{t("customers.serviceInbox.statusMissing")}</span></li>
          <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>{t("customers.serviceInbox.backendAiDraft")}</span><span className="text-rose-600 font-semibold">{t("customers.serviceInbox.statusMissing")}</span></li>
        </ul>
      </Card>
    </NerveShell>
    {valgtSak && <SakDetaljDrawerOverlay record={valgtSak} onClose={() => setValgtSak(null)} />}
    </>
  );
}
