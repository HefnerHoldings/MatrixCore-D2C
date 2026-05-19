// Task #2061 — Tidslinje av retur-hendelser for én withdrawal-sak.
// Henter `/api/admin/withdrawals/:id/timeline` og viser audit-, ordre-
// og status-hendelser i kronologisk rekkefølge. Komponenten brukes i
// utvidet rad i Returbehandling (Tidslinje- og Support-fane).
// Task #2066 — Filter-bar (kilde-checkboxer + fritekstsøk) over tidslinjen.

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchJson,
  useDismissSupportAiDraft,
  useGenerateSupportAiDraft,
  useSendSupportReply,
} from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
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
  metadata?: {
    aiDraft?: {
      body?: string;
      basedOnMessageId?: string;
      generatedAt?: string;
      model?: string;
      dismissedForMessageId?: string | null;
    };
  };
  messages: Array<{
    id: string;
    direction: string;
    channel: string;
    body: string;
    sender: string | null;
    createdAt: string;
    attachments?: Array<{ filename: string; objectPath: string; size?: number; contentType?: string | null }>;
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

type DraftAttachment = {
  id: string;
  filename: string;
  size: number;
  contentType: string;
  objectPath: string;
  uploading: boolean;
  error?: string;
};

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function ReturnSupportThreadPanel({ withdrawalId }: { withdrawalId: string }) {
  const q = useReturnTimeline(withdrawalId);
  const qc = useQueryClient();
  const thread = q.data?.supportThread ?? null;
  const threadId = thread?.id ?? null;
  const channel: "email" | "sms" = thread?.channel === "sms" ? "sms" : "email";
  const lastInbound = thread
    ? [...thread.messages].reverse().find((m) => m.direction === "in") ?? null
    : null;
  const lastInboundId = lastInbound?.id ?? null;

  // Task #2164 — AI-utkast i Support-fanen i Returbehandling. Bruker
  // samme `/ai-draft`-rute som Innboks (cachet per siste inbound-melding
  // i thread.metadata.aiDraft), fyller textareaen og lar admin redigere
  // før send.
  // Task #2591 — Avvis utkast + Generer på nytt (samme mønster som
  // SakDetaljDrawer i Innboks).
  const aiDraftM = useGenerateSupportAiDraft(threadId);
  const aiDismissM = useDismissSupportAiDraft(threadId);
  const sendReplyM = useSendSupportReply();
  const [draft, setDraft] = useState("");
  const [aiDraftSourceId, setAiDraftSourceId] = useState<string | null>(null);
  const [aiBanner, setAiBanner] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const [sendBanner, setSendBanner] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Når tråden eller siste inbound-melding endres, nullstill draft- og
  // vedleggs-state så vi ikke etterlater et utdatert AI-utkast i textareaen.
  useEffect(() => {
    setDraft("");
    setAiDraftSourceId(null);
    setAiBanner(null);
    setSendBanner(null);
    setAttachments([]);
  }, [threadId, lastInboundId]);

  // Hvis agenten avviser utkastet må vi nullstille mutation-state
  // — ellers vil `aiDraftM.data` fortsatt eksistere når vi avgjør om
  // utkastet er avvist for siste inbound.
  const aiDraftReset = aiDraftM.reset;
  useEffect(() => {
    if (aiDismissM.isSuccess) {
      aiDraftReset();
      setDraft("");
      setAiDraftSourceId(null);
    }
  }, [aiDismissM.isSuccess, aiDraftReset]);

  const cachedAiDraft = thread?.metadata?.aiDraft;
  const freshDraftForLast = lastInboundId != null
    && aiDraftM.data?.basedOnMessageId === lastInboundId;
  const dismissedOnServer = lastInboundId != null
    && cachedAiDraft?.dismissedForMessageId === lastInboundId;
  const aiDismissedForLast = !freshDraftForLast
    && (dismissedOnServer || aiDismissM.isPending || aiDismissM.isSuccess);

  function handleDismiss() {
    if (!threadId || !lastInboundId) return;
    setAiBanner(null);
    aiDismissM.mutate(undefined, {
      onSuccess: () => {
        setDraft("");
        setAiDraftSourceId(null);
        setAiBanner({ kind: "ok", msg: "AI-utkastet er avvist." });
      },
      onError: (err) => {
        setAiBanner({ kind: "err", msg: (err as Error).message || "Klarte ikke å avvise utkast." });
      },
    });
  }

  function handleRegenerate() {
    if (!threadId || !lastInboundId) return;
    setAiBanner(null);
    aiDismissM.reset();
    aiDraftM.mutate({ force: true }, {
      onSuccess: (data) => {
        setDraft(data.draft);
        setAiDraftSourceId(data.basedOnMessageId);
        setAiBanner({ kind: "ok", msg: "Genererte nytt AI-utkast." });
      },
      onError: (err) => {
        setAiBanner({ kind: "err", msg: (err as Error).message || "Klarte ikke å generere utkast." });
      },
    });
  }

  async function handleAttachFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const item: DraftAttachment = {
        id: localId,
        filename: file.name,
        size: file.size,
        contentType: file.type || "application/octet-stream",
        objectPath: "",
        uploading: true,
      };
      setAttachments((prev) => [...prev, item]);
      const totalAfter = attachments.reduce((s, a) => s + a.size, 0) + file.size;
      if (totalAfter > MAX_ATTACHMENT_BYTES) {
        setAttachments((prev) => prev.map((a) => a.id === localId ? { ...a, uploading: false, error: "For stor (maks 25 MB totalt)" } : a));
        continue;
      }
      try {
        const resp = await apiRequest("POST", "/api/admin/support/threads/upload", {
          filename: file.name,
          contentType: file.type || undefined,
          size: file.size,
        });
        const meta = await resp.json() as { uploadURL: string; objectPath: string };
        const putResp = await fetch(meta.uploadURL, {
          method: "PUT",
          headers: file.type ? { "Content-Type": file.type } : undefined,
          body: file,
        });
        if (!putResp.ok) throw new Error(`Opplasting feilet (${putResp.status})`);
        setAttachments((prev) => prev.map((a) => a.id === localId ? { ...a, objectPath: meta.objectPath, uploading: false } : a));
      } catch (err) {
        setAttachments((prev) => prev.map((a) => a.id === localId ? { ...a, uploading: false, error: (err as Error).message || "Opplasting feilet" } : a));
      }
    }
  }

  function removeAttachment(id: string) {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }

  function handleSuggest() {
    if (!threadId) return;
    setAiBanner(null);
    aiDraftM.mutate(undefined, {
      onSuccess: (data) => {
        setDraft(data.draft);
        setAiDraftSourceId(data.basedOnMessageId);
        setAiBanner({
          kind: "ok",
          msg: data.cached ? "Hentet bufret AI-utkast." : "Genererte nytt AI-utkast.",
        });
      },
      onError: (err) => {
        setAiBanner({ kind: "err", msg: (err as Error).message || "Klarte ikke å hente AI-utkast." });
      },
    });
  }

  function handleSend() {
    if (!threadId) return;
    const body = draft.trim();
    if (!body) return;
    setSendBanner(null);
    const ready = attachments
      .filter((a) => !a.uploading && !a.error && a.objectPath)
      .map((a) => ({
        objectPath: a.objectPath,
        filename: a.filename,
        contentType: a.contentType,
        size: a.size,
      }));
    sendReplyM.mutate(
      { threadId, body, channel, attachments: ready.length > 0 ? ready : undefined },
      {
        onSuccess: () => {
          setDraft("");
          setAiDraftSourceId(null);
          setAttachments([]);
          setSendBanner({ kind: "ok", msg: "Svar sendt." });
          qc.invalidateQueries({ queryKey: ["/api/admin/withdrawals", withdrawalId, "timeline"] });
        },
        onError: (err) => {
          setSendBanner({ kind: "err", msg: (err as Error).message || "Klarte ikke å sende svar." });
        },
      },
    );
  }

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
          {thread.messages.map((m) => {
            const msgAttachments = m.attachments ?? [];
            return (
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
                {msgAttachments.length > 0 && (
                  <ul
                    className="mt-1.5 space-y-0.5 border-t border-slate-200 pt-1"
                    data-testid={`return-support-message-attachments-${m.id}`}
                  >
                    {msgAttachments.map((a, ai) => (
                      <li
                        key={`${a.objectPath}-${ai}`}
                        className="flex items-center gap-1.5 text-[11px] text-slate-700"
                        data-testid={`return-support-message-attachment-${m.id}-${ai}`}
                      >
                        <span aria-hidden>📎</span>
                        <a
                          href={a.objectPath}
                          target="_blank"
                          rel="noopener noreferrer"
                          download={a.filename}
                          className="truncate text-blue-700 hover:underline"
                          title={a.filename}
                          data-testid={`link-return-support-attachment-${m.id}-${ai}`}
                        >
                          {a.filename}
                        </a>
                        {typeof a.size === "number" && (
                          <span className="text-[10px] text-slate-400">{fmtBytes(a.size)}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div
        className="space-y-1.5 pt-2 border-t border-slate-100"
        data-testid={`return-support-reply-${withdrawalId}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] uppercase tracking-wider text-slate-500">
            Svar via {channel === "sms" ? "SMS" : "e-post"}
          </span>
          <button
            type="button"
            onClick={handleSuggest}
            disabled={!lastInboundId || aiDraftM.isPending}
            className="text-[11px] border border-slate-300 text-slate-700 rounded px-2 py-0.5 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
            title={
              !lastInboundId
                ? "Ingen kundemelding å svare på"
                : "Hent AI-utkast basert på siste kundemelding"
            }
            data-testid={`btn-return-support-ai-draft-${withdrawalId}`}
          >
            {aiDraftM.isPending ? "Henter …" : "Foreslå svar"}
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            disabled={!lastInboundId || aiDismissM.isPending || aiDismissedForLast}
            className="text-[11px] text-slate-500 hover:text-slate-800 px-2 py-0.5 disabled:opacity-50 disabled:cursor-not-allowed"
            title={
              !lastInboundId
                ? "Ingen kundemelding å avvise utkast for"
                : "Avvis AI-utkastet for siste kundemelding"
            }
            data-testid={`btn-return-support-ai-dismiss-${withdrawalId}`}
          >
            {aiDismissM.isPending ? "Avviser …" : "Avvis utkast"}
          </button>
          <button
            type="button"
            onClick={handleRegenerate}
            disabled={!lastInboundId || aiDraftM.isPending}
            className="text-[11px] border border-slate-300 text-slate-700 rounded px-2 py-0.5 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
            title={
              !lastInboundId
                ? "Ingen kundemelding å generere utkast for"
                : "Tving generering av nytt AI-utkast"
            }
            data-testid={`btn-return-support-ai-regenerate-${withdrawalId}`}
          >
            {aiDraftM.isPending ? "Genererer …" : "Generer på nytt"}
          </button>
          {aiDraftSourceId && aiDraftSourceId === lastInboundId && (
            <span
              className="text-[10px] text-slate-500"
              data-testid={`text-return-support-ai-draft-source-${withdrawalId}`}
            >
              AI-utkast — rediger før send
            </span>
          )}
        </div>
        {aiDismissedForLast && (
          <div
            className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded px-2 py-1 flex items-center justify-between gap-2"
            data-testid={`state-return-support-ai-dismissed-${withdrawalId}`}
          >
            <span>Forslaget er avvist for denne meldingen.</span>
            <button
              type="button"
              onClick={handleRegenerate}
              disabled={aiDraftM.isPending}
              className="text-[11px] text-blue-700 hover:underline disabled:opacity-50"
              data-testid={`btn-return-support-ai-regenerate-banner-${withdrawalId}`}
            >
              Generer på nytt
            </button>
          </div>
        )}
        {aiBanner && (
          <div
            className={`text-[11px] ${aiBanner.kind === "ok" ? "text-emerald-700" : "text-rose-600"}`}
            data-testid={`return-support-ai-banner-${withdrawalId}`}
          >
            {aiBanner.msg}
          </div>
        )}
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={4}
          placeholder="Skriv svar til kunden …"
          className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5 font-sans"
          data-testid={`textarea-return-support-reply-${withdrawalId}`}
        />
        {channel === "email" && (
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleAttachFiles(e.target.files);
                if (e.target) e.target.value = "";
              }}
              data-testid={`input-return-support-files-${withdrawalId}`}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={sendReplyM.isPending || attachments.length >= 10}
              className="text-[11px] px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50"
              data-testid={`button-return-support-attach-${withdrawalId}`}
            >
              📎 Legg ved fil
            </button>
            {attachments.length > 0 && (
              <span className="text-[10px] text-slate-500">
                {attachments.length} fil{attachments.length === 1 ? "" : "er"} · {fmtBytes(attachments.reduce((s, a) => s + a.size, 0))}
              </span>
            )}
          </div>
        )}
        {channel === "email" && attachments.length > 0 && (
          <ul className="space-y-0.5" data-testid={`list-return-support-attachments-${withdrawalId}`}>
            {attachments.map((a) => (
              <li
                key={a.id}
                className="flex items-center gap-1.5 text-[11px] text-slate-700"
                data-testid={`item-return-support-attachment-${a.id}`}
              >
                <span aria-hidden>📎</span>
                <span className="truncate" title={a.filename}>{a.filename}</span>
                <span className="text-[10px] text-slate-400">{fmtBytes(a.size)}</span>
                {a.uploading && <span className="text-[10px] text-slate-400">laster …</span>}
                {a.error && <span className="text-[10px] text-rose-600">{a.error}</span>}
                <button
                  type="button"
                  onClick={() => removeAttachment(a.id)}
                  className="ml-auto text-[10px] text-slate-500 hover:text-rose-600"
                  data-testid={`button-return-support-attachment-remove-${a.id}`}
                >
                  Fjern
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSend}
            disabled={
              !draft.trim()
              || sendReplyM.isPending
              || attachments.some((a) => a.uploading || (!a.error && !a.objectPath))
            }
            className="text-[11px] bg-blue-600 text-white rounded px-3 py-1.5 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
            data-testid={`btn-return-support-send-${withdrawalId}`}
          >
            {sendReplyM.isPending ? "Sender …" : "Send svar"}
          </button>
          {sendBanner && (
            <span
              className={`text-[11px] ${sendBanner.kind === "ok" ? "text-emerald-700" : "text-rose-600"}`}
              data-testid={`return-support-send-banner-${withdrawalId}`}
            >
              {sendBanner.msg}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
