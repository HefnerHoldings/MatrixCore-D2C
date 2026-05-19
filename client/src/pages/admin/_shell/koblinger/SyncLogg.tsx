import { useMemo, useState } from "react";
import { Redirect } from "wouter";
import { ACCENTS, AiInsightRow, Bars, Card, KpiCard, LineChart, StatusPill } from "../shared/_shell";
import {
  formatRelative,
  useIntegrationsStats,
  useMarketingWebhookLog,
  useWooSyncLog,
  WooSyncLogRow,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.emerald;

type EventStatus = "ok" | "warn" | "crit";

function statusBucket(status: string): EventStatus {
  const s = status.toLowerCase();
  if (s === "completed" || s === "success" || s === "ok") return "ok";
  if (s === "failed" || s === "error") return "crit";
  return "warn";
}

function eventTypeLabel(syncType: string): string {
  return syncType;
}

type FilterDropdownProps = {
  label: string;
  value: string;
  testid: string;
};

function FilterDropdown({ label, value, testid }: FilterDropdownProps) {
  return (
    <label className="flex items-center gap-2 text-[11px]" data-testid={testid}>
      <span className="text-slate-500 font-mono uppercase tracking-wider">{label}</span>
      <span className="inline-flex items-center gap-2 px-2.5 py-1.5 border border-slate-300 rounded bg-white text-[12px] text-slate-700 cursor-pointer hover:border-slate-400">
        {value}
        <span className="text-slate-400">▾</span>
      </span>
    </label>
  );
}

export function SyncLoggPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useTranslation();
  const [statusFilter, setStatusFilter] = useState<"alle" | EventStatus>("alle");
  const wooQ = useWooSyncLog({ limit: 100 });
  const wbQ = useMarketingWebhookLog();
  const statsQ = useIntegrationsStats();

  const wooRows: WooSyncLogRow[] = wooQ.data ?? [];
  const wbRows = wbQ.data ?? [];

  type Combined = {
    id: string;
    source: string;
    sourceMark: string;
    sourceColor: string;
    syncType: string;
    status: EventStatus;
    rawStatus: string;
    detail: string;
    startedAt: string;
    duration: number | null;
  };

  const combined: Combined[] = useMemo(() => {
    const woo: Combined[] = wooRows.map((r) => ({
      id: `woo-${r.id}`,
      source: "WooCommerce",
      sourceMark: "W",
      sourceColor: "#7B57AB",
      syncType: r.syncType,
      status: statusBucket(r.status),
      rawStatus: r.status,
      detail: [
        r.recordsProcessed != null ? `${r.recordsProcessed} prosessert` : null,
        r.recordsCreated != null && r.recordsCreated > 0 ? `${r.recordsCreated} ny` : null,
        r.recordsUpdated != null && r.recordsUpdated > 0 ? `${r.recordsUpdated} oppdatert` : null,
        r.errors ? `feil: ${r.errors.slice(0, 80)}` : null,
      ]
        .filter(Boolean)
        .join(" · ") || "—",
      startedAt: r.startedAt,
      duration: r.duration,
    }));
    const wb: Combined[] = wbRows.map((r) => ({
      id: `wb-${r.id}`,
      source: r.platform || "Webhook",
      sourceMark: (r.platform || "W")[0].toUpperCase(),
      sourceColor: "#0EA5E9",
      syncType: r.platform ? `${r.platform}.webhook` : "webhook",
      status: statusBucket(r.status),
      rawStatus: r.status,
      detail: r.errorMessage ? r.errorMessage.slice(0, 100) : `${r.recordsProcessed ?? 0} prosessert`,
      startedAt: r.createdAt,
      duration: null,
    }));
    return [...woo, ...wb].sort(
      (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
    );
  }, [wooRows, wbRows]);

  const filtered = useMemo(() => {
    if (statusFilter === "alle") return combined;
    return combined.filter((c) => c.status === statusFilter);
  }, [combined, statusFilter]);

  const counts = useMemo(() => {
    const total = combined.length;
    const ok = combined.filter((c) => c.status === "ok").length;
    const failed = combined.filter((c) => c.status === "crit").length;
    const warn = combined.filter((c) => c.status === "warn").length;
    const since24h = Date.now() - 24 * 3600 * 1000;
    const last24h = combined.filter((c) => new Date(c.startedAt).getTime() >= since24h).length;
    const durs = combined.map((c) => c.duration ?? 0).filter((d) => d > 0);
    const avgMs = durs.length > 0 ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : 0;
    return { total, ok, failed, warn, last24h, avgMs };
  }, [combined]);

  const isLoading = wooQ.isLoading || wbQ.isLoading;
  const error = wooQ.error || wbQ.error;

  const trendBuckets = useMemo(() => {
    const now = Date.now();
    const buckets = new Array(12).fill(0);
    for (const c of combined) {
      const t = new Date(c.startedAt).getTime();
      const idx = 11 - Math.floor((now - t) / (5 * 60 * 1000));
      if (idx >= 0 && idx < 12) buckets[idx]++;
    }
    return buckets;
  }, [combined]);

  const errorBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of combined) {
      if (c.status !== "crit") continue;
      map.set(c.source, (map.get(c.source) ?? 0) + 1);
    }
    const entries = [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    return {
      data: entries.map(([, v]) => v),
      labels: entries.map(([k]) => k),
    };
  }, [combined]);

  const subtitle = isLoading
    ? "Laster sync-historikk …"
    : error
      ? "Klarte ikke hente sync-logg fra serveren."
      : combined.length === 0
        ? "Ingen sync-aktivitet registrert ennå."
        : t("syncLogg.hendelserTotaltSisteDoegn", { countstotal: counts.total, countslast24h: counts.last24h, countsfailed: counts.failed });

  return (
    <>
      {embedded ? (
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[22px] font-semibold text-slate-900">Sync-logg</div>
            <div className="text-sm text-slate-500 mt-0.5" data-testid="text-synclog-subtitle">{subtitle}</div>
          </div>
          <div className="flex items-center gap-2">
            <button className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export-log">↧ Eksporter logg</button>
            <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-replay-failed" disabled={counts.failed === 0}>↻ Spill av feilede</button>
          </div>
        </div>
      ) : (
        <div>
          <div className="text-[22px] font-semibold text-slate-900">Sync-logg</div>
          <div className="text-sm text-slate-500 mt-0.5" data-testid="text-synclog-subtitle">{subtitle}</div>
        </div>
      )}

      <div className="grid grid-cols-4 gap-4">
        <KpiCard
          accent={accent}
          label="EVENTS TOTALT"
          value={isLoading ? "…" : String(counts.total)}
          sub="i hentet vindu"
          icon="≡"
        />
        <KpiCard
          accent={accent}
          label="SISTE 24T"
          value={isLoading ? "…" : String(counts.last24h)}
          sub={"alle kilder samlet"}
          icon="≡"
        />
        <KpiCard
          accent={accent}
          label="FEILEDE"
          value={isLoading ? "…" : String(counts.failed)}
          sub={statsQ.data ? t("syncLogg.fraIntegrasjonsstats", { count: statsQ.data.syncErrors24h }) : "krever oppfølging"}
          deltaTone={counts.failed > 0 ? "down" : "up"}
          icon="!"
        />
        <KpiCard
          accent={accent}
          label="GJ.SNITT VARIGHET"
          value={isLoading ? "…" : counts.avgMs > 0 ? `${counts.avgMs} ms` : "—"}
          sub="per Woo-sync"
          icon="↻"
        />
      </div>

      {error && (
        <AiInsightRow
          items={[
            {
              tone: "kritisk",
              label: "DATAFEIL",
              text: "Klarte ikke å hente sync-loggen fra serveren.",
              sub: String((error as Error).message ?? error),
            },
          ]}
        />
      )}

      <Card
        title="Hendelser"
        subtitle={
          isLoading
            ? "Laster …"
            : combined.length === 0
              ? "Ingen aktivitet — vis her når sync kjører"
              : `${filtered.length} av ${combined.length} vises`
        }
        action={
          <span className={`text-[11px] ${accent.text} font-mono tracking-wider flex items-center gap-1.5`}>
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: accent.hex, boxShadow: `0 0 6px ${accent.hex}` }}
            />
            FRA SERVER
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-3 pb-4 mb-4 border-b border-slate-100">
          <FilterDropdown label="Kilde" value={ t("syncLogg.alle", { newSetcombinedmapccs: new Set(combined.map((c) => c.source)).size })} testid="filter-kilde" />
          <FilterDropdown label="Event-type" value="Alle" testid="filter-type" />
          <div className="flex items-center gap-1" data-testid="filter-status-buttons">
            {(["alle", "ok", "warn", "crit"] as const).map((id) => (
              <button
                key={id}
                onClick={() => setStatusFilter(id)}
                data-testid={`filter-status-${id}`}
                className={`text-[11px] px-2.5 py-1 rounded border ${
                  statusFilter === id
                    ? `${accent.bg} text-white border-transparent`
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {id === "alle" ? "Alle" : id === "ok" ? "Ok" : id === "warn" ? "Advarsel" : "Feil"}
              </button>
            ))}
          </div>
          <button
            className="ml-auto text-[11px] text-slate-500 hover:text-slate-700 font-mono tracking-wider"
            data-testid="btn-clear-filters"
            onClick={() => setStatusFilter("alle")}
          >
            ⟲ NULLSTILL
          </button>
        </div>

        {isLoading && (
          <div className="py-8 text-center text-[12px] text-slate-500" data-testid="text-loading-synclog">
            Laster sync-logg …
          </div>
        )}
        {!isLoading && error && (
          <div className="py-6 text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md p-3" data-testid="text-error-synclog">
            <div className="font-semibold">Klarte ikke hente sync-logg</div>
            <div className="font-mono text-[11px] mt-1">{String((error as Error).message ?? error)}</div>
          </div>
        )}
        {!isLoading && !error && combined.length === 0 && (
          <div className="py-8 px-4 border border-dashed border-slate-300 rounded-md bg-slate-50 text-center" data-testid="empty-synclog">
            <div className="text-[13px] font-semibold text-slate-700">{"Ingen sync-aktivitet ennå"}</div>
            <div className="text-[12px] text-slate-500 mt-1">{"Når koblede plattformer synker eller leverer webhooks vil hendelsene logges her."}</div>
            <div className="text-[10px] font-mono tracking-wider text-slate-400 mt-2">IKKE AKTIVERT</div>
          </div>
        )}
        {!isLoading && !error && combined.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
                <tr>
                  <th className="text-left py-2 font-medium">Tid</th>
                  <th className="text-left py-2 font-medium">Kilde</th>
                  <th className="text-left py-2 font-medium">Event</th>
                  <th className="text-left py-2 font-medium">Detaljer</th>
                  <th className="text-left py-2 font-medium">Status</th>
                  <th className="text-right py-2 font-medium">Varighet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((c) => (
                  <tr
                    key={c.id}
                    className="hover:bg-slate-50 transition"
                    data-testid={`row-event-${c.id}`}
                  >
                    <td className="py-2.5 text-[11px] font-mono text-slate-500 tabular-nums whitespace-nowrap">
                      {formatRelative(c.startedAt)}
                    </td>
                    <td className="py-2.5">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="w-5 h-5 rounded grid place-items-center text-[10px] font-bold text-white shrink-0"
                          style={{ background: c.sourceColor }}
                          aria-hidden="true"
                        >
                          {c.sourceMark}
                        </span>
                        <span className="text-[12px] text-slate-700">{c.source}</span>
                      </span>
                    </td>
                    <td className="py-2.5 font-mono text-[12px] text-slate-700">{eventTypeLabel(c.syncType)}</td>
                    <td className="py-2.5 text-[12px] text-slate-600">{c.detail}</td>
                    <td className="py-2.5">
                      <StatusPill tone={c.status}>
                        {c.status === "ok" ? "● ok" : c.status === "warn" ? "▲ advarsel" : "! feilet"}
                      </StatusPill>
                    </td>
                    <td
                      className={`py-2.5 text-right font-mono text-[12px] tabular-nums ${
                        c.status === "crit" ? "text-rose-600 font-semibold" : "text-slate-600"
                      }`}
                    >
                      {c.duration != null ? `${c.duration} ms` : "—"}
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-[12px] text-slate-500" data-testid="text-no-match">
                      Ingen hendelser matcher filteret.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {!isLoading && !error && combined.length > 0 && (
        <div className="grid grid-cols-12 gap-4">
          <Card
            className="col-span-8"
            title="Aktivitet — siste time"
            subtitle="12 buckets à 5 minutter"
            action={
              <div className="flex gap-3 text-[11px] text-slate-500">
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full" style={{ background: accent.hex }} />
                  Hendelser / 5 min
                </span>
              </div>
            }
          >
            <LineChart series={trendBuckets} color={accent.hex} height={200} />
            <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
              <div>
                Topp: <span className="font-semibold text-slate-800">{Math.max(...trendBuckets, 0)} hendelser</span>
              </div>
              <div>
                Snitt: <span className="font-semibold text-slate-800">{Math.round((trendBuckets.reduce((a, b) => a + b, 0) / Math.max(trendBuckets.length, 1)) * 10) / 10}</span> per bucket
              </div>
            </div>
          </Card>

          <Card
            className="col-span-4"
            title="Feilfordeling"
            subtitle={`${counts.failed} feilede totalt · per kilde`}
          >
            {errorBreakdown.data.length === 0 ? (
              <div className="py-6 text-center text-[12px] text-slate-500" data-testid="empty-error-breakdown">
                Ingen feil registrert.
              </div>
            ) : (
              <>
                <Bars data={errorBreakdown.data} color={accent.hex} labels={errorBreakdown.labels} height={140} highlight={0} />
                <ul className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100 space-y-1.5">
                  {errorBreakdown.data.map((v, i) => (
                    <li
                      key={errorBreakdown.labels[i]}
                      className="flex items-center justify-between"
                      data-testid={`row-error-${errorBreakdown.labels[i].toLowerCase()}`}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ background: i === 0 ? "#F59E0B" : accent.hex }}
                        />
                        {errorBreakdown.labels[i]}
                      </span>
                      <span className="tabular-nums font-semibold text-slate-700">{v}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

// Task #731: Standalone-wrapperen er fjernet for å unngå duplisering med
// hub-fanen i KoblingerHub. Selve siden rendres kun som embedded fane via
// /admin/koblinger/synclog. Default-eksporten under er kun en redirect
// som lar legacy /admin/p/SyncLogg-URL-er fortsatt lande riktig.
// Query-string blir med (filter, søk, etc.).
export default function SyncLogg() {
  const search = typeof window !== "undefined" ? window.location.search : "";
  return <Redirect to={`/admin/koblinger/synclog${search}`} />;
}
