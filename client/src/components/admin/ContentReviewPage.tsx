import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { apiRequest, formatDateShort, getStatusBadgeClass } from "@/lib/admin-utils";
import { sanitizeHtml } from "@/lib/sanitize";
import { processWidgets } from "@/lib/article-widgets";
import { ARTICLE_PROSE_CLASSES, ARTICLE_CONTENT_CSS } from "@/lib/article-styles";
import { useToast } from "@/hooks/use-toast";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  MessageSquare,
  Check,
  X,
  Send,
  Link2,
  Copy,
  Clock,
  Search,
  FileText,
  Calendar,
  Lightbulb,
  BookOpen,
  Quote,
  ChevronRight,
  BarChart3,
  TrendingUp,
  Zap,
  RefreshCw,
  AlertTriangle,
  CheckCircle,
  ChevronDown,
  Sparkles,
  Bot,
  Image as ImageIcon,
  Star,
} from "lucide-react";

interface ContentReviewPageProps {
  articleId: string;
  onBack?: () => void;
}

interface ScoreDetail {
  name: string;
  score: number;
  maxScore: number;
  status: 'good' | 'warning' | 'bad';
  suggestion?: string;
}

interface AISuggestion {
  category: string;
  priority: string;
  title: string;
  description: string;
  expectedImpact: string;
}

interface ReviewData {
  article: {
    id: string;
    title: string;
    slug: string;
    excerpt: string | null;
    content: string;
    metaTitle: string | null;
    metaDescription: string | null;
    status: string;
    reviewStatus: string | null;
    aiQualityScore: number | null;
    seoScore: number | null;
    llmScore: number | null;
    readabilityScore: number | null;
    seoDetails: ScoreDetail[] | null;
    llmDetails: ScoreDetail[] | null;
    searchPhrase: string | null;
    scheduledAt: string | null;
    categoryId: string | null;
    featuredImageUrl: string | null;
    featuredImageAlt: string | null;
    shortAnswer: string | null;
    definitions: { term: string; definition: string }[] | null;
    faqSchema: { question: string; answer: string }[] | null;
    citations: { title: string; url: string; publisher: string }[] | null;
    keywords: string | null;
  };
  sections: Array<{
    index: number;
    type: string;
    preview: string;
    htmlContent: string;
  }>;
  comments: Array<{
    id: string;
    sectionIndex: number;
    comment: string;
    actionTaken: string | null;
    createdAt: string;
  }>;
}

function QualityScoreCircle({ score }: { score: number | null }) {
  const value = score ?? 0;
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (value / 100) * circumference;
  const color = value < 50 ? "#ef4444" : value < 75 ? "#eab308" : "#16a34a";

  return (
    <div className="flex flex-col items-center" data-testid="quality-score">
      <svg width="88" height="88" className="-rotate-90">
        <circle cx="44" cy="44" r={radius} fill="none" stroke="#e5e7eb" strokeWidth="6" />
        <circle
          cx="44"
          cy="44"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="6"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className="transition-all duration-700"
        />
      </svg>
      <span className="absolute mt-7 text-xl font-bold" style={{ color }} data-testid="text-quality-score">
        {value}
      </span>
    </div>
  );
}

function getScoreColor(score: number): string {
  if (score < 40) return '#ef4444';
  if (score < 65) return '#eab308';
  return '#16a34a';
}

function getLIXGrade(lix: number): string {
  if (lix < 25) return 'Veldig lett';
  if (lix < 35) return 'Lett (ideell)';
  if (lix < 45) return 'Middels';
  if (lix < 55) return 'Vanskelig';
  return 'Veldig vanskelig';
}

function ScoreBar({ label, score, max, status }: { label: string; score: number; max: number; status: string }) {
  const pct = max > 0 ? (score / max) * 100 : 0;
  const barColor = status === 'good' ? 'bg-[#D4AF37]' : status === 'warning' ? 'bg-stone-400' : 'bg-stone-500';
  return (
    <div className="flex items-center gap-2" data-testid={`score-bar-${label}`}>
      <span className="text-[11px] text-stone-500 w-24 truncate" title={label}>{label}</span>
      <div className="flex-1 h-1.5 bg-stone-100 overflow-hidden">
        <div className={`h-full ${barColor} transition-all duration-500`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-[10px] text-stone-400 w-8 text-right">{score}/{max}</span>
    </div>
  );
}

function ScoreCircleSmall({ score, label, color }: { score: number; label: string; color: string }) {
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative w-[52px] h-[52px]">
        <svg width="52" height="52" className="-rotate-90">
          <circle cx="26" cy="26" r={radius} fill="none" stroke="#e5e7eb" strokeWidth="4" />
          <circle cx="26" cy="26" r={radius} fill="none" stroke={color} strokeWidth="4"
            strokeDasharray={circumference} strokeDashoffset={offset} strokeLinecap="round"
            className="transition-all duration-700" />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-sm font-bold" style={{ color }}>{score}</span>
      </div>
      <span className="text-[10px] text-stone-400">{label}</span>
    </div>
  );
}

export function ContentReviewPage({ articleId, onBack }: ContentReviewPageProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [sectionComments, setSectionComments] = useState<Record<number, string>>({});
  const [openCommentSections, setOpenCommentSections] = useState<Set<number>>(new Set());
  const [editingTitle, setEditingTitle] = useState(false);
  const [editingExcerpt, setEditingExcerpt] = useState(false);
  const [titleValue, setTitleValue] = useState("");
  const [excerptValue, setExcerptValue] = useState("");
  const [magicLink, setMagicLink] = useState<string | null>(null);
  const [hoveredSection, setHoveredSection] = useState<number | null>(null);
  const [scoreExpanded, setScoreExpanded] = useState<'seo' | 'llm' | null>(null);
  const [aiSuggestions, setAiSuggestions] = useState<AISuggestion[] | null>(null);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [isAutoImproving, setIsAutoImproving] = useState(false);
  const [isScoring, setIsScoring] = useState(false);

  const { data: reviewData, isLoading } = useQuery<ReviewData>({
    queryKey: ["review", articleId],
    queryFn: () => apiRequest<ReviewData>(`/api/admin/review/${articleId}`),
  });

  const { data: imageVariantsData, refetch: refetchVariants } = useQuery<{
    articleId: string;
    engineEnabled: boolean;
    engineSource?: "global" | "article-override";
    engineVariants?: number;
    similarityThreshold?: number;
    articleOverride?: boolean | null;
    articleVariantsOverride?: number | null;
    sections: Array<{
      sectionIndex: number;
      sectionHeading: string | null;
      variants: Array<{
        id: string;
        sectionIndex: number;
        sectionHeading: string | null;
        imageType: string | null;
        imageUrl: string;
        altText: string | null;
        prompt: string;
        description: string | null;
        qualityScore: number | null;
        brandFitScore: number | null;
        authenticityScore: number | null;
        relevanceScore: number | null;
        criticReason: string | null;
        similarityWarning: number | null;
        isSelected: boolean;
        costNok: number | null;
      }>;
    }>;
  }>({
    queryKey: ["image-variants", articleId],
    queryFn: () => apiRequest(`/api/articles/${articleId}/image-variants`),
  });

  const selectVariantMutation = useMutation({
    mutationFn: (variantId: string) =>
      apiRequest(`/api/articles/${articleId}/image-variants/${variantId}/select`, { method: "POST" }),
    onSuccess: () => {
      toast({ title: t("pages.review.toast.imageSwapped", "Bilde byttet"), description: t("pages.review.toast.imageSwappedDesc", "Valgt variant er aktiv i artikkelen.") });
      queryClient.invalidateQueries({ queryKey: ["review", articleId] });
      refetchVariants();
    },
    onError: () => {
      toast({ title: t("pages.review.toast.imageSwapError", "Kunne ikke bytte bilde"), variant: "destructive" });
    },
  });

  const dismissWarningMutation = useMutation({
    mutationFn: (variantId: string) =>
      apiRequest(`/api/articles/${articleId}/image-variants/${variantId}/dismiss-warning`, { method: "POST" }),
    onSuccess: () => {
      toast({ title: "Advarsel godkjent", description: "Varianten er beholdt selv om similariteten er høy." });
      refetchVariants();
    },
    onError: () => {
      toast({ title: "Kunne ikke godkjenne advarselen", variant: "destructive" });
    },
  });

  const rejectVariantMutation = useMutation({
    mutationFn: (variantId: string) =>
      apiRequest(`/api/articles/${articleId}/image-variants/${variantId}/reject`, { method: "POST" }),
    onSuccess: () => {
      toast({ title: "Variant forkastet", description: "Varianten er fjernet fra valgmulighetene." });
      refetchVariants();
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : "";
      const msg = message.includes("selected") ? "Kan ikke forkaste valgt variant. Velg en annen først." : "Kunne ikke forkaste varianten";
      toast({ title: msg, variant: "destructive" });
    },
  });

  const overrideMutation = useMutation({
    mutationFn: (payload: { override: boolean | null; variants?: number | null }) =>
      apiRequest(`/api/articles/${articleId}/visual-engine-override`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      refetchVariants();
    },
    onError: () => {
      toast({ title: "Kunne ikke endre Bilde-AI-overstyring", variant: "destructive" });
    },
  });

  const regenerateImagesV2Mutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/articles/${articleId}/regenerate-images-v2`, { method: "POST" }),
    onSuccess: () => {
      toast({ title: t("pages.review.toast.imagesRegenerated", "Bilder regenerert"), description: t("pages.review.toast.imagesRegeneratedDesc", "Nye varianter er klare.") });
      queryClient.invalidateQueries({ queryKey: ["review", articleId] });
      refetchVariants();
    },
    onError: () => {
      toast({ title: "Kunne ikke regenerere bilder", variant: "destructive" });
    },
  });

  const approveMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/admin/review/${articleId}/approve`, { method: "POST" }),
    onSuccess: () => {
      toast({ title: "Artikkel godkjent", description: "Artikkelen er klar for publisering." });
      queryClient.invalidateQueries({ queryKey: ["review", articleId] });
    },
    onError: () => {
      toast({ title: "Kunne ikke godkjenne", variant: "destructive" });
    },
  });

  const feedbackMutation = useMutation({
    mutationFn: (comments: Array<{ sectionIndex: number; sectionType: string; sectionPreview: string; comment: string }>) =>
      apiRequest(`/api/admin/review/${articleId}/feedback`, {
        method: "POST",
        body: JSON.stringify({ comments }),
      }),
    onSuccess: () => {
      toast({ title: "Tilbakemelding sendt", description: "AI redigerer artikkelen basert på din tilbakemelding." });
      queryClient.invalidateQueries({ queryKey: ["review", articleId] });
      setSectionComments({});
      setOpenCommentSections(new Set());
    },
    onError: () => {
      toast({ title: "Kunne ikke sende tilbakemelding", variant: "destructive" });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/admin/review/${articleId}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason: "Avvist av redaktør" }),
      }),
    onSuccess: () => {
      toast({ title: "Artikkel avvist" });
      queryClient.invalidateQueries({ queryKey: ["review", articleId] });
    },
    onError: () => {
      toast({ title: "Kunne ikke avvise", variant: "destructive" });
    },
  });

  const magicLinkMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ link: string }>(`/api/admin/review/${articleId}/send-link`, { method: "POST" }),
    onSuccess: (data: any) => {
      setMagicLink(data.link || data.url || "");
      toast({ title: "Magic link generert" });
    },
    onError: () => {
      toast({ title: "Kunne ikke generere link", variant: "destructive" });
    },
  });

  const handleSendFeedback = () => {
    if (!reviewData) return;
    const comments = Object.entries(sectionComments)
      .filter(([, comment]) => comment.trim())
      .map(([idx, comment]) => {
        const section = reviewData.sections.find((s) => s.index === Number(idx));
        return {
          sectionIndex: Number(idx),
          sectionType: section?.type || "unknown",
          sectionPreview: section?.preview || "",
          comment,
        };
      });
    if (comments.length > 0) {
      feedbackMutation.mutate(comments);
    }
  };

  const toggleCommentSection = (index: number) => {
    setOpenCommentSections((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  const hasComments = Object.values(sectionComments).some((c) => c.trim());

  const handleRescore = async () => {
    setIsScoring(true);
    try {
      await apiRequest(`/api/content/score`, {
        method: "POST",
        body: JSON.stringify({ articleId }),
      });
      queryClient.invalidateQueries({ queryKey: ["review", articleId] });
      toast({ title: "Score oppdatert" });
    } catch {
      toast({ title: "Kunne ikke score artikkelen", variant: "destructive" });
    } finally {
      setIsScoring(false);
    }
  };

  const handleFetchAISuggestions = async () => {
    setIsLoadingSuggestions(true);
    try {
      const res = await apiRequest<any>(`/api/content-analytics/ai-improve`, {
        method: "POST",
        body: JSON.stringify({ articleId }),
      });
      setAiSuggestions(res.suggestions || []);
      setAiSummary(res.summary || null);
    } catch {
      toast({ title: "Kunne ikke hente forslag", variant: "destructive" });
    } finally {
      setIsLoadingSuggestions(false);
    }
  };

  const handleAutoImprove = async () => {
    if (!reviewData) return;
    setIsAutoImproving(true);
    try {
      const instructions = (aiSuggestions || [])
        .map((s, i) => `${i + 1}. [${s.category}/${s.priority}] ${s.title}: ${s.description}`)
        .join("\n");

      const res = await apiRequest<any>(`/api/ai/improve-article`, {
        method: "POST",
        body: JSON.stringify({
          content: reviewData.article.content,
          instructions: t("contentReviewPage.forbedreDenne", { instructions: instructions }),
        }),
      });

      if (res.content) {
        await apiRequest(`/api/articles/${articleId}`, {
          method: "PUT",
          body: JSON.stringify({ content: res.content }),
        });
        queryClient.invalidateQueries({ queryKey: ["review", articleId] });
        setAiSuggestions(null);
        setAiSummary(null);
        toast({ title: "Artikkel forbedret", description: "Innholdet er oppdatert. Scorer på nytt..." });
        setTimeout(handleRescore, 1000);
      }
    } catch {
      toast({ title: "Kunne ikke forbedre", variant: "destructive" });
    } finally {
      setIsAutoImproving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-48 bg-stone-200 animate-pulse rounded" />
        <div className="grid lg:grid-cols-10 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="h-64 bg-stone-100 animate-pulse" />
            <div className="h-12 bg-stone-100 animate-pulse rounded" />
            <div className="h-32 bg-stone-100 animate-pulse rounded" />
          </div>
          <div className="lg:col-span-3 space-y-4">
            <div className="h-40 bg-stone-100 animate-pulse" />
            <div className="h-48 bg-stone-100 animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (!reviewData) {
    return (
      <div className="text-center py-20">
        <FileText size={40} className="mx-auto text-stone-500 mb-4" />
        <p className="text-stone-500">Kunne ikke laste artikkeldata.</p>
        {onBack && (
          <button onClick={onBack} className="mt-4 text-sm text-[#D4AF37] hover:underline" data-testid="button-back-error">
            {"Gå tilbake"}
          </button>
        )}
      </div>
    );
  }

  const { article, sections, comments } = reviewData;

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
      <div className="flex items-center gap-4">
        {onBack && (
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 text-sm text-stone-500 hover:text-stone-800 transition-colors"
            data-testid="button-back"
          >
            <ArrowLeft size={16} />
            {"Tilbake"}
          </button>
        )}
        <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="text-review-heading">
          Innholdsgjennomgang
        </h2>
      </div>

      <div className="grid lg:grid-cols-10 gap-6">
        {/* Left Column: Article Preview */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white border border-stone-200 overflow-hidden" data-testid="panel-article-preview">
            <style dangerouslySetInnerHTML={{ __html: ARTICLE_CONTENT_CSS }} />

            {article.featuredImageUrl && (
              <div className="w-full aspect-[21/9] md:aspect-[2.5/1] bg-stone-100 overflow-hidden">
                <img
                  src={article.featuredImageUrl}
                  alt={article.featuredImageAlt || article.title}
                  className="w-full h-full object-cover"
                  data-testid="img-featured"
                />
              </div>
            )}

            <div className="p-6 lg:p-8">
              {editingTitle ? (
                <input
                  type="text"
                  value={titleValue}
                  onChange={(e) => setTitleValue(e.target.value)}
                  onBlur={() => setEditingTitle(false)}
                  onKeyDown={(e) => e.key === "Enter" && setEditingTitle(false)}
                  autoFocus
                  className="w-full text-[2rem] md:text-[2.5rem] lg:text-[3rem] font-serif text-stone-900 leading-[1.1] border-b-2 border-[#D4AF37] outline-none pb-1 mb-6 bg-transparent"
                  data-testid="input-title"
                />
              ) : (
                <h1
                  className="text-[2rem] md:text-[2.5rem] lg:text-[3rem] font-serif text-stone-900 leading-[1.1] mb-6 cursor-pointer hover:bg-stone-50/50 px-1 -mx-1 transition-colors"
                  onClick={() => {
                    setTitleValue(article.title);
                    setEditingTitle(true);
                  }}
                  data-testid="text-article-title"
                >
                  {article.title}
                </h1>
              )}

              {article.shortAnswer && (
                <div className="bg-[#FAF8F5] border-l-2 border-[#B8965A] p-6 mb-10" data-testid="section-short-answer">
                  <div className="flex items-start gap-3">
                    <Lightbulb size={18} className="text-[#B8965A] mt-0.5 shrink-0" />
                    <div>
                      <h3 className="text-[11px] font-semibold text-[#B8965A] uppercase tracking-[0.15em] mb-2">Kort svar</h3>
                      <p className="text-stone-700 leading-relaxed text-[15px]">{article.shortAnswer}</p>
                    </div>
                  </div>
                </div>
              )}

              {article.excerpt !== null && (
                editingExcerpt ? (
                  <textarea
                    value={excerptValue}
                    onChange={(e) => setExcerptValue(e.target.value)}
                    onBlur={() => setEditingExcerpt(false)}
                    autoFocus
                    rows={3}
                    className="w-full text-xl text-stone-600 leading-relaxed font-serif italic border-b-2 border-[#D4AF37] outline-none pb-1 mb-10 bg-transparent resize-none"
                    data-testid="input-excerpt"
                  />
                ) : (
                  <p
                    className="text-xl text-stone-600 leading-relaxed mb-10 font-serif italic cursor-pointer hover:bg-stone-50/50 px-1 -mx-1 transition-colors"
                    onClick={() => {
                      setExcerptValue(article.excerpt || "");
                      setEditingExcerpt(true);
                    }}
                    data-testid="text-article-excerpt"
                  >
                    {article.excerpt}
                  </p>
                )
              )}

              <div>
                {sections.map((section) => {
                  const existingComments = comments.filter((c) => c.sectionIndex === section.index);
                  const isOpen = openCommentSections.has(section.index);
                  const isHovered = hoveredSection === section.index;

                  return (
                    <div
                      key={section.index}
                      className="relative group"
                      onMouseEnter={() => setHoveredSection(section.index)}
                      onMouseLeave={() => setHoveredSection(null)}
                      data-testid={`section-${section.index}`}
                    >
                      <div className="flex gap-3">
                        <div
                          className={`${ARTICLE_PROSE_CLASSES} flex-1 min-w-0`}
                          dangerouslySetInnerHTML={{ __html: sanitizeHtml(processWidgets(section.htmlContent)) }}
                        />

                        <div className="w-8 flex-shrink-0 pt-2">
                          <button
                            onClick={() => toggleCommentSection(section.index)}
                            className={`relative p-1.5 transition-all ${
                              isOpen || existingComments.length > 0
                                ? "text-[#D4AF37] bg-stone-50 border border-[#D4AF37]/20"
                                : isHovered
                                  ? "text-stone-400 hover:text-[#D4AF37] hover:bg-stone-50 border border-transparent hover:border-[#D4AF37]/20"
                                  : "text-transparent border border-transparent"
                            }`}
                            data-testid={`button-comment-${section.index}`}
                          >
                            <MessageSquare size={14} />
                            {existingComments.length > 0 && (
                              <span className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-[#D4AF37] text-[#1C1C1C] text-[9px] flex items-center justify-center font-medium">
                                {existingComments.length}
                              </span>
                            )}
                          </button>
                        </div>
                      </div>

                      {existingComments.length > 0 && (
                        <div className="mt-3 mr-11 space-y-2">
                          {existingComments.map((c) => (
                            <div
                              key={c.id}
                              className="bg-stone-50 border border-stone-200 px-4 py-3 text-sm"
                              data-testid={`existing-comment-${c.id}`}
                            >
                              <p className="text-stone-700">{c.comment}</p>
                              <div className="flex items-center gap-3 mt-2 text-[11px] text-stone-500">
                                <span>{formatDateShort(c.createdAt)}</span>
                                {c.actionTaken && (
                                  <span className="text-[#D4AF37] font-medium">✓ {c.actionTaken}</span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {isOpen && (
                        <div className="mt-3 mr-11" data-testid={`comment-input-${section.index}`}>
                          <textarea
                            value={sectionComments[section.index] || ""}
                            onChange={(e) =>
                              setSectionComments((prev) => ({
                                ...prev,
                                [section.index]: e.target.value,
                              }))
                            }
                            placeholder="Skriv tilbakemelding for denne seksjonen..."
                            rows={3}
                            className="w-full border border-stone-200 px-3 py-2 text-sm outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/20 resize-none"
                            data-testid={`textarea-comment-${section.index}`}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {article.definitions && article.definitions.length > 0 && (
                <section className="mt-16 pt-10 border-t border-stone-200" data-testid="section-definitions">
                  <h2 className="text-2xl font-serif text-stone-900 mb-6 flex items-center gap-3">
                    <BookOpen size={20} className="text-[#B8965A]" /> Definisjoner
                  </h2>
                  <div className="space-y-4">
                    {article.definitions.map((def: { term: string; definition: string }, i: number) => (
                      <div key={i} className="border-b border-stone-100 pb-4 last:border-0">
                        <dt className="font-semibold text-stone-900 mb-1 text-[15px]">{def.term}</dt>
                        <dd className="text-stone-500 text-sm leading-relaxed">{def.definition}</dd>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {article.faqSchema && article.faqSchema.length > 0 && (
                <section className="mt-16 pt-10 border-t border-stone-200" data-testid="section-faq">
                  <h2 className="text-2xl font-serif text-stone-900 mb-6 flex items-center gap-3">
                    <MessageSquare size={20} className="text-[#B8965A]" /> {"Vanlige spørsmål"}
                  </h2>
                  <div className="space-y-0">
                    {article.faqSchema.map((faq: { question: string; answer: string }, i: number) => (
                      <details key={i} className="group border-b border-stone-100 last:border-0">
                        <summary className="cursor-pointer py-5 text-stone-900 font-medium text-[15px] flex items-center justify-between hover:text-[#B8965A] transition-colors">
                          {faq.question}
                          <ChevronRight size={15} className="text-stone-400 transition-transform group-open:rotate-90 shrink-0 ml-4" />
                        </summary>
                        <div className="pb-5 text-stone-600 text-sm leading-relaxed">{faq.answer}</div>
                      </details>
                    ))}
                  </div>
                </section>
              )}

              {article.citations && article.citations.length > 0 && (
                <section className="mt-16 pt-10 border-t border-stone-200" data-testid="section-citations">
                  <h2 className="text-2xl font-serif text-stone-900 mb-6 flex items-center gap-3">
                    <Quote size={20} className="text-[#B8965A]" /> Kilder og referanser
                  </h2>
                  <ol className="space-y-3 list-decimal list-inside">
                    {article.citations.map((cite: { title: string; url: string; publisher: string }, i: number) => (
                      <li key={i} className="text-stone-500 text-sm leading-relaxed">
                        <a href={cite.url} target="_blank" rel="noopener noreferrer" className="text-[#B8965A] hover:underline">
                          {cite.title}
                        </a>
                        {cite.publisher && <span className="text-stone-400"> — {cite.publisher}</span>}
                      </li>
                    ))}
                  </ol>
                </section>
              )}

            </div>
          </div>
        </div>

        {/* Right Column: Sidebar */}
        <div className="lg:col-span-3 space-y-4">
          {/* Score Overview */}
          <div className="bg-white border border-stone-200 p-6" data-testid="panel-score-overview">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-stone-900">Innholdsanalyse</h3>
              <button
                onClick={handleRescore}
                disabled={isScoring}
                className="text-[11px] text-[#D4AF37] hover:text-[#b8962e] flex items-center gap-1 disabled:opacity-50"
                data-testid="button-rescore"
              >
                <RefreshCw size={11} className={isScoring ? 'animate-spin' : ''} />
                {isScoring ? 'Scorer...' : 'Oppdater'}
              </button>
            </div>

            <div className="flex justify-around mb-4">
              <ScoreCircleSmall
                score={article.seoScore ?? 0}
                label="SEO"
                color={getScoreColor(article.seoScore ?? 0)}
              />
              <ScoreCircleSmall
                score={article.llmScore ?? 0}
                label="LLM/GEO"
                color={getScoreColor(article.llmScore ?? 0)}
              />
              <ScoreCircleSmall
                score={Math.min(100, Math.max(0, 100 - Math.abs((article.readabilityScore ?? 35) - 35) * 2))}
                label="Lesbarhet"
                color={getScoreColor(Math.min(100, Math.max(0, 100 - Math.abs((article.readabilityScore ?? 35) - 35) * 2)))}
              />
            </div>

            {article.readabilityScore != null && (
              <div className="text-center text-[10px] text-stone-400 mb-3">
                LIX: {article.readabilityScore} ({getLIXGrade(article.readabilityScore)})
              </div>
            )}

            <div className="space-y-1">
              <button
                onClick={() => setScoreExpanded(scoreExpanded === 'seo' ? null : 'seo')}
                className="w-full flex items-center justify-between py-1.5 text-xs text-stone-600 hover:text-stone-900"
                data-testid="button-expand-seo"
              >
                <span className="flex items-center gap-1.5"><BarChart3 size={12} /> SEO-detaljer</span>
                <ChevronDown size={12} className={`transition-transform ${scoreExpanded === 'seo' ? 'rotate-180' : ''}`} />
              </button>
              <AnimatePresence>
                {scoreExpanded === 'seo' && article.seoDetails && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-1.5 py-2" data-testid="panel-seo-details">
                      {article.seoDetails.map((d, i) => (
                        <ScoreBar key={i} label={d.name} score={d.score} max={d.maxScore} status={d.status} />
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                onClick={() => setScoreExpanded(scoreExpanded === 'llm' ? null : 'llm')}
                className="w-full flex items-center justify-between py-1.5 text-xs text-stone-600 hover:text-stone-900"
                data-testid="button-expand-llm"
              >
                <span className="flex items-center gap-1.5"><Bot size={12} /> LLM/GEO-detaljer</span>
                <ChevronDown size={12} className={`transition-transform ${scoreExpanded === 'llm' ? 'rotate-180' : ''}`} />
              </button>
              <AnimatePresence>
                {scoreExpanded === 'llm' && article.llmDetails && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-1.5 py-2" data-testid="panel-llm-details">
                      {article.llmDetails.map((d, i) => (
                        <ScoreBar key={i} label={d.name} score={d.score} max={d.maxScore} status={d.status} />
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Improvement Suggestions from Score */}
          {(() => {
            const allDetails = [
              ...(article.seoDetails || []).map(d => ({ ...d, source: 'SEO' })),
              ...(article.llmDetails || []).map(d => ({ ...d, source: 'LLM' })),
            ];
            const issues = allDetails.filter(d => d.suggestion && d.status !== 'good');
            if (issues.length === 0) return null;
            return (
              <div className="bg-white border border-stone-200 p-6" data-testid="panel-score-suggestions">
                <h3 className="text-sm font-semibold text-stone-900 mb-3 flex items-center gap-2">
                  <AlertTriangle size={14} className="text-stone-400" />
                  {t("contentReviewPage.forbedringsomraader", { count: issues.length })}
                </h3>
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {issues
                    .sort((a, b) => (a.score / a.maxScore) - (b.score / b.maxScore))
                    .map((issue, i) => (
                    <div key={i} className="border-l-2 pl-3 py-1.5"
                      style={{ borderColor: issue.status === 'bad' ? '#ef4444' : '#eab308' }}
                      data-testid={`suggestion-${i}`}
                    >
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className={`text-[9px] px-1.5 py-0.5 font-medium ${
                          issue.source === 'SEO' ? 'bg-stone-100 text-stone-600' : 'bg-[#D4AF37]/10 text-[#9a7d24]'
                        }`}>{issue.source}</span>
                        <span className="text-[11px] font-medium text-stone-700">{issue.name}</span>
                        <span className="text-[10px] text-stone-400 ml-auto">{issue.score}/{issue.maxScore}</span>
                      </div>
                      <p className="text-[11px] text-stone-500 leading-snug">{issue.suggestion}</p>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* AI Suggestions */}
          <div className="bg-white border border-stone-200 p-6" data-testid="panel-ai-suggestions">
            <h3 className="text-sm font-semibold text-stone-900 mb-3 flex items-center gap-2">
              <Sparkles size={14} className="text-[#D4AF37]" />
              AI-forbedringsforslag
            </h3>

            {(!aiSuggestions || aiSuggestions.length === 0) && (
              <button
                onClick={handleFetchAISuggestions}
                disabled={isLoadingSuggestions}
                className="w-full flex items-center justify-center gap-2 border border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37]/5 px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50"
                data-testid="button-fetch-ai-suggestions"
              >
                {isLoadingSuggestions ? (
                  <><RefreshCw size={14} className="animate-spin" /> Analyserer...</>
                ) : (
                  <><Sparkles size={14} /> {aiSuggestions?.length === 0 ? "Prøv igjen" : 'Hent AI-analyse'}</>
                )}
              </button>
            )}
            {aiSuggestions?.length === 0 && !isLoadingSuggestions && (
              <p className="text-[11px] text-stone-400 text-center mt-2" data-testid="text-no-suggestions">
                Ingen konkrete forbedringsforslag funnet.
              </p>
            )}

            {aiSummary && (
              <p className="text-[11px] text-stone-500 mb-3 italic leading-snug" data-testid="text-ai-summary">{aiSummary}</p>
            )}

            {aiSuggestions && aiSuggestions.length > 0 && (
              <div className="space-y-2 max-h-72 overflow-y-auto" data-testid="list-ai-suggestions">
                {aiSuggestions.map((s, i) => (
                  <div key={i} className="border border-stone-100 p-3" data-testid={`ai-suggestion-${i}`}>
                    <div className="flex items-center gap-1.5 mb-1">
                      <span className={`text-[9px] px-1.5 py-0.5 font-medium ${
                        s.category === 'SEO' ? 'bg-stone-100 text-stone-600'
                          : s.category === 'LLM' ? 'bg-[#D4AF37]/10 text-[#9a7d24]'
                          : 'bg-stone-50 text-stone-500'
                      }`}>{s.category}</span>
                      <span className={`text-[9px] px-1.5 py-0.5 font-medium ${
                        s.priority === "Høy" ? 'bg-stone-50 text-stone-500'
                          : s.priority === 'Medium' ? 'bg-stone-50 text-stone-500'
                          : 'bg-stone-50 text-stone-500'
                      }`}>{s.priority}</span>
                    </div>
                    <p className="text-[12px] font-medium text-stone-800 mb-0.5">{s.title}</p>
                    <p className="text-[11px] text-stone-500 leading-snug">{s.description}</p>
                    {s.expectedImpact && (
                      <p className="text-[10px] text-[#9a7d24] mt-1 flex items-center gap-1">
                        <TrendingUp size={10} /> {s.expectedImpact}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {aiSuggestions && aiSuggestions.length > 0 && (
              <button
                onClick={handleAutoImprove}
                disabled={isAutoImproving}
                className="w-full mt-3 flex items-center justify-center gap-2 bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50"
                data-testid="button-auto-improve"
              >
                {isAutoImproving ? (
                  <><RefreshCw size={14} className="animate-spin" /> Forbedrer innhold...</>
                ) : (
                  <><Zap size={14} /> Auto-forbedre artikkel</>
                )}
              </button>
            )}
          </div>

          {/* Bilde-AI 2.0 per-artikkel overstyring */}
          {imageVariantsData && (
            <div className="bg-white border border-stone-200 p-6" data-testid="panel-visual-engine-override">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                  <Sparkles size={14} className="text-[#D4AF37]" />
                  Bilde-AI 2.0 for denne artikkelen
                </h3>
                {imageVariantsData.engineEnabled && imageVariantsData.articleOverride === true && (
                  <span
                    className="text-[9px] font-bold uppercase tracking-wider text-[#1C1C1C] bg-[#D4AF37] px-1.5 py-0.5"
                    data-testid="badge-visual-engine-variants"
                    title="Bilde-AI 2.0 er aktivert per artikkel (pilot)"
                  >
                    Pilot · {imageVariantsData.engineVariants ?? 3} varianter
                  </span>
                )}
              </div>
              <p className="text-[11px] text-stone-500 mb-3">
                Overstyrer den globale pipeline-bryteren kun for denne artikkelen. Bruk for å pilotere Bilde-AI 2.0 trygt før utrulling til alt innhold.
              </p>
              <div className="flex flex-wrap gap-2 mb-3">
                {[
                  { label: "Følg global", value: null as boolean | null, testid: "button-override-global" },
                  { label: "Tving på", value: true, testid: "button-override-on" },
                  { label: "Tving av", value: false, testid: "button-override-off" },
                ].map((opt) => {
                  const active = (imageVariantsData.articleOverride ?? null) === opt.value;
                  return (
                    <button
                      key={opt.label}
                      onClick={() =>
                        overrideMutation.mutate({
                          override: opt.value,
                          variants: opt.value === true ? imageVariantsData.articleVariantsOverride ?? null : null,
                        })
                      }
                      disabled={overrideMutation.isPending}
                      className={`px-3 py-1.5 text-[11px] font-medium border transition-colors disabled:opacity-50 ${
                        active
                          ? "bg-[#D4AF37] border-[#D4AF37] text-[#1C1C1C]"
                          : "bg-white border-stone-200 text-stone-600 hover:border-[#D4AF37]/60"
                      }`}
                      data-testid={opt.testid}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {imageVariantsData.articleOverride === true && (
                <div className="flex items-center gap-2" data-testid="row-variants-override">
                  <label className="text-[11px] text-stone-500">Antall varianter:</label>
                  <select
                    value={imageVariantsData.articleVariantsOverride ?? ""}
                    onChange={(e) =>
                      overrideMutation.mutate({
                        override: true,
                        variants: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                    disabled={overrideMutation.isPending}
                    className="text-[11px] border border-stone-200 px-2 py-1 bg-white"
                    data-testid="select-variants-override"
                  >
                    <option value="">Følg global</option>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Bilder (Visual Engine V2) */}
          {imageVariantsData && imageVariantsData.sections.length > 0 && (
            <div className="bg-white border border-stone-200 p-6" data-testid="panel-image-variants">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                  <ImageIcon size={14} className="text-[#D4AF37]" />
                  Bilder
                  <span className="text-[10px] font-normal text-stone-400 uppercase tracking-wider">Bilde-AI 2.0</span>
                </h3>
                <button
                  onClick={() => regenerateImagesV2Mutation.mutate()}
                  disabled={regenerateImagesV2Mutation.isPending}
                  className="text-[11px] text-[#D4AF37] hover:text-[#b8962e] flex items-center gap-1 disabled:opacity-50"
                  data-testid="button-regenerate-all-images"
                >
                  <RefreshCw size={11} className={regenerateImagesV2Mutation.isPending ? 'animate-spin' : ''} />
                  {regenerateImagesV2Mutation.isPending ? 'Regenererer...' : 'Regenerer alle'}
                </button>
              </div>

              <div className="space-y-4 max-h-[600px] overflow-y-auto">
                {imageVariantsData.sections.map((section) => {
                  const selected = section.variants.find(v => v.isSelected) || section.variants[0];
                  const isHero = section.variants.some(v => v.imageType === 'featured') || section.sectionIndex === -1;
                  const similarityThreshold = imageVariantsData.similarityThreshold ?? 0.85;
                  return (
                    <div
                      key={section.sectionIndex}
                      className={`border p-3 ${isHero ? 'border-[#D4AF37]/60 bg-[#D4AF37]/5' : 'border-stone-100'}`}
                      data-testid={`section-variants-${section.sectionIndex}`}
                    >
                      <p className="text-[11px] font-semibold text-stone-700 mb-2 truncate flex items-center gap-1.5" title={section.sectionHeading || ''}>
                        {isHero ? (
                          <>
                            <span className="text-[9px] font-bold uppercase tracking-wider text-[#D4AF37] bg-white px-1.5 py-0.5 border border-[#D4AF37]/40">Hovedbilde</span>
                            <span className="truncate">{section.sectionHeading || article.title}</span>
                          </>
                        ) : (
                          <>Seksjon {section.sectionIndex + 1}: {section.sectionHeading || 'Uten overskrift'}</>
                        )}
                      </p>
                      <div className="grid grid-cols-3 gap-2">
                        {section.variants.map((variant) => (
                          <button
                            key={variant.id}
                            onClick={() => !variant.isSelected && selectVariantMutation.mutate(variant.id)}
                            disabled={selectVariantMutation.isPending}
                            className={`relative group block border-2 transition-all ${
                              variant.isSelected
                                ? 'border-[#D4AF37] ring-2 ring-[#D4AF37]/30'
                                : 'border-stone-200 hover:border-[#D4AF37]/60'
                            } disabled:opacity-50`}
                            data-testid={`button-variant-${variant.id}`}
                            title={variant.criticReason || ''}
                          >
                            <img
                              src={variant.imageUrl}
                              alt={variant.altText || ''}
                              className="w-full aspect-square object-cover"
                              loading="lazy"
                              data-testid={`img-variant-${variant.id}`}
                            />
                            {variant.isSelected && (
                              <div className="absolute top-1 left-1 bg-[#D4AF37] text-[#1C1C1C] px-1.5 py-0.5 text-[9px] font-bold flex items-center gap-0.5">
                                <Star size={8} fill="currentColor" /> VALGT
                              </div>
                            )}
                            {variant.qualityScore !== null && (
                              <div className="absolute bottom-1 right-1 bg-black/70 text-white px-1.5 py-0.5 text-[9px] font-medium" data-testid={`score-variant-${variant.id}`}>
                                {variant.qualityScore}
                              </div>
                            )}
                            {variant.similarityWarning !== null && variant.similarityWarning > similarityThreshold && (
                              <div className="absolute top-1 right-1 bg-amber-500 text-white px-1 py-0.5 text-[9px] font-medium flex items-center gap-0.5" title={`Cosine-similaritet: ${variant.similarityWarning.toFixed(2)} (terskel ${similarityThreshold.toFixed(2)})`} data-testid={`badge-similarity-warning-${variant.id}`}>
                                <AlertTriangle size={8} />
                                {variant.similarityWarning.toFixed(2)}
                              </div>
                            )}
                          </button>
                        ))}
                      </div>
                      {section.variants.some(v => v.similarityWarning !== null && v.similarityWarning > similarityThreshold) && (
                        <div className="mt-2 border border-amber-200 bg-amber-50/50 px-2 py-1.5 space-y-1" data-testid={`similarity-warning-panel-${section.sectionIndex}`}>
                          {section.variants
                            .filter(v => v.similarityWarning !== null && v.similarityWarning > similarityThreshold)
                            .map(v => (
                              <div key={v.id} className="flex items-center justify-between gap-2 text-[10px]">
                                <span className="text-amber-800 flex items-center gap-1">
                                  <AlertTriangle size={9} />
                                  Variant ligner tidligere bilde ({v.similarityWarning!.toFixed(2)})
                                </span>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => dismissWarningMutation.mutate(v.id)}
                                    disabled={dismissWarningMutation.isPending}
                                    className="px-1.5 py-0.5 bg-white border border-amber-300 text-amber-700 hover:bg-amber-100 disabled:opacity-50 flex items-center gap-0.5"
                                    data-testid={`button-approve-similarity-${v.id}`}
                                    title="Behold varianten"
                                  >
                                    <Check size={9} /> Godkjenn
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => rejectVariantMutation.mutate(v.id)}
                                    disabled={rejectVariantMutation.isPending || v.isSelected}
                                    className="px-1.5 py-0.5 bg-white border border-stone-300 text-stone-600 hover:bg-stone-100 disabled:opacity-30 flex items-center gap-0.5"
                                    data-testid={`button-reject-similarity-${v.id}`}
                                    title={v.isSelected ? "Velg en annen variant først" : "Forkast varianten"}
                                  >
                                    <X size={9} /> Forkast
                                  </button>
                                </div>
                              </div>
                            ))}
                        </div>
                      )}
                      {selected?.criticReason && (
                        <p className="text-[10px] text-stone-500 mt-2 italic leading-snug" data-testid={`critic-reason-${section.sectionIndex}`}>
                          "{selected.criticReason}"
                        </p>
                      )}
                      {selected && (
                        <div className="flex gap-3 mt-1.5 text-[9px] text-stone-400">
                          {selected.relevanceScore !== null && <span>Relevans: {selected.relevanceScore}</span>}
                          {selected.brandFitScore !== null && <span>Brand: {selected.brandFitScore}</span>}
                          {selected.authenticityScore !== null && <span>Autentisk: {selected.authenticityScore}</span>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {imageVariantsData && imageVariantsData.sections.length === 0 && imageVariantsData.engineEnabled && (
            <div className="bg-white border border-stone-200 p-6" data-testid="panel-image-variants-empty">
              <h3 className="text-sm font-semibold text-stone-900 mb-3 flex items-center gap-2">
                <ImageIcon size={14} className="text-[#D4AF37]" />
                Bilder
                <span className="text-[10px] font-normal text-stone-400 uppercase tracking-wider">Bilde-AI 2.0</span>
              </h3>
              <p className="text-[11px] text-stone-500 mb-3">{"Ingen bildevarianter generert ennå."}</p>
              <button
                onClick={() => regenerateImagesV2Mutation.mutate()}
                disabled={regenerateImagesV2Mutation.isPending}
                className="w-full flex items-center justify-center gap-2 border border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37]/5 px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50"
                data-testid="button-generate-images-v2"
              >
                <RefreshCw size={14} className={regenerateImagesV2Mutation.isPending ? 'animate-spin' : ''} />
                {regenerateImagesV2Mutation.isPending ? 'Genererer...' : 'Generer bilder med Bilde-AI 2.0'}
              </button>
            </div>
          )}

          {/* Metadata */}
          <div className="bg-white border border-stone-200 p-6" data-testid="panel-metadata">
            <h3 className="text-sm font-semibold text-stone-900 mb-4">Metadata</h3>
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-stone-500">Status</span>
                <span className={`px-2 py-0.5 rounded text-xs font-medium ${getStatusBadgeClass(article.reviewStatus || article.status)}`} data-testid="badge-review-status">
                  {article.reviewStatus || article.status}
                </span>
              </div>
              {article.searchPhrase && (
                <div className="flex items-start justify-between gap-2">
                  <span className="text-stone-500 flex items-center gap-1"><Search size={12} /> {"Søkefrase"}</span>
                  <span className="text-stone-700 text-right text-xs" data-testid="text-search-phrase">{article.searchPhrase}</span>
                </div>
              )}
              {article.scheduledAt && (
                <div className="flex items-center justify-between">
                  <span className="text-stone-500 flex items-center gap-1"><Calendar size={12} /> Planlagt</span>
                  <span className="text-stone-700 text-xs" data-testid="text-scheduled">{formatDateShort(article.scheduledAt)}</span>
                </div>
              )}
              {article.metaTitle && (
                <div>
                  <span className="text-stone-500 text-xs block mb-1">Meta-tittel</span>
                  <p className="text-stone-700 text-xs bg-stone-50 rounded p-2" data-testid="text-meta-title">{article.metaTitle}</p>
                </div>
              )}
              {article.metaDescription && (
                <div>
                  <span className="text-stone-500 text-xs block mb-1">Meta-beskrivelse</span>
                  <p className="text-stone-700 text-xs bg-stone-50 rounded p-2" data-testid="text-meta-description">{article.metaDescription}</p>
                </div>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="bg-white border border-stone-200 p-6" data-testid="panel-actions">
            <h3 className="text-sm font-semibold text-stone-900 mb-4">Handlinger</h3>
            <div className="space-y-2">
              <button
                onClick={() => approveMutation.mutate()}
                disabled={approveMutation.isPending}
                className="w-full flex items-center justify-center gap-2 bg-[#C4A030] text-white hover:bg-stone-700 px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50"
                data-testid="button-approve"
              >
                <Check size={16} />
                {approveMutation.isPending ? "Godkjenner..." : "Godkjenn"}
              </button>

              <button
                onClick={handleSendFeedback}
                disabled={!hasComments || feedbackMutation.isPending}
                className="w-full flex items-center justify-center gap-2 bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50"
                data-testid="button-send-feedback"
              >
                <Send size={16} />
                {feedbackMutation.isPending ? "Sender..." : "Send tilbakemelding"}
              </button>

              <button
                onClick={() => rejectMutation.mutate()}
                disabled={rejectMutation.isPending}
                className="w-full flex items-center justify-center gap-2 bg-stone-500 text-white hover:bg-stone-600 px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50"
                data-testid="button-reject"
              >
                <X size={16} />
                {rejectMutation.isPending ? "Avviser..." : "Avvis"}
              </button>

              <div className="pt-2 border-t border-stone-100">
                <button
                  onClick={() => magicLinkMutation.mutate()}
                  disabled={magicLinkMutation.isPending}
                  className="w-full flex items-center justify-center gap-2 border border-stone-200 text-stone-700 hover:bg-stone-50 px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50"
                  data-testid="button-magic-link"
                >
                  <Link2 size={16} />
                  {magicLinkMutation.isPending ? "Genererer..." : "Generer magic link"}
                </button>

                {magicLink && (
                  <div className="mt-2 flex items-center gap-1" data-testid="panel-magic-link">
                    <input
                      type="text"
                      value={magicLink}
                      readOnly
                      className="flex-1 text-xs border border-stone-200 px-3 py-2 bg-stone-50 text-stone-600"
                      data-testid="input-magic-link"
                    />
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(magicLink);
                        toast({ title: "Lenke kopiert!" });
                      }}
                      className="p-2 text-stone-500 hover:text-stone-600"
                      data-testid="button-copy-link"
                    >
                      <Copy size={14} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Review History */}
          {comments.length > 0 && (
            <div className="bg-white border border-stone-200 p-6" data-testid="panel-review-history">
              <h3 className="text-sm font-semibold text-stone-900 mb-4 flex items-center gap-2">
                <Clock size={14} />
                Tilbakemeldingshistorikk
              </h3>
              <div className="space-y-3 max-h-80 overflow-y-auto">
                {comments.map((c) => {
                  const section = sections.find((s) => s.index === c.sectionIndex);
                  return (
                    <div key={c.id} className="border-l-2 border-stone-300 pl-3 py-1" data-testid={`history-comment-${c.id}`}>
                      {section && (
                        <p className="text-[10px] text-stone-500 mb-1 truncate">
                          Seksjon {c.sectionIndex + 1}: {section.preview.slice(0, 60)}...
                        </p>
                      )}
                      <p className="text-sm text-stone-700">{c.comment}</p>
                      <div className="flex items-center gap-2 mt-1 text-[10px] text-stone-500">
                        <span>{formatDateShort(c.createdAt)}</span>
                        {c.actionTaken && (
                          <span className="text-[#D4AF37]">✓ {c.actionTaken}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
