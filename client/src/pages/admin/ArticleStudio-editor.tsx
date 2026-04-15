import { RefObject } from "react";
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
  const BLOCK_ITEMS = [
    { icon: Pilcrow, label: "Avsnitt", action: () => { editorRef.current?.getEditor()?.chain().focus().setParagraph().run(); } },
    { icon: Heading1, label: "Overskrift 1", action: () => { editorRef.current?.getEditor()?.chain().focus().toggleHeading({ level: 1 }).run(); } },
    { icon: Heading2, label: "Overskrift 2", action: () => { editorRef.current?.getEditor()?.chain().focus().toggleHeading({ level: 2 }).run(); } },
    { icon: Heading3, label: "Overskrift 3", action: () => { editorRef.current?.getEditor()?.chain().focus().toggleHeading({ level: 3 }).run(); } },
    { icon: ImageIcon, label: "Bilde", action: () => setShowImageModal(true) },
    { icon: Quote, label: "Sitat", action: () => { editorRef.current?.getEditor()?.chain().focus().toggleBlockquote().run(); } },
    { icon: List, label: "Punktliste", action: () => { editorRef.current?.getEditor()?.chain().focus().toggleBulletList().run(); } },
    { icon: ListOrdered, label: "Nummerert", action: () => { editorRef.current?.getEditor()?.chain().focus().toggleOrderedList().run(); } },
    { icon: Minus, label: "Skillelinje", action: () => { editorRef.current?.getEditor()?.chain().focus().setHorizontalRule().run(); } },
    { icon: Table2, label: "Tabell", action: () => { editorRef.current?.getEditor()?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); } },
    { icon: Play, label: "Video", action: () => setShowVideoModal(true) },
    { icon: Columns2, label: "2 kolonner", action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent(createColumnsContent(2)).run(); } },
    { icon: Columns3, label: "3 kolonner", action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent(createColumnsContent(3)).run(); } },
    { icon: MessageSquare, label: "Callout", action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent({ type: "callout", attrs: { type: "info", title: "", content: "" } }).run(); } },
    { icon: ListCollapse, label: "Accordion", action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent({ type: "accordionWidget", attrs: { items: [{ title: "", content: "" }] } }).run(); } },
    { icon: Megaphone, label: "CTA-blokk", action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent({ type: "ctaWidget", attrs: { title: "", description: "", buttonText: "Les mer", buttonUrl: "", style: "primary" } }).run(); } },
    { icon: GalleryVertical, label: "Bildeseksjon", action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent({ type: "imageGalleryWidget", attrs: { images: [], layout: "grid-3", galleryTitle: "" } }).run(); } },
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
              Blokker
            </button>
            <button
              onClick={() => setLeftPanelTab("patterns")}
              className={`flex-1 py-2 text-xs font-medium transition-colors border-b-2 flex items-center justify-center gap-1 ${leftPanelTab === "patterns" ? "border-[#D4AF37] text-[#D4AF37]" : "border-transparent text-stone-500 hover:text-stone-700"}`}
              data-testid="tab-patterns"
            >
              <LayoutTemplate size={12} />
              Mønstre
            </button>
          </div>
          <div className="p-2 overflow-y-auto flex-1">
            {leftPanelTab === "blocks" && (
              <>
                <div className="grid grid-cols-3 gap-1">
                  {BLOCK_ITEMS.map((item, i) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={i}
                        onClick={item.action}
                        className="flex flex-col items-center gap-1 p-2.5 rounded-none hover:bg-stone-50 text-stone-600 hover:text-stone-900 transition-colors border border-transparent hover:border-stone-200"
                        title={item.label}
                        data-testid={`button-block-${item.label.toLowerCase().replace(/\s/g, '-')}`}
                      >
                        <Icon size={16} />
                        <span className="text-[9px] leading-tight text-center">{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3 pt-3 border-t border-stone-100">
                  <h4 className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2 px-1">Media</h4>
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
                      Se alle ({mediaAssets.length})
                    </button>
                  )}
                </div>
              </>
            )}

            {leftPanelTab === "patterns" && (
              <div className="space-y-1.5">
                <p className="text-[10px] text-stone-400 px-1 mb-2">Klikk for å sette inn ferdige seksjoner</p>
                {blockPatterns.map((pattern) => (
                  <button
                    key={pattern.id}
                    onClick={() => {
                      const ed = editorRef.current?.getEditor();
                      if (ed) {
                        ed.chain().focus().insertContent(pattern.content).run();
                        toast({ title: "Mønster satt inn", description: pattern.label });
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
                    + Velg kategori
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
                    placeholder="Skriv tittel her..."
                    rows={2}
                    data-testid="input-live-title"
                  />
                ) : (
                  <h1 
                    className="text-4xl font-serif font-bold text-[#1C1C1C] cursor-text hover:bg-stone-50 rounded-none px-3 -mx-3 py-2 transition-colors leading-tight"
                    onClick={() => setEditingField("title")}
                  >
                    {title || <span className="text-stone-500">Klikk for å skrive tittel...</span>}
                  </h1>
                )}
              </div>

              <div className="flex items-center gap-4 text-sm text-stone-500 mb-6 pb-6 border-b border-stone-100">
                <span className="flex items-center gap-1">
                  <Clock size={13} />
                  {new Date().toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" })}
                </span>
                <span>
                  {Math.max(1, Math.ceil(content.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(w => w.length > 0).length / 200))} min lesing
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
                    placeholder="Skriv ingress her..."
                    rows={3}
                    data-testid="input-live-excerpt"
                  />
                ) : (
                  <p 
                    className="text-xl text-stone-600 cursor-text hover:bg-stone-50 rounded-none px-3 -mx-3 py-2 transition-colors leading-relaxed font-serif italic"
                    onClick={() => setEditingField("excerpt")}
                  >
                    {excerpt || <span className="text-stone-500 not-italic">Klikk for å skrive ingress...</span>}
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
                        Endre bilde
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
                          <><RefreshCw size={12} className="mr-1 animate-spin" /> Regenererer...</>
                        ) : (
                          <><RefreshCw size={12} className="mr-1" /> Regenerer bilder</>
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
                      <span className="text-sm text-stone-500">Klikk for å legge til hovedbilde</span>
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
                          <><RefreshCw size={12} className="mr-1.5 animate-spin" /> Genererer bilder...</>
                        ) : (
                          <><Sparkles size={12} className="mr-1.5" /> Generer bilder automatisk</>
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
                  placeholder="Begynn å skrive artikkelinnhold her... Bruk / for blokk-meny"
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
