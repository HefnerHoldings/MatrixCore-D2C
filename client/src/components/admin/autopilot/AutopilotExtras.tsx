// Task #2382 (sub-step 6) — Autopilot Oversikt-utvidelser
//
// Tre kort som kan limes inn i InnholdsAutomatikk-siden:
//   - AcceptedSuggestionsCard: liste over AI-forslag som ble godtatt
//   - ScheduledRunsQueueCard: planlagte/dispatching/feilede kjøringer
//   - ScheduledRunsCalendarCard: enkel uke-kalender med wizard-knapp
import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Calendar, ListChecks, Sparkles, Plus } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { useViewportPolling } from "@/hooks/useViewportPolling";

interface AcceptedSuggestion {
  id: string;
  articleId: string | null;
  articleTitle: string | null;
  articleSlug: string | null;
  action: string;
  suggestionType: string | null;
  suggestionPreview: string | null;
  createdAt: string;
}

export function AcceptedSuggestionsCard() {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const containerRef = useRef<HTMLDivElement>(null);
  const interval = useViewportPolling(containerRef, 60000);
  const { data, isLoading } = useQuery<{ suggestions: AcceptedSuggestion[] }>({
    queryKey: ["autopilot-accepted-suggestions"],
    queryFn: () => apiRequest("/api/admin/autopilot/accepted-suggestions?days=14"),
    refetchInterval: interval,
  });
  const suggestions = data?.suggestions ?? [];
  return (
    <div ref={containerRef} className="border border-stone-200 bg-white" data-testid="card-accepted-suggestions">
      <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
        <Sparkles size={14} className="text-stone-700" />
        <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">
          {t("autopilot.accepted.title", "Aksepterte forslag (14 d) — {{count}}", { count: suggestions.length })}
        </span>
      </div>
      <div className="max-h-[360px] overflow-y-auto">
        {isLoading ? (
          <div className="px-4 py-6 text-xs text-stone-400">
            {t("autopilot.accepted.loading", "Laster…")}
          </div>
        ) : suggestions.length === 0 ? (
          <div className="px-4 py-6 text-xs text-stone-400" data-testid="text-accepted-empty">
            {t("autopilot.accepted.empty", "Ingen aksepterte forslag i perioden.")}
          </div>
        ) : (
          <ul>
            {suggestions.map((s) => (
              <li
                key={s.id}
                className="px-4 py-2 border-b border-stone-100 hover:bg-stone-50 cursor-pointer"
                onClick={() => s.articleId && setLocation(`/admin/article-hub/${s.articleId}`)}
                data-testid={`item-accepted-${s.id}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-stone-900 truncate">
                    {s.articleTitle ?? s.action}
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-stone-400 shrink-0">
                    {s.suggestionType ?? s.action}
                  </span>
                </div>
                {s.suggestionPreview && (
                  <div className="text-[11px] text-stone-500 mt-0.5 line-clamp-2">{s.suggestionPreview}</div>
                )}
                <div className="text-[10px] text-stone-400 mt-0.5">
                  {new Date(s.createdAt).toLocaleString("nb-NO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

interface QueuedRun {
  id: string;
  status: string;
  mode: string | null;
  scheduledFor: string | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
}

const STATUS_TONE: Record<string, string> = {
  scheduled: "bg-blue-50 text-blue-700 border-blue-200",
  dispatching: "bg-amber-50 text-amber-700 border-amber-200",
  running: "bg-amber-50 text-amber-700 border-amber-200",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  failed: "bg-red-50 text-red-700 border-red-200",
};

export function ScheduledRunsQueueCard() {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const interval = useViewportPolling(containerRef, 30000);
  const { data, isLoading } = useQuery<{ runs: QueuedRun[] }>({
    queryKey: ["autopilot-queue"],
    queryFn: () => apiRequest("/api/admin/autopilot/queue?limit=40"),
    refetchInterval: interval,
  });
  const runs = data?.runs ?? [];
  return (
    <div ref={containerRef} className="border border-stone-200 bg-white" data-testid="card-scheduled-runs-queue">
      <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
        <ListChecks size={14} className="text-stone-700" />
        <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">
          {t("autopilot.queue.title", "Planlagte kjøringer ({{count}})", { count: runs.length })}
        </span>
      </div>
      <div className="max-h-[360px] overflow-y-auto">
        {isLoading ? (
          <div className="px-4 py-6 text-xs text-stone-400">
            {t("autopilot.queue.loading", "Laster…")}
          </div>
        ) : runs.length === 0 ? (
          <div className="px-4 py-6 text-xs text-stone-400" data-testid="text-queue-empty">
            {t("autopilot.queue.empty", "Ingen planlagte kjøringer.")}
          </div>
        ) : (
          <ul>
            {runs.map((r) => (
              <li
                key={r.id}
                className="px-4 py-2 border-b border-stone-100"
                data-testid={`item-queued-run-${r.id}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-stone-900">
                    {r.mode ?? "—"}
                  </span>
                  <span className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 border ${STATUS_TONE[r.status] ?? "bg-stone-50 text-stone-700 border-stone-200"}`}>
                    {r.status}
                  </span>
                </div>
                <div className="text-[10px] text-stone-500 mt-0.5">
                  {r.scheduledFor
                    ? t("autopilot.queue.scheduledFor", "Planlagt {{date}}", {
                        date: new Date(r.scheduledFor).toLocaleString("nb-NO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }),
                      })
                    : t("autopilot.queue.noSchedule", "Ingen planlagt tid")}
                </div>
                {r.errorMessage && (
                  <div className="text-[10px] text-red-600 mt-0.5 truncate" data-testid={`text-queue-error-${r.id}`}>
                    {r.errorMessage}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function ScheduledRunsCalendarCard() {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const containerRef = useRef<HTMLDivElement>(null);
  const interval = useViewportPolling(containerRef, 60000);
  const { data } = useQuery<{ runs: QueuedRun[] }>({
    queryKey: ["autopilot-queue-calendar"],
    queryFn: () => apiRequest("/api/admin/autopilot/queue?limit=200"),
    refetchInterval: interval,
  });
  const runs = data?.runs ?? [];

  // Lag uke-grid for de neste 7 dagene.
  const weekDays = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const days: Array<{ date: Date; runs: QueuedRun[] }> = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const dayRuns = runs.filter((r) => {
        if (!r.scheduledFor) return false;
        const rd = new Date(r.scheduledFor);
        return rd.getFullYear() === d.getFullYear() && rd.getMonth() === d.getMonth() && rd.getDate() === d.getDate();
      });
      days.push({ date: d, runs: dayRuns });
    }
    return days;
  }, [runs]);

  return (
    <div ref={containerRef} className="border border-stone-200 bg-white" data-testid="card-scheduled-runs-calendar">
      <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-stone-700">
          <Calendar size={14} className="text-stone-700" />
          {t("autopilot.calendar.title", "Kalender (7 d)")}
        </span>
        <button
          type="button"
          onClick={() => setLocation("/admin/innhold/content-plan/wizard")}
          className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider px-2 py-1 bg-[#D4AF37] text-stone-900 hover:bg-[#C4A030]"
          data-testid="button-open-content-wizard"
        >
          <Plus size={11} />
          {t("autopilot.calendar.openWizard", "Ny plan-wizard")}
        </button>
      </div>
      <div className="grid grid-cols-7 gap-px bg-stone-100">
        {weekDays.map((d, idx) => (
          <div
            key={idx}
            className="bg-white p-2 min-h-[88px]"
            data-testid={`calendar-day-${idx}`}
          >
            <div className="text-[10px] uppercase tracking-wider text-stone-400">
              {d.date.toLocaleDateString("nb-NO", { weekday: "short", day: "2-digit" })}
            </div>
            <div className="mt-1 space-y-0.5">
              {d.runs.length === 0 ? (
                <span className="text-[10px] text-stone-300">—</span>
              ) : (
                d.runs.slice(0, 4).map((r) => (
                  <div
                    key={r.id}
                    className={`text-[10px] truncate px-1 py-0.5 border ${STATUS_TONE[r.status] ?? "bg-stone-50 text-stone-700 border-stone-200"}`}
                    title={`${r.mode} · ${r.status}`}
                    data-testid={`calendar-run-${r.id}`}
                  >
                    {r.mode ?? "run"}
                  </div>
                ))
              )}
              {d.runs.length > 4 && (
                <div className="text-[10px] text-stone-400">+{d.runs.length - 4}</div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
