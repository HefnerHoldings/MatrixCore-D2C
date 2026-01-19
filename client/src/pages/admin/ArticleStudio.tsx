import { useState, useEffect, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { 
  ArrowLeft, Save, Eye, Send, Smartphone, Tablet, Monitor,
  ChevronDown, ChevronRight, Image, FileText, Tag, Link2,
  Sparkles, Search, BarChart3, Type, AlignLeft,
  Plus, Wand2, RefreshCw,
  Check, X, AlertCircle
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { RichTextEditor } from "@/components/RichTextEditor";
import type { Category } from "@shared/schema";

interface ArticleInput {
  id?: string;
  title: string;
  slug: string;
  excerpt?: string | null;
  content: string;
  metaTitle?: string | null;
  metaDescription?: string | null;
  keywords?: string | null;
  status?: string;
  categoryId?: string | null;
  featuredImageUrl?: string | null;
  featuredImageAlt?: string | null;
}

interface ArticleStudioProps {
  article: ArticleInput | null;
  onClose: () => void;
  onSave: () => void;
}

type ViewMode = "mobile" | "tablet" | "desktop";

const convertMarkdownToHtml = (text: string): string => {
  if (!text) return "";
  if (text.trim().startsWith('<')) return text;
  
  let html = text
    .replace(/^### (.*$)/gim, '<h3>$1</h3>')
    .replace(/^## (.*$)/gim, '<h2>$1</h2>')
    .replace(/^# (.*$)/gim, '<h1>$1</h1>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/^> (.*$)/gim, '<blockquote>$1</blockquote>')
    .replace(/^- (.*$)/gim, '<li>$1</li>');
  
  const lines = html.split('\n\n');
  html = lines.map(line => {
    const trimmed = line.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('<h') || trimmed.startsWith('<blockquote') || trimmed.startsWith('<li') || trimmed.startsWith('<ul') || trimmed.startsWith('<ol')) {
      return trimmed;
    }
    return `<p>${trimmed.replace(/\n/g, '<br/>')}</p>`;
  }).join('');
  
  return html;
};

export function ArticleStudio({ article, onClose, onSave }: ArticleStudioProps) {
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
  
  const [viewMode, setViewMode] = useState<ViewMode>("desktop");
  const [editingField, setEditingField] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  
  const [structureOpen, setStructureOpen] = useState(true);
  const [metadataOpen, setMetadataOpen] = useState(true);
  const [mediaOpen, setMediaOpen] = useState(true);
  const [aiImageOpen, setAiImageOpen] = useState(false);
  
  const [aiAssistantOpen, setAiAssistantOpen] = useState(true);
  const [seoOpen, setSeoOpen] = useState(true);
  const [keywordsOpen, setKeywordsOpen] = useState(true);
  const [linksOpen, setLinksOpen] = useState(false);
  
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiImagePrompt, setAiImagePrompt] = useState("");
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["/api/categories"],
  });

  const { data: mediaAssets = [] } = useQuery<any[]>({
    queryKey: ["/api/media"],
  });

  const generateSlug = (text: string) => {
    return text
      .toLowerCase()
      .replace(/[æ]/g, "ae")
      .replace(/[ø]/g, "o")
      .replace(/[å]/g, "a")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
  };

  useEffect(() => {
    if (!article && title && !slug) {
      setSlug(generateSlug(title));
    }
  }, [title, article, slug]);

  const calculateSeoScore = useCallback(() => {
    let score = 0;
    const checks: { label: string; passed: boolean; warning?: boolean }[] = [];

    if (title && title.length >= 10 && title.length <= 70) {
      score += 20;
      checks.push({ label: "Tittel OK", passed: true });
    } else {
      checks.push({ label: "Tittel mangler eller feil lengde", passed: false });
    }

    if (slug && slug.length > 3) {
      score += 10;
      checks.push({ label: "URL OK", passed: true });
    } else {
      checks.push({ label: "URL mangler", passed: false });
    }

    if (metaDescription && metaDescription.length >= 120 && metaDescription.length <= 160) {
      score += 20;
      checks.push({ label: "Meta-beskrivelse OK", passed: true });
    } else if (metaDescription && metaDescription.length > 0) {
      score += 10;
      checks.push({ label: "Meta-beskrivelse feil lengde", passed: false, warning: true });
    } else {
      checks.push({ label: "Mangler meta-beskrivelse", passed: false });
    }

    if (featuredImageUrl && featuredImageAlt) {
      score += 15;
      checks.push({ label: "Bilde med alt-tekst", passed: true });
    } else if (featuredImageUrl) {
      score += 5;
      checks.push({ label: "Bilde mangler alt-tekst", passed: false, warning: true });
    } else {
      checks.push({ label: "Mangler hovedbilde", passed: false });
    }

    const wordCount = content.split(/\s+/).filter(w => w.length > 0).length;
    if (wordCount >= 800) {
      score += 20;
      checks.push({ label: `Lengde OK (${wordCount} ord)`, passed: true });
    } else if (wordCount >= 400) {
      score += 10;
      checks.push({ label: `Litt kort (${wordCount} ord)`, passed: false, warning: true });
    } else {
      checks.push({ label: `For kort (${wordCount} ord)`, passed: false });
    }

    if (content.includes("<h2") || content.includes("## ")) {
      score += 15;
      checks.push({ label: "Har underoverskrifter", passed: true });
    } else {
      checks.push({ label: "Mangler underoverskrifter", passed: false });
    }

    return { score, checks };
  }, [title, slug, metaDescription, featuredImageUrl, featuredImageAlt, content]);

  const countKeywordUsage = useCallback((keyword: string) => {
    const lowerContent = (title + " " + excerpt + " " + content).toLowerCase();
    const lowerKeyword = keyword.toLowerCase().trim();
    if (!lowerKeyword) return 0;
    const regex = new RegExp(lowerKeyword, "gi");
    const matches = lowerContent.match(regex);
    return matches ? matches.length : 0;
  }, [title, excerpt, content]);

  const keywordList = keywords.split(",").map(k => k.trim()).filter(k => k.length > 0);

  const handleSave = async (newStatus?: string) => {
    setIsSaving(true);
    try {
      const articleData = {
        title,
        slug,
        excerpt,
        content,
        metaTitle: metaTitle || title,
        metaDescription,
        keywords,
        categoryId: categoryId || null,
        status: newStatus || status,
        featuredImageUrl,
        featuredImageAlt,
        publishedAt: (newStatus === "published" || status === "published") ? new Date().toISOString() : null,
      };

      if (article?.id) {
        await apiRequest("PUT", `/api/articles/${article.id}`, articleData);
      } else {
        await apiRequest("POST", "/api/articles", articleData);
      }

      setLastSaved(new Date());
      queryClient.invalidateQueries({ queryKey: ["/api/articles"] });
      
      toast({
        title: "Lagret",
        description: newStatus === "published" ? "Artikkelen er publisert!" : "Endringene er lagret.",
      });

      if (newStatus === "published") {
        onSave();
      }
    } catch (error) {
      toast({
        title: "Feil",
        description: "Kunne ikke lagre artikkelen.",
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
          prompt = `Forbedre denne teksten, gjør den mer engasjerende: ${content.substring(0, 500)}`;
          break;
        case "shorter":
          prompt = `Gjør denne teksten kortere og mer konsis: ${content.substring(0, 500)}`;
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
        setContent(prev => prev + htmlContent);
        toast({ title: "AI-tekst generert", description: "Ny tekst er lagt til." });
      }
    } catch (error) {
      toast({
        title: "Feil",
        description: "Kunne ikke generere AI-tekst.",
        variant: "destructive",
      });
    } finally {
      setIsGeneratingAi(false);
      setAiPrompt("");
    }
  };

  const { score: seoScore, checks: seoChecks } = calculateSeoScore();

  const getViewWidth = () => {
    switch (viewMode) {
      case "mobile": return "375px";
      case "tablet": return "768px";
      case "desktop": return "100%";
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-100 flex flex-col">
      {/* Top Bar */}
      <div className="h-14 bg-[#1C1C1C] text-white flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-4">
          <Button 
            variant="ghost" 
            size="sm" 
            onClick={onClose}
            className="text-white hover:bg-white/10"
            data-testid="button-back-to-articles"
          >
            <ArrowLeft size={18} className="mr-2" />
            Artikler
          </Button>
          
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-32 bg-white/10 border-white/20 text-white" data-testid="select-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="draft">Utkast</SelectItem>
              <SelectItem value="published">Publisert</SelectItem>
              <SelectItem value="scheduled">Planlagt</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-2 text-sm text-stone-400">
          {lastSaved && (
            <span>Sist lagret: {lastSaved.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}</span>
          )}
          {isSaving && (
            <span className="flex items-center gap-1">
              <RefreshCw size={14} className="animate-spin" />
              Lagrer...
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button 
            variant="ghost" 
            size="sm"
            className="text-white hover:bg-white/10"
            onClick={() => window.open(`/${slug}`, "_blank")}
            data-testid="button-preview"
          >
            <Eye size={18} className="mr-2" />
            Forhåndsvis
          </Button>
          
          <Button 
            variant="outline" 
            size="sm"
            onClick={() => handleSave()}
            disabled={isSaving}
            className="border-white/20 text-white hover:bg-white/10"
            data-testid="button-save-draft"
          >
            <Save size={18} className="mr-2" />
            Lagre
          </Button>
          
          <Button 
            size="sm"
            onClick={() => handleSave("published")}
            disabled={isSaving}
            className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
            data-testid="button-publish"
          >
            <Send size={18} className="mr-2" />
            Publiser
          </Button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Panel - Content & Resources */}
        <aside className="w-72 bg-white border-r border-stone-200 flex flex-col overflow-y-auto">
          <div className="p-4 space-y-2">
            <h3 className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-3">Innhold</h3>
            
            {/* Structure */}
            <Collapsible open={structureOpen} onOpenChange={setStructureOpen}>
              <CollapsibleTrigger className="flex items-center gap-2 w-full text-left text-sm font-medium text-stone-700 hover:text-stone-900 py-2">
                {structureOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <FileText size={16} />
                Struktur
              </CollapsibleTrigger>
              <CollapsibleContent className="ml-6 space-y-1 py-2">
                <button 
                  className="flex items-center gap-2 text-sm text-stone-600 hover:text-[#D4AF37] py-1 w-full text-left"
                  onClick={() => setEditingField("title")}
                  data-testid="button-edit-title"
                >
                  <Type size={14} />
                  Tittel
                  {title && <Check size={12} className="ml-auto text-green-500" />}
                </button>
                <button 
                  className="flex items-center gap-2 text-sm text-stone-600 hover:text-[#D4AF37] py-1 w-full text-left"
                  onClick={() => setEditingField("excerpt")}
                  data-testid="button-edit-excerpt"
                >
                  <AlignLeft size={14} />
                  Ingress
                  {excerpt && <Check size={12} className="ml-auto text-green-500" />}
                </button>
                <button 
                  className="flex items-center gap-2 text-sm text-stone-600 hover:text-[#D4AF37] py-1 w-full text-left"
                  onClick={() => setEditingField("image")}
                  data-testid="button-edit-image"
                >
                  <Image size={14} />
                  Hovedbilde
                  {featuredImageUrl && <Check size={12} className="ml-auto text-green-500" />}
                </button>
                <button 
                  className="flex items-center gap-2 text-sm text-stone-600 hover:text-[#D4AF37] py-1 w-full text-left"
                  onClick={() => setEditingField("content")}
                  data-testid="button-edit-content"
                >
                  <FileText size={14} />
                  Brødtekst
                  {content && <Check size={12} className="ml-auto text-green-500" />}
                </button>
              </CollapsibleContent>
            </Collapsible>

            {/* Metadata */}
            <Collapsible open={metadataOpen} onOpenChange={setMetadataOpen}>
              <CollapsibleTrigger className="flex items-center gap-2 w-full text-left text-sm font-medium text-stone-700 hover:text-stone-900 py-2">
                {metadataOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <Tag size={16} />
                Metadata
              </CollapsibleTrigger>
              <CollapsibleContent className="ml-6 space-y-3 py-2">
                <div>
                  <Label className="text-xs text-stone-500">URL</Label>
                  <Input 
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    className="h-8 text-sm"
                    placeholder="artikkel-url"
                    data-testid="input-slug"
                  />
                </div>
                <div>
                  <Label className="text-xs text-stone-500">Meta-tittel</Label>
                  <Input 
                    value={metaTitle}
                    onChange={(e) => setMetaTitle(e.target.value)}
                    className="h-8 text-sm"
                    placeholder="SEO-tittel"
                    data-testid="input-meta-title"
                  />
                  <p className="text-xs text-stone-400 mt-1">{metaTitle.length}/60</p>
                </div>
                <div>
                  <Label className="text-xs text-stone-500">Meta-beskrivelse</Label>
                  <Textarea 
                    value={metaDescription}
                    onChange={(e) => setMetaDescription(e.target.value)}
                    className="text-sm min-h-[60px]"
                    placeholder="Beskrivelse for søkemotorer..."
                    data-testid="input-meta-description"
                  />
                  <p className="text-xs text-stone-400 mt-1">{metaDescription.length}/160</p>
                </div>
                <div>
                  <Label className="text-xs text-stone-500">Kategori</Label>
                  <Select value={categoryId} onValueChange={setCategoryId}>
                    <SelectTrigger className="h-8 text-sm" data-testid="select-category">
                      <SelectValue placeholder="Velg kategori" />
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map((cat) => (
                        <SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs text-stone-500">Nøkkelord</Label>
                  <Input 
                    value={keywords}
                    onChange={(e) => setKeywords(e.target.value)}
                    className="h-8 text-sm"
                    placeholder="ord1, ord2, ord3"
                    data-testid="input-keywords"
                  />
                </div>
              </CollapsibleContent>
            </Collapsible>

            {/* Media Library */}
            <Collapsible open={mediaOpen} onOpenChange={setMediaOpen}>
              <CollapsibleTrigger className="flex items-center gap-2 w-full text-left text-sm font-medium text-stone-700 hover:text-stone-900 py-2">
                {mediaOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <Image size={16} />
                Media
              </CollapsibleTrigger>
              <CollapsibleContent className="ml-6 py-2">
                <div className="grid grid-cols-3 gap-2">
                  {mediaAssets.slice(0, 6).map((asset: any) => (
                    <button
                      key={asset.id}
                      className="aspect-square rounded border border-stone-200 overflow-hidden hover:border-[#D4AF37] transition-colors"
                      onClick={() => {
                        setFeaturedImageUrl(asset.url);
                        setFeaturedImageAlt(asset.altText || "");
                      }}
                      data-testid={`button-select-media-${asset.id}`}
                    >
                      <img 
                        src={asset.url} 
                        alt={asset.altText || ""} 
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                  <button 
                    className="aspect-square rounded border-2 border-dashed border-stone-300 flex items-center justify-center hover:border-[#D4AF37] transition-colors"
                    data-testid="button-upload-media"
                  >
                    <Plus size={20} className="text-stone-400" />
                  </button>
                </div>
              </CollapsibleContent>
            </Collapsible>

            {/* AI Image Generator */}
            <Collapsible open={aiImageOpen} onOpenChange={setAiImageOpen}>
              <CollapsibleTrigger className="flex items-center gap-2 w-full text-left text-sm font-medium text-stone-700 hover:text-stone-900 py-2">
                {aiImageOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <Wand2 size={16} />
                AI Bilder
              </CollapsibleTrigger>
              <CollapsibleContent className="ml-6 py-2 space-y-2">
                <Textarea
                  value={aiImagePrompt}
                  onChange={(e) => setAiImagePrompt(e.target.value)}
                  placeholder="Beskriv bildet du ønsker..."
                  className="text-sm min-h-[60px]"
                  data-testid="input-ai-image-prompt"
                />
                <Button 
                  size="sm" 
                  className="w-full bg-[#D4AF37] hover:bg-[#C4A030] text-black"
                  disabled={isGeneratingImage || !aiImagePrompt}
                  data-testid="button-generate-image"
                >
                  {isGeneratingImage ? (
                    <>
                      <RefreshCw size={14} className="mr-2 animate-spin" />
                      Genererer...
                    </>
                  ) : (
                    <>
                      <Sparkles size={14} className="mr-2" />
                      Generer bilde
                    </>
                  )}
                </Button>
              </CollapsibleContent>
            </Collapsible>
          </div>
        </aside>

        {/* Center - Live Article Preview */}
        <main className="flex-1 bg-stone-200 flex flex-col overflow-hidden">
          {/* View Mode Toggle */}
          <div className="h-10 bg-stone-100 border-b border-stone-200 flex items-center justify-center gap-2 shrink-0">
            <button
              onClick={() => setViewMode("mobile")}
              className={`p-2 rounded ${viewMode === "mobile" ? "bg-[#D4AF37] text-black" : "text-stone-500 hover:text-stone-700"}`}
              data-testid="button-view-mobile"
            >
              <Smartphone size={18} />
            </button>
            <button
              onClick={() => setViewMode("tablet")}
              className={`p-2 rounded ${viewMode === "tablet" ? "bg-[#D4AF37] text-black" : "text-stone-500 hover:text-stone-700"}`}
              data-testid="button-view-tablet"
            >
              <Tablet size={18} />
            </button>
            <button
              onClick={() => setViewMode("desktop")}
              className={`p-2 rounded ${viewMode === "desktop" ? "bg-[#D4AF37] text-black" : "text-stone-500 hover:text-stone-700"}`}
              data-testid="button-view-desktop"
            >
              <Monitor size={18} />
            </button>
          </div>

          {/* Live Preview */}
          <div className="flex-1 overflow-y-auto p-6 flex justify-center">
            <div 
              className="bg-white rounded-lg shadow-lg overflow-hidden transition-all duration-300"
              style={{ 
                width: getViewWidth(), 
                maxWidth: "100%",
                minHeight: "600px"
              }}
            >
              <article className="p-8">
                {/* Editable Title */}
                <div 
                  className={`group relative mb-4 ${editingField === "title" ? "ring-2 ring-[#D4AF37] rounded" : ""}`}
                  onClick={() => setEditingField("title")}
                >
                  {editingField === "title" ? (
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      onBlur={() => setEditingField(null)}
                      autoFocus
                      className="w-full text-3xl font-serif font-bold text-[#1C1C1C] bg-transparent border-none outline-none"
                      placeholder="Skriv tittel her..."
                      data-testid="input-live-title"
                    />
                  ) : (
                    <h1 className="text-3xl font-serif font-bold text-[#1C1C1C] cursor-text hover:bg-stone-50 rounded px-2 -mx-2 py-1 transition-colors">
                      {title || <span className="text-stone-300">Klikk for å legge til tittel...</span>}
                    </h1>
                  )}
                </div>

                {/* Category Badge */}
                {categoryId && (
                  <Badge className="bg-[#D4AF37]/10 text-[#D4AF37] mb-4">
                    {categories.find(c => c.id === categoryId)?.name}
                  </Badge>
                )}

                {/* Editable Excerpt */}
                <div 
                  className={`group relative mb-6 ${editingField === "excerpt" ? "ring-2 ring-[#D4AF37] rounded" : ""}`}
                  onClick={() => setEditingField("excerpt")}
                >
                  {editingField === "excerpt" ? (
                    <textarea
                      value={excerpt}
                      onChange={(e) => setExcerpt(e.target.value)}
                      onBlur={() => setEditingField(null)}
                      autoFocus
                      className="w-full text-lg text-stone-600 bg-transparent border-none outline-none resize-none"
                      placeholder="Skriv ingress her..."
                      rows={3}
                      data-testid="input-live-excerpt"
                    />
                  ) : (
                    <p className="text-lg text-stone-600 cursor-text hover:bg-stone-50 rounded px-2 -mx-2 py-1 transition-colors">
                      {excerpt || <span className="text-stone-300">Klikk for å legge til ingress...</span>}
                    </p>
                  )}
                </div>

                {/* Featured Image */}
                <div 
                  className={`group relative mb-8 ${editingField === "image" ? "ring-2 ring-[#D4AF37] rounded" : ""}`}
                  onClick={() => setEditingField("image")}
                >
                  {featuredImageUrl ? (
                    <div className="relative">
                      <img 
                        src={featuredImageUrl} 
                        alt={featuredImageAlt}
                        className="w-full h-64 object-cover rounded-lg"
                      />
                      <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity rounded-lg flex items-center justify-center">
                        <Button variant="secondary" size="sm">
                          <Image size={16} className="mr-2" />
                          Endre bilde
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="w-full h-48 border-2 border-dashed border-stone-300 rounded-lg flex flex-col items-center justify-center cursor-pointer hover:border-[#D4AF37] transition-colors">
                      <Image size={32} className="text-stone-400 mb-2" />
                      <span className="text-stone-400">Klikk for å legge til hovedbilde</span>
                    </div>
                  )}
                </div>

                {/* Editable Content with RichTextEditor */}
                <div 
                  className={`group relative ${editingField === "content" ? "ring-2 ring-[#D4AF37] rounded" : ""}`}
                  onClick={() => !editingField && setEditingField("content")}
                >
                  {editingField === "content" ? (
                    <div data-testid="input-live-content">
                      <RichTextEditor
                        content={content}
                        onChange={setContent}
                        placeholder="Skriv artikkelinnhold her..."
                      />
                      <div className="flex justify-end mt-2">
                        <Button 
                          size="sm" 
                          variant="outline"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingField(null);
                          }}
                          data-testid="button-finish-editing"
                        >
                          <Check size={14} className="mr-1" />
                          Ferdig
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div 
                      className="prose prose-stone max-w-none cursor-text hover:bg-stone-50 rounded px-2 -mx-2 py-2 transition-colors min-h-[200px]"
                      dangerouslySetInnerHTML={{ 
                        __html: content 
                          ? content
                          : '<p class="text-stone-300">Klikk for å skrive artikkelinnhold...</p>'
                      }}
                    />
                  )}
                </div>
              </article>
            </div>
          </div>
        </main>

        {/* Right Panel - Tools */}
        <aside className="w-80 bg-white border-l border-stone-200 flex flex-col overflow-y-auto">
          <div className="p-4 space-y-2">
            <h3 className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-3">Verktøy</h3>
            
            {/* AI Assistant */}
            <Collapsible open={aiAssistantOpen} onOpenChange={setAiAssistantOpen}>
              <CollapsibleTrigger className="flex items-center gap-2 w-full text-left text-sm font-medium text-stone-700 hover:text-stone-900 py-2">
                {aiAssistantOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <Sparkles size={16} className="text-[#D4AF37]" />
                AI Assistent
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-3 py-2">
                <div>
                  <Input
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="Hva vil du skrive om?"
                    className="text-sm"
                    data-testid="input-ai-prompt"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => handleAiAssist("write")}
                    disabled={isGeneratingAi || !aiPrompt}
                    className="text-xs"
                    data-testid="button-ai-write"
                  >
                    <Sparkles size={12} className="mr-1" />
                    Skriv
                  </Button>
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => handleAiAssist("improve")}
                    disabled={isGeneratingAi || !content}
                    className="text-xs"
                    data-testid="button-ai-improve"
                  >
                    <Wand2 size={12} className="mr-1" />
                    Forbedre
                  </Button>
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => handleAiAssist("shorter")}
                    disabled={isGeneratingAi || !content}
                    className="text-xs"
                    data-testid="button-ai-shorter"
                  >
                    Kortere
                  </Button>
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => handleAiAssist("longer")}
                    disabled={isGeneratingAi || !content}
                    className="text-xs"
                    data-testid="button-ai-longer"
                  >
                    Lengre
                  </Button>
                </div>
                {isGeneratingAi && (
                  <div className="flex items-center gap-2 text-sm text-stone-500">
                    <RefreshCw size={14} className="animate-spin" />
                    Genererer tekst...
                  </div>
                )}
              </CollapsibleContent>
            </Collapsible>

            {/* SEO Score */}
            <Collapsible open={seoOpen} onOpenChange={setSeoOpen}>
              <CollapsibleTrigger className="flex items-center gap-2 w-full text-left text-sm font-medium text-stone-700 hover:text-stone-900 py-2">
                {seoOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <BarChart3 size={16} />
                SEO Score
                <span className={`ml-auto text-sm font-bold ${seoScore >= 70 ? "text-green-600" : seoScore >= 40 ? "text-yellow-600" : "text-red-600"}`}>
                  {seoScore}
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent className="py-2 space-y-2">
                <div className="h-2 bg-stone-200 rounded-full overflow-hidden">
                  <div 
                    className={`h-full transition-all ${seoScore >= 70 ? "bg-green-500" : seoScore >= 40 ? "bg-yellow-500" : "bg-red-500"}`}
                    style={{ width: `${seoScore}%` }}
                  />
                </div>
                <div className="space-y-1">
                  {seoChecks.map((check, i) => (
                    <div key={i} className="flex items-center gap-2 text-sm">
                      {check.passed ? (
                        <Check size={14} className="text-green-500" />
                      ) : check.warning ? (
                        <AlertCircle size={14} className="text-yellow-500" />
                      ) : (
                        <X size={14} className="text-red-500" />
                      )}
                      <span className={check.passed ? "text-stone-600" : "text-stone-500"}>
                        {check.label}
                      </span>
                    </div>
                  ))}
                </div>
              </CollapsibleContent>
            </Collapsible>

            {/* Keywords */}
            <Collapsible open={keywordsOpen} onOpenChange={setKeywordsOpen}>
              <CollapsibleTrigger className="flex items-center gap-2 w-full text-left text-sm font-medium text-stone-700 hover:text-stone-900 py-2">
                {keywordsOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <Search size={16} />
                Nøkkelord
              </CollapsibleTrigger>
              <CollapsibleContent className="py-2 space-y-2">
                {keywordList.length > 0 ? (
                  keywordList.map((kw, i) => {
                    const count = countKeywordUsage(kw);
                    const target = 3;
                    const passed = count >= target;
                    return (
                      <div key={i} className="flex items-center justify-between text-sm">
                        <span className="text-stone-700">{kw}</span>
                        <span className={`flex items-center gap-1 ${passed ? "text-green-600" : "text-stone-400"}`}>
                          {count}/{target}
                          {passed ? <Check size={12} /> : null}
                        </span>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-sm text-stone-400">Legg til nøkkelord i metadata-feltet</p>
                )}
              </CollapsibleContent>
            </Collapsible>

            {/* Links */}
            <Collapsible open={linksOpen} onOpenChange={setLinksOpen}>
              <CollapsibleTrigger className="flex items-center gap-2 w-full text-left text-sm font-medium text-stone-700 hover:text-stone-900 py-2">
                {linksOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <Link2 size={16} />
                Lenker
              </CollapsibleTrigger>
              <CollapsibleContent className="py-2 space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-stone-600">Interne lenker</span>
                  <span className="text-stone-400">
                    {(content.match(/href=["']\/[^"']+["']/g) || []).length}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-stone-600">Eksterne lenker</span>
                  <span className="text-stone-400">
                    {(content.match(/href=["']https?:\/\/[^"']+["']/g) || []).length}
                  </span>
                </div>
                <Button variant="outline" size="sm" className="w-full text-xs" data-testid="button-suggest-links">
                  <Plus size={12} className="mr-1" />
                  Foreslå lenker
                </Button>
              </CollapsibleContent>
            </Collapsible>
          </div>
        </aside>
      </div>
    </div>
  );
}
