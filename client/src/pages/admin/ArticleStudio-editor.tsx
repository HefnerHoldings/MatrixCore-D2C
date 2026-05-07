import { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { motion, AnimatePresence } from "framer-motion";
import {
  Image, Sparkles, RefreshCw, Clock,
  Heading1, Heading2, Heading3, Pilcrow, Quote, List, ListOrdered,
  Minus, ImageIcon, MessageSquare, ListCollapse, Megaphone,
  Table2, Play, Columns2, Columns3, LayoutTemplate, GalleryVertical
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RichTextEditor, RichTextEditorHandle } from "@/components/RichTextEditor";
import { blockPatterns } from "@/components/editor-widgets/BlockPatterns";
import { createColumnsContent } from "@/components/editor-widgets/ColumnsWidget";
import type { Category } from "@shared/schema";

interface LeftPanelProps {
  showLeftPanel: boolean;
  focusMode: boolean;
  leftPanelTab: "blocks" | "patterns";
  setLeftPanelTab: (tab: "blocks" | "patterns") => void;
  editorRef: RefObject<RichTextEditorHandle | null>;
  setShowImageModal: (v: boolean) => void;
  setShowVideoModal: (v: boolean) => void;
  paginatedMedia: Array<{ id: string; url: string; altText?: string | null }>;
  mediaAssets: Array<{ id: string; url: string; altText?: string | null }>;
  setFeaturedImageUrl: (v: string) => void;
  setFeaturedImageAlt: (v: string) => void;
  toast: (opts: { title: string; description: string }) => void;
}

export function LeftPanel({
  showLeftPanel, focusMode, leftPanelTab, setLeftPanelTab,
  editorRef, setShowImageModal, setShowVideoModal,
  paginatedMedia, mediaAssets,
  setFeaturedImageUrl, setFeaturedImageAlt, toast,
}: LeftPanelProps) {
  const { t } = useTranslation();
  const BLOCK_ITEMS = [
    { id: "paragraph", icon: Pilcrow, label: t("articleStudio.editor.blocks.paragraph", "Avsnitt"), action: () => { editorRef.current?.getEditor()?.chain().focus().setParagraph().run(); } },
    { id: "heading-1", icon: Heading1, label: t("articleStudio.editor.blocks.heading1", "Overskrift 1"), action: () => { editorRef.current?.getEditor()?.chain().focus().toggleHeading({ level: 1 }).run(); } },
    { id: "heading-2", icon: Heading2, label: t("articleStudio.editor.blocks.heading2", "Overskrift 2"), action: () => { editorRef.current?.getEditor()?.chain().focus().toggleHeading({ level: 2 }).run(); } },
    { id: "heading-3", icon: Heading3, label: t("articleStudio.editor.blocks.heading3", "Overskrift 3"), action: () => { editorRef.current?.getEditor()?.chain().focus().toggleHeading({ level: 3 }).run(); } },
    { id: "image", icon: ImageIcon, label: t("articleStudio.editor.blocks.image", "Bilde"), action: () => setShowImageModal(true) },
    { id: "quote", icon: Quote, label: t("articleStudio.editor.blocks.quote", "Sitat"), action: () => { editorRef.current?.getEditor()?.chain().focus().toggleBlockquote().run(); } },
    { id: "bullet-list", icon: List, label: t("articleStudio.editor.blocks.bulletList", "Punktliste"), action: () => { editorRef.current?.getEditor()?.chain().focus().toggleBulletList().run(); } },
    { id: "ordered-list", icon: ListOrdered, label: t("articleStudio.editor.blocks.orderedList", "Nummerert"), action: () => { editorRef.current?.getEditor()?.chain().focus().toggleOrderedList().run(); } },
    { id: "divider", icon: Minus, label: t("articleStudio.editor.blocks.divider", "Skillelinje"), action: () => { editorRef.current?.getEditor()?.chain().focus().setHorizontalRule().run(); } },
    { id: "table", icon: Table2, label: t("articleStudio.editor.blocks.table", "Tabell"), action: () => { editorRef.current?.getEditor()?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); } },
    { id: "video", icon: Play, label: t("articleStudio.editor.blocks.video", "Video"), action: () => setShowVideoModal(true) },
    { id: "two-columns", icon: Columns2, label: t("articleStudio.editor.blocks.twoColumns", "2 kolonner"), action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent(createColumnsContent(2)).run(); } },
    { id: "three-columns", icon: Columns3, label: t("articleStudio.editor.blocks.threeColumns", "3 kolonner"), action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent(createColumnsContent(3)).run(); } },
    { id: "callout", icon: MessageSquare, label: t("articleStudio.editor.blocks.callout", "Callout"), action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent({ type: "callout", attrs: { type: "info", title: "", content: "" } }).run(); } },
    { id: "accordion", icon: ListCollapse, label: t("articleStudio.editor.blocks.accordion", "Accordion"), action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent({ type: "accordionWidget", attrs: { items: [{ title: "", content: "" }] } }).run(); } },
    { id: "cta-block", icon: Megaphone, label: t("articleStudio.editor.blocks.ctaBlock", "CTA-blokk"), action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent({ type: "ctaWidget", attrs: { title: "", description: "", buttonText: "Les mer", buttonUrl: "", style: "primary" } }).run(); } },
    { id: "image-gallery", icon: GalleryVertical, label: t("articleStudio.editor.blocks.imageGallery", "Bildeseksjon"), action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent({ type: "imageGalleryWidget", attrs: { images: [], layout: "grid-3", galleryTitle: "" } }).run(); } },
  ];

  return (
    <AnimatePresence>
      {showLeftPanel && !focusMode && (
        <motion.aside
          initial={{ width: 0, opacity: 0 }}
          animate={{ width: 240, opacity: 1 }}
          exit={{ width: 0, opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="bg-white border-r border-stone-200 flex flex-col overflow-hidden shrink-0"
        >
          <div className="flex border-b border-stone-200 shrink-0">
            <button
              onClick={() => setLeftPanelTab("blocks")}
              className={`flex-1 py-2 text-xs font-medium transition-colors border-b-2 ${leftPanelTab === "blocks" ? "border-[#D4AF37] text-[#D4AF37]" : "border-transparent text-stone-500 hover:text-stone-700"}`}
              data-testid="tab-blocks"
            >
              {t("articleStudio.editor.tabs.blocks", "Blokker")}
            </button>
            <button
              onClick={() => setLeftPanelTab("patterns")}
              className={`flex-1 py-2 text-xs font-medium transition-colors border-b-2 flex items-center justify-center gap-1 ${leftPanelTab === "patterns" ? "border-[#D4AF37] text-[#D4AF37]" : "border-transparent text-stone-500 hover:text-stone-700"}`}
              data-testid="tab-patterns"
            >
              <LayoutTemplate size={12} />
              {t("articleStudio.editor.tabs.patterns", t("articleStudioEditor:moenstre"))}
            </button>
          </div>
          <div className="p-2 overflow-y-auto flex-1">
            {leftPanelTab === "blocks" && (
              <>
                <div className="grid grid-cols-3 gap-1">
                  {BLOCK_ITEMS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        onClick={item.action}
                        className="flex flex-col items-center gap-1 p-2.5 rounded-none hover:bg-stone-50 text-stone-600 hover:text-stone-900 transition-colors border border-transparent hover:border-stone-200"
                        title={item.label}
                        data-testid={`button-block-${item.id}`}
                      >
                        <Icon size={16} />
                        <span className="text-[9px] leading-tight text-center">{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3 pt-3 border-t border-stone-100">
                  <h4 className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2 px-1">{t("articleStudio.editor.media", "Media")}</h4>
                  <div className="grid grid-cols-3 gap-1">
                    {paginatedMedia.slice(0, 9).map((asset) => (
                      <button
                        key={asset.id}
                        className="aspect-square rounded border border-stone-200 overflow-hidden hover:border-[#D4AF37] transition-colors"
                        onClick={() => {
                          setFeaturedImageUrl(asset.url);
                          setFeaturedImageAlt(asset.altText || "");
                        }}
                        data-testid={`button-select-media-${asset.id}`}
                      >
                        <img src={asset.url} alt={asset.altText || ""} className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                  {mediaAssets.length > 9 && (
                    <button
                      onClick={() => setShowImageModal(true)}
                      className="w-full mt-2 text-xs text-[#D4AF37] hover:underline text-center py-1"
                    >
                      {t("articleStudio.editor.seeAll", "Se alle ({{count}})", { count: mediaAssets.length })}
                    </button>
                  )}
                </div>
              </>
            )}

            {leftPanelTab === "patterns" && (
              <div className="space-y-1.5">
                <p className="text-[10px] text-stone-400 px-1 mb-2">{t("articleStudio.editor.patternsHelp", t("articleStudioEditor:klikkForAaSetteInn"))}</p>
                {blockPatterns.map((pattern) => (
                  <button
                    key={pattern.id}
                    onClick={() => {
                      const ed = editorRef.current?.getEditor();
                      if (ed) {
                        ed.chain().focus().insertContent(pattern.content).run();
                        toast({ title: t("articleStudio.editor.patternInserted", t("articleStudioEditor:moensterSattInn")), description: pattern.label });
                      }
                    }}
                    className="w-full flex items-start gap-2.5 p-2.5 rounded-none hover:bg-stone-50 text-left transition-colors border border-transparent hover:border-stone-200 group"
                    data-testid={`button-pattern-${pattern.id}`}
                  >
                    <div className="w-8 h-8 rounded-none bg-stone-100 group-hover:bg-[#D4AF37]/10 flex items-center justify-center shrink-0">
                      <LayoutTemplate size={14} className="text-stone-400 group-hover:text-[#D4AF37]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-stone-700 group-hover:text-[#D4AF37]">{pattern.label}</p>
                      <p className="text-[10px] text-stone-400 truncate">{pattern.description}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

interface CenterEditorProps {
  focusMode: boolean;
  content: string;
  title: string;
  excerpt: string;
  categoryId: string;
  featuredImageUrl: string;
  featuredImageAlt: string;
  editingField: string | null;
  isAutoGeneratingImages: boolean;
  categories: Category[];
  articleId?: string;
  editorRef: RefObject<RichTextEditorHandle | null>;
  setTitle: (v: string) => void;
  setExcerpt: (v: string) => void;
  setEditingField: (v: string | null) => void;
  setShowRightPanel: (v: boolean) => void;
  setRightTab: (v: "seo" | "metadata" | "settings" | "scores" | "ai") => void;
  setShowImageModal: (v: boolean) => void;
  handleContentChange: (v: string) => void;
  handleAutoGenerateImages: (force: boolean) => void;
}

export function CenterEditor({
  focusMode, content, title, excerpt, categoryId,
  featuredImageUrl, featuredImageAlt, editingField,
  isAutoGeneratingImages, categories, articleId,
  editorRef, setTitle, setExcerpt, setEditingField,
  setShowRightPanel, setRightTab, setShowImageModal,
  handleContentChange, handleAutoGenerateImages,
}: CenterEditorProps) {
  const { t } = useTranslation();
  return (
    <main className={`flex-1 bg-stone-100 flex flex-col overflow-hidden transition-all ${focusMode ? "bg-white" : ""}`}>
      <div className="flex-1 overflow-y-auto">
        <div className={`mx-auto py-8 px-6 transition-all ${focusMode ? "max-w-2xl" : "max-w-3xl"}`}>
          <article className="bg-white border border-stone-200 overflow-hidden">
            <div className="p-8 sm:p-12 text-[#1C1C1C]" style={{ color: '#1C1C1C' }}>
              <div className="mb-6">
                {categoryId ? (
                  <Badge 
                    className="bg-[#D4AF37]/10 text-[#D4AF37] cursor-pointer hover:bg-[#D4AF37]/20"
                    onClick={() => { setShowRightPanel(true); setRightTab("metadata"); }}
                  >
                    {categories.find(c => c.id === categoryId)?.name}
                  </Badge>
                ) : (
                  <button
                    onClick={() => { setShowRightPanel(true); setRightTab("metadata"); }}
                    className="text-xs text-stone-500 hover:text-[#D4AF37] transition-colors"
                    data-testid="button-add-category"
                  >
                    {t("articleStudio.editor.selectCategory", "+ Velg kategori")}
                  </button>
                )}
              </div>

              <div className="mb-6">
                {editingField === "title" ? (
                  <textarea
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    onBlur={() => setEditingField(null)}
                    autoFocus
                    className="w-full text-4xl font-serif font-bold text-[#1C1C1C] bg-transparent border-none outline-none resize-none leading-tight"
                    placeholder={t("articleStudio.editor.titlePlaceholder", "Skriv tittel her...")}
                    rows={2}
                    data-testid="input-live-title"
                  />
                ) : (
                  <h1 
                    className="text-4xl font-serif font-bold text-[#1C1C1C] cursor-text hover:bg-stone-50 rounded-none px-3 -mx-3 py-2 transition-colors leading-tight"
                    onClick={() => setEditingField("title")}
                  >
                    {title || <span className="text-stone-500">{t("articleStudio.editor.titleClickHint", t("articleStudioEditor:klikkForAaSkriveTittel"))}</span>}
                  </h1>
                )}
              </div>

              <div className="flex items-center gap-4 text-sm text-stone-500 mb-6 pb-6 border-b border-stone-100">
                <span className="flex items-center gap-1">
                  <Clock size={13} />
                  {new Date().toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" })}
                </span>
                <span>
                  {t("articleStudio.editor.readingTime", "{{count}} min lesing", { count: Math.max(1, Math.ceil(content.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(w => w.length > 0).length / 200)) })}
                </span>
              </div>

              <div className="mb-8">
                {editingField === "excerpt" ? (
                  <textarea
                    value={excerpt}
                    onChange={(e) => setExcerpt(e.target.value)}
                    onBlur={() => setEditingField(null)}
                    autoFocus
                    className="w-full text-xl text-stone-600 bg-transparent border-none outline-none resize-none leading-relaxed font-serif italic"
                    placeholder={t("articleStudio.editor.excerptPlaceholder", "Skriv ingress her...")}
                    rows={3}
                    data-testid="input-live-excerpt"
                  />
                ) : (
                  <p 
                    className="text-xl text-stone-600 cursor-text hover:bg-stone-50 rounded-none px-3 -mx-3 py-2 transition-colors leading-relaxed font-serif italic"
                    onClick={() => setEditingField("excerpt")}
                  >
                    {excerpt || <span className="text-stone-500 not-italic">{t("articleStudio.editor.excerptClickHint", t("articleStudioEditor:klikkForAaSkriveIngress"))}</span>}
                  </p>
                )}
              </div>

              <div className="mb-10">
                {featuredImageUrl ? (
                  <div 
                    className="relative group cursor-pointer overflow-hidden"
                    onClick={() => setShowImageModal(true)}
                  >
                    <img 
                      src={featuredImageUrl} 
                      alt={featuredImageAlt}
                      className="w-full h-80 object-cover"
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2">
                      <Button variant="secondary" size="sm" className="text-xs">
                        <Image size={14} className="mr-1" />
                        {t("articleStudio.editor.changeImage", "Endre bilde")}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="text-xs"
                        disabled={isAutoGeneratingImages}
                        onClick={(e) => { e.stopPropagation(); handleAutoGenerateImages(true); }}
                        data-testid="button-regenerate-images"
                      >
                        {isAutoGeneratingImages ? (
                          <><RefreshCw size={12} className="mr-1 animate-spin" /> {t("articleStudio.editor.regenerating", "Regenererer...")}</>
                        ) : (
                          <><RefreshCw size={12} className="mr-1" /> {t("articleStudio.editor.regenerateImages", "Regenerer bilder")}</>
                        )}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="w-full h-52 border-2 border-dashed border-stone-200 flex flex-col items-center justify-center">
                    <div 
                      className="flex-1 w-full flex flex-col items-center justify-center cursor-pointer hover:bg-stone-50 transition-all"
                      onClick={() => setShowImageModal(true)}
                    >
                      <Image size={28} className="text-stone-500 mb-2" />
                      <span className="text-sm text-stone-500">{t("articleStudio.editor.addFeaturedImage", t("articleStudioEditor:klikkForAaLeggeTil"))}</span>
                    </div>
                    {articleId && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="mb-3 text-xs border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37]/10"
                        disabled={isAutoGeneratingImages}
                        onClick={() => handleAutoGenerateImages(false)}
                        data-testid="button-auto-generate-images"
                      >
                        {isAutoGeneratingImages ? (
                          <><RefreshCw size={12} className="mr-1.5 animate-spin" /> {t("articleStudio.editor.generatingImages", "Genererer bilder...")}</>
                        ) : (
                          <><Sparkles size={12} className="mr-1.5" /> {t("articleStudio.editor.autoGenerateImages", "Generer bilder automatisk")}</>
                        )}
                      </Button>
                    )}
                  </div>
                )}
              </div>

              <div data-testid="input-live-content">
                <RichTextEditor
                  ref={editorRef}
                  content={content}
                  onChange={handleContentChange}
                  placeholder={t("articleStudio.editor.contentPlaceholder", t("articleStudioEditor:begynnAaSkriveArtikkelinnholdHer"))}
                  inline={true}
                  articleId={articleId}
                />
              </div>
            </div>
          </article>
        </div>
      </div>
    </main>
  );
}
