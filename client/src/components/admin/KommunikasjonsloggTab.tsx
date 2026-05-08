import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Mail, MessageSquare, CheckCircle, XCircle, Clock, Search, X, Eye, ShieldAlert } from "lucide-react";

import { useTranslation } from "react-i18next";
interface CommunicationLog {
  id: string;
  channel: string;
  type: string;
  recipientAddress: string;
  recipientName: string | null;
  senderAddress: string | null;
  subject: string | null;
  htmlContent: string | null;
  textContent: string | null;
  status: string;
  errorMessage: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

interface Stats {
  totalSent: number;
  totalFailed: number;
  failureRate: number;
  last24h: number;
  last7d: number;
}

const TYPE_LABELS: Record<string, string> = {
  fraud_alert: "Svindelvarsel",
  order_pending: "Ordre mottatt",
  order_confirmation: "Ordrebekreftelse",
  review_request: "Anmeldelsesforespørsel",
  article_review: "Artikkelgjennomgang",
  content_plan: "Innholdsplan",
  portal_alert: "Portalvarsel",
  ad_sync_error: "Annonse-sync feil",
  video_approved: "Video godkjent",
  abandoned_cart: "Forlatt handlekurv (e-post)",
  abandoned_cart_sms: "Forlatt handlekurv (SMS)",
};

function formatDate(dateStr: string) {
  const d = new Date(dateStr);
  return d.toLocaleDateString("nb-NO", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function KommunikasjonsloggTab() {
  const [channelFilter, setChannelFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(0);
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);
  const pageSize = 25;

  const statsQuery = useQuery<Stats>({
    queryKey: ["/api/admin/communication-log/stats"],
  });

  const logsQuery = useQuery<{ logs: CommunicationLog[]; total: number }>({
    queryKey: ["/api/admin/communication-log", channelFilter, typeFilter, statusFilter, searchTerm, dateFrom, dateTo, page],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (channelFilter) params.set("channel", channelFilter);
      if (typeFilter) params.set("type", typeFilter);
      if (statusFilter) params.set("status", statusFilter);
      if (searchTerm) params.set("search", searchTerm);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      params.set("limit", String(pageSize));
      params.set("offset", String(page * pageSize));
      const res = await fetch(`/api/admin/communication-log?${params}`);
      if (!res.ok) throw new Error("Failed to fetch logs");
      return res.json();
    },
  });

  const detailQuery = useQuery<CommunicationLog>({
    queryKey: ["/api/admin/communication-log", selectedLogId],
    queryFn: async () => {
      const res = await fetch(`/api/admin/communication-log/${selectedLogId}`);
      if (!res.ok) throw new Error("Failed to fetch log detail");
      return res.json();
    },
    enabled: !!selectedLogId,
  });

  const stats = statsQuery.data;
  const logs = logsQuery.data?.logs ?? [];
  const total = logsQuery.data?.total ?? 0;
  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="space-y-6" data-testid="panel-kommunikasjonslogg">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-stone-100">Kommunikasjonslogg</h2>
        <span className="text-xs text-stone-500">{total} meldinger totalt</span>
      </div>

      <div className="grid grid-cols-5 gap-3">
        <KpiCard label={"Sendt totalt"} value={stats?.totalSent ?? 0} icon={<CheckCircle className="w-4 h-4 text-emerald-400" />} />
        <KpiCard label={"Feilet totalt"} value={stats?.totalFailed ?? 0} icon={<XCircle className="w-4 h-4 text-red-400" />} />
        <KpiCard label="Feilrate" value={`${stats?.failureRate ?? 0}%`} icon={<XCircle className="w-4 h-4 text-orange-400" />} />
        <KpiCard label="Siste 24t" value={stats?.last24h ?? 0} icon={<Clock className="w-4 h-4 text-amber-400" />} />
        <KpiCard label="Siste 7 dager" value={stats?.last7d ?? 0} icon={<Mail className="w-4 h-4 text-blue-400" />} />
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-stone-500" />
          <input
            data-testid="input-comm-search"
            type="text"
            placeholder={"Søk mottaker, emne..."}
            value={searchTerm}
            onChange={e => { setSearchTerm(e.target.value); setPage(0); }}
            className="w-full pl-8 pr-3 py-1.5 text-sm bg-stone-800 border border-stone-700 text-stone-200 placeholder:text-stone-500 focus:outline-none focus:border-stone-500"
          />
        </div>
        <select
          data-testid="select-channel-filter"
          value={channelFilter}
          onChange={e => { setChannelFilter(e.target.value); setPage(0); }}
          className="text-sm bg-stone-800 border border-stone-700 text-stone-300 px-2 py-1.5"
        >
          <option value="">Alle kanaler</option>
          <option value="email">E-post</option>
          <option value="sms">SMS</option>
        </select>
        <select
          data-testid="select-type-filter"
          value={typeFilter}
          onChange={e => { setTypeFilter(e.target.value); setPage(0); }}
          className="text-sm bg-stone-800 border border-stone-700 text-stone-300 px-2 py-1.5"
        >
          <option value="">Alle typer</option>
          {Object.entries(TYPE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select
          data-testid="select-status-filter"
          value={statusFilter}
          onChange={e => { setStatusFilter(e.target.value); setPage(0); }}
          className="text-sm bg-stone-800 border border-stone-700 text-stone-300 px-2 py-1.5"
        >
          <option value="">Alle statuser</option>
          <option value="sent">Sendt</option>
          <option value="failed">Feilet</option>
          <option value="blocked_dev">Blokkert (dev)</option>
        </select>
        <input
          data-testid="input-date-from"
          type="date"
          value={dateFrom}
          onChange={e => { setDateFrom(e.target.value); setPage(0); }}
          className="text-sm bg-stone-800 border border-stone-700 text-stone-300 px-2 py-1.5"
          placeholder="Fra dato"
        />
        <input
          data-testid="input-date-to"
          type="date"
          value={dateTo}
          onChange={e => { setDateTo(e.target.value); setPage(0); }}
          className="text-sm bg-stone-800 border border-stone-700 text-stone-300 px-2 py-1.5"
          placeholder="Til dato"
        />
        {(channelFilter || typeFilter || statusFilter || searchTerm || dateFrom || dateTo) && (
          <button
            data-testid="button-clear-filters"
            onClick={() => { setChannelFilter(""); setTypeFilter(""); setStatusFilter(""); setSearchTerm(""); setDateFrom(""); setDateTo(""); setPage(0); }}
            className="text-xs text-stone-400 hover:text-stone-200 flex items-center gap-1"
          >
            <X className="w-3 h-3" /> Nullstill
          </button>
        )}
      </div>

      <div className="border border-stone-700/50 overflow-hidden">
        <table className="w-full text-sm" data-testid="table-communication-logs">
          <thead>
            <tr className="text-stone-500 text-xs uppercase tracking-wider border-b border-stone-700/50">
              <th className="text-left px-3 py-2 font-medium">Tidspunkt</th>
              <th className="text-left px-3 py-2 font-medium">Kanal</th>
              <th className="text-left px-3 py-2 font-medium">Type</th>
              <th className="text-left px-3 py-2 font-medium">Mottaker</th>
              <th className="text-left px-3 py-2 font-medium">Emne</th>
              <th className="text-left px-3 py-2 font-medium">Status</th>
              <th className="text-left px-3 py-2 font-medium w-10"></th>
            </tr>
          </thead>
          <tbody>
            {logs.map(log => (
              <tr
                key={log.id}
                className={`border-b border-stone-800/50 hover:bg-stone-800/30 transition-colors ${log.status === "blocked_dev" ? "bg-amber-950/20" : ""}`}
                data-testid={`row-comm-log-${log.id}`}
              >
                <td className="px-3 py-2 text-stone-400 whitespace-nowrap text-xs">{formatDate(log.createdAt)}</td>
                <td className="px-3 py-2">
                  {log.channel === "email" ? (
                    <span className="inline-flex items-center gap-1 text-xs text-blue-400"><Mail className="w-3 h-3" /> E-post</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-green-400"><MessageSquare className="w-3 h-3" /> SMS</span>
                  )}
                </td>
                <td className="px-3 py-2 text-stone-300 text-xs">{TYPE_LABELS[log.type] || log.type}</td>
                <td className="px-3 py-2 text-stone-300 text-xs max-w-[180px] truncate" title={log.recipientAddress}>
                  {log.recipientName ? `${log.recipientName} ` : ""}<span className="text-stone-500">{log.recipientAddress}</span>
                </td>
                <td className="px-3 py-2 text-stone-300 text-xs max-w-[200px] truncate" title={log.subject || ""}>
                  {log.subject || "—"}
                </td>
                <td className="px-3 py-2">
                  {log.status === "sent" ? (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-400"><CheckCircle className="w-3 h-3" /> Sendt</span>
                  ) : log.status === "blocked_dev" ? (
                    <span
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 text-xs font-medium text-amber-300 bg-amber-500/15 border border-amber-500/30 rounded"
                      title={"Ikke sendt — blokkert i utviklingsmiljø"}
                      data-testid={`badge-blocked-dev-${log.id}`}
                    >
                      <ShieldAlert className="w-3 h-3" /> Blokkert (dev)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-red-400" title={log.errorMessage || ""}><XCircle className="w-3 h-3" /> Feilet</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  <button
                    data-testid={`button-view-log-${log.id}`}
                    onClick={() => setSelectedLogId(log.id)}
                    className="text-stone-500 hover:text-stone-200"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {logs.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-stone-500 text-sm">
                  {logsQuery.isLoading ? "Laster..." : "Ingen meldinger funnet"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-stone-500">
          <span>Viser {page * pageSize + 1}–{Math.min((page + 1) * pageSize, total)} av {total}</span>
          <div className="flex gap-1">
            <button
              data-testid="button-prev-page"
              disabled={page === 0}
              onClick={() => setPage(p => p - 1)}
              className="px-2 py-1 border border-stone-700 text-stone-400 hover:text-stone-200 disabled:opacity-30"
            >
              Forrige
            </button>
            <button
              data-testid="button-next-page"
              disabled={page >= totalPages - 1}
              onClick={() => setPage(p => p + 1)}
              className="px-2 py-1 border border-stone-700 text-stone-400 hover:text-stone-200 disabled:opacity-30"
            >
              Neste
            </button>
          </div>
        </div>
      )}

      {selectedLogId && (
        <LogDetailModal
          log={detailQuery.data}
          isLoading={detailQuery.isLoading}
          onClose={() => setSelectedLogId(null)}
        />
      )}
    </div>
  );
}

function KpiCard({ label, value, icon }: { label: string; value: number | string; icon: React.ReactNode }) {
  return (
    <div className="bg-stone-800/50 border border-stone-700/50 px-4 py-3" data-testid={`kpi-${label}`}>
      <div className="flex items-center gap-2 mb-1">
        {icon}
        <span className="text-xs text-stone-500">{label}</span>
      </div>
      <p className="text-xl font-semibold text-stone-100 tabular-nums">{typeof value === "number" ? value.toLocaleString("nb-NO") : value}</p>
    </div>
  );
}

function LogDetailModal({ log, isLoading, onClose }: { log?: CommunicationLog; isLoading: boolean; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose} data-testid="modal-log-detail">
      <div
        className="bg-stone-900 border border-stone-700 w-full max-w-2xl max-h-[85vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-stone-700/50">
          <h3 className="text-sm font-medium text-stone-200">Meldingsdetaljer</h3>
          <button onClick={onClose} className="text-stone-500 hover:text-stone-200" data-testid="button-close-modal">
            <X className="w-4 h-4" />
          </button>
        </div>
        {isLoading || !log ? (
          <div className="p-8 text-center text-stone-500">Laster...</div>
        ) : (
          <div className="p-5 space-y-4">
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
              <DetailRow label="Kanal" value={log.channel === "email" ? "E-post" : "SMS"} />
              <DetailRow label="Type" value={TYPE_LABELS[log.type] || log.type} />
              <DetailRow label="Mottaker" value={`${log.recipientName || ""} ${log.recipientAddress}`} />
              <DetailRow label="Avsender" value={log.senderAddress || "—"} />
              <DetailRow label="Status" value={log.status === "sent" ? "Sendt" : log.status === "blocked_dev" ? "Blokkert (dev)" : "Feilet"} />
              <DetailRow label="Tidspunkt" value={formatDate(log.createdAt)} />
              {log.relatedEntityType && <DetailRow label="Relatert type" value={log.relatedEntityType} />}
              {log.relatedEntityId && <DetailRow label="Relatert ID" value={log.relatedEntityId} />}
            </div>

            {log.subject && (
              <div>
                <p className="text-xs text-stone-500 mb-1">Emne</p>
                <p className="text-sm text-stone-200">{log.subject}</p>
              </div>
            )}

            {log.errorMessage && (
              <div className="bg-red-900/20 border border-red-800/30 px-3 py-2">
                <p className="text-xs text-red-400 mb-1">Feilmelding</p>
                <p className="text-sm text-red-300 font-mono">{log.errorMessage}</p>
              </div>
            )}

            {log.htmlContent && (
              <div>
                <p className="text-xs text-stone-500 mb-1">HTML-innhold</p>
                <div className="border border-stone-700 bg-white rounded overflow-hidden">
                  <iframe
                    srcDoc={log.htmlContent}
                    className="w-full h-[400px]"
                    sandbox="allow-same-origin"
                    title={"E-post forhåndsvisning"}
                    data-testid="iframe-email-preview"
                  />
                </div>
              </div>
            )}

            {log.textContent && !log.htmlContent && (
              <div>
                <p className="text-xs text-stone-500 mb-1">Tekstinnhold</p>
                <pre className="text-sm text-stone-300 bg-stone-800 p-3 whitespace-pre-wrap font-mono">{log.textContent}</pre>
              </div>
            )}

            {log.metadata && Object.keys(log.metadata).length > 0 && (
              <div>
                <p className="text-xs text-stone-500 mb-1">Metadata</p>
                <pre className="text-xs text-stone-400 bg-stone-800 p-2 font-mono">{JSON.stringify(log.metadata, null, 2)}</pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-xs text-stone-500">{label}</span>
      <p className="text-sm text-stone-300">{value}</p>
    </div>
  );
}
