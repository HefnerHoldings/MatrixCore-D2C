// Task #2266 — TimelinePanel: konsolidert tidslinje (audit + restart-events)
// med filter-chips og rollback-knapp på UPDATE/ROLLBACK-rader.
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { RotateCcw } from "lucide-react";
import { Card } from "../../shared/_shell";
import type { AuditEvent, TimelineFilter } from "./types";
import {
  canRollbackAction,
  classifyTimelineAction,
  formatRelative,
  formatTime,
} from "./helpers";

interface Props {
  events: AuditEvent[];
  restartEvents: AuditEvent[];
  onRollback: (eventId: string) => void;
  rollbackPending: boolean;
}

interface TLItem extends AuditEvent {
  kind: Exclude<TimelineFilter, "all">;
}

export function TimelinePanel({ events, restartEvents, onRollback, rollbackPending }: Props) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<TimelineFilter>("all");

  const merged = useMemo<TLItem[]>(() => {
    const all: TLItem[] = [
      ...restartEvents.map((e) => ({ ...e, kind: classifyTimelineAction(e.action) })),
      ...events.map((e) => ({ ...e, kind: classifyTimelineAction(e.action) })),
    ];
    const seen = new Set<string>();
    const unique = all.filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)));
    unique.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return unique;
  }, [events, restartEvents]);

  const filtered = filter === "all" ? merged : merged.filter((e) => e.kind === filter);

  const chips: { key: TimelineFilter; label: string }[] = [
    { key: "all", label: t("storefrontDeploy.filterAlle") },
    { key: "restart", label: t("storefrontDeploy.filterRestart") },
    { key: "config", label: t("storefrontDeploy.filterKonfig") },
    { key: "test", label: t("storefrontDeploy.filterTest") },
    { key: "health", label: t("storefrontDeploy.filterHelse") },
  ];

  return (
    <Card
      title={t("storefrontDeploy.tidslinje")}
      subtitle={t("storefrontDeploy.tidslinjeSubtitle")}
      action={
        <div className="flex flex-wrap gap-1.5" data-testid="container-timeline-filters">
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setFilter(c.key)}
              className={`text-[11px] px-2 py-1 border ${
                filter === c.key
                  ? "bg-stone-900 text-white border-stone-900"
                  : "bg-white text-stone-700 border-stone-300 hover:bg-stone-50"
              }`}
              data-testid={`chip-filter-${c.key}`}
            >
              {c.label}
            </button>
          ))}
        </div>
      }
    >
      {filtered.length === 0 ? (
        <div className="text-xs text-stone-500" data-testid="text-no-timeline-events">
          {t("storefrontDeploy.ingenTidslinjeHendelser")}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs" data-testid="table-timeline">
            <thead>
              <tr className="text-left text-stone-500 border-b border-stone-200">
                <th className="py-2 pr-3 font-medium">Når</th>
                <th className="py-2 pr-3 font-medium">Av</th>
                <th className="py-2 pr-3 font-medium">Handling</th>
                <th className="py-2 pr-3 font-medium">Detaljer</th>
                <th className="py-2 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((ev) => (
                <tr
                  key={ev.id}
                  className="border-b border-stone-100 align-top hover:bg-stone-50"
                  data-testid={`row-timeline-${ev.id}`}
                >
                  <td className="py-2 pr-3 text-stone-700 whitespace-nowrap font-mono text-[11px]">
                    {formatTime(ev.createdAt)}
                    <div className="text-[10px] text-stone-500">
                      {formatRelative(ev.createdAt)}
                    </div>
                  </td>
                  <td className="py-2 pr-3 text-stone-700 whitespace-nowrap">
                    {ev.adminUser ?? <span className="text-stone-400">—</span>}
                  </td>
                  <td className="py-2 pr-3 text-stone-700 whitespace-nowrap font-mono text-[11px]">
                    {ev.action.replace(/^storefront_deploy\./, "")}
                  </td>
                  <td className="py-2 pr-3 text-stone-600 font-mono text-[10px] break-words max-w-md">
                    {ev.details ? JSON.stringify(ev.details) : "—"}
                  </td>
                  <td className="py-2 whitespace-nowrap">
                    {canRollbackAction(ev.action) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(t("storefrontDeploy.rullTilbakeBekreft"))) {
                            onRollback(ev.id);
                          }
                        }}
                        disabled={rollbackPending}
                        className="inline-flex items-center gap-1 text-[11px] text-amber-700 hover:text-amber-900 disabled:opacity-50"
                        data-testid={`button-rollback-${ev.id}`}
                      >
                        <RotateCcw size={12} />
                        {t("storefrontDeploy.rullTilbake")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
