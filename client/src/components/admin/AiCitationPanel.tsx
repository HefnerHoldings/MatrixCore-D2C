import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { Bot, Loader2, RefreshCw, CheckCircle2, AlertTriangle, TrendingUp } from "lucide-react";

interface CitationSummary {
  totalChecked: number;
  totalCited: number;
  citationRate: number;
  avgShareOfVoice: number;
  recentChecks: Array<{
    keyword: string;
    platform: string;
    cited: boolean;
    shareOfVoice: number;
    checkedAt: string;
  }>;
  topCitedKeywords: string[];
  competitorFrequency: Record<string, number>;
}

export function AiCitationPanel() {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery<CitationSummary>({
    queryKey: ["ai-citations"],
    queryFn: () => apiRequest("/api/admin/ai-citations"),
  });

  const runMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/ai-citations/run", { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["ai-citations"] }),
  });

  const hasData = data && data.totalChecked > 0;
  const sortedCompetitors = data?.competitorFrequency
    ? Object.entries(data.competitorFrequency).sort((a, b) => b[1] - a[1]).slice(0, 5)
    : [];

  return (
    <div className="bg-white border border-stone-200 overflow-hidden" data-testid="panel-ai-citations">
      <div className="py-5 px-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Bot size={16} className="text-stone-700" />
            <div>
              <p className="text-sm font-semibold text-[#1C1C1C]">AI Citation Share of Voice</p>
              <p className="text-xs text-stone-500 mt-0.5">Sjekker om Royal Tan siteres av AI-søkemotorer</p>
            </div>
          </div>
          <button
            onClick={() => runMutation.mutate()}
            disabled={runMutation.isPending}
            className="border border-stone-200 text-stone-700 hover:bg-stone-50 px-3 py-1.5 text-xs font-medium inline-flex items-center disabled:opacity-50"
            data-testid="button-run-ai-citation"
          >
            {runMutation.isPending ? (
              <><Loader2 size={12} className="animate-spin mr-1" />Sjekker...</>
            ) : (
              <><RefreshCw size={12} className="mr-1" />Kjør sjekk</>
            )}
          </button>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 size={16} className="animate-spin text-stone-400" />
          </div>
        ) : hasData ? (
          <>
            <div className="grid grid-cols-3 gap-3 mb-4">
              <div className="border border-stone-100 p-3">
                <p className="text-xs text-stone-500">Siteringsrate</p>
                <p className="text-lg font-semibold text-[#1C1C1C]" data-testid="text-citation-rate">
                  {data.citationRate}%
                </p>
                <p className="text-[10px] text-stone-400">{data.totalCited}/{data.totalChecked} sjekket</p>
              </div>
              <div className="border border-stone-100 p-3">
                <p className="text-xs text-stone-500">Gj.snitt SoV</p>
                <p className="text-lg font-semibold text-[#1C1C1C]" data-testid="text-avg-sov">
                  {data.avgShareOfVoice}%
                </p>
              </div>
              <div className="border border-stone-100 p-3">
                <p className="text-xs text-stone-500">Konkurrenter</p>
                <p className="text-lg font-semibold text-[#1C1C1C]" data-testid="text-competitor-count">
                  {sortedCompetitors.length}
                </p>
              </div>
            </div>

            {data.topCitedKeywords.length > 0 && (
              <div className="mb-3">
                <p className="text-xs font-medium text-stone-600 mb-1.5">Sitert for:</p>
                <div className="flex flex-wrap gap-1">
                  {data.topCitedKeywords.map((kw) => (
                    <span key={kw} className="bg-emerald-50 text-emerald-700 text-[10px] px-2 py-0.5 border border-emerald-200">
                      {kw}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {sortedCompetitors.length > 0 && (
              <div className="mb-3">
                <p className="text-xs font-medium text-stone-600 mb-1.5">Konkurrenter som siteres:</p>
                <div className="space-y-1">
                  {sortedCompetitors.map(([name, count]) => (
                    <div key={name} className="flex items-center justify-between text-xs">
                      <span className="text-stone-600 capitalize">{name}</span>
                      <span className="text-stone-400">{count}x</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {data.recentChecks.length > 0 && (
              <div>
                <p className="text-xs font-medium text-stone-600 mb-1.5">Siste sjekker:</p>
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {data.recentChecks.slice(0, 10).map((check, i) => (
                    <div key={i} className="flex items-center justify-between text-xs">
                      <span className="text-stone-600 truncate mr-2">{check.keyword}</span>
                      <span className={check.cited ? "text-emerald-600" : "text-stone-400"}>
                        {check.cited ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="text-center py-6">
            <Bot size={24} className="mx-auto text-stone-300 mb-2" />
            <p className="text-xs text-stone-500">Ingen AI-siteringsdata ennå</p>
            <p className="text-[10px] text-stone-400 mt-1">Kjør en sjekk for å se om Royal Tan siteres av AI-søkemotorer</p>
          </div>
        )}
      </div>
    </div>
  );
}
