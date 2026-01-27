import { useState, useEffect, useCallback, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { 
  ArrowLeft, Save, Eye, Send, Smartphone, Tablet, Monitor,
  ChevronDown, ChevronRight, Image, FileText, Tag, Link2,
  Sparkles, Search, BarChart3, Type, AlignLeft,
  Plus, Wand2, RefreshCw, Undo, Redo, History, Trash2, Calendar,
  Check, X, AlertCircle, Clock, ExternalLink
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { RichTextEditor } from "@/components/RichTextEditor";
import { AICopilotChat } from "@/components/AICopilotChat";
import type { Category, ArticleVersion } from "@shared/schema";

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
  scheduledAt?: string | null;
  unpublishAt?: string | null;
  version?: number;
  canonicalUrl?: string | null;
  noIndex?: boolean | null;
  noFollow?: boolean | null;
  ogTitle?: string | null;
  ogDescription?: string | null;
  ogImage?: string | null;
  twitterTitle?: string | null;
  twitterDescription?: string | null;
  twitterImage?: string | null;
}

interface ArticleStudioProps {
  article: ArticleInput | null;
  onClose: () => void;
  onSave: () => void;
}

type ViewMode = "mobile" | "tablet" | "desktop";

interface LinkSuggestion {
  title: string;
  slug: string;
  url: string;
  relevance: string;
}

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
  
  const [viewMode, setViewMode] = useState<ViewMode>("desktop");
  const [editingField, setEditingField] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  
  const [structureOpen, setStructureOpen] = useState(true);
  const [metadataOpen, setMetadataOpen] = useState(true);
  const [mediaOpen, setMediaOpen] = useState(true);
  const [aiImageOpen, setAiImageOpen] = useState(false);
  
  const [aiAssistantOpen, setAiAssistantOpen] = useState(true);
  const [seoOpen, setSeoOpen] = useState(true);
  const [keywordsOpen, setKeywordsOpen] = useState(true);
  const [linksOpen, setLinksOpen] = useState(false);
  const [advancedSeoOpen, setAdvancedSeoOpen] = useState(false);
  const [socialOpen, setSocialOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [showCopilot, setShowCopilot] = useState(false);
  
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiImagePrompt, setAiImagePrompt] = useState("");
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  
  const [showImageModal, setShowImageModal] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showScheduleDialog, setShowScheduleDialog] = useState(false);
  const [mediaPage, setMediaPage] = useState(0);
  const MEDIA_PER_PAGE = 12;
  
  const [linkSuggestions, setLinkSuggestions] = useState<LinkSuggestion[]>([]);
  const [isLoadingLinks, setIsLoadingLinks] = useState(false);
  
  const [contentHistory, setContentHistory] = useState<string[]>([initialContent]);
  const [historyIndex, setHistoryIndex] = useState(0);
  
  const autosaveTimer = useRef<NodeJS.Timeout | null>(null);

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["/api/categories"],
  });

  const { data: mediaAssets = [] } = useQuery<any[]>({
    queryKey: ["/api/media"],
  });

  const { data: versions = [] } = useQuery<ArticleVersion[]>({
    queryKey: [`/api/articles/${article?.id}/versions`],
    enabled: !!article?.id,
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

  const handleContentChange = (newContent: string) => {
    setContent(newContent);
    
    if (historyIndex < contentHistory.length - 1) {
      setContentHistory(prev => [...prev.slice(0, historyIndex + 1), newContent]);
    } else {
      setContentHistory(prev => [...prev, newContent]);
    }
    setHistoryIndex(prev => prev + 1);
  };

  const handleUndo = () => {
    if (historyIndex > 0) {
      setHistoryIndex(prev => prev - 1);
      setContent(contentHistory[historyIndex - 1]);
    }
  };

  const handleRedo = () => {
    if (historyIndex < contentHistory.length - 1) {
      setHistoryIndex(prev => prev + 1);
      setContent(contentHistory[historyIndex + 1]);
    }
  };

  const calculateSeoScore = useCallback(() => {
    let score = 0;
    const checks: { label: string; passed: boolean; warning?: boolean }[] = [];
    const primaryKeyword = keywords.split(",")[0]?.trim().toLowerCase() || "";

    if (title && title.length >= 10 && title.length <= 70) {
      score += 15;
      checks.push({ label: "Tittel OK (10-70 tegn)", passed: true });
    } else {
      checks.push({ label: "Tittel mangler eller feil lengde", passed: false });
    }

    if (primaryKeyword && title.toLowerCase().includes(primaryKeyword)) {
      score += 10;
      checks.push({ label: "Hovedsøkeord i tittel", passed: true });
    } else if (primaryKeyword) {
      checks.push({ label: "Hovedsøkeord mangler i tittel", passed: false });
    }

    if (slug && slug.length > 3) {
      score += 5;
      checks.push({ label: "URL OK", passed: true });
    } else {
      checks.push({ label: "URL mangler", passed: false });
    }

    if (metaDescription && metaDescription.length >= 120 && metaDescription.length <= 160) {
      score += 15;
      checks.push({ label: "Meta-beskrivelse OK", passed: true });
    } else if (metaDescription && metaDescription.length > 0) {
      score += 7;
      checks.push({ label: "Meta-beskrivelse feil lengde", passed: false, warning: true });
    } else {
      checks.push({ label: "Mangler meta-beskrivelse", passed: false });
    }

    if (featuredImageUrl && featuredImageAlt) {
      score += 10;
      checks.push({ label: "Bilde med alt-tekst", passed: true });
    } else if (featuredImageUrl) {
      score += 5;
      checks.push({ label: "Bilde mangler alt-tekst", passed: false, warning: true });
    } else {
      checks.push({ label: "Mangler hovedbilde", passed: false });
    }

    const textContent = content.replace(/<[^>]*>/g, ' ');
    const words = textContent.split(/\s+/).filter(w => w.length > 0);
    const wordCount = words.length;
    
    if (wordCount >= 800) {
      score += 15;
      checks.push({ label: `Lengde OK (${wordCount} ord)`, passed: true });
    } else if (wordCount >= 400) {
      score += 8;
      checks.push({ label: `Litt kort (${wordCount} ord)`, passed: false, warning: true });
    } else {
      checks.push({ label: `For kort (${wordCount} ord)`, passed: false });
    }

    if (content.includes("<h2")) {
      score += 10;
      checks.push({ label: "Har underoverskrifter (H2)", passed: true });
    } else {
      checks.push({ label: "Mangler H2-overskrifter", passed: false });
    }

    const sentences = textContent.split(/[.!?]+/).filter(s => s.trim().length > 0);
    const avgWordsPerSentence = sentences.length > 0 ? wordCount / sentences.length : 0;
    if (avgWordsPerSentence > 0 && avgWordsPerSentence <= 20) {
      score += 10;
      checks.push({ label: "God lesbarhet", passed: true });
    } else if (avgWordsPerSentence > 20 && avgWordsPerSentence <= 25) {
      score += 5;
      checks.push({ label: "Middels lesbarhet", passed: false, warning: true });
    } else if (avgWordsPerSentence > 25) {
      checks.push({ label: "Lange setninger, vanskelig å lese", passed: false });
    }

    const internalLinks = (content.match(/href=["']\/[^"']+["']/g) || []).length;
    if (internalLinks >= 2) {
      score += 10;
      checks.push({ label: `${internalLinks} interne lenker`, passed: true });
    } else if (internalLinks === 1) {
      score += 5;
      checks.push({ label: "Kun 1 intern lenke", passed: false, warning: true });
    } else {
      checks.push({ label: "Mangler interne lenker", passed: false });
    }

    return { score: Math.min(score, 100), checks };
  }, [title, slug, metaDescription, featuredImageUrl, featuredImageAlt, content, keywords]);

  const countKeywordUsage = useCallback((keyword: string) => {
    const textContent = (title + " " + excerpt + " " + content.replace(/<[^>]*>/g, ' ')).toLowerCase();
    const lowerKeyword = keyword.toLowerCase().trim();
    if (!lowerKeyword) return { count: 0, density: 0 };
    const regex = new RegExp(lowerKeyword, "gi");
    const matches = textContent.match(regex);
    const count = matches ? matches.length : 0;
    const wordCount = textContent.split(/\s+/).filter(w => w.length > 0).length;
    const density = wordCount > 0 ? (count / wordCount) * 100 : 0;
    return { count, density };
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
        scheduledAt: newStatus === "scheduled" && scheduledAt ? new Date(scheduledAt).toISOString() : null,
        unpublishAt: unpublishAt ? new Date(unpublishAt).toISOString() : null,
        canonicalUrl: canonicalUrl || null,
        noIndex,
        noFollow,
        ogTitle: ogTitle || null,
        ogDescription: ogDescription || null,
        ogImage: ogImage || null,
        twitterTitle: twitterTitle || null,
        twitterDescription: twitterDescription || null,
        twitterImage: twitterImage || null,
      };

      if (article?.id) {
        const response = await apiRequest("PUT", `/api/articles/${article.id}`, {
          ...articleData,
          expectedVersion: articleVersion
        });
        const result = await response.json();
        
        if (result.conflict) {
          toast({
            title: "Konflikt oppdaget",
            description: "En annen bruker har redigert artikkelen. Siden vil lastes på nytt.",
            variant: "destructive",
          });
          queryClient.invalidateQueries({ queryKey: ["/api/articles"] });
          window.location.reload();
          return;
        }
        
        if (result.version) {
          setArticleVersion(result.version);
        }
        
        await apiRequest("POST", `/api/articles/${article.id}/versions`, {});
      } else {
        const response = await apiRequest("POST", "/api/articles", articleData);
        const newArticle = await response.json();
        if (newArticle.version) {
          setArticleVersion(newArticle.version);
        }
      }

      setLastSaved(new Date());
      setHasUnsavedChanges(false);
      queryClient.invalidateQueries({ queryKey: ["/api/articles"] });
      queryClient.invalidateQueries({ queryKey: [`/api/articles/${article?.id}/versions`] });
      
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

  const handleDelete = async () => {
    if (!article?.id) return;
    try {
      await apiRequest("DELETE", `/api/articles/${article.id}`);
      queryClient.invalidateQueries({ queryKey: ["/api/articles"] });
      toast({ title: "Slettet", description: "Artikkelen er slettet." });
      onClose();
    } catch (error) {
      toast({ title: "Feil", description: "Kunne ikke slette artikkelen.", variant: "destructive" });
    }
  };

  const handleRestoreVersion = async (versionId: string) => {
    if (!article?.id) return;
    try {
      const response = await apiRequest("POST", `/api/articles/${article.id}/restore/${versionId}`);
      const restored = await response.json();
      setTitle(restored.title);
      setContent(restored.content);
      setExcerpt(restored.excerpt || "");
      toast({ title: "Gjenopprettet", description: "Versjonen er gjenopprettet." });
      queryClient.invalidateQueries({ queryKey: ["/api/articles"] });
    } catch (error) {
      toast({ title: "Feil", description: "Kunne ikke gjenopprette versjonen.", variant: "destructive" });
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
        handleContentChange(content + htmlContent);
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

  const handleGenerateImage = async () => {
    if (!aiImagePrompt.trim()) return;
    setIsGeneratingImage(true);
    try {
      const response = await apiRequest("POST", "/api/media/generate-image", {
        prompt: aiImagePrompt,
      });
      const result = await response.json();
      if (result.error) {
        toast({ title: "Info", description: result.error });
      } else if (result.url) {
        setFeaturedImageUrl(result.url);
        toast({ title: "Bilde generert", description: "Nytt bilde er lagt til." });
      }
    } catch (error) {
      toast({ title: "Info", description: "AI-bildegenerering er ikke tilgjengelig ennå." });
    } finally {
      setIsGeneratingImage(false);
      setAiImagePrompt("");
    }
  };

  const handleSuggestLinks = async () => {
    setIsLoadingLinks(true);
    try {
      const response = await apiRequest("POST", "/api/ai/suggest-links", {
        content,
        articleId: article?.id,
      });
      const result = await response.json();
      setLinkSuggestions(result.suggestions || []);
      if (result.suggestions?.length === 0) {
        toast({ title: "Ingen forslag", description: "Fant ingen relevante lenker å foreslå." });
      }
    } catch (error) {
      toast({ title: "Feil", description: "Kunne ikke hente lenkeforslag.", variant: "destructive" });
    } finally {
      setIsLoadingLinks(false);
    }
  };

  const handleSchedule = () => {
    if (!scheduledAt) {
      toast({ title: "Velg dato", description: "Du må velge en dato for publisering.", variant: "destructive" });
      return;
    }
    handleSave("scheduled");
    setShowScheduleDialog(false);
  };

  const { score: seoScore, checks: seoChecks } = calculateSeoScore();

  const getViewWidth = () => {
    switch (viewMode) {
      case "mobile": return "375px";
      case "tablet": return "768px";
      case "desktop": return "100%";
    }
  };

  const paginatedMedia = mediaAssets.slice(mediaPage * MEDIA_PER_PAGE, (mediaPage + 1) * MEDIA_PER_PAGE);
  const totalMediaPages = Math.ceil(mediaAssets.length / MEDIA_PER_PAGE);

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
            <SelectTrigger className="w-36 bg-white/10 border-white/20 text-white" data-testid="select-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="draft">Utkast</SelectItem>
              <SelectItem value="in_review">Til godkjenning</SelectItem>
              <SelectItem value="scheduled">Planlagt</SelectItem>
              <SelectItem value="published">Publisert</SelectItem>
              <SelectItem value="archived">Arkivert</SelectItem>
            </SelectContent>
          </Select>

          <div className="flex items-center gap-1 ml-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleUndo}
              disabled={historyIndex <= 0}
              className="text-white hover:bg-white/10 p-2"
              data-testid="button-undo"
              title="Angre"
            >
              <Undo size={16} />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRedo}
              disabled={historyIndex >= contentHistory.length - 1}
              className="text-white hover:bg-white/10 p-2"
              data-testid="button-redo"
              title="Gjør om"
            >
              <Redo size={16} />
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-2 text-sm text-stone-400">
          {hasUnsavedChanges && <span className="text-yellow-400">Ulagrede endringer</span>}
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
          {article?.id && (
            <Button 
              variant="ghost" 
              size="sm"
              className="text-red-400 hover:bg-red-500/10 hover:text-red-300"
              onClick={() => setShowDeleteDialog(true)}
              data-testid="button-delete-article"
            >
              <Trash2 size={18} />
            </Button>
          )}
          
          <Button 
            variant="ghost" 
            size="sm"
            className="text-white hover:bg-white/10"
            onClick={() => {
              if (status === "published" || article?.id) {
                window.open(`/${slug}`, "_blank");
              } else {
                toast({ title: "Ikke tilgjengelig", description: "Lagre artikkelen først for å forhåndsvise." });
              }
            }}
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
            variant="outline" 
            size="sm"
            onClick={() => setShowScheduleDialog(true)}
            className="border-white/20 text-white hover:bg-white/10"
            data-testid="button-schedule"
          >
            <Calendar size={18} className="mr-2" />
            Planlegg
          </Button>

          <Button 
            variant="outline" 
            size="sm"
            onClick={() => setShowCopilot(!showCopilot)}
            className={`border-white/20 text-white hover:bg-white/10 ${showCopilot ? "bg-[#D4AF37]/20 border-[#D4AF37]" : ""}`}
            data-testid="button-toggle-copilot"
          >
            <Sparkles size={18} className="mr-2" />
            AI Copilot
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
                  onClick={() => setShowImageModal(true)}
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

            {/* Media Library with Pagination */}
            <Collapsible open={mediaOpen} onOpenChange={setMediaOpen}>
              <CollapsibleTrigger className="flex items-center gap-2 w-full text-left text-sm font-medium text-stone-700 hover:text-stone-900 py-2">
                {mediaOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <Image size={16} />
                Media ({mediaAssets.length})
              </CollapsibleTrigger>
              <CollapsibleContent className="ml-6 py-2">
                <div className="grid grid-cols-3 gap-2">
                  {paginatedMedia.map((asset: any) => (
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
                </div>
                {totalMediaPages > 1 && (
                  <div className="flex justify-between items-center mt-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setMediaPage(p => Math.max(0, p - 1))}
                      disabled={mediaPage === 0}
                      data-testid="button-media-prev"
                    >
                      Forrige
                    </Button>
                    <span className="text-xs text-stone-500">{mediaPage + 1}/{totalMediaPages}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setMediaPage(p => Math.min(totalMediaPages - 1, p + 1))}
                      disabled={mediaPage >= totalMediaPages - 1}
                      data-testid="button-media-next"
                    >
                      Neste
                    </Button>
                  </div>
                )}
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
                  onClick={handleGenerateImage}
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

                {/* Featured Image with inline alt-text editing */}
                <div 
                  className={`group relative mb-8 ${editingField === "image" ? "ring-2 ring-[#D4AF37] rounded" : ""}`}
                  onClick={() => setShowImageModal(true)}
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
                        onChange={handleContentChange}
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

            {/* Keywords with Density */}
            <Collapsible open={keywordsOpen} onOpenChange={setKeywordsOpen}>
              <CollapsibleTrigger className="flex items-center gap-2 w-full text-left text-sm font-medium text-stone-700 hover:text-stone-900 py-2">
                {keywordsOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <Search size={16} />
                Nøkkelord
              </CollapsibleTrigger>
              <CollapsibleContent className="py-2 space-y-2">
                {keywordList.length > 0 ? (
                  keywordList.map((kw, i) => {
                    const { count, density } = countKeywordUsage(kw);
                    const target = 3;
                    const passed = count >= target;
                    const idealDensity = density >= 0.5 && density <= 2.5;
                    return (
                      <div key={i} className="space-y-1">
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-stone-700 font-medium">{kw}</span>
                          <span className={`flex items-center gap-1 ${passed ? "text-green-600" : "text-stone-400"}`}>
                            {count}x
                            {passed && <Check size={12} />}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-stone-500">
                          <span>Tetthet: {density.toFixed(1)}%</span>
                          <span className={idealDensity ? "text-green-600" : "text-yellow-600"}>
                            {idealDensity ? "OK" : density < 0.5 ? "For lav" : "For høy"}
                          </span>
                        </div>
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
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="w-full text-xs" 
                  onClick={handleSuggestLinks}
                  disabled={isLoadingLinks || !content}
                  data-testid="button-suggest-links"
                >
                  {isLoadingLinks ? (
                    <RefreshCw size={12} className="mr-1 animate-spin" />
                  ) : (
                    <Plus size={12} className="mr-1" />
                  )}
                  Foreslå lenker
                </Button>
                {linkSuggestions.length > 0 && (
                  <div className="space-y-2 mt-2">
                    <p className="text-xs text-stone-500 font-medium">Forslag:</p>
                    {linkSuggestions.map((link, i) => (
                      <div key={i} className="flex items-center justify-between text-sm p-2 bg-stone-50 rounded">
                        <span className="text-stone-700 truncate flex-1">{link.title}</span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="p-1 h-auto"
                          onClick={() => window.open(link.url, "_blank")}
                        >
                          <ExternalLink size={12} />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </CollapsibleContent>
            </Collapsible>

            {/* Advanced SEO */}
            <Collapsible open={advancedSeoOpen} onOpenChange={setAdvancedSeoOpen}>
              <CollapsibleTrigger className="flex items-center gap-2 w-full text-left text-sm font-medium text-stone-700 hover:text-stone-900 py-2">
                {advancedSeoOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <FileText size={16} />
                Avansert SEO
              </CollapsibleTrigger>
              <CollapsibleContent className="py-2 space-y-3">
                <div>
                  <Label className="text-xs">Canonical URL</Label>
                  <Input
                    value={canonicalUrl}
                    onChange={(e) => setCanonicalUrl(e.target.value)}
                    placeholder="https://betakaroten.plus/..."
                    className="h-8 text-sm mt-1"
                    data-testid="input-canonical-url"
                  />
                  <p className="text-xs text-stone-400 mt-1">La stå tom for å bruke standard URL</p>
                </div>

                <div className="space-y-2">
                  <Label className="text-xs">Indeksering</Label>
                  <div className="flex flex-col gap-2">
                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={noIndex}
                        onChange={(e) => setNoIndex(e.target.checked)}
                        className="rounded border-stone-300"
                        data-testid="checkbox-noindex"
                      />
                      <span className="text-stone-600">noindex</span>
                      <span className="text-xs text-stone-400">- Ikke vis i søkemotorer</span>
                    </label>
                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={noFollow}
                        onChange={(e) => setNoFollow(e.target.checked)}
                        className="rounded border-stone-300"
                        data-testid="checkbox-nofollow"
                      />
                      <span className="text-stone-600">nofollow</span>
                      <span className="text-xs text-stone-400">- Ikke følg lenker</span>
                    </label>
                  </div>
                </div>

                {(noIndex || noFollow) && (
                  <div className="p-2 bg-amber-50 border border-amber-200 rounded text-xs text-amber-800">
                    <AlertCircle size={12} className="inline mr-1" />
                    {noIndex && noFollow 
                      ? "Denne siden vil ikke bli indeksert, og lenker vil ikke bli fulgt."
                      : noIndex 
                        ? "Denne siden vil ikke bli vist i søkeresultater."
                        : "Lenker på denne siden vil ikke bli fulgt av søkemotorer."
                    }
                  </div>
                )}
              </CollapsibleContent>
            </Collapsible>

            {/* Social Media / Open Graph */}
            <Collapsible open={socialOpen} onOpenChange={setSocialOpen}>
              <CollapsibleTrigger className="flex items-center gap-2 w-full text-left text-sm font-medium text-stone-700 hover:text-stone-900 py-2">
                {socialOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <ExternalLink size={16} />
                Sosiale medier
              </CollapsibleTrigger>
              <CollapsibleContent className="py-2 space-y-3">
                <div className="p-3 bg-stone-50 rounded-lg space-y-2">
                  <p className="text-xs font-medium text-stone-600">Facebook / Open Graph</p>
                  <div>
                    <Label className="text-xs">Tittel</Label>
                    <Input
                      value={ogTitle}
                      onChange={(e) => setOgTitle(e.target.value)}
                      placeholder={metaTitle || title || "Tittel..."}
                      className="h-8 text-sm mt-1"
                      data-testid="input-og-title"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Beskrivelse</Label>
                    <Textarea
                      value={ogDescription}
                      onChange={(e) => setOgDescription(e.target.value)}
                      placeholder={metaDescription || "Beskrivelse..."}
                      rows={2}
                      className="text-sm mt-1"
                      data-testid="input-og-description"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Bilde URL</Label>
                    <Input
                      value={ogImage}
                      onChange={(e) => setOgImage(e.target.value)}
                      placeholder={featuredImageUrl || "https://..."}
                      className="h-8 text-sm mt-1"
                      data-testid="input-og-image"
                    />
                  </div>
                </div>

                <div className="p-3 bg-stone-50 rounded-lg space-y-2">
                  <p className="text-xs font-medium text-stone-600">Twitter</p>
                  <div>
                    <Label className="text-xs">Tittel</Label>
                    <Input
                      value={twitterTitle}
                      onChange={(e) => setTwitterTitle(e.target.value)}
                      placeholder={ogTitle || metaTitle || title || "Tittel..."}
                      className="h-8 text-sm mt-1"
                      data-testid="input-twitter-title"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Beskrivelse</Label>
                    <Textarea
                      value={twitterDescription}
                      onChange={(e) => setTwitterDescription(e.target.value)}
                      placeholder={ogDescription || metaDescription || "Beskrivelse..."}
                      rows={2}
                      className="text-sm mt-1"
                      data-testid="input-twitter-description"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Bilde URL</Label>
                    <Input
                      value={twitterImage}
                      onChange={(e) => setTwitterImage(e.target.value)}
                      placeholder={ogImage || featuredImageUrl || "https://..."}
                      className="h-8 text-sm mt-1"
                      data-testid="input-twitter-image"
                    />
                  </div>
                </div>

                {/* Social Preview */}
                <div className="border rounded-lg overflow-hidden">
                  <p className="text-xs font-medium text-stone-500 px-3 py-2 bg-stone-100">Forhåndsvisning</p>
                  <div className="p-3 space-y-2">
                    {(ogImage || featuredImageUrl) && (
                      <img 
                        src={ogImage || featuredImageUrl || ""} 
                        alt="Social preview"
                        className="w-full h-32 object-cover rounded"
                      />
                    )}
                    <p className="font-medium text-sm text-stone-800">
                      {ogTitle || metaTitle || title || "Tittel"}
                    </p>
                    <p className="text-xs text-stone-500 line-clamp-2">
                      {ogDescription || metaDescription || excerpt || "Beskrivelse..."}
                    </p>
                    <p className="text-xs text-stone-400">betakaroten.plus</p>
                  </div>
                </div>
              </CollapsibleContent>
            </Collapsible>

            {/* Version History */}
            {article?.id && (
              <Collapsible open={historyOpen} onOpenChange={setHistoryOpen}>
                <CollapsibleTrigger className="flex items-center gap-2 w-full text-left text-sm font-medium text-stone-700 hover:text-stone-900 py-2">
                  {historyOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <History size={16} />
                  Historikk ({versions.length})
                </CollapsibleTrigger>
                <CollapsibleContent className="py-2 space-y-2">
                  {versions.length > 0 ? (
                    versions.slice(0, 5).map((version) => (
                      <div key={version.id} className="flex items-center justify-between text-sm p-2 bg-stone-50 rounded">
                        <div>
                          <p className="text-stone-700">Versjon {version.versionNumber}</p>
                          <p className="text-xs text-stone-400">
                            {new Date(version.createdAt).toLocaleDateString("nb-NO")}
                          </p>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRestoreVersion(version.id)}
                          data-testid={`button-restore-version-${version.id}`}
                        >
                          <Undo size={14} />
                        </Button>
                      </div>
                    ))
                  ) : (
                    <p className="text-sm text-stone-400">Ingen versjoner ennå</p>
                  )}
                </CollapsibleContent>
              </Collapsible>
            )}
          </div>
        </aside>
      </div>

      {/* Image Selection Modal */}
      <Dialog open={showImageModal} onOpenChange={setShowImageModal}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Velg hovedbilde</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {featuredImageUrl && (
              <div className="space-y-2">
                <Label>Alt-tekst for bildet</Label>
                <Input
                  value={featuredImageAlt}
                  onChange={(e) => setFeaturedImageAlt(e.target.value)}
                  placeholder="Beskriv bildet for skjermlesere..."
                  data-testid="input-image-alt"
                />
              </div>
            )}
            <div className="grid grid-cols-4 gap-3 max-h-96 overflow-y-auto">
              {mediaAssets.map((asset: any) => (
                <button
                  key={asset.id}
                  className={`aspect-square rounded border-2 overflow-hidden transition-colors ${
                    featuredImageUrl === asset.url ? "border-[#D4AF37]" : "border-stone-200 hover:border-stone-400"
                  }`}
                  onClick={() => {
                    setFeaturedImageUrl(asset.url);
                    setFeaturedImageAlt(asset.altText || "");
                  }}
                  data-testid={`button-modal-media-${asset.id}`}
                >
                  <img 
                    src={asset.url} 
                    alt={asset.altText || ""} 
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowImageModal(false)}>
              Avbryt
            </Button>
            <Button onClick={() => setShowImageModal(false)} className="bg-[#D4AF37] hover:bg-[#C4A030] text-black">
              Velg
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Schedule Dialog */}
      <Dialog open={showScheduleDialog} onOpenChange={setShowScheduleDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Planlegg publisering</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div>
              <Label>Dato og tid for publisering</Label>
              <Input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                min={new Date().toISOString().slice(0, 16)}
                data-testid="input-scheduled-at"
              />
            </div>
            <div>
              <Label>Automatisk avpublisering (valgfritt)</Label>
              <Input
                type="datetime-local"
                value={unpublishAt}
                onChange={(e) => setUnpublishAt(e.target.value)}
                min={scheduledAt || new Date().toISOString().slice(0, 16)}
                data-testid="input-unpublish-at"
              />
              <p className="text-xs text-stone-500 mt-1">
                Artikkelen arkiveres automatisk på dette tidspunktet
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowScheduleDialog(false)}>
              Avbryt
            </Button>
            <Button onClick={handleSchedule} className="bg-[#D4AF37] hover:bg-[#C4A030] text-black">
              <Clock size={16} className="mr-2" />
              Planlegg
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* AI Copilot Panel */}
      <AnimatePresence>
        {showCopilot && (
          <motion.div
            initial={{ opacity: 0, x: 400 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 400 }}
            transition={{ duration: 0.3 }}
            className="fixed right-4 top-20 bottom-4 w-96 z-50"
          >
            <AICopilotChat
              articleId={article?.id}
              articleTitle={title}
              articleContent={content}
              articleExcerpt={excerpt}
              onApplySuggestion={(type, suggestion) => {
                if (type === "content") {
                  setContent((prev) => prev + "\n\n" + suggestion);
                  toast({ title: "Forslag brukt", description: "Innholdet er lagt til." });
                } else if (type === "title") {
                  setTitle(suggestion);
                  toast({ title: "Tittel oppdatert", description: "Ny tittel er satt." });
                } else if (type === "seo") {
                  setMetaDescription(suggestion);
                  toast({ title: "SEO oppdatert", description: "Meta-beskrivelse er oppdatert." });
                } else {
                  setContent(suggestion);
                  toast({ title: "Innhold erstattet", description: "Artikkelen er oppdatert med forbedringen." });
                }
              }}
              onClose={() => setShowCopilot(false)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Slette artikkel?</AlertDialogTitle>
            <AlertDialogDescription>
              Er du sikker på at du vil slette denne artikkelen? Denne handlingen kan ikke angres.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Avbryt</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-600 hover:bg-red-700">
              Slett
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
