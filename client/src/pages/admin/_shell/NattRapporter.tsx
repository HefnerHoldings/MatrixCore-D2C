// Task #716 — Natt-rapport-historikk i admin-portalen.
//
// Viser de siste daglige natt-rapportene per front, lest fra
// automation_runs (kind='daily_night_report'). Hver rad viser dato,
// front, status, antall e-poster sendt og aggregat-tall. Klikk åpner
// full HTML-rapport i en iframe-modal.
//
// Filter:
//   - Front-dropdown (kun fronter brukeren har tilgang til)
//   - Datointerval (fra/til)
//
// Tilgang: admin med frontId (partner) ser bare egen front; superadmin
// ser alt. Tilgangskontroll håndheves serverside.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, StatusPill, matrixcoreNav } from "./_shell";
import { fetchJson } from "@/hooks/useAdminApi";

const accent = ACCENTS.amber;

interface NightReportRow {
  id: string;
  frontId: string | null;
  frontName: string | null;
  status: string;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
  osloDate: string | null;
  subject: string | null;
  isQuiet: boolean;
  articles: number;
  adJobsTotal: number;
  adJobsFailed: number;
  flowRunsTotal: number;
  flowRunsFailed: number;
  hypotheses: number;
  alerts: number;
  designOverallPercent: number | null;
  designOwnPercent: number | null;
  designOwnTotal: number;
  designOwnConfigured: number;
  designTopMissing: Array<{ frontName: string; percent: number; placeholder: number; total: number }>;
  recipients: number;
  sent: number;
  failed: number;
  hasHtml: boolean;
}

interface NightReportDetail extends NightReportRow {
  html: string;
}

interface FrontOption {
  frontId: string;
  frontName: string;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("nb-NO", {
    timeZone: "Europe/Oslo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDateShort(iso: string | null, osloDate: string | null): string {
  if (osloDate) return osloDate;
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("nb-NO", {
    timeZone: "Europe/Oslo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

const STATUS_TONE: Record<string, "ok" | "warn" | "crit" | "info" | "neutral"> = {
  completed: "ok",
  failed: "crit",
  running: "info",
  skipped: "neutral",
};
const STATUS_LABEL: Record<string, string> = {
  completed: "OK",
  failed: "Feilet",
  running: "Kjører",
  skipped: "Hoppet over",
};

export default function NattRapporter() {
  const [frontFilter, setFrontFilter] = useState<string>("");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [openId, setOpenId] = useState<string | null>(null);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (frontFilter) params.set("frontId", frontFilter);
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    params.set("limit", "30");
    const s = params.toString();
    return s ? `?${s}` : "";
  }, [frontFilter, fromDate, toDate]);

  const reportsQ = useQuery({
    queryKey: ["/api/admin/night-reports", queryString],
    queryFn: () => fetchJson<{ rows: NightReportRow[]; total: number }>(`/api/admin/night-reports${queryString}`),
    refetchInterval: 60_000,
  });

  const frontsQ = useQuery({
    queryKey: ["/api/admin/night-reports-fronts"],
    queryFn: () => fetchJson<{ fronts: FrontOption[] }>("/api/admin/night-reports-fronts"),
    staleTime: 5 * 60_000,
  });

  const rows = reportsQ.data?.rows ?? [];
  const fronts = frontsQ.data?.fronts ?? [];

  const totalSent = rows.reduce((s, r) => s + r.sent, 0);
  const totalFailed = rows.reduce((s, r) => s + r.failed, 0);
  const okCount = rows.filter((r) => r.status === "completed").length;
  const failedCount = rows.filter((r) => r.status === "failed").length;

  const resetFilters = () => {
    setFrontFilter("");
    setFromDate("");
    setToDate("");
  };

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Natt-rapporter"]}
      pageTitle="Natt-rapport-historikk"
      pageSubtitle="Bla i de siste daglige natt-rapportene per front. Klikk en rad for å se full HTML-rapport."
      nav={matrixcoreNav("nattrapporter")}
      accent={accent}
      activeHub="matrixcore"
    >
      <div className="grid grid-cols-12 gap-4">
        <Card title="Rapporter i visning" className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums" data-testid="kpi-total">{rows.length}</div>
        </Card>
        <Card title="OK" className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums text-emerald-700" data-testid="kpi-ok">{okCount}</div>
        </Card>
        <Card title="Feilet" className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums text-rose-700" data-testid="kpi-failed">{failedCount}</div>
        </Card>
        <Card title="E-post sendt / feilet" className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums" data-testid="kpi-emails">
            {totalSent}<span className="text-slate-400"> / </span><span className="text-rose-600">{totalFailed}</span>
          </div>
        </Card>
      </div>

      <Card title="Filter" className="mt-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col text-[12px] text-slate-600">
            <span className="mb-1">Front</span>
            <select
              value={frontFilter}
              onChange={(e) => setFrontFilter(e.target.value)}
              className="border border-slate-200 rounded-md px-2 py-1.5 text-sm min-w-[200px]"
              data-testid="select-front"
            >
              <option value="">Alle fronter</option>
              {fronts.map((f) => (
                <option key={f.frontId} value={f.frontId} data-testid={`option-front-${f.frontId}`}>{f.frontName}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col text-[12px] text-slate-600">
            <span className="mb-1">Fra dato</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="border border-slate-200 rounded-md px-2 py-1.5 text-sm"
              data-testid="input-from-date"
            />
          </label>
          <label className="flex flex-col text-[12px] text-slate-600">
            <span className="mb-1">Til dato</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="border border-slate-200 rounded-md px-2 py-1.5 text-sm"
              data-testid="input-to-date"
            />
          </label>
          <button
            onClick={resetFilters}
            className="text-[12px] text-slate-600 hover:underline px-2 py-1.5"
            data-testid="btn-reset-filters"
          >Nullstill</button>
        </div>
      </Card>

      <Card title="Rapporter" subtitle="Sortert nyeste først. Maks 30 i visning." className="mt-5">
        {reportsQ.isLoading && <div className="text-sm text-slate-500" data-testid="text-loading">Laster natt-rapporter …</div>}
        {reportsQ.isError && <div className="text-sm text-rose-700" data-testid="text-error">Kunne ikke hente rapporter.</div>}
        {!reportsQ.isLoading && rows.length === 0 && (
          <div className="text-sm text-slate-500" data-testid="text-empty">Ingen natt-rapporter funnet for valgt filter.</div>
        )}
        {rows.length > 0 && (
          <div className="overflow-x-auto -mx-4">
            <table className="w-full text-sm">
              <thead className="text-[11px] tracking-wider text-slate-500 uppercase">
                <tr className="border-b border-slate-200">
                  <th className="text-left px-4 py-2">Dato</th>
                  <th className="text-left px-4 py-2">Front</th>
                  <th className="text-left px-4 py-2">Status</th>
                  <th className="text-right px-4 py-2">E-post</th>
                  <th className="text-right px-4 py-2">Artikler</th>
                  <th className="text-right px-4 py-2">Ad-jobber</th>
                  <th className="text-right px-4 py-2">Flows</th>
                  <th className="text-right px-4 py-2">Design</th>
                  <th className="text-right px-4 py-2">Varsler</th>
                  <th className="text-right px-4 py-2">Handling</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className="border-b border-slate-100 last:border-0 hover:bg-slate-50 cursor-pointer"
                    onClick={() => r.hasHtml && setOpenId(r.id)}
                    data-testid={`row-report-${r.id}`}
                  >
                    <td className="px-4 py-2">
                      <div className="text-sm font-semibold text-slate-900" data-testid={`text-date-${r.id}`}>{formatDateShort(r.startedAt, r.osloDate)}</div>
                      <div className="text-[11px] text-slate-500">{formatDateTime(r.startedAt)}</div>
                    </td>
                    <td className="px-4 py-2 text-[12px] text-slate-700" data-testid={`text-front-${r.id}`}>
                      {r.frontName ?? "—"}
                    </td>
                    <td className="px-4 py-2">
                      <StatusPill tone={STATUS_TONE[r.status] ?? "neutral"}>
                        {STATUS_LABEL[r.status] ?? r.status}
                      </StatusPill>
                      {r.isQuiet && (
                        <span className="ml-2 text-[10px] text-slate-500 italic">stille natt</span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-[12px]" data-testid={`text-emails-${r.id}`}>
                      <span className="text-slate-900">{r.sent}</span>
                      {r.failed > 0 && <span className="text-rose-600"> / {r.failed} feilet</span>}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-[12px]" data-testid={`text-articles-${r.id}`}>{r.articles}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-[12px]">
                      <span data-testid={`text-adjobs-${r.id}`}>{r.adJobsTotal}</span>
                      {r.adJobsFailed > 0 && <span className="text-rose-600"> · {r.adJobsFailed} feilet</span>}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-[12px]">
                      <span data-testid={`text-flows-${r.id}`}>{r.flowRunsTotal}</span>
                      {r.flowRunsFailed > 0 && <span className="text-rose-600"> · {r.flowRunsFailed} feilet</span>}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-[12px]">
                      {r.designOwnPercent !== null && r.designOwnTotal > 0 ? (
                        <span data-testid={`text-design-own-${r.id}`}>
                          <span className={r.designOwnPercent >= 90 ? "text-emerald-700" : r.designOwnPercent >= 50 ? "text-amber-700" : "text-rose-700"}>
                            {r.designOwnPercent}%
                          </span>
                          <span className="text-slate-400"> · {r.designOwnConfigured}/{r.designOwnTotal}</span>
                        </span>
                      ) : r.designOverallPercent !== null ? (
                        <span data-testid={`text-design-overall-${r.id}`} className="text-slate-500">
                          tot {r.designOverallPercent}%
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-[12px]" data-testid={`text-alerts-${r.id}`}>
                      {r.alerts > 0 ? <span className="text-amber-700 font-semibold">{r.alerts}</span> : <span className="text-slate-400">0</span>}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (r.hasHtml) setOpenId(r.id);
                        }}
                        disabled={!r.hasHtml}
                        className="text-[12px] text-blue-600 hover:underline disabled:text-slate-300 disabled:no-underline"
                        data-testid={`btn-open-${r.id}`}
                      >
                        {r.hasHtml ? "Åpne" : "—"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {openId && <ReportPreviewModal reportId={openId} onClose={() => setOpenId(null)} />}
    </NerveShell>
  );
}

function ReportPreviewModal({ reportId, onClose }: { reportId: string; onClose: () => void }) {
  const detailQ = useQuery({
    queryKey: [`/api/admin/night-reports/${reportId}`],
    queryFn: () => fetchJson<NightReportDetail>(`/api/admin/night-reports/${reportId}`),
  });

  const detail = detailQ.data;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-6"
      onClick={onClose}
      data-testid={`modal-night-report-${reportId}`}
    >
      <div
        className="bg-white rounded-lg shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between px-5 py-3 border-b border-slate-200">
          <div className="min-w-0 flex-1">
            <div className="text-base font-semibold text-slate-900 truncate" data-testid="modal-subject">
              {detail?.subject ?? "Natt-rapport"}
            </div>
            <div className="text-[12px] text-slate-500">
              {detail ? `${detail.frontName ?? "Ukjent front"} · ${formatDateTime(detail.startedAt)}` : "Laster …"}
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-sm text-slate-500 hover:text-slate-800 ml-3"
            data-testid="btn-close-modal"
          >Lukk</button>
        </div>

        <div className="p-5 overflow-auto flex-1">
          {detailQ.isLoading && <div className="text-sm text-slate-500">Laster rapport …</div>}
          {detailQ.isError && (
            <div className="text-sm text-rose-700" data-testid="modal-error">
              Kunne ikke laste rapport.
            </div>
          )}
          {detail && (
            <>
              <div className="mb-4 grid grid-cols-4 gap-3 text-[12px]">
                <div className="border border-slate-200 rounded p-2">
                  <div className="text-slate-500">Status</div>
                  <div className="font-semibold text-slate-900" data-testid="modal-status">
                    {STATUS_LABEL[detail.status] ?? detail.status}
                  </div>
                </div>
                <div className="border border-slate-200 rounded p-2">
                  <div className="text-slate-500">Mottakere / sendt / feilet</div>
                  <div className="font-semibold text-slate-900 tabular-nums" data-testid="modal-recipients">
                    {detail.recipients} / {detail.sent} / <span className="text-rose-600">{detail.failed}</span>
                  </div>
                </div>
                <div className="border border-slate-200 rounded p-2">
                  <div className="text-slate-500">Røde varsler</div>
                  <div className="font-semibold text-slate-900 tabular-nums" data-testid="modal-alerts">
                    {detail.alerts}
                  </div>
                </div>
                <div className="border border-slate-200 rounded p-2">
                  <div className="text-slate-500">Design-fremdrift</div>
                  <div className="font-semibold text-slate-900 tabular-nums" data-testid="modal-design">
                    {detail.designOwnPercent !== null && detail.designOwnTotal > 0 ? (
                      <>{detail.designOwnPercent}% <span className="text-slate-400 font-normal">({detail.designOwnConfigured}/{detail.designOwnTotal})</span></>
                    ) : detail.designOverallPercent !== null ? (
                      <>tot {detail.designOverallPercent}%</>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </div>
                </div>
              </div>

              {detail.designTopMissing.length > 0 && (
                <div className="mb-3 text-[12px] border border-slate-200 rounded p-2" data-testid="modal-design-missing">
                  <div className="text-slate-500 mb-1">Fronter som mangler mest design</div>
                  <ul className="list-disc pl-5 text-slate-800">
                    {detail.designTopMissing.map((m, i) => (
                      <li key={`${m.frontName}-${i}`} data-testid={`modal-design-missing-${i}`}>
                        {m.frontName}: <span className="tabular-nums">{m.percent}%</span>
                        <span className="text-slate-400"> ({m.placeholder} av {m.total} mangler)</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {detail.errorMessage && (
                <div className="mb-3 text-[12px] bg-rose-50 border border-rose-200 text-rose-800 rounded p-2" data-testid="modal-error-message">
                  {detail.errorMessage}
                </div>
              )}

              {detail.html ? (
                <div className="border border-slate-200 bg-white" style={{ minHeight: 400 }}>
                  <iframe
                    title={detail.subject ?? "Natt-rapport"}
                    srcDoc={detail.html}
                    className="w-full border-0"
                    style={{ minHeight: 600, height: "60vh" }}
                    sandbox=""
                    data-testid="iframe-night-report"
                  />
                </div>
              ) : (
                <div className="text-sm text-slate-500" data-testid="modal-no-html">
                  Ingen HTML-versjon ble lagret for denne rapporten.
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
