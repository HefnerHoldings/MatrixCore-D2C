import { useState, useRef, useEffect, useCallback } from "react";
import { X, Minimize2, Send, Check, XCircle, Loader2, Bell, ArrowRight, Plus, Clock, CheckCircle2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useTranslation } from "react-i18next";
interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  navigation?: Array<{ tab: string; expandedView?: string; filter?: unknown }>;
  confirmActions?: Array<{ type: string; message: string; payload: unknown; status?: "pending" | "approved" | "rejected" }>;
}

interface Reminder {
  id: number;
  title: string;
  dueAt: string;
  status: string;
  actionType?: string;
}

interface KapteinChatProps {
  activeTab: string;
  expandedView?: string | null;
  onNavigate: (tab: string, filter?: Record<string, any>) => void;
}

const PLACEHOLDER_MAP: Record<string, string> = {
  dashboard: "Spør om ytelse, trender eller neste steg...",
  kampanjer: "Spør om kampanjeytelse, ROAS eller annonser...",
  analyse: "Spør om trafikk, besøkere eller konverteringer...",
  ordre: "Spør om ordrer, omsetning eller abonnenter...",
  innhold: "Spør om innholdsplan, artikler eller SEO...",
  ytelse: "Spør om innholdsytelse, ROI eller SEO-score...",
  drift: "Spør om systemstatus, synk eller svindel...",
};

export function KapteinChat({ activeTab, expandedView, onNavigate }: KapteinChatProps) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const queryClient = useQueryClient();

  const { data: reminders = [] } = useQuery<Reminder[]>({
    queryKey: ["/api/admin/kaptein/reminders"],
    queryFn: async () => {
      const res = await fetch("/api/admin/kaptein/reminders", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    refetchInterval: 60000,
  });

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => { scrollToBottom(); }, [messages, scrollToBottom]);
  useEffect(() => {
    if (isOpen && !isMinimized && inputRef.current) inputRef.current.focus();
  }, [isOpen, isMinimized]);

  const chatMutation = useMutation({
    mutationFn: async (message: string) => {
      const res = await fetch("/api/admin/kaptein/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ message, activeTab, expandedView, conversationId }),
      });
      if (!res.ok) throw new Error("Chat request failed");
      return res.json();
    },
    onSuccess: (data) => {
      if (data.conversationId) setConversationId(data.conversationId);
      const msg: ChatMessage = {
        role: "assistant",
        content: data.message,
        navigation: data.navigation,
        confirmActions: data.confirmActions?.map((a: any) => ({ ...a, status: "pending" })),
      };
      setMessages((prev) => [...prev, msg]);
    },
  });

  const executeMutation = useMutation({
    mutationFn: async ({ type, payload }: { type: string; payload: unknown }) => {
      const res = await fetch("/api/admin/kaptein/execute-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ type, payload }),
      });
      if (!res.ok) throw new Error("Execute action failed");
      return res.json();
    },
  });

  const reminderMutation = useMutation({
    mutationFn: async ({ id, action }: { id: number; action: "complete" | "snooze" | "dismiss" }) => {
      const res = await fetch(`/api/admin/kaptein/reminders/${id}/${action}`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Reminder action failed");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/kaptein/reminders"] });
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
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  const handleConfirmAction = (msgIndex: number, actionIndex: number, approve: boolean) => {
    setMessages((prev) => {
      const updated = [...prev];
      const msg = { ...updated[msgIndex] };
      if (msg.confirmActions) {
        const actions = [...msg.confirmActions];
        actions[actionIndex] = { ...actions[actionIndex], status: approve ? "approved" : "rejected" };
        msg.confirmActions = actions;
        updated[msgIndex] = msg;
      }
      return updated;
    });
    if (approve) {
      const action = messages[msgIndex]?.confirmActions?.[actionIndex];
      if (action) executeMutation.mutate({ type: action.type, payload: action.payload });
    }
  };

  const handleNewConversation = () => {
    setMessages([]);
    setConversationId(null);
  };

  const handleNavigateAction = (nav: { tab: string; expandedView?: string; filter?: unknown }) => {
    onNavigate(nav.tab, { expandedView: nav.expandedView, ...(nav.filter as Record<string, any> || {}) });
  };

  const pendingReminders = reminders.filter(r => r.status === "pending");

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className="fixed bottom-6 right-6 z-50 w-14 h-14 bg-[#D4AF37] hover:bg-[#C4A030] text-black flex items-center justify-center transition-all hover:scale-105"
        style={{ borderRadius: "50%" }}
        title="Kaptein — AI-assistent"
        data-testid="button-kaptein-fab"
      >
        <span className="text-lg font-bold">◆</span>
        {pendingReminders.length > 0 && (
          <span className="absolute -top-1 -right-1 w-5 h-5 bg-stone-500 text-white text-[10px] font-bold flex items-center justify-center" style={{ borderRadius: "50%" }}>
            {pendingReminders.length}
          </span>
        )}
      </button>
    );
  }

  if (isMinimized) {
    return (
      <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2">
        <button
          onClick={() => setIsMinimized(false)}
          className="bg-[#1C1C1C] text-white px-4 py-2 text-sm font-medium flex items-center gap-2 border border-stone-700 hover:border-[#D4AF37] transition-colors"
          data-testid="button-kaptein-restore"
        >
          <span className="text-[#D4AF37]">◆</span>
          Kaptein
          {chatMutation.isPending && <Loader2 size={14} className="animate-spin" />}
          {pendingReminders.length > 0 && (
            <span className="w-4 h-4 bg-stone-500 text-white text-[9px] font-bold flex items-center justify-center" style={{ borderRadius: "50%" }}>
              {pendingReminders.length}
            </span>
          )}
        </button>
        <button
          onClick={() => { setIsOpen(false); setIsMinimized(false); }}
          className="bg-[#1C1C1C] text-stone-400 hover:text-white p-2 border border-stone-700 transition-colors"
          data-testid="button-kaptein-close-min"
        >
          <X size={14} />
        </button>
      </div>
    );
  }

  return (
    <div className="fixed top-0 right-0 bottom-0 z-50 w-[380px] bg-white border-l border-stone-200 flex flex-col" data-testid="panel-kaptein">
      <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200 bg-[#1C1C1C]">
        <div className="flex items-center gap-2">
          <span className="text-[#D4AF37] text-lg">◆</span>
          <span className="text-sm font-semibold text-white">Kaptein</span>
          <span className="text-[10px] text-stone-500 bg-white/5 px-1.5 py-0.5">AI</span>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={handleNewConversation} className="p-1.5 text-stone-400 hover:text-white transition-colors" title="Ny samtale" data-testid="button-kaptein-new">
            <Plus size={14} />
          </button>
          <button onClick={() => setIsMinimized(true)} className="p-1.5 text-stone-400 hover:text-white transition-colors" title="Minimer" data-testid="button-kaptein-minimize">
            <Minimize2 size={14} />
          </button>
          <button onClick={() => { setIsOpen(false); setIsMinimized(false); }} className="p-1.5 text-stone-400 hover:text-white transition-colors" title="Lukk" data-testid="button-kaptein-close">
            <X size={14} />
          </button>
        </div>
      </div>

      {pendingReminders.length > 0 && (
        <div className="border-b border-stone-200 bg-stone-50/50">
          <div className="px-4 py-2 flex items-center gap-1.5">
            <Bell size={12} className="text-[#D4AF37]" />
            <span className="text-[11px] font-medium text-stone-700">{"Påminnelser"}</span>
            <span className="text-[10px] text-stone-500">({pendingReminders.length})</span>
          </div>
          <div className="px-4 pb-2 space-y-1.5">
            {pendingReminders.slice(0, 3).map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 flex-1 min-w-0">
                  <Clock size={10} className="text-stone-400 flex-shrink-0" />
                  <span className="text-stone-700 truncate">{r.title}</span>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    onClick={() => reminderMutation.mutate({ id: r.id, action: "complete" })}
                    className="p-0.5 text-[#D4AF37] hover:text-stone-700"
                    title={"Fullfør"}
                    data-testid={`btn-reminder-complete-${r.id}`}
                  >
                    <CheckCircle2 size={14} />
                  </button>
                  <button
                    onClick={() => reminderMutation.mutate({ id: r.id, action: "dismiss" })}
                    className="p-0.5 text-stone-400 hover:text-stone-600"
                    title="Avvis"
                    data-testid={`btn-reminder-dismiss-${r.id}`}
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4" style={{ scrollbarWidth: "thin" }}>
        {messages.length === 0 && (
          <div className="text-center py-12">
            <span className="text-3xl text-stone-300 block mb-3">◆</span>
            <p className="text-sm text-stone-500 mb-1">Kaptein</p>
            <p className="text-xs text-stone-400 max-w-[280px] mx-auto">
              {"Din AI-partner for markedsføring, analyse og drift. Jeg kan navigere deg til riktig side, sette opp handlinger, og holde oversikt."}
            </p>
            <div className="mt-4 space-y-1.5">
              {["Hvordan går det med kampanjene?", "Vis siste ordrestatistikk", "Sett opp påminnelse for ROAS-sjekk"].map((q) => (
                <button
                  key={q}
                  onClick={() => { setInput(q); }}
                  className="block w-full text-left px-3 py-1.5 text-[11px] text-stone-500 hover:text-stone-700 hover:bg-stone-50 border border-stone-100 transition-colors"
                  data-testid={`btn-suggestion-${q.substring(0, 20)}`}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg, i) => (
          <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className="max-w-[85%]">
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

              {msg.navigation && msg.navigation.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {msg.navigation.map((nav, ni) => (
                    <button
                      key={ni}
                      onClick={() => handleNavigateAction(nav)}
                      className="flex items-center gap-1.5 w-full px-3 py-2 text-[12px] font-medium text-[#D4AF37] bg-stone-50/50 border border-[#D4AF37]/20 hover:border-[#D4AF37]/40 hover:bg-stone-50 transition-colors"
                      data-testid={`btn-navigate-${nav.tab}`}
                    >
                      <ArrowRight size={12} />
                      {t("kapteinChat.gaaTil")} {nav.tab}{nav.expandedView ? ` → ${nav.expandedView}` : ""}
                    </button>
                  ))}
                </div>
              )}

              {msg.confirmActions && msg.confirmActions.length > 0 && (
                <div className="mt-2 space-y-2">
                  {msg.confirmActions.map((action, ai) => (
                    <div
                      key={ai}
                      className={`border p-3 ${
                        action.status === "approved" ? "border-stone-300 bg-stone-50"
                          : action.status === "rejected" ? "border-stone-200 bg-stone-50 opacity-50"
                          : "border-stone-200 bg-white"
                      }`}
                      data-testid={`action-card-${i}-${ai}`}
                    >
                      <p className="text-xs font-medium text-stone-800 mb-2">{action.message}</p>
                      {action.status === "pending" && (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleConfirmAction(i, ai, true)}
                            className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#D4AF37] text-black hover:bg-[#C4A030] transition-colors"
                            data-testid={`button-approve-${i}-${ai}`}
                          >
                            <Check size={12} /> {t("kapteinChat.utfoer")}
                          </button>
                          <button
                            onClick={() => handleConfirmAction(i, ai, false)}
                            className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-stone-200 text-stone-500 hover:text-stone-700 transition-colors"
                            data-testid={`button-reject-${i}-${ai}`}
                          >
                            <XCircle size={12} /> Avbryt
                          </button>
                        </div>
                      )}
                      {action.status === "approved" && (
                        <p className="text-[11px] text-[#D4AF37] font-medium flex items-center gap-1"><Check size={12} /> {"Utført"}</p>
                      )}
                      {action.status === "rejected" && (
                        <p className="text-[11px] text-stone-400">Avbrutt</p>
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
            placeholder={PLACEHOLDER_MAP[activeTab] || "Skriv melding..."}
            rows={1}
            className="flex-1 resize-none border border-stone-200 px-3 py-2 text-sm text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-[#D4AF37] transition-colors"
            style={{ maxHeight: "120px" }}
            data-testid="input-kaptein-message"
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || chatMutation.isPending}
            className="p-2 bg-[#D4AF37] text-black hover:bg-[#C4A030] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            data-testid="button-kaptein-send"
          >
            <Send size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
