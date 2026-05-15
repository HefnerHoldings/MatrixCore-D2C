// Task #2445 — Helpdesk: kø + ticket-detalj.
// Task #2467 — Live-oppdatering via /ws/helpdesk?mode=admin. Polling
// brukes kun som fallback (60 s) hvis WS-koblingen ikke er åpen.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, nettbutikkNav } from "./_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.amber;

interface HelpdeskTicket {
  id: string;
  ticketNumber: number;
  subject: string;
  status: string;
  priority: string;
  channel: string;
  contactEmail: string | null;
  contactName: string | null;
  assigneeUserId: string | null;
  handoffReason: string | null;
  orbConfidence: number | null;
  frustrationScore: number | null;
  intent: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  sla?: { breached: boolean; minutesRemaining: number | null };
}

interface TicketMessage {
  id: string;
  authorKind: "customer" | "agent" | "orb" | "system";
  bodyText: string;
  isInternalNote: boolean;
  sentAt: string;
}

interface Macro { id: string; name: string; bodyTemplate: string }

const STATUS_OPTIONS = ["new","awaiting_agent","in_progress","awaiting_customer","resolved","closed"];
const STATUS_LABEL: Record<string,string> = {
  new: "Ny", awaiting_agent: "Venter agent", in_progress: "Pågår",
  awaiting_customer: "Venter kunde", resolved: "Løst", closed: "Lukket",
};
const PRIORITY_OPTIONS = ["low","normal","high","urgent"];
const CHANNEL_LABEL: Record<string,string> = { email: "E-post", web_chat: "Chat", sms: "SMS" };

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("nb-NO");
}

export default function HelpdeskInnboks() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;

  const ticketsQ = useQuery({
    queryKey: ["/api/admin/helpdesk/tickets", statusFilter, search],
    queryFn: () => fetchJson<{ tickets: HelpdeskTicket[]; total: number }>(
      `/api/admin/helpdesk/tickets?${new URLSearchParams({
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(search ? { search } : {}),
      }).toString()}`,
    ),
    // WS dytter inn nye events; polling kun som sikkerhetsnett.
    refetchInterval: wsConnected ? 60000 : 8000,
  });

  const detailQ = useQuery({
    queryKey: ["/api/admin/helpdesk/tickets", selectedId],
    queryFn: () => fetchJson<{ ticket: HelpdeskTicket; messages: TicketMessage[] }>(
      `/api/admin/helpdesk/tickets/${selectedId}`,
    ),
    enabled: !!selectedId,
    refetchInterval: wsConnected ? 60000 : 8000,
  });

  useEffect(() => {
    let ws: WebSocket | null = null;
    let cancelled = false;
    let reconnectTimer: number | null = null;
    let attempts = 0;

    const connect = () => {
      if (cancelled) return;
      try {
        const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
        ws = new WebSocket(`${proto}//${window.location.host}/ws/helpdesk?mode=admin`);
      } catch {
        scheduleReconnect();
        return;
      }
      ws.onopen = () => { attempts = 0; setWsConnected(true); };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg?.type !== "helpdesk.event") return;
          const event = msg.event as { kind: string; ticketId?: string | null };
          // Refresh listen ved nye/oppdaterte tickets eller meldinger.
          qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/tickets"] });
          if (event.ticketId && event.ticketId === selectedIdRef.current) {
            qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/tickets", event.ticketId] });
          }
        } catch { /* noop */ }
      };
      ws.onclose = () => {
        setWsConnected(false);
        scheduleReconnect();
      };
      ws.onerror = () => {
        setWsConnected(false);
        try { ws?.close(); } catch { /* noop */ }
      };
    };

    const scheduleReconnect = () => {
      if (cancelled) return;
      attempts += 1;
      const delay = Math.min(30000, 1000 * 2 ** Math.min(5, attempts));
      reconnectTimer = window.setTimeout(connect, delay);
    };

    connect();
    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (ws) { try { ws.close(); } catch { /* noop */ } }
    };
  }, [qc]);

  const macrosQ = useQuery({
    queryKey: ["/api/admin/helpdesk/macros"],
    queryFn: () => fetchJson<{ macros: Macro[] }>("/api/admin/helpdesk/macros"),
  });

  const tickets = ticketsQ.data?.tickets ?? [];

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Kundeservice"
      pageCrumbs={["Nettbutikk","Kundeservice","Innboks"]}
      pageTitle="Helpdesk-innboks"
      pageSubtitle="Tickets fra alle kanaler. Orb svarer i førstelinje og eskalerer ved lav konfidens, frustrasjon eller eksplisitt forespørsel."
      nav={nettbutikkNav("helpdesk-innboks")}
      accent={accent}
      activeHub="nettbutikk"
    >
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 lg:col-span-5 xl:col-span-4">
          <Card title="Kø" subtitle={`${ticketsQ.data?.total ?? 0} sak(er)`}>
            <div className="flex gap-2 mb-3">
              <select
                data-testid="filter-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="text-sm rounded border border-amber-700/30 bg-black/20 px-2 py-1"
              >
                <option value="">Alle</option>
                {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
              <input
                data-testid="input-search"
                placeholder="Søk emne/avsender"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="flex-1 text-sm rounded border border-amber-700/30 bg-black/20 px-2 py-1"
              />
            </div>
            <ul className="divide-y divide-amber-700/10 max-h-[60vh] overflow-y-auto">
              {tickets.map((t) => (
                <li
                  key={t.id}
                  data-testid={`ticket-row-${t.id}`}
                  className={`p-2 cursor-pointer hover:bg-amber-500/5 ${selectedId === t.id ? "bg-amber-500/10" : ""}`}
                  onClick={() => setSelectedId(t.id)}
                >
                  <div className="flex items-center justify-between text-xs text-amber-200/60">
                    <span>#{t.ticketNumber} · {CHANNEL_LABEL[t.channel] ?? t.channel}</span>
                    <span>{STATUS_LABEL[t.status] ?? t.status}</span>
                  </div>
                  <div className="text-sm font-medium truncate">{t.subject}</div>
                  <div className="text-xs text-amber-200/60 truncate">
                    {t.contactName ?? t.contactEmail ?? "anonym"} · {fmtTime(t.updatedAt)}
                  </div>
                  {t.sla?.breached && <div className="text-xs text-rose-400 mt-0.5">SLA brutt</div>}
                  {t.handoffReason && (
                    <div className="text-xs text-amber-300/80 mt-0.5">Eskalert: {t.handoffReason}</div>
                  )}
                </li>
              ))}
              {tickets.length === 0 && <li className="p-4 text-sm text-amber-200/50">Ingen saker.</li>}
            </ul>
          </Card>
        </div>
        <div className="col-span-12 lg:col-span-7 xl:col-span-8">
          {selectedId && detailQ.data ? (
            <TicketDetail
              data={detailQ.data}
              macros={macrosQ.data?.macros ?? []}
              onChange={() => {
                qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/tickets"] });
              }}
              onError={(msg) => toast({ title: "Feil", description: msg, variant: "destructive" })}
            />
          ) : (
            <Card title="Velg en sak"><div className="text-sm text-amber-200/60">Klikk en sak i køen for å åpne den.</div></Card>
          )}
        </div>
      </div>
    </NerveShell>
  );
}

function TicketDetail({
  data, macros, onChange, onError,
}: {
  data: { ticket: HelpdeskTicket; messages: TicketMessage[] };
  macros: Macro[];
  onChange: () => void;
  onError: (msg: string) => void;
}) {
  const { ticket, messages } = data;
  const qc = useQueryClient();
  const [reply, setReply] = useState("");
  const [internal, setInternal] = useState(false);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/tickets", ticket.id] });
    onChange();
  };

  const replyM = useMutation({
    mutationFn: async () => apiRequest("POST", `/api/admin/helpdesk/tickets/${ticket.id}/reply`, {
      bodyText: reply, isInternalNote: internal,
    }),
    onSuccess: () => { setReply(""); setInternal(false); invalidate(); },
    onError: (e) => onError(String(e instanceof Error ? e.message : e)),
  });

  const updateM = useMutation({
    mutationFn: async (patch: Partial<{ status: string; priority: string; assigneeUserId: string | null }>) =>
      apiRequest("PATCH", `/api/admin/helpdesk/tickets/${ticket.id}`, patch),
    onSuccess: invalidate,
  });

  const claimM = useMutation({
    mutationFn: async () => apiRequest("POST", `/api/admin/helpdesk/tickets/${ticket.id}/claim`, {}),
    onSuccess: invalidate,
  });

  const macroM = useMutation({
    mutationFn: async (macroId: string) => {
      const res = await apiRequest("POST", `/api/admin/helpdesk/tickets/${ticket.id}/apply-macro`, { macroId });
      return res as unknown as { body: string };
    },
    onSuccess: (res) => {
      setReply((prev) => prev ? `${prev}\n${res.body}` : res.body);
      invalidate();
    },
  });

  // Task #2466 — KB-picker. Henter publiserte artikler og lar agent
  // sette inn body i reply-feltet med ett klikk. Bumper usage-count.
  const kbQ = useQuery({
    queryKey: ["/api/admin/helpdesk/kb", "published"],
    queryFn: () => fetchJson<{ articles: Array<{ id: string; title: string; bodyMd: string }> }>(
      "/api/admin/helpdesk/kb?publishedOnly=1",
    ),
  });
  const kbInsertM = useMutation({
    mutationFn: async (id: string) => {
      const article = kbQ.data?.articles.find((a) => a.id === id);
      if (!article) throw new Error("ikke funnet");
      setReply((prev) => prev ? `${prev}\n\n${article.bodyMd}` : article.bodyMd);
      await apiRequest("POST", `/api/admin/helpdesk/kb/${id}/used`, {});
    },
  });

  const slaText = useMemo(() => {
    if (!ticket.sla) return null;
    if (ticket.sla.breached) return "SLA brutt";
    if (ticket.sla.minutesRemaining == null) return null;
    return `${ticket.sla.minutesRemaining} min til SLA-frist`;
  }, [ticket.sla]);

  return (
    <Card
      title={`#${ticket.ticketNumber} · ${ticket.subject}`}
      subtitle={`${CHANNEL_LABEL[ticket.channel] ?? ticket.channel} · ${ticket.contactName ?? ticket.contactEmail ?? "anonym"} · ${fmtTime(ticket.createdAt)}`}
    >
      <div className="flex flex-wrap gap-2 mb-3 text-xs">
        <select
          data-testid="select-status"
          value={ticket.status}
          onChange={(e) => updateM.mutate({ status: e.target.value })}
          className="rounded border border-amber-700/30 bg-black/20 px-2 py-1"
        >
          {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <select
          data-testid="select-priority"
          value={ticket.priority}
          onChange={(e) => updateM.mutate({ priority: e.target.value })}
          className="rounded border border-amber-700/30 bg-black/20 px-2 py-1"
        >
          {PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <button
          data-testid="button-claim"
          className="rounded border border-amber-500/50 bg-amber-500/10 px-2 py-1 hover:bg-amber-500/20"
          onClick={() => claimM.mutate()}
        >
          Ta saken
        </button>
        {ticket.assigneeUserId && (
          <button
            data-testid="button-release"
            className="rounded border border-amber-500/30 px-2 py-1"
            onClick={() => updateM.mutate({ assigneeUserId: null })}
          >Frigi</button>
        )}
        {slaText && <span className={`px-2 py-1 rounded ${ticket.sla?.breached ? "bg-rose-500/20 text-rose-200" : "bg-amber-500/10 text-amber-200"}`}>{slaText}</span>}
        {ticket.handoffReason && <span className="px-2 py-1 rounded bg-amber-500/10">Eskalert: {ticket.handoffReason}</span>}
      </div>
      <div className="space-y-2 max-h-[40vh] overflow-y-auto mb-3 pr-1">
        {messages.map((m) => (
          <div
            key={m.id}
            data-testid={`message-${m.id}`}
            className={`rounded p-2 text-sm ${
              m.authorKind === "customer" ? "bg-black/30" :
              m.authorKind === "orb" ? "bg-amber-500/10 border-l-2 border-amber-500/60" :
              m.isInternalNote ? "bg-yellow-900/30 border-l-2 border-yellow-500/60" :
              "bg-amber-500/5 border-l-2 border-amber-300/40"
            }`}
          >
            <div className="text-xs text-amber-200/60 mb-1">
              {m.authorKind === "customer" ? "Kunde" : m.authorKind === "orb" ? "Orb" : m.isInternalNote ? "Internt notat" : "Agent"} · {fmtTime(m.sentAt)}
            </div>
            <div className="whitespace-pre-wrap">{m.bodyText}</div>
          </div>
        ))}
      </div>
      <div className="border-t border-amber-700/20 pt-3">
        <textarea
          data-testid="input-reply"
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          rows={4}
          placeholder="Skriv et svar til kunden..."
          className="w-full text-sm rounded border border-amber-700/30 bg-black/20 px-2 py-2"
        />
        <div className="flex items-center justify-between mt-2 gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <label className="text-xs flex items-center gap-1">
              <input
                type="checkbox"
                data-testid="checkbox-internal"
                checked={internal}
                onChange={(e) => setInternal(e.target.checked)}
              />
              Internt notat
            </label>
            {macros.length > 0 && (
              <select
                data-testid="select-macro"
                value=""
                onChange={(e) => { if (e.target.value) macroM.mutate(e.target.value); }}
                className="text-xs rounded border border-amber-700/30 bg-black/20 px-2 py-1"
              >
                <option value="">Sett inn makro…</option>
                {macros.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
            {(kbQ.data?.articles.length ?? 0) > 0 && (
              <select
                data-testid="select-kb-article"
                value=""
                onChange={(e) => { if (e.target.value) kbInsertM.mutate(e.target.value); }}
                className="text-xs rounded border border-amber-700/30 bg-black/20 px-2 py-1"
              >
                <option value="">Sett inn KB-artikkel…</option>
                {kbQ.data!.articles.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
              </select>
            )}
          </div>
          <button
            data-testid="button-send-reply"
            disabled={!reply.trim() || replyM.isPending}
            onClick={() => replyM.mutate()}
            className="rounded bg-amber-500/80 text-black px-3 py-1 text-sm disabled:opacity-40"
          >
            {replyM.isPending ? "Sender…" : internal ? "Lagre notat" : "Send svar"}
          </button>
        </div>
      </div>
    </Card>
  );
}
