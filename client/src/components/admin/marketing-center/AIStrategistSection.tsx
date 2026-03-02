import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest } from "@/lib/admin-utils";
import {
  Sparkles,
  Brain,
  MessageSquare,
  Search,
  AlertTriangle,
  Clock,
  Zap,
  Loader2,
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronRight,
  Send,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AIProposal, ResearchLogEntry, ChatMessage } from "./types";
import { proposalStatusConfig, priorityConfig, proposalTypeLabels } from "./utils";

export function AIStrategistSection() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"proposals" | "chat" | "research">("proposals");
  const [expandedProposal, setExpandedProposal] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState("");
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const { data: proposals, isLoading: proposalsLoading } = useQuery<AIProposal[]>({
    queryKey: ["ai-proposals"],
    queryFn: () => apiRequest<AIProposal[]>("/api/admin/marketing/ai-proposals"),
    refetchInterval: 60000,
  });

  const { data: researchLogs, isLoading: researchLoading } = useQuery<ResearchLogEntry[]>({
    queryKey: ["research-log"],
    queryFn: () => apiRequest<ResearchLogEntry[]>("/api/admin/marketing/research-log"),
  });

  const analyzeMutation = useMutation({
    mutationFn: () => apiRequest<any>("/api/admin/marketing/ai/analyze-now", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-proposals"] });
      queryClient.invalidateQueries({ queryKey: ["research-log"] });
    },
  });

  const researchMutation = useMutation({
    mutationFn: () => apiRequest<any>("/api/admin/marketing/ai/research-now", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-proposals"] });
      queryClient.invalidateQueries({ queryKey: ["research-log"] });
    },
  });

  const chatMutation = useMutation({
    mutationFn: (payload: { message: string; history: ChatMessage[] }) =>
      apiRequest<{ reply: string }>("/api/admin/marketing/ai/chat", {
        method: "POST",
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
      }),
    onSuccess: (data) => {
      setChatHistory((prev) => [...prev, { role: "assistant", content: data.reply }]);
    },
  });

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatHistory]);

  const handleSendChat = () => {
    if (!chatInput.trim()) return;
    const userMsg: ChatMessage = { role: "user", content: chatInput.trim() };
    const newHistory = [...chatHistory, userMsg];
    setChatHistory(newHistory);
    setChatInput("");
    chatMutation.mutate({ message: userMsg.content, history: newHistory.slice(0, -1) });
  };

  const pendingCount = proposals?.filter((p) => p.status === "proposed").length || 0;
  const lastAnalysis = researchLogs?.[0]?.createdAt;

  const tabs = [
    { id: "proposals" as const, label: "AI-forslag", icon: Sparkles, badge: pendingCount > 0 ? pendingCount : undefined },
    { id: "chat" as const, label: "Chat", icon: MessageSquare },
    { id: "research" as const, label: "Research-logg", icon: Search },
  ];

  return (
    <div className="space-y-6" data-testid="mc-ai-strateg">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-xs text-stone-500" data-testid="text-ai-status">
            <div className={`w-2 h-2 rounded-full ${lastAnalysis ? "bg-emerald-400" : "bg-stone-300"}`} />
            <span>{lastAnalysis ? "AI-strateg aktiv" : "AI-strateg inaktiv"}</span>
          </div>
          {lastAnalysis && (
            <span className="text-[10px] text-stone-400 flex items-center gap-1" data-testid="text-last-analysis">
              <Clock size={10} />
              Siste analyse: {new Date(lastAnalysis).toLocaleDateString("nb-NO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
            </span>
          )}
          {pendingCount > 0 && (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded" data-testid="badge-pending-proposals">
              <AlertTriangle size={10} />
              {pendingCount} ventende forslag
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="text-xs h-8 border-stone-300"
            onClick={() => analyzeMutation.mutate()}
            disabled={analyzeMutation.isPending}
            data-testid="button-analyze-now"
          >
            {analyzeMutation.isPending ? <Loader2 size={12} className="animate-spin mr-1" /> : <Zap size={12} className="mr-1" />}
            Kjør analyse nå
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="text-xs h-8 border-stone-300"
            onClick={() => researchMutation.mutate()}
            disabled={researchMutation.isPending}
            data-testid="button-research-now"
          >
            {researchMutation.isPending ? <Loader2 size={12} className="animate-spin mr-1" /> : <Search size={12} className="mr-1" />}
            Kjør research nå
          </Button>
        </div>
      </div>

      {(analyzeMutation.isSuccess || researchMutation.isSuccess) && (
        <div className="flex items-center gap-2 px-3 py-2 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded" data-testid="alert-ai-success">
          <CheckCircle2 size={12} />
          {analyzeMutation.isSuccess && analyzeMutation.data?.message}
          {researchMutation.isSuccess && researchMutation.data?.message}
        </div>
      )}

      {(analyzeMutation.isError || researchMutation.isError) && (
        <div className="flex items-center gap-2 px-3 py-2 bg-red-50 border border-red-200 text-red-700 text-xs rounded" data-testid="alert-ai-error">
          <XCircle size={12} />
          {(analyzeMutation.error as any)?.message || (researchMutation.error as any)?.message || "Noe gikk galt"}
        </div>
      )}

      <div className="flex items-center gap-0 border-b border-stone-200">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-all ${
              activeTab === tab.id
                ? "border-[#D4AF37] text-[#D4AF37]"
                : "border-transparent text-stone-500 hover:text-stone-700"
            }`}
            data-testid={`button-ai-tab-${tab.id}`}
          >
            <tab.icon size={12} />
            {tab.label}
            {tab.badge && (
              <span className="ml-1 px-1.5 py-0.5 text-[9px] font-bold bg-amber-100 text-amber-800 rounded-full">
                {tab.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {activeTab === "proposals" && (
        <div className="space-y-3" data-testid="panel-ai-proposals">
          {proposalsLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-5 h-5 animate-spin text-stone-400" />
            </div>
          ) : !proposals || proposals.length === 0 ? (
            <div className="text-center py-16" data-testid="empty-ai-proposals">
              <Sparkles size={24} className="text-stone-400 mx-auto mb-3" />
              <p className="text-sm text-stone-600 font-medium">Ingen AI-forslag ennå</p>
              <p className="text-xs text-stone-500 mt-1">Kjør en analyse for å generere forslag fra AI-strategen</p>
            </div>
          ) : (
            proposals.map((proposal, idx) => {
              const statusCfg = proposalStatusConfig[proposal.status] || proposalStatusConfig.draft;
              const priorityCfg = priorityConfig[proposal.priority] || priorityConfig.medium;
              const isExpanded = expandedProposal === proposal.id;
              const StatusIcon = statusCfg.icon;

              return (
                <motion.div
                  key={proposal.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.03 }}
                  className="border border-stone-200 rounded bg-white overflow-hidden"
                  data-testid={`card-proposal-${idx}`}
                >
                  <div
                    className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-stone-50 transition-colors"
                    onClick={() => setExpandedProposal(isExpanded ? null : proposal.id)}
                    data-testid={`button-expand-proposal-${idx}`}
                  >
                    <div className={`w-7 h-7 flex items-center justify-center rounded ${statusCfg.bg}`}>
                      <StatusIcon size={13} className={statusCfg.color} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-stone-800 truncate" data-testid={`text-proposal-title-${idx}`}>
                          {proposal.title}
                        </p>
                        <span className={`inline-flex items-center px-1.5 py-0.5 text-[9px] font-semibold rounded ${statusCfg.bg} ${statusCfg.color}`} data-testid={`badge-proposal-status-${idx}`}>
                          {statusCfg.label}
                        </span>
                        <span className={`inline-flex items-center px-1.5 py-0.5 text-[9px] font-semibold rounded ${priorityCfg.bg} ${priorityCfg.color}`} data-testid={`badge-proposal-priority-${idx}`}>
                          {priorityCfg.label}
                        </span>
                      </div>
                      <p className="text-[10px] text-stone-500 mt-0.5">
                        {proposalTypeLabels[proposal.proposalType] || proposal.proposalType} · {new Date(proposal.createdAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short" })}
                        {proposal.proposedBy && ` · av ${proposal.proposedBy}`}
                      </p>
                    </div>
                    {isExpanded ? <ChevronDown size={14} className="text-stone-400" /> : <ChevronRight size={14} className="text-stone-400" />}
                  </div>

                  {isExpanded && (
                    <div className="px-4 pb-4 border-t border-stone-100 bg-stone-50/50 space-y-3 pt-3">
                      <div>
                        <p className="text-[10px] font-medium text-stone-500 uppercase tracking-wider mb-1">Begrunnelse</p>
                        <p className="text-xs text-stone-700 leading-relaxed" data-testid={`text-proposal-rationale-${idx}`}>
                          {proposal.rationale}
                        </p>
                      </div>

                      {proposal.proposedAction && Object.keys(proposal.proposedAction).length > 0 && (
                        <div>
                          <p className="text-[10px] font-medium text-stone-500 uppercase tracking-wider mb-1">Foreslått handling</p>
                          <pre className="text-[10px] text-stone-600 bg-white p-2 rounded border border-stone-200 overflow-x-auto" data-testid={`text-proposal-action-${idx}`}>
                            {JSON.stringify(proposal.proposedAction, null, 2)}
                          </pre>
                        </div>
                      )}

                      {proposal.supportingEvidence && (
                        <div>
                          <p className="text-[10px] font-medium text-stone-500 uppercase tracking-wider mb-1">Underbyggende bevis</p>
                          <pre className="text-[10px] text-stone-600 bg-white p-2 rounded border border-stone-200 overflow-x-auto">
                            {JSON.stringify(proposal.supportingEvidence, null, 2)}
                          </pre>
                        </div>
                      )}

                      {proposal.feedback && (
                        <div>
                          <p className="text-[10px] font-medium text-stone-500 uppercase tracking-wider mb-1">Tilbakemelding</p>
                          <p className="text-xs text-stone-700 bg-white p-2 rounded border border-stone-200" data-testid={`text-proposal-feedback-${idx}`}>
                            {proposal.feedback}
                          </p>
                        </div>
                      )}

                      {proposal.reviewedBy && (
                        <p className="text-[10px] text-stone-400">
                          Vurdert av {proposal.reviewedBy} {proposal.reviewedAt && `· ${new Date(proposal.reviewedAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`}
                        </p>
                      )}

                      {proposal.implementedExperimentId && (
                        <div className="flex items-center gap-1 text-[10px] text-emerald-700">
                          <CheckCircle2 size={10} />
                          Implementert som eksperiment #{proposal.implementedExperimentId}
                        </div>
                      )}

                      <div className="pt-1 text-[10px] text-stone-400 italic">
                        Godkjennelse og aktivering styres fra MatrixCORE
                      </div>
                    </div>
                  )}
                </motion.div>
              );
            })
          )}
        </div>
      )}

      {activeTab === "chat" && (
        <div className="space-y-0" data-testid="panel-ai-chat">
          <div className="border border-stone-200 rounded bg-white overflow-hidden">
            <div className="h-[400px] overflow-y-auto p-4 space-y-3" data-testid="panel-chat-messages">
              {chatHistory.length === 0 && (
                <div className="text-center py-16">
                  <Brain size={28} className="text-stone-300 mx-auto mb-3" />
                  <p className="text-sm text-stone-500 font-medium">Diskuter strategi med AI-en</p>
                  <p className="text-xs text-stone-400 mt-1 max-w-sm mx-auto">
                    AI-strategen har tilgang til all data og hele kunnskapsbasen. Still spørsmål, be om analyser, eller diskuter strategiske valg.
                  </p>
                  <div className="flex flex-wrap gap-2 justify-center mt-4">
                    {["Hva er våre beste landingssider?", "Foreslå neste eksperiment", "Analyser CPA-trenden siste 30 dager"].map((suggestion) => (
                      <button
                        key={suggestion}
                        onClick={() => {
                          setChatInput(suggestion);
                        }}
                        className="text-[10px] px-2.5 py-1.5 bg-stone-100 text-stone-600 rounded hover:bg-stone-200 transition-colors"
                        data-testid={`button-chat-suggestion-${suggestion.slice(0, 20).replace(/\s/g, "-")}`}
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {chatHistory.map((msg, i) => (
                <div
                  key={i}
                  className={`flex gap-2 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                  data-testid={`chat-msg-${msg.role}-${i}`}
                >
                  {msg.role === "assistant" && (
                    <div className="w-6 h-6 rounded bg-[#D4AF37]/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <Brain size={12} className="text-[#D4AF37]" />
                    </div>
                  )}
                  <div
                    className={`max-w-[80%] px-3 py-2 rounded-lg text-xs leading-relaxed ${
                      msg.role === "user"
                        ? "bg-stone-800 text-white"
                        : "bg-stone-100 text-stone-700"
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                  </div>
                  {msg.role === "user" && (
                    <div className="w-6 h-6 rounded bg-stone-200 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <User size={12} className="text-stone-600" />
                    </div>
                  )}
                </div>
              ))}

              {chatMutation.isPending && (
                <div className="flex gap-2 justify-start">
                  <div className="w-6 h-6 rounded bg-[#D4AF37]/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Brain size={12} className="text-[#D4AF37]" />
                  </div>
                  <div className="px-3 py-2 bg-stone-100 rounded-lg">
                    <Loader2 size={14} className="animate-spin text-stone-400" />
                  </div>
                </div>
              )}

              <div ref={chatEndRef} />
            </div>

            <div className="border-t border-stone-200 p-3 flex items-center gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && handleSendChat()}
                placeholder="Still et spørsmål til AI-strategen..."
                className="flex-1 text-xs px-3 py-2 border border-stone-200 rounded bg-white focus:outline-none focus:ring-1 focus:ring-[#D4AF37]/50 focus:border-[#D4AF37]"
                disabled={chatMutation.isPending}
                data-testid="input-ai-chat"
              />
              <Button
                size="sm"
                className="h-8 px-3 bg-stone-800 hover:bg-stone-700 text-white"
                onClick={handleSendChat}
                disabled={!chatInput.trim() || chatMutation.isPending}
                data-testid="button-send-chat"
              >
                <Send size={12} />
              </Button>
            </div>
          </div>

          {chatMutation.isError && (
            <div className="flex items-center gap-2 px-3 py-2 bg-red-50 border border-red-200 text-red-700 text-xs rounded mt-2" data-testid="alert-chat-error">
              <XCircle size={12} />
              Chat feilet: {(chatMutation.error as any)?.message || "Noe gikk galt"}
            </div>
          )}
        </div>
      )}

      {activeTab === "research" && (
        <div className="space-y-3" data-testid="panel-research-log">
          {researchLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-5 h-5 animate-spin text-stone-400" />
            </div>
          ) : !researchLogs || researchLogs.length === 0 ? (
            <div className="text-center py-16" data-testid="empty-research-log">
              <Search size={24} className="text-stone-400 mx-auto mb-3" />
              <p className="text-sm text-stone-600 font-medium">Ingen research-logg ennå</p>
              <p className="text-xs text-stone-500 mt-1">Kjør research for å starte datainnsamling</p>
            </div>
          ) : (
            <div className="relative">
              <div className="absolute left-4 top-0 bottom-0 w-px bg-stone-200" />
              {researchLogs.map((log, idx) => (
                <motion.div
                  key={log.id}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.05 }}
                  className="relative pl-10 pb-6"
                  data-testid={`card-research-${idx}`}
                >
                  <div className="absolute left-2.5 top-1 w-3 h-3 rounded-full bg-white border-2 border-[#D4AF37]" />
                  <div className="border border-stone-200 rounded bg-white p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium text-stone-800" data-testid={`text-research-date-${idx}`}>
                        {new Date(log.researchDate || log.createdAt).toLocaleDateString("nb-NO", {
                          weekday: "long",
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        })}
                      </p>
                      <span className="text-[10px] text-stone-400">
                        {log.newKnowledgeEntries} nye oppføringer
                      </span>
                    </div>

                    <p className="text-xs text-stone-600 leading-relaxed" data-testid={`text-research-summary-${idx}`}>
                      {log.findingsSummary}
                    </p>

                    {log.topicsSearched && log.topicsSearched.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {log.topicsSearched.map((topic, ti) => (
                          <span key={ti} className="text-[9px] px-1.5 py-0.5 bg-stone-100 text-stone-500 rounded">
                            {topic}
                          </span>
                        ))}
                      </div>
                    )}

                    {log.sourcesChecked && Array.isArray(log.sourcesChecked) && log.sourcesChecked.length > 0 && (
                      <div className="pt-1">
                        <p className="text-[10px] font-medium text-stone-500 mb-1">Kilder sjekket:</p>
                        <div className="space-y-0.5">
                          {(log.sourcesChecked as any[]).slice(0, 5).map((src: any, si: number) => (
                            <div key={si} className="flex items-center gap-1 text-[10px]">
                              {src.relevant ? (
                                <CheckCircle2 size={9} className="text-emerald-500" />
                              ) : (
                                <XCircle size={9} className="text-stone-300" />
                              )}
                              <span className={src.relevant ? "text-stone-700" : "text-stone-400"}>
                                {src.title || src.url}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
