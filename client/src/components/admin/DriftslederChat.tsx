import { useState, useRef, useEffect, useCallback } from "react";
import { Activity, X, Minimize2, Send, Check, XCircle, ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import { useMutation } from "@tanstack/react-query";

import { useTranslation } from "react-i18next";
interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  actions?: ActionCard[];
}

interface ActionCard {
  type: "plan_article" | "update_strategy" | "analyze_gap";
  title: string;
  details: Record<string, any>;
  status?: "pending" | "approved" | "rejected";
}

interface ContextSummary {
  articlesPublished: number;
  articlesDrafts: number;
  pipelineItems: number;
  calendarGaps: number;
  orders7d: number;
  revenue7d: number;
}

export function DriftslederChat() {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [contextExpanded, setContextExpanded] = useState(true);
  const [latestContext, setLatestContext] = useState<ContextSummary | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  useEffect(() => {
    if (isOpen && !isMinimized && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen, isMinimized]);

  const chatMutation = useMutation({
    mutationFn: async (message: string) => {
      const history = messages.map((m) => ({ role: m.role, content: m.content }));
      const res = await fetch("/api/admin/driftsleder/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ message, history }),
      });
      if (!res.ok) throw new Error("Chat request failed");
      return res.json();
    },
    onSuccess: (data) => {
      const assistantMsg: ChatMessage = {
        role: "assistant",
        content: data.message,
        actions: data.actions?.map((a: ActionCard) => ({ ...a, status: "pending" as const })),
      };
      setMessages((prev) => [...prev, assistantMsg]);
      if (data.context) {
        setLatestContext(data.context);
      }
    },
  });

  const executeMutation = useMutation({
    mutationFn: async ({ type, details }: { type: string; details: Record<string, any> }) => {
      const res = await fetch("/api/admin/driftsleder/execute-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ type, details }),
      });
      if (!res.ok) throw new Error("Execute action failed");
      return res.json();
    },
  });

  const handleSend = () => {
    const trimmed = input.trim();
    if (!trimmed || chatMutation.isPending) return;

    setMessages((prev) => [...prev, { role: "user", content: trimmed }]);
    setInput("");
    chatMutation.mutate(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleAction = async (msgIndex: number, actionIndex: number, approve: boolean) => {
    setMessages((prev) => {
      const updated = [...prev];
      const msg = { ...updated[msgIndex] };
      if (msg.actions) {
        const actions = [...msg.actions];
        actions[actionIndex] = { ...actions[actionIndex], status: approve ? "approved" : "rejected" };
        msg.actions = actions;
        updated[msgIndex] = msg;
      }
      return updated;
    });

    if (approve) {
      const action = messages[msgIndex]?.actions?.[actionIndex];
      if (action) {
        executeMutation.mutate({ type: action.type, details: action.details });
      }
    }
  };

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className="fixed bottom-6 right-6 z-50 w-14 h-14 bg-[#D4AF37] hover:bg-[#C4A030] text-black flex items-center justify-center transition-all hover:scale-105"
        style={{ borderRadius: "50%" }}
        title="Driftsleder — AI-assistent"
        data-testid="button-driftsleder-fab"
      >
        <Activity size={24} />
      </button>
    );
  }

  if (isMinimized) {
    return (
      <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2">
        <button
          onClick={() => setIsMinimized(false)}
          className="bg-[#1C1C1C] text-white px-4 py-2 text-sm font-medium flex items-center gap-2 border border-stone-700 hover:border-[#D4AF37] transition-colors"
          data-testid="button-driftsleder-restore"
        >
          <Activity size={16} className="text-[#D4AF37]" />
          Driftsleder
          {chatMutation.isPending && <Loader2 size={14} className="animate-spin" />}
        </button>
        <button
          onClick={() => { setIsOpen(false); setIsMinimized(false); }}
          className="bg-[#1C1C1C] text-stone-400 hover:text-white p-2 border border-stone-700 transition-colors"
          data-testid="button-driftsleder-close-min"
        >
          <X size={14} />
        </button>
      </div>
    );
  }

  return (
    <div
      className="fixed top-0 right-0 bottom-0 z-50 w-[400px] bg-white border-l border-stone-200 flex flex-col"
      data-testid="panel-driftsleder"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200 bg-[#1C1C1C]">
        <div className="flex items-center gap-2">
          <Activity size={18} className="text-[#D4AF37]" />
          <span className="text-sm font-semibold text-white">Driftsleder</span>
          <span className="text-[10px] text-stone-500 bg-white/5 px-1.5 py-0.5">AI</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setIsMinimized(true)}
            className="p-1.5 text-stone-400 hover:text-white transition-colors"
            title="Minimer"
            data-testid="button-driftsleder-minimize"
          >
            <Minimize2 size={14} />
          </button>
          <button
            onClick={() => { setIsOpen(false); setIsMinimized(false); }}
            className="p-1.5 text-stone-400 hover:text-white transition-colors"
            title="Lukk"
            data-testid="button-driftsleder-close"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {latestContext && (
        <div className="border-b border-stone-200">
          <button
            onClick={() => setContextExpanded(!contextExpanded)}
            className="w-full flex items-center justify-between px-4 py-2 text-xs text-stone-500 hover:text-stone-700 transition-colors"
            data-testid="button-context-toggle"
          >
            <span className="font-medium">Status</span>
            {contextExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
          {contextExpanded && (
            <div className="px-4 pb-3 grid grid-cols-3 gap-2">
              <div className="text-center" title="Publiserte artikler">
                <div className="text-sm font-semibold text-stone-900">{latestContext.articlesPublished}</div>
                <div className="text-[10px] text-stone-500">Publisert</div>
              </div>
              <div className="text-center" title="Items i pipeline">
                <div className="text-sm font-semibold text-stone-900">{latestContext.pipelineItems}</div>
                <div className="text-[10px] text-stone-500">Pipeline</div>
              </div>
              <div className="text-center" title="Kalender-hull neste 14 dager">
                <div className="text-sm font-semibold text-[#D4AF37]">{latestContext.calendarGaps}</div>
                <div className="text-[10px] text-stone-500">Hull</div>
              </div>
              <div className="text-center" title="Ordrer siste 7 dager">
                <div className="text-sm font-semibold text-stone-900">{latestContext.orders7d}</div>
                <div className="text-[10px] text-stone-500">Ordrer 7d</div>
              </div>
              <div className="text-center" title="Omsetning siste 7 dager">
                <div className="text-sm font-semibold text-stone-900">kr {latestContext.revenue7d.toLocaleString("nb-NO")}</div>
                <div className="text-[10px] text-stone-500">Omsetn. 7d</div>
              </div>
              <div className="text-center" title="Utkast">
                <div className="text-sm font-semibold text-stone-900">{latestContext.articlesDrafts}</div>
                <div className="text-[10px] text-stone-500">Utkast</div>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4" style={{ scrollbarWidth: "thin" }}>
        {messages.length === 0 && (
          <div className="text-center py-12">
            <Activity size={32} className="text-stone-300 mx-auto mb-3" />
            <p className="text-sm text-stone-500 mb-1">Driftsleder</p>
            <p className="text-xs text-stone-400 max-w-[280px] mx-auto">
              {"Spør meg om innholdsplanlegging, strategi, kalender-hull, ordrestatus, eller foreslå neste steg."}
            </p>
          </div>
        )}

        {messages.map((msg, i) => (
          <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] ${msg.role === "user" ? "" : ""}`}>
              <div
                className={`px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap ${
                  msg.role === "user"
                    ? "bg-stone-900 text-white"
                    : "bg-stone-50 text-stone-800 border border-stone-200"
                }`}
                data-testid={`chat-message-${msg.role}-${i}`}
              >
                {msg.content}
              </div>

              {msg.actions && msg.actions.length > 0 && (
                <div className="mt-2 space-y-2">
                  {msg.actions.map((action, ai) => (
                    <div
                      key={ai}
                      className={`border p-3 ${
                        action.status === "approved"
                          ? "border-stone-300 bg-stone-50"
                          : action.status === "rejected"
                          ? "border-stone-200 bg-stone-50 opacity-50"
                          : "border-stone-200 bg-white"
                      }`}
                      data-testid={`action-card-${i}-${ai}`}
                    >
                      <div className="flex items-start gap-2 mb-2">
                        <span className="text-xs font-medium text-[#D4AF37]">
                          {action.type === "plan_article" && "📝"}
                          {action.type === "update_strategy" && "🧠"}
                          {action.type === "analyze_gap" && "🔍"}
                        </span>
                        <span className="text-xs font-medium text-stone-800 flex-1">{action.title}</span>
                      </div>

                      {action.details.keyword && (
                        <p className="text-[11px] text-stone-500 mb-1">Keyword: {action.details.keyword}</p>
                      )}
                      {action.details.scheduledDate && (
                        <p className="text-[11px] text-stone-500 mb-1">Dato: {action.details.scheduledDate}</p>
                      )}
                      {action.details.rule && (
                        <p className="text-[11px] text-stone-500 mb-1">Regel: {action.details.rule}</p>
                      )}
                      {action.details.suggestion && (
                        <p className="text-[11px] text-stone-500 mb-1">{action.details.suggestion}</p>
                      )}

                      {action.status === "pending" && (
                        <div className="flex items-center gap-2 mt-2">
                          <button
                            onClick={() => handleAction(i, ai, true)}
                            className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#D4AF37] text-black hover:bg-[#C4A030] transition-colors"
                            data-testid={`button-approve-${i}-${ai}`}
                          >
                            <Check size={12} />
                            Godkjenn
                          </button>
                          <button
                            onClick={() => handleAction(i, ai, false)}
                            className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-stone-200 text-stone-500 hover:text-stone-700 hover:border-stone-300 transition-colors"
                            data-testid={`button-reject-${i}-${ai}`}
                          >
                            <XCircle size={12} />
                            Avvis
                          </button>
                        </div>
                      )}
                      {action.status === "approved" && (
                        <p className="text-[11px] text-[#D4AF37] font-medium mt-1 flex items-center gap-1">
                          <Check size={12} /> Godkjent
                        </p>
                      )}
                      {action.status === "rejected" && (
                        <p className="text-[11px] text-stone-400 mt-1">Avvist</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {chatMutation.isPending && (
          <div className="flex justify-start">
            <div className="bg-stone-50 border border-stone-200 px-3 py-2 flex items-center gap-2">
              <Loader2 size={14} className="animate-spin text-[#D4AF37]" />
              <span className="text-xs text-stone-500">Tenker...</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      <div className="border-t border-stone-200 p-3">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Skriv melding..."
            rows={1}
            className="flex-1 resize-none border border-stone-200 px-3 py-2 text-sm text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-[#D4AF37] transition-colors"
            style={{ maxHeight: "120px" }}
            data-testid="input-driftsleder-message"
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || chatMutation.isPending}
            className="p-2 bg-[#D4AF37] text-black hover:bg-[#C4A030] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            data-testid="button-driftsleder-send"
          >
            <Send size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
