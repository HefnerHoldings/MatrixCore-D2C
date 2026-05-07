import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { History, PauseCircle, PlayCircle, AlertOctagon, Filter } from "lucide-react";

// Task #1606 — Stabilt anker som orb-varselet (notifyRepushAutoPaused)
// lenker til via `#repush-audit-log`. Vi eksporterer slik at andre kan
// gjenbruke samme verdi for å bygge dyplenker.
export const REPUSH_AUDIT_LOG_ANCHOR = "repush-audit-log";

export interface RepushAuditLogEntry {
  id: string;
  createdAt: string | null;
  action: string;
  adminUser: string;
  adminUserName: string | null;
  details: Record<string, unknown> | null;
}

interface Props {
  entries: RepushAuditLogEntry[];
  testId?: string;
}

function formatWhen(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function describeEntry(
  entry: RepushAuditLogEntry,
  t: (key: string, defaultValue: string, opts?: Record<string, unknown>) => string,
): {
  label: string;
  detail: string | null;
  icon: typeof PauseCircle;
  iconClass: string;
} {
  const det = entry.details ?? {};
  if (entry.action === "cross_front_auto_repush_pause_toggle") {
    const paused = det.paused === true;
    return paused
      ? {
          label: t("workflow.repushAudit.entries.pauseOff.label", "Auto-sync pauset"),
          detail: t("workflow.repushAudit.entries.pauseOff.detail", "Re-push til andre fronter er stoppet inntil videre."),
          icon: PauseCircle,
          iconClass: "text-amber-600",
        }
      : {
          label: t("workflow.repushAudit.entries.pauseOn.label", t("repushAuditLogPanel:autoSyncSkruddPaaIgjen")),
          detail: t("workflow.repushAudit.entries.pauseOn.detail", t("repushAuditLogPanel:rePushTilAndreFronter")),
          icon: PlayCircle,
          iconClass: "text-emerald-600",
        };
  }
  if (entry.action === "cross_front_repush_auto_paused") {
    const skipped = typeof det.skippedCount === "number" ? det.skippedCount : null;
    const reason = typeof det.reason === "string" ? det.reason : null;
    const reasonText =
      reason === "source_paused"
        ? t("workflow.repushAudit.entries.autoPaused.reasonSourcePaused", "kilden var pauset")
        : reason
        ? t("workflow.repushAudit.entries.autoPaused.reasonOther", t("repushAuditLogPanel:aarsakReason"), { reason })
        : null;
    const skipText =
      skipped !== null
        ? t("workflow.repushAudit.entries.autoPaused.skipped", "{{count}} planlagt re-push hoppet over", { count: skipped })
        : t("workflow.repushAudit.entries.autoPaused.skippedDefault", "Planlagte re-push hoppet over");
    return {
      label: t("workflow.repushAudit.entries.autoPaused.label", "Re-push hoppet over automatisk"),
      detail: reasonText ? `${skipText} (${reasonText}).` : `${skipText}.`,
      icon: AlertOctagon,
      iconClass: "text-amber-700",
    };
  }
  return {
    label: entry.action,
    detail: null,
    icon: History,
    iconClass: "text-stone-500",
  };
}

export function RepushAuditLogPanel({ entries, testId = "panel-repush-audit-log" }: Props) {
  const { t } = useTranslation();
  const [onlyPause, setOnlyPause] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);

  // Task #1606 — Når orb-varselet (notifyRepushAutoPaused) lenker hit
  // med `#repush-audit-log`, sørg for at panelet faktisk scrolles inn i
  // synsfeltet. Vi venter én tick slik at lazy-lastet hub-innhold
  // rekker å rendre før vi skroller.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const tryScroll = () => {
      if (window.location.hash !== `#${REPUSH_AUDIT_LOG_ANCHOR}`) return;
      const el = sectionRef.current;
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    const t = window.setTimeout(tryScroll, 50);
    window.addEventListener("hashchange", tryScroll);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("hashchange", tryScroll);
    };
  }, []);

  const filtered = useMemo(() => {
    if (!onlyPause) return entries;
    return entries.filter(
      e =>
        e.action === "cross_front_auto_repush_pause_toggle" ||
        e.action === "cross_front_repush_auto_paused"
    );
  }, [entries, onlyPause]);

  return (
    <section
      ref={sectionRef}
      id={REPUSH_AUDIT_LOG_ANCHOR}
      className="bg-white border border-stone-200 p-4 scroll-mt-4"
      data-testid={testId}
    >
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-[10px] uppercase tracking-wide text-stone-400 font-medium flex items-center gap-1.5">
          <History size={12} className="text-stone-500" /> {t("workflow.repushAudit.panelTitle", "Auto-sync sporing")}
        </h3>
        {entries.length > 0 && (
          <button
            type="button"
            onClick={() => setOnlyPause(v => !v)}
            className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 border ${
              onlyPause
                ? "border-amber-300 bg-amber-50 text-amber-800"
                : "border-stone-200 text-stone-500 hover:border-stone-400"
            }`}
            data-testid="chip-filter-pause-events"
            title={t("workflow.repushAudit.filter.tooltip", "Vis kun pause-/auto-paused-hendelser")}
          >
            <Filter size={10} /> {t("workflow.repushAudit.filter.pauseEvents", "Pause-hendelser")}
          </button>
        )}
      </div>
      {filtered.length === 0 ? (
        <p className="text-[11px] text-stone-500" data-testid="text-repush-audit-empty">
          {entries.length === 0
            ? t("workflow.repushAudit.emptyAll", t("repushAuditLogPanel:ingenPauseEllerAutoSync"))
            : t("workflow.repushAudit.emptyFilter", "Ingen hendelser som matcher filteret.")}
        </p>
      ) : (
        <ul className="space-y-2.5">
          {filtered.map(entry => {
            const { label, detail, icon: Icon, iconClass } = describeEntry(entry, t);
            const who = entry.adminUserName || entry.adminUser || "system";
            return (
              <li
                key={entry.id}
                className="text-[11px] text-stone-600 border-l-2 border-stone-200 pl-2"
                data-testid={`row-repush-audit-${entry.id}`}
              >
                <div className="flex items-start gap-1.5 text-stone-800">
                  <Icon size={12} className={`shrink-0 mt-0.5 ${iconClass}`} />
                  <span className="font-medium" data-testid={`text-repush-audit-label-${entry.id}`}>
                    {label}
                  </span>
                </div>
                {detail && (
                  <div className="text-stone-600 mt-0.5 ml-[18px]" data-testid={`text-repush-audit-detail-${entry.id}`}>
                    {detail}
                  </div>
                )}
                <div className="text-stone-500 mt-0.5 ml-[18px]">
                  <span data-testid={`text-repush-audit-user-${entry.id}`}>{who}</span>
                  <span className="mx-1">·</span>
                  <span data-testid={`text-repush-audit-when-${entry.id}`}>{formatWhen(entry.createdAt)}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
