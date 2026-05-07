import { useMemo } from "react";
import { Link } from "wouter";
import { useAuditLogs, type AuditLogEntry } from "@/hooks/useAdminApi";
import { LoadingPanel, ErrorBanner, describeError } from "./_states";

import { useTranslation } from "react-i18next";
type EventTone = "ok" | "info" | "warn" | "edit" | "sync" | "refund" | "mail" | "settings" | "login" | "tag" | "test";

type Event = {
  tid: string;
  icon: string;
  tone: EventTone;
  text: string;
  sub: string;
};

const dotBg: Record<EventTone, string> = {
  ok:       "bg-emerald-500",
  info:     "bg-blue-500",
  warn:     "bg-amber-500",
  edit:     "bg-violet-500",
  sync:     "bg-cyan-500",
  refund:   "bg-rose-400",
  mail:     "bg-sky-500",
  settings: "bg-slate-500",
  login:    "bg-indigo-500",
  tag:      "bg-amber-400",
  test:     "bg-pink-500",
};

function formatTid(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function classifyAction(action: string): { tone: EventTone; icon: string } {
  const a = action.toLowerCase();
  if (a.includes("login") || a.includes("logg_inn")) return { tone: "login", icon: "◉" };
  if (a.includes("refund") || a.includes("refusj")) return { tone: "refund", icon: "↶" };
  if (a.includes("sync") || a.includes("synk")) return { tone: "sync", icon: "↻" };
  if (a.includes("mail") || a.includes("epost") || a.includes("send")) return { tone: "mail", icon: "✉" };
  if (a.includes("setting") || a.includes("innstilling") || a.includes("config")) return { tone: "settings", icon: "⚙" };
  if (a.includes("tag") || a.includes("tagg")) return { tone: "tag", icon: "★" };
  if (a.includes("test")) return { tone: "test", icon: "◔" };
  if (a.includes("warn") || a.includes("alert") || a.includes("varsel")) return { tone: "warn", icon: "!" };
  if (a.includes("edit") || a.includes("update") || a.includes("oppdater") || a.includes("publi")) return { tone: "edit", icon: "✎" };
  if (a.includes("create") || a.includes("opprett") || a.includes("ny")) return { tone: "info", icon: "⊕" };
  if (a.includes("complete") || a.includes("paid") || a.includes("betalt") || a.includes("ok")) return { tone: "ok", icon: "✓" };
  return { tone: "info", icon: "•" };
}

function entryTilEvent(entry: AuditLogEntry): Event {
  const { tone, icon } = classifyAction(entry.action);
  const subParts: string[] = [];
  if (entry.adminUser) subParts.push(entry.adminUser);
  if (entry.entityType && entry.entityId) {
    subParts.push(`${entry.entityType} ${entry.entityId}`);
  } else if (entry.entityType) {
    subParts.push(entry.entityType);
  }
  return {
    tid: formatTid(entry.createdAt),
    icon,
    tone,
    text: entry.action,
    sub: subParts.length > 0 ? subParts.join(" — ") : "—",
  };
}

function FadedAdminBg() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200">
          <div className="p-3 space-y-2">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="h-5 bg-slate-100 rounded" />
            ))}
          </div>
        </div>
        <div className="flex-1 p-8 space-y-3">
          <div className="h-7 w-72 bg-slate-200 rounded" />
          <div className="h-4 w-96 bg-slate-100 rounded" />
          <div className="grid grid-cols-4 gap-3 mt-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-20 bg-white rounded border border-slate-200" />
            ))}
          </div>
          <div className="bg-white rounded border border-slate-200 mt-3 h-72" />
        </div>
      </div>
    </div>
  );
}

export default function AktivitetsPeek() {
  const auditQuery = useAuditLogs({ limit: 12 });
  const events: Event[] = useMemo(
    () => (auditQuery.data?.logs ?? []).map(entryTilEvent),
    [auditQuery.data],
  );
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedAdminBg />
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" />
      <aside
        className="absolute right-0 top-0 bottom-0 w-[380px] bg-white shadow-2xl border-l border-slate-200 z-10 flex flex-col"
        data-testid="drawer-aktivitets-peek"
      >
        <div className="px-5 py-4 border-b border-slate-200">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-base font-semibold text-slate-900">Siste aktivitet</div>
              <div className="text-[12px] text-slate-500 mt-0.5">{t("aktivitetsPeek:sanntidsStroemFraAlleHubs")}</div>
            </div>
            <button
              className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100"
              data-testid="btn-lukk-drawer"
            >
              Lukk
            </button>
          </div>
          <div className="mt-3">
            <button
              className="w-full flex items-center justify-between text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
              data-testid="select-aktivitets-filter"
            >
              <span className="text-slate-700 font-medium">Alle aktiviteter</span>
              <span className="text-slate-400">▤</span>
            </button>
            <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] text-slate-400">
              <span>Alle</span>
              <span>—</span>
              <span>Ordre</span>
              <span>—</span>
              <span>{t("aktivitetsPeek:kunder")}</span>
              <span>—</span>
              <span>Innhold</span>
              <span>—</span>
              <span>System</span>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {auditQuery.isLoading ? (
            <LoadingPanel label={t("aktivitetsPeek:lasterAktivitet")} />
          ) : auditQuery.isError ? (
            <ErrorBanner
              title="Kunne ikke laste aktivitet"
              detail={describeError(auditQuery.error)}
              onRetry={() => auditQuery.refetch()}
            />
          ) : events.length === 0 ? (
            <div
              className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-6 text-center"
              data-testid="empty-aktivitet"
            >
              <div className="text-2xl text-slate-300 mb-2" aria-hidden>◔</div>
              <div className="text-sm font-medium text-slate-700">
                Ingen aktivitet siste 24 timer
              </div>
              <div className="text-[12px] text-slate-500 mt-1">
                Hendelser vises her etter hvert som brukerne arbeider i admin-panelet.
              </div>
              <Link
                href="/admin/matrixcore/audit"
                className="inline-block mt-3 text-[12px] font-medium text-slate-700 underline underline-offset-2 hover:text-slate-900"
                data-testid="link-vis-full-audit"
              >
                Vis full audit-logg →
              </Link>
            </div>
          ) : (
            <ol className="relative" data-testid="list-aktivitets-events">
              <span aria-hidden className="absolute left-[7px] top-1 bottom-1 w-px bg-slate-200" />
              {events.map((e, i) => (
                <li
                  key={i}
                  className="relative pl-6 pb-4 last:pb-0"
                  data-testid={`event-${i}`}
                >
                  <span
                    className={`absolute left-0 top-1 w-3.5 h-3.5 rounded-full ring-2 ring-white grid place-items-center text-[8px] text-white ${dotBg[e.tone]}`}
                    aria-hidden
                  >
                    {e.icon}
                  </span>
                  <div className="flex items-baseline gap-2">
                    <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">{e.tid}</span>
                    <span className="text-[12.5px] text-slate-800 font-medium leading-snug" data-testid={`text-event-title-${i}`}>{e.text}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 ml-[34px] -indent-[34px] pl-[34px]">{e.sub}</div>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/60">
          <button
            className="w-full text-[12px] font-medium text-slate-700 border border-slate-200 bg-white rounded-md px-3 py-2 hover:bg-slate-50 flex items-center justify-center gap-1.5"
            data-testid="btn-vis-alle-aktiviteter"
          >
            Vis alle aktiviteter →
          </button>
        </div>
      </aside>
    </div>
  );
}
