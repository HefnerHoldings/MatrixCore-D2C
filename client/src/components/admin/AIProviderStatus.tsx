import { useQuery } from "@tanstack/react-query";
import { Bot, AlertTriangle, CheckCircle2 } from "lucide-react";

interface AIProviderStatusData {
  activeProvider: "anthropic" | "openai";
  anthropicAvailable: boolean;
  lastError: string | null;
  lastErrorAt: number | null;
}

export function AIProviderStatus() {
  const { data } = useQuery<AIProviderStatusData>({
    queryKey: ["/api/admin/ai-provider-status"],
    refetchInterval: 30000,
  });

  if (!data) return null;

  const isAnthropicActive = data.activeProvider === "anthropic";
  const isFallback = data.activeProvider === "openai";

  return (
    <div
      className={`mx-3 my-1.5 px-3 py-1.5 rounded text-xs flex items-center gap-2 ${
        isFallback
          ? "bg-amber-500/10 border border-amber-500/20"
          : "bg-emerald-500/10 border border-emerald-500/20"
      }`}
      data-testid="status-ai-provider"
    >
      <Bot size={13} className={isFallback ? "text-amber-400" : "text-emerald-400"} />
      <span className={isFallback ? "text-amber-300" : "text-emerald-300"}>
        AI: {isAnthropicActive ? "Anthropic" : "OpenAI (reserve)"}
      </span>
      {isFallback ? (
        <AlertTriangle size={11} className="text-amber-400 ml-auto" />
      ) : (
        <CheckCircle2 size={11} className="text-emerald-400 ml-auto" />
      )}
    </div>
  );
}
