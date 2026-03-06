import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { 
  Send, 
  Bot, 
  User, 
  Sparkles, 
  X, 
  Check, 
  Copy, 
  RefreshCw,
  Wand2,
  FileText,
  Lightbulb,
  MessageSquare,
  Loader2,
  ChevronDown,
  Eye,
  EyeOff
} from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  suggestion?: {
    type: "content" | "title" | "seo" | "improvement";
    preview: string;
    applied?: boolean;
  };
  auditLogId?: string;
  timestamp: Date;
}

interface AICopilotChatProps {
  articleId?: string;
  articleTitle: string;
  articleContent: string;
  articleExcerpt: string;
  onApplySuggestion: (type: string, content: string) => void;
  onClose?: () => void;
}

const quickActions = [
  { id: "improve_seo", label: "Forbedre SEO", icon: Sparkles, prompt: "Analyser artikkelen og foreslå forbedringer for SEO. Inkluder konkrete endringer jeg bør gjøre." },
  { id: "add_intro", label: "Skriv intro", icon: FileText, prompt: "Skriv en bedre innledning for artikkelen som fanger leserens oppmerksomhet." },
  { id: "suggest_headings", label: "Foreslå overskrifter", icon: MessageSquare, prompt: "Foreslå bedre H2 og H3 overskrifter som er mer engasjerende og SEO-vennlige." },
  { id: "expand_section", label: "Utvid innhold", icon: Wand2, prompt: "Utvid artikkelens innhold med mer dybde og detaljer." },
  { id: "simplify", label: "Forenkle språk", icon: Lightbulb, prompt: "Gjør teksten enklere å lese og forstå for vanlige lesere." },
];

export function AICopilotChat({
  articleId,
  articleTitle,
  articleContent,
  articleExcerpt,
  onApplySuggestion,
  onClose,
}: AICopilotChatProps) {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      role: "assistant",
      content: "Hei! Jeg er din AI-skriveassistent. Jeg kan hjelpe deg med å forbedre artikkelen, foreslå SEO-forbedringer, eller skrive nye seksjoner. Hva kan jeg hjelpe med?",
      timestamp: new Date(),
    },
  ]);
  const [input, setInput] = useState("");
  const [showQuickActions, setShowQuickActions] = useState(true);
  const [expandedDiff, setExpandedDiff] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const computeSimpleDiff = (original: string, suggested: string) => {
    const originalLines = original.split('\n').slice(0, 5);
    const suggestedLines = suggested.split('\n').slice(0, 8);
    return {
      originalPreview: originalLines.join('\n').substring(0, 200),
      suggestedPreview: suggestedLines.join('\n').substring(0, 300),
      hasChanges: original.trim() !== suggested.trim()
    };
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const chatMutation = useMutation({
    mutationFn: async (userMessage: string) => {
      const response = await apiRequest("POST", "/api/ai/copilot", {
        message: userMessage,
        articleId,
        context: {
          title: articleTitle,
          content: articleContent.substring(0, 5000),
          excerpt: articleExcerpt,
        },
        history: messages.slice(-6).map((m) => ({
          role: m.role,
          content: m.content,
        })),
      });
      return response.json();
    },
    onSuccess: (data) => {
      const assistantMessage: Message = {
        id: `msg-${Date.now()}`,
        role: "assistant",
        content: data.response,
        suggestion: data.suggestion,
        auditLogId: data.auditLogId,
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, assistantMessage]);
      setShowQuickActions(false);
    },
    onError: (error) => {
      const errorMessage: Message = {
        id: `error-${Date.now()}`,
        role: "assistant",
        content: `Beklager, det oppsto en feil: ${error.message}. Prøv igjen.`,
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, errorMessage]);
    },
  });

  const handleSend = () => {
    if (!input.trim() || chatMutation.isPending) return;

    const userMessage: Message = {
      id: `msg-${Date.now()}`,
      role: "user",
      content: input,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    chatMutation.mutate(input);
    setInput("");
  };

  const handleQuickAction = (action: typeof quickActions[0]) => {
    const userMessage: Message = {
      id: `msg-${Date.now()}`,
      role: "user",
      content: action.label,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    chatMutation.mutate(action.prompt);
  };

  const handleApplySuggestion = async (message: Message) => {
    if (!message.suggestion) return;
    
    onApplySuggestion(message.suggestion.type, message.suggestion.preview);
    
    if (message.auditLogId) {
      try {
        await apiRequest("POST", `/api/ai/audit-log/${message.auditLogId}/applied`, {});
      } catch (error) {
        console.error("Failed to mark audit log as applied:", error);
      }
    }
    
    setMessages((prev) =>
      prev.map((m) =>
        m.id === message.id
          ? { ...m, suggestion: { ...m.suggestion!, applied: true } }
          : m
      )
    );
  };

  const handleCopySuggestion = (message: Message) => {
    if (!message.suggestion) return;
    navigator.clipboard.writeText(message.suggestion.preview);
  };

  return (
    <div className="flex flex-col h-full bg-white rounded-lg border border-stone-200 shadow-lg" data-testid="ai-copilot-chat">
      <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200 bg-gradient-to-r from-[#D4AF37]/10 to-amber-50">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-full bg-[#D4AF37] flex items-center justify-center">
            <Bot size={18} className="text-white" />
          </div>
          <div>
            <h3 className="font-semibold text-stone-800">AI Copilot</h3>
            <p className="text-xs text-stone-500">Skriveassistent</p>
          </div>
        </div>
        {onClose && (
          <Button variant="ghost" size="sm" onClick={onClose} data-testid="button-close-copilot">
            <X size={16} />
          </Button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map((message) => (
          <div
            key={message.id}
            className={`flex gap-3 ${message.role === "user" ? "flex-row-reverse" : ""}`}
          >
            <div
              className={`w-8 h-8 rounded-full flex-shrink-0 flex items-center justify-center ${
                message.role === "user" ? "bg-stone-600" : "bg-[#D4AF37]"
              }`}
            >
              {message.role === "user" ? (
                <User size={16} className="text-white" />
              ) : (
                <Bot size={16} className="text-white" />
              )}
            </div>
            <div
              className={`flex-1 ${message.role === "user" ? "text-right" : ""}`}
            >
              <div
                className={`inline-block p-3 rounded-lg max-w-[85%] ${
                  message.role === "user"
                    ? "bg-stone-600 text-white"
                    : "bg-stone-100 text-stone-800"
                }`}
              >
                <p className="text-sm whitespace-pre-wrap">{message.content}</p>
              </div>

              {message.suggestion && (
                <div className="mt-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-left max-w-[85%]">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-amber-700">
                      {message.suggestion.type === "content" && "Innholdsforslag"}
                      {message.suggestion.type === "title" && "Tittelforslag"}
                      {message.suggestion.type === "seo" && "SEO-forslag"}
                      {message.suggestion.type === "improvement" && "Forbedring"}
                    </span>
                    <div className="flex gap-1">
                      {message.suggestion.type === "improvement" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0"
                          onClick={() => setExpandedDiff(expandedDiff === message.id ? null : message.id)}
                          title={expandedDiff === message.id ? "Skjul sammenligning" : "Vis sammenligning"}
                          data-testid={`button-toggle-diff-${message.id}`}
                        >
                          {expandedDiff === message.id ? <EyeOff size={12} /> : <Eye size={12} />}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0"
                        onClick={() => handleCopySuggestion(message)}
                        title="Kopier"
                        data-testid={`button-copy-suggestion-${message.id}`}
                      >
                        <Copy size={12} />
                      </Button>
                      {!message.suggestion.applied ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0 text-green-600 hover:text-green-700 hover:bg-green-50"
                          onClick={() => handleApplySuggestion(message)}
                          title="Bruk forslag"
                          data-testid={`button-apply-suggestion-${message.id}`}
                        >
                          <Check size={12} />
                        </Button>
                      ) : (
                        <span className="text-xs text-green-600 flex items-center gap-1">
                          <Check size={12} /> Brukt
                        </span>
                      )}
                    </div>
                  </div>
                  
                  {expandedDiff === message.id && message.suggestion.type === "improvement" ? (
                    <div className="space-y-2">
                      <div className="p-2 bg-red-50 border border-red-200 rounded text-xs">
                        <span className="text-red-600 font-medium block mb-1">Nåværende:</span>
                        <p className="text-stone-600 line-clamp-3 whitespace-pre-wrap">
                          {computeSimpleDiff(articleContent, message.suggestion.preview).originalPreview}...
                        </p>
                      </div>
                      <div className="p-2 bg-green-50 border border-green-200 rounded text-xs">
                        <span className="text-green-600 font-medium block mb-1">Foreslått:</span>
                        <p className="text-stone-600 line-clamp-5 whitespace-pre-wrap">
                          {computeSimpleDiff(articleContent, message.suggestion.preview).suggestedPreview}...
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-stone-700 line-clamp-4">
                      {message.suggestion.preview}
                    </p>
                  )}
                </div>
              )}

              <p className="text-xs text-stone-400 mt-1">
                {message.timestamp.toLocaleTimeString("nb-NO", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </p>
            </div>
          </div>
        ))}

        {chatMutation.isPending && (
          <div className="flex gap-3">
            <div className="w-8 h-8 rounded-full bg-[#D4AF37] flex items-center justify-center">
              <Loader2 size={16} className="text-white animate-spin" />
            </div>
            <div className="bg-stone-100 rounded-lg p-3">
              <p className="text-sm text-stone-500">Tenker...</p>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {showQuickActions && messages.length <= 1 && (
        <div className="px-4 pb-2">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs text-stone-500 font-medium">Hurtighandlinger</p>
            <Button
              variant="ghost"
              size="sm"
              className="h-5 w-5 p-0"
              onClick={() => setShowQuickActions(false)}
            >
              <ChevronDown size={12} />
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {quickActions.map((action) => (
              <Button
                key={action.id}
                variant="outline"
                size="sm"
                className="text-xs h-7 gap-1"
                onClick={() => handleQuickAction(action)}
                disabled={chatMutation.isPending}
                data-testid={`button-quick-action-${action.id}`}
              >
                <action.icon size={12} />
                {action.label}
              </Button>
            ))}
          </div>
        </div>
      )}

      <div className="p-4 border-t border-stone-200">
        <div className="flex gap-2">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Skriv en melding..."
            className="min-h-[60px] resize-none"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            data-testid="input-copilot-message"
          />
          <Button
            onClick={handleSend}
            disabled={!input.trim() || chatMutation.isPending}
            className="bg-[#D4AF37] hover:bg-[#B8962E]"
            data-testid="button-send-copilot"
          >
            {chatMutation.isPending ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <Send size={18} />
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

export default AICopilotChat;
