import { useState, useRef, useEffect, useCallback } from "react";
import {
  X, Minimize2, Send, Check, XCircle, Loader2, Plus, ArrowRight,
  Wrench, Globe, FileText, ChevronDown, ChevronUp, Search,
  Sparkles, BarChart3, Settings, MessageSquare, History
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useTranslation } from "react-i18next";
interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  navigation?: Array<{ tab: string; expandedView?: string; filter?: unknown }>;
  confirmActions?: Array<{ type: string; message: string; payload: unknown; status?: "pending" | "approved" | "rejected" }>;
  toolsUsed?: string[];
  researchResults?: Array<{
    query: string;
    type: string;
    sources?: Array<{ title: string; url: string; snippet: string }>;
    answer?: string;
  }>;
  brief?: string;
  suggestion?: {
    type: "content" | "title" | "seo" | "improvement";
    preview: string;
    applied?: boolean;
  };
}

interface ChatSession {
  session_id: string;
  started_at: string;
  last_message: string;
  message_count: number;
}

interface CommandChatProps {
  activeTab?: string;
  expandedView?: string | null;
  onNavigate?: (tab: string, filter?: Record<string, any>) => void;
  articleContext?: {
    articleId?: string;
    title: string;
    content: string;
    excerpt: string;
  };
  onApplySuggestion?: (type: string, content: string) => void;
  onClose?: () => void;
  mode?: "admin" | "article";
}

const TOOL_LABELS: Record<string, string> = {
  navigate_to: "Navigering",
  get_kpis: "KPI-henting",
  get_campaigns: "Kampanjer",
  get_segments: "Segmenter",
  get_orders: "Ordrer",
  get_content_status: "Innholdsstatus",
  get_tracking_health: "Sporings-helse",
  get_fraud_alerts: "Svindelvarsler",
  create_segment: "Opprett segment",
  plan_article: "Planlegg artikkel",
  set_reminder: "Påminnelse",
  get_reminders: "Påminnelser",
  save_insight: "Lagre innsikt",
  search_knowledge: "Søk kunnskap",
  sync_woocommerce: "WooCommerce-synk",
  trigger_ai_analysis: "AI-analyse",
  search_articles: "Artikkelsøk",
  get_article_detail: "Artikkeldetalj",
  edit_article_content: "Rediger artikkel",
  get_article_scores: "Artikkelscorer",
  get_analytics_summary: "Analyseoversikt",
  get_pipeline_settings: "Pipeline-innstillinger",
  update_pipeline_settings: "Oppdater pipeline",
  create_content_plan_item: "Legg til i plan",
  trigger_pipeline_action: "Pipeline-handling",
  web_research: "Nettresearch",
};

const QUICK_ACTIONS = [
  { id: "status", label: "Gi meg status", icon: BarChart3, prompt: "Gi meg en oppsummering av nåværende status — ordrer, trafikk, innhold og eventuelt som trenger oppmerksomhet." },
  { id: "content", label: "Innholdsplan", icon: FileText, prompt: "Hva bør vi publisere neste uke? Se på kalenderhull og foreslå artikler basert på strategi." },
  { id: "seo", label: "SEO-sjekk", icon: Search, prompt: "Hvilke artikler trenger SEO-forbedring? Vis artikler med lav score og foreslå tiltak." },
  { id: "research", label: "Konkurrentsjekk", icon: Globe, prompt: "Søk på nett etter hva konkurrenter innen betakaroten og kosttilskudd gjør. Gi meg innsikt." },
  { id: "pipeline", label: "Pipeline-status", icon: Settings, prompt: "Vis gjeldende pipeline-innstillinger og foreslå eventuelle justeringer." },
];

const ARTICLE_QUICK_ACTIONS = [
  { id: "improve_seo", label: "Forbedre SEO", icon: Sparkles, prompt: "Analyser artikkelen og foreslå forbedringer for SEO. Inkluder konkrete endringer." },
  { id: "write_intro", label: "Skriv intro", icon: FileText, prompt: "Skriv en bedre innledning for artikkelen som fanger oppmerksomheten." },
  { id: "headings", label: "Foreslå overskrifter", icon: MessageSquare, prompt: "Foreslå bedre H2 og H3 overskrifter som er mer engasjerende og SEO-vennlige." },
  { id: "expand", label: "Utvid innhold", icon: FileText, prompt: "Utvid artikkelens innhold med mer dybde og detaljer." },
];

export function CommandChat({
  activeTab = "dashboard",
  expandedView,
  onNavigate,
  articleContext,
  onApplySuggestion,
  onClose,
  mode = "admin",
}: CommandChatProps) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(mode === "article");
  const [isMinimized, setIsMinimized] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [showQuickActions, setShowQuickActions] = useState(true);
  const [showSessions, setShowSessions] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const queryClient = useQueryClient();

  const { data: sessions = [] } = useQuery<ChatSession[]>({
    queryKey: ["/api/admin/ai/sessions"],
    queryFn: async () => {
      const res = await fetch("/api/admin/ai/sessions", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: showSessions,
  });

  const { data: tools = [] } = useQuery<Array<{ name: string; description: string }>>({
    queryKey: ["/api/admin/ai/tools"],
    queryFn: async () => {
      const res = await fetch("/api/admin/ai/tools", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: showTools,
  });

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => { scrollToBottom(); }, [messages, scrollToBottom]);
  useEffect(() => {
    if (isOpen && !isMinimized && inputRef.current) inputRef.current.focus();
  }, [isOpen, isMinimized]);

  const briefSentRef = useRef(false);
  useEffect(() => {
    if (isOpen && !briefSentRef.current && messages.length === 0) {
      briefSentRef.current = true;
      chatMutation.mutate("Gi meg en rask oppsummering av status akkurat nå.");
    }
  }, [isOpen]);

  const chatMutation = useMutation({
    mutationFn: async (message: string) => {
      const res = await fetch("/api/admin/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          message,
          activeTab,
          expandedView,
          conversationId,
          articleContext: articleContext ? {
            title: articleContext.title,
            content: articleContext.content.substring(0, 5000),
            excerpt: articleContext.excerpt,
            articleId: articleContext.articleId,
          } : undefined,
          mode,
        }),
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
        toolsUsed: data.toolsUsed,
        researchResults: data.researchResults,
        brief: data.brief,
        suggestion: data.suggestion ? { ...data.suggestion, applied: false } : undefined,
      };
      setMessages((prev) => [...prev, msg]);
      setShowQuickActions(false);
    },
    onError: (error) => {
      setMessages((prev) => [...prev, {
        role: "assistant",
        content: t("commandChat:beklagerDetOppstoEnFeil", { errormessage: error.message }),
      }]);
    },
  });

  const executeMutation = useMutation({
    mutationFn: async ({ type, payload }: { type: string; payload: unknown }) => {
      const res = await fetch("/api/admin/ai/execute-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ type, payload }),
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
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  const handleQuickAction = (prompt: string, label: string) => {
    setMessages((prev) => [...prev, { role: "user", content: label }]);
    chatMutation.mutate(prompt);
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

  const handleNavigateAction = (nav: { tab: string; expandedView?: string; filter?: unknown }) => {
    onNavigate?.(nav.tab, { expandedView: nav.expandedView, ...(nav.filter as Record<string, any> || {}) });
  };

  const handleNewConversation = () => {
    setMessages([]);
    setConversationId(null);
    setShowQuickActions(true);
    setShowSessions(false);
  };

  const handleLoadSession = async (sessionId: string) => {
    try {
      const res = await fetch(`/api/admin/ai/sessions/${sessionId}`, { credentials: "include" });
      if (!res.ok) return;
      const sessionMessages = await res.json();
      setMessages(sessionMessages.map((m: any) => ({
        role: m.role,
        content: m.content,
      })));
      setConversationId(sessionId);
      setShowSessions(false);
      setShowQuickActions(false);
    } catch {}
  };

  const handleMarkSuggestionApplied = (msgIndex: number) => {
    setMessages((prev) =>
      prev.map((m, mi) =>
        mi === msgIndex && m.suggestion
          ? { ...m, suggestion: { ...m.suggestion, applied: true } }
          : m
      )
    );
  };

  const quickActions = mode === "article" ? ARTICLE_QUICK_ACTIONS : QUICK_ACTIONS;

  if (mode === "article") {
    return (
      <div className="flex flex-col h-full bg-white border border-stone-200" data-testid="panel-command-chat">
        <ChatHeader
          onClose={onClose}
          onNewConversation={handleNewConversation}
          showSessions={showSessions}
          setShowSessions={setShowSessions}
          showTools={showTools}
          setShowTools={setShowTools}
          isPending={chatMutation.isPending}
        />
        <ChatBody
          messages={messages}
          isPending={chatMutation.isPending}
          showQuickActions={showQuickActions && messages.length === 0}
          quickActions={quickActions}
          onQuickAction={handleQuickAction}
          onConfirmAction={handleConfirmAction}
          onNavigateAction={handleNavigateAction}
          onApplySuggestion={onApplySuggestion}
          onMarkSuggestionApplied={handleMarkSuggestionApplied}
          messagesEndRef={messagesEndRef}
          showSessions={showSessions}
          sessions={sessions}
          onLoadSession={handleLoadSession}
          showTools={showTools}
          tools={tools}
        />
        <ChatInput
          input={input}
          setInput={setInput}
          onKeyDown={handleKeyDown}
          onSend={handleSend}
          isPending={chatMutation.isPending}
          inputRef={inputRef}
          placeholder={mode === "article" ? "Spør om artikkelen..." : "Skriv melding..."}
        />
      </div>
    );
  }

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className="fixed bottom-6 right-6 z-50 w-14 h-14 bg-[#D4AF37] hover:bg-[#C4A030] text-black flex items-center justify-center transition-all hover:scale-105"
        style={{ borderRadius: 0 }}
        title="AI Kommandosentral"
        data-testid="button-command-fab"
      >
        <span className="text-lg font-bold">◆</span>
      </button>
    );
  }

  if (isMinimized) {
    return (
      <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2">
        <button
          onClick={() => setIsMinimized(false)}
          className="bg-white text-stone-900 px-4 py-2 text-sm font-medium flex items-center gap-2 border border-stone-300 hover:border-[#D4AF37] transition-colors"
          data-testid="button-command-restore"
        >
          <span className="text-[#D4AF37]">◆</span>
          Kommandosentral
          {chatMutation.isPending && <Loader2 size={14} className="animate-spin" />}
        </button>
        <button
          onClick={() => { setIsOpen(false); setIsMinimized(false); }}
          className="bg-white text-stone-400 hover:text-stone-700 p-2 border border-stone-300 transition-colors"
          data-testid="button-command-close-min"
        >
          <X size={14} />
        </button>
      </div>
    );
  }

  return (
    <div className="fixed top-0 right-0 bottom-0 z-50 w-[400px] bg-white border-l border-stone-200 flex flex-col" data-testid="panel-command-chat">
      <ChatHeader
        onMinimize={() => setIsMinimized(true)}
        onClose={() => { setIsOpen(false); setIsMinimized(false); }}
        onNewConversation={handleNewConversation}
        showSessions={showSessions}
        setShowSessions={setShowSessions}
        showTools={showTools}
        setShowTools={setShowTools}
        isPending={chatMutation.isPending}
      />
      <ChatBody
        messages={messages}
        isPending={chatMutation.isPending}
        showQuickActions={showQuickActions && messages.length === 0}
        quickActions={quickActions}
        onQuickAction={handleQuickAction}
        onConfirmAction={handleConfirmAction}
        onNavigateAction={handleNavigateAction}
        onApplySuggestion={onApplySuggestion}
        onMarkSuggestionApplied={handleMarkSuggestionApplied}
        messagesEndRef={messagesEndRef}
        showSessions={showSessions}
        sessions={sessions}
        onLoadSession={handleLoadSession}
        showTools={showTools}
        tools={tools}
      />
      <ChatInput
        input={input}
        setInput={setInput}
        onKeyDown={handleKeyDown}
        onSend={handleSend}
        isPending={chatMutation.isPending}
        inputRef={inputRef}
        placeholder="Skriv melding..."
      />
    </div>
  );
}

function ChatHeader({
  onMinimize,
  onClose,
  onNewConversation,
  showSessions,
  setShowSessions,
  showTools,
  setShowTools,
  isPending,
}: {
  onMinimize?: () => void;
  onClose?: () => void;
  onNewConversation: () => void;
  showSessions: boolean;
  setShowSessions: (v: boolean) => void;
  showTools: boolean;
  setShowTools: (v: boolean) => void;
  isPending: boolean;
}) {
  return (
    <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200 bg-stone-50">
      <div className="flex items-center gap-2">
        <span className="text-[#D4AF37] text-lg">◆</span>
        <span className="text-sm font-semibold text-stone-900">Kommandosentral</span>
        <span className="text-[10px] text-stone-500 bg-stone-200/60 px-1.5 py-0.5">AI</span>
        {isPending && <Loader2 size={12} className="animate-spin text-[#D4AF37]" />}
      </div>
      <div className="flex items-center gap-1">
        <button
          onClick={() => { setShowTools(!showTools); setShowSessions(false); }}
          className={`p-1.5 transition-colors ${showTools ? "text-[#D4AF37]" : "text-stone-400 hover:text-stone-700"}`}
          title={"Verktøy"}
          data-testid="button-command-tools"
        >
          <Wrench size={14} />
        </button>
        <button
          onClick={() => { setShowSessions(!showSessions); setShowTools(false); }}
          className={`p-1.5 transition-colors ${showSessions ? "text-[#D4AF37]" : "text-stone-400 hover:text-stone-700"}`}
          title="Samtalehistorikk"
          data-testid="button-command-sessions"
        >
          <History size={14} />
        </button>
        <button onClick={onNewConversation} className="p-1.5 text-stone-400 hover:text-stone-700 transition-colors" title="Ny samtale" data-testid="button-command-new">
          <Plus size={14} />
        </button>
        {onMinimize && (
          <button onClick={onMinimize} className="p-1.5 text-stone-400 hover:text-stone-700 transition-colors" title="Minimer" data-testid="button-command-minimize">
            <Minimize2 size={14} />
          </button>
        )}
        {onClose && (
          <button onClick={onClose} className="p-1.5 text-stone-400 hover:text-stone-700 transition-colors" title="Lukk" data-testid="button-command-close">
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

function ChatBody({
  messages,
  isPending,
  showQuickActions,
  quickActions,
  onQuickAction,
  onConfirmAction,
  onNavigateAction,
  onApplySuggestion,
  onMarkSuggestionApplied,
  messagesEndRef,
  showSessions,
  sessions,
  onLoadSession,
  showTools,
  tools,
}: {
  messages: ChatMessage[];
  isPending: boolean;
  showQuickActions: boolean;
  quickActions: typeof QUICK_ACTIONS;
  onQuickAction: (prompt: string, label: string) => void;
  onConfirmAction: (msgIndex: number, actionIndex: number, approve: boolean) => void;
  onNavigateAction: (nav: { tab: string; expandedView?: string; filter?: unknown }) => void;
  onApplySuggestion?: (type: string, content: string) => void;
  onMarkSuggestionApplied: (msgIndex: number) => void;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  showSessions: boolean;
  sessions: ChatSession[];
  onLoadSession: (id: string) => void;
  showTools: boolean;
  tools: Array<{ name: string; description: string }>;
}) {
  const { t } = useTranslation();
  if (showSessions) {
    return (
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2" style={{ scrollbarWidth: "thin" }}>
        <p className="text-xs text-stone-500 font-medium mb-2">Samtalehistorikk</p>
        {sessions.length === 0 && (
          <p className="text-xs text-stone-600 text-center py-8">Ingen tidligere samtaler</p>
        )}
        {sessions.map((s) => (
          <button
            key={s.session_id}
            onClick={() => onLoadSession(s.session_id)}
            className="w-full text-left px-3 py-2 border border-stone-200 hover:border-stone-400 transition-colors bg-white"
            data-testid={`btn-session-${s.session_id}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs text-stone-700 truncate">{s.session_id}</span>
              <span className="text-[10px] text-stone-400">{s.message_count} mld.</span>
            </div>
            <p className="text-[10px] text-stone-500 mt-0.5">
              {new Date(s.last_message).toLocaleDateString("nb-NO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
            </p>
          </button>
        ))}
      </div>
    );
  }

  if (showTools) {
    const toolPrompts: Record<string, string> = {
      get_kpis: "Vis meg KPIer for de siste 30 dagene",
      get_campaigns: "Vis alle annonsekampanjer med status og ROAS",
      get_segments: "Vis alle målgruppe-segmenter",
      get_orders: "Vis ordrestatistikk for siste 30 dager",
      get_content_status: "Hva er status på innholdspipeline?",
      get_tracking_health: "Sjekk sporings-helse og CAPI-status",
      get_fraud_alerts: "Er det noen svindelvarsler?",
      search_articles: "Søk etter artikler",
      get_article_scores: "Vis SEO-scorer for publiserte artikler",
      get_analytics_summary: "Gi meg en analytisk oppsummering",
      get_pipeline_settings: "Vis gjeldende pipeline-innstillinger",
      web_research: "Gjør en nettresearch om betakaroten og kosttilskudd",
      search_knowledge: "Søk i kunnskapsbasen",
      get_reminders: "Vis aktive påminnelser",
      trigger_ai_analysis: "Kjør en AI-strategianalyse",
      sync_woocommerce: "Synkroniser WooCommerce",
    };
    return (
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-1" style={{ scrollbarWidth: "thin" }}>
        <p className="text-xs text-stone-500 font-medium mb-2">{t("commandChat:tilgjengeligeVerktoy", { count: tools.length })}</p>
        {tools.map((t) => (
          <button
            key={t.name}
            onClick={() => {
              const prompt = toolPrompts[t.name];
              if (prompt) {
                onQuickAction(prompt, TOOL_LABELS[t.name] || t.name);
              }
            }}
            className={`w-full text-left px-3 py-2 border border-stone-200 transition-colors bg-white ${
              toolPrompts[t.name] ? "hover:border-[#D4AF37]/30 hover:bg-stone-50 cursor-pointer" : "opacity-60"
            }`}
            disabled={!toolPrompts[t.name]}
            data-testid={`tool-trigger-${t.name}`}
          >
            <div className="flex items-center gap-2">
              <Wrench size={10} className="text-[#D4AF37] flex-shrink-0" />
              <span className="text-xs text-stone-700 font-medium">{TOOL_LABELS[t.name] || t.name}</span>
              {toolPrompts[t.name] && <ArrowRight size={10} className="text-stone-400 ml-auto" />}
            </div>
            <p className="text-[10px] text-stone-500 mt-0.5 ml-4">{t.description}</p>
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4" style={{ scrollbarWidth: "thin" }}>
      {messages.length === 0 && !showQuickActions && (
        <div className="text-center py-12">
          <span className="text-3xl text-stone-300 block mb-3">◆</span>
          <p className="text-sm text-stone-500 mb-1">Kommandosentral</p>
          <p className="text-xs text-stone-400 max-w-[280px] mx-auto">
            {"Din AI-partner for SEO, salg, branding og strategi. Jeg har tilgang til hele systemet og kan utføre handlinger for deg."}
          </p>
        </div>
      )}

      {showQuickActions && messages.length === 0 && (
        <div className="pt-6">
          <span className="text-3xl text-stone-300 block mb-3 text-center">◆</span>
          <p className="text-sm text-stone-500 mb-1 text-center">Kommandosentral</p>
          <p className="text-xs text-stone-400 max-w-[280px] mx-auto text-center mb-4">
            Hva kan jeg hjelpe med?
          </p>
          <div className="space-y-1.5">
            {quickActions.map((action) => (
              <button
                key={action.id}
                onClick={() => onQuickAction(action.prompt, action.label)}
                className="flex items-center gap-2 w-full px-3 py-2 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 hover:border-stone-400 transition-colors text-left bg-white"
                disabled={isPending}
                data-testid={`btn-quick-${action.id}`}
              >
                <action.icon size={14} className="text-[#D4AF37] flex-shrink-0" />
                {action.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {messages.map((msg, i) => (
        <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
          <div className="max-w-[90%]">
            {msg.toolsUsed && msg.toolsUsed.length > 0 && (
              <div className="flex flex-wrap gap-1 mb-1.5">
                {msg.toolsUsed.map((tool, ti) => (
                  <span key={ti} className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] text-[#D4AF37] bg-[#D4AF37]/5 border border-[#D4AF37]/15">
                    <Wrench size={8} />
                    {TOOL_LABELS[tool] || tool}
                  </span>
                ))}
              </div>
            )}

            <div
              className={`px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap ${
                msg.role === "user"
                  ? "bg-stone-100 text-stone-900"
                  : "bg-stone-50 text-stone-800 border border-stone-200"
              }`}
              data-testid={`chat-message-${msg.role}-${i}`}
            >
              {msg.content}
            </div>

            {msg.brief && (
              <div className="mt-1.5 px-3 py-2 border border-[#D4AF37]/30 bg-[#D4AF37]/5" data-testid={`brief-${i}`}>
                <div className="flex items-center gap-1.5 mb-1">
                  <Sparkles size={12} className="text-[#D4AF37]" />
                  <span className="text-[11px] font-semibold text-[#D4AF37]">Morgenbriefing</span>
                </div>
                <p className="text-[12px] text-stone-600 whitespace-pre-wrap leading-relaxed">{msg.brief}</p>
              </div>
            )}

            {msg.researchResults && msg.researchResults.length > 0 && (
              <div className="mt-1.5 space-y-1.5">
                {msg.researchResults.map((r, ri) => (
                  <div key={ri} className="border border-stone-200 bg-stone-50">
                    <div className="flex items-center gap-1.5 px-2 py-1.5 border-b border-stone-200">
                      <Globe size={10} className="text-[#D4AF37] flex-shrink-0" />
                      <span className="text-[10px] text-stone-400">Research: {r.query}</span>
                    </div>
                    {r.sources && r.sources.length > 0 && (
                      <div className="divide-y divide-stone-200">
                        {r.sources.map((src, si) => (
                          <a
                            key={si}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex flex-col gap-0.5 px-2 py-1.5 hover:bg-stone-100 transition-colors"
                            data-testid={`link-research-source-${ri}-${si}`}
                          >
                            <span className="text-[11px] font-medium text-stone-700 truncate">{src.title}</span>
                            <span className="text-[10px] text-stone-500 line-clamp-2">{src.snippet}</span>
                            <span className="text-[9px] text-[#D4AF37]/60 truncate">{src.url}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {msg.navigation && msg.navigation.length > 0 && (
              <div className="mt-2 space-y-1.5">
                {msg.navigation.map((nav, ni) => (
                  <button
                    key={ni}
                    onClick={() => onNavigateAction(nav)}
                    className="flex items-center gap-1.5 w-full px-3 py-2 text-[12px] font-medium text-[#D4AF37] border border-[#D4AF37]/15 hover:border-[#D4AF37]/30 hover:bg-[#D4AF37]/5 transition-colors"
                    data-testid={`btn-navigate-${nav.tab}`}
                  >
                    <ArrowRight size={12} />
                    {"Gå til"} {nav.tab}{nav.expandedView ? ` → ${nav.expandedView}` : ""}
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
                        : "border-stone-300 bg-white"
                    }`}
                    data-testid={`action-card-${i}-${ai}`}
                  >
                    <p className="text-xs font-medium text-stone-700 mb-2">{action.message}</p>
                    {action.status === "pending" && (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => onConfirmAction(i, ai, true)}
                          className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#D4AF37] text-black hover:bg-[#C4A030] transition-colors"
                          data-testid={`button-approve-${i}-${ai}`}
                        >
                          <Check size={12} /> {"Utfør"}
                        </button>
                        <button
                          onClick={() => onConfirmAction(i, ai, false)}
                          className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-stone-300 text-stone-500 hover:text-stone-700 transition-colors"
                          data-testid={`button-reject-${i}-${ai}`}
                        >
                          <XCircle size={12} /> Avbryt
                        </button>
                      </div>
                    )}
                    {action.status === "approved" && (
                      <p className="text-[11px] text-stone-500 font-medium flex items-center gap-1"><Check size={12} /> {"Utført"}</p>
                    )}
                    {action.status === "rejected" && (
                      <p className="text-[11px] text-stone-500">Avbrutt</p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {msg.suggestion && onApplySuggestion && (
              <div className="mt-2 p-3 border border-[#D4AF37]/30 bg-[#D4AF37]/5">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-[#D4AF37]">
                    {msg.suggestion.type === "content" && "Innholdsforslag"}
                    {msg.suggestion.type === "title" && "Tittelforslag"}
                    {msg.suggestion.type === "seo" && "SEO-forslag"}
                    {msg.suggestion.type === "improvement" && "Forbedring"}
                  </span>
                  {!msg.suggestion.applied ? (
                    <button
                      onClick={() => {
                        onApplySuggestion(msg.suggestion!.type, msg.suggestion!.preview);
                        onMarkSuggestionApplied(i);
                      }}
                      className="flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium bg-[#D4AF37] text-black hover:bg-[#C4A030] transition-colors"
                      data-testid={`button-apply-suggestion-${i}`}
                    >
                      <Check size={10} /> Bruk
                    </button>
                  ) : (
                    <span className="text-[10px] text-stone-500 flex items-center gap-1">
                      <Check size={10} /> Brukt
                    </span>
                  )}
                </div>
                <p className="text-xs text-stone-600 line-clamp-4">{msg.suggestion.preview}</p>
              </div>
            )}
          </div>
        </div>
      ))}

      {isPending && (
        <div className="flex justify-start">
          <div className="bg-stone-50 border border-stone-200 px-3 py-2 flex items-center gap-2">
            <Loader2 size={14} className="animate-spin text-[#D4AF37]" />
            <span className="text-xs text-stone-400">Tenker...</span>
          </div>
        </div>
      )}

      <div ref={messagesEndRef} />
    </div>
  );
}

function ChatInput({
  input,
  setInput,
  onKeyDown,
  onSend,
  isPending,
  inputRef,
  placeholder,
}: {
  input: string;
  setInput: (v: string) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  onSend: () => void;
  isPending: boolean;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  placeholder: string;
}) {
  return (
    <div className="border-t border-stone-200 p-3">
      <div className="flex items-end gap-2">
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          rows={1}
          className="flex-1 resize-none bg-white border border-stone-300 px-3 py-2 text-sm text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-[#D4AF37] transition-colors"
          style={{ maxHeight: "120px" }}
          data-testid="input-command-message"
        />
        <button
          onClick={onSend}
          disabled={!input.trim() || isPending}
          className="p-2 bg-[#D4AF37] text-black hover:bg-[#C4A030] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          data-testid="button-command-send"
        >
          <Send size={16} />
        </button>
      </div>
    </div>
  );
}

