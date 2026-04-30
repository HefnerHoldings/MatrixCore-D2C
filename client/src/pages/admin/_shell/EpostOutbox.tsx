// Task #395 — E-post-utboks (Markedsføring → Utboks).
// KPI-rad + filter + tabell over communication_logs (kanal=email) med
// row-actions (retry/se), bulk-retry og live-stats fra
// /api/admin/email-outbox/stats. Sidebar-badge oppdateres via
// /api/admin/sidebar-counts (utboks = failed siste 24t).

import { useMemo, useState } from "react";
import { NerveShell, KpiCard, Card, StatusPill, ACCENTS, markedNav } from "./_shell";
import {
  useCommunicationLog,
  useEmailOutboxStats,
  useRetryCommunicationLog,
  useBulkRetryEmailOutbox,
  useEmailEngagementByKind,
  type CommunicationLogRow,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.pink;

const STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "Alle statuser" },
  { value: "queued", label: "I kø" },
  { value: "sent", label: "Sendt" },
  { value: "bouncing", label: "Bouncer" },
  { value: "failed", label: "Feilet" },
];

const TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "Alle typer" },
  { value: "transactional", label: "Transaksjonell" },
  { value: "marketing", label: "Markedsføring" },
  { value: "newsletter", label: "Nyhetsbrev" },
  { value: "system", label: "System" },
];

const WINDOW_OPTIONS: Array<{ value: "1h" | "24h" | "7d" | "30d"; label: string }> = [
  { value: "1h", label: "Siste time" },
  { value: "24h", label: "Siste 24t" },
  { value: "7d", label: "Siste 7d" },
  { value: "30d", label: "Siste 30d" },
];

function statusTone(status: string): { tone: "ok" | "warn" | "crit" | "info" | "neutral"; label: string } {
  switch (status) {
    case "sent":     return { tone: "ok", label: "Sendt" };
    case "queued":   return { tone: "info", label: "I kø" };
    case "bouncing": return { tone: "warn", label: "Bouncer" };
    case "failed":   return { tone: "crit", label: "Feilet" };
    case "delivered":return { tone: "ok", label: "Levert" };
    case "complained": return { tone: "crit", label: "Klaget" };
    default:         return { tone: "neutral", label: status };
  }
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return iso;
  }
}

function fmtDuration(ms: number | null): string {
  if (ms == null) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${(ms / 60_000).toFixed(1)} min`;
}

export default function EpostOutbox() {
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [typeFilter, setTypeFilter] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [statsWindow, setStatsWindow] = useState<"1h" | "24h" | "7d" | "30d">("24h");
  const [bulkResult, setBulkResult] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const stats = useEmailOutboxStats(statsWindow);
  const engagement = useEmailEngagementByKind("30d");
  const list = useCommunicationLog({
    channel: "email",
    status: statusFilter || undefined,
    type: typeFilter || undefined,
    search: search.trim() || undefined,
    limit: 100,
  });
  const retry = useRetryCommunicationLog();
  const bulkRetry = useBulkRetryEmailOutbox();

  const rows: CommunicationLogRow[] = useMemo(() => list.data?.logs ?? [], [list.data]);
  const total = list.data?.total ?? 0;
  const isLoading = list.isLoading;
  const isError = list.isError;

  const onRetry = async (row: CommunicationLogRow) => {
    setRetryingId(row.id);
    try {
      await retry.mutateAsync({ id: row.id });
    } finally {
      setRetryingId(null);
    }
  };

  const onBulkRetry = async () => {
    setBulkResult(null);
    const target = (statusFilter === "bouncing" ? "bouncing" : "failed") as "failed" | "bouncing";
    const res = await bulkRetry.mutateAsync({ status: target, channel: "email", limit: 100 });
    setBulkResult(`${res.succeeded}/${res.attempted} sendt på nytt (${res.failed} feilet).`);
  };

  return (
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Utboks"]}
      pageTitle="E-post-utboks"
      pageSubtitle="Live kø, bouncer og feilede e-poster — med retry og bulk-retry"
      nav={markedNav("utboks")}
      accent={accent}
      headerActions={
        <>
          <select
            value={statsWindow}
            onChange={(e) => setStatsWindow(e.target.value as "1h" | "24h" | "7d" | "30d")}
            className="text-sm border border-slate-200 rounded-md px-2 py-1.5 bg-white"
            data-testid="select-stats-window"
          >
            {WINDOW_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <button
            onClick={onBulkRetry}
            disabled={bulkRetry.isPending}
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
            data-testid="btn-bulk-retry"
          >
            {bulkRetry.isPending ? "Sender …" : `↻ Bulk-retry ${statusFilter === "bouncing" ? "bouncer" : "feilede"}`}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-4 gap-4">
        <KpiCard
          accent={accent}
          label="I KØ"
          value={stats.isSuccess ? String(stats.data.queued) : stats.isError ? "—" : "…"}
          sub={`status=queued (${statsWindow})`}
          icon="◷"
          deltaTone="neutral"
          delta={stats.isError ? "feil" : "live"}
          testId="kpi-queued"
        />
        <KpiCard
          accent={accent}
          label="SENDT"
          value={stats.isSuccess ? String(stats.data.sent) : stats.isError ? "—" : "…"}
          sub={stats.isSuccess ? `snitt levering ${fmtDuration(stats.data.avgDeliveryMs)}` : "henter …"}
          icon="✓"
          deltaTone="up"
          delta={stats.isError ? "feil" : "ok"}
          testId="kpi-sent"
        />
        <KpiCard
          accent={accent}
          label="BOUNCER"
          value={stats.isSuccess ? String(stats.data.bouncing) : stats.isError ? "—" : "…"}
          sub={stats.isSuccess ? `bounce-rate ${(stats.data.bounceRate * 100).toFixed(1)}%` : "henter …"}
          icon="⚠"
          deltaTone={stats.isSuccess && stats.data.bouncing > 0 ? "down" : "neutral"}
          delta={stats.isError ? "feil" : "live"}
          testId="kpi-bouncing"
        />
        <KpiCard
          accent={accent}
          label="FEILET"
          value={stats.isSuccess ? String(stats.data.failed) : stats.isError ? "—" : "…"}
          sub="status=failed"
          icon="✕"
          deltaTone={stats.isSuccess && stats.data.failed > 0 ? "down" : "neutral"}
          delta={stats.isError ? "feil" : "live"}
          testId="kpi-failed"
        />
      </div>

      {bulkResult && (
        <div
          className="text-sm text-slate-700 border border-slate-200 bg-slate-50 rounded-md px-3 py-2"
          data-testid="text-bulk-result"
        >
          {bulkResult}
        </div>
      )}

      {/* Task #448 — engagement-rapport (åpne/klikk per template-kind) basert
          på email_events + email_outbox. Hentes fra Resend webhook. */}
      <Card
        title="Engasjement per mal — siste 30d"
        subtitle="Åpne- og klikkrate per template-kind (basert på Resend events)"
      >
        {engagement.isLoading ? (
          <div className="text-sm text-slate-500" data-testid="text-engagement-loading">Henter engasjements-data …</div>
        ) : engagement.isError ? (
          <div className="text-sm text-rose-600" data-testid="text-engagement-error">Klarte ikke hente engasjements-data</div>
        ) : (engagement.data?.rows.length ?? 0) === 0 ? (
          <div className="text-sm text-slate-500" data-testid="text-engagement-empty">
            Ingen engasjements-data ennå. Konfigurer Resend webhook for å aktivere åpne-/klikk-sporing.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="text-left py-1.5 pr-3">Mal</th>
                  <th className="text-right py-1.5 pr-3">Sendt</th>
                  <th className="text-right py-1.5 pr-3">Levert</th>
                  <th className="text-right py-1.5 pr-3">Åpnet</th>
                  <th className="text-right py-1.5 pr-3">Klikket</th>
                  <th className="text-right py-1.5 pr-3">Bouncer</th>
                  <th className="text-right py-1.5 pr-3">Åpne-rate</th>
                  <th className="text-right py-1.5">Klikk-rate</th>
                </tr>
              </thead>
              <tbody>
                {engagement.data!.rows.map((row) => (
                  <tr
                    key={row.kind}
                    className="border-t border-slate-100"
                    data-testid={`row-engagement-${row.kind}`}
                  >
                    <td className="py-1.5 pr-3 font-mono text-xs">{row.kind}</td>
                    <td className="py-1.5 pr-3 text-right">{row.sent}</td>
                    <td className="py-1.5 pr-3 text-right">{row.delivered}</td>
                    <td className="py-1.5 pr-3 text-right">{row.opened}</td>
                    <td className="py-1.5 pr-3 text-right">{row.clicked}</td>
                    <td className="py-1.5 pr-3 text-right">{row.bounced}</td>
                    <td className="py-1.5 pr-3 text-right">{row.openRate.toFixed(1)}%</td>
                    <td className="py-1.5 text-right">{row.clickRate.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="Utboks"
        subtitle={isLoading ? "Henter rader …" : `${rows.length} av ${total} rader`}
        action={
          <div className="flex gap-2 items-center">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Søk e-post / emne …"
              className="text-[12px] border border-slate-200 rounded-md px-2 py-1"
              data-testid="input-search"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-[12px] border border-slate-200 rounded-md px-2 py-1 bg-white"
              data-testid="select-status"
            >
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="text-[12px] border border-slate-200 rounded-md px-2 py-1 bg-white"
              data-testid="select-type"
            >
              {TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        }
      >
        {isError && (
          <div className="text-[12px] text-rose-600 py-12 text-center" data-testid="text-outbox-error">
            Kunne ikke hente utboks-rader.
          </div>
        )}
        {isLoading && (
          <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-outbox-loading">
            Henter utboks …
          </div>
        )}
        {!isLoading && !isError && rows.length === 0 && (
          <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-outbox-empty">
            Ingen e-poster matcher filterne.
          </div>
        )}
        {!isLoading && !isError && rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]" data-testid="table-outbox">
              <thead>
                <tr className="text-slate-500 text-left border-b border-slate-100">
                  <th className="py-2 pr-3 font-medium">Mottaker</th>
                  <th className="py-2 pr-3 font-medium">Emne</th>
                  <th className="py-2 pr-3 font-medium">Type</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium text-right">Forsøk</th>
                  <th className="py-2 pr-3 font-medium">Opprettet</th>
                  <th className="py-2 pr-3 font-medium">Sendt</th>
                  <th className="py-2 pr-3 font-medium text-right">Handling</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const s = statusTone(row.status);
                  const canRetry = row.status === "failed" || row.status === "bouncing";
                  const isThisRetrying = retryingId === row.id && retry.isPending;
                  return (
                    <tr
                      key={row.id}
                      className="border-b border-slate-50 hover:bg-slate-50/60"
                      data-testid={`row-outbox-${row.id}`}
                    >
                      <td className="py-2 pr-3 text-slate-900" data-testid={`text-recipient-${row.id}`}>
                        <div className="font-medium">{row.recipientAddress ?? "—"}</div>
                        {row.recipientName && (
                          <div className="text-[11px] text-slate-500">{row.recipientName}</div>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-slate-700 max-w-[280px] truncate" data-testid={`text-subject-${row.id}`}>
                        {row.subject ?? "(uten emne)"}
                        {row.errorMessage && (
                          <div className="text-[11px] text-rose-600 truncate">{row.errorMessage}</div>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-slate-600" data-testid={`text-type-${row.id}`}>{row.type}</td>
                      <td className="py-2 pr-3" data-testid={`status-${row.id}`}>
                        <StatusPill tone={s.tone}>{s.label}</StatusPill>
                      </td>
                      <td className="py-2 pr-3 text-right text-slate-700" data-testid={`text-retries-${row.id}`}>
                        {row.retryCount ?? 0}
                      </td>
                      <td className="py-2 pr-3 text-slate-500" data-testid={`text-created-${row.id}`}>
                        {fmtDate(row.createdAt)}
                      </td>
                      <td className="py-2 pr-3 text-slate-500" data-testid={`text-sent-${row.id}`}>
                        {fmtDate(row.sentAt)}
                      </td>
                      <td className="py-2 pr-3 text-right">
                        <button
                          onClick={() => onRetry(row)}
                          disabled={!canRetry || isThisRetrying}
                          className={`text-[11px] border border-slate-200 rounded-md px-2 py-1 ${canRetry ? "hover:bg-white" : "opacity-40 cursor-not-allowed"}`}
                          data-testid={`btn-retry-${row.id}`}
                        >
                          {isThisRetrying ? "Sender …" : "↻ Send på nytt"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </NerveShell>
  );
}
