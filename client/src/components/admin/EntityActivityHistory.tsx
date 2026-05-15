import {
  formatDateTimeNb,
  useUnifiedActivity,
  type ActivitySource,
  type UnifiedActivityEvent,
} from "@/hooks/useAdminApi";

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

const ACTOR_LABEL: Record<string, string> = {
  admin: "Admin",
  system: "System",
  ai: "AI",
  customer: "Kunde",
  connector: "Connector",
  unknown: "Ukjent",
};

function initials(s: string | null): string {
  if (!s) return "?";
  const parts = s.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function colorFor(s: string | null): string {
  if (!s) return "#94A3B8";
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  const hues = [200, 220, 260, 280, 320, 20, 40, 160, 180];
  return `hsl(${hues[hash % hues.length]}, 60%, 45%)`;
}

export interface EntityActivityHistoryProps {
  entityType: string;
  entityId: string | null | undefined;
  limit?: number;
  testIdPrefix?: string;
}

export function EntityActivityHistory({
  entityType,
  entityId,
  limit = 100,
  testIdPrefix = "entity-history",
}: EntityActivityHistoryProps) {
  const enabled = Boolean(entityId);
  const query = useUnifiedActivity(
    enabled ? { entityType, entityId: String(entityId), limit } : { entityType, entityId: "__disabled__", limit: 1 },
  );

  if (!enabled) {
    return (
      <div className="text-[12px] text-slate-500" data-testid={`${testIdPrefix}-missing-id`}>
        Mangler ID — kan ikke hente historikk.
      </div>
    );
  }

  if (query.isLoading) {
    return (
      <div className="text-[12px] text-slate-500" data-testid={`${testIdPrefix}-loading`}>
        Laster historikk…
      </div>
    );
  }

  if (query.error) {
    return (
      <div className="text-[12px] text-rose-600" data-testid={`${testIdPrefix}-error`}>
        Kunne ikke hente historikk.
      </div>
    );
  }

  const events: UnifiedActivityEvent[] = query.data?.events ?? [];
  const total = query.data?.total ?? events.length;

  if (events.length === 0) {
    return (
      <div className="text-[12px] text-slate-500" data-testid={`${testIdPrefix}-empty`}>
        Ingen hendelser registrert for denne entiteten ennå.
      </div>
    );
  }

  return (
    <div className="space-y-2" data-testid={`${testIdPrefix}-root`}>
      <div className="text-[11px] text-slate-500" data-testid={`${testIdPrefix}-count`}>
        {events.length} av {total} hendelser
      </div>
      <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md" data-testid={`${testIdPrefix}-list`}>
        {events.map((e) => {
          const farge = colorFor(e.actorLabel);
          const initialer = initials(e.actorLabel);
          return (
            <li
              key={`${e.source}-${e.id}`}
              className="px-3 py-2.5 flex items-start gap-3"
              data-testid={`${testIdPrefix}-row-${e.id}`}
            >
              <div className="text-[11px] text-slate-500 font-mono whitespace-nowrap w-32 mt-0.5">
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
                  <span className="text-[12px] font-medium text-slate-800 truncate">
                    {e.actorLabel ?? "—"}
                  </span>
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded text-white font-medium"
                    style={{ background: SOURCE_COLOR[e.source] }}
                  >
                    {SOURCE_LABEL[e.source]}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {ACTOR_LABEL[e.actorType] ?? e.actorType}
                  </span>
                </div>
                <div className="text-[12px] text-slate-700">
                  <span className="font-mono text-slate-600">{e.action}</span>
                </div>
                {e.summary && e.summary !== e.action && (
                  <div className="text-[11px] text-slate-500 mt-0.5">{e.summary}</div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default EntityActivityHistory;
