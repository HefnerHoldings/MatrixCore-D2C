import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  FileText,
  CalendarDays,
  FileCode,
  Sparkles,
  CheckCircle,
  Trash2,
  Edit,
  Eye,
  ImageIcon,
  PenLine,
  MoreHorizontal,
  Send,
  ExternalLink,
  Wand2,
  X,
  RefreshCw,
} from "lucide-react";
import type { Article, ArticleWarning } from "./InnholdTab-types";

import { useTranslation } from "react-i18next";
export function getSubNavItems() {
  return [
    { key: "artikler", label: "Artikler", icon: <FileText size={14} /> },
    { key: "kalender", label: "Kalender", icon: <CalendarDays size={14} /> },
    { key: "sider", label: "Sider", icon: <FileCode size={14} /> },
  ];
}

export function getSeoLabel(score: number): string {
  if (score >= 80) return "Utmerket";
  if (score >= 60) return "Bra";
  if (score >= 40) return "Middels";
  return "Svak";
}

export function SeoScoreBar({ score, onScore, isScoring }: { score: number | null | undefined; onScore?: () => void; isScoring?: boolean }) {
  if (score === null || score === undefined) {
    return (
      <div className="flex flex-col gap-1" data-testid="seo-score-bar">
        <span className="text-[10px] text-stone-400 italic">Ikke scoret</span>
        {onScore && (
          <button
            onClick={onScore}
            disabled={isScoring}
            className="inline-flex items-center gap-1 text-[10px] font-medium text-[#D4AF37] hover:text-[#b8942e] transition-colors disabled:opacity-50"
            data-testid="button-score-article"
          >
            {isScoring ? (
              <span className="inline-block w-2.5 h-2.5 border border-[#D4AF37]/30 border-t-[#D4AF37] animate-spin rounded-full" />
            ) : (
              <Wand2 size={10} />
            )}
            {isScoring ? "Scorer..." : t("innholdTabHelpers:scoreNaa")}
          </button>
        )}
      </div>
    );
  }
  const s = score;
  const color = s >= 70 ? "bg-[#D4AF37]" : s >= 40 ? "bg-stone-500" : "bg-stone-800";
  const label = getSeoLabel(s);
  return (
    <div className="flex flex-col gap-0.5" data-testid="seo-score-bar">
      <div className="flex items-center gap-2">
        <div className="w-16 h-1.5 bg-stone-200 overflow-hidden">
          <div className={`h-full ${color} transition-all`} style={{ width: `${Math.min(s, 100)}%` }} />
        </div>
        <span className={`text-xs font-medium ${s >= 70 ? 'text-[#D4AF37]' : s >= 40 ? 'text-stone-600' : 'text-stone-800'}`}>{s}</span>
      </div>
      <span className={`text-[10px] ${s >= 70 ? 'text-[#D4AF37]/70' : s >= 40 ? 'text-stone-500' : 'text-stone-600'}`}>{label}</span>
    </div>
  );
}

export function getArticleOrigin(article: Article): { label: string; icon: typeof Sparkles } {
  if (article.planItemId || (article.contentCostTokens && article.contentCostTokens > 0)) return { label: "AI", icon: Sparkles };
  return { label: "Manuell", icon: PenLine };
}

export function ImageThumbnail({ url, status }: { url?: string | null; status?: string | null }) {
  const statusColor = status === "complete" ? "bg-[#D4AF37]" : status === "partial" ? "bg-stone-500" : status === "failed" ? "bg-stone-800" : "bg-stone-300";
  return (
    <div className="relative w-12 h-12 flex-shrink-0 bg-stone-100 border border-stone-200 overflow-hidden" data-testid="article-thumbnail">
      {url ? (
        <img src={url} alt="" className="w-full h-full object-cover" />
      ) : (
        <div className="w-full h-full flex items-center justify-center">
          <ImageIcon size={16} className="text-stone-400" />
        </div>
      )}
      <div className={`absolute bottom-0.5 right-0.5 w-2 h-2 rounded-full ${statusColor} border border-white`} />
    </div>
  );
}

export function getArticleWarnings(article: Article): ArticleWarning[] {
  if (article.status === "draft") return [];
  const warnings: ArticleWarning[] = [];
  if (!article.featuredImageUrl) warnings.push({ type: "image", label: "Mangler bilde" });
  if (!article.metaDescription || (article.metaDescription && article.metaDescription.length < 80)) warnings.push({ type: "meta", label: "Mangler metabeskrivelse" });
  if (!article.keywords || article.keywords.split(",").filter(k => k.trim()).length < 2) warnings.push({ type: "keywords", label: t("innholdTabHelpers:manglerSoekeord") });
  if ((article.seoScore ?? 0) < 40 && article.seoScore !== null) warnings.push({ type: "seo", label: "Lav SEO" });
  return warnings;
}


export function ActionMenu({
  article,
  onEdit,
  onReview,
  onPublish,
  onGenerateCta,
  onGenerateImages,
  onScoreArticle,
  onDelete,
  isCtaPending,
  isScoring,
  canEdit = true,
  canDelete = true,
}: {
  article: Article;
  onEdit: () => void;
  onReview: () => void;
  onPublish: () => void;
  onGenerateCta: () => void;
  onGenerateImages: () => void;
  onScoreArticle: () => void;
  onDelete: () => void;
  isCtaPending: boolean;
  isScoring?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setOpen(!open)}
        className="p-1.5 text-stone-500 hover:text-[#D4AF37] hover:bg-stone-100 transition-colors"
        data-testid={`button-actions-${article.id}`}
      >
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 w-48 bg-white border border-stone-200 z-50 py-1" data-testid={`menu-actions-${article.id}`}>
          {canEdit && (
            <button onClick={() => { onEdit(); setOpen(false); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50 transition-colors text-left" data-testid={`action-edit-${article.id}`}>
              <Edit size={14} className="text-stone-400" />
              {t("innholdTabHelpers:redigerArtikkel")}
            </button>
          )}
          <button onClick={() => { onReview(); setOpen(false); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50 transition-colors text-left" data-testid={`action-review-${article.id}`}>
            <CheckCircle size={14} className="text-stone-400" />
            SEO-gjennomgang
          </button>
          <button
            onClick={() => { onScoreArticle(); setOpen(false); }}
            disabled={isScoring}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50 transition-colors text-left disabled:opacity-50"
            data-testid={`action-score-${article.id}`}
          >
            <Wand2 size={14} className="text-stone-400" />
            {article.seoScore != null ? "Oppdater SEO-score" : "Beregn SEO-score"}
          </button>
          <a href={`/${article.slug}`} target="_blank" className="flex items-center gap-2.5 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50 transition-colors" data-testid={`action-view-${article.id}`}>
            <ExternalLink size={14} className="text-stone-400" />
            {t("innholdTabHelpers:sePaaNettside")}
          </a>
          {canEdit && (
            <>
              <div className="border-t border-stone-100 my-1" />
              <button onClick={() => { onGenerateImages(); setOpen(false); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50 transition-colors text-left" data-testid={`action-images-${article.id}`}>
                <ImageIcon size={14} className="text-stone-400" />
                {article.featuredImageUrl ? "Regenerer bilder" : "Generer bilder"}
              </button>
              <button
                onClick={() => { onGenerateCta(); setOpen(false); }}
                disabled={isCtaPending}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50 transition-colors text-left disabled:opacity-50"
                data-testid={`action-cta-${article.id}`}
              >
                <Wand2 size={14} className="text-stone-400" />
                {article.ctaHeadline ? "Regenerer CTA" : "Generer CTA"}
              </button>
            </>
          )}
          {canEdit && article.status === "draft" && (
            <>
              <div className="border-t border-stone-100 my-1" />
              <button onClick={() => { onPublish(); setOpen(false); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[#D4AF37] hover:bg-stone-50 transition-colors text-left" data-testid={`action-publish-${article.id}`}>
                <Send size={14} />
                Publiser artikkel
              </button>
            </>
          )}
          {canDelete && (
            <>
              <div className="border-t border-stone-100 my-1" />
              <button
                onClick={() => {
                  if (confirm(t("innholdTabHelpers:erDuSikkerPaaAt"))) {
                    onDelete();
                    setOpen(false);
                  }
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-stone-500 hover:bg-stone-50 transition-colors text-left"
                data-testid={`action-delete-${article.id}`}
              >
                <Trash2 size={14} />
                {t("innholdTabHelpers:slettArtikkel")}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function AiNewArticleDialog({
  show,
  onClose,
  keyword,
  setKeyword,
  notes,
  setNotes,
  preview,
  previewLoading,
  fullPreview,
  fullPreviewLoading,
  onPreview,
  onGenerateFull,
  onOpenStudio,
  onResetFullPreview,
  onResetAll,
}: {
  show: boolean;
  onClose: () => void;
  keyword: string;
  setKeyword: (v: string) => void;
  notes: string;
  setNotes: (v: string) => void;
  preview: { title: string; excerpt: string; outline: string[] } | null;
  previewLoading: boolean;
  fullPreview: { title: string; excerpt: string; seoScore: number; keyword: string } | null;
  fullPreviewLoading: boolean;
  onPreview: () => void;
  onGenerateFull: () => void;
  onOpenStudio: () => void;
  onResetFullPreview: () => void;
  onResetAll: () => void;
}) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          data-testid="dialog-ai-new-article"
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="bg-white border border-stone-200 w-full max-w-xl"
          >
            <div className="flex items-center justify-between p-5 border-b border-stone-100">
              <div className="flex items-center gap-2">
                <Sparkles size={18} className="text-[#D4AF37]" />
                <h3 className="text-lg font-serif text-[#1C1C1C]">Ny artikkel med AI</h3>
              </div>
              <button
                onClick={onClose}
                className="text-stone-400 hover:text-stone-600"
                data-testid="button-close-ai-dialog"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">{t("innholdTabHelpers:soekefraseEmne")}</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder="f.eks. 'betakaroten og hud'"
                    className="flex-1 px-3 py-2 text-sm border border-stone-200 focus:outline-none focus:border-[#D4AF37]"
                    onKeyDown={(e) => { if (e.key === "Enter") onPreview(); }}
                    data-testid="input-ai-keyword"
                  />
                  <button
                    onClick={onPreview}
                    disabled={previewLoading || !keyword.trim()}
                    className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium border border-stone-300 text-stone-700 hover:bg-stone-50 disabled:opacity-50 transition-colors"
                    data-testid="button-ai-preview"
                  >
                    {previewLoading ? <RefreshCw size={14} className="animate-spin" /> : <Eye size={14} />}
                    {t("innholdTabHelpers:forhaandsvis")}
                  </button>
                </div>
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Spesielle instruksjoner (valgfritt)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("innholdTabHelpers:fEksFokuserPaaEldre")}
                  className="w-full px-3 py-2 text-sm border border-stone-200 focus:outline-none focus:border-[#D4AF37]"
                  data-testid="input-ai-notes"
                />
              </div>

              {previewLoading && (
                <div className="bg-stone-50 border border-stone-200 p-6 text-center" data-testid="panel-ai-preview-loading">
                  <RefreshCw size={20} className="animate-spin mx-auto text-[#D4AF37] mb-2" />
                  <p className="text-sm text-stone-600">Genererer artikkelskisse...</p>
                </div>
              )}

              {preview && !previewLoading && !fullPreview && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-stone-50 border border-stone-200 p-4 space-y-3"
                  data-testid="panel-ai-preview"
                >
                  <div>
                    <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">{t("innholdTabHelpers:foreslaattTittel")}</p>
                    <p className="text-sm font-medium text-stone-900" data-testid="text-ai-preview-title">{preview.title}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">Ingress</p>
                    <p className="text-sm text-stone-700" data-testid="text-ai-preview-excerpt">{preview.excerpt}</p>
                  </div>
                  {preview.outline.length > 0 && (
                    <div>
                      <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">Disposisjon</p>
                      <ul className="space-y-1" data-testid="list-ai-preview-outline">
                        {preview.outline.map((section, i) => (
                          <li key={i} className="text-sm text-stone-600 flex items-center gap-1.5">
                            <span className="w-4 h-4 text-[10px] bg-stone-200 text-stone-600 flex items-center justify-center flex-shrink-0">{i + 1}</span>
                            {section}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </motion.div>
              )}

              {fullPreviewLoading && (
                <div className="bg-stone-50 border border-stone-200 p-6 text-center" data-testid="panel-ai-full-preview-loading">
                  <RefreshCw size={20} className="animate-spin mx-auto text-[#D4AF37] mb-2" />
                  <p className="text-sm text-stone-600">Genererer fullstendig utkast...</p>
                  <p className="text-xs text-stone-400 mt-1">Dette kan ta 30–60 sekunder</p>
                </div>
              )}

              {fullPreview && !fullPreviewLoading && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-stone-50 border border-stone-200 p-4 space-y-3"
                  data-testid="panel-ai-full-preview"
                >
                  <div className="flex items-center gap-2 mb-1">
                    <Sparkles size={14} className="text-[#D4AF37]" />
                    <p className="text-[10px] font-semibold text-stone-700 uppercase tracking-wide">Generert utkast</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">Tittel</p>
                    <p className="text-sm font-medium text-stone-900" data-testid="text-ai-full-title">{fullPreview.title}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">Ingress</p>
                    <p className="text-sm text-stone-700 line-clamp-3" data-testid="text-ai-full-excerpt">{fullPreview.excerpt}</p>
                  </div>
                  {fullPreview.seoScore > 0 && (
                    <div className="flex items-center gap-2 pt-1 border-t border-stone-100">
                      <div className={`w-2 h-2 rounded-full ${fullPreview.seoScore >= 70 ? "bg-[#D4AF37]" : fullPreview.seoScore >= 40 ? "bg-stone-400" : "bg-stone-500"}`} />
                      <span className="text-xs text-stone-600">
                        SEO-score: <span className="font-medium" data-testid="text-ai-seo-score">{fullPreview.seoScore}</span>/100
                      </span>
                    </div>
                  )}
                  <p className="text-xs text-[#D4AF37]">Utkastet er lagret og klart for redigering i ArticleStudio.</p>
                </motion.div>
              )}
            </div>
            <div className="flex gap-2 p-5 border-t border-stone-100">
              {fullPreview ? (
                <>
                  <button
                    onClick={onOpenStudio}
                    className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-[#D4AF37] text-white hover:bg-[#C4A030] transition-colors"
                    data-testid="button-ai-open-studio"
                  >
                    <Edit size={14} />
                    {t("innholdTabHelpers:redigerIArticlestudio")}
                  </button>
                  <button
                    onClick={onResetFullPreview}
                    className="px-4 py-2.5 text-sm font-medium text-stone-600 border border-stone-300 hover:bg-stone-50 transition-colors"
                    data-testid="button-ai-back-to-outline"
                  >
                    {t("innholdTabHelpers:tilbake")}
                  </button>
                </>
              ) : preview ? (
                <>
                  <button
                    onClick={onGenerateFull}
                    disabled={fullPreviewLoading}
                    className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-[#D4AF37] text-white hover:bg-[#C4A030] transition-colors disabled:opacity-60"
                    data-testid="button-ai-generate-full"
                  >
                    {fullPreviewLoading ? (
                      <>
                        <RefreshCw size={14} className="animate-spin" />
                        Genererer fullt utkast...
                      </>
                    ) : (
                      <>
                        <Sparkles size={14} />
                        Generer fullt utkast
                      </>
                    )}
                  </button>
                  <button
                    onClick={onResetAll}
                    disabled={fullPreviewLoading}
                    className="px-4 py-2.5 text-sm font-medium text-stone-600 border border-stone-300 hover:bg-stone-50 transition-colors disabled:opacity-50"
                    data-testid="button-ai-new-preview"
                  >
                    {t("innholdTabHelpers:nyForhaandsvisning")}
                  </button>
                </>
              ) : (
                <button
                  onClick={onClose}
                  className="px-4 py-2.5 text-sm font-medium text-stone-600 border border-stone-300 hover:bg-stone-50 transition-colors"
                  data-testid="button-ai-cancel"
                >
                  {t("innholdTabHelpers:avbryt")}
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
