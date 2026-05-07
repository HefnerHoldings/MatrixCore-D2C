import { useState, useEffect, useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Wand2, BarChart3, Tag, Settings, Target } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { RichTextEditorHandle } from "@/components/RichTextEditor";
import { OrbWidget } from "@/components/admin/OrbWidget";
import type { Category, ArticleVersion, MediaAsset } from "@shared/schema";
import type { ArticleStudioProps, RightTab } from "./ArticleStudio-types";
import { convertMarkdownToHtml, generateSlug, calculateSeoScore as calcSeo, countKeywordUsage as countKw } from "./ArticleStudio-utils";
import { useArticleHandlers } from "./ArticleStudio-handlers";
import { StudioToolbar } from "./ArticleStudio-toolbar";
import { RightPanelContent } from "./ArticleStudio-panels";
import { ImageModal, VideoModal, ScheduleDialog, KeyboardHelpDialog, DeleteDialog } from "./ArticleStudio-dialogs";
import { LeftPanel, CenterEditor } from "./ArticleStudio-editor";

export function ArticleStudio({ article, onClose, onSave }: ArticleStudioProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  const initialContent = article?.content ? convertMarkdownToHtml(article.content) : "";
  
  const [title, setTitle] = useState(article?.title || "");
  const [slug, setSlug] = useState(article?.slug || "");
  const [excerpt, setExcerpt] = useState(article?.excerpt || "");
  const [content, setContent] = useState(initialContent);
  const [metaTitle, setMetaTitle] = useState(article?.metaTitle || "");
  const [metaDescription, setMetaDescription] = useState(article?.metaDescription || "");
  const [keywords, setKeywords] = useState(article?.keywords || "");
  const [categoryId, setCategoryId] = useState(article?.categoryId || "");
  const [status, setStatus] = useState(article?.status || "draft");
  const [featuredImageUrl, setFeaturedImageUrl] = useState(article?.featuredImageUrl || "");
  const [featuredImageAlt, setFeaturedImageAlt] = useState(article?.featuredImageAlt || "");
  const [scheduledAt, setScheduledAt] = useState(article?.scheduledAt || "");
  const [unpublishAt, setUnpublishAt] = useState(article?.unpublishAt || "");
  const [articleVersion, setArticleVersion] = useState<number>(article?.version || 1);
  const [canonicalUrl, setCanonicalUrl] = useState(article?.canonicalUrl || "");
  const [noIndex, setNoIndex] = useState(article?.noIndex || false);
  const [noFollow, setNoFollow] = useState(article?.noFollow || false);
  const [ogTitle, setOgTitle] = useState(article?.ogTitle || "");
  const [ogDescription, setOgDescription] = useState(article?.ogDescription || "");
  const [ogImage, setOgImage] = useState(article?.ogImage || "");
  const [twitterTitle, setTwitterTitle] = useState(article?.twitterTitle || "");
  const [twitterDescription, setTwitterDescription] = useState(article?.twitterDescription || "");
  const [twitterImage, setTwitterImage] = useState(article?.twitterImage || "");
  
  const [isSaving, setIsSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  
  const [showLeftPanel, setShowLeftPanel] = useState(false);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [rightTab, setRightTab] = useState<RightTab>("seo");
  
  const [editingField, setEditingField] = useState<string | null>(null);
  
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiImagePrompt, setAiImagePrompt] = useState("");
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [isAutoGeneratingImages, setIsAutoGeneratingImages] = useState(false);
  
  const [showImageModal, setShowImageModal] = useState(false);
  const [showVideoModal, setShowVideoModal] = useState(false);
  const [imageModalTab, setImageModalTab] = useState<"library" | "pexels">("library");
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showScheduleDialog, setShowScheduleDialog] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [showKeyboardHelp, setShowKeyboardHelp] = useState(false);
  const [leftPanelTab, setLeftPanelTab] = useState<"blocks" | "patterns">("blocks");
  const [mediaPage, setMediaPage] = useState(0);
  const MEDIA_PER_PAGE = 12;

  const [linkSuggestions, setLinkSuggestions] = useState<{title: string; slug: string; url: string; anchor?: string; relevance: string}[]>([]);
  const [isLoadingLinks, setIsLoadingLinks] = useState(false);
  const [isEnhancingLinks, setIsEnhancingLinks] = useState(false);
  
  const [contentHistory, setContentHistory] = useState<string[]>([initialContent]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const toggleSection = (key: string) => setCollapsedSections(prev => ({ ...prev, [key]: !prev[key] }));
  
  const autosaveTimer = useRef<NodeJS.Timeout | null>(null);
  const editorRef = useRef<RichTextEditorHandle>(null);

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["/api/categories"],
  });

  const { data: mediaAssets = [] } = useQuery<MediaAsset[]>({
    queryKey: ["/api/media"],
  });

  const { data: versions = [] } = useQuery<ArticleVersion[]>({
    queryKey: [`/api/articles/${article?.id}/versions`],
    enabled: !!article?.id,
  });

  useEffect(() => {
    if (!article && title && !slug) {
      setSlug(generateSlug(title));
    }
  }, [title, article, slug]);

  const handleSaveRef = useRef<((newStatus?: string) => Promise<void>) | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key === "s") {
          e.preventDefault();
          handleSaveRef.current?.();
        }
        if (e.key === "Enter") {
          e.preventDefault();
          handleSaveRef.current?.("published");
        }
        if (e.shiftKey && e.key === "F") {
          e.preventDefault();
          setFocusMode(prev => !prev);
        }
      }
      if (e.key === "Escape" && focusMode) {
        setFocusMode(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [focusMode]);

  useEffect(() => {
    setHasUnsavedChanges(true);
    
    if (autosaveTimer.current) {
      clearTimeout(autosaveTimer.current);
    }
    
    if (article?.id && title && content) {
      autosaveTimer.current = setTimeout(() => {
        handleSave();
      }, 30000);
    }
    
    return () => {
      if (autosaveTimer.current) {
        clearTimeout(autosaveTimer.current);
      }
    };
  }, [title, excerpt, content, metaTitle, metaDescription, keywords, categoryId, featuredImageUrl, featuredImageAlt]);

  const {
    handleContentChange, handleUndo, handleRedo,
    handleSave, handleDelete, handleRestoreVersion,
    handleAiAssist, handleGenerateImage, handleAutoGenerateImages,
    handleSuggestLinks, handleEnhanceLinks, handleInsertLink, handleSchedule,
  } = useArticleHandlers({
    article, title, slug, excerpt, content, metaTitle, metaDescription,
    keywords, categoryId, status, featuredImageUrl, featuredImageAlt,
    scheduledAt, unpublishAt, canonicalUrl, noIndex, noFollow,
    ogTitle, ogDescription, ogImage, twitterTitle, twitterDescription,
    twitterImage, articleVersion, aiPrompt, aiImagePrompt,
    contentHistory, historyIndex,
    setIsSaving, setArticleVersion, setLastSaved, setHasUnsavedChanges,
    setContent, setTitle, setExcerpt, setFeaturedImageUrl, setFeaturedImageAlt,
    setIsGeneratingAi, setAiPrompt, setIsGeneratingImage, setAiImagePrompt,
    setIsAutoGeneratingImages, setLinkSuggestions, setIsLoadingLinks,
    setIsEnhancingLinks, setShowScheduleDialog, setContentHistory, setHistoryIndex,
    editorRef, toast, queryClient, onSave, onClose,
  });

  useEffect(() => { handleSaveRef.current = handleSave; }, [handleSave]);

  const calculateSeoScore = useCallback(() => {
    return calcSeo(title, slug, metaDescription, featuredImageUrl, featuredImageAlt, content, keywords);
  }, [title, slug, metaDescription, featuredImageUrl, featuredImageAlt, content, keywords]);

  const countKeywordUsage = useCallback((keyword: string) => {
    return countKw(keyword, title, excerpt, content);
  }, [title, excerpt, content]);

  const keywordList = keywords.split(",").map(k => k.trim()).filter(k => k.length > 0);

  const { score: seoScore, checks: seoChecks } = calculateSeoScore();

  const paginatedMedia = mediaAssets.slice(mediaPage * MEDIA_PER_PAGE, (mediaPage + 1) * MEDIA_PER_PAGE);

  const wordCount = content.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(w => w.length > 0).length;

  return (
    <div className="fixed inset-0 z-50 bg-stone-100 flex flex-col">
      <StudioToolbar
        onClose={onClose}
        status={status}
        setStatus={setStatus}
        handleUndo={handleUndo}
        handleRedo={handleRedo}
        historyIndex={historyIndex}
        contentHistoryLength={contentHistory.length}
        hasUnsavedChanges={hasUnsavedChanges}
        lastSaved={lastSaved}
        isSaving={isSaving}
        showLeftPanel={showLeftPanel}
        setShowLeftPanel={setShowLeftPanel}
        showRightPanel={showRightPanel}
        setShowRightPanel={setShowRightPanel}
        articleId={article?.id}
        slug={slug}
        toast={toast}
        handleSave={handleSave}
        setShowDeleteDialog={setShowDeleteDialog}
        focusMode={focusMode}
        setFocusMode={setFocusMode}
        setShowScheduleDialog={setShowScheduleDialog}
        setShowKeyboardHelp={setShowKeyboardHelp}
        wordCount={wordCount}
      />

      <div className="flex-1 flex overflow-hidden">
        <LeftPanel
          showLeftPanel={showLeftPanel}
          focusMode={focusMode}
          leftPanelTab={leftPanelTab}
          setLeftPanelTab={setLeftPanelTab}
          editorRef={editorRef}
          setShowImageModal={setShowImageModal}
          setShowVideoModal={setShowVideoModal}
          paginatedMedia={paginatedMedia}
          mediaAssets={mediaAssets}
          setFeaturedImageUrl={setFeaturedImageUrl}
          setFeaturedImageAlt={setFeaturedImageAlt}
          toast={toast}
        />

        <CenterEditor
          focusMode={focusMode}
          content={content}
          title={title}
          excerpt={excerpt}
          categoryId={categoryId}
          featuredImageUrl={featuredImageUrl}
          featuredImageAlt={featuredImageAlt}
          editingField={editingField}
          isAutoGeneratingImages={isAutoGeneratingImages}
          categories={categories}
          articleId={article?.id}
          editorRef={editorRef}
          setTitle={setTitle}
          setExcerpt={setExcerpt}
          setEditingField={setEditingField}
          setShowRightPanel={setShowRightPanel}
          setRightTab={setRightTab}
          setShowImageModal={setShowImageModal}
          handleContentChange={handleContentChange}
          handleAutoGenerateImages={handleAutoGenerateImages}
        />

        <AnimatePresence>
          {showRightPanel && !focusMode && (
            <motion.aside
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 280, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="bg-white border-l border-stone-200 flex flex-col overflow-hidden shrink-0"
            >
              <div className="flex border-b border-stone-200 shrink-0">
                {([
                  { id: "seo" as RightTab, label: t("articleStudio.main.tabs.seo", "SEO"), icon: BarChart3 },
                  { id: "ai" as RightTab, label: t("articleStudio.main.tabs.ai", "AI"), icon: Wand2 },
                  { id: "scores" as RightTab, label: t("articleStudio.main.tabs.scores", "Score"), icon: Target },
                  { id: "metadata" as RightTab, label: t("articleStudio.main.tabs.metadata", "Meta"), icon: Tag },
                  { id: "settings" as RightTab, label: t("articleStudio.main.tabs.settings", "Mer"), icon: Settings },
                ]).map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setRightTab(tab.id)}
                      className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium transition-colors border-b-2 ${
                        rightTab === tab.id 
                          ? "border-[#D4AF37] text-[#D4AF37]" 
                          : "border-transparent text-stone-500 hover:text-stone-700"
                      }`}
                      data-testid={`tab-${tab.id}`}
                    >
                      <Icon size={13} />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex-1 overflow-y-auto p-3">
                <RightPanelContent
                  rightTab={rightTab}
                  collapsedSections={collapsedSections}
                  toggleSection={toggleSection}
                  seoScore={seoScore}
                  seoChecks={seoChecks}
                  keywordList={keywordList}
                  countKeywordUsage={countKeywordUsage}
                  content={content}
                  title={title}
                  slug={slug}
                  excerpt={excerpt}
                  metaTitle={metaTitle}
                  metaDescription={metaDescription}
                  keywords={keywords}
                  categoryId={categoryId}
                  featuredImageUrl={featuredImageUrl}
                  featuredImageAlt={featuredImageAlt}
                  canonicalUrl={canonicalUrl}
                  noIndex={noIndex}
                  noFollow={noFollow}
                  ogTitle={ogTitle}
                  ogDescription={ogDescription}
                  ogImage={ogImage}
                  twitterTitle={twitterTitle}
                  twitterDescription={twitterDescription}
                  twitterImage={twitterImage}
                  aiPrompt={aiPrompt}
                  isGeneratingAi={isGeneratingAi}
                  isLoadingLinks={isLoadingLinks}
                  isEnhancingLinks={isEnhancingLinks}
                  isGeneratingImage={isGeneratingImage}
                  aiImagePrompt={aiImagePrompt}
                  linkSuggestions={linkSuggestions}
                  categories={categories}
                  versions={versions}
                  articleId={article?.id}
                  setSlug={setSlug}
                  setMetaTitle={setMetaTitle}
                  setMetaDescription={setMetaDescription}
                  setKeywords={setKeywords}
                  setCategoryId={setCategoryId}
                  setFeaturedImageAlt={setFeaturedImageAlt}
                  setCanonicalUrl={setCanonicalUrl}
                  setNoIndex={setNoIndex}
                  setNoFollow={setNoFollow}
                  setOgTitle={setOgTitle}
                  setOgDescription={setOgDescription}
                  setOgImage={setOgImage}
                  setTwitterTitle={setTwitterTitle}
                  setTwitterDescription={setTwitterDescription}
                  setTwitterImage={setTwitterImage}
                  setAiPrompt={setAiPrompt}
                  setAiImagePrompt={setAiImagePrompt}
                  setContent={setContent}
                  setHasUnsavedChanges={setHasUnsavedChanges}
                  handleAiAssist={handleAiAssist}
                  handleSuggestLinks={handleSuggestLinks}
                  handleEnhanceLinks={handleEnhanceLinks}
                  handleInsertLink={handleInsertLink}
                  handleGenerateImage={handleGenerateImage}
                  handleRestoreVersion={handleRestoreVersion}
                />
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      <ImageModal
        open={showImageModal}
        onOpenChange={setShowImageModal}
        featuredImageUrl={featuredImageUrl}
        featuredImageAlt={featuredImageAlt}
        setFeaturedImageUrl={setFeaturedImageUrl}
        setFeaturedImageAlt={setFeaturedImageAlt}
        imageModalTab={imageModalTab}
        setImageModalTab={setImageModalTab}
        mediaAssets={mediaAssets}
      />

      <VideoModal
        open={showVideoModal}
        onOpenChange={setShowVideoModal}
        editorRef={editorRef}
      />

      <ScheduleDialog
        open={showScheduleDialog}
        onOpenChange={setShowScheduleDialog}
        scheduledAt={scheduledAt}
        setScheduledAt={setScheduledAt}
        unpublishAt={unpublishAt}
        setUnpublishAt={setUnpublishAt}
        handleSchedule={handleSchedule}
      />

      <OrbWidget
        activeTab="innhold"
        expandedView="article-studio"
        articleContext={{
          id: article?.id,
          title: title || article?.title,
          excerpt: excerpt || article?.excerpt,
          status: article?.status,
        }}
      />

      <KeyboardHelpDialog open={showKeyboardHelp} onOpenChange={setShowKeyboardHelp} />

      <DeleteDialog
        open={showDeleteDialog}
        onOpenChange={setShowDeleteDialog}
        handleDelete={handleDelete}
      />
    </div>
  );
}
