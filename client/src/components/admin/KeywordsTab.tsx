import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sparkles, Plus, Search, CheckCircle, Trash2, TrendingUp, TrendingDown, Minus, RefreshCw, BarChart3, ThumbsUp, ThumbsDown, ShieldCheck } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
interface KeywordSuggestion {
  id: string;
  keyword: string;
  searchVolume: number | null;
  difficulty: number | null;
  trend: string | null;
  suggested: boolean;
  used: boolean;
  approved: boolean;
  source: string | null;
  createdAt: string;
}

interface RankingEntry {
  id: string;
  keyword: string;
  position: number | null;
  previousPosition: number | null;
  searchVolume: number | null;
  url: string | null;
  checkedAt: string;
  bestPosition: number | null;
}

function getPositionColor(position: number | null): string {
  if (position === null) return "bg-stone-100 text-stone-500";
  if (position <= 10) return "bg-stone-100 text-stone-700";
  if (position <= 30) return "bg-stone-100 text-stone-600";
  return "bg-stone-100 text-stone-600";
}

function getPositionChange(current: number | null, previous: number | null): { icon: React.ReactNode; text: string; color: string } {
  if (current === null || previous === null) {
    return { icon: <Minus size={14} />, text: "—", color: "text-stone-400" };
  }
  const diff = previous - current;
  if (diff > 0) {
    return { icon: <TrendingUp size={14} />, text: `+${diff}`, color: "text-[#D4AF37]" };
  }
  if (diff < 0) {
    return { icon: <TrendingDown size={14} />, text: `${diff}`, color: "text-stone-500" };
  }
  return { icon: <Minus size={14} />, text: "0", color: "text-stone-400" };
}

export function KeywordsTab() {
  const [topic, setTopic] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedKeywords, setGeneratedKeywords] = useState<string[]>([]);
  const [activeView, setActiveView] = useState<"keywords" | "rankings">("keywords");
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: savedKeywords, isLoading } = useQuery<KeywordSuggestion[]>({
    queryKey: ["keywords"],
    queryFn: async () => {
      return apiRequest<KeywordSuggestion[]>("/api/keywords");
    },
  });

  const { data: latestRankings, isLoading: rankingsLoading } = useQuery<RankingEntry[]>({
    queryKey: ["keyword-rankings-latest"],
    queryFn: async () => {
      return apiRequest<RankingEntry[]>("/api/keyword-rankings/latest");
    },
  });

  const createKeywordMutation = useMutation({
    mutationFn: async (keyword: string) => {
      return apiRequest("/api/keywords", {
        method: "POST",
        body: JSON.stringify({ keyword }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keywords"] });
    },
  });

  const markAsUsedMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest(`/api/keywords/${id}/use`, { method: "POST" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keywords"] });
    },
  });

  const deleteKeywordMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest(`/api/keywords/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keywords"] });
    },
  });

  const approveKeywordMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest(`/api/admin/search-terms/${id}/approve`, { method: "POST" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keywords"] });
      toast({ title: t("keywordsTab:soekeordGodkjent") });
    },
  });

  const rejectKeywordMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest(`/api/admin/search-terms/${id}/reject`, { method: "POST" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keywords"] });
      toast({ title: t("keywordsTab:soekeordAvvist") });
    },
  });

  const bulkApproveMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      await apiRequest("/api/admin/search-terms/bulk-approve", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keywords"] });
      toast({ title: t("keywordsTab:alleSoekeordGodkjent") });
    },
  });

  const triggerRankCheckMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("/api/keyword-rankings/check-now", { method: "POST" });
    },
    onSuccess: () => {
      toast({ title: "Rank-sjekk startet i bakgrunnen" });
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ["keyword-rankings-latest"] });
      }, 10000);
    },
    onError: (error: any) => {
      toast({ title: error.message || "Kunne ikke starte rank-sjekk", variant: "destructive" });
    },
  });

  const handleGenerateKeywords = async () => {
    if (!topic.trim()) return;
    
    setIsGenerating(true);
    try {
      const data = await apiRequest<string[]>("/api/ai/generate-keywords", {
        method: "POST",
        body: JSON.stringify({ topic, count: 15 }),
      });
      setGeneratedKeywords(data);
    } catch (error: any) {
      toast({
        title: error.message || t("keywordsTab:kunneIkkeGenerereSoekeord"),
        variant: "destructive",
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveKeyword = (keyword: string) => {
    createKeywordMutation.mutate(keyword);
    setGeneratedKeywords(prev => prev.filter(k => k !== keyword));
  };

  const handleSaveAllKeywords = () => {
    generatedKeywords.forEach(keyword => {
      createKeywordMutation.mutate(keyword);
    });
    setGeneratedKeywords([]);
  };

  const pendingKeywords = savedKeywords?.filter(k => !k.used && !k.approved && k.source === "auto_research") || [];
  const approvedKeywords = savedKeywords?.filter(k => !k.used && k.approved) || [];
  const unusedKeywords = savedKeywords?.filter(k => !k.used) || [];
  const usedKeywords = savedKeywords?.filter(k => k.used) || [];

  const sortedRankings = [...(latestRankings || [])].sort((a, b) => {
    if (a.position === null && b.position === null) return 0;
    if (a.position === null) return 1;
    if (b.position === null) return -1;
    return a.position - b.position;
  });

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <div className="flex items-center justify-between mb-8">
        <h2 className="text-2xl font-serif text-[#1C1C1C]">{t("keywordsTab:soekeordforslag")}</h2>
        <div className="flex items-center gap-2">
          <Button
            variant={activeView === "keywords" ? "default" : "outline"}
            size="sm"
            onClick={() => setActiveView("keywords")}
            data-testid="button-view-keywords"
          >
            <Sparkles size={16} className="mr-1" />
            {t("keywordsTab:soekeord")}
          </Button>
          <Button
            variant={activeView === "rankings" ? "default" : "outline"}
            size="sm"
            onClick={() => setActiveView("rankings")}
            data-testid="button-view-rankings"
          >
            <BarChart3 size={16} className="mr-1" />
            Rangeringer
          </Button>
        </div>
      </div>

      {activeView === "rankings" ? (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-medium text-[#1C1C1C]">SERP-posisjoner</h3>
              <p className="text-sm text-stone-500">Automatisk ukentlig rank-sjekk via DataForSEO</p>
            </div>
            <Button
              onClick={() => triggerRankCheckMutation.mutate()}
              disabled={triggerRankCheckMutation.isPending}
              size="sm"
              variant="outline"
              data-testid="button-check-rankings-now"
            >
              <RefreshCw size={14} className={`mr-1 ${triggerRankCheckMutation.isPending ? "animate-spin" : ""}`} />
              {t("keywordsTab:sjekkNaa")}
            </Button>
          </div>

          <div className="grid grid-cols-4 gap-px bg-stone-200 border border-stone-200">
            <div className="bg-white p-4 text-center">
              <div className="text-2xl font-bold text-[#D4AF37]" data-testid="text-top10-count">
                {sortedRankings.filter(r => r.position !== null && r.position <= 10).length}
              </div>
              <div className="text-xs text-stone-500 mt-1">Topp 10</div>
            </div>
            <div className="bg-white p-4 text-center">
              <div className="text-2xl font-bold text-stone-500" data-testid="text-top30-count">
                {sortedRankings.filter(r => r.position !== null && r.position > 10 && r.position <= 30).length}
              </div>
              <div className="text-xs text-stone-500 mt-1">11–30</div>
            </div>
            <div className="bg-white p-4 text-center">
              <div className="text-2xl font-bold text-stone-500" data-testid="text-below30-count">
                {sortedRankings.filter(r => r.position !== null && r.position > 30).length}
              </div>
              <div className="text-xs text-stone-500 mt-1">30+</div>
            </div>
            <div className="bg-white p-4 text-center">
              <div className="text-2xl font-bold text-stone-400" data-testid="text-notfound-count">
                {sortedRankings.filter(r => r.position === null).length}
              </div>
              <div className="text-xs text-stone-500 mt-1">Ikke funnet</div>
            </div>
          </div>

          <div className="bg-white border border-stone-200 overflow-hidden">
            {rankingsLoading ? (
              <div className="p-8 text-center text-stone-500">Laster rangeringer...</div>
            ) : sortedRankings.length === 0 ? (
              <div className="p-8 text-center text-stone-500">
                <BarChart3 size={32} className="mx-auto mb-3 text-stone-300" />
                <p>{t("keywordsTab:ingenRangeringsdataEnnaa")}</p>
                <p className="text-sm mt-1">{t("keywordsTab:kjoerEnRankSjekkFor")}</p>
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50">
                    <th className="text-left p-3 font-medium text-stone-600">{t("keywordsTab:soekeord")}</th>
                    <th className="text-center p-3 font-medium text-stone-600">Posisjon</th>
                    <th className="text-center p-3 font-medium text-stone-600">Endring</th>
                    <th className="text-center p-3 font-medium text-stone-600">Beste</th>
                    <th className="text-left p-3 font-medium text-stone-600">URL</th>
                    <th className="text-center p-3 font-medium text-stone-600">Volum</th>
                    <th className="text-right p-3 font-medium text-stone-600">Sjekket</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRankings.map((r) => {
                    const change = getPositionChange(r.position, r.previousPosition);
                    return (
                      <tr key={r.id} className="border-b border-stone-100 hover:bg-stone-50" data-testid={`row-ranking-${r.id}`}>
                        <td className="p-3 font-medium text-[#1C1C1C]">{r.keyword}</td>
                        <td className="p-3 text-center">
                          <span className={`inline-block px-2 py-0.5 text-xs font-medium ${getPositionColor(r.position)}`} data-testid={`text-position-${r.id}`}>
                            {r.position !== null ? `#${r.position}` : "—"}
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <span className={`inline-flex items-center gap-1 text-xs font-medium ${change.color}`} data-testid={`text-change-${r.id}`}>
                            {change.icon}
                            {change.text}
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <span className="text-xs text-stone-500" data-testid={`text-best-${r.id}`}>
                            {r.bestPosition !== null ? `#${r.bestPosition}` : "—"}
                          </span>
                        </td>
                        <td className="p-3 max-w-[200px]">
                          {r.url ? (
                            <a
                              href={r.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-stone-600 hover:underline truncate block"
                              data-testid={`link-url-${r.id}`}
                            >
                              {r.url.replace(/^https?:\/\/[^/]+/, "")}
                            </a>
                          ) : (
                            <span className="text-xs text-stone-400">—</span>
                          )}
                        </td>
                        <td className="p-3 text-center text-xs text-stone-500">
                          {r.searchVolume !== null ? r.searchVolume.toLocaleString("nb-NO") : "—"}
                        </td>
                        <td className="p-3 text-right text-xs text-stone-400">
                          {new Date(r.checkedAt).toLocaleDateString("nb-NO")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="grid lg:grid-cols-2 gap-8 mb-8">
            <div className="bg-white border border-stone-200 p-6">
              <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
                <Sparkles size={18} className="text-[#D4AF37]" />
                {t("keywordsTab:aISoekeordgenerering")}
              </h3>
              
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-2">
                    Emne eller hovedtema
                  </label>
                  <Input
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="f.eks. betakaroten for hud, solbrunhet tips, vitamin A"
                    data-testid="input-keyword-topic"
                  />
                  <p className="text-xs text-stone-500 mt-1">
                    {t("keywordsTab:aIVilGenerere15Relaterte")}
                  </p>
                </div>

                <Button
                  onClick={handleGenerateKeywords}
                  disabled={isGenerating || !topic.trim()}
                  className="w-full flex items-center justify-center gap-2 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-medium py-3"
                  data-testid="button-generate-keywords"
                >
                  {isGenerating ? (
                    <>
                      <Sparkles size={18} className="animate-spin" />
                      Genererer...
                    </>
                  ) : (
                    <>
                      <Sparkles size={18} />
                      {t("keywordsTab:genererSoekeord")}
                    </>
                  )}
                </Button>
              </div>

              {generatedKeywords.length > 0 && (
                <div className="mt-6 pt-6 border-t border-stone-200">
                  <div className="flex items-center justify-between mb-4">
                    <h4 className="font-medium text-[#1C1C1C]">
                      Genererte forslag ({generatedKeywords.length})
                    </h4>
                    <Button
                      onClick={handleSaveAllKeywords}
                      size="sm"
                      className="bg-[#C4A030] hover:bg-stone-700 text-white"
                      data-testid="button-save-all-keywords"
                    >
                      {t("keywordsTab:lagreAlle")}
                    </Button>
                  </div>
                  
                  <div className="flex flex-wrap gap-2">
                    {generatedKeywords.map((kw, index) => (
                      <div
                        key={index}
                        className="flex items-center gap-1 px-3 py-1.5 bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-sm group"
                      >
                        <span className="text-[#1C1C1C]">{kw}</span>
                        <button
                          onClick={() => handleSaveKeyword(kw)}
                          className="p-0.5 text-[#D4AF37] hover:text-[#D4AF37] transition-colors"
                          title={t("keywordsTab:lagreSoekeord")}
                          data-testid={`button-save-keyword-${index}`}
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white border border-stone-200 p-6">
              <h3 className="font-medium text-[#1C1C1C] mb-4">
                {t("keywordsTab:populaereEmneomraaderForRoyalTan")}
              </h3>
              
              <div className="space-y-3">
                {[
                  { topic: "betakaroten hud", description: "Hudpleie og betakaroten" },
                  { topic: "solbrun uten sol", description: "Naturlig brunfarge" },
                  { topic: "vitamin A kosttilskudd", description: "Kosttilskudd og vitaminer" },
                  { topic: "sommerhud forberedelse", description: t("keywordsTab:sesongrelaterteSoek") },
                  { topic: "antioksidanter hud", description: "Vitenskap og forskning" },
                  { topic: "karotenoider mat", description: t("keywordsTab:kostholdOgErnaering") },
                ].map((item, index) => (
                  <button
                    key={index}
                    onClick={() => setTopic(item.topic)}
                    className="w-full flex items-center justify-between p-3 bg-stone-50 hover:bg-stone-100 transition-colors text-left"
                    data-testid={`button-preset-topic-${index}`}
                  >
                    <div>
                      <p className="font-medium text-[#1C1C1C]">{item.topic}</p>
                      <p className="text-xs text-stone-500">{item.description}</p>
                    </div>
                    <Search size={16} className="text-stone-500" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {pendingKeywords.length > 0 && (
            <div className="bg-stone-50 border border-stone-200 p-6 mb-8">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-medium text-[#1C1C1C] flex items-center gap-2">
                  <ShieldCheck size={18} className="text-stone-500" />
                  {t("keywordsTab:venterPaaGodkjenning", { count: pendingKeywords.length })}
                </h3>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => bulkApproveMutation.mutate(pendingKeywords.map(k => k.id))}
                  disabled={bulkApproveMutation.isPending}
                  className="border-stone-300 text-stone-600 hover:bg-stone-100"
                  data-testid="button-bulk-approve-keywords"
                >
                  <ThumbsUp size={14} className="mr-1" />
                  Godkjenn alle
                </Button>
              </div>
              <p className="text-xs text-stone-600 mb-3">
                {t("keywordsTab:researchSoekeordOppdagetAvAi")}
              </p>
              <div className="space-y-2 max-h-[300px] overflow-y-auto">
                {pendingKeywords.map(kw => (
                  <div
                    key={kw.id}
                    className="flex items-center justify-between p-3 bg-white border border-stone-100 group"
                    data-testid={`row-pending-keyword-${kw.id}`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-[#1C1C1C] font-medium">{kw.keyword}</span>
                      {kw.searchVolume && (
                        <span className="text-xs text-stone-500">{kw.searchVolume.toLocaleString("nb-NO")} {t("keywordsTab:soekPerMaaned")}</span>
                      )}
                      {kw.difficulty !== null && (
                        <span className={`text-xs px-2 py-0.5 ${
                          kw.difficulty <= 30 ? "bg-stone-100 text-stone-700" :
                          kw.difficulty <= 60 ? "bg-stone-100 text-stone-600" :
                          "bg-stone-100 text-stone-600"
                        }`}>
                          KD {kw.difficulty}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => approveKeywordMutation.mutate(kw.id)}
                        className="p-1.5 text-[#D4AF37] hover:bg-stone-50 transition-colors"
                        title="Godkjenn"
                        data-testid={`button-approve-keyword-${kw.id}`}
                      >
                        <ThumbsUp size={16} />
                      </button>
                      <button
                        onClick={() => rejectKeywordMutation.mutate(kw.id)}
                        className="p-1.5 text-stone-500 hover:bg-stone-50 transition-colors"
                        title="Avvis"
                        data-testid={`button-reject-keyword-${kw.id}`}
                      >
                        <ThumbsDown size={16} />
                      </button>
                      <button
                        onClick={() => deleteKeywordMutation.mutate(kw.id)}
                        className="p-1.5 text-stone-400 hover:text-stone-500 transition-colors"
                        title={t("keywordsTab:slett")}
                        data-testid={`button-delete-pending-${kw.id}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid lg:grid-cols-2 gap-8">
            <div className="bg-white border border-stone-200 p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-medium text-[#1C1C1C]">
                  {t("keywordsTab:godkjenteSoekeord", { count: approvedKeywords.length })}
                </h3>
                <span className="text-xs text-stone-500">Tilgjengelig for autopilot</span>
              </div>
              
              {isLoading ? (
                <p className="text-stone-500">Laster...</p>
              ) : approvedKeywords.length > 0 ? (
                <div className="space-y-2 max-h-[400px] overflow-y-auto">
                  {approvedKeywords.map(kw => (
                    <div 
                      key={kw.id}
                      className="flex items-center justify-between p-3 bg-stone-50 group"
                      data-testid={`row-approved-keyword-${kw.id}`}
                    >
                      <div className="flex items-center gap-3">
                        <ThumbsUp size={14} className="text-[#D4AF37]" />
                        <span className="text-[#1C1C1C]">{kw.keyword}</span>
                        {kw.searchVolume && (
                          <span className="text-xs text-stone-500">{kw.searchVolume.toLocaleString("nb-NO")} {t("keywordsTab:soekPerMaaned")}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => markAsUsedMutation.mutate(kw.id)}
                          className="p-1.5 text-stone-500 hover:text-[#D4AF37] transition-colors"
                          title="Marker som brukt"
                          data-testid={`button-use-keyword-${kw.id}`}
                        >
                          <CheckCircle size={16} />
                        </button>
                        <button
                          onClick={() => deleteKeywordMutation.mutate(kw.id)}
                          className="p-1.5 text-stone-500 hover:text-stone-500 transition-colors"
                          title={t("keywordsTab:slett")}
                          data-testid={`button-delete-keyword-${kw.id}`}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-stone-500 text-sm">
                  {t("keywordsTab:ingenGodkjenteSoekeordEnnaaGodkjenn")}
                </p>
              )}
            </div>

            <div className="bg-white border border-stone-200 p-6">
              <h3 className="font-medium text-[#1C1C1C] mb-4">
                {t("keywordsTab:brukteSoekeord", { count: usedKeywords.length })}
              </h3>
              
              {usedKeywords.length > 0 ? (
                <div className="space-y-2 max-h-[400px] overflow-y-auto">
                  {usedKeywords.map(kw => (
                    <div 
                      key={kw.id}
                      className="flex items-center justify-between p-3 bg-stone-50"
                    >
                      <div className="flex items-center gap-2">
                        <CheckCircle size={14} className="text-[#D4AF37]" />
                        <span className="text-stone-600">{kw.keyword}</span>
                        {kw.trend && (
                          <span className={`flex items-center gap-1 text-xs px-2 py-0.5 ${
                            kw.trend === "up" ? "bg-stone-200 text-stone-800" :
                            kw.trend === "down" ? "bg-stone-100 text-stone-600" :
                            "bg-stone-100 text-stone-600"
                          }`}>
                            {kw.trend === "up" ? "↑" : kw.trend === "down" ? "↓" : "→"}
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-stone-500">
                        {new Date(kw.createdAt).toLocaleDateString("nb-NO")}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-stone-500 text-sm">
                  {t("keywordsTab:ingenSoekeordErMarkertSom")}
                </p>
              )}
            </div>
          </div>
        </>
      )}
    </motion.div>
  );
}
