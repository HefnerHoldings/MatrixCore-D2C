// Task #2280 — Samlet aktivitetslogg ("Innsikt → Aktivitet").
// Aggregert kronologisk strøm fra audit_logs, admin_audit_log,
// connector_audit_log, bundle_audit_log, ai_audit_logs og order_events.
import { useMemo, useState } from "react";
import { ACCENTS, AiInsightRow, Card, KpiCard, NerveShell, StatusPill, matrixcoreNav } from "../shared/_shell";
import { ErrorBanner, LoadingPanel, describeError, AdminEmptyState } from "../shared/_states";
import {
  buildUnifiedActivityCsvUrl,
  formatDateTimeNb,
  useUnifiedActivity,
  type ActivitySource,
  type UnifiedActivityEvent,
  type UnifiedActivityFilters,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.cyan;

const SOURCE_LABEL: Record<ActivitySource, string> = {
  audit_logs: "Admin",
  admin_audit_log: "Tilgang",
  connector_audit_log: "Connector",
  bundle_audit_log: "Bundle",
  ai_audit_logs: "AI",
  order_events: "Ordre",
};

const SOURCE_COLOR: Record<ActivitySource, string> = {
  audit_logs: "#0891B2",
  admin_audit_log: "#2563EB",
  connector_audit_log: "#7C3AED",
  bundle_audit_log: "#059669",
  ai_audit_logs: "#DB2777",
  order_events: "#F59E0B",
};

const ACTOR_TONE: Record<string, "ok" | "info" | "warn"> = {
  admin: "info",
  system: "ok",
  ai: "warn",
  customer: "info",
  connector: "info",
  unknown: "info",
};

const ACTOR_LABEL: Record<string, string> = {
  admin: "Admin",
  system: "System",
  ai: "AI",
  customer: "Kunde",
  connector: "Connector",
  unknown: "Ukjent",
};

const ALL_SOURCES: ActivitySource[] = [
  "audit_logs",
  "admin_audit_log",
  "connector_audit_log",
  "bundle_audit_log",
  "ai_audit_logs",
  "order_events",
];

const TIME_RANGES: { id: string; label: string; days: number | null }[] = [
  { id: "24h", label: "Siste 24 timer", days: 1 },
  { id: "7d", label: "Siste 7 dager", days: 7 },
  { id: "30d", label: "Siste 30 dager", days: 30 },
  { id: "all", label: "Hele perioden", days: null },
];

function initialsFor(s: string | null): string {
  if (!s) return "?";
  const parts = s.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function colorFor(s: string | null): string {
  if (!s) return "#94A3B8";
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  const palette = ["#7C3AED", "#DB2777", "#059669", "#F59E0B", "#0891B2", "#2563EB"];
  return palette[hash % palette.length];
}

export default function Aktivitet() {
  const [search, setSearch] = useState("");
  const [activeSources, setActiveSources] = useState<Set<ActivitySource>>(new Set(ALL_SOURCES));
  const [actorType, setActorType] = useState<string>("");
  const [timeRange, setTimeRange] = useState<string>("7d");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filters: UnifiedActivityFilters = useMemo(() => {
    const f: UnifiedActivityFilters = {
      limit: 200,
      sources: activeSources.size === ALL_SOURCES.length ? undefined : Array.from(activeSources),
      search: search.trim() || undefined,
      actorType: actorType || undefined,
    };
    const range = TIME_RANGES.find((t) => t.id === timeRange);
    if (range && range.days != null) {
      const start = new Date(Date.now() - range.days * 24 * 60 * 60 * 1000);
      f.startDate = start.toISOString();
    }
    return f;
  }, [activeSources, search, actorType, timeRange]);

  const query = useUnifiedActivity(filters);
  const events = query.data?.events ?? [];
  const total = query.data?.total ?? 0;
  const isMasked = query.data?.masked === true;

  const counts = useMemo(() => {
    const bySource = new Map<ActivitySource, number>();
    for (const e of events) bySource.set(e.source, (bySource.get(e.source) ?? 0) + 1);
    return {
      total: events.length,
      admin: events.filter((e) => e.actorType === "admin").length,
      ai: events.filter((e) => e.actorType === "ai").length,
      system: events.filter((e) => e.actorType === "system").length,
      bySource,
    };
  }, [events]);

  const selected = useMemo(
    () => (selectedId ? events.find((e) => e.id === selectedId) ?? null : null),
    [selectedId, events],
  );

  const toggleSource = (src: ActivitySource) => {
    setActiveSources((prev) => {
      const next = new Set(prev);
      if (next.has(src)) next.delete(src);
      else next.add(src);
      return next;
    });
  };

  const aiInsights: { tone: "kritisk" | "advarsel" | "mulighet"; label: string; text: string; sub: string }[] = [];
  if (counts.ai > 0) {
    aiInsights.push({
      tone: "mulighet",
      label: "AI-AKTIVITET",
      text: `${counts.ai} AI-handlinger i utvalget`,
      sub: "Inkluderer AI-forslag, model-kall og policy-endringer.",
    });
  }
  if (counts.admin > 0) {
    aiInsights.push({
      tone: "advarsel",
      label: "ADMIN-ENDRINGER",
      text: `${counts.admin} admin-handlinger i utvalget`,
      sub: "Bruk filtre og søk for å zoome inn på spesifikke aktører eller entiteter.",
    });
  }

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Innsikt", "Aktivitet"]}
      pageTitle="Samlet aktivitetslogg"
      pageSubtitle="Aggregert hendelses-strøm på tvers av admin, AI, connectors, bundles og ordre"
      nav={matrixcoreNav("aktivitet")}
      accent={accent}
      headerActions={
        <a
          href={buildUnifiedActivityCsvUrl(filters)}
          className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
          data-testid="btn-export-activity-csv"
        >
          ↧ Eksporter (CSV)
        </a>
      }
    >
      {query.error && (
        <ErrorBanner
          title="Kunne ikke hente aktivitets-loggen"
          detail={describeError(query.error)}
          onRetry={() => query.refetch()}
        />
      )}

      {isMasked && (
        <div
          className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 flex items-start gap-2"
          data-testid="banner-activity-masked"
          role="status"
        >
          <span className="text-amber-700 text-sm leading-5 mt-px" aria-hidden>⚠</span>
          <div className="text-[12px] text-amber-900 leading-5">
            <div className="font-medium">Maskert visning</div>
            <div>
              Personopplysninger som e-post, telefon, IP-adresser og kunde-IDer er skjult fordi du
              mangler tilgangen <span className="font-mono">audit:read</span>. Be en superadmin om
              å gi deg tilgang for å se ufiltrert PII.
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-4 gap-3" data-testid="kpi-row">
        <KpiCard accent={accent} label="HENDELSER" value={query.isLoading ? "…" : String(counts.total)} sub={`${total} totalt i utvalg`} icon="≡" />
        <KpiCard accent={accent} label="ADMIN" value={query.isLoading ? "…" : String(counts.admin)} sub="manuelle handlinger" icon="◉" />
        <KpiCard accent={accent} label="AI" value={query.isLoading ? "…" : String(counts.ai)} sub="model + forslag" icon="◇" />
        <KpiCard accent={accent} label="SYSTEM" value={query.isLoading ? "…" : String(counts.system)} sub="automatikk" icon="↻" />
      </div>

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <div className="grid grid-cols-12 gap-4">
        <Card title="Filtre" subtitle="Begrens hendelsesstrømmen" className="col-span-3">
          <div className="space-y-4 text-sm">
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block" htmlFor="activity-search">Søk</label>
              <input
                id="activity-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Handling, entitet, person…"
                className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                data-testid="input-activity-search"
              />
            </div>

            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block">Periode</label>
              <div className="space-y-1">
                {TIME_RANGES.map((t) => (
                  <label key={t.id} className="flex items-center gap-2 text-[12px] text-slate-700">
                    <input
                      type="radio"
                      name="time-range"
                      checked={timeRange === t.id}
                      onChange={() => setTimeRange(t.id)}
                      data-testid={`radio-time-${t.id}`}
                    />
                    <span>{t.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block">Kilde</label>
              <div className="space-y-1">
                {ALL_SOURCES.map((src) => (
                  <label key={src} className="flex items-center gap-2 text-[12px] text-slate-700" data-testid={`filter-source-${src}`}>
                    <input
                      type="checkbox"
                      checked={activeSources.has(src)}
                      onChange={() => toggleSource(src)}
                      className="rounded border-slate-300"
                      data-testid={`checkbox-source-${src}`}
                    />
                    <span
                      className="inline-block w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ background: SOURCE_COLOR[src] }}
                      aria-hidden
                    />
                    <span>{SOURCE_LABEL[src]}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block" htmlFor="activity-actor-type">Aktør-type</label>
              <select
                id="activity-actor-type"
                value={actorType}
                onChange={(e) => setActorType(e.target.value)}
                className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
                data-testid="select-actor-type"
              >
                <option value="">Alle</option>
                <option value="admin">Admin</option>
                <option value="system">System</option>
                <option value="ai">AI</option>
                <option value="connector">Connector</option>
                <option value="customer">Kunde</option>
              </select>
            </div>
          </div>
        </Card>

        <Card
          title="Hendelser"
          subtitle={query.isLoading ? "Laster …" : `${counts.total} av ${total} viste`}
          className={selected ? "col-span-5" : "col-span-9"}
        >
          {query.isLoading && <LoadingPanel label="Laster aktivitets-loggen …" />}
          {!query.isLoading && events.length === 0 && <AdminEmptyState />}
          {!query.isLoading && events.length > 0 && (
            <ul className="divide-y divide-slate-100" data-testid="list-activity">
              {events.map((e) => {
                const isSelected = e.id === selectedId;
                const farge = colorFor(e.actorLabel);
                const initialer = initialsFor(e.actorLabel);
                return (
                  <li
                    key={`${e.source}-${e.id}`}
                    className={`py-3 flex items-start gap-3 cursor-pointer hover:bg-slate-50 px-2 -mx-2 rounded ${isSelected ? "bg-cyan-50" : ""}`}
                    onClick={() => setSelectedId(isSelected ? null : e.id)}
                    data-testid={`row-activity-${e.id}`}
                  >
                    <div className="text-[11px] text-slate-500 font-mono whitespace-nowrap w-32 mt-1">
                      {formatDateTimeNb(e.occurredAt)}
                    </div>
                    <div
                      className="w-7 h-7 rounded-full grid place-items-center text-white text-[10px] font-semibold shrink-0"
                      style={{ background: farge }}
                      aria-label={e.actorLabel ?? ""}
                    >
                      {initialer}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className="text-sm font-medium text-slate-800 truncate">{e.actorLabel ?? "—"}</span>
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded text-white font-medium"
                          style={{ background: SOURCE_COLOR[e.source] }}
                          data-testid={`badge-source-${e.id}`}
                        >
                          {SOURCE_LABEL[e.source]}
                        </span>
                        <StatusPill tone={ACTOR_TONE[e.actorType] ?? "info"}>
                          {ACTOR_LABEL[e.actorType] ?? e.actorType}
                        </StatusPill>
                      </div>
                      <div className="text-[12px] text-slate-700 truncate">
                        <span className="font-mono text-slate-600">{e.action}</span>
                        {e.entityType && <span className="text-slate-500"> · {e.entityType}</span>}
                        {e.entityId && <span className="text-slate-400 font-mono"> #{e.entityId.slice(0, 8)}</span>}
                      </div>
                    </div>
                    <div className="text-right shrink-0 flex flex-col items-end gap-1">
                      <span className="text-[10px] font-mono text-slate-400">{e.ipAddress ?? "—"}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {selected && (
          <Card
            title="Hendelses-detaljer"
            subtitle={SOURCE_LABEL[selected.source]}
            className="col-span-4"
            action={
              <button
                className="text-[11px] text-slate-500 hover:text-slate-800"
                onClick={() => setSelectedId(null)}
                data-testid="btn-close-detail"
              >
                Lukk
              </button>
            }
          >
            <div className="space-y-3 text-[12px]">
              <DetailRow label="Tidspunkt" value={formatDateTimeNb(selected.occurredAt)} />
              <DetailRow label="Aktør" value={`${selected.actorLabel ?? "—"} (${ACTOR_LABEL[selected.actorType] ?? selected.actorType})`} />
              <DetailRow label="Handling" value={selected.action} mono />
              {selected.entityType && (
                <DetailRow
                  label="Entitet"
                  value={`${selected.entityType}${selected.entityId ? ` · ${selected.entityId}` : ""}${selected.entityLabel ? ` (${selected.entityLabel})` : ""}`}
                  mono
                />
              )}
              {selected.frontId && <DetailRow label="Front" value={selected.frontId} mono />}
              {selected.ipAddress && <DetailRow label="IP" value={selected.ipAddress} mono />}
              <DetailRow label="Sammendrag" value={selected.summary} />
              {selected.details && Object.keys(selected.details).length > 0 && (
                <div>
                  <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Detaljer</div>
                  <pre
                    className="text-[11px] bg-slate-50 border border-slate-200 rounded p-2 overflow-auto max-h-80 font-mono whitespace-pre-wrap break-all"
                    data-testid="text-activity-details"
                  >
                    {JSON.stringify(selected.details, null, 2)}
                  </pre>
                </div>
              )}
              {selected.entityType && selected.entityId && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Per-entitet historikk</div>
                  <a
                    href={`/admin/matrixcore/aktivitet?entityType=${encodeURIComponent(selected.entityType)}&entityId=${encodeURIComponent(selected.entityId)}`}
                    className="text-[11px] text-cyan-700 hover:text-cyan-900 underline"
                    data-testid="link-entity-history"
                  >
                    Vis alle hendelser for denne entiteten →
                  </a>
                </div>
              )}
            </div>
          </Card>
        )}
      </div>
    </NerveShell>
  );
}

function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-0.5">{label}</div>
      <div className={`text-slate-800 ${mono ? "font-mono text-[11px]" : ""}`} data-testid={`detail-${label.toLowerCase()}`}>
        {value}
      </div>
    </div>
  );
}
