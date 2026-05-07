import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { Bot, ArrowRight } from "lucide-react";
import { useLocation } from "wouter";

import { useTranslation } from "react-i18next";
interface VisibilitySummary {
  currentScore: number | null;
  scoreTrend: number;
  citationRate: number;
  avgShareOfVoice: number;
  keywordsChecked: number;
  keywordsCited: number;
  lastCheckedAt: string | null;
}

export function AiCitationPanel({ onNavigate }: { onNavigate?: (tab: string, filter?: any) => void }) {
  const [, setLocation] = useLocation();
  const { data, isLoading } = useQuery<VisibilitySummary>({
    queryKey: ["ai-visibility"],
    queryFn: () => apiRequest("/api/admin/ai-visibility"),
  });

  const hasData = data && data.currentScore !== null;

  const goToFullDashboard = () => {
    if (onNavigate) {
      onNavigate("analyse", { subSection: "ai-synlighet" });
    } else {
      setLocation("/admin?tab=analyse&sub=ai-synlighet");
    }
  };

  return (
    <div className="bg-white border border-stone-200 overflow-hidden" data-testid="panel-ai-citations">
      <div className="py-5 px-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Bot size={16} className="text-stone-700" />
            <div>
              <p className="text-sm font-semibold text-[#1C1C1C]">AI-synlighet</p>
              <p className="text-xs text-stone-500 mt-0.5">{t("aiCitationPanel:multiModellSoekesynlighetsovervaakning")}</p>
            </div>
          </div>
          <button
            onClick={goToFullDashboard}
            className="border border-stone-200 text-stone-700 hover:bg-stone-50 px-3 py-1.5 text-xs font-medium inline-flex items-center"
            data-testid="button-go-to-visibility"
          >
            <ArrowRight size={12} className="mr-1" />
            {t("aiCitationPanel:aapneDashboard")}
          </button>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <div className="animate-pulse w-full h-16 bg-stone-100" />
          </div>
        ) : hasData ? (
          <>
            <div className="grid grid-cols-3 gap-3 mb-3">
              <div className="border border-stone-100 p-3">
                <p className="text-xs text-stone-500">Score</p>
                <p className="text-lg font-semibold text-[#1C1C1C]" data-testid="text-visibility-score">
                  {data.currentScore}/100
                </p>
                {data.scoreTrend !== 0 && (
                  <p className={`text-[10px] ${data.scoreTrend > 0 ? "text-green-600" : "text-red-500"}`}>
                    {data.scoreTrend > 0 ? "+" : ""}{data.scoreTrend} siste uke
                  </p>
                )}
              </div>
              <div className="border border-stone-100 p-3">
                <p className="text-xs text-stone-500">Siteringsrate</p>
                <p className="text-lg font-semibold text-[#1C1C1C]" data-testid="text-citation-rate">
                  {data.citationRate}%
                </p>
                <p className="text-[10px] text-stone-400">{data.keywordsCited}/{data.keywordsChecked}</p>
              </div>
              <div className="border border-stone-100 p-3">
                <p className="text-xs text-stone-500">SoV</p>
                <p className="text-lg font-semibold text-[#1C1C1C]" data-testid="text-avg-sov">
                  {data.avgShareOfVoice}%
                </p>
              </div>
            </div>

            {data.lastCheckedAt && (
              <p className="text-[10px] text-stone-400 text-center">
                Sist sjekket: {new Date(data.lastCheckedAt).toLocaleDateString("nb-NO")}
              </p>
            )}
          </>
        ) : (
          <div className="text-center py-6">
            <Bot size={24} className="mx-auto text-stone-300 mb-2" />
            <p className="text-xs text-stone-500">{t("aiCitationPanel:ingenAiSynlighetsdataEnnaa")}</p>
            <p className="text-[10px] text-stone-400 mt-1">{t("aiCitationPanel:gaaTilFullDashboardFor")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
