import { useState, useRef, useEffect } from "react";
import { X, Send, MessageSquare, FileText, Check, AlertTriangle, Mic, Mail, CheckSquare, Calendar } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { CoreAction } from "./useCoreActions";
import { isSkillAction, getSkillLabel } from "./useCoreActions";
import { CoreOrbCanvas, type OrbState } from "./CoreOrbCanvas";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
  actions?: CoreAction[];
  isVoice?: boolean;
}

interface CoreChatPanelProps {
  open: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  onSend: (text: string) => void;
  onApprove: (action: CoreAction) => void;
  onReject: (action: CoreAction) => void;
  isLoading: boolean;
  orbState: OrbState;
  amplitude: number;
  isRecording: boolean;
  isSpeaking: boolean;
  onStartRecording: () => void;
  onStopRecording: () => Promise<string | null>;
  onVoiceResult: (text: string | null) => void;
}

function SkillActionIcon({ action }: { action: CoreAction }) {
  switch (action.action) {
    case "create_document":
      return <FileText className="w-4 h-4 text-blue-500 mt-0.5 shrink-0" />;
    case "create_email_draft":
      return <Mail className="w-4 h-4 text-green-500 mt-0.5 shrink-0" />;
    case "create_task":
      return <CheckSquare className="w-4 h-4 text-orange-500 mt-0.5 shrink-0" />;
    case "create_content":
      return <Calendar className="w-4 h-4 text-purple-500 mt-0.5 shrink-0" />;
    default:
      return <AlertTriangle className="w-4 h-4 text-destructive mt-0.5 shrink-0" />;
  }
}

function SkillPreview({ action }: { action: CoreAction }) {
  switch (action.action) {
    case "create_document":
      return (
        <div className="mt-2 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className="text-xs">{action.docType || "dokument"}</Badge>
            <span className="text-xs font-medium text-foreground">{action.title}</span>
          </div>
          {action.content && (
            <div className="text-xs text-muted-foreground bg-muted/50 rounded-md p-2 max-h-24 overflow-y-auto whitespace-pre-wrap">
              {action.content.slice(0, 300)}{action.content.length > 300 ? "..." : ""}
            </div>
          )}
        </div>
      );

    case "create_email_draft":
      return (
        <div className="mt-2 space-y-1">
          <div className="text-xs space-y-0.5">
            {action.to && <p><span className="text-muted-foreground">Til:</span> {action.to}</p>}
            {action.subject && <p><span className="text-muted-foreground">Emne:</span> {action.subject}</p>}
          </div>
          {action.body && (
            <div className="text-xs text-muted-foreground bg-muted/50 rounded-md p-2 max-h-24 overflow-y-auto whitespace-pre-wrap">
              {action.body.slice(0, 300)}{action.body.length > 300 ? "..." : ""}
            </div>
          )}
        </div>
      );

    case "create_task":
      return (
        <div className="mt-2 space-y-1">
          <p className="text-xs font-medium text-foreground">{action.title}</p>
          <div className="flex items-center gap-2 flex-wrap">
            {action.priority && <Badge variant="outline" className="text-xs">{action.priority}</Badge>}
            {action.assignee && <span className="text-xs text-muted-foreground">Tildelt: {action.assignee}</span>}
            {action.dueDate && <span className="text-xs text-muted-foreground">Frist: {action.dueDate}</span>}
          </div>
          {action.taskDescription && (
            <div className="text-xs text-muted-foreground bg-muted/50 rounded-md p-2 max-h-20 overflow-y-auto whitespace-pre-wrap">
              {action.taskDescription.slice(0, 200)}{action.taskDescription.length > 200 ? "..." : ""}
            </div>
          )}
        </div>
      );

    case "create_content":
      return (
        <div className="mt-2 space-y-1">
          <p className="text-xs font-medium text-foreground">{action.title}</p>
          <div className="flex items-center gap-2 flex-wrap">
            {action.contentType && <Badge variant="outline" className="text-xs">{action.contentType}</Badge>}
            {action.channel && <Badge variant="outline" className="text-xs">{action.channel}</Badge>}
            {action.publishDate && <span className="text-xs text-muted-foreground">Publisering: {action.publishDate}</span>}
          </div>
          {action.content && (
            <div className="text-xs text-muted-foreground bg-muted/50 rounded-md p-2 max-h-24 overflow-y-auto whitespace-pre-wrap">
              {action.content.slice(0, 300)}{action.content.length > 300 ? "..." : ""}
            </div>
          )}
        </div>
      );

    default:
      return null;
  }
}

export function CoreChatPanel({
  open,
  onClose,
  messages,
  onSend,
  onApprove,
  onReject,
  isLoading,
  orbState,
  amplitude,
  isRecording,
  isSpeaking,
  onStartRecording,
  onStopRecording,
  onVoiceResult,
}: CoreChatPanelProps) {
  const [input, setInput] = useState("");
  const [activeTab, setActiveTab] = useState<"chat" | "transcript">("chat");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSubmit = () => {
    const text = input.trim();
    if (!text || isLoading) return;
    onSend(text);
    setInput("");
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleMicClick = async () => {
    if (isRecording) {
      const text = await onStopRecording();
      onVoiceResult(text);
    } else {
      onStartRecording();
    }
  };

  const transcriptMessages = messages.filter((m) => m.isVoice);
  const displayMessages = activeTab === "transcript" ? transcriptMessages : messages;

  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === "assistant");
  const statusText = isRecording
    ? "Lytter..."
    : isSpeaking
    ? "Snakker..."
    : isLoading
    ? "Tenker..."
    : "Klikk mikrofonen eller skriv";

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/60 backdrop-blur-sm"
      data-testid="core-chat-panel"
    >
      <div className="relative w-full max-w-lg mx-4 max-h-[90vh] rounded-md border border-border bg-background shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border bg-card">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-green-500 dark:bg-green-500" />
            <span className="font-semibold text-sm">Lexi</span>
            <span className="text-xs text-muted-foreground">{statusText}</span>
          </div>
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant={activeTab === "chat" ? "default" : "ghost"}
              onClick={() => setActiveTab("chat")}
              data-testid="button-tab-chat"
            >
              <MessageSquare className="w-3.5 h-3.5 mr-1" />
              Chat
            </Button>
            <Button
              size="sm"
              variant={activeTab === "transcript" ? "default" : "ghost"}
              onClick={() => setActiveTab("transcript")}
              data-testid="button-tab-transcript"
            >
              <FileText className="w-3.5 h-3.5 mr-1" />
              Transkripsjon
            </Button>
            <Button size="icon" variant="ghost" onClick={onClose} data-testid="button-close-chat">
              <X className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div className="flex flex-col items-center py-6 bg-gradient-to-b from-card to-background">
          <div className="relative" style={{ width: 120, height: 120 }}>
            <div
              className="absolute inset-0 rounded-full"
              style={{
                background: "radial-gradient(circle, rgba(15,10,40,0.25) 0%, rgba(10,5,30,0.4) 50%, rgba(5,2,20,0.55) 100%)",
                backdropFilter: "blur(8px)",
                WebkitBackdropFilter: "blur(8px)",
                border: "1px solid rgba(120,160,255,0.12)",
                boxShadow: isRecording
                  ? "0 0 40px rgba(80,200,255,0.4), 0 0 80px rgba(80,200,255,0.2), inset 0 0 30px rgba(80,200,255,0.12)"
                  : isSpeaking
                  ? "0 0 30px rgba(100,180,255,0.3), 0 0 60px rgba(180,140,255,0.15), inset 0 0 20px rgba(140,120,255,0.1)"
                  : "0 0 20px rgba(100,140,255,0.2), inset 0 0 15px rgba(100,140,255,0.08)",
              }}
            />
            <CoreOrbCanvas
              state={orbState}
              amplitude={amplitude}
              size={120}
              className="absolute inset-0 rounded-full"
            />
            {isRecording && (
              <div className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-red-500 flex items-center justify-center shadow-lg animate-pulse dark:bg-red-500">
                <Mic className="w-3 h-3 text-white" />
              </div>
            )}
          </div>
          {lastAssistantMsg && !isLoading && (
            <p className="mt-4 px-6 text-center text-sm text-muted-foreground max-w-md leading-relaxed line-clamp-3">
              {lastAssistantMsg.content}
            </p>
          )}
          {isLoading && (
            <div className="mt-4 flex gap-1.5">
              <div className="w-2 h-2 rounded-full bg-muted-foreground/40 animate-bounce" />
              <div className="w-2 h-2 rounded-full bg-muted-foreground/40 animate-bounce" style={{ animationDelay: "0.1s" }} />
              <div className="w-2 h-2 rounded-full bg-muted-foreground/40 animate-bounce" style={{ animationDelay: "0.2s" }} />
            </div>
          )}
        </div>

        <ScrollArea className="flex-1 min-h-0 max-h-[300px]">
          <div ref={scrollRef} className="p-4 space-y-3">
            {displayMessages.length === 0 && (
              <div className="text-center py-4 text-muted-foreground text-sm">
                {activeTab === "transcript"
                  ? "Ingen samtaler ennå. Klikk mikrofonen og snakk."
                  : "Si hei til Lexi, eller still et spørsmål."}
              </div>
            )}
            {displayMessages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col gap-1 ${msg.role === "user" ? "items-end" : "items-start"}`}
                data-testid={`chat-message-${msg.id}`}
              >
                <div
                  className={`max-w-[85%] rounded-md px-3 py-2 text-sm ${
                    msg.role === "user"
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground"
                  }`}
                >
                  {msg.content}
                </div>
                {msg.isVoice && (
                  <Badge variant="outline" className="text-xs">
                    Stemme
                  </Badge>
                )}
                {msg.actions
                  ?.filter((a) => a.action === "approve")
                  .map((action, i) => (
                    <div
                      key={`approve-${i}`}
                      className="flex items-start gap-2 p-3 rounded-md border border-destructive/30 bg-destructive/5 max-w-[85%]"
                    >
                      <AlertTriangle className="w-4 h-4 text-destructive mt-0.5 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-destructive">
                          Krever godkjenning
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {action.description}
                        </p>
                        <div className="flex gap-2 mt-2">
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => onApprove(action)}
                            data-testid="button-approve-action"
                          >
                            <Check className="w-3 h-3 mr-1" />
                            Godkjenn
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onReject(action)}
                            data-testid="button-reject-action"
                          >
                            Avbryt
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                {msg.actions
                  ?.filter((a) => isSkillAction(a))
                  .map((action, i) => (
                    <div
                      key={`skill-${i}`}
                      className="flex items-start gap-2 p-3 rounded-md border border-border bg-card max-w-[85%]"
                      data-testid={`skill-preview-${action.action}`}
                    >
                      <SkillActionIcon action={action} />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium">
                          {getSkillLabel(action)} — Krever godkjenning
                        </p>
                        <SkillPreview action={action} />
                        <div className="flex gap-2 mt-2">
                          <Button
                            size="sm"
                            onClick={() => onApprove(action)}
                            data-testid={`button-approve-skill-${action.action}`}
                          >
                            <Check className="w-3 h-3 mr-1" />
                            Godkjenn
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onReject(action)}
                            data-testid={`button-reject-skill-${action.action}`}
                          >
                            Avbryt
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                <span className="text-xs text-muted-foreground">
                  {msg.timestamp.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
            ))}
          </div>
        </ScrollArea>

        <div className="p-3 border-t border-border">
          <div className="flex gap-2">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Skriv til Lexi..."
              className="resize-none text-sm min-h-[40px] max-h-[100px]"
              rows={1}
              data-testid="input-core-chat"
            />
            <Button
              size="icon"
              variant={isRecording ? "destructive" : "outline"}
              onClick={handleMicClick}
              disabled={isLoading || isSpeaking}
              data-testid="button-mic-toggle"
            >
              <Mic className="w-4 h-4" />
            </Button>
            <Button
              size="icon"
              onClick={handleSubmit}
              disabled={!input.trim() || isLoading}
              data-testid="button-send-message"
            >
              <Send className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
