// Task #2445 — Helpdesk MVP-1: storefront-side chat-boble.
// Task #2467 — Live-oppdatering via /ws/helpdesk?mode=visitor. Faller
// tilbake til polling hvert 5. s. dersom WS-kobling feiler.
import { useEffect, useRef, useState } from "react";

const STORAGE_KEY_VISITOR = "matrixcore.chat.visitorId";
const STORAGE_KEY_SESSION = "matrixcore.chat.sessionId";

interface ChatMessage { id: string; authorKind: string; bodyText: string; sentAt: string }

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

export function ChatBubble() {
  const [open, setOpen] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactName, setContactName] = useState("");
  const [busy, setBusy] = useState(false);
  const [handoff, setHandoff] = useState<string | null>(null);
  const visitorIdRef = useRef<string>("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const wsConnectedRef = useRef<boolean>(false);

  useEffect(() => {
    visitorIdRef.current = getOrCreateVisitorId();
    try {
      const stored = sessionStorage.getItem(STORAGE_KEY_SESSION);
      if (stored) setSessionId(stored);
    } catch { /* noop */ }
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
    try { sessionStorage.setItem(STORAGE_KEY_SESSION, data.session.id); } catch { /* noop */ }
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
      }
    } finally {
      setBusy(false);
    }
  };

  const requestHuman = async () => {
    setInput("Jeg vil snakke med en kollega.");
    setTimeout(() => { void send(); }, 0);
  };

  if (!open) {
    return (
      <button
        data-testid="button-open-chat"
        onClick={() => setOpen(true)}
        style={{
          position: "fixed", right: 20, bottom: 20, zIndex: 9999,
          background: "#111", color: "#fff", border: "none", borderRadius: 999,
          padding: "12px 18px", fontSize: 14, cursor: "pointer", boxShadow: "0 6px 20px rgba(0,0,0,0.25)",
        }}
      >
        Chat med oss
      </button>
    );
  }

  return (
    <div
      data-testid="chat-panel"
      style={{
        position: "fixed", right: 20, bottom: 20, zIndex: 9999,
        width: 340, maxWidth: "calc(100vw - 40px)", height: 460, maxHeight: "calc(100vh - 40px)",
        background: "#fff", border: "1px solid #ddd", borderRadius: 12, display: "flex", flexDirection: "column",
        boxShadow: "0 10px 40px rgba(0,0,0,0.2)", fontFamily: "system-ui, sans-serif",
      }}
    >
      <div style={{ padding: "10px 14px", borderBottom: "1px solid #eee", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <strong style={{ fontSize: 14 }}>Kundestøtte</strong>
        <button data-testid="button-close-chat" onClick={() => setOpen(false)} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18 }}>×</button>
      </div>
      <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: 12, fontSize: 14, background: "#fafafa" }}>
        {messages.length === 0 && (
          <div style={{ color: "#666" }}>
            Hei! Skriv meldingen din nedenfor, så hjelper Orb deg så fort som mulig. Trenger du et menneske, klikk «Snakk med en kollega».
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
                background: m.authorKind === "customer" ? "#111" : m.authorKind === "orb" ? "#f5f0e6" : "#eef",
                color: m.authorKind === "customer" ? "#fff" : "#111",
                maxWidth: "85%", whiteSpace: "pre-wrap",
              }}
            >
              {m.bodyText}
            </span>
          </div>
        ))}
        {handoff && (
          <div data-testid="handoff-banner" style={{ marginTop: 6, padding: "6px 10px", background: "#fff8e6", border: "1px solid #f3e0a8", borderRadius: 6, fontSize: 12, color: "#5b4500" }}>
            Saken er sendt videre til kundeservice. Du får svar her så snart noen er ledig.
          </div>
        )}
      </div>
      {!sessionId && (
        <div style={{ padding: "8px 12px", borderTop: "1px solid #eee", display: "flex", gap: 6 }}>
          <input data-testid="input-name" placeholder="Navn (valgfritt)" value={contactName} onChange={(e) => setContactName(e.target.value)} style={{ flex: 1, padding: 6, border: "1px solid #ddd", borderRadius: 6, fontSize: 13 }} />
          <input data-testid="input-email" placeholder="E-post (valgfritt)" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} style={{ flex: 1, padding: 6, border: "1px solid #ddd", borderRadius: 6, fontSize: 13 }} />
        </div>
      )}
      <div style={{ padding: "8px 12px", borderTop: "1px solid #eee", display: "flex", gap: 6 }}>
        <textarea
          data-testid="input-chat"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
          placeholder="Skriv en melding…"
          rows={2}
          style={{ flex: 1, padding: 6, border: "1px solid #ddd", borderRadius: 6, fontSize: 13, resize: "none" }}
        />
        <button data-testid="button-send-chat" onClick={() => void send()} disabled={!input.trim() || busy} style={{ background: "#111", color: "#fff", border: "none", borderRadius: 6, padding: "0 12px", fontSize: 13, cursor: input.trim() ? "pointer" : "default", opacity: input.trim() && !busy ? 1 : 0.5 }}>
          {busy ? "…" : "Send"}
        </button>
      </div>
      {!handoff && (
        <button data-testid="button-request-human" onClick={() => void requestHuman()} style={{ padding: "6px 12px", border: "none", background: "transparent", color: "#666", fontSize: 12, cursor: "pointer", borderTop: "1px solid #eee" }}>
          Snakk med en kollega
        </button>
      )}
    </div>
  );
}
