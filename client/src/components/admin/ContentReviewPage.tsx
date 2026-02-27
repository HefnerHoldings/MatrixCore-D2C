import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest, formatDateShort, getStatusBadgeClass } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { motion } from "framer-motion";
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
} from "lucide-react";

interface ContentReviewPageProps {
  articleId: string;
  onBack?: () => void;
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
    searchPhrase: string | null;
    scheduledAt: string | null;
    categoryId: string | null;
    featuredImageUrl: string | null;
    featuredImageAlt: string | null;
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

export function ContentReviewPage({ articleId, onBack }: ContentReviewPageProps) {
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

  const { data: reviewData, isLoading } = useQuery<ReviewData>({
    queryKey: ["review", articleId],
    queryFn: () => apiRequest<ReviewData>(`/api/admin/review/${articleId}`),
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

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-48 bg-stone-200 animate-pulse rounded" />
        <div className="grid lg:grid-cols-10 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="h-64 bg-stone-100 animate-pulse rounded-xl" />
            <div className="h-12 bg-stone-100 animate-pulse rounded" />
            <div className="h-32 bg-stone-100 animate-pulse rounded" />
          </div>
          <div className="lg:col-span-3 space-y-4">
            <div className="h-40 bg-stone-100 animate-pulse rounded-xl" />
            <div className="h-48 bg-stone-100 animate-pulse rounded-xl" />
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
            Gå tilbake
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
            Tilbake
          </button>
        )}
        <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="text-review-heading">
          Innholdsgjennomgang
        </h2>
      </div>

      <div className="grid lg:grid-cols-10 gap-6">
        {/* Left Column: Article Preview */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white rounded-xl shadow-sm p-6" data-testid="panel-article-preview">
            {article.featuredImageUrl && (
              <img
                src={article.featuredImageUrl}
                alt={article.featuredImageAlt || article.title}
                className="w-full rounded-lg mb-6 object-cover max-h-80"
                data-testid="img-featured"
              />
            )}

            {editingTitle ? (
              <input
                type="text"
                value={titleValue}
                onChange={(e) => setTitleValue(e.target.value)}
                onBlur={() => setEditingTitle(false)}
                onKeyDown={(e) => e.key === "Enter" && setEditingTitle(false)}
                autoFocus
                className="w-full text-3xl font-serif text-[#1C1C1C] border-b-2 border-[#D4AF37] outline-none pb-1 mb-4 bg-transparent"
                data-testid="input-title"
              />
            ) : (
              <h1
                className="text-3xl font-serif text-[#1C1C1C] mb-4 cursor-pointer hover:bg-amber-50/50 rounded px-1 -mx-1 transition-colors"
                onClick={() => {
                  setTitleValue(article.title);
                  setEditingTitle(true);
                }}
                data-testid="text-article-title"
              >
                {article.title}
              </h1>
            )}

            {article.excerpt !== null && (
              editingExcerpt ? (
                <textarea
                  value={excerptValue}
                  onChange={(e) => setExcerptValue(e.target.value)}
                  onBlur={() => setEditingExcerpt(false)}
                  autoFocus
                  rows={3}
                  className="w-full text-lg text-stone-600 border-b-2 border-[#D4AF37] outline-none pb-1 mb-6 bg-transparent resize-none"
                  data-testid="input-excerpt"
                />
              ) : (
                <p
                  className="text-lg text-stone-600 mb-6 cursor-pointer hover:bg-amber-50/50 rounded px-1 -mx-1 transition-colors"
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

            <div className="divide-y divide-stone-100">
              {sections.map((section) => {
                const existingComments = comments.filter((c) => c.sectionIndex === section.index);
                const isOpen = openCommentSections.has(section.index);
                const isHovered = hoveredSection === section.index;

                return (
                  <div
                    key={section.index}
                    className="relative group py-4"
                    onMouseEnter={() => setHoveredSection(section.index)}
                    onMouseLeave={() => setHoveredSection(null)}
                    data-testid={`section-${section.index}`}
                  >
                    <div className="absolute -left-10 top-4 w-8 flex justify-center">
                      {(isHovered || isOpen || existingComments.length > 0) && (
                        <button
                          onClick={() => toggleCommentSection(section.index)}
                          className={`p-1 rounded transition-all ${
                            isOpen || existingComments.length > 0
                              ? "text-[#D4AF37] bg-amber-50"
                              : "text-stone-500 hover:text-[#D4AF37] hover:bg-amber-50"
                          }`}
                          data-testid={`button-comment-${section.index}`}
                        >
                          <MessageSquare size={16} />
                          {existingComments.length > 0 && (
                            <span className="absolute -top-1 -right-1 w-4 h-4 bg-[#D4AF37] text-[#1C1C1C] text-[9px] rounded-full flex items-center justify-center">
                              {existingComments.length}
                            </span>
                          )}
                        </button>
                      )}
                    </div>

                    <div
                      className="prose prose-stone max-w-none"
                      dangerouslySetInnerHTML={{ __html: section.htmlContent }}
                    />

                    {existingComments.length > 0 && (
                      <div className="mt-3 space-y-2">
                        {existingComments.map((c) => (
                          <div
                            key={c.id}
                            className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-sm"
                            data-testid={`existing-comment-${c.id}`}
                          >
                            <p className="text-stone-700">{c.comment}</p>
                            <div className="flex items-center gap-3 mt-2 text-[11px] text-stone-500">
                              <span>{formatDateShort(c.createdAt)}</span>
                              {c.actionTaken && (
                                <span className="text-green-600 font-medium">✓ {c.actionTaken}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {isOpen && (
                      <div className="mt-3" data-testid={`comment-input-${section.index}`}>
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
                          className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/20 resize-none"
                          data-testid={`textarea-comment-${section.index}`}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: Sidebar */}
        <div className="lg:col-span-3 space-y-4">
          {/* Quality Score */}
          <div className="bg-white rounded-xl shadow-sm p-6" data-testid="panel-quality-score">
            <h3 className="text-sm font-semibold text-stone-900 mb-4">Kvalitetsscore</h3>
            <div className="flex justify-center relative">
              <QualityScoreCircle score={article.aiQualityScore} />
            </div>
            <p className="text-center text-[11px] text-stone-500 mt-3">
              AI-generert kvalitetsvurdering
            </p>
          </div>

          {/* Metadata */}
          <div className="bg-white rounded-xl shadow-sm p-6" data-testid="panel-metadata">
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
                  <span className="text-stone-500 flex items-center gap-1"><Search size={12} /> Søkefrase</span>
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
          <div className="bg-white rounded-xl shadow-sm p-6" data-testid="panel-actions">
            <h3 className="text-sm font-semibold text-stone-900 mb-4">Handlinger</h3>
            <div className="space-y-2">
              <button
                onClick={() => approveMutation.mutate()}
                disabled={approveMutation.isPending}
                className="w-full flex items-center justify-center gap-2 bg-green-600 text-white hover:bg-green-700 rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50"
                data-testid="button-approve"
              >
                <Check size={16} />
                {approveMutation.isPending ? "Godkjenner..." : "Godkjenn"}
              </button>

              <button
                onClick={handleSendFeedback}
                disabled={!hasComments || feedbackMutation.isPending}
                className="w-full flex items-center justify-center gap-2 bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50"
                data-testid="button-send-feedback"
              >
                <Send size={16} />
                {feedbackMutation.isPending ? "Sender..." : "Send tilbakemelding"}
              </button>

              <button
                onClick={() => rejectMutation.mutate()}
                disabled={rejectMutation.isPending}
                className="w-full flex items-center justify-center gap-2 bg-red-500 text-white hover:bg-red-600 rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50"
                data-testid="button-reject"
              >
                <X size={16} />
                {rejectMutation.isPending ? "Avviser..." : "Avvis"}
              </button>

              <div className="pt-2 border-t border-stone-100">
                <button
                  onClick={() => magicLinkMutation.mutate()}
                  disabled={magicLinkMutation.isPending}
                  className="w-full flex items-center justify-center gap-2 border border-stone-200 text-stone-700 hover:bg-stone-50 rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50"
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
                      className="flex-1 text-xs border border-stone-200 rounded-lg px-3 py-2 bg-stone-50 text-stone-600"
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
            <div className="bg-white rounded-xl shadow-sm p-6" data-testid="panel-review-history">
              <h3 className="text-sm font-semibold text-stone-900 mb-4 flex items-center gap-2">
                <Clock size={14} />
                Tilbakemeldingshistorikk
              </h3>
              <div className="space-y-3 max-h-80 overflow-y-auto">
                {comments.map((c) => {
                  const section = sections.find((s) => s.index === c.sectionIndex);
                  return (
                    <div key={c.id} className="border-l-2 border-amber-300 pl-3 py-1" data-testid={`history-comment-${c.id}`}>
                      {section && (
                        <p className="text-[10px] text-stone-500 mb-1 truncate">
                          Seksjon {c.sectionIndex + 1}: {section.preview.slice(0, 60)}...
                        </p>
                      )}
                      <p className="text-sm text-stone-700">{c.comment}</p>
                      <div className="flex items-center gap-2 mt-1 text-[10px] text-stone-500">
                        <span>{formatDateShort(c.createdAt)}</span>
                        {c.actionTaken && (
                          <span className="text-green-600">✓ {c.actionTaken}</span>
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
