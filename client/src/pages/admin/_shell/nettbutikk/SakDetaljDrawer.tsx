import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useEscClose, StatusPill } from "../shared/_shell";
import {
  fetchJson,
  useSupportThread,
  useAssignSupportThread,
  useTakeSupportThread,
  useSetSupportThreadPriority,
  useSupportThreadPresence,
  useSupportThreadHeartbeat,
  useSupportThreadAudit,
  useAdminUsers,
  useSendSupportReply,
  useGenerateSupportAiDraft,
  useDismissSupportAiDraft,
  useMarkSupportThreadRead,
  useInsertKb,
  useLogSupportEvent,
} from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

interface KbArticle {
  id: string;
  title: string;
  body: string;
  tags: string[] | null;
  usageCount: number;
}

interface CloseCaseResult {
  ok: boolean;
  ticketRef: string;
  csatPath: string;
  expiresAt: number;
}

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-12 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type SakRecord = {
  id: string;
  navn: string;
  initialer: string;
  kanal: string;
  preview: string;
  tag: string;
  ventet: string;
  prioritet: "Høy" | "Middels" | "Lav";
  tildelt: string;
};

const standardRecord: SakRecord = {
  id: "S-9821",
  navn: "—",
  initialer: "—",
  kanal: "Chat",
  preview: "—",
  tag: "Frakt",
  ventet: "—",
  prioritet: "Middels",
  tildelt: "—",
};

const prioTone: Record<SakRecord["prioritet"], "crit" | "warn" | "info"> = {
  "Høy":     "crit",
  "Middels": "warn",
  "Lav":     "info",
};

function fullSideUrl(r: SakRecord) {
  return `${import.meta.env.BASE_URL}preview/admin-nerve-variants/KundeserviceInnboks?sak=${encodeURIComponent(r.id)}`;
}

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

function fmtOreToKr(ore: number): string {
  return `kr ${Math.round(ore / 100).toLocaleString("nb-NO")}`;
}

export function SakDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: SakRecord }) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const r: SakRecord = record ?? standardRecord;
  const detailQ = useSupportThread(record?.id);
  const qc = useQueryClient();
  const [closeStatus, setCloseStatus] = useState<{ kind: "ok" | "err"; msg: string; csatUrl?: string } | null>(null);
  // Task #1894 + Task #1910 — unified draft state used for både Send svar
  // og AI/KB-innsetting. `sendStatus` rommer både ok/err og dev-blocked.
  const [draft, setDraft] = useState("");
  const [sendChannel, setSendChannel] = useState<"email" | "sms">("email");
  const [sendStatus, setSendStatus] = useState<{ kind: "ok" | "err" | "blocked"; msg: string } | null>(null);
  const aiDraftM = useGenerateSupportAiDraft(record?.id ?? null);
  const aiDismissM = useDismissSupportAiDraft(record?.id ?? null);
  // Når agenten avviser, må vi også tømme mutation-state — ellers vil
  // `aiDraftM.data` fortsatt pushe det avviste utkastet inn i UI før
  // refetch fra serveren (med `dismissedForMessageId`) lander.
  const aiDraftReset = aiDraftM.reset;
  useEffect(() => {
    if (aiDismissM.isSuccess) {
      aiDraftReset();
    }
  }, [aiDismissM.isSuccess, aiDraftReset]);
  // Task #1918 — vedlegg på e-post-svar.
  type DraftAttachment = { id: string; filename: string; size: number; contentType: string; objectPath: string; uploading: boolean; error?: string };
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
  async function handleAttachFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const draft: DraftAttachment = {
        id: localId,
        filename: file.name,
        size: file.size,
        contentType: file.type || "application/octet-stream",
        objectPath: "",
        uploading: true,
      };
      setAttachments((prev) => [...prev, draft]);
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
  function fmtBytes(n: number): string {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  const detail = detailQ.data;
  const messages = detail?.messages ?? [];
  const customer = detail?.customer ?? null;
  const lastInbound = messages.filter((m) => m.direction === "in").slice(-1)[0];
  const sisteKundeMelding = lastInbound?.body ?? r.preview;

  // AI-utkast: les fra cache i thread.metadata, generer ved behov.
  const threadMeta = (detail?.thread?.metadata ?? {}) as Record<string, any>;
  const cachedAiDraft = threadMeta.aiDraft as
    | { body?: string; basedOnMessageId?: string; generatedAt?: string; model?: string; dismissedForMessageId?: string | null }
    | undefined;
  // Et nytt utkast (fra mutation) overstyrer alltid avvist-tilstanden
  // — slik at "Generer på nytt" fra dismissed-banneret faktisk viser
  // det nye utkastet uten å vente på refetch fra serveren.
  const freshDraft = lastInbound?.id != null && aiDraftM.data?.basedOnMessageId === lastInbound.id
    ? aiDraftM.data.draft
    : null;
  const cacheDraft = lastInbound?.id != null && cachedAiDraft?.basedOnMessageId === lastInbound.id
    ? cachedAiDraft?.body ?? null
    : null;
  const dismissedOnServer = lastInbound?.id != null
    && cachedAiDraft?.dismissedForMessageId === lastInbound.id;
  const aiDismissedForLast = !freshDraft
    && (dismissedOnServer || aiDismissM.isPending || aiDismissM.isSuccess);
  const aiDraftBody = aiDismissedForLast ? null : (freshDraft ?? cacheDraft);
  const [aiEditMode, setAiEditMode] = useState(false);
  const [aiEditDraft, setAiEditDraft] = useState("");
  // Reset edit-state når tråden bytter eller draft endres.
  useEffect(() => {
    setAiEditMode(false);
    setAiEditDraft("");
  }, [record?.id, lastInbound?.id]);

  // Task #1893 — assign / take / priority / presence / audit.
  const usersQ = useAdminUsers();
  const presenceQ = useSupportThreadPresence(record?.id);
  const auditQ = useSupportThreadAudit(record?.id);
  const heartbeatM = useSupportThreadHeartbeat();
  const markReadM = useMarkSupportThreadRead();
  const assignM = useAssignSupportThread();
  const takeM = useTakeSupportThread();
  const priorityM = useSetSupportThreadPriority();
  const meQ = useQuery<{ id: string; username: string }>({
    queryKey: ["/api/admin/me"],
    queryFn: () => fetchJson("/api/admin/me"),
    staleTime: 5 * 60_000,
  });
  const meId = meQ.data?.id ?? null;
  const [showAudit, setShowAudit] = useState(false);

  // Heartbeat: send med en gang og deretter hvert 30. sekund så lenge
  // drawer-en er åpen. presenceQ refetcher hvert 15. sekund og dropper
  // visning av seere etter 60s TTL. Typing-flagget følger `draft` slik
  // at AI/KB-utkast også markerer agenten som «skriver».
  const typingActive = draft.trim().length > 0;
  const typingRef = useRef(typingActive);
  typingRef.current = typingActive;
  // Task #1915 — Marker tråden som lest for innlogget agent når
  // drawer-en åpnes. Setter kun lastReadAt; status endres ikke.
  // Bruk en ref slik at re-renders i drawer-en ikke trigger ny POST.
  const markedReadFor = useRef<string | null>(null);
  useEffect(() => {
    if (!record?.id) return;
    if (markedReadFor.current === record.id) return;
    markedReadFor.current = record.id;
    markReadM.mutate(record.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record?.id]);

  useEffect(() => {
    if (!record?.id) return;
    const tid = record.id;
    heartbeatM.mutate({ id: tid, typing: typingRef.current });
    const id = setInterval(() => {
      heartbeatM.mutate({ id: tid, typing: typingRef.current });
    }, 30_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record?.id]);
  // Egen heartbeat når typing-flagget endres så andre agenter får
  // umiddelbar oppdatering uten å vente på neste tick.
  useEffect(() => {
    if (!record?.id) return;
    heartbeatM.mutate({ id: record.id, typing: typingActive });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typingActive, record?.id]);

  const otherViewers = (presenceQ.data?.viewers ?? []).filter((v) => v.userId !== meId);
  const typingViewers = otherViewers.filter((v) => v.typing);

  // Task #1894 — default kanal følger trådens kanal første gang detail lastes inn.
  useEffect(() => {
    const ch = detail?.thread?.channel;
    if (ch === "sms") setSendChannel("sms");
    else if (ch === "email") setSendChannel("email");
  }, [detail?.thread?.channel]);

  const kbQ = useQuery<{ rows: KbArticle[] }>({
    queryKey: ["/api/admin/kb/search", sisteKundeMelding],
    queryFn: () => fetchJson(`/api/admin/kb/search?q=${encodeURIComponent(sisteKundeMelding)}&limit=3`),
    enabled: sisteKundeMelding.trim().length > 0,
    staleTime: 30_000,
  });

  const insertKbM = useInsertKb();
  const logEventM = useLogSupportEvent();
  const sendReplyM = useSendSupportReply();

  // Task #1921 — Bekreftelses-flyt: confirm-modal + 5-sek angre-toast
  // før utsendelse faktisk skjer. Forhindrer feilsendte SMS/e-post.
  const [confirmOpen, setConfirmOpen] = useState(false);
  type PendingAttachment = { objectPath: string; filename: string; contentType: string; size: number };
  const [pendingSend, setPendingSend] = useState<{ body: string; channel: "email" | "sms"; attachments: PendingAttachment[] } | null>(null);
  const [undoSecondsLeft, setUndoSecondsLeft] = useState(0);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoTickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Rydd opp ved unmount så vi ikke fyrer en send etter at drawer-en lukkes.
  useEffect(() => {
    return () => {
      if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
      if (undoTickRef.current) clearInterval(undoTickRef.current);
    };
  }, []);

  const closeM = useMutation<CloseCaseResult>({
    mutationFn: async () => {
      const resp = await apiRequest("POST", `/api/admin/support/threads/${encodeURIComponent(r.id)}/close`);
      return resp.json();
    },
    onSuccess: (res) => {
      const fullUrl = window.location.origin + res.csatPath;
      setCloseStatus({ kind: "ok", msg: "Sak markert som løst — CSAT sendt automatisk.", csatUrl: fullUrl });
      qc.invalidateQueries({ queryKey: ["/api/admin/inbox/sla-status"] });
      qc.invalidateQueries({ predicate: (q) => Array.isArray(q.queryKey) && typeof q.queryKey[0] === "string" && q.queryKey[0].startsWith("/api/admin/support") });
    },
    onError: (err) => setCloseStatus({ kind: "err", msg: (err as Error).message || "Kunne ikke lukke sak" }),
  });

  function insertKbInDraft(art: KbArticle) {
    const snippet = `${art.title}\n${art.body}`;
    setDraft((d) => (d.trim() ? d + "\n\n" + snippet : snippet));
    insertKbM.mutate(art.id);
    logEventM.mutate({ threadId: r.id, kind: "kb.inserted", payload: { kbId: art.id, title: art.title } });
  }

  function sendReply() {
    const body = draft.trim();
    if (!body) {
      setSendStatus({ kind: "err", msg: "Skriv et svar først." });
      return;
    }
    setSendStatus(null);
    setConfirmOpen(true);
  }

  // Bekreft i modal → skjul modal, scheduler faktisk send 5 sek frem
  // i tid og vis angre-toast med nedtelling. Tømmer draft umiddelbart
  // så agenten ikke tror den må sendes på nytt.
  function confirmAndSchedule() {
    const body = draft.trim();
    if (!body || !record?.id) {
      setConfirmOpen(false);
      return;
    }
    const channel = sendChannel;
    // Task #1918 — snapshot kun ferdig-opplastede vedlegg ved bekreftelse.
    const ready: PendingAttachment[] = attachments
      .filter((a) => !a.uploading && !a.error && a.objectPath)
      .map((a) => ({
        objectPath: a.objectPath,
        filename: a.filename,
        contentType: a.contentType,
        size: a.size,
      }));
    setConfirmOpen(false);
    setPendingSend({ body, channel, attachments: ready });
    setUndoSecondsLeft(5);
    if (undoTickRef.current) clearInterval(undoTickRef.current);
    undoTickRef.current = setInterval(() => {
      setUndoSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
    pendingTimerRef.current = setTimeout(() => {
      if (undoTickRef.current) {
        clearInterval(undoTickRef.current);
        undoTickRef.current = null;
      }
      pendingTimerRef.current = null;
      setUndoSecondsLeft(0);
      sendReplyM.mutate(
        {
          threadId: r.id,
          body,
          channel,
          attachments: ready.length > 0 ? ready : undefined,
        },
        {
          onSuccess: () => {
            setSendStatus({ kind: "ok", msg: `Svar sendt på ${channel === "sms" ? "SMS" : "e-post"}.` });
            setDraft("");
            setAttachments([]);
            setPendingSend(null);
          },
          onError: (err) => {
            setSendStatus({ kind: "err", msg: err.message || "Kunne ikke sende svar." });
            setPendingSend(null);
          },
        },
      );
    }, 5000);
  }

  // Angre i toast → kanseller scheduler, behold draft, logg telemetri.
  function undoPendingSend() {
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    if (undoTickRef.current) {
      clearInterval(undoTickRef.current);
      undoTickRef.current = null;
    }
    const pending = pendingSend;
    setUndoSecondsLeft(0);
    setPendingSend(null);
    setSendStatus({ kind: "ok", msg: "Svar angret — meldingen ble ikke sendt." });
    if (record?.id && pending) {
      logEventM.mutate({
        threadId: record.id,
        kind: "reply_undone",
        payload: { channel: pending.channel, length: pending.body.length },
      });
    }
  }

  const customerName = customer
    ? [customer.firstName, customer.lastName].filter(Boolean).join(" ").trim() || r.navn
    : r.navn;
  const customerEmail = customer?.email ?? "—";
  const customerPhone = customer?.phone ?? "—";
  const klubb = customer?.club ?? "—";
  const ordreAntall = customer?.orderCount ?? 0;
  const clv = customer ? fmtOreToKr(customer.totalSpentOre) : "—";

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-sak-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-sak-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-sak-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] tracking-wider text-slate-500" data-testid="text-sak-id">{r.id}</span>
              <StatusPill tone={prioTone[r.prioritet]}>{r.prioritet}</StatusPill>
            </div>
            <div className="text-base font-semibold text-slate-900 mt-1 truncate" data-testid="text-sak-navn">{customerName}</div>
            <div className="text-[12px] text-slate-500 mt-0.5">{r.kanal} · {r.tag} · ventet {r.ventet}</div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <a
              href={fullSideUrl(r)}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-blue-600 hover:underline px-2 py-1"
              data-testid="link-apne-full-side"
            >
              {"Åpne full side ↗"}
            </a>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
          </div>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <div className="rounded-md border border-slate-200 p-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-blue-100 grid place-items-center text-blue-700 text-xs font-semibold shrink-0">{r.initialer}</div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-slate-900 truncate">{customerName}</div>
                <div className="text-[11px] text-slate-500 truncate" data-testid="text-kontakt-info">{customerEmail} · {customerPhone}</div>
              </div>
              <span className="text-[10px] font-semibold tracking-wider px-2 py-0.5 rounded bg-amber-50 text-amber-700">{klubb === "Platina" ? "VIP" : String(klubb).toUpperCase()}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-3 text-center">
              <div>
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">Klubb</div>
                <div className="text-sm font-semibold text-slate-800 mt-0.5" data-testid="text-klubb">{klubb}</div>
              </div>
              <div>
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">Ordre</div>
                <div className="text-sm font-semibold text-slate-800 tabular-nums mt-0.5" data-testid="text-ordre-antall">{ordreAntall}</div>
              </div>
              <div>
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">CLV</div>
                <div className="text-sm font-semibold text-slate-800 tabular-nums mt-0.5" data-testid="text-clv">{clv}</div>
              </div>
            </div>
            <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px]">
              <span className="text-slate-500">Tildelt: <span className="font-semibold text-slate-700">{detail?.thread?.assignedTo ?? r.tildelt ?? "—"}</span></span>
              <span className="text-slate-500 flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">{r.tag}</span>
                {detail?.thread?.status === "resolved" && <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">Løst</span>}
              </span>
            </div>
          </div>

          {otherViewers.length > 0 && (
            <div
              className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900 flex items-center gap-2"
              data-testid="state-collision-warning"
            >
              <span className="font-semibold">Pass på:</span>
              <span>
                {otherViewers.length === 1
                  ? `${otherViewers[0].userName} ser også på denne saken nå.`
                  : `${otherViewers.length} andre agenter ser på denne saken nå.`}
              </span>
            </div>
          )}

          <section className="rounded-md border border-slate-200 p-3 space-y-2.5">
            <div className="text-[11px] tracking-wider text-slate-500 uppercase">Saksbehandling</div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] tracking-wider text-slate-500 uppercase block mb-1">Tildelt</label>
                <div className="flex gap-1.5">
                  <select
                    value={detail?.thread?.assignedTo ?? ""}
                    onChange={(e) => assignM.mutate({ id: r.id, userId: e.target.value || null })}
                    disabled={assignM.isPending || !record?.id}
                    className="flex-1 text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white"
                    data-testid="select-tildel-bruker"
                  >
                    <option value="">— Ingen —</option>
                    {(usersQ.data ?? []).filter((u) => u.active).map((u) => (
                      <option key={u.id} value={u.id}>{u.displayName ?? u.username}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => record?.id && takeM.mutate(record.id)}
                    disabled={takeM.isPending || !record?.id || (meId != null && detail?.thread?.assignedTo === meId)}
                    className="text-[11px] border border-slate-200 rounded-md px-2 py-1.5 hover:bg-slate-50 disabled:opacity-50"
                    data-testid="btn-ta-saken"
                    title={meId && detail?.thread?.assignedTo === meId ? "Du har allerede saken" : "Tildel til deg selv"}
                  >
                    Ta saken
                  </button>
                </div>
              </div>
              <div>
                <label className="text-[10px] tracking-wider text-slate-500 uppercase block mb-1">Prioritet</label>
                <select
                  value={detail?.thread?.priority ?? "normal"}
                  onChange={(e) => priorityM.mutate({ id: r.id, priority: e.target.value as "low" | "normal" | "high" | "urgent" })}
                  disabled={priorityM.isPending || !record?.id}
                  className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white"
                  data-testid="select-prioritet"
                >
                  <option value="low">Lav</option>
                  <option value="normal">Normal</option>
                  <option value="high">Høy</option>
                  <option value="urgent">Akutt</option>
                </select>
              </div>
            </div>
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => setShowAudit((v) => !v)}
                className="text-[11px] text-blue-600 hover:underline"
                data-testid="btn-toggle-audit"
              >
                {showAudit ? "Skjul historikk" : `Vis historikk (${auditQ.data?.entries?.length ?? 0})`}
              </button>
              {presenceQ.data && presenceQ.data.viewers.length > 0 && (
                <span className="text-[10px] text-slate-500" data-testid="text-presence-count">
                  {presenceQ.data.viewers.length} aktiv{presenceQ.data.viewers.length === 1 ? "" : "e"}
                </span>
              )}
              {typingViewers.length > 0 && (
                <span
                  className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5"
                  data-testid="text-typing-indicator"
                >
                  {typingViewers.length === 1
                    ? `${typingViewers[0].userName ?? "En agent"} skriver …`
                    : `${typingViewers.length} agenter skriver …`}
                </span>
              )}
            </div>
            {showAudit && (
              <div className="border-t border-slate-100 pt-2" data-testid="panel-audit">
                {auditQ.isLoading && <div className="text-[11px] text-slate-500">Henter historikk…</div>}
                {auditQ.isSuccess && auditQ.data.entries.length === 0 && (
                  <div className="text-[11px] text-slate-500">Ingen logget aktivitet.</div>
                )}
                {auditQ.isSuccess && auditQ.data.entries.length > 0 && (
                  <ul className="space-y-1 max-h-48 overflow-auto" data-testid="list-audit">
                    {auditQ.data.entries.map((e) => (
                      <li key={e.id} className="text-[11px] text-slate-600 flex items-baseline gap-2">
                        <span className="tabular-nums text-slate-400 shrink-0">{fmtTime(e.createdAt)}</span>
                        <span className="font-mono text-slate-700 shrink-0">{e.action.replace(/^support_thread\./, "")}</span>
                        <span className="text-slate-500 truncate">{e.adminUser}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Samtale</div>
            {detailQ.isLoading && (
              <div className="text-[12px] text-slate-500" data-testid="state-samtale-loading">Henter samtale…</div>
            )}
            {detailQ.isError && (
              <div className="text-[12px] text-rose-600" data-testid="state-samtale-error">
                Feil: {(detailQ.error as Error).message}
              </div>
            )}
            {detailQ.isSuccess && messages.length === 0 && (
              <div className="text-[12px] text-slate-500" data-testid="state-samtale-empty">Ingen meldinger ennå.</div>
            )}
            {messages.length > 0 && (
              <ul className="space-y-2" data-testid="list-samtale">
                {messages.map((m, i) => {
                  const fra = m.direction === "in" ? "kunde" : "agent";
                  const meta = (m.metadata ?? {}) as Record<string, unknown>;
                  const isAutoAck = meta.autoAck === true;
                  const rawAttachments: unknown[] = Array.isArray(meta.attachments) ? meta.attachments : [];
                  const msgAttachments = rawAttachments.flatMap((entry): Array<{ filename: string; objectPath: string; size?: number; contentType?: string | null }> => {
                    if (!entry || typeof entry !== "object") return [];
                    const rec = entry as Record<string, unknown>;
                    const filename = rec.filename;
                    const objectPath = rec.objectPath;
                    if (typeof filename !== "string" || filename.length === 0) return [];
                    if (typeof objectPath !== "string" || !objectPath.startsWith("/objects/")) return [];
                    const size = typeof rec.size === "number" ? rec.size : undefined;
                    const contentType = typeof rec.contentType === "string" ? rec.contentType : null;
                    return [{ filename, objectPath, size, contentType }];
                  });
                  const directionLabel = fra === "kunde"
                    ? t("customers.serviceInbox.drawer.directionInbound")
                    : t("customers.serviceInbox.drawer.directionOutbound");
                  return (
                    <li
                      key={m.id}
                      className={`flex ${fra === "kunde" ? "justify-start" : "justify-end"}`}
                      data-testid={`msg-${fra}-${i}`}
                      data-direction={m.direction}
                      data-auto-ack={isAutoAck ? "1" : "0"}
                    >
                      <div className={`max-w-[78%] rounded-md px-3 py-2 text-[13px] leading-relaxed border ${
                        isAutoAck
                          ? "bg-amber-50 border-amber-200 text-amber-900"
                          : fra === "kunde"
                            ? "bg-slate-100 border-slate-100 text-slate-800"
                            : "bg-blue-600 border-blue-600 text-white"
                      }`}>
                        <div className="flex items-center gap-1.5 mb-1">
                          <span
                            className={`text-[9px] font-semibold tracking-wider uppercase ${
                              isAutoAck
                                ? "text-amber-700"
                                : fra === "kunde"
                                  ? "text-slate-500"
                                  : "text-blue-100"
                            }`}
                            data-testid={`label-direction-${i}`}
                          >
                            {directionLabel}
                          </span>
                          {isAutoAck && (
                            <span
                              className="text-[9px] font-semibold tracking-wider uppercase px-1.5 py-0.5 rounded bg-amber-200 text-amber-900"
                              title={t("customers.serviceInbox.drawer.autoAckHelp")}
                              data-testid={`badge-auto-ack-${i}`}
                            >
                              ★ {t("customers.serviceInbox.drawer.autoAckBadge")}
                            </span>
                          )}
                        </div>
                        <div className="whitespace-pre-wrap">{m.body}</div>
                        {msgAttachments.length > 0 && (
                          <ul
                            className={`mt-2 space-y-1 border-t pt-1.5 ${
                              isAutoAck
                                ? "border-amber-200"
                                : fra === "kunde"
                                  ? "border-slate-200"
                                  : "border-blue-500"
                            }`}
                            data-testid={`list-msg-vedlegg-${i}`}
                          >
                            {msgAttachments.map((a, ai) => (
                              <li
                                key={`${a.objectPath}-${ai}`}
                                className="flex items-center gap-1.5 text-[11px]"
                                data-testid={`item-msg-vedlegg-${i}-${ai}`}
                              >
                                <span aria-hidden>📎</span>
                                <a
                                  href={a.objectPath}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  download={a.filename}
                                  className={`truncate underline-offset-2 hover:underline ${
                                    fra === "kunde" || isAutoAck ? "text-blue-700" : "text-white"
                                  }`}
                                  title={a.filename}
                                  data-testid={`link-msg-vedlegg-${i}-${ai}`}
                                >
                                  {a.filename}
                                </a>
                                {typeof a.size === "number" && a.size > 0 && (
                                  <span
                                    className={`tabular-nums text-[10px] ${
                                      fra === "kunde" || isAutoAck ? "text-slate-500" : "text-blue-100"
                                    }`}
                                  >
                                    · {fmtBytes(a.size)}
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className={`text-[10px] mt-1 tabular-nums ${
                          isAutoAck ? "text-amber-700" : fra === "kunde" ? "text-slate-500" : "text-blue-100"
                        }`}>{fmtTime(m.createdAt)}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="rounded-md border border-blue-200 bg-blue-50 p-3" data-testid="section-ai-utkast">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-semibold tracking-wider text-blue-700 uppercase flex items-center gap-1.5">
                <span>★</span> AI-utkast
              </span>
              <span className="text-[10px] text-slate-500">
                {aiDraftM.data?.model ?? cachedAiDraft?.model ?? "gpt-4o-mini"} · varm tone
              </span>
            </div>
            {aiDismissedForLast && !aiDraftBody && (
              <div className="text-[12px] text-slate-600 bg-white border border-blue-100 rounded-md p-2.5 flex items-center justify-between gap-2" data-testid="state-ai-dismissed">
                <span>Forslaget er avvist for denne meldingen.</span>
                <button
                  type="button"
                  className="text-[11px] text-blue-600 hover:underline"
                  onClick={() => { aiDismissM.reset(); aiDraftM.mutate({ force: true }); }}
                  data-testid="btn-ai-regenerer"
                >
                  Generer på nytt
                </button>
              </div>
            )}
            {!aiDismissedForLast && !aiDraftBody && !aiDraftM.isPending && (
              <div className="bg-white border border-blue-100 rounded-md p-2.5 flex items-center justify-between gap-2">
                <p className="text-[12px] text-slate-600">
                  {lastInbound ? "Trykk «Generer utkast» for et personlig forslag basert på samtalen." : "Ingen kundemelding å svare på ennå."}
                </p>
                {lastInbound && (
                  <button
                    type="button"
                    className="text-[11px] bg-blue-600 text-white rounded px-2.5 py-1 hover:bg-blue-700 disabled:opacity-50"
                    onClick={() => aiDraftM.mutate(undefined)}
                    disabled={aiDraftM.isPending}
                    data-testid="btn-ai-generer"
                  >
                    Generer utkast
                  </button>
                )}
              </div>
            )}
            {aiDraftM.isPending && (
              <div className="text-[12px] text-slate-500 bg-white border border-blue-100 rounded-md p-2.5" data-testid="state-ai-loading">
                Skriver utkast med AI…
              </div>
            )}
            {aiDraftM.isError && !aiDraftM.isPending && (
              <div className="text-[12px] text-rose-600 bg-white border border-rose-200 rounded-md p-2.5" data-testid="state-ai-error">
                {(aiDraftM.error as Error).message || "Kunne ikke generere utkast."}
              </div>
            )}
            {aiDraftBody && !aiEditMode && (
              <p
                className="text-[13px] text-slate-800 leading-relaxed bg-white border border-blue-100 rounded-md p-2.5 whitespace-pre-wrap"
                data-testid="text-ai-utkast"
              >
                {aiDraftBody}
              </p>
            )}
            {aiDraftBody && aiEditMode && (
              <textarea
                rows={6}
                value={aiEditDraft}
                onChange={(e) => setAiEditDraft(e.target.value)}
                className="w-full text-[13px] bg-white border border-blue-200 rounded-md p-2.5 focus:outline-none focus:ring-1 focus:ring-blue-400"
                data-testid="textarea-ai-rediger"
              />
            )}

            <div className="mt-3 pt-3 border-t border-blue-100">
              <div className="text-[10px] font-semibold tracking-wider text-blue-700 uppercase mb-1.5 flex items-center gap-1.5">
                <span>📚</span> {"Foreslåtte artikler fra kunnskapsbasen"}
              </div>
              {kbQ.isLoading && (
                <div className="text-[11px] text-slate-500" data-testid="state-kb-loading">{"Søker i kunnskapsbasen…"}</div>
              )}
              {kbQ.isError && (
                <div className="text-[11px] text-rose-600" data-testid="state-kb-error">Feil: {(kbQ.error as Error).message}</div>
              )}
              {kbQ.isSuccess && (kbQ.data.rows.length === 0 ? (
                <div className="text-[11px] text-slate-500" data-testid="state-kb-empty">{"Ingen matchende artikler — vurder å opprette en."}</div>
              ) : (
                <ul className="space-y-1.5" data-testid="list-kb-suggestions">
                  {kbQ.data.rows.map((art) => (
                    <li key={art.id} className="bg-white border border-blue-100 rounded-md p-2" data-testid={`kb-suggestion-${art.id}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-[12px] font-semibold text-slate-800 truncate">{art.title}</div>
                          <div className="text-[11px] text-slate-500 line-clamp-2">{art.body}</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] text-slate-400 tabular-nums">×{art.usageCount}</span>
                          <button
                            type="button"
                            onClick={() => insertKbInDraft(art)}
                            className="text-[10px] bg-blue-600 text-white rounded px-2 py-0.5 hover:bg-blue-700"
                            data-testid={`btn-kb-insert-${art.id}`}
                          >
                            Sett inn
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              ))}
            </div>

            {aiDraftBody && (
              <div className="flex items-center justify-end gap-1.5 mt-2">
                {!aiEditMode ? (
                  <>
                    <button
                      type="button"
                      className="text-[11px] text-slate-500 hover:text-slate-800 px-2 py-1 disabled:opacity-50"
                      onClick={() => aiDismissM.mutate()}
                      disabled={aiDismissM.isPending}
                      data-testid="btn-ai-avvis"
                    >
                      Avvis
                    </button>
                    <button
                      type="button"
                      className="text-[11px] text-slate-700 hover:text-slate-900 px-2 py-1"
                      onClick={() => { setAiEditDraft(aiDraftBody); setAiEditMode(true); }}
                      data-testid="btn-ai-rediger"
                    >
                      Rediger
                    </button>
                    <button
                      type="button"
                      className="text-[11px] bg-blue-600 text-white rounded px-2.5 py-1 hover:bg-blue-700"
                      onClick={() => {
                        setDraft(aiDraftBody);
                        setSendStatus(null);
                        logEventM.mutate({ threadId: r.id, kind: "ai_draft.used", payload: { length: aiDraftBody.length } });
                      }}
                      data-testid="btn-ai-bruk"
                    >
                      Bruk svar →
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="text-[11px] text-slate-500 hover:text-slate-800 px-2 py-1"
                      onClick={() => { setAiEditMode(false); setAiEditDraft(""); }}
                      data-testid="btn-ai-rediger-avbryt"
                    >
                      Avbryt
                    </button>
                    <button
                      type="button"
                      className="text-[11px] bg-blue-600 text-white rounded px-2.5 py-1 hover:bg-blue-700 disabled:opacity-50"
                      onClick={() => {
                        const v = aiEditDraft.trim();
                        if (!v) return;
                        setDraft(v);
                        setSendStatus(null);
                        setAiEditMode(false);
                        logEventM.mutate({ threadId: r.id, kind: "ai_draft.used", payload: { length: v.length, edited: true } });
                      }}
                      disabled={aiEditDraft.trim().length === 0}
                      data-testid="btn-ai-rediger-bruk"
                    >
                      Bruk svar →
                    </button>
                  </>
                )}
              </div>
            )}
          </section>

          <section>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase">Skriv svar</div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 text-[11px]">
                  <span className="text-slate-500">Kanal:</span>
                  <button
                    type="button"
                    onClick={() => setSendChannel("email")}
                    className={`px-2 py-0.5 rounded border ${sendChannel === "email" ? "bg-slate-900 text-white border-slate-900" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                    data-testid="btn-channel-email"
                  >
                    E-post
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendChannel("sms")}
                    className={`px-2 py-0.5 rounded border ${sendChannel === "sms" ? "bg-slate-900 text-white border-slate-900" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                    data-testid="btn-channel-sms"
                  >
                    SMS
                  </button>
                </div>
                <div className="text-[10px] text-slate-400 tabular-nums" data-testid="text-reply-count">
                  {draft.length}/16000
                </div>
              </div>
            </div>
            <textarea
              rows={5}
              placeholder={sendChannel === "sms" ? "Skriv SMS-svar til kunden …" : "Skriv svar til kunden …"}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
              maxLength={16000}
              disabled={sendReplyM.isPending || pendingSend !== null}
              data-testid="textarea-sak-svar"
            />
            {sendChannel === "email" && (
              <div className="mt-2" data-testid="section-vedlegg">
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => { handleAttachFiles(e.target.files); if (fileInputRef.current) fileInputRef.current.value = ""; }}
                    data-testid="input-vedlegg"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sendReplyM.isPending || attachments.length >= 10}
                    className="text-[11px] border border-slate-200 rounded-md px-2 py-1 hover:bg-slate-50 disabled:opacity-50"
                    data-testid="btn-legg-ved-fil"
                  >
                    📎 Legg ved fil
                  </button>
                  {attachments.length > 0 && (
                    <span className="text-[10px] text-slate-500 tabular-nums" data-testid="text-vedlegg-antall">
                      {attachments.length} fil{attachments.length === 1 ? "" : "er"} · {fmtBytes(attachments.reduce((s, a) => s + a.size, 0))}
                    </span>
                  )}
                </div>
                {attachments.length > 0 && (
                  <ul className="mt-1.5 space-y-1" data-testid="list-vedlegg">
                    {attachments.map((a) => (
                      <li
                        key={a.id}
                        className={`flex items-center gap-2 text-[11px] rounded border px-2 py-1 ${a.error ? "border-rose-200 bg-rose-50 text-rose-900" : "border-slate-200 bg-slate-50 text-slate-700"}`}
                        data-testid={`vedlegg-${a.id}`}
                      >
                        <span className="truncate flex-1" title={a.filename}>{a.filename}</span>
                        <span className="tabular-nums text-slate-500 shrink-0">{fmtBytes(a.size)}</span>
                        {a.uploading && <span className="text-[10px] text-slate-500 shrink-0">Laster opp…</span>}
                        {a.error && <span className="text-[10px] shrink-0">{a.error}</span>}
                        <button
                          type="button"
                          onClick={() => removeAttachment(a.id)}
                          className="text-slate-500 hover:text-slate-800 shrink-0"
                          aria-label={`Fjern ${a.filename}`}
                          data-testid={`btn-fjern-vedlegg-${a.id}`}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {sendStatus && (
              <div
                className={`mt-2 rounded-md border p-2 text-[12px] ${
                  sendStatus.kind === "ok"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                    : sendStatus.kind === "blocked"
                      ? "border-amber-200 bg-amber-50 text-amber-900"
                      : "border-rose-200 bg-rose-50 text-rose-900"
                }`}
                data-testid={sendStatus.kind === "err" ? "text-svar-feil" : "state-send-status"}
              >
                {sendStatus.msg}
              </div>
            )}
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Interne notater</div>
            {(detail?.notes ?? []).length === 0 ? (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5 text-[12px] text-slate-500" data-testid="text-internt-notat-empty">
                Ingen notater ennå.
              </div>
            ) : (
              <ul className="space-y-1.5" data-testid="list-interne-notater">
                {(detail?.notes ?? []).map((n) => (
                  <li key={n.id} className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-[12px] text-amber-900">
                    <span className="font-semibold">{n.authorName ?? "Agent"}</span> {fmtTime(n.createdAt)} — {n.body}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {closeStatus && (
          <div className="px-6 pt-3" data-testid="state-close-status">
            {closeStatus.kind === "ok" ? (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-2.5 text-[12px] text-emerald-900">
                <div className="font-semibold">{closeStatus.msg}</div>
                {closeStatus.csatUrl && (
                  <div className="mt-1 text-[10px] text-emerald-800 font-mono truncate" data-testid="text-csat-url">
                    Link: {closeStatus.csatUrl}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-md border border-rose-200 bg-rose-50 p-2.5 text-[12px] text-rose-900" data-testid="text-close-error">
                {closeStatus.msg}
              </div>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eskaler">Eskaler</button>
          <button
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
            data-testid="btn-marker-lost"
            disabled={closeM.isPending || closeStatus?.kind === "ok"}
            onClick={() => closeM.mutate()}
          >
            {closeM.isPending ? "Lukker…" : closeStatus?.kind === "ok" ? "Løst" : "Marker som løst"}
          </button>
          <button
            className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed"
            data-testid="btn-send-svar"
            onClick={sendReply}
            disabled={
              sendReplyM.isPending
              || pendingSend !== null
              || draft.trim().length === 0
              || !record?.id
              || attachments.some((a) => a.uploading || a.error || !a.objectPath)
            }
          >
            {sendReplyM.isPending ? "Sender…" : pendingSend !== null ? "Sender om litt…" : "Send svar"}
          </button>
        </div>

        {confirmOpen && (
          <div
            className="absolute inset-0 z-10 flex items-center justify-center bg-black/30"
            data-testid="overlay-bekreft-svar"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-[480px] max-w-[92%] bg-white rounded-lg shadow-xl border border-slate-200 flex flex-col max-h-[80%]">
              <div className="px-5 py-3 border-b border-slate-200">
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">Bekreft utgående svar</div>
                <div className="text-sm font-semibold text-slate-900 mt-0.5" data-testid="text-bekreft-tittel">
                  Send {sendChannel === "sms" ? "SMS" : "e-post"} til {customerName}
                </div>
              </div>
              <div className="px-5 py-3 space-y-2 overflow-auto">
                <div className="text-[11px] text-slate-500">
                  Kanal: <span className="font-semibold text-slate-800">{sendChannel === "sms" ? "SMS" : "E-post"}</span>
                  {" · "}Mottaker: <span className="font-mono text-slate-700" data-testid="text-bekreft-mottaker">
                    {sendChannel === "sms" ? customerPhone : customerEmail}
                  </span>
                </div>
                {sendChannel === "sms" && (
                  <div
                    className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900"
                    data-testid="text-bekreft-sms-varsel"
                  >
                    SMS er betalt og kan ikke trekkes tilbake etter utsendelse.
                  </div>
                )}
                <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[12px] text-slate-800 whitespace-pre-wrap" data-testid="text-bekreft-render">
                  {draft.trim()}
                </div>
              </div>
              <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50/60">
                <button
                  className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
                  onClick={() => setConfirmOpen(false)}
                  data-testid="btn-bekreft-avbryt"
                >
                  Avbryt
                </button>
                <button
                  className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800"
                  onClick={confirmAndSchedule}
                  data-testid="btn-bekreft-send"
                >
                  Bekreft og send
                </button>
              </div>
            </div>
          </div>
        )}

        {pendingSend && (
          <div
            className="absolute left-1/2 -translate-x-1/2 bottom-20 z-10 rounded-md bg-slate-900 text-white shadow-lg px-4 py-2.5 text-[12px] flex items-center gap-3"
            role="status"
            data-testid="toast-angre-svar"
          >
            <span>
              Sender på {pendingSend.channel === "sms" ? "SMS" : "e-post"} om{" "}
              <span className="font-semibold tabular-nums" data-testid="text-angre-nedtelling">
                {undoSecondsLeft}s
              </span>
            </span>
            <button
              className="text-[12px] font-semibold text-amber-300 hover:text-amber-200 underline-offset-2 hover:underline"
              onClick={undoPendingSend}
              data-testid="btn-angre-svar"
            >
              Angre
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function SakDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <SakDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
