// Task #2061 — Tidslinje av retur-hendelser for én withdrawal-sak.
// Henter `/api/admin/withdrawals/:id/timeline` og viser audit-, ordre-
// og status-hendelser i kronologisk rekkefølge. Komponenten brukes i
// utvidet rad i Returbehandling (Tidslinje- og Support-fane).
// Task #2066 — Filter-bar (kilde-checkboxer + fritekstsøk) over tidslinjen.

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchJson } from "@/hooks/useAdminApi";
import i18n from "@/i18n";

export interface ReturnTimelineItem {
  at: string;
  source: "audit" | "order_event" | "subscription_event" | "withdrawal_status";
  action: string;
  details: unknown;
  adminUser: string | null;
}

export interface ReturnSupportThread {
  id: string;
  subject: string | null;
  status: string;
  priority: string;
  channel: string;
  createdAt: string;
  resolvedAt: string | null;
  messages: Array<{
    id: string;
    direction: string;
    channel: string;
    body: string;
    sender: string | null;
    createdAt: string;
  }>;
}

export interface ReturnTimelineResponse {
  withdrawalId: string;
  items: ReturnTimelineItem[];
  supportThread: ReturnSupportThread | null;
}

export function useReturnTimeline(withdrawalId: string) {
  return useQuery<ReturnTimelineResponse>({
    queryKey: ["/api/admin/withdrawals", withdrawalId, "timeline"],
    queryFn: () => fetchJson<ReturnTimelineResponse>(`/api/admin/withdrawals/${withdrawalId}/timeline`),
    staleTime: 30_000,
  });
}

const sourceTone: Record<ReturnTimelineItem["source"], string> = {
  audit: "bg-blue-100 text-blue-800",
  order_event: "bg-violet-100 text-violet-800",
  subscription_event: "bg-amber-100 text-amber-800",
  withdrawal_status: "bg-emerald-100 text-emerald-800",
};

const sourceLabel: Record<ReturnTimelineItem["source"], string> = {
  audit: "Audit",
  order_event: "Ordre",
  subscription_event: "Abonnement",
  withdrawal_status: "Status",
};

const ALL_SOURCES: ReturnTimelineItem["source"][] = [
  "audit",
  "order_event",
  "subscription_event",
  "withdrawal_status",
];

function fmt(at: string): string {
  try {
    return new Date(at).toLocaleString("nb-NO", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return at;
  }
}

function detailsText(d: unknown): string | null {
  if (!d || typeof d !== "object") return null;
  try {
    const s = JSON.stringify(d);
    if (s === "{}" || s === "null") return null;
    return s.length > 240 ? s.slice(0, 240) + "…" : s;
  } catch {
    return null;
  }
}

function detailsRaw(d: unknown): string {
  if (!d || typeof d !== "object") return "";
  try {
    return JSON.stringify(d);
  } catch {
    return "";
  }
}

export function ReturnAuditTimeline({ withdrawalId }: { withdrawalId: string }) {
  const q = useReturnTimeline(withdrawalId);
  const [enabledSources, setEnabledSources] = useState<Set<ReturnTimelineItem["source"]>>(
    () => new Set(ALL_SOURCES),
  );
  const [search, setSearch] = useState("");

  const items = q.data?.items ?? [];
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter((it) => {
      if (!enabledSources.has(it.source)) return false;
      if (!needle) return true;
      const haystack = [
        it.action,
        it.adminUser ?? "",
        detailsRaw(it.details),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [items, enabledSources, search]);

  if (q.isLoading) {
    return (
      <div className="text-[11px] text-slate-500" data-testid={`return-timeline-loading-${withdrawalId}`}>
        Laster tidslinje …
      </div>
    );
  }
  if (q.isError) {
    return (
      <div className="text-[11px] text-rose-600" data-testid={`return-timeline-error-${withdrawalId}`}>
        {i18n.t("adminI18n.returnAuditTimeline.feilHenteTidslinje", "Klarte ikke å hente tidslinje:")} {(q.error as Error).message}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="text-[11px] text-slate-500" data-testid={`return-timeline-empty-${withdrawalId}`}>
        {i18n.t("adminI18n.returnAuditTimeline.ingenHendelser", "Ingen hendelser registrert ennå.")}
      </div>
    );
  }

  const toggle = (src: ReturnTimelineItem["source"]) => {
    setEnabledSources((prev) => {
      const next = new Set(prev);
      if (next.has(src)) next.delete(src);
      else next.add(src);
      return next;
    });
  };

  return (
    <div className="space-y-2">
      <div
        className="flex flex-wrap items-center gap-2 pb-1.5 border-b border-slate-100"
        data-testid={`return-timeline-filters-${withdrawalId}`}
      >
        {ALL_SOURCES.map((src) => {
          const active = enabledSources.has(src);
          return (
            <label
              key={src}
              className={`flex items-center gap-1 text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded cursor-pointer select-none ${
                active ? sourceTone[src] : "bg-slate-50 text-slate-400"
              }`}
              data-testid={`return-timeline-filter-source-${withdrawalId}-${src}`}
            >
              <input
                type="checkbox"
                className="w-3 h-3"
                checked={active}
                onChange={() => toggle(src)}
                data-testid={`checkbox-return-timeline-source-${withdrawalId}-${src}`}
              />
              {sourceLabel[src]}
            </label>
          );
        })}
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Søk i hendelser …"
          className="ml-auto text-[11px] border border-slate-200 rounded px-2 py-0.5 min-w-[160px]"
          data-testid={`input-return-timeline-search-${withdrawalId}`}
        />
      </div>

      {filtered.length === 0 ? (
        <div
          className="text-[11px] text-slate-500"
          data-testid={`return-timeline-filtered-empty-${withdrawalId}`}
        >
          Ingen hendelser matcher filteret.
        </div>
      ) : (
        <ol
          className="relative border-l border-slate-200 pl-4 space-y-2"
          data-testid={`return-timeline-${withdrawalId}`}
        >
          {filtered.map((it, idx) => {
            const tone = sourceTone[it.source] ?? "bg-slate-100 text-slate-700";
            const label = sourceLabel[it.source] ?? it.source;
            const details = detailsText(it.details);
            return (
              <li
                key={`${it.source}-${idx}-${it.at}`}
                className="relative"
                data-testid={`return-timeline-item-${withdrawalId}-${idx}`}
              >
                <span className="absolute -left-[19px] top-1.5 w-2 h-2 rounded-full bg-slate-300" aria-hidden />
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded ${tone}`}>{label}</span>
                  <span className="text-[12px] font-medium text-slate-800">{it.action}</span>
                  <span className="text-[10px] text-slate-500">{fmt(it.at)}</span>
                  {it.adminUser && (
                    <span className="text-[10px] text-slate-500">
                      · {it.adminUser}
                    </span>
                  )}
                </div>
                {details && (
                  <div
                    className="mt-0.5 text-[11px] text-slate-500 font-mono whitespace-pre-wrap break-words"
                    data-testid={`return-timeline-details-${withdrawalId}-${idx}`}
                  >
                    {details}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

export function ReturnSupportThreadPanel({ withdrawalId }: { withdrawalId: string }) {
  const q = useReturnTimeline(withdrawalId);

  if (q.isLoading) {
    return (
      <div className="text-[11px] text-slate-500" data-testid={`return-support-loading-${withdrawalId}`}>
        {i18n.t("adminI18n.returnAuditTimeline.lasterStotteTraad", "Laster støtte-tråd …")}
      </div>
    );
  }
  if (q.isError) {
    return (
      <div className="text-[11px] text-rose-600" data-testid={`return-support-error-${withdrawalId}`}>
        {i18n.t("adminI18n.returnAuditTimeline.feilHenteStotteTraad", "Klarte ikke å hente støtte-tråd:")} {(q.error as Error).message}
      </div>
    );
  }

  const thread = q.data?.supportThread ?? null;
  if (!thread) {
    return (
      <div className="text-[11px] text-slate-500" data-testid={`return-support-empty-${withdrawalId}`}>
        {i18n.t("adminI18n.returnAuditTimeline.ingenKundeserviceTraad", "Ingen kundeservice-tråd er knyttet til denne saken.")}
      </div>
    );
  }

  return (
    <div className="space-y-2" data-testid={`return-support-${withdrawalId}`}>
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-[12px] font-semibold text-slate-800">
          {thread.subject || "Sak uten emne"}
        </span>
        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
          {thread.status}
        </span>
        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
          {thread.priority}
        </span>
        <span className="text-[10px] text-slate-500">{thread.channel}</span>
        <a
          href={`/admin/kundeservice/innboks?thread=${encodeURIComponent(thread.id)}`}
          className="ml-auto text-[11px] text-blue-700 hover:underline"
          data-testid={`link-open-support-thread-${withdrawalId}`}
        >
          {i18n.t("adminI18n.returnAuditTimeline.apneInnboks", "Åpne i Innboks →")}
        </a>
      </div>
      {thread.messages.length === 0 ? (
        <div className="text-[11px] text-slate-500">{i18n.t("adminI18n.returnAuditTimeline.ingenMeldinger", "Ingen meldinger i tråden ennå.")}</div>
      ) : (
        <ul className="space-y-1.5">
          {thread.messages.map((m) => (
            <li
              key={m.id}
              className={`text-[12px] rounded border px-2 py-1.5 ${
                m.direction === "in"
                  ? "bg-white border-slate-200"
                  : "bg-slate-50 border-slate-200"
              }`}
              data-testid={`return-support-message-${m.id}`}
            >
              <div className="flex items-baseline gap-2 text-[10px] text-slate-500">
                <span className="font-medium uppercase tracking-wider">
                  {m.direction === "in" ? "Kunde" : "Agent"}
                </span>
                <span>{m.channel}</span>
                {m.sender && <span>· {m.sender}</span>}
                <span className="ml-auto">{fmt(m.createdAt)}</span>
              </div>
              <div className="mt-0.5 whitespace-pre-wrap text-slate-800">{m.body}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
