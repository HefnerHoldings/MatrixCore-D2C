import { useState, useEffect, useRef, useCallback } from "react";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp: string;
}

export function ExitIntentChat() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [chatId, setChatId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [ended, setEnded] = useState(false);
  const hasTriggered = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const getVisitorId = () => localStorage.getItem("rt_visitor_id") || null;
  const getSessionId = () => sessionStorage.getItem("rt_session_id") || null;

  const getContext = useCallback(() => {
    const pages: string[] = [];
    try {
      const stored = sessionStorage.getItem("rt_pages_visited");
      if (stored) pages.push(...JSON.parse(stored));
    } catch {}

    return {
      pages_visited: pages.slice(-10),
      scroll_depth: parseInt(sessionStorage.getItem("rt_max_scroll") || "0"),
      time_on_site: parseInt(sessionStorage.getItem("rt_time_on_site") || "0"),
    };
  }, []);

  useEffect(() => {
    if (hasTriggered.current) return;
    if (sessionStorage.getItem("rt_exit_chat_shown")) return;

    let hasIntent = false;
    let timeOnSite = 0;
    const startTime = Date.now();

    const checkIntent = () => {
      const pages = JSON.parse(sessionStorage.getItem("rt_pages_visited") || "[]");
      const maxScroll = parseInt(sessionStorage.getItem("rt_max_scroll") || "0");
      const visitedCheckout = pages.some((p: string) => p.includes("/bestill"));
      const highScroll = maxScroll > 60;

      hasIntent = visitedCheckout || highScroll;
    };

    const handleMouseLeave = (e: MouseEvent) => {
      if (e.clientY > 10) return;
      timeOnSite = (Date.now() - startTime) / 1000;
      checkIntent();
      if (hasIntent && timeOnSite > 45 && !hasTriggered.current) {
        triggerChat();
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        timeOnSite = (Date.now() - startTime) / 1000;
        checkIntent();
        if (hasIntent && timeOnSite > 45 && !hasTriggered.current) {
          triggerChat();
        }
      }
    };

    const triggerChat = () => {
      hasTriggered.current = true;
      sessionStorage.setItem("rt_exit_chat_shown", "1");
      setIsOpen(true);
      setMessages([{
        role: "assistant",
        content: "Hei! Har du spørsmål om Ditt Produkt? Jeg hjelper gjerne 😊",
        timestamp: new Date().toISOString(),
      }]);
    };

    document.addEventListener("mouseleave", handleMouseLeave);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("mouseleave", handleMouseLeave);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const sendMessage = async () => {
    if (!input.trim() || loading || ended) return;

    const userMessage: ChatMessage = {
      role: "user",
      content: input.trim(),
      timestamp: new Date().toISOString(),
    };

    setMessages(prev => [...prev, userMessage]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat/exit-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visitorId: getVisitorId(),
          sessionId: getSessionId(),
          message: userMessage.content,
          chatId,
          context: getContext(),
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.chatId) setChatId(data.chatId);
        if (data.ended) setEnded(true);

        setMessages(prev => [...prev, {
          role: "assistant",
          content: data.reply,
          timestamp: new Date().toISOString(),
        }]);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  };

  const closeChat = async () => {
    setIsOpen(false);
    if (chatId) {
      try {
        await fetch("/api/chat/exit-intent/close", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chatId, outcome: "closed" }),
        });
      } catch {}
    }
  };

  if (!isOpen) return null;

  return (
    <div
      data-testid="exit-intent-chat"
      style={{
        position: "fixed",
        bottom: "24px",
        right: "24px",
        width: "360px",
        maxHeight: "500px",
        backgroundColor: "#fff",
        borderRadius: "16px",
        boxShadow: "0 8px 32px rgba(0,0,0,0.15)",
        border: "2px solid #D4AF37",
        zIndex: 9999,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        animation: "slideUp 0.3s ease-out",
      }}
    >
      <style>{`
        @keyframes slideUp {
          from { transform: translateY(20px); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }
      `}</style>

      <div style={{
        padding: "16px 20px",
        backgroundColor: "#1C1C1C",
        color: "#D4AF37",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <div style={{
            width: "8px", height: "8px", borderRadius: "50%",
            backgroundColor: "#4ade80",
          }} />
          <span style={{ fontFamily: "serif", fontWeight: 600, fontSize: "15px" }}>
            Ditt Produkt Hjelp
          </span>
        </div>
        <button
          data-testid="close-chat"
          onClick={closeChat}
          style={{
            background: "none", border: "none", color: "#999",
            cursor: "pointer", fontSize: "20px", lineHeight: 1, padding: "4px",
          }}
        >
          ✕
        </button>
      </div>

      <div style={{
        flex: 1,
        overflowY: "auto",
        padding: "16px",
        maxHeight: "320px",
        display: "flex",
        flexDirection: "column",
        gap: "12px",
      }}>
        {messages.map((msg, i) => (
          <div
            key={i}
            data-testid={`chat-message-${i}`}
            style={{
              alignSelf: msg.role === "user" ? "flex-end" : "flex-start",
              backgroundColor: msg.role === "user" ? "#D4AF37" : "#f5f5f5",
              color: msg.role === "user" ? "#fff" : "#333",
              padding: "10px 14px",
              borderRadius: msg.role === "user" ? "16px 16px 4px 16px" : "16px 16px 16px 4px",
              maxWidth: "85%",
              fontSize: "14px",
              lineHeight: "1.5",
            }}
          >
            {msg.content}
          </div>
        ))}
        {loading && (
          <div style={{
            alignSelf: "flex-start",
            backgroundColor: "#f5f5f5",
            padding: "10px 14px",
            borderRadius: "16px 16px 16px 4px",
            color: "#999",
            fontSize: "14px",
          }}>
            Skriver...
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {!ended && (
        <div style={{
          padding: "12px 16px",
          borderTop: "1px solid #eee",
          display: "flex",
          gap: "8px",
        }}>
          <input
            data-testid="chat-input"
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === "Enter" && sendMessage()}
            placeholder="Skriv en melding..."
            style={{
              flex: 1,
              padding: "10px 14px",
              borderRadius: "24px",
              border: "1px solid #ddd",
              outline: "none",
              fontSize: "14px",
            }}
          />
          <button
            data-testid="send-message"
            onClick={sendMessage}
            disabled={loading || !input.trim()}
            style={{
              padding: "10px 16px",
              borderRadius: "24px",
              backgroundColor: input.trim() ? "#D4AF37" : "#ccc",
              color: "#fff",
              border: "none",
              cursor: input.trim() ? "pointer" : "default",
              fontSize: "14px",
              fontWeight: 600,
            }}
          >
            Send
          </button>
        </div>
      )}
    </div>
  );
}
