import { useMemo, useState } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, matrixcoreNav } from "./_shell";
import { ErrorBanner, LoadingPanel, describeError } from "./_states";
import {
  formatRelative,
  useAdminNotifications,
  useAdminNotificationsUnreadCount,
  type AdminNotification,
} from "../../../hooks/useAdminApi";

const accent = ACCENTS.cyan;

type Severity = "crit" | "warn" | "info" | "neutral";

const sevDot: Record<Severity, string> = {
  crit: "bg-rose-500",
  warn: "bg-amber-500",
  info: "bg-blue-500",
  neutral: "bg-slate-400",
};
const sevLabel: Record<Severity, string> = {
  crit: "Kritisk",
  warn: "Advarsel",
  info: "Info",
  neutral: "Notis",
};

function mapSeverity(raw: string): Severity {
  switch (raw) {
    case "critical":
      return "crit";
    case "warning":
      return "warn";
    case "info":
      return "info";
    default:
      return "neutral";
  }
}

function sourceBadgeClass(source: string): string {
  const s = (source ?? "").toLowerCase();
  if (s.includes("nett") || s.includes("order")) return "bg-blue-50 text-blue-700";
  if (s.includes("inn") || s.includes("article") || s.includes("content")) return "bg-violet-50 text-violet-700";
  if (s.includes("market") || s.includes("kampanje")) return "bg-pink-50 text-pink-700";
  if (s.includes("kobl") || s.includes("integration")) return "bg-emerald-50 text-emerald-700";
  return "bg-cyan-50 text-cyan-700";
}

export default function Varsler() {
  const notifications = useAdminNotifications();
  const unread = useAdminNotificationsUnreadCount();
  const [hideResolved, setHideResolved] = useState(true);
  const [activeSeverities, setActiveSeverities] = useState<Set<Severity>>(new Set(["crit", "warn", "info", "neutral"]));

  const items = notifications.data ?? [];
  const sources = useMemo(() => {
    const set = new Set<string>();
    items.forEach((n) => set.add(n.source));
    return Array.from(set).sort();
  }, [items]);
  const [activeSources, setActiveSources] = useState<Set<string> | null>(null);
  const effectiveSources = activeSources ?? new Set(sources);

  const filtered = useMemo(() => {
    return items.filter((n) => {
      const sev = mapSeverity(n.severity);
      if (!activeSeverities.has(sev)) return false;
      if (sources.length > 0 && !effectiveSources.has(n.source)) return false;
      if (hideResolved && n.read) return false;
      return true;
    });
  }, [items, activeSeverities, effectiveSources, hideResolved, sources]);

  const counts = useMemo(() => {
    return {
      total: items.length,
      unread: items.filter((n) => !n.read).length,
      crit: items.filter((n) => mapSeverity(n.severity) === "crit").length,
      warn: items.filter((n) => mapSeverity(n.severity) === "warn").length,
    };
  }, [items]);

  const aiInsights: { tone: "kritisk" | "advarsel" | "mulighet"; label: string; text: string; sub: string }[] = [];
  const topCrit = items.find((n) => mapSeverity(n.severity) === "crit" && !n.read);
  if (topCrit) {
    aiInsights.push({
      tone: "kritisk",
      label: `KRITISK · ${(topCrit.source ?? "").toUpperCase()}`,
      text: topCrit.title,
      sub: topCrit.message,
    });
  }
  const topWarn = items.find((n) => mapSeverity(n.severity) === "warn" && !n.read);
  if (topWarn) {
    aiInsights.push({
      tone: "advarsel",
      label: `ADVARSEL · ${(topWarn.source ?? "").toUpperCase()}`,
      text: topWarn.title,
      sub: topWarn.message,
    });
  }

  const toggleSeverity = (s: Severity) => {
    setActiveSeverities((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s); else next.add(s);
      return next;
    });
  };
  const toggleSource = (s: string) => {
    setActiveSources((prev) => {
      const base = new Set(prev ?? sources);
      if (base.has(s)) base.delete(s); else base.add(s);
      return base;
    });
  };

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Varsler"]}
      pageTitle="Varsler"
      pageSubtitle="Innboks for systemvarsler"
      nav={matrixcoreNav("varsler")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-mark-all-read">✓ Marker alle som lest</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-notification-rules">⚙ Varsel-regler</button>
        </>
      }
    >
      {notifications.error && (
        <ErrorBanner
          title="Kunne ikke hente varsler"
          detail={describeError(notifications.error)}
          onRetry={() => notifications.refetch()}
        />
      )}

      <div>
        <div className="text-[22px] font-semibold text-slate-900">Innboks</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {notifications.isLoading
            ? "Laster …"
            : `${counts.unread} uleste · ${counts.crit} kritiske krever handling`}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ULESTE"
          value={unread.isLoading ? "…" : String(unread.data?.count ?? counts.unread)}
          sub="ulest i innboks" icon="◔" />
        <KpiCard accent={accent} label="KRITISKE" value={notifications.isLoading ? "…" : String(counts.crit)} sub="krever handling" deltaTone="down" icon="!" />
        <KpiCard accent={accent} label="ADVARSLER" value={notifications.isLoading ? "…" : String(counts.warn)} sub="bør gjennomgås" icon="◎" />
        <KpiCard accent={accent} label="TOTALT" value={notifications.isLoading ? "…" : String(counts.total)} sub="alle nivåer" icon="≡" />
      </div>

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <div className="grid grid-cols-12 gap-4">
        <Card title="Innboks" subtitle="Sortert etter tid" className="col-span-8"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-show-all-notifications">Se all varsel-historikk →</button>}
        >
          {notifications.isLoading && <LoadingPanel label="Laster varsler …" />}
          {!notifications.isLoading && filtered.length === 0 && (
            <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="state-empty">
              Ingen varsler matcher filtrene.
            </div>
          )}
          {!notifications.isLoading && filtered.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {(filtered ?? []).map((n: AdminNotification) => {
                const sev = mapSeverity(n.severity);
                return (
                  <li key={n.id} className="flex items-start gap-3 py-3" data-testid={`notification-row-${n.id}`}>
                    <div className={`w-2.5 h-2.5 rounded-full ${sevDot[sev]} mt-1.5 shrink-0`} aria-label={sevLabel[sev]} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                        <span className="text-sm font-semibold text-slate-900">{n.title}</span>
                        <span className={`text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded ${sourceBadgeClass(n.source)}`}>
                          {(n.source ?? "").toUpperCase()}
                        </span>
                        <StatusPill tone={sev}>{sevLabel[sev]}</StatusPill>
                        {n.read && <span className="text-[10px] text-slate-400 font-mono">lest</span>}
                      </div>
                      <div className="text-[12px] text-slate-500 truncate">{n.message}</div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[11px] text-slate-400 font-mono whitespace-nowrap">{formatRelative(n.createdAt)}</span>
                      {n.actionUrl && (
                        <a href={n.actionUrl} className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-view-notification-${n.id}`}>
                          Vis →
                        </a>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Filter" subtitle="Begrens innboksen" className="col-span-4">
          <div className="space-y-4 text-sm">
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Per kilde</div>
              <div className="space-y-1.5">
                {sources.length === 0 && (
                  <div className="text-[11px] text-slate-400">Ingen kilder å filtrere på.</div>
                )}
                {(sources ?? []).map((s) => (
                  <label key={s} className="flex items-center gap-2 text-slate-700" data-testid={`filter-source-${s}`}>
                    <input
                      type="checkbox"
                      checked={effectiveSources.has(s)}
                      onChange={() => toggleSource(s)}
                      className="rounded border-slate-300"
                      data-testid={`checkbox-filter-source-${s}`}
                    />
                    <span>{s}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="border-t border-slate-100 pt-4">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Per alvorlighet</div>
              <div className="space-y-1.5">
                {(["crit", "warn", "info", "neutral"] as Severity[]).map((s) => (
                  <label key={s} className="flex items-center gap-2 text-slate-700" data-testid={`filter-severity-${s}`}>
                    <input
                      type="checkbox"
                      checked={activeSeverities.has(s)}
                      onChange={() => toggleSeverity(s)}
                      className="rounded border-slate-300"
                      data-testid={`checkbox-filter-severity-${s}`}
                    />
                    <span className={`w-2 h-2 rounded-full ${sevDot[s]}`} />
                    <span>{sevLabel[s]}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="border-t border-slate-100 pt-4">
              <label className="flex items-center justify-between text-slate-700" data-testid="filter-hide-resolved">
                <span>Skjul leste</span>
                <input
                  type="checkbox"
                  checked={hideResolved}
                  onChange={(e) => setHideResolved(e.target.checked)}
                  className="rounded border-slate-300"
                  data-testid="checkbox-filter-hide-resolved"
                />
              </label>
            </div>
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
