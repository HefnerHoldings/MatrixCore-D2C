import { useState, useRef, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft, Save, Eye, RefreshCw,
  ChevronDown, Image, Tag, Link2,
  Sparkles, BarChart3,
  Wand2, Check, X, AlertCircle, Settings,
  Heading1, Heading2, Heading3, Pilcrow, Quote, List, ListOrdered,
  Minus, ImageIcon, MessageSquare, ListCollapse, Megaphone,
  PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen,
  Globe, ExternalLink
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { RichTextEditor, RichTextEditorHandle } from "@/components/RichTextEditor";

interface PageStudioProps {
  page: { path: string; name: string; description: string };
  seoData: {
    id?: string;
    path: string;
    title?: string | null;
    content?: string | null;
    metaTitle?: string | null;
    metaDescription?: string | null;
    keywords?: string | null;
    canonicalUrl?: string | null;
    ogTitle?: string | null;
    ogDescription?: string | null;
    ogImage?: string | null;
    seoScore?: number | null;
  } | null;
  onClose: () => void;
  onSave: () => void;
}

type RightTab = "seo" | "innstillinger";

export function PageStudio({ page, seoData, onClose, onSave }: PageStudioProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [content, setContent] = useState(seoData?.content || "");
  const [metaTitle, setMetaTitle] = useState(seoData?.metaTitle || "");
  const [metaDescription, setMetaDescription] = useState(seoData?.metaDescription || "");
  const [keywords, setKeywords] = useState(seoData?.keywords || "");
  const [canonicalUrl, setCanonicalUrl] = useState(seoData?.canonicalUrl || "");
  const [ogTitle, setOgTitle] = useState(seoData?.ogTitle || "");
  const [ogDescription, setOgDescription] = useState(seoData?.ogDescription || "");
  const [ogImage, setOgImage] = useState(seoData?.ogImage || "");

  const [isSaving, setIsSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const [showLeftPanel, setShowLeftPanel] = useState(false);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [rightTab, setRightTab] = useState<RightTab>("seo");

  const [aiPrompt, setAiPrompt] = useState("");
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);

  const [showImageModal, setShowImageModal] = useState(false);
  const [mediaPage, setMediaPage] = useState(0);
  const MEDIA_PER_PAGE = 12;

  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const toggleSection = (key: string) => setCollapsedSections(prev => ({ ...prev, [key]: !prev[key] }));

  const editorRef = useRef<RichTextEditorHandle>(null);

  const { data: mediaAssets = [] } = useQuery<any[]>({
    queryKey: ["/api/media"],
  });

  const handleContentChange = (newContent: string) => {
    setContent(newContent);
    setHasUnsavedChanges(true);
  };

  const markUnsaved = () => setHasUnsavedChanges(true);

  const calculateSeoScore = useCallback(() => {
    let score = 0;
    const checks: { label: string; passed: boolean; warning?: boolean }[] = [];
    const primaryKeyword = keywords.split(",")[0]?.trim().toLowerCase() || "";

    if (metaTitle && metaTitle.length >= 10 && metaTitle.length <= 60) {
      score += 20;
      checks.push({ label: t("pageStudio.seo.checks.metaTitleOk", "Meta-tittel OK (10-60 tegn)"), passed: true });
    } else {
      checks.push({ label: t("pageStudio.seo.checks.metaTitleBad", "Meta-tittel mangler eller feil lengde"), passed: false });
    }

    if (metaDescription && metaDescription.length >= 120 && metaDescription.length <= 160) {
      score += 20;
      checks.push({ label: t("pageStudio.seo.checks.metaDescOk", "Meta-beskrivelse OK"), passed: true });
    } else if (metaDescription && metaDescription.length > 0) {
      score += 10;
      checks.push({ label: t("pageStudio.seo.checks.metaDescWrongLength", "Meta-beskrivelse feil lengde"), passed: false, warning: true });
    } else {
      checks.push({ label: t("pageStudio.seo.checks.metaDescMissing", "Mangler meta-beskrivelse"), passed: false });
    }

    if (primaryKeyword) {
      score += 10;
      checks.push({ label: t("pageStudio.seo.checks.keywordSet", t("pageStudio:soekeordDefinert")), passed: true });
    } else {
      checks.push({ label: t("pageStudio.seo.checks.keywordMissing", t("pageStudio:manglerSoekeord")), passed: false });
    }

    if (ogTitle) {
      score += 10;
      checks.push({ label: t("pageStudio.seo.checks.ogTitleSet", "OG-tittel satt"), passed: true });
    } else {
      checks.push({ label: t("pageStudio.seo.checks.ogTitleMissing", "Mangler OG-tittel"), passed: false });
    }

    if (ogDescription) {
      score += 10;
      checks.push({ label: t("pageStudio.seo.checks.ogDescSet", "OG-beskrivelse satt"), passed: true });
    } else {
      checks.push({ label: t("pageStudio.seo.checks.ogDescMissing", "Mangler OG-beskrivelse"), passed: false });
    }

    const textContent = content.replace(/<[^>]*>/g, ' ');
    const words = textContent.split(/\s+/).filter(w => w.length > 0);
    if (words.length >= 200) {
      score += 15;
      checks.push({ label: t("pageStudio.seo.checks.contentOk", "Innhold OK ({{count}} ord)", { count: words.length }), passed: true });
    } else if (words.length > 50) {
      score += 8;
      checks.push({ label: t("pageStudio.seo.checks.contentShort", "Kort innhold ({{count}} ord)", { count: words.length }), passed: false, warning: true });
    } else {
      checks.push({ label: t("pageStudio.seo.checks.contentMissing", "Mangler innhold"), passed: false });
    }

    if (content.includes("<h2")) {
      score += 15;
      checks.push({ label: t("pageStudio.seo.checks.hasSubheadings", "Har underoverskrifter"), passed: true });
    } else {
      checks.push({ label: t("pageStudio.seo.checks.noSubheadings", "Mangler underoverskrifter"), passed: false });
    }

    return { score: Math.min(score, 100), checks };
  }, [metaTitle, metaDescription, keywords, ogTitle, ogDescription, content, t]);

  const countKeywordUsage = useCallback((keyword: string) => {
    const textContent = (content.replace(/<[^>]*>/g, ' ')).toLowerCase();
    const lowerKeyword = keyword.toLowerCase().trim();
    if (!lowerKeyword) return { count: 0, density: 0 };
    const regex = new RegExp(lowerKeyword, "gi");
    const matches = textContent.match(regex);
    const count = matches ? matches.length : 0;
    const wordCount = textContent.split(/\s+/).filter(w => w.length > 0).length;
    const density = wordCount > 0 ? (count / wordCount) * 100 : 0;
    return { count, density };
  }, [content]);

  const keywordList = keywords.split(",").map(k => k.trim()).filter(k => k.length > 0);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const { score } = calculateSeoScore();
      const body = {
        path: page.path,
        title: page.name,
        content,
        metaTitle: metaTitle || null,
        metaDescription: metaDescription || null,
        keywords: keywords || null,
        canonicalUrl: canonicalUrl || null,
        ogTitle: ogTitle || null,
        ogDescription: ogDescription || null,
        ogImage: ogImage || null,
        seoScore: score,
      };

      await apiRequest("POST", "/api/seo", body);

      setLastSaved(new Date());
      setHasUnsavedChanges(false);
      queryClient.invalidateQueries({ queryKey: ["seo-pages"] });

      toast({
        title: t("pageStudio.toast.saved", "Lagret"),
        description: t("pageStudio.toast.savedDesc", "Sideinnholdet er lagret."),
      });

      onSave();
    } catch (error) {
      toast({
        title: t("pageStudio.toast.error", "Feil"),
        description: t("pageStudio.toast.saveError", "Kunne ikke lagre siden."),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleAiAssist = async (action: string) => {
    setIsGeneratingAi(true);
    try {
      let prompt = "";
      switch (action) {
        case "write":
          prompt = `Skriv et avsnitt om: ${aiPrompt}`;
          break;
        case "improve":
          prompt = t("pageStudio:forbedreDenneTekstenGjoerDen", { contentsubstring0500: content.substring(0, 500) });
          break;
        case "shorter":
          prompt = t("pageStudio:gjoerDenneTekstenKortereOg", { contentsubstring0500: content.substring(0, 500) });
          break;
        case "longer":
          prompt = `Utvid denne teksten med mer detaljer: ${content.substring(0, 500)}`;
          break;
        default:
          prompt = aiPrompt;
      }

      const response = await apiRequest("POST", "/api/ai/generate", {
        topic: prompt,
        keywords: keywords,
        length: "medium",
      });

      const result = await response.json();
      if (result.content) {
        const htmlContent = result.content
          .split('\n\n')
          .filter((p: string) => p.trim())
          .map((p: string) => `<p>${p.trim()}</p>`)
          .join('');
        handleContentChange(content + htmlContent);
        toast({ title: t("pageStudio.toast.aiGenerated", "AI-tekst generert"), description: t("pageStudio.toast.aiGeneratedDesc", "Ny tekst er lagt til.") });
      }
    } catch (error) {
      toast({
        title: t("pageStudio.toast.error", "Feil"),
        description: t("pageStudio.toast.aiError", "Kunne ikke generere AI-tekst."),
        variant: "destructive",
      });
    } finally {
      setIsGeneratingAi(false);
      setAiPrompt("");
    }
  };

  const { score: seoScore, checks: seoChecks } = calculateSeoScore();

  const paginatedMedia = mediaAssets.slice(mediaPage * MEDIA_PER_PAGE, (mediaPage + 1) * MEDIA_PER_PAGE);

  const BLOCK_ITEMS = [
    { icon: Pilcrow, label: t("pageStudio.blocks.items.paragraph", "Avsnitt"), action: () => { editorRef.current?.getEditor()?.chain().focus().setParagraph().run(); } },
    { icon: Heading1, label: t("pageStudio.blocks.items.heading1", "Overskrift 1"), action: () => { editorRef.current?.getEditor()?.chain().focus().toggleHeading({ level: 1 }).run(); } },
    { icon: Heading2, label: t("pageStudio.blocks.items.heading2", "Overskrift 2"), action: () => { editorRef.current?.getEditor()?.chain().focus().toggleHeading({ level: 2 }).run(); } },
    { icon: Heading3, label: t("pageStudio.blocks.items.heading3", "Overskrift 3"), action: () => { editorRef.current?.getEditor()?.chain().focus().toggleHeading({ level: 3 }).run(); } },
    { icon: ImageIcon, label: t("pageStudio.blocks.items.image", "Bilde"), action: () => setShowImageModal(true) },
    { icon: Quote, label: t("pageStudio.blocks.items.quote", "Sitat"), action: () => { editorRef.current?.getEditor()?.chain().focus().toggleBlockquote().run(); } },
    { icon: List, label: t("pageStudio.blocks.items.bulletList", "Punktliste"), action: () => { editorRef.current?.getEditor()?.chain().focus().toggleBulletList().run(); } },
    { icon: ListOrdered, label: t("pageStudio.blocks.items.orderedList", "Nummerert liste"), action: () => { editorRef.current?.getEditor()?.chain().focus().toggleOrderedList().run(); } },
    { icon: Minus, label: t("pageStudio.blocks.items.divider", "Skillelinje"), action: () => { editorRef.current?.getEditor()?.chain().focus().setHorizontalRule().run(); } },
    { icon: MessageSquare, label: t("pageStudio.blocks.items.callout", "Callout"), action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent({ type: "callout", attrs: { type: "info", title: "", content: "" } }).run(); } },
    { icon: ListCollapse, label: t("pageStudio.blocks.items.accordion", "Accordion"), action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent({ type: "accordionWidget", attrs: { items: [{ title: "", content: "" }] } }).run(); } },
    { icon: Megaphone, label: t("pageStudio.blocks.items.ctaBlock", "CTA-blokk"), action: () => { editorRef.current?.getEditor()?.chain().focus().insertContent({ type: "ctaWidget", attrs: { title: "", description: "", buttonText: t("pageStudio.blocks.ctaButtonDefault", "Les mer"), buttonUrl: "", style: "primary" } }).run(); } },
  ];

  const SectionHeader = ({ id, label, icon: Icon, defaultOpen = true }: { id: string; label: string; icon: any; defaultOpen?: boolean }) => {
    const isCollapsed = collapsedSections[id] ?? !defaultOpen;
    return (
      <button
        onClick={() => toggleSection(id)}
        className="flex items-center justify-between w-full py-2 text-xs font-medium text-stone-600 hover:text-stone-800 transition-colors"
        data-testid={`toggle-section-${id}`}
      >
        <span className="flex items-center gap-1.5">
          {Icon && <Icon size={12} />}
          {label}
        </span>
        <ChevronDown size={12} className={`transition-transform ${isCollapsed ? "-rotate-90" : ""}`} />
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-100 flex flex-col">
      <div className="h-12 bg-[#1C1C1C] text-white flex items-center justify-between px-3 shrink-0">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            className="text-white hover:bg-white/10 h-8 px-2"
            data-testid="button-back-to-pages"
          >
            <ArrowLeft size={16} className="mr-1" />
            <span className="text-sm">{t("common.back", "Tilbake")}</span>
          </Button>

          <div className="w-px h-5 bg-white/20" />

          <span className="text-sm font-medium text-white truncate max-w-[200px]" data-testid="text-page-name">
            {page.name}
          </span>
          <span className="text-xs text-stone-500 font-mono" data-testid="text-page-path">
            {page.path}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs text-stone-500">
          {hasUnsavedChanges && <span className="text-stone-400 text-xs" data-testid="text-unsaved-indicator">{t("pageStudio.header.unsaved", "Ulagret")}</span>}
          {lastSaved && (
            <span className="text-xs">{t("pageStudio.header.savedAt", "Lagret {{time}}", { time: lastSaved.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" }) })}</span>
          )}
          {isSaving && (
            <span className="flex items-center gap-1 text-xs">
              <RefreshCw size={12} className="animate-spin" />
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowLeftPanel(!showLeftPanel)}
            className="text-white hover:bg-white/10 h-8 w-8 p-0"
            title={showLeftPanel ? t("pageStudio.header.hideBlocks", "Skjul blokker") : t("pageStudio.header.showBlocks", "Vis blokker")}
            data-testid="button-toggle-left-panel"
          >
            {showLeftPanel ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowRightPanel(!showRightPanel)}
            className="text-white hover:bg-white/10 h-8 w-8 p-0"
            title={showRightPanel ? t("pageStudio.header.hidePanel", "Skjul panel") : t("pageStudio.header.showPanel", "Vis panel")}
            data-testid="button-toggle-right-panel"
          >
            {showRightPanel ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          </Button>

          <div className="w-px h-5 bg-white/20" />

          <Button
            variant="ghost"
            size="sm"
            className="text-white hover:bg-white/10 h-8 px-2 text-xs"
            onClick={() => window.open(page.path, "_blank")}
            data-testid="button-preview-page"
          >
            <Eye size={14} className="mr-1" />
            {t("pageStudio.header.view", "Vis")}
          </Button>

          <Button
            size="sm"
            onClick={handleSave}
            disabled={isSaving}
            className="bg-stone-900 hover:bg-stone-800 text-white h-8 px-3 text-xs font-medium"
            data-testid="button-save-page"
          >
            <Save size={14} className="mr-1" />
            {t("common.save", "Lagre")}
          </Button>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        <AnimatePresence>
          {showLeftPanel && (
            <motion.aside
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 220, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="bg-white border-r border-stone-200 flex flex-col overflow-hidden shrink-0"
            >
              <div className="p-3 border-b border-stone-100">
                <h3 className="text-xs font-semibold text-stone-500 uppercase tracking-wider">{t("pageStudio.blocks.title", "Blokker")}</h3>
              </div>
              <div className="p-2 overflow-y-auto flex-1">
                <div className="grid grid-cols-2 gap-1">
                  {BLOCK_ITEMS.map((item, i) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={i}
                        onClick={item.action}
                        className="flex flex-col items-center gap-1.5 p-3 hover:bg-stone-50 text-stone-600 hover:text-stone-900 transition-colors border border-transparent hover:border-stone-200"
                        title={item.label}
                        data-testid={`button-block-${item.label.toLowerCase().replace(/\s/g, '-')}`}
                      >
                        <Icon size={18} />
                        <span className="text-[10px] leading-tight text-center">{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 pt-3 border-t border-stone-100">
                  <h4 className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2 px-1">{t("pageStudio.media.title", "Media")}</h4>
                  <div className="grid grid-cols-3 gap-1">
                    {paginatedMedia.slice(0, 9).map((asset: any) => (
                      <button
                        key={asset.id}
                        className="aspect-square border border-stone-200 overflow-hidden hover:border-stone-900 transition-colors"
                        onClick={() => {
                          const editor = editorRef.current?.getEditor();
                          if (editor) {
                            editor.chain().focus().setImage({ src: asset.url, alt: asset.altText || "" }).run();
                            setHasUnsavedChanges(true);
                          }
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
                      className="w-full mt-2 text-xs text-stone-600 hover:underline text-center py-1"
                      data-testid="button-show-all-media"
                    >
                      {t("pageStudio.media.seeAll", "Se alle ({{count}})", { count: mediaAssets.length })}
                    </button>
                  )}
                </div>
              </div>
            </motion.aside>
          )}
        </AnimatePresence>

        <main className="flex-1 bg-stone-100 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto">
            <div className="max-w-3xl mx-auto py-8 px-6">
              <article className="bg-white border border-stone-200 overflow-hidden">
                <div className="p-8 sm:p-12 text-[#1C1C1C]" style={{ color: '#1C1C1C' }}>
                  <h1
                    className="text-4xl font-serif font-bold text-[#1C1C1C] mb-2 leading-tight"
                    data-testid="text-page-title"
                  >
                    {page.name}
                  </h1>
                  <p className="text-sm text-stone-500 mb-8" data-testid="text-page-description">
                    {page.description}
                  </p>

                  <div className="border-t border-stone-200 pt-8" data-testid="input-live-content">
                    <RichTextEditor
                      ref={editorRef}
                      content={content}
                      onChange={handleContentChange}
                      placeholder={t("pageStudio.editor.placeholder", t("pageStudio:begynnAaSkriveSideinnholdHer"))}
                      inline={true}
                    />
                  </div>
                </div>
              </article>
            </div>
          </div>
        </main>

        <AnimatePresence>
          {showRightPanel && (
            <motion.aside
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 280, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="bg-white border-l border-stone-200 flex flex-col overflow-hidden shrink-0"
            >
              <div className="flex border-b border-stone-200 shrink-0">
                {([
                  { id: "seo" as RightTab, label: t("pageStudio.tabs.seo", "SEO"), icon: BarChart3 },
                  { id: t("pageStudio:innstillinger") as RightTab, label: t("pageStudio.tabs.settings", "Innstillinger"), icon: Settings },
                ]).map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setRightTab(tab.id)}
                      className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium transition-colors border-b-2 ${
                        rightTab === tab.id
                          ? "border-stone-900 text-stone-900"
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
                {rightTab === "seo" && (
                  <div>
                    <div>
                      <SectionHeader id="seo-score" label={t("pageStudio.seo.scoreTitle", "SEO Score")} icon={BarChart3} />
                      {!(collapsedSections["seo-score"]) && (
                        <div className="pb-3">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-medium text-stone-600">{t("pageStudio.seo.scoreTitle", "SEO Score")}</span>
                            <span className={`text-lg font-bold ${seoScore >= 70 ? "text-[#D4AF37]" : seoScore >= 40 ? "text-stone-500" : "text-stone-500"}`} data-testid="text-seo-score">
                              {seoScore}
                            </span>
                          </div>
                          <div className="h-1.5 bg-stone-100 overflow-hidden">
                            <div
                              className={`h-full transition-all ${seoScore >= 70 ? "bg-[#D4AF37]" : seoScore >= 40 ? "bg-stone-400" : "bg-stone-500"}`}
                              style={{ width: `${seoScore}%` }}
                            />
                          </div>
                          <div className="space-y-1 mt-3">
                            {seoChecks.map((check, i) => (
                              <div key={i} className="flex items-start gap-1.5 text-xs py-0.5" data-testid={`seo-check-${i}`}>
                                {check.passed ? (
                                  <Check size={12} className="text-[#D4AF37] mt-0.5 shrink-0" />
                                ) : check.warning ? (
                                  <AlertCircle size={12} className="text-stone-400 mt-0.5 shrink-0" />
                                ) : (
                                  <X size={12} className="text-stone-500 mt-0.5 shrink-0" />
                                )}
                                <span className="text-stone-600">{check.label}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="border-t border-stone-100">
                      <SectionHeader id="seo-keywords" label={t("pageStudio.seo.keywords", t("pageStudio:noekkelord"))} icon={Tag} />
                      {!(collapsedSections["seo-keywords"]) && (
                        <div className="pb-3">
                          {keywordList.length > 0 ? (
                            keywordList.map((kw, i) => {
                              const { count, density } = countKeywordUsage(kw);
                              const passed = count >= 3;
                              const idealDensity = density >= 0.5 && density <= 2.5;
                              return (
                                <div key={i} className="flex items-center justify-between text-xs py-1" data-testid={`keyword-density-${i}`}>
                                  <span className="text-stone-700">{kw}</span>
                                  <div className="flex items-center gap-2">
                                    <span className={passed ? "text-[#D4AF37]" : "text-stone-500"}>{count}x</span>
                                    <span className={`${idealDensity ? "text-[#D4AF37]" : "text-stone-500"}`}>
                                      {density.toFixed(1)}%
                                    </span>
                                  </div>
                                </div>
                              );
                            })
                          ) : (
                            <p className="text-xs text-stone-500">{t("pageStudio.seo.keywordsEmpty", t("pageStudio:leggTilNoekkelordIInnstillinger"))}</p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="border-t border-stone-100">
                      <SectionHeader id="seo-ai" label={t("pageStudio.ai.title", "AI-assistent")} icon={Sparkles} />
                      {!(collapsedSections["seo-ai"]) && (
                        <div className="pb-3 space-y-2">
                          <div className="flex gap-1">
                            <Input
                              value={aiPrompt}
                              onChange={(e) => setAiPrompt(e.target.value)}
                              placeholder={t("pageStudio.ai.promptPlaceholder", "Beskriv hva du vil skrive om...")}
                              className="text-xs h-8"
                              data-testid="input-ai-prompt"
                              onKeyDown={(e) => e.key === "Enter" && aiPrompt && handleAiAssist("write")}
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-xs h-7"
                              onClick={() => handleAiAssist("write")}
                              disabled={isGeneratingAi || !aiPrompt}
                              data-testid="button-ai-write"
                            >
                              {isGeneratingAi ? <RefreshCw size={10} className="mr-1 animate-spin" /> : <Wand2 size={10} className="mr-1" />}
                              {t("pageStudio.ai.write", "Skriv")}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-xs h-7"
                              onClick={() => handleAiAssist("improve")}
                              disabled={isGeneratingAi || !content}
                              data-testid="button-ai-improve"
                            >
                              <Sparkles size={10} className="mr-1" />
                              {t("pageStudio.ai.improve", "Forbedre")}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-xs h-7"
                              onClick={() => handleAiAssist("shorter")}
                              disabled={isGeneratingAi || !content}
                              data-testid="button-ai-shorter"
                            >
                              {t("pageStudio.ai.shorter", "Kortere")}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-xs h-7"
                              onClick={() => handleAiAssist("longer")}
                              disabled={isGeneratingAi || !content}
                              data-testid="button-ai-longer"
                            >
                              {t("pageStudio.ai.longer", "Lengre")}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {rightTab === "innstillinger" && (
                  <div>
                    <div>
                      <SectionHeader id="meta-fields" label={t("pageStudio.meta.title", "Meta-felt")} icon={Tag} />
                      {!(collapsedSections["meta-fields"]) && (
                        <div className="pb-3 space-y-3">
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <Label className="text-xs text-stone-500">{t("pageStudio.meta.metaTitle", "Meta-tittel")}</Label>
                              <span className={`text-[10px] ${metaTitle.length > 60 ? "text-stone-500" : "text-stone-500"}`} data-testid="counter-meta-title">
                                {metaTitle.length}/60
                              </span>
                            </div>
                            <Input
                              value={metaTitle}
                              onChange={(e) => { setMetaTitle(e.target.value); markUnsaved(); }}
                              placeholder={t("pageStudio.meta.metaTitlePlaceholder", t("pageStudio:sidetittelForSoekemotorer"))}
                              className="text-xs h-8"
                              data-testid="input-meta-title"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <Label className="text-xs text-stone-500">{t("pageStudio.meta.metaDescription", "Meta-beskrivelse")}</Label>
                              <span className={`text-[10px] ${metaDescription.length > 160 ? "text-stone-500" : "text-stone-500"}`} data-testid="counter-meta-description">
                                {metaDescription.length}/160
                              </span>
                            </div>
                            <Textarea
                              value={metaDescription}
                              onChange={(e) => { setMetaDescription(e.target.value); markUnsaved(); }}
                              placeholder={t("pageStudio.meta.metaDescriptionPlaceholder", "Kort beskrivelse av siden")}
                              rows={3}
                              className="text-xs"
                              data-testid="input-meta-description"
                            />
                          </div>
                          <div>
                            <Label className="text-xs text-stone-500 block mb-1">{t("pageStudio.meta.keywords", t("pageStudio:soekeord"))}</Label>
                            <Input
                              value={keywords}
                              onChange={(e) => { setKeywords(e.target.value); markUnsaved(); }}
                              placeholder={t("pageStudio.meta.keywordsPlaceholder", t("pageStudio:soekeord1Soekeord2Soekeord3"))}
                              className="text-xs h-8"
                              data-testid="input-keywords"
                            />
                            <p className="text-[10px] text-stone-500 mt-0.5">{t("pageStudio.meta.keywordsHelp", t("pageStudio:kommaseparerteSoekeord"))}</p>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="border-t border-stone-100">
                      <SectionHeader id="canonical" label={t("pageStudio.canonical.title", "Canonical URL")} icon={Link2} />
                      {!(collapsedSections["canonical"]) && (
                        <div className="pb-3">
                          <Input
                            value={canonicalUrl}
                            onChange={(e) => { setCanonicalUrl(e.target.value); markUnsaved(); }}
                            placeholder={t("pageStudio.canonical.placeholder", "https://example.com/side")}
                            className="text-xs h-8"
                            data-testid="input-canonical-url"
                          />
                        </div>
                      )}
                    </div>

                    <div className="border-t border-stone-100">
                      <SectionHeader id="open-graph" label={t("pageStudio.og.title", "Open Graph")} icon={Globe} />
                      {!(collapsedSections["open-graph"]) && (
                        <div className="pb-3 space-y-3">
                          <div>
                            <Label className="text-xs text-stone-500 block mb-1">{t("pageStudio.og.ogTitle", "OG-tittel")}</Label>
                            <Input
                              value={ogTitle}
                              onChange={(e) => { setOgTitle(e.target.value); markUnsaved(); }}
                              placeholder={t("pageStudio.og.ogTitlePlaceholder", t("pageStudio:tittelForDelingPaaSosiale"))}
                              className="text-xs h-8"
                              data-testid="input-og-title"
                            />
                          </div>
                          <div>
                            <Label className="text-xs text-stone-500 block mb-1">{t("pageStudio.og.ogDescription", "OG-beskrivelse")}</Label>
                            <Textarea
                              value={ogDescription}
                              onChange={(e) => { setOgDescription(e.target.value); markUnsaved(); }}
                              placeholder={t("pageStudio.og.ogDescriptionPlaceholder", "Beskrivelse for deling")}
                              rows={2}
                              className="text-xs"
                              data-testid="input-og-description"
                            />
                          </div>
                          <div>
                            <Label className="text-xs text-stone-500 block mb-1">{t("pageStudio.og.ogImage", "OG-bilde URL")}</Label>
                            <Input
                              value={ogImage}
                              onChange={(e) => { setOgImage(e.target.value); markUnsaved(); }}
                              placeholder={t("pageStudio.og.ogImagePlaceholder", "https://example.com/bilde.jpg")}
                              className="text-xs h-8"
                              data-testid="input-og-image"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="border-t border-stone-100">
                      <SectionHeader id="google-preview" label={t("pageStudio.googlePreview.title", t("pageStudio:googleForhaandsvisning"))} icon={Eye} />
                      {!(collapsedSections["google-preview"]) && (
                        <div className="pb-3">
                          <div className="bg-white border border-stone-200 p-3">
                            <p className="text-sm text-stone-700 hover:underline cursor-pointer leading-snug truncate" data-testid="preview-google-title">
                              {metaTitle || t("pageStudio.googlePreview.fallbackTitle", "{{name}} – Royal Tan", { name: page.name })}
                            </p>
                            <p className="text-xs text-stone-700 mt-0.5 truncate" data-testid="preview-google-url">
                              https://royaltan.no{page.path}
                            </p>
                            <p className="text-xs text-stone-600 mt-1 line-clamp-2" data-testid="preview-google-description">
                              {metaDescription || page.description}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      <Dialog open={showImageModal} onOpenChange={setShowImageModal}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("pageStudio.imageModal.title", "Velg bilde")}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-4 gap-2 max-h-[400px] overflow-y-auto">
            {mediaAssets.map((asset: any) => (
              <button
                key={asset.id}
                className="aspect-square border border-stone-200 overflow-hidden hover:border-stone-900 transition-colors"
                onClick={() => {
                  const editor = editorRef.current?.getEditor();
                  if (editor) {
                    editor.chain().focus().setImage({ src: asset.url, alt: asset.altText || "" }).run();
                    setHasUnsavedChanges(true);
                  }
                  setShowImageModal(false);
                }}
                data-testid={`button-modal-media-${asset.id}`}
              >
                <img src={asset.url} alt={asset.altText || ""} className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowImageModal(false)} data-testid="button-close-image-modal">
              {t("common.close", "Lukk")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
