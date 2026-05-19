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

interface ChatMessage { id: string; authorKind: string; bodyText: string; sentAt: string }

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
  const visitorIdRef = useRef<string>("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const wsConnectedRef = useRef<boolean>(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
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
        const data = (await r.json()) as { messages: ChatMessage[] };
        if (!cancelled) setMessages(data.messages);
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
  }, [messages.length, open]);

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

  // Esc lukker panelet (WCAG: keyboard-tilgjengelig).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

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
    if (!input.trim() || busy) return;
    setBusy(true);
    try {
      const sid = await ensureSession();
      if (!sid) { setBusy(false); return; }
      const text = input.trim();
      setInput("");
      setMessages((prev) => [...prev, { id: `local-${Date.now()}`, authorKind: "customer", bodyText: text, sentAt: new Date().toISOString() }]);
      const r = await fetch("/api/storefront/v1/chat/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: sid, bodyText: text }),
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

  const requestHuman = async () => {
    setInput("Jeg vil snakke med en kollega.");
    setTimeout(() => { void send(); }, 0);
  };

  if (!config.enabled) return null;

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
        style={{
          position: "fixed", ...side, bottom: 20, zIndex: 9999,
          background: config.primaryColor, color: "#fff", border: "none", borderRadius: 999,
          padding: "12px 18px", fontSize: 14, cursor: "pointer", boxShadow: "0 6px 20px rgba(0,0,0,0.25)",
        }}
      >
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
        <strong id="matrixcore-chat-title" style={{ fontSize: 14 }}>Kundestøtte</strong>
        <button
          type="button"
          data-testid="button-close-chat"
          aria-label="Lukk chat"
          onClick={() => setOpen(false)}
          style={{ background: "none", border: "none", cursor: "pointer", fontSize: 22, color: "#fff", lineHeight: 1 }}
        >×</button>
      </div>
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
        {messages.map((m) => (
          <div
            key={m.id}
            data-testid={`chat-msg-${m.authorKind}`}
            style={{
              marginBottom: 8,
              textAlign: m.authorKind === "customer" ? "right" : "left",
            }}
          >
            <span
              style={{
                display: "inline-block", padding: "6px 10px", borderRadius: 10,
                background: m.authorKind === "customer" ? config.primaryColor : m.authorKind === "orb" ? "#f5f0e6" : "#eef",
                color: m.authorKind === "customer" ? "#fff" : "#111",
                maxWidth: "85%", whiteSpace: "pre-wrap",
              }}
            >
              <span style={{ position: "absolute", width: 1, height: 1, padding: 0, margin: -1, overflow: "hidden", clip: "rect(0,0,0,0)", whiteSpace: "nowrap", border: 0 }}>
                {m.authorKind === "customer" ? "Du sa: " : m.authorKind === "agent" ? "Agent sa: " : m.authorKind === "orb" ? "Orb sa: " : "System: "}
              </span>
              {m.bodyText}
            </span>
          </div>
        ))}
        {handoff && (
          <div role="status" data-testid="handoff-banner" style={{ marginTop: 6, padding: "6px 10px", background: "#fff8e6", border: "1px solid #f3e0a8", borderRadius: 6, fontSize: 12, color: "#5b4500" }}>
            Saken er sendt videre til kundeservice. Du får svar her så snart noen er ledig.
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
      <form
        onSubmit={(e) => { e.preventDefault(); void send(); }}
        style={{ padding: "8px 12px", borderTop: "1px solid #eee", display: "flex", gap: 6 }}
      >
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
          disabled={!input.trim() || busy}
          style={{ background: config.primaryColor, color: "#fff", border: "none", borderRadius: 6, padding: "0 12px", fontSize: 13, cursor: input.trim() ? "pointer" : "default", opacity: input.trim() && !busy ? 1 : 0.5 }}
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
