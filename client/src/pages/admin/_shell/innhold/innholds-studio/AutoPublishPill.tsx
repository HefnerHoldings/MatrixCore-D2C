import { useTranslation } from "react-i18next";
import i18n from "@/i18n";

export interface AutoPublishJob {
  name: string;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  ageMinutes: number | null;
  lastResult: string | null;
}

export function AutoPublishPill({ jobs }: { jobs: AutoPublishJob[] | null }) {
  const { t } = useTranslation();
  const job = jobs?.find((j) => j.name === "auto_publish") ?? null;
  if (!job || (!job.lastRunAt && !job.lastSuccessAt)) {
    return (
      <span
        className="text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-500"
        data-testid="pill-auto-publish"
        title={i18n.t("adminI18n.autoPublishPill.ikkeKjortEnna", "Auto-publish-jobben har ikke kjørt ennå i denne prosessen.")}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
        {i18n.t("adminI18n.autoPublishPill.venterPaForsteKjoring", "Auto-publish: venter på første kjøring")}
      </span>
    );
  }
  const isError = !!job.lastError;
  const stale = (job.ageMinutes ?? 0) > 30;
  const colour = isError
    ? "bg-rose-50 text-rose-700"
    : stale
      ? "bg-amber-50 text-amber-700"
      : "bg-emerald-50 text-emerald-700";
  const dot = isError ? "bg-rose-500" : stale ? "bg-amber-500" : "bg-emerald-500 animate-pulse";
  const label = isError
    ? t("innholdsStudio.autoPublish", { jobageMinutes__0: job.ageMinutes ?? 0 })
    : `Auto-publish: ok for ${job.ageMinutes ?? 0} min siden`;
  return (
    <span
      className={`text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-full ${colour}`}
      data-testid="pill-auto-publish"
      title={job.lastError ?? job.lastResult ?? i18n.t("adminI18n.autoPublishPill.kjoresAvScheduler", "Auto-publish-jobben kjøres av scheduleren.")}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  );
}
