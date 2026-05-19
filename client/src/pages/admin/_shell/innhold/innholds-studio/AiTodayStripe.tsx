import { useTranslation } from "react-i18next";
import { Card, StatusPill } from "../../shared/_shell";
import type { AiActivityItem } from "@/hooks/useAdminApi";
import { formatRelative } from "@/hooks/useAdminApi";
import { StateNote, formatRevertWindow } from "./helpers";
import i18n from "@/i18n";

export function AiTodayStripe({
  items,
  onRevert,
  pendingRevertId,
}: {
  items: AiActivityItem[];
  onRevert: (item: AiActivityItem) => void;
  pendingRevertId: string | null;
}) {
  const { t } = useTranslation();
  if (items.length === 0) {
    return (
      <Card title={i18n.t("adminI18n.aiTodayStripe.title", "AI har gjort i dag")} subtitle={i18n.t("adminI18n.aiTodayStripe.subtitle", "Siste 24 timer — utførte co-pilot-handlinger")}>
        <StateNote testId="state-ai-today-empty">
          {i18n.t("adminI18n.aiTodayStripe.ingenHandlinger", "Ingen AI-handlinger utført siste 24 timer. Co-piloten venter på godkjente forslag.")}
        </StateNote>
      </Card>
    );
  }
  return (
    <Card title="AI har gjort i dag" subtitle={t("innholdsStudio.utfoerteCo", { itemslength: items.length })}>
      <ul className="space-y-2" data-testid="list-ai-today">
        {items.map((it) => (
          <li
            key={it.id}
            className="flex items-start justify-between gap-3 border border-slate-100 rounded p-2.5"
            data-testid={`row-ai-activity-${it.id}`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded bg-violet-50 text-violet-600 grid place-items-center text-[11px] shrink-0">
                  ✦
                </span>
                <div className="text-sm font-medium text-slate-800 truncate">{it.title}</div>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate">{it.consequenceText}</div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                {it.executedAt ? formatRelative(it.executedAt) : "ukjent tidspunkt"}
                {it.status === "reverted" && " · rullet tilbake"}
              </div>
            </div>
            {it.revertable ? (
              <button
                type="button"
                onClick={() => onRevert(it)}
                disabled={pendingRevertId === it.id}
                className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50 disabled:opacity-50 shrink-0"
                data-testid={`btn-revert-${it.id}`}
              >
                {pendingRevertId === it.id
                  ? "Ruller tilbake…"
                  : t("innholdsStudio.rullTilbake", { formatRevertWindowit: formatRevertWindow(it.revertWindowRemainingMs) })}
              </button>
            ) : (
              <StatusPill tone={it.status === "reverted" ? "neutral" : "info"}>
                {it.status === "reverted" ? "Tilbakerullet" : "Bekreftet"}
              </StatusPill>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
