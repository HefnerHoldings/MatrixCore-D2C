import { useTranslation } from "react-i18next";
import type { ContentStats, ContentAutoFillTodayItem } from "@/hooks/useAdminApi";

export function StudioHeader({
  stats,
  isStatsSuccess,
  autoFillToday,
}: {
  stats: ContentStats | undefined;
  isStatsSuccess: boolean;
  autoFillToday: { count: number; items: ContentAutoFillTodayItem[] } | undefined;
}) {
  const { t } = useTranslation();
  return (
    <div>
      <div className="text-[22px] font-semibold text-slate-900" data-testid="text-studio-heading">
        Innholds-flyten
      </div>
      <div className="text-sm text-slate-500 mt-0.5" data-testid="text-studio-sub">
        {isStatsSuccess && stats
          ? t("innholdsStudio.statsTotalArticlesArtiklerTotalt", {
              totalArticles: stats.totalArticles,
              published: stats.published,
              drafts: stats.drafts,
              needsReview: stats.needsReview,
              queued: stats.queued,
            })
          : "Henter innholds-statistikk…"}
      </div>
      {autoFillToday && (
        <div className="mt-2 inline-flex items-center gap-2">
          <span
            className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200"
            title={
              autoFillToday.items.length > 0
                ? autoFillToday.items.slice(0, 5).map((it) => `• ${it.topic} (${it.source})`).join("\n")
                : "Ingen auto-fyll i dag"
            }
            data-testid="badge-autofill-today"
          >
            ⚡ Auto-fylt: {autoFillToday.count} i dag
          </span>
        </div>
      )}
    </div>
  );
}

export function UndoToast({
  newScheduledAt,
  onUndo,
  formatRel,
}: {
  newScheduledAt: string;
  onUndo: () => void;
  formatRel: (iso: string) => string;
}) {
  return (
    <div
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 bg-slate-900 text-white text-[12px] rounded-lg shadow-xl px-4 py-2.5"
      data-testid="toast-reschedule-undo"
      role="status"
      aria-live="polite"
    >
      <span data-testid="text-reschedule-undo-body">Flyttet til {formatRel(newScheduledAt)}</span>
      <span aria-hidden className="text-slate-500">·</span>
      <button
        type="button"
        onClick={onUndo}
        className="text-violet-300 hover:text-violet-200 font-semibold"
        data-testid="btn-reschedule-undo"
      >
        Angre
      </button>
    </div>
  );
}
