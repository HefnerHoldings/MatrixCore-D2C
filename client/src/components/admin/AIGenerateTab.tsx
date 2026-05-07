import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { sanitizeHtml } from "@/lib/sanitize";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sparkles, FileText, CheckCircle } from "lucide-react";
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
  createdAt: string;
}

interface GeneratedArticle {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string;
  suggestedCategory: string;
}

export function AIGenerateTab() {
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedArticle, setGeneratedArticle] = useState<GeneratedArticle | null>(null);
  const [keyword, setKeyword] = useState("");
  const [articleLength, setArticleLength] = useState<"short" | "medium" | "long">("medium");

  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: savedKeywordsForGenerator } = useQuery<KeywordSuggestion[]>({
    queryKey: ["keywords"],
    queryFn: async () => {
      return apiRequest<KeywordSuggestion[]>("/api/keywords");
    },
  });

  const { data: categories } = useQuery<{ id: string; slug: string }[]>({
    queryKey: ["categories"],
    queryFn: async () => {
      return apiRequest<{ id: string; slug: string }[]>("/api/categories");
    },
  });

  const createArticleMutation = useMutation({
    mutationFn: async (article: Record<string, unknown>) => {
      return apiRequest("/api/articles", {
        method: "POST",
        body: JSON.stringify(article),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setGeneratedArticle(null);
      toast({ title: "Artikkel lagret" });
    },
  });

  const handleGenerateArticle = async () => {
    if (!keyword.trim()) return;

    setIsGenerating(true);
    try {
      const data = await apiRequest<GeneratedArticle>("/api/ai/generate-article", {
        method: "POST",
        body: JSON.stringify({ keyword, length: articleLength }),
      });
      setGeneratedArticle(data);
    } catch (error: any) {
      toast({
        title: "Feil",
        description: error?.message || "Kunne ikke generere artikkel",
        variant: "destructive",
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveGeneratedArticle = (status: "draft" | "published") => {
    if (!generatedArticle) return;

    const matchingCategory = categories?.find(
      c => c.slug === generatedArticle.suggestedCategory.toLowerCase().replace(/\s+/g, "-")
    );

    createArticleMutation.mutate({
      title: generatedArticle.title,
      slug: generatedArticle.slug,
      excerpt: generatedArticle.excerpt,
      content: generatedArticle.content,
      metaTitle: generatedArticle.metaTitle,
      metaDescription: generatedArticle.metaDescription,
      keywords: generatedArticle.keywords,
      categoryId: matchingCategory?.id || null,
      status,
      publishedAt: status === "published" ? new Date().toISOString() : null,
    });
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">Generer artikkel med AI</h2>

      <div className="grid lg:grid-cols-2 gap-8">
        <div className="bg-white border border-stone-200 p-6">
          <h3 className="font-medium text-[#1C1C1C] mb-4">{t("aIGenerateTab:innstillinger")}</h3>

          <div className="space-y-4">
            {(() => {
              const unusedKw = savedKeywordsForGenerator?.filter(k => !k.used) || [];
              const usedKw = savedKeywordsForGenerator?.filter(k => k.used) || [];
              const hasKeywords = unusedKw.length > 0 || usedKw.length > 0;

              return (
                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-1">
                    {t("aIGenerateTab:lagredeSoekeord")}
                  </label>
                  <p className="text-xs text-stone-500 mb-3">
                    {hasKeywords ? t("aIGenerateTab:klikkForAaBruke") : t("aIGenerateTab:ingenLagredeSoekeordLeggTil")}
                  </p>
                  {hasKeywords && (
                    <div className="space-y-3">
                      {unusedKw.length > 0 && (
                        <div>
                          <span className="text-xs text-stone-500 uppercase tracking-wide mb-1.5 block">Lagret</span>
                          <div className="flex flex-wrap gap-1.5">
                            {unusedKw.map(kw => (
                              <button
                                key={kw.id}
                                onClick={() => setKeyword(kw.keyword)}
                                className={`px-2.5 py-1 text-xs rounded-full border transition-all cursor-pointer ${
                                  keyword === kw.keyword
                                    ? "bg-[#D4AF37]/20 border-[#D4AF37] text-[#1C1C1C] font-medium"
                                    : "bg-stone-200 border-stone-200 text-stone-700 hover:bg-stone-300 hover:border-stone-300"
                                }`}
                                data-testid={`chip-keyword-saved-${kw.id}`}
                              >
                                {kw.keyword}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {usedKw.length > 0 && (
                        <div>
                          <span className="text-xs text-stone-500 uppercase tracking-wide mb-1.5 block">Brukt</span>
                          <div className="flex flex-wrap gap-1.5">
                            {usedKw.map(kw => (
                              <button
                                key={kw.id}
                                onClick={() => setKeyword(kw.keyword)}
                                className={`px-2.5 py-1 text-xs rounded-full border transition-all cursor-pointer ${
                                  keyword === kw.keyword
                                    ? "bg-[#D4AF37]/20 border-[#D4AF37] text-[#1C1C1C] font-medium"
                                    : "bg-stone-100 border-stone-200 text-stone-500 hover:bg-stone-200 hover:text-stone-600"
                                }`}
                                data-testid={`chip-keyword-used-${kw.id}`}
                              >
                                {kw.keyword}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">
                {t("aIGenerateTab:hovedsoekeord")}
              </label>
              <Input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="f.eks. betakaroten mot soleksem"
                data-testid="input-keyword"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">
                Artikkellengde
              </label>
              <Select value={articleLength} onValueChange={(v) => setArticleLength(v as "short" | "medium" | "long")}>
                <SelectTrigger data-testid="select-length">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="short">Kort (800-1200 ord)</SelectItem>
                  <SelectItem value="medium">Medium (1500-2000 ord)</SelectItem>
                  <SelectItem value="long">Lang (2500-3500 ord)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Button
              onClick={handleGenerateArticle}
              disabled={isGenerating || !keyword.trim()}
              className="w-full flex items-center justify-center gap-2 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-medium py-3"
              data-testid="button-generate"
            >
              {isGenerating ? (
                <>
                  <Sparkles size={18} className="animate-spin" />
                  Genererer...
                </>
              ) : (
                <>
                  <Sparkles size={18} />
                  Generer artikkel
                </>
              )}
            </Button>
          </div>
        </div>

        {generatedArticle && (
          <div className="bg-white border border-stone-200 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-medium text-[#1C1C1C]">{t("aIGenerateTab:forhaandsvisning")}</h3>
              <div className="flex gap-2">
                <Button
                  onClick={() => handleSaveGeneratedArticle("draft")}
                  variant="outline"
                  size="sm"
                  className="flex items-center gap-1.5 border-stone-300 text-stone-700 hover:bg-stone-100 font-medium"
                  data-testid="button-save-draft"
                >
                  <FileText size={14} />
                  {t("aIGenerateTab:lagreSomUtkast")}
                </Button>
                <Button
                  onClick={() => handleSaveGeneratedArticle("published")}
                  size="sm"
                  className="flex items-center gap-1.5 bg-[#C4A030] hover:bg-stone-700 text-white font-medium"
                  data-testid="button-publish-now"
                >
                  <CheckCircle size={14} />
                  {t("aIGenerateTab:publiserNaa")}
                </Button>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs text-stone-500 uppercase">Tittel</label>
                <p className="font-serif text-lg text-[#1C1C1C]">{generatedArticle.title}</p>
              </div>

              <div>
                <label className="text-xs text-stone-500 uppercase">URL</label>
                <p className="text-stone-600">/{generatedArticle.slug}</p>
              </div>

              <div>
                <label className="text-xs text-stone-500 uppercase">Sammendrag</label>
                <p className="text-stone-600">{generatedArticle.excerpt}</p>
              </div>

              <div>
                <label className="text-xs text-stone-500 uppercase">Kategori</label>
                <p className="text-stone-600">{generatedArticle.suggestedCategory}</p>
              </div>

              <div>
                <label className="text-xs text-stone-500 uppercase">{t("aIGenerateTab:innholdForhaandsvisning")}</label>
                <div
                  className="prose prose-sm max-w-none mt-2 max-h-64 overflow-y-auto border border-stone-200 rounded-none p-4"
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(generatedArticle.content.slice(0, 1500) + "...") }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}