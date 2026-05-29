// Task #2445 — Helpdesk: kø + ticket-detalj.
// Task #2465 — CSAT-fane: rapport over CSAT-invitasjoner og svar.
// Task #2467 — Live-oppdatering via /ws/helpdesk?mode=admin. Polling
// brukes kun som fallback (60 s) hvis WS-koblingen ikke er åpen.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { ACCENTS, NerveShell, Card, nettbutikkNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAdminMe } from "@/hooks/useAdminMe";
import { Facebook, Instagram, Mail, MessageSquare, Music2, Phone } from "lucide-react";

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
  // Task #2868 — true når besøkende har aktivitet i web-chat-widgeten
  // siste 90 sek (kun web_chat-kanal).
  chatLive?: boolean;
  // Task #2853 — kompakt dispatch-status fra siste agent-svar med dispatchMeta,
  // så kø-listen kan vise retry-/manuell-oppfølging-badger uten å laste hver sak.
  dispatchStatus?: {
    ok: boolean;
    dryRun: boolean;
    reason: string | null;
    error: string | null;
    retryAttempts: number;
    manualFollowupRequired: boolean;
    willRetry: boolean;
    lastRetryAt: string | null;
    sentAt: string;
  } | null;
}

interface DispatchHistoryEntry {
  at: string;
  ok: boolean;
  dryRun: boolean;
  error: string | null;
  reason: string | null;
}

interface DispatchMeta {
  ok: boolean;
  dryRun?: boolean;
  externalMessageId?: string | null;
  error?: string | null;
  // Task #2843 — for e-post-svar viser vi hvilken adresse svaret faktisk
  // gikk til/fra og hvorfor dry-run ble trigget.
  from?: string | null;
  to?: string | null;
  reason?: "outbound_blocked" | "resend_unavailable" | "missing_recipient" | "test_mode" | string | null;
  // Task #2844/#2847 — auto-retry-status fra
  // server/scheduler/helpdesk-email-reply-retry.ts.
  retryAttempts?: number;
  lastRetryAt?: string | null;
  history?: DispatchHistoryEntry[];
  manualFollowupRequired?: boolean;
}

const DISPATCH_REASON_LABEL: Record<string, string> = {
  outbound_blocked: "Outbound blokkert (test-modus)",
  resend_unavailable: "Resend ikke konfigurert",
  missing_recipient: "Mangler mottaker-adresse",
  // Task #2846 — sosial-DM-adapteren returnerer "test_mode" når
  // kanal-credentialen står i test-modus og payloaden ble logget i
  // stedet for å bli sendt til Meta/TikTok.
  test_mode: "Kanal-credential i test-modus",
};

// Task #2847 — speiler MAX_ATTEMPTS / backoffForAttempts fra
// server/scheduler/helpdesk-email-reply-retry.ts slik at innboksen kan
// vise neste planlagte retry-tidspunkt uten et eget API-kall.
const RETRY_MAX_ATTEMPTS = 6;
const RETRY_BACKOFF_BASE_MS = 5 * 60 * 1000;
const RETRY_BACKOFF_MAX_MS = 2 * 60 * 60 * 1000;

function retryBackoffMs(attempts: number): number {
  const exp = Math.max(0, attempts);
  return Math.min(RETRY_BACKOFF_BASE_MS * Math.pow(2, exp), RETRY_BACKOFF_MAX_MS);
}

function fmtClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" });
}

function isRetryableMeta(meta: DispatchMeta | null | undefined): boolean {
  if (!meta) return false;
  if (meta.manualFollowupRequired === true) return false;
  if (meta.ok === false) return true;
  if (meta.dryRun === true && meta.reason === "resend_unavailable") return true;
  return false;
}

interface MessageAttachment {
  objectPath: string;
  filename: string;
  contentType: string;
  size: number;
}

interface OrbKbSource {
  id: string;
  title: string;
  score: number;
}

interface TicketMessage {
  id: string;
  authorKind: "customer" | "agent" | "orb" | "system";
  bodyText: string;
  isInternalNote: boolean;
  sentAt: string;
  // Task #2828 — outbound dispatch-resultat for agent-svar via DM-kanaler.
  // `dryRun: true` betyr at credentialen sto i test-modus og payloaden
  // ikke ble levert til kunden.
  dispatchMeta?: DispatchMeta | null;
  // Task #2912 — bilde-vedlegg som kunden laster opp i chat-widgeten.
  attachments?: MessageAttachment[] | null;
  // Task #3082 — KB-artikler Orb brukte som kontekst for dette svaret.
  orbMeta?: { kbSources?: OrbKbSource[]; confidence?: number; intent?: string; handoff?: boolean; reason?: string } | null;
  // Task #2931 — forfatter-info for agent/orb-meldinger og interne notater.
  authorName?: string | null;
  authorAvatarUrl?: string | null;
}

interface Macro { id: string; name: string; bodyTemplate: string }

interface TicketCsat {
  score: number | null;
  comment: string | null;
  sentAt: string;
  answeredAt: string | null;
  channel: string;
}

const STATUS_OPTIONS = ["new","awaiting_agent","in_progress","awaiting_customer","resolved","closed"];
const STATUS_LABEL: Record<string,string> = {
  new: "Ny", awaiting_agent: "Venter agent", in_progress: "Pågår",
  awaiting_customer: "Venter kunde", resolved: "Løst", closed: "Lukket",
};
const PRIORITY_OPTIONS = ["low","normal","high","urgent"];
const CHANNEL_LABEL: Record<string,string> = {
  email: "E-post",
  web_chat: "Chat",
  sms: "SMS",
  facebook_dm: "Facebook Messenger",
  instagram_dm: "Instagram DM",
  tiktok_dm: "TikTok DM",
};
const CHANNEL_FILTER_OPTIONS = ["email","web_chat","sms","facebook_dm","instagram_dm","tiktok_dm"];

function ChannelIcon({ channel, className }: { channel: string; className?: string }) {
  const cls = className ?? "h-3.5 w-3.5";
  switch (channel) {
    case "email": return <Mail className={cls} aria-hidden />;
    case "web_chat": return <MessageSquare className={cls} aria-hidden />;
    case "sms": return <Phone className={cls} aria-hidden />;
    case "facebook_dm": return <Facebook className={cls} aria-hidden />;
    case "instagram_dm": return <Instagram className={cls} aria-hidden />;
    case "tiktok_dm": return <Music2 className={cls} aria-hidden />;
    default: return null;
  }
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("nb-NO");
}

type Tab = "queue" | "csat";

export default function HelpdeskInnboks() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user: me } = useAdminMe();
  const [tab, setTab] = useState<Tab>("queue");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [channelFilter, setChannelFilter] = useState<string>("");
  const [search, setSearch] = useState("");
  // Task #2483 — togler i kø-headeren: "Mine saker med CSAT" og "Mine lave (≤2)".
  // `lowOnly` impliserer at vi også viser kun besvarte saker (score ≤ 2).
  const [myCsatOnly, setMyCsatOnly] = useState(false);
  const [myLowCsatOnly, setMyLowCsatOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  // Task #2927 — ref til admin-WS-objektet slik at TicketDetail kan sende
  // typing-events uten å starte en ny kobling.
  const adminWsRef = useRef<WebSocket | null>(null);
  // Task #2479 — Når agenten klikker "Min CSAT"-badgen i innboksen sender vi
  // brukeren til CSAT-fanen forhåndsfiltrert på sin egen agent-id.
  const [csatAgentFilter, setCsatAgentFilter] = useState<{ id: string; name: string } | null>(null);

  // Task #2479 — Min CSAT siste 30 d for innlogget agent. Reuses
  // /csat/by-agent?agentId=me som returnerer maks én rad (agentens egen).
  const myCsatQ = useQuery({
    queryKey: ["/api/admin/helpdesk/csat/by-agent", "me", 30],
    queryFn: () => fetchJson<{ agents: AgentCsatRow[]; days: number }>(
      `/api/admin/helpdesk/csat/by-agent?days=30&agentId=me`,
    ),
    enabled: !!me?.id,
    refetchInterval: 60000,
  });
  const myCsat = myCsatQ.data?.agents?.[0] ?? null;
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;

  const ticketsQ = useQuery({
    queryKey: ["/api/admin/helpdesk/tickets", statusFilter, channelFilter, search, myCsatOnly, myLowCsatOnly],
    queryFn: () => fetchJson<{ tickets: HelpdeskTicket[]; total: number }>(
      `/api/admin/helpdesk/tickets?${new URLSearchParams({
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(channelFilter ? { channel: channelFilter } : {}),
        ...(search ? { search } : {}),
        ...((myCsatOnly || myLowCsatOnly) ? { assignee: "me", csatAnsweredOnly: "1" } : {}),
        ...(myLowCsatOnly ? { csatScoreMax: "2" } : {}),
      }).toString()}`,
    ),
    // WS dytter inn nye events; polling kun som sikkerhetsnett.
    refetchInterval: wsConnected ? 60000 : 8000,
  });

  const detailQ = useQuery({
    queryKey: ["/api/admin/helpdesk/tickets", selectedId],
    queryFn: () => fetchJson<{
      ticket: HelpdeskTicket;
      messages: TicketMessage[];
      csat: TicketCsat | null;
      // Task #2842 — null for ikke-DM-kanaler.
      channelTestMode: { hasCredential: boolean; testMode: boolean } | null;
    }>(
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
      ws.onopen = () => { attempts = 0; setWsConnected(true); adminWsRef.current = ws; };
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
        adminWsRef.current = null;
        scheduleReconnect();
      };
      ws.onerror = () => {
        setWsConnected(false);
        adminWsRef.current = null;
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
      <div className="mb-3 flex items-center gap-2 text-sm">
        <button
          data-testid="tab-queue"
          onClick={() => setTab("queue")}
          className={`px-3 py-1 rounded border ${tab === "queue" ? "border-amber-500/60 bg-amber-500/10 text-amber-100" : "border-amber-700/30 text-amber-200/60"}`}
        >Innboks</button>
        <button
          data-testid="tab-csat"
          onClick={() => setTab("csat")}
          className={`px-3 py-1 rounded border ${tab === "csat" ? "border-amber-500/60 bg-amber-500/10 text-amber-100" : "border-amber-700/30 text-amber-200/60"}`}
        >CSAT</button>
        <span
          data-testid="status-live-connection"
          title={
            wsConnected
              ? "Sanntids-koblingen er aktiv. Nye tickets vises umiddelbart."
              : "Sanntids-koblingen er nede. Innboksen oppdateres via polling hvert 8. sekund, så du kan se data som er noen sekunder gamle."
          }
          className={`ml-auto inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] uppercase tracking-wider ${
            wsConnected
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : "border-amber-500/40 bg-amber-500/10 text-amber-200"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              wsConnected ? "bg-emerald-400" : "bg-amber-400 animate-pulse"
            }`}
          />
          {wsConnected ? "Live" : "Reconnecter…"}
        </span>
      </div>
      {tab === "csat" ? (
        <CsatReport
          agentFilter={csatAgentFilter}
          onClearAgentFilter={() => setCsatAgentFilter(null)}
        />
      ) : (
      <div className="grid grid-cols-12 gap-4">
        {/* Task #2850 — Banner som varsler agenten når en eller flere DM-
            kanaler har permanent feilet siste 24 t, slik at token kan
            roteres før flere DM-er feiler. */}
        <div className="col-span-12">
          <DmTokenFailureBanner />
        </div>
        {/* Task #2485 — Lav-CSAT-widget. Vises over køen så agenten
            ikke mister oversikten over åpne 1–2-svar selv om bell-
            notifikasjonen er lest bort. */}
        <div className="col-span-12">
          <LowCsatWidget
            onSelectTicket={(id) => setSelectedId(id)}
            selectedId={selectedId}
          />
        </div>
        {me?.id && (
          <div className="col-span-12">
            <button
              type="button"
              data-testid="badge-my-csat"
              onClick={() => {
                if (!me?.id) return;
                setCsatAgentFilter({ id: me.id, name: me.name });
                setTab("csat");
              }}
              title="Klikk for å se egne CSAT-svar"
              className="inline-flex items-center gap-3 rounded-md border border-amber-700/30 bg-amber-500/5 px-3 py-2 text-left hover:border-amber-500/60 hover:bg-amber-500/10 transition"
            >
              <span className="text-xs uppercase tracking-wider text-amber-200/60">Min CSAT · 30 d</span>
              {myCsatQ.isLoading ? (
                <span className="text-sm text-amber-200/50">laster…</span>
              ) : myCsat && myCsat.answered > 0 ? (
                <>
                  <span
                    data-testid="text-my-csat-average"
                    className={`text-lg font-semibold ${
                      myCsat.average >= 4 ? "text-emerald-300"
                      : myCsat.average >= 3 ? "text-amber-200"
                      : "text-rose-300"
                    }`}
                  >{myCsat.average.toFixed(2)}</span>
                  <span className="text-xs text-amber-200/60" data-testid="text-my-csat-count">
                    {myCsat.answered} svar{myCsat.sent > myCsat.answered ? ` av ${myCsat.sent} sendt` : ""}
                  </span>
                </>
              ) : (
                <span className="text-sm text-amber-200/50" data-testid="text-my-csat-empty">
                  Ingen svar enda
                </span>
              )}
            </button>
          </div>
        )}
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
              <select
                data-testid="filter-channel"
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value)}
                className="text-sm rounded border border-amber-700/30 bg-black/20 px-2 py-1"
                title="Filtrer på kanal"
              >
                <option value="">Alle kanaler</option>
                {CHANNEL_FILTER_OPTIONS.map((c) => <option key={c} value={c}>{CHANNEL_LABEL[c] ?? c}</option>)}
              </select>
              <input
                data-testid="input-search"
                placeholder="Søk emne/avsender"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="flex-1 text-sm rounded border border-amber-700/30 bg-black/20 px-2 py-1"
              />
            </div>
            {me?.id && (
              <div className="flex gap-2 mb-3 text-xs">
                <button
                  type="button"
                  data-testid="toggle-my-csat"
                  onClick={() => {
                    setMyCsatOnly((v) => {
                      const next = !v;
                      if (next) setMyLowCsatOnly(false);
                      return next;
                    });
                  }}
                  aria-pressed={myCsatOnly}
                  className={`px-2 py-1 rounded border ${
                    myCsatOnly
                      ? "border-amber-500/60 bg-amber-500/15 text-amber-100"
                      : "border-amber-700/30 text-amber-200/70 hover:border-amber-500/40"
                  }`}
                  title="Vis kun mine saker med CSAT-svar"
                >Mine m/ CSAT</button>
                <button
                  type="button"
                  data-testid="toggle-my-low-csat"
                  onClick={() => {
                    setMyLowCsatOnly((v) => {
                      const next = !v;
                      if (next) setMyCsatOnly(false);
                      return next;
                    });
                  }}
                  aria-pressed={myLowCsatOnly}
                  className={`px-2 py-1 rounded border ${
                    myLowCsatOnly
                      ? "border-rose-500/60 bg-rose-500/15 text-rose-100"
                      : "border-amber-700/30 text-amber-200/70 hover:border-rose-500/40"
                  }`}
                  title="Vis kun mine saker med lav CSAT (≤2)"
                >Mine lave (≤2)</button>
                {(myCsatOnly || myLowCsatOnly) && (
                  <button
                    type="button"
                    data-testid="button-clear-my-csat-filter"
                    onClick={() => { setMyCsatOnly(false); setMyLowCsatOnly(false); }}
                    className="px-2 py-1 rounded border border-amber-700/30 text-amber-200/60 hover:text-amber-100"
                  >Fjern</button>
                )}
              </div>
            )}
            <ul className="divide-y divide-amber-700/10 max-h-[60vh] overflow-y-auto">
              {tickets.map((t) => (
                <li
                  key={t.id}
                  data-testid={`ticket-row-${t.id}`}
                  className={`p-2 cursor-pointer hover:bg-amber-500/5 ${selectedId === t.id ? "bg-amber-500/10" : ""}`}
                  onClick={() => setSelectedId(t.id)}
                >
                  <div className="flex items-center justify-between text-xs text-amber-200/60">
                    <span
                      className="inline-flex items-center gap-1"
                      data-testid={`ticket-channel-${t.id}`}
                      title={CHANNEL_LABEL[t.channel] ?? t.channel}
                    >
                      <ChannelIcon channel={t.channel} />
                      #{t.ticketNumber} · {CHANNEL_LABEL[t.channel] ?? t.channel}
                      {t.chatLive && (
                        <span
                          data-testid={`badge-chat-live-${t.id}`}
                          title="Besøkende er aktiv i widgeten nå"
                          className="ml-1 inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-emerald-200"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          Live
                        </span>
                      )}
                    </span>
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
                  {/* Task #2853 — retry-/manuell-oppfølging-badger fra siste
                      agent-svar, så agenten ser status uten å åpne saken. */}
                  {t.dispatchStatus?.manualFollowupRequired && (
                    <div
                      data-testid={`badge-queue-dispatch-manual-${t.id}`}
                      title={
                        t.dispatchStatus.error
                          ? `Gitt opp etter ${Math.max(t.dispatchStatus.retryAttempts, 1)} forsøk — siste feil: ${t.dispatchStatus.error}`
                          : `Gitt opp etter ${Math.max(t.dispatchStatus.retryAttempts, 1)} forsøk — trenger manuell oppfølging`
                      }
                      className="mt-0.5 inline-flex items-center gap-1 rounded border border-rose-500/50 bg-rose-500/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-rose-200"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                      Manuell oppfølging
                    </div>
                  )}
                  {!t.dispatchStatus?.manualFollowupRequired && t.dispatchStatus?.willRetry && (
                    <div
                      data-testid={`badge-queue-dispatch-retry-${t.id}`}
                      title={
                        t.dispatchStatus.error
                          ? `Auto-retry pågår (forsøk ${t.dispatchStatus.retryAttempts + 1}/6) — siste feil: ${t.dispatchStatus.error}`
                          : `Auto-retry pågår (forsøk ${t.dispatchStatus.retryAttempts + 1}/6)`
                      }
                      className="mt-0.5 inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-amber-200/80"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
                      Prøver på nytt
                    </div>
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
              onTyping={(ticketId) => {
                // Task #2927 — send typing-event over admin-WS til visitor.
                const w = adminWsRef.current;
                if (!w || w.readyState !== 1 /* OPEN */) return;
                try {
                  w.send(JSON.stringify({ type: "agent.typing", ticketId, agentName: me?.name ?? null }));
                } catch { /* noop */ }
              }}
            />
          ) : (
            <Card title="Velg en sak"><div className="text-sm text-amber-200/60">Klikk en sak i køen for å åpne den.</div></Card>
          )}
        </div>
      </div>
      )}
    </NerveShell>
  );
}

// Task #2850 — Permanent DM-token-feil siste 24 t. Polling hvert 60 s
// så agenten ser feilen kort tid etter at retry-scheduleren har gitt
// opp, uten å trenge WS-event.
interface DmFailure {
  provider: "instagram_dm" | "facebook_dm" | "tiktok_dm" | string;
  count: number;
  sampleAccountId: string | null;
  sampleError: string | null;
  lastAt: string | null;
}

const DM_PROVIDER_LABEL: Record<string, string> = {
  instagram_dm: "Instagram DM",
  facebook_dm: "Facebook Messenger",
  tiktok_dm: "TikTok DM",
};

// Task #2854 — proaktivt varsel om DM-credentials som utløper innen 7
// dager, så agenten kan rotere før retry-scheduleren gir opp og det
// permanente feil-bannerét slår inn. Bruker samme channel-credentials-
// endepunktet som eskaleringer-fanen.
interface DmCredential {
  id: string;
  provider: string;
  externalAccountId: string;
  displayName: string | null;
  isActive: boolean;
  tokenExpiresAt: string | null;
}

function DmTokenFailureBanner() {
  const failQ = useQuery({
    queryKey: ["/api/admin/helpdesk/dm-permanent-failures"],
    queryFn: () => fetchJson<{ failures: DmFailure[]; total: number; windowHours: number }>(
      "/api/admin/helpdesk/dm-permanent-failures",
    ),
    refetchInterval: 60000,
  });
  const credQ = useQuery({
    queryKey: ["/api/admin/helpdesk/channel-credentials"],
    queryFn: () => fetchJson<{ credentials: DmCredential[] }>(
      "/api/admin/helpdesk/channel-credentials",
    ),
    refetchInterval: 5 * 60_000,
  });

  const data = failQ.data;
  const hasFailures = !!data && data.total > 0;

  const now = Date.now();
  const expiringSoon = (credQ.data?.credentials ?? []).filter((c) => {
    if (!c.isActive || !c.tokenExpiresAt) return false;
    const t = new Date(c.tokenExpiresAt).getTime();
    if (!Number.isFinite(t)) return false;
    return t - now < 7 * 86_400_000;
  });
  const hasExpiring = expiringSoon.length > 0;

  if (!hasFailures && !hasExpiring) return null;

  return (
    <div
      data-testid="banner-dm-token-failures"
      role="alert"
      className="rounded border border-rose-500/60 bg-rose-500/10 px-3 py-2 text-sm text-rose-100"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="font-semibold uppercase tracking-wide text-[11px] text-rose-200">
          DM-token trenger oppmerksomhet{data?.windowHours ? ` · siste ${data.windowHours} t` : ""}
        </div>
        <Link
          href="/admin/nettbutikk/helpdesk-eskaleringer"
          data-testid="link-dm-token-failures-fix"
          className="text-xs underline text-rose-100 hover:text-white"
        >
          Åpne kanal-credentials →
        </Link>
      </div>
      {hasFailures && data && (
        <>
          <div className="mt-1 text-rose-100/90">
            Auto-retry har gitt opp på {data.total}{" "}
            {data.total === 1 ? "DM-svar" : "DM-svar"} — token er sannsynligvis
            ugyldig og må roteres før flere meldinger feiler.
          </div>
          <ul className="mt-2 flex flex-wrap gap-2">
            {data.failures.map((f) => (
              <li
                key={f.provider}
                data-testid={`dm-failure-${f.provider}`}
                title={[
                  f.sampleAccountId ? `Konto: ${f.sampleAccountId}` : null,
                  f.sampleError ? `Feil: ${f.sampleError}` : null,
                  f.lastAt ? `Sist forsøk: ${fmtTime(f.lastAt)}` : null,
                ].filter(Boolean).join("\n") || undefined}
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/60 bg-rose-500/15 px-2 py-0.5 text-[11px]"
              >
                <ChannelIcon channel={f.provider} />
                <span>{DM_PROVIDER_LABEL[f.provider] ?? f.provider}</span>
                <span
                  data-testid={`dm-failure-count-${f.provider}`}
                  className="font-semibold"
                >· {f.count}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {hasExpiring && (
        <div data-testid="dm-token-expiring-field" className="mt-2 border-t border-rose-400/30 pt-2">
          <div className="text-[11px] uppercase tracking-wide text-rose-200/90">
            Roter proaktivt — utløper innen 7 dager
          </div>
          <ul className="mt-1 flex flex-wrap gap-2">
            {expiringSoon.map((c) => {
              const ts = new Date(c.tokenExpiresAt!).getTime();
              const daysLeft = Math.floor((ts - now) / 86_400_000);
              const label = daysLeft < 0
                ? `utløpt for ${Math.abs(daysLeft)} d siden`
                : daysLeft === 0
                  ? "utløper i dag"
                  : `${daysLeft} d igjen`;
              return (
                <li
                  key={c.id}
                  data-testid={`dm-token-expiring-${c.id}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/60 bg-rose-500/15 px-2 py-0.5 text-[11px]"
                  title={`${c.externalAccountId} · ${new Date(c.tokenExpiresAt!).toLocaleString("nb-NO")}`}
                >
                  <ChannelIcon channel={c.provider} />
                  <span>{DM_PROVIDER_LABEL[c.provider] ?? c.provider}</span>
                  <span className="font-semibold">· {label}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

interface CsatRow {
  id: string;
  ticketId: string;
  ticketNumber: number;
  subject: string;
  contactEmail: string | null;
  contactName: string | null;
  channel: string;
  recipient: string | null;
  score: number | null;
  comment: string | null;
  sentAt: string;
  answeredAt: string | null;
  remindedAt: string | null;
}

interface AgentCsatRow {
  agentId: string | null;
  agentName: string;
  sent: number;
  answered: number;
  average: number;
  responseRate: number;
  distribution: Record<string, number>;
}

interface CsatReportData {
  rows: CsatRow[];
  stats: {
    total: number;
    totalAnswered: number;
    average: number;
    responseRate: number;
    distribution: Record<string, number>;
    days: number;
  };
}

interface CsatReportProps {
  // Task #2479 — Når satt, forhåndsfilter CSAT-tabellene på denne agenten
  // (kommer fra "Min CSAT"-badgen i Helpdesk-innboksen).
  agentFilter?: { id: string; name: string } | null;
  onClearAgentFilter?: () => void;
}

function CsatReport({ agentFilter = null, onClearAgentFilter }: CsatReportProps = {}) {
  const [days, setDays] = useState(30);
  const agentQs = agentFilter ? `&agentId=${encodeURIComponent(agentFilter.id)}` : "";
  const csatQ = useQuery({
    queryKey: ["/api/admin/helpdesk/csat", days, agentFilter?.id ?? null],
    queryFn: () => fetchJson<CsatReportData>(
      `/api/admin/helpdesk/csat?days=${days}${agentQs}`,
    ),
    refetchInterval: 30000,
  });
  const agentQ = useQuery({
    queryKey: ["/api/admin/helpdesk/csat/by-agent", days, agentFilter?.id ?? null],
    queryFn: () => fetchJson<{ agents: AgentCsatRow[]; days: number }>(
      `/api/admin/helpdesk/csat/by-agent?days=${days}${agentQs}`,
    ),
    refetchInterval: 30000,
  });
  const data = csatQ.data;
  const dist = data?.stats.distribution ?? { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const max = Math.max(1, ...Object.values(dist).map((v) => Number(v)));

  return (
    <div className="grid grid-cols-12 gap-4">
      {agentFilter && (
        <div className="col-span-12">
          <div
            data-testid="csat-agent-filter-chip"
            className="inline-flex items-center gap-2 rounded-full border border-amber-500/60 bg-amber-500/10 px-3 py-1 text-xs text-amber-100"
          >
            <span>Filtrert på agent: <strong>{agentFilter.name}</strong></span>
            {onClearAgentFilter && (
              <button
                data-testid="button-csat-agent-filter-clear"
                onClick={onClearAgentFilter}
                className="text-amber-200/70 hover:text-amber-100"
                aria-label="Fjern agent-filter"
              >×</button>
            )}
          </div>
        </div>
      )}
      <div className="col-span-12 lg:col-span-4">
        <Card title="CSAT — sammendrag" subtitle={`Siste ${days} dager${agentFilter ? ` · ${agentFilter.name}` : ""}`}>
          <div className="flex gap-2 mb-3 text-xs">
            {[7, 30, 90, 180].map((d) => (
              <button
                key={d}
                data-testid={`csat-range-${d}`}
                onClick={() => setDays(d)}
                className={`px-2 py-1 rounded border ${days === d ? "border-amber-500/60 bg-amber-500/10" : "border-amber-700/30 text-amber-200/60"}`}
              >{d} d</button>
            ))}
          </div>
          {data ? (
            <div className="space-y-3">
              <div>
                <div className="text-3xl font-semibold text-amber-100" data-testid="text-csat-average">{data.stats.average.toFixed(2)}</div>
                <div className="text-xs text-amber-200/60">Snitt-score (1–5)</div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <div className="text-amber-100" data-testid="text-csat-total">{data.stats.total}</div>
                  <div className="text-xs text-amber-200/60">Sendt</div>
                </div>
                <div>
                  <div className="text-amber-100" data-testid="text-csat-answered">{data.stats.totalAnswered}</div>
                  <div className="text-xs text-amber-200/60">Besvart</div>
                </div>
                <div>
                  <div className="text-amber-100">{Math.round(data.stats.responseRate * 100)}%</div>
                  <div className="text-xs text-amber-200/60">Svarrate</div>
                </div>
              </div>
              <div className="pt-2">
                <div className="text-xs text-amber-200/60 mb-1">Fordeling</div>
                {[5, 4, 3, 2, 1].map((s) => {
                  const v = Number(dist[s as unknown as keyof typeof dist] ?? 0);
                  const w = Math.round((v / max) * 100);
                  return (
                    <div key={s} className="flex items-center gap-2 mb-1 text-xs">
                      <span className="w-4 text-amber-200/80">{s}</span>
                      <div className="flex-1 h-2 rounded bg-black/30 overflow-hidden">
                        <div className="h-full bg-amber-500/70" style={{ width: `${w}%` }} />
                      </div>
                      <span className="w-6 text-right text-amber-200/60">{v}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="text-sm text-amber-200/60">Laster…</div>
          )}
        </Card>
      </div>
      <div className="col-span-12 lg:col-span-8 space-y-4">
        <Card title="Pr. agent" subtitle={`Snitt-score, antall svar og fordeling siste ${days} dager`}>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-amber-200/60">
                <tr className="text-left">
                  <th className="py-1 pr-3">Agent</th>
                  <th className="py-1 pr-3">Snitt</th>
                  <th className="py-1 pr-3">Svar</th>
                  <th className="py-1 pr-3">Sendt</th>
                  <th className="py-1 pr-3">Svarrate</th>
                  <th className="py-1 pr-3">Fordeling (5-4-3-2-1)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-700/10">
                {(agentQ.data?.agents ?? []).map((a) => (
                  <tr key={a.agentId ?? "__unassigned__"} data-testid={`csat-agent-row-${a.agentId ?? "unassigned"}`}>
                    <td className="py-1 pr-3 align-top text-amber-100">{a.agentName}</td>
                    <td
                      className="py-1 pr-3 align-top font-semibold"
                      data-testid={`text-csat-agent-average-${a.agentId ?? "unassigned"}`}
                    >
                      {a.answered > 0 ? (
                        <span className={
                          a.average >= 4 ? "text-emerald-300"
                          : a.average >= 3 ? "text-amber-200"
                          : "text-rose-300"
                        }>{a.average.toFixed(2)}</span>
                      ) : <span className="text-amber-200/40">—</span>}
                    </td>
                    <td className="py-1 pr-3 align-top text-amber-100">{a.answered}</td>
                    <td className="py-1 pr-3 align-top text-amber-200/60">{a.sent}</td>
                    <td className="py-1 pr-3 align-top text-amber-200/60">{Math.round(a.responseRate * 100)}%</td>
                    <td className="py-1 pr-3 align-top text-amber-200/70 font-mono">
                      {[5, 4, 3, 2, 1].map((s) => Number(a.distribution[s] ?? a.distribution[String(s)] ?? 0)).join(" · ")}
                    </td>
                  </tr>
                ))}
                {(agentQ.data?.agents.length ?? 0) === 0 && (
                  <tr><td colSpan={6} className="py-4 text-center text-amber-200/50">Ingen CSAT-aktivitet pr. agent i perioden.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Svar pr. sak" subtitle={`${data?.rows.length ?? 0} rad(er)`}>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-amber-200/60">
                <tr className="text-left">
                  <th className="py-1 pr-3">Sak</th>
                  <th className="py-1 pr-3">Kunde</th>
                  <th className="py-1 pr-3">Score</th>
                  <th className="py-1 pr-3">Kommentar</th>
                  <th className="py-1 pr-3">Sendt</th>
                  <th className="py-1 pr-3">Påminnet</th>
                  <th className="py-1 pr-3">Besvart</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-700/10">
                {(data?.rows ?? []).map((r) => (
                  <tr key={r.id} data-testid={`csat-row-${r.id}`}>
                    <td className="py-1 pr-3 align-top">
                      <div className="text-amber-100">#{r.ticketNumber}</div>
                      <div className="text-amber-200/50 truncate max-w-[160px]">{r.subject}</div>
                    </td>
                    <td className="py-1 pr-3 align-top">{r.contactName ?? r.recipient ?? r.contactEmail ?? "—"}</td>
                    <td className="py-1 pr-3 align-top">
                      {r.score == null ? <span className="text-amber-200/40">venter</span> : <span className="text-amber-100 font-semibold">{r.score}/5</span>}
                    </td>
                    <td className="py-1 pr-3 align-top text-amber-200/70 max-w-[280px]">{r.comment ?? "—"}</td>
                    <td className="py-1 pr-3 align-top text-amber-200/50">{fmtTime(r.sentAt)}</td>
                    <td className="py-1 pr-3 align-top">
                      {r.remindedAt ? (
                        <span
                          data-testid={`csat-reminded-${r.id}`}
                          className="inline-block px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-100 text-[10px]"
                          title={fmtTime(r.remindedAt)}
                        >Sendt {fmtTime(r.remindedAt)}</span>
                      ) : (
                        <span className="text-amber-200/40">—</span>
                      )}
                    </td>
                    <td className="py-1 pr-3 align-top text-amber-200/50">{r.answeredAt ? fmtTime(r.answeredAt) : "—"}</td>
                  </tr>
                ))}
                {(data?.rows.length ?? 0) === 0 && (
                  <tr><td colSpan={7} className="py-4 text-center text-amber-200/50">Ingen CSAT-utsendinger i perioden.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}

// Task #2485 — Widget i Helpdesk-innboks som lister åpne tickets med
// lav CSAT (≤ 2) så agenten ikke mister oversikten hvis bell-
// notifikasjonen er lest bort. Default-scope = innlogget agent; toggle
// til "Team" for ledere. "Vis fulgt opp" tar med saker som allerede er
// markert (eks. for ledere som vil se hva som er gjort).
interface LowCsatRow {
  id: string;
  ticketId: string;
  ticketNumber: number;
  subject: string;
  status: string;
  contactName: string | null;
  contactEmail: string | null;
  assigneeUserId: string | null;
  assigneeName: string | null;
  score: number;
  comment: string | null;
  answeredAt: string;
  followUpAt: string | null;
  followUpBy: string | null;
  followUpByName: string | null;
}

function LowCsatWidget({
  onSelectTicket,
  selectedId,
}: {
  onSelectTicket: (id: string) => void;
  selectedId: string | null;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [scope, setScope] = useState<"mine" | "team">("mine");
  const [includeDone, setIncludeDone] = useState(false);

  const lowQ = useQuery({
    queryKey: ["/api/admin/helpdesk/csat/low", scope, includeDone],
    queryFn: () => fetchJson<{ rows: LowCsatRow[]; scope: string; days: number; includeDone: boolean }>(
      `/api/admin/helpdesk/csat/low?scope=${scope}${includeDone ? "&includeDone=1" : ""}`,
    ),
    refetchInterval: 30000,
  });

  const markM = useMutation({
    mutationFn: async ({ ticketId, done }: { ticketId: string; done: boolean }) =>
      apiRequest("POST", `/api/admin/helpdesk/tickets/${ticketId}/csat-followup`, { done }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/csat/low"] });
    },
    onError: (e) => toast({
      title: "Kunne ikke oppdatere oppfølging",
      description: String(e instanceof Error ? e.message : e),
      variant: "destructive",
    }),
  });

  const rows = lowQ.data?.rows ?? [];
  const pending = rows.filter((r) => !r.followUpAt);

  return (
    <Card
      title="Lav CSAT — krever oppfølging"
      subtitle={
        lowQ.isLoading
          ? "Henter…"
          : `${pending.length} åpne sak(er) med score ≤ 2${includeDone && rows.length > pending.length ? ` · ${rows.length - pending.length} fulgt opp` : ""}`
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <div className="inline-flex rounded border border-amber-700/30 overflow-hidden">
          <button
            data-testid="lowcsat-scope-mine"
            onClick={() => setScope("mine")}
            className={`px-2 py-1 ${scope === "mine" ? "bg-amber-500/20 text-amber-100" : "text-amber-200/60"}`}
          >Mine</button>
          <button
            data-testid="lowcsat-scope-team"
            onClick={() => setScope("team")}
            className={`px-2 py-1 ${scope === "team" ? "bg-amber-500/20 text-amber-100" : "text-amber-200/60"}`}
          >Team</button>
        </div>
        <label className="inline-flex items-center gap-1 text-amber-200/70">
          <input
            type="checkbox"
            data-testid="lowcsat-include-done"
            checked={includeDone}
            onChange={(e) => setIncludeDone(e.target.checked)}
          />
          Vis fulgt opp
        </label>
      </div>
      {rows.length === 0 ? (
        <div
          data-testid="lowcsat-empty"
          className="text-sm text-amber-200/50"
        >
          Ingen lav-CSAT-saker som krever oppfølging{scope === "mine" ? " for deg" : ""}.
        </div>
      ) : (
        <ul className="divide-y divide-amber-700/10 max-h-[40vh] overflow-y-auto">
          {rows.map((r) => {
            const isDone = !!r.followUpAt;
            return (
              <li
                key={r.id}
                data-testid={`lowcsat-row-${r.ticketId}`}
                className={`py-2 ${selectedId === r.ticketId ? "bg-amber-500/5" : ""}`}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => onSelectTicket(r.ticketId)}
                    className="flex-1 text-left"
                    data-testid={`lowcsat-open-${r.ticketId}`}
                  >
                    <div className="flex items-center gap-2 text-xs text-amber-200/60">
                      <span
                        data-testid={`lowcsat-score-${r.ticketId}`}
                        className={`px-1.5 py-0.5 rounded font-semibold ${
                          r.score === 1 ? "bg-rose-500/30 text-rose-100" : "bg-rose-500/15 text-rose-200"
                        }`}
                      >{r.score}/5</span>
                      <span>#{r.ticketNumber}</span>
                      <span>· {STATUS_LABEL[r.status] ?? r.status}</span>
                      <span>· {fmtTime(r.answeredAt)}</span>
                    </div>
                    <div className="text-sm font-medium truncate text-amber-100">{r.subject}</div>
                    <div className="text-xs text-amber-200/60 truncate">
                      {r.contactName ?? r.contactEmail ?? "anonym"}
                      {r.assigneeName ? ` · Agent: ${r.assigneeName}` : " · Ikke tildelt"}
                    </div>
                    {r.comment && (
                      <div
                        data-testid={`lowcsat-comment-${r.ticketId}`}
                        className="mt-1 text-xs italic text-amber-200/70 line-clamp-2"
                      >“{r.comment}”</div>
                    )}
                    {isDone && (
                      <div
                        data-testid={`lowcsat-followup-${r.ticketId}`}
                        className="mt-1 text-[11px] text-emerald-300/90"
                      >
                        Fulgt opp {fmtTime(r.followUpAt!)}{r.followUpByName ? ` · ${r.followUpByName}` : ""}
                      </div>
                    )}
                  </button>
                  <button
                    type="button"
                    data-testid={`lowcsat-toggle-${r.ticketId}`}
                    disabled={markM.isPending}
                    onClick={() => markM.mutate({ ticketId: r.ticketId, done: !isDone })}
                    className={`shrink-0 self-start text-[11px] rounded border px-2 py-1 ${
                      isDone
                        ? "border-amber-700/30 text-amber-200/70 hover:bg-amber-500/10"
                        : "border-emerald-500/40 bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/20"
                    }`}
                    title={isDone ? "Angre oppfølging" : "Marker som fulgt opp"}
                  >
                    {isDone ? "Angre" : "Marker fulgt opp"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function TicketDetail({
  data, macros, onChange, onError, onTyping,
}: {
  data: {
    ticket: HelpdeskTicket;
    messages: TicketMessage[];
    csat: TicketCsat | null;
    // Task #2842 — DM-kanaler får testMode-flagg her; null for andre kanaler.
    channelTestMode?: { hasCredential: boolean; testMode: boolean } | null;
  };
  macros: Macro[];
  onChange: () => void;
  onError: (msg: string) => void;
  // Task #2927 — kalles (debounced) når agenten skriver i reply-feltet.
  onTyping?: (ticketId: string) => void;
}) {
  const { ticket, messages, csat } = data;
  // Task #2927 — debounce-timer for typing-events.
  const typingTimerRef = useRef<number | null>(null);
  // Task #2842 — Når credentialen står i test-modus blir agentens svar
  // logget som dry-run i stedet for å sendes til kunden. Vis varsel og
  // styling-endring på Send-knappen FØR agenten trykker.
  const isTestModeActive = data.channelTestMode?.testMode === true;
  const qc = useQueryClient();
  const [reply, setReply] = useState("");
  const [internal, setInternal] = useState(false);
  // Task #2918 — "Ta over fra Orb" kan ta med et valgfritt åpningssvar
  // (fritekst eller hurtigvalg fra macros) som postes som agent-melding
  // rett etter system-meldingen.
  const [showTakeoverForm, setShowTakeoverForm] = useState(false);
  const [takeoverOpening, setTakeoverOpening] = useState("");
  // Task #2925 — Viser ferdig-rendret makro-tekst (med utfylte variabler)
  // før agenten sender, slik at vi ikke poster rå {{customer.name}}-tokens.
  const [takeoverMacroPreview, setTakeoverMacroPreview] = useState<
    { name: string; body: string } | null
  >(null);
  const [takeoverMacroPreviewError, setTakeoverMacroPreviewError] = useState<string | null>(null);
  // Task #2828 — la agenten skille reelle svar fra dry-run-loggede svar.
  // "all": alle, "real": skjul dry-run, "dryRun": kun dry-run.
  const [dispatchFilter, setDispatchFilter] = useState<"all" | "real" | "dryRun">("all");

  const visibleMessages = useMemo(() => {
    if (dispatchFilter === "all") return messages;
    return messages.filter((m) => {
      const isDryRun = m.dispatchMeta?.dryRun === true;
      // Meldinger uten dispatch (kunde-meldinger, internt notat, orb,
      // e-post-svar uten DM-dispatch) regnes som "reelle" — de er ikke
      // logget som dry-run.
      if (dispatchFilter === "dryRun") return isDryRun;
      return !isDryRun;
    });
  }, [messages, dispatchFilter]);
  const dryRunCount = useMemo(
    () => messages.filter((m) => m.dispatchMeta?.dryRun === true).length,
    [messages],
  );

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

  // Task #2913 — "Ta over fra Orb": ett klikk stopper Orb i den
  // pågående web_chat-sesjonen, claim-er saken og varsler kunden i
  // widgeten via en system-melding.
  const takeoverM = useMutation({
    mutationFn: async (openingReply: string) => apiRequest(
      "POST",
      `/api/admin/helpdesk/tickets/${ticket.id}/takeover`,
      { openingReply },
    ),
    onSuccess: () => {
      setShowTakeoverForm(false);
      setTakeoverOpening("");
      setTakeoverMacroPreview(null);
      setTakeoverMacroPreviewError(null);
      invalidate();
    },
    onError: (e) => onError(String(e instanceof Error ? e.message : e)),
  });

  // Task #2925 — Henter preview av makro-tekst med ferdige variabler.
  const takeoverMacroPreviewM = useMutation({
    mutationFn: async (macroId: string) => {
      const macro = macros.find((mm) => mm.id === macroId);
      const res = await apiRequest(
        "POST",
        `/api/admin/helpdesk/tickets/${ticket.id}/preview-macro`,
        { macroId },
      ) as unknown as { body: string };
      return { name: macro?.name ?? "Makro", body: res.body };
    },
    onSuccess: (res) => {
      setTakeoverOpening((prev) => (prev ? `${prev}\n${res.body}` : res.body));
      setTakeoverMacroPreview(res);
      setTakeoverMacroPreviewError(null);
    },
    onError: (e) => {
      setTakeoverMacroPreviewError(String(e instanceof Error ? e.message : e));
      setTakeoverMacroPreview(null);
    },
  });

  // Task #2847 — Nullstill auto-retry-telleren slik at
  // helpdesk-email-reply-retry-scheduleren plukker meldingen opp på nytt.
  const retryResetM = useMutation({
    mutationFn: async (messageId: string) => apiRequest(
      "POST",
      `/api/admin/helpdesk/tickets/${ticket.id}/messages/${messageId}/retry-reset`,
      {},
    ),
    onSuccess: invalidate,
    onError: (e) => onError(String(e instanceof Error ? e.message : e)),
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
      <div
        className="inline-flex items-center gap-1.5 mb-3 px-2 py-1 rounded border border-amber-700/30 bg-black/20 text-xs text-amber-100"
        data-testid="ticket-detail-channel"
      >
        <ChannelIcon channel={ticket.channel} />
        <span>{CHANNEL_LABEL[ticket.channel] ?? ticket.channel}</span>
      </div>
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
        {ticket.channel === "web_chat" && ticket.status !== "in_progress" && (
          <button
            data-testid="button-takeover-orb"
            className="rounded border border-emerald-500/50 bg-emerald-500/10 px-2 py-1 hover:bg-emerald-500/20 disabled:opacity-50"
            onClick={() => setShowTakeoverForm((v) => !v)}
            disabled={takeoverM.isPending}
            title="Stopper Orb og overtar samtalen. Du kan også sende et åpningssvar samtidig."
          >
            {takeoverM.isPending ? "Overtar…" : showTakeoverForm ? "Avbryt overta" : "Ta over fra Orb"}
          </button>
        )}
        {ticket.assigneeUserId && (
          <button
            data-testid="button-release"
            className="rounded border border-amber-500/30 px-2 py-1"
            onClick={() => updateM.mutate({ assigneeUserId: null })}
          >Frigi</button>
        )}
        {slaText && <span className={`px-2 py-1 rounded ${ticket.sla?.breached ? "bg-rose-500/20 text-rose-200" : "bg-amber-500/10 text-amber-200"}`}>{slaText}</span>}
        {ticket.handoffReason && <span className="px-2 py-1 rounded bg-amber-500/10">Eskalert: {ticket.handoffReason}</span>}
        {csat && csat.score != null && (
          <span
            data-testid="badge-csat-score"
            className={`px-2 py-1 rounded ${
              csat.score >= 4 ? "bg-emerald-500/20 text-emerald-200"
              : csat.score === 3 ? "bg-amber-500/20 text-amber-200"
              : "bg-rose-500/20 text-rose-200"
            }`}
            title={csat.answeredAt ? `Besvart ${fmtTime(csat.answeredAt)}` : undefined}
          >CSAT: {csat.score}/5</span>
        )}
        {csat && csat.score == null && (
          <span className="px-2 py-1 rounded bg-amber-500/5 text-amber-200/60">CSAT: venter svar</span>
        )}
      </div>
      {csat && csat.score != null && csat.comment && (
        <div
          data-testid="text-csat-comment"
          className="mb-3 rounded border border-amber-700/30 bg-black/20 p-2 text-sm text-amber-100"
        >
          <div className="text-xs text-amber-200/60 mb-1">
            Kundens kommentar{csat.answeredAt ? ` · ${fmtTime(csat.answeredAt)}` : ""}
          </div>
          <div className="whitespace-pre-wrap">{csat.comment}</div>
        </div>
      )}
      {showTakeoverForm && ticket.channel === "web_chat" && ticket.status !== "in_progress" && (
        <div
          data-testid="takeover-form"
          className="mb-3 rounded border border-emerald-500/40 bg-emerald-500/5 p-3 space-y-2"
        >
          <div className="text-xs text-emerald-100/80">
            Kunden får en system-melding om at en kollega har overtatt. Skriv et åpningssvar
            om du vil sende noe samtidig — eller la feltet stå tomt.
          </div>
          <textarea
            data-testid="textarea-takeover-opening"
            value={takeoverOpening}
            onChange={(e) => setTakeoverOpening(e.target.value)}
            placeholder="Valgfritt åpningssvar til kunden…"
            rows={3}
            maxLength={5000}
            className="w-full rounded border border-emerald-700/40 bg-black/30 px-2 py-1 text-sm"
          />
          {takeoverMacroPreview && (
            <div
              data-testid="takeover-macro-preview"
              className="rounded border border-emerald-700/40 bg-black/30 p-2 text-xs text-emerald-100"
            >
              <div className="mb-1 text-emerald-200/70">
                Forhåndsvisning av «{takeoverMacroPreview.name}» (slik kunden vil se det):
              </div>
              <div
                data-testid="text-takeover-macro-preview-body"
                className="whitespace-pre-wrap text-amber-50"
              >
                {takeoverMacroPreview.body}
              </div>
            </div>
          )}
          {takeoverMacroPreviewError && (
            <div
              data-testid="text-takeover-macro-preview-error"
              className="rounded border border-rose-500/40 bg-rose-500/10 p-2 text-xs text-rose-100"
            >
              Klarte ikke hente forhåndsvisning: {takeoverMacroPreviewError}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {macros.length > 0 && (
              <select
                data-testid="select-takeover-macro"
                value=""
                disabled={takeoverMacroPreviewM.isPending}
                onChange={(e) => {
                  const id = e.target.value;
                  if (id) takeoverMacroPreviewM.mutate(id);
                }}
                className="text-xs rounded border border-emerald-700/40 bg-black/20 px-2 py-1"
              >
                <option value="">
                  {takeoverMacroPreviewM.isPending ? "Henter forhåndsvisning…" : "Sett inn makro…"}
                </option>
                {macros.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
            <button
              type="button"
              data-testid="button-takeover-confirm"
              disabled={takeoverM.isPending}
              onClick={() => takeoverM.mutate(takeoverOpening)}
              className="ml-auto rounded border border-emerald-500/60 bg-emerald-500/20 px-3 py-1 text-sm text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50"
            >
              {takeoverM.isPending
                ? "Overtar…"
                : takeoverOpening.trim()
                  ? "Overta + send svar"
                  : "Overta uten svar"}
            </button>
          </div>
        </div>
      )}
      {dryRunCount > 0 && (
        <div
          className="flex flex-wrap items-center gap-2 mb-2 text-xs"
          data-testid="ticket-dispatch-filter"
        >
          <span className="text-amber-200/60">Dispatch:</span>
          {(["all", "real", "dryRun"] as const).map((f) => (
            <button
              key={f}
              type="button"
              data-testid={`button-dispatch-filter-${f}`}
              onClick={() => setDispatchFilter(f)}
              className={`px-2 py-0.5 rounded border ${
                dispatchFilter === f
                  ? "border-amber-400 bg-amber-500/20 text-amber-100"
                  : "border-amber-700/30 bg-black/20 text-amber-200/70 hover:bg-black/30"
              }`}
            >
              {f === "all" ? `Alle (${messages.length})`
                : f === "real" ? `Kun reelle (${messages.length - dryRunCount})`
                : `Kun dry-run (${dryRunCount})`}
            </button>
          ))}
        </div>
      )}
      <div className="space-y-2 max-h-[40vh] overflow-y-auto mb-3 pr-1">
        {visibleMessages.map((m) => {
          const isDryRun = m.dispatchMeta?.dryRun === true;
          const dispatchFailed = m.dispatchMeta && m.dispatchMeta.ok === false;
          const meta = m.dispatchMeta;
          // Task #2843 — vis kun dispatch-detaljer for agent-svar med meta
          // (e-post / DM). Customer/orb-meldinger har ingen dispatch.
          const showDispatchDetails = !!meta && (meta.from || meta.to || meta.externalMessageId);
          const reasonLabel = meta?.reason
            ? (DISPATCH_REASON_LABEL[meta.reason] ?? meta.reason)
            : null;
          // Task #2847 — auto-retry-status. Vi viser én av to badger:
          //  - "Prøver på nytt" når scheduleren fortsatt vil forsøke
          //  - "Trenger manuell oppfølging" når scheduleren har gitt opp
          const retryAttempts = meta?.retryAttempts ?? 0;
          const manualFollowup = meta?.manualFollowupRequired === true;
          const willRetry = !manualFollowup
            && isRetryableMeta(meta)
            && retryAttempts < RETRY_MAX_ATTEMPTS;
          let nextRetryLabel: string | null = null;
          if (willRetry) {
            const anchor = meta?.lastRetryAt ? new Date(meta.lastRetryAt) : new Date(m.sentAt);
            if (!Number.isNaN(anchor.getTime())) {
              const nextAt = new Date(anchor.getTime() + retryBackoffMs(retryAttempts));
              nextRetryLabel = fmtClock(nextAt.toISOString());
            }
          }
          // Tooltip-tekst med siste 3 historikk-entries (eldste først).
          const historyTip = meta?.history && meta.history.length > 0
            ? meta.history.slice(-3).map((h) => {
                const status = h.ok ? "OK" : (h.dryRun ? `dry-run (${h.reason ?? "ukjent"})` : (h.error ?? "feil"));
                return `${fmtTime(h.at)} — ${status}`;
              }).join("\n")
            : null;
          return (
            <div
              key={m.id}
              data-testid={`message-${m.id}`}
              data-dry-run={isDryRun ? "true" : undefined}
              className={`rounded p-2 text-sm ${
                m.authorKind === "customer" ? "bg-black/30" :
                m.authorKind === "orb" ? "bg-amber-500/10 border-l-2 border-amber-500/60" :
                m.isInternalNote ? "bg-yellow-900/30 border-l-2 border-yellow-500/60" :
                isDryRun ? "bg-sky-500/5 border-l-2 border-sky-400/60" :
                "bg-amber-500/5 border-l-2 border-amber-300/40"
              }`}
            >
              <div className="text-xs text-amber-200/60 mb-1 flex flex-wrap items-center gap-1.5">
                <span className="flex items-center gap-1.5">
                  {/* Task #2931 — vis forfatterens avatar og navn for agent/orb/interne notater */}
                  {m.authorAvatarUrl && m.authorKind !== "customer" && (
                    <img
                      src={m.authorAvatarUrl}
                      alt={m.authorName ?? ""}
                      data-testid={`avatar-author-${m.id}`}
                      className="w-4 h-4 rounded-full object-cover shrink-0 opacity-80"
                    />
                  )}
                  {m.authorKind === "customer"
                    ? "Kunde"
                    : m.authorKind === "orb"
                      ? (m.authorName ?? "Orb")
                      : m.isInternalNote
                        ? (m.authorName ? `${m.authorName} · Internt notat` : "Internt notat")
                        : (m.authorName ?? "Agent")
                  }{" "}· {fmtTime(m.sentAt)}
                </span>
                {isDryRun && (
                  <span
                    data-testid={`badge-dry-run-${m.id}`}
                    title={
                      reasonLabel
                        ? `Dry-run-grunn: ${reasonLabel}. Meldingen ble logget, ikke sendt til kunden.`
                        : "Credentialen står i test-modus — meldingen ble logget, ikke sendt til kunden."
                    }
                    className="px-1.5 py-0.5 rounded border border-sky-400/60 bg-sky-500/15 text-sky-100 text-[10px] uppercase tracking-wide font-semibold"
                  >
                    Dry-run — ikke sendt{reasonLabel ? ` · ${reasonLabel}` : ""}
                  </span>
                )}
                {dispatchFailed && !isDryRun && (
                  <span
                    data-testid={`badge-dispatch-failed-${m.id}`}
                    title={historyTip ?? m.dispatchMeta?.error ?? "Dispatch feilet"}
                    className="px-1.5 py-0.5 rounded border border-rose-500/60 bg-rose-500/15 text-rose-100 text-[10px] uppercase tracking-wide font-semibold"
                  >
                    Send-feil
                  </span>
                )}
                {willRetry && (
                  <span
                    data-testid={`badge-dispatch-retry-${m.id}`}
                    title={historyTip ?? "Auto-retry pågår"}
                    className="px-1.5 py-0.5 rounded border border-amber-400/60 bg-amber-500/15 text-amber-100 text-[10px] uppercase tracking-wide font-semibold"
                  >
                    Prøver på nytt (forsøk {retryAttempts + 1}/{RETRY_MAX_ATTEMPTS}
                    {nextRetryLabel ? `, neste kl. ${nextRetryLabel}` : ""})
                  </span>
                )}
                {/* Task #2849 — Når retry-scheduleren (DM eller e-post) til slutt
                    fikk levert meldingen viser vi hvor mange forsøk som var
                    nødvendige. Vises kun når ingen aktiv retry-badge står på. */}
                {!willRetry && !manualFollowup && retryAttempts > 0 && meta?.ok === true && (
                  <span
                    data-testid={`badge-dispatch-retried-${m.id}`}
                    title={historyTip ?? `Levert etter ${retryAttempts} ${retryAttempts === 1 ? "forsøk" : "forsøk"}`}
                    className="px-1.5 py-0.5 rounded border border-emerald-500/50 bg-emerald-500/15 text-emerald-100 text-[10px] uppercase tracking-wide font-semibold"
                  >
                    Prøvd {retryAttempts} {retryAttempts === 1 ? "gang" : "ganger"}
                  </span>
                )}
                {manualFollowup && (
                  <>
                    <span
                      data-testid={`badge-dispatch-manual-${m.id}`}
                      title={historyTip ?? "Auto-retry uttømt — manuell oppfølging kreves"}
                      className="px-1.5 py-0.5 rounded border border-rose-400/70 bg-rose-500/20 text-rose-100 text-[10px] uppercase tracking-wide font-semibold"
                    >
                      Gitt opp etter {Math.max(retryAttempts, 1)} {Math.max(retryAttempts, 1) === 1 ? "forsøk" : "forsøk"} — trenger manuell oppfølging
                    </span>
                    <button
                      type="button"
                      data-testid={`button-dispatch-retry-reset-${m.id}`}
                      disabled={retryResetM.isPending}
                      onClick={() => retryResetM.mutate(m.id)}
                      className="px-1.5 py-0.5 rounded border border-amber-400/70 bg-amber-500/15 text-amber-100 text-[10px] uppercase tracking-wide font-semibold hover:bg-amber-500/25 disabled:opacity-40"
                    >
                      {retryResetM.isPending ? "Nullstiller…" : "Nullstill auto-retry"}
                    </button>
                  </>
                )}
              </div>
              <div className="whitespace-pre-wrap">{m.bodyText}</div>
              {/* Task #3082 — KB-kilder Orb brukte i dette svaret. */}
              {m.authorKind === "orb" && Array.isArray(m.orbMeta?.kbSources) && m.orbMeta!.kbSources!.length > 0 && (
                <details
                  data-testid={`orb-kb-sources-${m.id}`}
                  className="mt-2 border-t border-amber-500/20 pt-1.5"
                >
                  <summary
                    className="cursor-pointer select-none text-[10px] text-amber-300/70 hover:text-amber-200 tracking-wide uppercase font-semibold"
                    data-testid={`orb-kb-sources-toggle-${m.id}`}
                  >
                    Kilder ({m.orbMeta!.kbSources!.length})
                  </summary>
                  <ul className="mt-1.5 space-y-1" data-testid={`orb-kb-sources-list-${m.id}`}>
                    {m.orbMeta!.kbSources!.map((src, si) => (
                      <li key={src.id} className="flex items-center gap-1.5 text-[11px]" data-testid={`orb-kb-source-${m.id}-${si}`}>
                        <span className="text-amber-400/60 shrink-0 tabular-nums w-4 text-right">{si + 1}.</span>
                        <a
                          href={`/admin/nettbutikk/helpdesk-kb?article=${encodeURIComponent(src.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid={`orb-kb-source-link-${m.id}-${si}`}
                          className="truncate text-amber-200/80 hover:text-amber-100 hover:underline underline-offset-2"
                          title={`Åpne KB-artikkel (score: ${src.score})`}
                        >
                          {src.title}
                        </a>
                        <span className="shrink-0 text-amber-500/40 tabular-nums text-[10px]">
                          {Math.round(src.score * 100)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {/* Task #2912 — bilde-vedlegg fra chat-widget. Klikk åpner full-størrelse i ny fane. */}
              {Array.isArray(m.attachments) && m.attachments.length > 0 && (
                <div
                  data-testid={`msg-attachments-${m.id}`}
                  className="mt-2 flex flex-wrap gap-2"
                >
                  {m.attachments.map((att, idx) => (
                    <a
                      key={`${m.id}-att-${idx}`}
                      href={att.objectPath}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`${att.filename} (${Math.round(att.size / 1024)} kB)`}
                      data-testid={`msg-attachment-${m.id}-${idx}`}
                      className="block rounded border border-amber-700/30 overflow-hidden hover:border-amber-500/60"
                    >
                      <img
                        src={att.objectPath}
                        alt={att.filename}
                        loading="lazy"
                        className="block max-h-32 max-w-[200px] object-cover"
                      />
                    </a>
                  ))}
                </div>
              )}
              {showDispatchDetails && (
                <details
                  data-testid={`dispatch-details-${m.id}`}
                  className="mt-2 text-[11px] text-amber-200/60"
                >
                  <summary className="cursor-pointer select-none hover:text-amber-100">
                    Leverings-detaljer
                  </summary>
                  <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
                    {meta?.from && (
                      <>
                        <dt className="text-amber-200/40">Fra</dt>
                        <dd data-testid={`dispatch-from-${m.id}`} className="font-mono break-all">{meta.from}</dd>
                      </>
                    )}
                    {meta?.to && (
                      <>
                        <dt className="text-amber-200/40">Til</dt>
                        <dd data-testid={`dispatch-to-${m.id}`} className="font-mono break-all">{meta.to}</dd>
                      </>
                    )}
                    {meta?.externalMessageId && (
                      <>
                        <dt className="text-amber-200/40">Message-id</dt>
                        <dd data-testid={`dispatch-message-id-${m.id}`} className="font-mono break-all">{meta.externalMessageId}</dd>
                      </>
                    )}
                    {reasonLabel && (
                      <>
                        <dt className="text-amber-200/40">Dry-run-grunn</dt>
                        <dd data-testid={`dispatch-reason-${m.id}`}>{reasonLabel}</dd>
                      </>
                    )}
                    {meta?.error && (
                      <>
                        <dt className="text-amber-200/40">Feil</dt>
                        <dd className="text-rose-300 break-all">{meta.error}</dd>
                      </>
                    )}
                  </dl>
                </details>
              )}
            </div>
          );
        })}
      </div>
      <div className="border-t border-amber-700/20 pt-3">
        {isTestModeActive && !internal && (
          <div
            data-testid="banner-channel-test-mode"
            role="status"
            className="mb-2 rounded border border-sky-400/60 bg-sky-500/15 px-3 py-2 text-xs text-sky-100"
          >
            <div className="font-semibold uppercase tracking-wide text-[10px] text-sky-200">
              Test-modus aktiv
            </div>
            <div className="mt-0.5">
              Svaret blir <span className="font-semibold">ikke sendt til kunden</span> — det logges som dry-run fordi kanal-credentialen står i test-modus.
            </div>
          </div>
        )}
        <textarea
          data-testid="input-reply"
          value={reply}
          onChange={(e) => {
            setReply(e.target.value);
            // Task #2927 — send typing-event (debounced 800 ms) når agenten skriver
            // et vanlig svar (ikke internt notat, siden kunden ikke ser interne notater).
            if (!internal && onTyping) {
              if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current);
              typingTimerRef.current = window.setTimeout(() => {
                typingTimerRef.current = null;
                onTyping(ticket.id);
              }, 800);
            }
          }}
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
            data-dry-run={isTestModeActive && !internal ? "true" : undefined}
            disabled={!reply.trim() || replyM.isPending}
            onClick={() => replyM.mutate()}
            title={isTestModeActive && !internal
              ? "Test-modus aktiv — svaret logges som dry-run og når ikke kunden."
              : undefined}
            className={`rounded px-3 py-1 text-sm disabled:opacity-40 ${
              isTestModeActive && !internal
                ? "border border-sky-400/70 bg-sky-500/20 text-sky-100 hover:bg-sky-500/30"
                : "bg-amber-500/80 text-black"
            }`}
          >
            {replyM.isPending
              ? "Sender…"
              : internal
                ? "Lagre notat"
                : isTestModeActive
                  ? "Send (dry-run)"
                  : "Send svar"}
          </button>
        </div>
      </div>
    </Card>
  );
}
