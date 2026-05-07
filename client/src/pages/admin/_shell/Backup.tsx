// Drift-konsoll → Backup. Trigg eksport av kritiske datasett (ordre,
// kunder, regnskap) og last ned siste vellykkede CSV. Advarsel-banner
// vises dersom siste backup per type er > 24t gammel.
import { ACCENTS, NerveShell, Card, StatusPill, matrixcoreNav } from "./_shell";
import { AdminEmptyState } from "./_states";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.amber;

interface BackupRow {
  id: string;
  kind: string;
  status: string;
  fileName: string | null;
  sizeBytes: number | null;
  rowCount: number | null;
  triggeredBy: string;
  startedAt: string;
  completedAt: string | null;
  error: string | null;
}

interface BackupSummary {
  latest: Record<"orders" | "customers" | "accounting", BackupRow | null>;
  recent: BackupRow[];
  warnings: string[];
}

const KIND_LABEL: Record<string, string> = {
  orders: "Ordre",
  {t("backup:customersTBackupKunder")}
  accounting: "Regnskap",
};
const KIND_DESCR: Record<string, string> = {
  orders: "Siste 90 dagers ordre med kontakt-, status- og verdi-kolonner.",
  customers: "Hele kundetabellen med RFM-segment og totals.",
  accounting: t("backup:bilagsjournalSiste12Maaneder"),
};
const STATUS_TONE: Record<string, "ok" | "warn" | "crit" | "info" | "neutral"> = {
  ok: "ok", running: "info", failed: "crit", pending: "warn",
};

function formatBytes(b: number | null): string {
  if (b == null) return "—";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("nb-NO");
}

export default function Backup() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const summaryQ = useQuery({
    queryKey: ["/api/admin/backups"],
    queryFn: () => fetchJson<BackupSummary>("/api/admin/backups"),
    refetchInterval: 10_000,
  });

  const runMutation = useMutation({
    mutationFn: async (kind: string) => {
      const res = await apiRequest("POST", `/api/admin/backups/${kind}/run`);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/backups"] }),
  });

  const data = summaryQ.data;
  const kinds: ("orders" | "customers" | "accounting")[] = ["orders", "customers", "accounting"];

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Backup"]}
      pageTitle={t("backup.page.title")}
      pageSubtitle={t("backup.page.subtitle")}
      nav={matrixcoreNav("backup")}
      accent={accent}
      activeHub="matrixcore"
    >
      {data?.warnings && data.warnings.length > 0 && (
        <div className="mb-4 bg-amber-50 border border-amber-200 rounded-md px-4 py-3" data-testid="banner-warnings">
          <div className="text-sm font-semibold text-amber-900">⚠ Advarsler</div>
          <ul className="text-[12px] text-amber-800 mt-1 list-disc list-inside">
            {data.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-3 gap-4">
        {kinds.map((kind) => {
          const last = data?.latest[kind];
          return (
            <Card key={kind} title={KIND_LABEL[kind]} subtitle={KIND_DESCR[kind]}>
              <div className="space-y-2">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase">Siste backup</div>
                {last ? (
                  <>
                    <div className="flex items-center justify-between">
                      <StatusPill tone={STATUS_TONE[last.status] ?? "neutral"}>{last.status.toUpperCase()}</StatusPill>
                      <div className="text-[11px] text-slate-500 tabular-nums">{formatTime(last.completedAt ?? last.startedAt)}</div>
                    </div>
                    <div className="text-[12px] text-slate-700">
                      <span className="tabular-nums">{last.rowCount ?? "?"}</span> rader · {formatBytes(last.sizeBytes)}
                    </div>
                    {last.fileName && <div className="text-[11px] text-slate-500 font-mono truncate" title={last.fileName}>{last.fileName}</div>}
                    {last.error && <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-2 py-1">{last.error}</div>}
                  </>
                ) : (
                  <div className="text-[12px] text-slate-500" data-testid={`text-no-backup-${kind}`}>{t("backup:ingenBackupKjoertEnnaa")}</div>
                )}
              </div>
              <div className="mt-3 flex gap-2">
                <button
                  onClick={() => runMutation.mutate(kind)}
                  disabled={runMutation.isPending}
                  className="flex-1 text-[12px] bg-amber-600 text-white px-2 py-1.5 rounded hover:bg-amber-700 disabled:opacity-50"
                  data-testid={`btn-run-${kind}`}
                >{t("backup:kjoerBackupNaa")}</button>
                <a
                  href={last && last.status === "ok" ? `/api/admin/backups/${last.id}/download` : undefined}
                  className={`text-[12px] px-2 py-1.5 rounded border ${last && last.status === "ok" ? "border-slate-300 text-slate-700 hover:bg-slate-50" : "border-slate-200 text-slate-400 cursor-not-allowed"}`}
                  data-testid={`link-download-${kind}`}
                  onClick={(e) => { if (!last || last.status !== "ok") e.preventDefault(); }}
                >Last ned</a>
              </div>
            </Card>
          );
        })}
      </div>

      <div className="mt-5">
        <Card title={t("backup:siste50BackupKjoeringer")}>
          {(!data || data.recent.length === 0) ? (
            <AdminEmptyState pageKey="Backup" testIdPrefix="empty-state-backup-history" />
          ) : (
            <div className="overflow-x-auto -mx-4">
              <table className="w-full text-sm">
                <thead className="text-[11px] tracking-wider text-slate-500 uppercase">
                  <tr className="border-b border-slate-200">
                    <th className="text-left px-4 py-2">Type</th>
                    <th className="text-left px-4 py-2">Status</th>
                    <th className="text-right px-4 py-2">Rader</th>
                    <th className="text-right px-4 py-2">{t("backup:stoerrelse")}</th>
                    <th className="text-left px-4 py-2">Trigget av</th>
                    <th className="text-right px-4 py-2">Startet</th>
                    <th className="text-right px-4 py-2">Last ned</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((r) => (
                    <tr key={r.id} className="border-b border-slate-100 last:border-0" data-testid={`row-backup-${r.id}`}>
                      <td className="px-4 py-2">{KIND_LABEL[r.kind] ?? r.kind}</td>
                      <td className="px-4 py-2"><StatusPill tone={STATUS_TONE[r.status] ?? "neutral"}>{r.status.toUpperCase()}</StatusPill></td>
                      <td className="px-4 py-2 text-right tabular-nums">{r.rowCount ?? "—"}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatBytes(r.sizeBytes)}</td>
                      <td className="px-4 py-2 text-[12px] text-slate-600">{r.triggeredBy}</td>
                      <td className="px-4 py-2 text-right text-[12px] text-slate-600">{formatTime(r.startedAt)}</td>
                      <td className="px-4 py-2 text-right">
                        {r.status === "ok" ? (
                          <a href={`/api/admin/backups/${r.id}/download`} className="text-[12px] text-blue-600 hover:underline" data-testid={`link-download-row-${r.id}`}>CSV</a>
                        ) : <span className="text-[12px] text-slate-400">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
