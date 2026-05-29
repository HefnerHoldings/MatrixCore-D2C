// Task #2445 — Helpdesk MVP-1: storefront-side chat-boble.
// Task #2467 — Live-oppdatering via /ws/helpdesk?mode=visitor. Faller
// tilbake til polling hvert 5. s. dersom WS-kobling feiler.
// Task #2868 — Tilgjengelighet (WCAG AA): role="dialog", aria-labels,
// fokus-håndtering, Esc lukker. Mobil bottom-sheet under 480px.
// Branding hentes fra /api/storefront/v1/chat/widget/config så hvert
// front får egne farger/velkomstmelding/consent-tekst. Session-ID
// lagres i localStorage så samtalen overlever page-reload.
import { useEffect, useRef, useState } from "react";

const STORAGE_KEY_VISITOR = "matrixcore.chat.visitorId";
const STORAGE_KEY_SESSION = "matrixcore.chat.sessionId";

interface ChatAttachment {
  objectPath: string;
  filename: string;
  contentType: string;
  size: number;
}

interface ChatMessage {
  id: string;
  authorKind: string;
  bodyText: string;
  sentAt: string;
  // Task #2912 — bilde-vedlegg som kunden eller agenten har lastet opp.
  attachments?: ChatAttachment[] | null;
  // Task #2930 — per-melding agent-info (kun for agent-meldinger der
  // forfatteren er kjent). Brukes for å vise navn over hver bobble når
  // saken går mellom flere kollegaer.
  agent?: { displayName: string; avatarUrl: string | null; title?: string | null; team?: string | null } | null;
}

// Task #2919 — session-status fra polling-endepunktet brukes til å vise
// en tydelig statuslinje når agenten har overtatt samtalen, og til å
// bytte ut Orb-avataren med en agent-indikator i header-en.
type ChatSessionStatus = "orb" | "awaiting_agent" | "with_agent" | "closed";

interface ChatSessionInfo {
  status: ChatSessionStatus;
}

// Task #2926 — Agent-info (navn + evt. avatar) eksponert av messages-
// endepunktet. Kun displayName + avatarUrl — aldri e-post eller intern id.
// Task #2935 — tittel/team vises i popoveren under navnet for å gi kunden
// mer tillit (a la Intercom). Begge er valgfrie og serveren sender null
// når feltet ikke er satt; UI faller pent tilbake til generisk linje.
interface AgentInfo { displayName: string; avatarUrl: string | null; title?: string | null; team?: string | null }

// Task #2912 — Bilde-vedlegg-grenser, må matche serveren
// (server/routes/storefront-chat.ts).
const ATTACHMENT_ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;

interface WidgetConfig {
  enabled: boolean;
  primaryColor: string;
  position: "bottom-right" | "bottom-left";
  greeting: string;
  offlineMessage: string;
  consentText: string;
  showOutsideHours: boolean;
}

const DEFAULT_CONFIG: WidgetConfig = {
  enabled: true,
  primaryColor: "#111111",
  position: "bottom-right",
  greeting: "Hei! Skriv meldingen din nedenfor, så hjelper Orb deg så fort som mulig. Trenger du et menneske, klikk «Snakk med en kollega».",
  offlineMessage: "Vi er ikke tilgjengelig akkurat nå — legg igjen en melding så svarer vi snart.",
  consentText: "Ved å chatte godtar du vår personvernerklæring.",
  showOutsideHours: true,
};

function getOrCreateVisitorId(): string {
  try {
    const existing = localStorage.getItem(STORAGE_KEY_VISITOR);
    if (existing) return existing;
    const v = crypto.randomUUID();
    localStorage.setItem(STORAGE_KEY_VISITOR, v);
    return v;
  } catch {
    return `anon-${Math.random().toString(36).slice(2)}`;
  }
}

function readStoredSessionId(): string | null {
  try {
    // Task #2868 — bytter fra sessionStorage → localStorage så samtalen
    // overlever full reload / nytt fane-besøk innenfor samme browser.
    const fromLocal = localStorage.getItem(STORAGE_KEY_SESSION);
    if (fromLocal) return fromLocal;
    return sessionStorage.getItem(STORAGE_KEY_SESSION);
  } catch {
    return null;
  }
}

function storeSessionId(id: string) {
  try { localStorage.setItem(STORAGE_KEY_SESSION, id); } catch { /* noop */ }
}

// Task #2924 — ukens åpningstider fra serveren. Speiler WeeklySchedule
// fra server/services/helpdesk/business-hours.ts (ingen import over nett).
interface DayInterval { open: string; close: string }
interface WeeklySchedule {
  mon?: DayInterval[]; tue?: DayInterval[]; wed?: DayInterval[];
  thu?: DayInterval[]; fri?: DayInterval[]; sat?: DayInterval[]; sun?: DayInterval[];
}

interface Availability {
  isOpen: boolean;
  agentsOnline: number;
  timezone: string;
  nextOpenAt: string | null;
  nextCloseAt: string | null;
  estimatedWaitMinutes: number | null;
  queueDepth: number;
  avgFirstResponseMinutes: number | null;
  weeklySchedule?: WeeklySchedule | null;
}

function formatNextOpen(iso: string | null, timezone: string): string {
  if (!iso) return "snart";
  try {
    const d = new Date(iso);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60_000);
    const isTomorrow = d.toDateString() === tomorrow.toDateString();
    const time = new Intl.DateTimeFormat("nb-NO", { hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(d);
    if (sameDay) return `kl. ${time}`;
    if (isTomorrow) return `i morgen kl. ${time}`;
    const day = new Intl.DateTimeFormat("nb-NO", { weekday: "long", timeZone: timezone }).format(d);
    return `${day} kl. ${time}`;
  } catch {
    return "snart";
  }
}

// Task #2924 — Oversettelse av dag-nøkler til norske navn.
const DAY_LABELS: Record<string, string> = {
  mon: "Mandag", tue: "Tirsdag", wed: "Onsdag", thu: "Torsdag",
  fri: "Fredag", sat: "Lørdag", sun: "Søndag",
};
const DAY_ORDER = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

function BusinessHoursPanel({ schedule, timezone }: { schedule: WeeklySchedule; timezone: string }) {
  // Bygg radene — hopp over dager uten intervaller (stengt den dagen).
  const rows = DAY_ORDER.map((key) => {
    const intervals = schedule[key];
    if (!intervals || intervals.length === 0) return null;
    const timesStr = intervals.map((iv) => `${iv.open}–${iv.close}`).join(", ");
    return { key, label: DAY_LABELS[key] ?? key, timesStr };
  }).filter(Boolean) as Array<{ key: string; label: string; timesStr: string }>;

  if (rows.length === 0) return null;

  // Bestem hvilken dag vi er på nå (i tenantens tidssone) for å fremheve
  // «dagens» rad med litt fetere tekst.
  let todayKey: string | null = null;
  try {
    const dayName = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: timezone }).format(new Date());
    todayKey = dayName.toLowerCase().slice(0, 3);
  } catch { /* noop */ }

  return (
    <div
      data-testid="offline-hours-panel"
      style={{
        margin: "0 0 10px 0",
        padding: "10px 12px",
        background: "#f9fafb",
        border: "1px solid #e5e7eb",
        borderRadius: 8,
        fontSize: 12,
        color: "#374151",
      }}
    >
      <div style={{ fontWeight: 600, marginBottom: 6, color: "#111" }}>Åpningstider</div>
      <table
        aria-label="Åpningstider per ukedag"
        style={{ borderCollapse: "collapse", width: "100%" }}
      >
        <tbody>
          {rows.map(({ key, label, timesStr }) => (
            <tr key={key}>
              <td
                style={{
                  paddingRight: 8,
                  paddingBottom: 2,
                  fontWeight: key === todayKey ? 700 : 400,
                  color: key === todayKey ? "#111" : "#374151",
                  whiteSpace: "nowrap",
                  width: "45%",
                }}
              >
                {label}
              </td>
              <td
                style={{
                  paddingBottom: 2,
                  fontWeight: key === todayKey ? 700 : 400,
                  color: key === todayKey ? "#111" : "#374151",
                }}
              >
                {timesStr}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ marginTop: 6, fontSize: 11, color: "#6b7280" }}>
        Tidssone: {timezone}
      </div>
    </div>
  );
}

function useMediaMobile(): boolean {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(max-width: 480px)");
    const handler = () => setIsMobile(mq.matches);
    handler();
    mq.addEventListener?.("change", handler);
    return () => mq.removeEventListener?.("change", handler);
  }, []);
  return isMobile;
}

export function ChatBubble() {
  const [open, setOpen] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactName, setContactName] = useState("");
  const [busy, setBusy] = useState(false);
  const [handoff, setHandoff] = useState<string | null>(null);
  const [config, setConfig] = useState<WidgetConfig>(DEFAULT_CONFIG);
  // Task #2912 — vedlegg som ennå ikke er sendt + opplastings-status.
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [availability, setAvailability] = useState<Availability | null>(null);
  // Task #2919 — session-status (orb / awaiting_agent / with_agent /
  // closed). Brukes til å vise tydelig at en agent har overtatt.
  const [sessionStatus, setSessionStatus] = useState<ChatSessionStatus>("orb");
  // Task #2926 — Agentens navn + avatar når en kollega har overtatt.
  const [agent, setAgent] = useState<AgentInfo | null>(null);
  // Task #2934 — Hvilken melding sin agent-avatar har en åpen popover.
  // Lagrer melding-id i stedet for boolean så vi kun viser én popover om
  // gangen, og slik at re-render ikke "henger igjen" gammel popover når
  // listen oppdateres.
  const [openAgentPopover, setOpenAgentPopover] = useState<string | null>(null);
  // Task #2927 — typing-indikator. null = ingen skriver; "" = generisk;
  // "Lise" = navngitt agent. Auto-ryddes etter 5 s uten nytt event.
  const [agentTyping, setAgentTyping] = useState<string | null>(null);
  const agentTypingTimerRef = useRef<number | null>(null);
  const visitorIdRef = useRef<string>("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const wsConnectedRef = useRef<boolean>(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isMobile = useMediaMobile();

  useEffect(() => {
    visitorIdRef.current = getOrCreateVisitorId();
    const stored = readStoredSessionId();
    if (stored) setSessionId(stored);
  }, []);

  // Branding-config fra serveren. Bruker default hvis kallet feiler så
  // widgeten alltid kan startes (fail-open).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/storefront/v1/chat/widget/config");
        if (!r.ok) return;
        const data = (await r.json()) as Partial<WidgetConfig>;
        if (cancelled) return;
        setConfig((prev) => ({ ...prev, ...data }));
      } catch { /* noop */ }
    })();
    return () => { cancelled = true; };
  }, []);

  // Task #2914 — åpningstider + estimert kø-tid. Pollet hvert 60. s.
  // så header-statusen ikke står og «lyver» når åpningstid passerer.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const r = await fetch("/api/storefront/v1/chat/availability");
        if (!r.ok) return;
        const data = (await r.json()) as Availability;
        if (!cancelled) setAvailability(data);
      } catch { /* noop */ }
    };
    void load();
    const id = window.setInterval(load, 60_000);
    return () => { cancelled = true; window.clearInterval(id); };
  }, []);

  // Hent meldinger fra serveren (brukes både ved første åpning og etter
  // WS-events, og som fallback-polling når WS er nede).
  useEffect(() => {
    if (!open || !sessionId) return;
    let cancelled = false;
    let pollId: number | null = null;

    const fetchMessages = async () => {
      try {
        const r = await fetch(`/api/storefront/v1/chat/sessions/${sessionId}/messages`);
        if (!r.ok) return;
        // Task #2919 — vi leser også `session.status` slik at widgeten
        // kan vise tydelig at en agent har tatt over (eller at saken
        // venter på agent).
        const data = (await r.json()) as {
          messages: ChatMessage[];
          session?: { status?: ChatSessionStatus };
          agent?: AgentInfo | null;
        };
        if (cancelled) return;
        setMessages(data.messages);
        // Task #2927 — skjul typing-indikator når ny melding er hentet.
        setAgentTyping(null);
        if (agentTypingTimerRef.current !== null) {
          window.clearTimeout(agentTypingTimerRef.current);
          agentTypingTimerRef.current = null;
        }
        const nextStatus = data.session?.status;
        if (nextStatus === "orb" || nextStatus === "awaiting_agent" || nextStatus === "with_agent" || nextStatus === "closed") {
          setSessionStatus(nextStatus);
        }
        // Task #2926 — Oppdater agent-info. Fjerner navn/avatar igjen
        // hvis serveren ikke lenger returnerer noen (f.eks. ved un-assign).
        setAgent(data.agent && data.agent.displayName ? data.agent : null);
      } catch { /* noop */ }
    };

    void fetchMessages();

    // WebSocket — push fra server. Hvis det feiler eller ikke connecter,
    // faller vi tilbake til polling (5 s).
    let ws: WebSocket | null = null;
    try {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const url = `${proto}//${window.location.host}/ws/helpdesk?mode=visitor&sessionId=${encodeURIComponent(sessionId)}&visitorId=${encodeURIComponent(visitorIdRef.current)}`;
      ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => { wsConnectedRef.current = true; };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg?.type === "helpdesk.event") {
            const k = msg.event?.kind;
            if (k === "ticket.message" || k === "chat.session.updated" || k === "ticket.updated") {
              void fetchMessages();
            }
          }
          // Task #2927 — vis typing-indikator når en agent begynner å skrive.
          if (msg?.type === "agent.typing") {
            const name = typeof msg.agentName === "string" && msg.agentName ? msg.agentName : "";
            setAgentTyping(name);
            if (agentTypingTimerRef.current !== null) window.clearTimeout(agentTypingTimerRef.current);
            agentTypingTimerRef.current = window.setTimeout(() => {
              agentTypingTimerRef.current = null;
              setAgentTyping(null);
            }, 5000);
          }
        } catch { /* noop */ }
      };
      ws.onerror = () => { wsConnectedRef.current = false; };
      ws.onclose = () => {
        wsConnectedRef.current = false;
        if (cancelled) return;
        // Start polling som fallback hvis WS døde mens panelet var åpent.
        if (pollId === null) pollId = window.setInterval(fetchMessages, 5000);
      };
    } catch {
      wsConnectedRef.current = false;
    }

    // Sikkerhetsnett: hvis WS ikke er åpen innen 1.5 s, start polling.
    const fallbackTimer = window.setTimeout(() => {
      if (!wsConnectedRef.current && pollId === null) {
        pollId = window.setInterval(fetchMessages, 5000);
      }
    }, 1500);

    return () => {
      cancelled = true;
      window.clearTimeout(fallbackTimer);
      if (pollId !== null) window.clearInterval(pollId);
      if (ws) { try { ws.close(); } catch { /* noop */ } }
      wsRef.current = null;
      wsConnectedRef.current = false;
    };
  }, [open, sessionId]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages.length, open, agentTyping]);

  // Task #2868 — fokus-håndtering: når panelet åpner flytter vi fokus
  // til skrive-feltet; når det lukker går fokus tilbake til knappen.
  useEffect(() => {
    if (open) {
      const t = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
      return () => window.clearTimeout(t);
    }
    triggerRef.current?.focus();
  }, [open]);

  // Esc lukker panelet (WCAG: keyboard-tilgjengelig). Task #2934 — Esc
  // lukker først en åpen agent-popover; bare hvis ingen popover er åpen
  // lukkes hele chat-panelet. Slik unngår vi at brukeren mister hele
  // samtalen når de bare ville lukke et lite info-vindu.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (openAgentPopover !== null) {
          setOpenAgentPopover(null);
        } else {
          setOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, openAgentPopover]);

  // Task #2934 — Lukk agent-popover ved klikk utenfor avatar/popover.
  useEffect(() => {
    if (openAgentPopover === null) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest?.("[data-agent-popover-root]")) return;
      setOpenAgentPopover(null);
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [openAgentPopover]);

  const ensureSession = async (): Promise<string | null> => {
    if (sessionId) return sessionId;
    const r = await fetch("/api/storefront/v1/chat/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        visitorId: visitorIdRef.current,
        contactEmail: contactEmail || null,
        contactName: contactName || null,
      }),
    });
    if (!r.ok) return null;
    const data = (await r.json()) as { session: { id: string } };
    setSessionId(data.session.id);
    storeSessionId(data.session.id);
    return data.session.id;
  };

  const send = async () => {
    const hasText = input.trim().length > 0;
    const hasAttachments = pendingAttachments.length > 0;
    if ((!hasText && !hasAttachments) || busy || uploading) return;
    setBusy(true);
    try {
      const sid = await ensureSession();
      if (!sid) { setBusy(false); return; }
      const text = input.trim();
      const atts = pendingAttachments;
      setInput("");
      setPendingAttachments([]);
      setUploadError(null);
      setMessages((prev) => [...prev, {
        id: `local-${Date.now()}`,
        authorKind: "customer",
        bodyText: text || (atts.length > 0 ? "[bilde]" : ""),
        sentAt: new Date().toISOString(),
        attachments: atts,
      }]);
      const r = await fetch("/api/storefront/v1/chat/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: sid, bodyText: text, attachments: atts }),
      });
      if (r.ok) {
        const data = (await r.json()) as { reply: { authorKind: string; body: string } | null; handoff: { reason: string } | null };
        if (data.reply) {
          setMessages((prev) => [...prev, { id: `local-r-${Date.now()}`, authorKind: data.reply!.authorKind, bodyText: data.reply!.body, sentAt: new Date().toISOString() }]);
        }
        if (data.handoff) setHandoff(data.handoff.reason);
      } else {
        // Vis offline-melding fra branding-konfig hvis serveren svikter.
        setMessages((prev) => [...prev, { id: `local-off-${Date.now()}`, authorKind: "system", bodyText: config.offlineMessage, sentAt: new Date().toISOString() }]);
      }
    } finally {
      setBusy(false);
    }
  };

  // Task #2912 — last opp et bilde til object storage via 2-stegs flyt:
  // 1) POST /attachments → få signert PUT-URL, 2) PUT fil direkte til GCS.
  // Når begge stegene er ok lagrer vi metadata i pendingAttachments slik
  // at neste send-melding-kall inkluderer dem.
  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset så samme fil kan velges igjen om upload feilet.
    if (e.target) e.target.value = "";
    if (!file) return;
    setUploadError(null);
    if (!ATTACHMENT_ALLOWED_TYPES.includes(file.type)) {
      setUploadError("Kun JPG, PNG og WebP er tillatt.");
      return;
    }
    if (file.size > ATTACHMENT_MAX_BYTES) {
      setUploadError("Bildet er for stort (maks 5 MB).");
      return;
    }
    setUploading(true);
    try {
      const r = await fetch("/api/storefront/v1/chat/attachments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, contentType: file.type, size: file.size }),
      });
      if (!r.ok) {
        setUploadError(r.status === 429 ? "For mange opplastinger. Vent litt." : "Kunne ikke laste opp.");
        return;
      }
      const data = (await r.json()) as {
        uploadURL: string;
        objectPath: string;
        requiredHeaders?: Record<string, string>;
      };
      const putRes = await fetch(data.uploadURL, {
        method: "PUT",
        headers: { "Content-Type": file.type, ...(data.requiredHeaders ?? {}) },
        body: file,
      });
      if (!putRes.ok) {
        setUploadError("Opplasting feilet. Prøv igjen.");
        return;
      }
      setPendingAttachments((prev) => [
        ...prev,
        { objectPath: data.objectPath, filename: file.name, contentType: file.type, size: file.size },
      ]);
    } catch {
      setUploadError("Opplasting feilet. Prøv igjen.");
    } finally {
      setUploading(false);
    }
  };

  const removePendingAttachment = (idx: number) => {
    setPendingAttachments((prev) => prev.filter((_, i) => i !== idx));
  };

  const requestHuman = async () => {
    setInput("Jeg vil snakke med en kollega.");
    setTimeout(() => { void send(); }, 0);
  };

  if (!config.enabled) return null;

  // Task #2914 — skjul widgeten helt når vi er stengt og branding-konfig
  // sier `showOutsideHours = false`. Vi venter til availability er lastet
  // før vi tar avgjørelsen — ellers blir det en synlig "flash" av knappen.
  if (availability && !availability.isOpen && !config.showOutsideHours) return null;

  // Header-tekst: viser online + estimert svartid, eller offline + neste
  // åpningstid. Faller tilbake til "Kundestøtte" hvis availability mangler.
  let statusText = "";
  let statusDotColor = "#9ca3af";
  if (availability) {
    if (availability.isOpen) {
      statusDotColor = "#10b981";
      if (availability.estimatedWaitMinutes != null) {
        statusText = `Online — svarer innen ~${availability.estimatedWaitMinutes} min`;
      } else {
        statusText = "Online — vi svarer så snart vi kan";
      }
    } else if (availability.agentsOnline === 0 && availability.nextCloseAt == null && availability.nextOpenAt == null) {
      // Innenfor åpningstid, men ingen agenter er på vakt akkurat nå.
      statusDotColor = "#f59e0b";
      statusText = "Offline — ingen agenter tilgjengelig nå";
    } else {
      statusDotColor = "#9ca3af";
      const when = formatNextOpen(availability.nextOpenAt, availability.timezone);
      statusText = `Offline — åpner ${when}`;
    }
  }

  const side = config.position === "bottom-left" ? { left: 20 } : { right: 20 };

  if (!open) {
    return (
      <button
        ref={triggerRef}
        type="button"
        data-testid="button-open-chat"
        aria-label="Åpne chat med kundeservice"
        aria-haspopup="dialog"
        aria-expanded={false}
        onClick={() => setOpen(true)}
        title={statusText || undefined}
        style={{
          position: "fixed", ...side, bottom: 20, zIndex: 9999,
          background: config.primaryColor, color: "#fff", border: "none", borderRadius: 999,
          padding: "12px 18px", fontSize: 14, cursor: "pointer", boxShadow: "0 6px 20px rgba(0,0,0,0.25)",
          display: "inline-flex", alignItems: "center", gap: 8,
        }}
      >
        {availability && (
          <span
            aria-hidden="true"
            data-testid="chat-status-dot"
            style={{ display: "inline-block", width: 8, height: 8, borderRadius: 999, background: statusDotColor }}
          />
        )}
        Chat med oss
      </button>
    );
  }

  const panelStyle: React.CSSProperties = isMobile
    ? {
        position: "fixed", left: 0, right: 0, bottom: 0, top: "auto",
        width: "100vw", height: "85vh", maxHeight: "85vh",
        background: "#fff", border: "1px solid #ddd", borderRadius: "12px 12px 0 0",
        display: "flex", flexDirection: "column",
        boxShadow: "0 -10px 40px rgba(0,0,0,0.2)", fontFamily: "system-ui, sans-serif",
        zIndex: 9999,
      }
    : {
        position: "fixed", ...side, bottom: 20, zIndex: 9999,
        width: 340, maxWidth: "calc(100vw - 40px)", height: 460, maxHeight: "calc(100vh - 40px)",
        background: "#fff", border: "1px solid #ddd", borderRadius: 12, display: "flex", flexDirection: "column",
        boxShadow: "0 10px 40px rgba(0,0,0,0.2)", fontFamily: "system-ui, sans-serif",
      };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal={isMobile ? "true" : "false"}
      aria-labelledby="matrixcore-chat-title"
      data-testid="chat-panel"
      style={panelStyle}
    >
      <div style={{
        padding: "10px 14px", borderBottom: "1px solid #eee",
        display: "flex", justifyContent: "space-between", alignItems: "center",
        background: config.primaryColor, color: "#fff", borderRadius: isMobile ? "12px 12px 0 0" : "12px 12px 0 0",
      }}>
        {/* Task #2919 + #2914 — Avatar/ikon byttes basert på session-status
            (Orb vs. menneskelig kollega), og under presence-labelen viser
            vi åpningstid-status (statusText med farget prikk) når den
            finnes. */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          {/* Task #2926 — Når en agent har overtatt og vi har en avatar-URL,
              bytter vi ut det grønne 👤-ikonet med agentens profilbilde. Hvis
              avatar mangler eller bildet ikke laster, faller vi tilbake til
              det grønne ikonet. */}
          {sessionStatus === "with_agent" && agent?.avatarUrl ? (
            <img
              src={agent.avatarUrl}
              alt=""
              aria-hidden="true"
              data-testid="chat-avatar-agent"
              onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
              style={{
                width: 26, height: 26, borderRadius: 999,
                objectFit: "cover", flexShrink: 0,
                border: "2px solid #fff", background: "#16a34a",
              }}
            />
          ) : (
            <span
              aria-hidden="true"
              data-testid={sessionStatus === "with_agent" ? "chat-avatar-agent" : "chat-avatar-orb"}
              style={{
                display: "inline-flex", alignItems: "center", justifyContent: "center",
                width: 26, height: 26, borderRadius: 999,
                background: sessionStatus === "with_agent" ? "#16a34a" : "rgba(255,255,255,0.2)",
                color: "#fff", fontSize: 13, fontWeight: 600, flexShrink: 0,
                border: sessionStatus === "with_agent" ? "2px solid #fff" : "none",
              }}
            >
              {sessionStatus === "with_agent" ? "👤" : "✨"}
            </span>
          )}
          <div style={{ display: "flex", flexDirection: "column", minWidth: 0, gap: 2 }}>
            {/* Task #2926 — Når agenten er kjent viser vi navnet i header
                ("Lise") i stedet for generisk "Kollega". Faller tilbake til
                "Kollega" hvis navn mangler. */}
            <strong
              id="matrixcore-chat-title"
              data-testid="text-chat-agent-name"
              style={{ fontSize: 14, lineHeight: 1.2 }}
            >
              {sessionStatus === "with_agent"
                ? (agent?.displayName || "Kollega")
                : "Kundestøtte"}
            </strong>
            <span
              data-testid="chat-presence-label"
              style={{ fontSize: 11, opacity: 0.85, lineHeight: 1.2 }}
            >
              {sessionStatus === "with_agent"
                ? (agent?.displayName
                    ? `${agent.displayName} svarer deg nå`
                    : "En kollega er nå med deg")
                : sessionStatus === "awaiting_agent"
                ? "Henter en kollega…"
                : sessionStatus === "closed"
                ? "Samtalen er avsluttet"
                : "Orb svarer deg"}
            </span>
            {statusText && (
              <span
                data-testid="text-chat-status"
                style={{ fontSize: 11, opacity: 0.9, display: "inline-flex", alignItems: "center", gap: 6, lineHeight: 1.2 }}
              >
                <span
                  aria-hidden="true"
                  style={{ display: "inline-block", width: 7, height: 7, borderRadius: 999, background: statusDotColor }}
                />
                {statusText}
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          data-testid="button-close-chat"
          aria-label="Lukk chat"
          onClick={() => setOpen(false)}
          style={{ background: "none", border: "none", cursor: "pointer", fontSize: 22, color: "#fff", lineHeight: 1 }}
        >×</button>
      </div>
      {/* Task #2919 — Statuslinje rett under header-en gjør overgangen
          ekstra tydelig (særlig viktig når kunden har scrollet opp og
          ikke ser den nyeste system-meldingen om handoff). */}
      {sessionStatus === "with_agent" && (
        <div
          role="status"
          data-testid="agent-status-pill"
          style={{
            padding: "6px 12px", background: "#ecfdf5", color: "#065f46",
            borderBottom: "1px solid #a7f3d0", fontSize: 12,
            display: "flex", alignItems: "center", gap: 6,
          }}
        >
          <span
            aria-hidden="true"
            style={{ width: 8, height: 8, borderRadius: 999, background: "#16a34a", display: "inline-block" }}
          />
          En kollega har overtatt og svarer deg her.
        </div>
      )}
      <div
        ref={scrollRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        aria-label="Chat-melding-historikk"
        style={{ flex: 1, overflowY: "auto", padding: 12, fontSize: 14, background: "#fafafa" }}
      >
        {messages.length === 0 && (
          <div data-testid="chat-greeting" style={{ color: "#666" }}>
            {config.greeting}
          </div>
        )}
        {/* Task #2924 — Vis ukens åpningstider når widgeten er offline og
            showOutsideHours er true. Skjules igjen så snart kunden begynner
            å skrive (input er ikke tom). */}
        {availability && !availability.isOpen && config.showOutsideHours && !input.trim() && availability.weeklySchedule && (
          <BusinessHoursPanel
            schedule={availability.weeklySchedule}
            timezone={availability.timezone}
          />
        )}
        {messages.map((m, idx) => {
          // Task #2919 — System-meldinger (f.eks. "Agent X tok over saken")
          // rendres som en sentrert, dempet info-linje i stedet for en
          // vanlig melding-boble. Agent-meldinger får distinkt grønn farge
          // så kunden umiddelbart ser at det er et menneske som svarer.
          if (m.authorKind === "system") {
            return (
              <div
                key={m.id}
                data-testid={`chat-msg-${m.authorKind}`}
                style={{
                  margin: "10px 0", textAlign: "center", fontSize: 11,
                  color: "#6b7280", fontStyle: "italic",
                }}
              >
                <span style={{
                  display: "inline-block", padding: "3px 10px", borderRadius: 999,
                  background: "#f3f4f6", border: "1px solid #e5e7eb",
                }}>
                  {m.bodyText}
                </span>
              </div>
            );
          }
          const isAgent = m.authorKind === "agent";
          const bubbleBg = m.authorKind === "customer"
            ? config.primaryColor
            : isAgent ? "#dcfce7" : m.authorKind === "orb" ? "#f5f0e6" : "#eef";
          // Task #2932 — Grupper konsekutive agent-meldinger fra samme
          // kollega slik at avataren bare vises på den siste boblen i
          // gruppa (Intercom-stil), og navnet bare på første. Brukes også
          // til å justere bunn-margin så meldinger i samme gruppe ligger
          // tett.
          const prev = idx > 0 ? messages[idx - 1] : null;
          const next = idx < messages.length - 1 ? messages[idx + 1] : null;
          const sameAgent = (a: ChatMessage | null, b: ChatMessage | null) =>
            !!a && !!b && a.authorKind === "agent" && b.authorKind === "agent"
              && (a.agent?.displayName || null) === (b.agent?.displayName || null)
              && (a.agent?.avatarUrl || null) === (b.agent?.avatarUrl || null);
          const isFirstOfAgentGroup = isAgent && !sameAgent(prev, m);
          const isLastOfAgentGroup = isAgent && !sameAgent(m, next);
          const agentInitials = (() => {
            const name = m.agent?.displayName?.trim();
            if (!name) return "K";
            const parts = name.split(/\s+/).slice(0, 2);
            const letters = parts.map((p) => p[0] ?? "").join("").toUpperCase();
            return letters || "K";
          })();
          const AVATAR_SIZE = 28;
          const AVATAR_GAP = 6;
          const bubbleAndContent = (
            <>
              {isAgent && isFirstOfAgentGroup && (
                // Task #2930 — Vis navnet til den agenten som faktisk skrev
                // denne meldingen, slik at kunden ser hvem som svarte når
                // saken går mellom flere kollegaer. Vises bare på første
                // boble i en gruppe konsekutive meldinger.
                <div
                  data-testid={`chat-msg-agent-label-${m.id}`}
                  style={{ marginBottom: 2 }}
                >
                  <span style={{ fontSize: 11, color: "#15803d", fontWeight: 600 }}>
                    {m.agent?.displayName || "Kollega"}
                  </span>
                </div>
              )}
              <span
                style={{
                  display: "inline-block", padding: "6px 10px", borderRadius: 10,
                  background: bubbleBg,
                  color: m.authorKind === "customer" ? "#fff" : "#111",
                  maxWidth: "85%", whiteSpace: "pre-wrap",
                  border: isAgent ? "1px solid #86efac" : undefined,
                }}
              >
                <span style={{ position: "absolute", width: 1, height: 1, padding: 0, margin: -1, overflow: "hidden", clip: "rect(0,0,0,0)", whiteSpace: "nowrap", border: 0 }}>
                  {m.authorKind === "customer" ? "Du sa: " : m.authorKind === "agent" ? "Agent sa: " : m.authorKind === "orb" ? "Orb sa: " : "System: "}
                </span>
                {m.bodyText}
                {/* Task #2912 — bilde-vedlegg, thumbnail. Klikk åpner full størrelse. */}
                {Array.isArray(m.attachments) && m.attachments.length > 0 && (
                  <span
                    data-testid={`chat-msg-attachments-${m.id}`}
                    style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}
                  >
                    {m.attachments.map((att, attIdx) => (
                      <a
                        key={`${m.id}-att-${attIdx}`}
                        href={att.objectPath}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={att.filename}
                        data-testid={`chat-msg-attachment-${m.id}-${attIdx}`}
                        style={{ display: "block", border: "1px solid rgba(0,0,0,0.15)", borderRadius: 6, overflow: "hidden", lineHeight: 0 }}
                      >
                        <img
                          src={att.objectPath}
                          alt={att.filename}
                          loading="lazy"
                          style={{ display: "block", maxHeight: 120, maxWidth: 160, objectFit: "cover" }}
                        />
                      </a>
                    ))}
                  </span>
                )}
              </span>
            </>
          );

          if (isAgent) {
            // Task #2932 — Layout med avatar på venstre side av boblen
            // (Intercom/Crisp-stil). Avatar vises bare på siste melding i
            // gruppa; mellom-meldinger får en gjennomsiktig plassholder
            // med samme bredde slik at boblene står linjert.
            return (
              <div
                key={m.id}
                data-testid={`chat-msg-${m.authorKind}`}
                style={{
                  display: "flex",
                  alignItems: "flex-end",
                  gap: AVATAR_GAP,
                  marginBottom: isLastOfAgentGroup ? 8 : 2,
                }}
              >
                <div
                  data-agent-popover-root={isLastOfAgentGroup ? "true" : undefined}
                  style={{
                    width: AVATAR_SIZE,
                    height: AVATAR_SIZE,
                    flexShrink: 0,
                    position: "relative",
                    visibility: isLastOfAgentGroup ? "visible" : "hidden",
                  }}
                  aria-hidden={!isLastOfAgentGroup}
                >
                  {isLastOfAgentGroup && (() => {
                    // Task #2934 — Avataren er nå en knapp. Klikk/Enter/Space
                    // åpner en liten popover med agentens navn (og evt. mer
                    // info som serveren leverer). Toggle på samme avatar
                    // lukker igjen; Esc og klikk-utenfor håndteres globalt.
                    const isOpenHere = openAgentPopover === m.id;
                    const displayName = m.agent?.displayName?.trim() || "Kollega";
                    const popoverId = `chat-agent-popover-${m.id}`;
                    return (
                      <>
                        <button
                          type="button"
                          data-testid={`chat-msg-agent-avatar-button-${m.id}`}
                          aria-label={`Vis info om ${displayName}`}
                          aria-haspopup="dialog"
                          aria-expanded={isOpenHere}
                          aria-controls={isOpenHere ? popoverId : undefined}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenAgentPopover((prev) => (prev === m.id ? null : m.id));
                          }}
                          style={{
                            width: AVATAR_SIZE, height: AVATAR_SIZE, padding: 0,
                            border: "none", background: "transparent", borderRadius: 999,
                            cursor: "pointer", display: "block",
                          }}
                        >
                          {m.agent?.avatarUrl ? (
                            <img
                              src={m.agent.avatarUrl}
                              alt={m.agent?.displayName ? `${m.agent.displayName} sitt profilbilde` : ""}
                              data-testid={`chat-msg-agent-avatar-${m.id}`}
                              onError={(e) => {
                                const img = e.currentTarget as HTMLImageElement;
                                const fb = img.nextElementSibling as HTMLElement | null;
                                img.style.display = "none";
                                if (fb) fb.style.display = "inline-flex";
                              }}
                              style={{
                                width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: 999,
                                objectFit: "cover", display: "block",
                                border: "1px solid #d1fae5", background: "#16a34a",
                              }}
                            />
                          ) : (
                            <span
                              data-testid={`chat-msg-agent-avatar-fallback-${m.id}`}
                              aria-hidden="true"
                              style={{
                                display: "inline-flex", alignItems: "center", justifyContent: "center",
                                width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: 999,
                                background: "#16a34a", color: "#fff",
                                fontSize: 11, fontWeight: 700, lineHeight: 1,
                                border: "1px solid #d1fae5",
                              }}
                            >
                              {agentInitials}
                            </span>
                          )}
                          {m.agent?.avatarUrl && (
                            <span
                              data-testid={`chat-msg-agent-avatar-fallback-${m.id}`}
                              aria-hidden="true"
                              style={{
                                display: "none", alignItems: "center", justifyContent: "center",
                                width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: 999,
                                background: "#16a34a", color: "#fff",
                                fontSize: 11, fontWeight: 700, lineHeight: 1,
                                border: "1px solid #d1fae5",
                              }}
                            >
                              {agentInitials}
                            </span>
                          )}
                        </button>
                        {isOpenHere && (
                          <div
                            id={popoverId}
                            role="dialog"
                            aria-label={`Info om ${displayName}`}
                            data-testid={`chat-msg-agent-popover-${m.id}`}
                            style={{
                              position: "absolute",
                              bottom: AVATAR_SIZE + 6,
                              left: 0,
                              minWidth: 180,
                              maxWidth: 240,
                              padding: "10px 12px",
                              background: "#fff",
                              border: "1px solid #e5e7eb",
                              borderRadius: 8,
                              boxShadow: "0 6px 20px rgba(0,0,0,0.15)",
                              zIndex: 10,
                              textAlign: "left",
                              fontSize: 12,
                              color: "#111",
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              {m.agent?.avatarUrl ? (
                                <img
                                  src={m.agent.avatarUrl}
                                  alt=""
                                  aria-hidden="true"
                                  style={{
                                    width: 32, height: 32, borderRadius: 999,
                                    objectFit: "cover", flexShrink: 0,
                                    border: "1px solid #d1fae5", background: "#16a34a",
                                  }}
                                />
                              ) : (
                                <span
                                  aria-hidden="true"
                                  style={{
                                    display: "inline-flex", alignItems: "center", justifyContent: "center",
                                    width: 32, height: 32, borderRadius: 999,
                                    background: "#16a34a", color: "#fff",
                                    fontSize: 12, fontWeight: 700, flexShrink: 0,
                                    border: "1px solid #d1fae5",
                                  }}
                                >
                                  {agentInitials}
                                </span>
                              )}
                              <div style={{ minWidth: 0 }}>
                                <div
                                  data-testid={`chat-msg-agent-popover-name-${m.id}`}
                                  style={{ fontWeight: 600, fontSize: 13, lineHeight: 1.2 }}
                                >
                                  {displayName}
                                </div>
                                {/* Task #2935 — Tittel og team vises under
                                    navnet for å gi kunden mer kontekst om
                                    hvem de snakker med (a la Intercom). Når
                                    feltene mangler faller vi pent tilbake
                                    til generisk "Kundestøtte". */}
                                {m.agent?.title ? (
                                  <div
                                    data-testid={`chat-msg-agent-popover-title-${m.id}`}
                                    style={{ color: "#374151", fontSize: 11, marginTop: 2, lineHeight: 1.3 }}
                                  >
                                    {m.agent.title}
                                  </div>
                                ) : null}
                                {m.agent?.team ? (
                                  <div
                                    data-testid={`chat-msg-agent-popover-team-${m.id}`}
                                    style={{ color: "#6b7280", fontSize: 11, marginTop: 1, lineHeight: 1.3 }}
                                  >
                                    {m.agent.team}
                                  </div>
                                ) : null}
                                {!m.agent?.title && !m.agent?.team ? (
                                  <div style={{ color: "#6b7280", fontSize: 11, marginTop: 2 }}>
                                    Kundestøtte
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
                <div style={{ textAlign: "left", minWidth: 0 }}>
                  {bubbleAndContent}
                </div>
              </div>
            );
          }

          return (
            <div
              key={m.id}
              data-testid={`chat-msg-${m.authorKind}`}
              style={{
                marginBottom: 8,
                textAlign: m.authorKind === "customer" ? "right" : "left",
              }}
            >
              {bubbleAndContent}
            </div>
          );
        })}
        {handoff && (
          <div role="status" data-testid="handoff-banner" style={{ marginTop: 6, padding: "6px 10px", background: "#fff8e6", border: "1px solid #f3e0a8", borderRadius: 6, fontSize: 12, color: "#5b4500" }}>
            Saken er sendt videre til kundeservice. Du får svar her så snart noen er ledig.
          </div>
        )}
        {/* Task #2927 — typing-indikator. Vises under siste melding og
            ryddes etter 5 s uten nytt event eller når ny melding ankommer. */}
        {agentTyping !== null && (
          <div
            role="status"
            aria-live="polite"
            data-testid="agent-typing-indicator"
            style={{
              marginTop: 4, display: "flex", alignItems: "center", gap: 6,
              fontSize: 12, color: "#6b7280", fontStyle: "italic",
            }}
          >
            <span style={{ display: "inline-flex", gap: 3 }} aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  style={{
                    width: 5, height: 5, borderRadius: "50%", background: "#9ca3af",
                    animation: "matrixcore-bounce 1.2s ease-in-out infinite",
                    animationDelay: `${i * 0.2}s`,
                  }}
                />
              ))}
            </span>
            <style>{`@keyframes matrixcore-bounce{0%,80%,100%{transform:translateY(0)}40%{transform:translateY(-4px)}}`}</style>
            {agentTyping ? `${agentTyping} skriver…` : "Kollegaen skriver…"}
          </div>
        )}
      </div>
      <p style={{ margin: 0, padding: "6px 12px", fontSize: 11, color: "#78716c", background: "#f5f5f4" }}>
        {config.consentText}
      </p>
      {!sessionId && (
        <div style={{ padding: "8px 12px", borderTop: "1px solid #eee", display: "flex", gap: 6 }}>
          <label style={{ flex: 1 }}>
            <span style={{ position: "absolute", width: 1, height: 1, padding: 0, margin: -1, overflow: "hidden", clip: "rect(0,0,0,0)", whiteSpace: "nowrap", border: 0 }}>Navn</span>
            <input
              data-testid="input-name"
              aria-label="Navn (valgfritt)"
              placeholder="Navn (valgfritt)"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              style={{ width: "100%", padding: 6, border: "1px solid #ddd", borderRadius: 6, fontSize: 13 }}
            />
          </label>
          <label style={{ flex: 1 }}>
            <span style={{ position: "absolute", width: 1, height: 1, padding: 0, margin: -1, overflow: "hidden", clip: "rect(0,0,0,0)", whiteSpace: "nowrap", border: 0 }}>E-post</span>
            <input
              data-testid="input-email"
              type="email"
              aria-label="E-post (valgfritt)"
              placeholder="E-post (valgfritt)"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              style={{ width: "100%", padding: 6, border: "1px solid #ddd", borderRadius: 6, fontSize: 13 }}
            />
          </label>
        </div>
      )}
      {/* Task #2912 — Forhåndsvisning av vedlegg som ennå ikke er sendt,
          pluss eventuell opplastings-feilmelding. */}
      {(pendingAttachments.length > 0 || uploadError || uploading) && (
        <div
          data-testid="pending-attachments"
          style={{ padding: "6px 12px", borderTop: "1px solid #eee", display: "flex", flexDirection: "column", gap: 4, background: "#fafafa" }}
        >
          {uploading && (
            <span style={{ fontSize: 12, color: "#666" }}>Laster opp bildet…</span>
          )}
          {uploadError && (
            <span data-testid="upload-error" role="alert" style={{ fontSize: 12, color: "#b91c1c" }}>{uploadError}</span>
          )}
          {pendingAttachments.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {pendingAttachments.map((att, idx) => (
                <span
                  key={`pending-${idx}`}
                  data-testid={`pending-attachment-${idx}`}
                  style={{ position: "relative", display: "inline-block", border: "1px solid #ddd", borderRadius: 6, overflow: "hidden", lineHeight: 0 }}
                >
                  <img
                    src={att.objectPath}
                    alt={att.filename}
                    style={{ display: "block", height: 56, width: 56, objectFit: "cover" }}
                  />
                  <button
                    type="button"
                    data-testid={`remove-pending-attachment-${idx}`}
                    aria-label={`Fjern ${att.filename}`}
                    onClick={() => removePendingAttachment(idx)}
                    style={{ position: "absolute", top: 2, right: 2, width: 18, height: 18, borderRadius: 9, border: "none", background: "rgba(0,0,0,0.65)", color: "#fff", fontSize: 12, lineHeight: 1, cursor: "pointer", padding: 0 }}
                  >×</button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        data-testid="input-attachment-file"
        onChange={handleFileSelected}
        style={{ display: "none" }}
      />
      <form
        onSubmit={(e) => { e.preventDefault(); void send(); }}
        style={{ padding: "8px 12px", borderTop: "1px solid #eee", display: "flex", gap: 6, alignItems: "flex-start" }}
      >
        <button
          type="button"
          data-testid="button-attach-image"
          aria-label="Last opp bilde"
          title="Last opp bilde (JPG, PNG eller WebP, maks 5 MB)"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading || pendingAttachments.length >= 5}
          style={{
            border: "1px solid #ddd", background: "#fff", borderRadius: 6,
            padding: "4px 10px", fontSize: 18, cursor: uploading || pendingAttachments.length >= 5 ? "default" : "pointer",
            opacity: uploading || pendingAttachments.length >= 5 ? 0.5 : 1,
            color: "#444",
          }}
        >📎</button>
        <label style={{ flex: 1 }}>
          <span style={{ position: "absolute", width: 1, height: 1, padding: 0, margin: -1, overflow: "hidden", clip: "rect(0,0,0,0)", whiteSpace: "nowrap", border: 0 }}>Skriv en melding</span>
          <textarea
            ref={inputRef}
            data-testid="input-chat"
            aria-label="Skriv en melding"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
            placeholder="Skriv en melding…"
            rows={2}
            style={{ width: "100%", padding: 6, border: "1px solid #ddd", borderRadius: 6, fontSize: 13, resize: "none" }}
          />
        </label>
        <button
          type="submit"
          data-testid="button-send-chat"
          aria-label="Send melding"
          disabled={(!input.trim() && pendingAttachments.length === 0) || busy || uploading}
          style={{ background: config.primaryColor, color: "#fff", border: "none", borderRadius: 6, padding: "0 12px", fontSize: 13, cursor: (input.trim() || pendingAttachments.length > 0) && !busy && !uploading ? "pointer" : "default", opacity: (input.trim() || pendingAttachments.length > 0) && !busy && !uploading ? 1 : 0.5 }}
        >
          {busy ? "…" : "Send"}
        </button>
      </form>
      {!handoff && (
        <button
          type="button"
          data-testid="button-request-human"
          onClick={() => void requestHuman()}
          style={{ padding: "6px 12px", border: "none", background: "transparent", color: "#666", fontSize: 12, cursor: "pointer", borderTop: "1px solid #eee" }}
        >
          Snakk med en kollega
        </button>
      )}
    </div>
  );
}
