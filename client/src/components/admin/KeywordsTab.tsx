import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sparkles, Plus, Search, CheckCircle, Trash2 } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";

interface KeywordSuggestion {
  id: string;
  keyword: string;
  searchVolume: number | null;
  difficulty: number | null;
  trend: string | null;
  suggested: boolean;
  used: boolean;
  createdAt: string;
}

export function KeywordsTab() {
  const [topic, setTopic] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedKeywords, setGeneratedKeywords] = useState<string[]>([]);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: savedKeywords, isLoading } = useQuery<KeywordSuggestion[]>({
    queryKey: ["keywords"],
    queryFn: async () => {
      return apiRequest<KeywordSuggestion[]>("/api/keywords");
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
        title: error.message || "Kunne ikke generere søkeord",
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

  const unusedKeywords = savedKeywords?.filter(k => !k.used) || [];
  const usedKeywords = savedKeywords?.filter(k => k.used) || [];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">Søkeordforslag</h2>
      
      <div className="grid lg:grid-cols-2 gap-8 mb-8">
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
            <Sparkles size={18} className="text-[#D4AF37]" />
            AI Søkeordgenerering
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
                AI vil generere 15 relaterte søkeordforslag
              </p>
            </div>

            <Button
              onClick={handleGenerateKeywords}
              disabled={isGenerating || !topic.trim()}
              className="w-full flex items-center justify-center gap-2 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-medium py-3 shadow-sm"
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
                  Generer søkeord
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
                  className="bg-green-600 hover:bg-green-700 text-white"
                  data-testid="button-save-all-keywords"
                >
                  Lagre alle
                </Button>
              </div>
              
              <div className="flex flex-wrap gap-2">
                {generatedKeywords.map((kw, index) => (
                  <div
                    key={index}
                    className="flex items-center gap-1 px-3 py-1.5 bg-[#D4AF37]/10 border border-[#D4AF37]/30 rounded-full text-sm group"
                  >
                    <span className="text-[#1C1C1C]">{kw}</span>
                    <button
                      onClick={() => handleSaveKeyword(kw)}
                      className="p-0.5 text-[#D4AF37] hover:text-green-600 transition-colors"
                      title="Lagre søkeord"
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

        <div className="bg-white rounded-xl p-6 shadow-sm">
          <h3 className="font-medium text-[#1C1C1C] mb-4">
            Populære emneområder for Royal Tan
          </h3>
          
          <div className="space-y-3">
            {[
              { topic: "betakaroten hud", description: "Hudpleie og betakaroten" },
              { topic: "solbrun uten sol", description: "Naturlig brunfarge" },
              { topic: "vitamin A kosttilskudd", description: "Kosttilskudd og vitaminer" },
              { topic: "sommerhud forberedelse", description: "Sesongrelaterte søk" },
              { topic: "antioksidanter hud", description: "Vitenskap og forskning" },
              { topic: "karotenoider mat", description: "Kosthold og ernæring" },
            ].map((item, index) => (
              <button
                key={index}
                onClick={() => setTopic(item.topic)}
                className="w-full flex items-center justify-between p-3 bg-stone-50 hover:bg-stone-100 rounded-lg transition-colors text-left"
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

      <div className="grid lg:grid-cols-2 gap-8">
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-medium text-[#1C1C1C]">
              Ubrukte søkeord ({unusedKeywords.length})
            </h3>
            <span className="text-xs text-stone-500">Klikk for å bruke i artikkel</span>
          </div>
          
          {isLoading ? (
            <p className="text-stone-500">Laster...</p>
          ) : unusedKeywords.length > 0 ? (
            <div className="space-y-2 max-h-[400px] overflow-y-auto">
              {unusedKeywords.map(kw => (
                <div 
                  key={kw.id}
                  className="flex items-center justify-between p-3 bg-stone-50 rounded-lg group"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-[#1C1C1C]">{kw.keyword}</span>
                    {kw.trend && (
                      <span className={`flex items-center gap-1 text-xs px-2 py-0.5 rounded ${
                        kw.trend === "up" ? "bg-green-100 text-green-700" :
                        kw.trend === "down" ? "bg-red-100 text-red-700" :
                        "bg-stone-100 text-stone-600"
                      }`} data-testid={`text-trend-${kw.id}`}>
                        {kw.trend === "up" ? "↑" : kw.trend === "down" ? "↓" : "→"}
                        {kw.trend === "up" ? "Stigende" : kw.trend === "down" ? "Synkende" : "Stabil"}
                      </span>
                    )}
                    {kw.searchVolume && (
                      <span className="text-xs text-stone-500">{kw.searchVolume} søk/mnd</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={() => markAsUsedMutation.mutate(kw.id)}
                      className="p-1.5 text-stone-500 hover:text-green-600 transition-colors"
                      title="Marker som brukt"
                      data-testid={`button-use-keyword-${kw.id}`}
                    >
                      <CheckCircle size={16} />
                    </button>
                    <button
                      onClick={() => deleteKeywordMutation.mutate(kw.id)}
                      className="p-1.5 text-stone-500 hover:text-red-600 transition-colors"
                      title="Slett"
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
              Ingen lagrede søkeord ennå. Bruk AI-generatoren til å lage forslag.
            </p>
          )}
        </div>

        <div className="bg-white rounded-xl p-6 shadow-sm">
          <h3 className="font-medium text-[#1C1C1C] mb-4">
            Brukte søkeord ({usedKeywords.length})
          </h3>
          
          {usedKeywords.length > 0 ? (
            <div className="space-y-2 max-h-[400px] overflow-y-auto">
              {usedKeywords.map(kw => (
                <div 
                  key={kw.id}
                  className="flex items-center justify-between p-3 bg-green-50 rounded-lg"
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle size={14} className="text-green-600" />
                    <span className="text-stone-600">{kw.keyword}</span>
                    {kw.trend && (
                      <span className={`flex items-center gap-1 text-xs px-2 py-0.5 rounded ${
                        kw.trend === "up" ? "bg-green-200 text-green-800" :
                        kw.trend === "down" ? "bg-red-100 text-red-700" :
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
              Ingen søkeord er markert som brukt ennå.
            </p>
          )}
        </div>
      </div>
    </motion.div>
  );
}
